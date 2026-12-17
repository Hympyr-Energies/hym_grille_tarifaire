/* Grille tarifaire Hympyr — e-mail « vos tarifs de la semaine » envoyé à un client.
   Module partagé (UMD) : la page s'en sert pour l'aperçu dans l'éditeur, la fonction Edge gt-clients-envoi pour l'envoi
   (copie dans supabase/functions/gt-clients-envoi/partage/, vérifiée par tests/clients.test.mjs).

   Le texte est modifiable par grille client (config.mail = { objet, corps }) avec des balises remplacées à l'envoi :
     {semaine} 50 · {annee} 2026 · {lundi} 07/12/2026 · {vendredi} 11/12/2026
     {periode} « du lundi 07/12/2026 au vendredi 11/12/2026 » · {client} nom du client
     {jour} « mardi 08/12/2026 » (grille journalière : jour des tarifs ; hebdomadaire : lundi)
     {releve} vendredi des prix moyens du ministère · {pieces} « en pièces jointes, en PDF et en fichier Excel » · {grille} barèmes + tableaux de prix + conditions (obligatoire)
   Mise en forme : ligne vide = nouveau paragraphe, retour à la ligne simple conservé, **texte** en gras.
   Le pied est fixe : signature Hympyr Energies « L'équipe approvisionnement » (js/mail-signature.js, 17/12/2026 :
   coordonnées, réseaux sociaux, outils du site, bandeau de fin), puis mention de désinscription et source du barème.
   d.images = 'cid' à l'envoi (images jointes en ligne), sinon dossier des PNG pour l'aperçu (assets/mail/).

   Grille journalière (lot 4) : d.jour est présent ; modèle par défaut MODELE_JOUR, « Prix de base » au lieu de
   « Barème DIREM », pas de source ministère (le prix de base est fixé chaque matin par Hympyr Energies).

   composer(C, d) -> { sujet, html, texte, semaine, annee }
     C : moteur GT_CLI (js/cli-calcul.js) ; d : { client: { nom, config }, calcul, bases_prec, lundi, releve_le, jour,
         cible: 'client' | 'equipe' | 'test', variation, essai_a: [adresses] (cible test) } */
(function (racine, fabrique) {
  const api = fabrique();
  if (typeof module === 'object' && module.exports) module.exports = api; else racine.GT_CLI_MAIL = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TEL = '05 61 70 03 27';
  const MAIL = 'appro@hympyr.fr';
  const NOM_BASE = { PGNRD: 'GNR', PGOD: 'gazole routier', PFODD: 'fioul domestique' };
  const LIMITES = { objet: 200, corps: 4000 };
  // signature commune (js/mail-signature.js) : variable globale dans la page et la fonction Edge, require() sous Node
  const signature = () => (typeof self !== 'undefined' && self.GT_MAIL_SIGNATURE)
    || (typeof globalThis !== 'undefined' && globalThis.GT_MAIL_SIGNATURE)
    || (typeof require === 'function' ? require('./mail-signature.js') : null);

  const MODELE = {
    objet: 'Hympyr Energies · Vos tarifs semaine {semaine} · {client}',
    corps: [
      'Bonjour,',
      '',
      'Voici vos tarifs de la **semaine {semaine}** ({periode}), indexés sur le barème DIREM publié par le ministère le lundi {lundi}.',
      '',
      '{grille}',
      '',
      `Vous trouverez la grille {pieces}. Pour commander ou demander une cotation, répondez simplement à cet e-mail ou appelez le ${TEL}.`,
      '',
      'Bien cordialement,',
      "**L'équipe approvisionnement**",
    ].join('\n'),
  };

  const MODELE_JOUR = {
    objet: 'Hympyr Energies · Vos tarifs du {jour} · {client}',
    corps: [
      'Bonjour,',
      '',
      'Voici vos tarifs du **{jour}**.',
      '',
      '{grille}',
      '',
      `Vous trouverez la grille {pieces}. Pour commander ou demander une cotation, répondez simplement à cet e-mail ou appelez le ${TEL}.`,
      '',
      'Bien cordialement,',
      "**L'équipe approvisionnement**",
    ].join('\n'),
  };
  const estJour = (config) => !!config && config.frequence === 'journaliere';
  const modeleDefaut = (config) => (estJour(config) ? MODELE_JOUR : MODELE);

  const BALISES = [
    { k: 'semaine', aide: 'Numéro de semaine (50)' },
    { k: 'annee', aide: 'Année (2026)' },
    { k: 'lundi', aide: 'Premier jour de validité (lundi)' },
    { k: 'vendredi', aide: 'Dernier jour de validité (vendredi)' },
    { k: 'periode', aide: '« du lundi … au vendredi … »' },
    { k: 'jour', aide: 'Jour des tarifs, « mardi 08/12/2026 » (grille journalière)' },
    { k: 'client', aide: 'Nom du client' },
    { k: 'pieces', aide: '« en pièces jointes, en PDF et en fichier Excel » selon les formats choisis' },
    { k: 'releve', aide: 'Vendredi des prix moyens du ministère' },
    { k: 'grille', aide: 'Barèmes, tableaux de prix et conditions (obligatoire, une fois)' },
  ];
  const CONNUES = new Set(BALISES.map((b) => b.k));

  const echapper = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const modele = (config) => {
    const m = (config && config.mail) || {};
    const objet = String(m.objet || '').trim(), corps = String(m.corps || '').replace(/\r\n?/g, '\n').trim();
    const def = modeleDefaut(config);
    return { objet: objet || def.objet, corps: corps || def.corps, perso: !!(objet || corps) };
  };

  /** Problèmes du modèle d'e-mail (vide = valide). Un champ vide reprend le texte par défaut. */
  function verifier(mail) {
    const e = [], objet = String((mail && mail.objet) || ''), corps = String((mail && mail.corps) || '');
    if (objet.length > LIMITES.objet) e.push(`Objet de l'e-mail : ${LIMITES.objet} caractères au plus.`);
    if (corps.length > LIMITES.corps) e.push(`Texte de l'e-mail : ${LIMITES.corps} caractères au plus.`);
    const inconnues = [...new Set([...(objet + '\n' + corps).matchAll(/\{([^{}\s]{1,30})\}/g)].map((x) => x[1]).filter((k) => !CONNUES.has(k)))];
    if (inconnues.length) e.push(`Balise inconnue : ${inconnues.map((k) => `{${k}}`).join(', ')}.`);
    if (/\{grille\}/.test(objet)) e.push("La balise {grille} ne peut pas aller dans l'objet.");
    if (corps.trim()) {
      const n = (corps.match(/\{grille\}/g) || []).length;
      if (n !== 1) e.push("Le texte de l'e-mail doit contenir la balise {grille} une fois (emplacement des prix).");
    }
    return e;
  }

  function composer(C, d) {
    const { semaine, annee } = C.semaineIso(d.lundi);
    const nb = (x, dec = 2) => C.format(x, dec);
    const cible = d.cible || 'client';
    const P = C.periode(d.lundi);
    const jour = !!d.jour;
    const valeurs = {
      jour: C.jourFr ? C.jourFr(d.jour || d.lundi) : C.dateFr(d.jour || d.lundi),
      semaine: String(semaine), annee: String(annee), lundi: C.dateFr(P.debut), vendredi: C.dateFr(P.fin),
      periode: `du lundi ${C.dateFr(P.debut)} au vendredi ${C.dateFr(P.fin)}`, client: d.client.nom,
      releve: d.releve_le ? C.dateFr(d.releve_le) : '', pieces: C.phrasePieces(d.client.config),
    };
    const remplir = (t) => String(t).replace(/\{([a-z]+)\}/g, (x, k) => (k in valeurs ? valeurs[k] : x));
    const m = modele(d.client.config);

    const prefixe = cible === 'equipe' ? '[À VÉRIFIER] ' : cible === 'test' ? '[ESSAI] ' : '';
    const sujet = (prefixe + remplir(m.objet)).replace(/\s+/g, ' ').trim();

    // barèmes utilisés par la grille, avec leur variation
    // grille par lots : barèmes et prix au litre (5 décimales, comme le bordereau) ; classique : au m³
    const lots = d.calcul.type === 'lots';
    const dec = lots ? 5 : 2, unite = lots ? '€ / l' : '€ / m³';
    const enUnite = (v) => (v === null || v === undefined ? null : lots ? C.arr(v / 1000, 5) : v);
    const utilisees = C.basesUtilisees ? C.basesUtilisees(d.calcul) : [...new Set(d.calcul.sections.flatMap((s) => s.colonnes.map((k) => k.base)))];
    // journalière sans « Afficher le prix de base » : aucun prix de base dans l'e-mail client
    const baremes = (C.baseVisible && !C.baseVisible(d.client.config, jour) ? [] : utilisees).map((b) => {
      const v = enUnite(d.calcul.bases[b]), avant = d.bases_prec ? enUnite(d.bases_prec[b]) : null;
      return { b, v, delta: v !== null && avant !== null && avant !== undefined ? C.arr(v - avant, dec) : null };
    });
    const varHtml = (x) => x === null ? '' : x === 0
      ? ' <span style="color:#5B636A">(inchangé)</span>'
      : ` <span style="color:${x > 0 ? '#13774A' : '#B42318'};font-weight:600">${x > 0 ? '▲' : '▼'} ${C.signe(x, dec)} €</span>`;

    const bandeau = cible === 'equipe'
      ? `<p style="padding:10px 14px;background:#FDECEC;border-radius:6px;color:#8A1C1C;font-size:13px"><b>Envoi au client bloqué, à vérifier.</b> ${jour ? `Le prix de base ${NOM_BASE[d.variation_base] || 'GNR'} varie` : 'Le barème GNR varie'} de ${nb(Math.abs((d.variation || 0) * 100), 1)} % ${jour ? 'depuis le prix précédent' : 'en une semaine'} (seuil ${nb(C.VARIATION_MAX * 100, 0)} %). Si les prix ci-dessous sont justes, envoyez-les au client depuis l'outil (Grilles personnalisées, fiche du client, « Envoyer au client »).</p>`
      : cible === 'test'
        ? `<p style="padding:10px 14px;background:#E8F1FB;border-radius:6px;color:#1B4F8A;font-size:13px"><b>Envoi d'essai.</b> Ce message n'est parti qu'à ${echapper((d.essai_a || []).join(', ') || "l'équipe")} : ${echapper(d.client.nom)} ne l'a pas reçu. Voici exactement ce que le client recevra.</p>`
        : '';

    const th = 'padding:8px 12px;font-size:11px;letter-spacing:.06em;text-transform:uppercase;font-weight:600';
    const td = 'padding:8px 12px;border-bottom:1px solid #E3E8E6';
    const pastilleMail = (v, produit, d2 = 2) => { const c = C.COULEUR_PRODUIT[produit] || C.COULEUR_PRODUIT.gnr;
      return `<span style="display:inline-block;padding:3px 12px;border-radius:100px;background:${c.fond};color:${c.texte};font-weight:700;white-space:nowrap">${nb(v, d2)} €</span>`; };
    const tableLots = !lots ? '' : `
<table style="border-collapse:collapse;width:100%;font-size:13.5px;margin-top:16px">
<tr style="background:#073D27;color:#fff"><th style="${th};text-align:left">Lot</th><th style="${th};text-align:left">Désignation</th><th style="${th};text-align:left">Ville</th><th style="${th};text-align:right">Majoration ou remise</th><th style="${th};text-align:right">Prix net HT / l</th></tr>
${d.calcul.lots.map((l) => `<tr><td style="${td};font-weight:600;color:#073D27;white-space:nowrap">Lot n° ${echapper(l.lot)}</td><td style="${td}">${echapper(l.designation)}</td><td style="${td};font-weight:600">${echapper(l.ville)}</td>
<td style="${td};text-align:right;white-space:nowrap">${C.signe(l.ajust, 3)} €</td><td style="${td};text-align:right">${l.net_ht_l === null ? '—' : pastilleMail(l.net_ht_l, l.produit, 5)}</td></tr>`).join('\n')}
</table>`;
    const tables = lots ? tableLots : d.calcul.sections.map((s) => `
<div style="margin:20px 0 6px;font-weight:700;color:#073D27;font-size:15px">${echapper(s.titre)}${s.sous_titre ? ` <span style="font-weight:400;color:#5B636A;font-size:13px">· ${echapper(s.sous_titre)}</span>` : ''}</div>
<table style="border-collapse:collapse;width:100%;font-size:14px">
<tr style="background:#073D27;color:#fff"><th style="${th};text-align:left">Quantité livrée</th>${s.colonnes.map((k) => `<th style="${th};text-align:center">${echapper(k.libelle)}</th>`).join('')}</tr>
${s.lignes.map((l) => `<tr><td style="${td};font-weight:600;color:#073D27">${echapper(l.palier)}</td>${s.colonnes.map((k) => {
    const v = l.prix[k.id], c = C.COULEUR_PRODUIT[k.produit];
    return `<td style="${td};text-align:center">${v === null || v === undefined ? '<span style="color:#5B636A;font-size:12px">Sur demande</span>'
      : `<span style="display:inline-block;min-width:120px;padding:3px 12px;border-radius:100px;background:${c.fond};color:${c.texte};font-weight:700">${nb(v)} €</span>`}</td>`;
  }).join('')}</tr>`).join('\n')}
</table>`).join('\n');
    const mentions = C.mentions(d.client.config);
    const libBase = (b) => `${jour ? 'Prix de base' : 'Barème DIREM'} ${NOM_BASE[b]} HT`;
    const grilleHtml = `${baremes.length ? `<p style="margin:0">${baremes.map((x) => `${libBase(x.b)} : <b>${x.v === null ? '—' : nb(x.v, dec) + ' ' + unite}</b>${varHtml(x.delta)}`).join('<br>')}</p>` : ''}
<p style="color:#5B636A;font-size:13px;margin-top:4px">${lots ? `Prix en euros hors taxes par litre, livrés : prix net = ${jour ? 'prix de base HT du jour' : 'barème DIREM HT de la semaine'} + majoration ou remise.` : 'Prix en euros hors taxes par m³ (1 000 litres), livrés.'}${jour ? ` Tarifs valables le ${valeurs.jour}.` : ''}</p>
${tables}
${mentions.length ? `<ul style="margin:18px 0;padding-left:18px;color:#1D2226;font-size:13.5px">${mentions.map((x) => `<li>${echapper(x)}</li>`).join('')}</ul>` : ''}`;

    // texte libre -> paragraphes HTML (échappés), balises remplacées, **gras**
    const paragraphes = (t) => t.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
      .map((p) => `<p>${echapper(remplir(p)).replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>')}</p>`).join('\n');
    const SIG = signature();
    const corps = SIG ? SIG.sansNomFinal(m.corps) : m.corps;
    const morceaux = corps.split('{grille}');
    const corpsHtml = morceaux.map(paragraphes).join(`\n${grilleHtml}\n`) + (morceaux.length === 1 ? `\n${grilleHtml}` : '');

    const html = `<div style="font-family:Poppins,Arial,sans-serif;color:#1D2226;font-size:15px;line-height:1.6;max-width:680px">
${bandeau}
${corpsHtml}
${SIG ? SIG.html({ images: d.images }) : `<p style="margin-top:0">Hympyr Energies · <a href="mailto:${MAIL}" style="color:#1F704F">${MAIL}</a> · ${TEL}</p>`}
<p style="color:#8A9096;font-size:11.5px;margin-top:18px">Vous recevez ce message chaque ${jour ? 'jour ouvré' : 'semaine'} en tant que contact de ${echapper(d.client.nom)} pour les tarifs Hympyr Energies. Pour ne plus le recevoir ou changer de destinataire, répondez à cet e-mail.
${jour ? (baremes.length ? 'Prix de base fixés chaque matin par Hympyr Energies.' : 'Prix révisés chaque jour ouvré.') : `Source du barème : ministère de la Transition écologique (DGEC), prix moyens${d.releve_le ? ` du vendredi ${C.dateFr(d.releve_le)}` : ''}.`}</p>
</div>`;

    const grilleTexte = [
      ...baremes.map((x) => `${libBase(x.b)} : ${x.v === null ? '—' : nb(x.v, dec) + (lots ? ' €/l' : ' €/m³')}`),
      ...(lots ? d.calcul.lots.map((l) => `  Lot ${l.lot} · ${l.designation}${l.ville ? ' · ' + l.ville : ''} : ${l.net_ht_l === null ? '—' : nb(l.net_ht_l, 5) + ' € HT/l'}`) : []),
      ...d.calcul.sections.flatMap((s) => [s.titre, ...s.lignes.map((l) => `  ${l.palier} : ${s.colonnes.map((k) => `${k.libelle} ${l.prix[k.id] === null ? 'sur demande' : nb(l.prix[k.id]) + ' €'}`).join(' · ')}`)]),
      ...mentions,
    ].join('\n');
    const texte = [remplir(corps.replace(/\*\*([^*\n]+)\*\*/g, '$1')).replace('{grille}', grilleTexte), SIG ? SIG.texte() : `${MAIL} · ${TEL}`].join('\n\n');
    return { sujet, html, texte, semaine, annee };
  }

  return { MODELE, MODELE_JOUR, modeleDefaut, BALISES, LIMITES, modele, verifier, composer };
});
