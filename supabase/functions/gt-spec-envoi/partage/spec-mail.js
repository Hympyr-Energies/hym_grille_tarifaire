/* =====================================================================
   Grilles spécifiques · e-mail envoyé au client avec sa cotation (demande de Quentin du 11/12/2026)
   Module pur (UMD) : la page s'en sert pour l'aperçu et la vérification du texte, la fonction Edge gt-spec-envoi
   pour l'envoi (copie dans supabase/functions/gt-spec-envoi/partage/, vérifiée par tests/spec.test.mjs).

   Le document qui fait foi est le fichier Excel du client, en pièce jointe : l'e-mail ne recopie aucun prix.
   Texte modifiable par grille (config.mail = { objet, corps }), balises remplacées à l'envoi :
     {grille} nom de la grille · {cotation} « du jeudi 10/12/2026 » ou « du mois de décembre 2026 »
     {date} 10/12/2026 (Colas : date de livraison ; Tarn : date de remise) · {pieces} « en pièce jointe, au format PDF » (selon les fichiers choisis)
   Mise en forme : ligne vide = nouveau paragraphe, retour à la ligne conservé, **texte** en gras.
   Pied fixe : signature Hympyr Energies « L'équipe approvisionnement » (js/mail-signature.js, 17/12/2026).
   d.images = 'cid' à l'envoi (images jointes en ligne), sinon dossier des PNG pour l'aperçu (assets/mail/).
   composer(d) -> { sujet, html, texte }
     d = { grille: { nom, modele, config }, cotation: { jour, saisie }, formats: ['xlsx', 'csv'], cible: 'client' | 'essai' | 'equipe', essai_a, variation }
     cible 'equipe' = garde-fou de l'envoi automatique : objet « [À VÉRIFIER] », seulement aux copies internes.
   ===================================================================== */
(function (racine, fabrique) {
  const api = fabrique();
  if (typeof module === 'object' && module.exports) module.exports = api; else racine.GT_SPEC_MAIL = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const TEL = '05 61 70 03 27';
  const MAIL = 'appro@hympyr.fr';
  const LIMITES = { objet: 200, corps: 4000 };
  // signature commune (js/mail-signature.js) : variable globale dans la page et la fonction Edge, require() sous Node
  const signature = () => (typeof self !== 'undefined' && self.GT_MAIL_SIGNATURE)
    || (typeof globalThis !== 'undefined' && globalThis.GT_MAIL_SIGNATURE)
    || (typeof require === 'function' ? require('./mail-signature.js') : null);
  const MODELE = {
    objet: 'Hympyr Energies · Cotation {cotation} · {grille}',
    corps: [
      'Bonjour,',
      '',
      'Veuillez trouver {pieces} notre cotation {cotation}.',
      '',
      `Pour toute question, répondez simplement à cet e-mail ou appelez le ${TEL}.`,
      '',
      'Bien cordialement,',
      "**L'équipe approvisionnement**",
    ].join('\n'),
  };
  const BALISES = [
    { k: 'grille', aide: 'Nom de la grille' },
    { k: 'cotation', aide: '« du jeudi 10/12/2026 » (date de cotation) ou « du mois de décembre 2026 »' },
    { k: 'date', aide: 'Colas : date de livraison · Tarn : date de remise · CCJ : date de la cotation' },
    { k: 'pieces', aide: '« en pièce jointe, au format Excel » selon les fichiers choisis' },
  ];
  const CONNUES = new Set(BALISES.map((b) => b.k));
  const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  const echapper = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const dateFr = (j) => { const x = /^(\d{4})-(\d{2})-(\d{2})/.exec(j || ''); return x ? `${x[3]}/${x[2]}/${x[1]}` : ''; };
  const jourFr = (j) => { const x = /^(\d{4})-(\d{2})-(\d{2})/.exec(j || ''); return x ? `${JOURS[new Date(Date.UTC(+x[1], +x[2] - 1, +x[3])).getUTCDay()]} ${dateFr(j)}` : ''; };
  const moisFr = (m) => { const x = /^(\d{4})-(\d{2})/.exec(m || ''); return x ? `${MOIS[+x[2] - 1]} ${x[1]}` : ''; };

  const modele = (config) => {
    const m = (config && config.mail) || {};
    const objet = String(m.objet || '').trim(), corps = String(m.corps || '').replace(/\r\n?/g, '\n').trim();
    return { objet: objet || MODELE.objet, corps: corps || MODELE.corps, perso: !!(objet || corps) };
  };
  /** Problèmes du texte de l'e-mail (vide = valide). Un champ vide reprend le texte par défaut. */
  function verifier(mail) {
    const e = [], objet = String((mail && mail.objet) || ''), corps = String((mail && mail.corps) || '');
    if (objet.length > LIMITES.objet) e.push(`Objet de l'e-mail : ${LIMITES.objet} caractères au plus.`);
    if (corps.length > LIMITES.corps) e.push(`Texte de l'e-mail : ${LIMITES.corps} caractères au plus.`);
    const inconnues = [...new Set([...(objet + '\n' + corps).matchAll(/\{([^{}\s]{1,30})\}/g)].map((x) => x[1]).filter((k) => !CONNUES.has(k)))];
    if (inconnues.length) e.push(`Balise inconnue : ${inconnues.map((k) => `{${k}}`).join(', ')}.`);
    return e;
  }
  // « en pièce jointe, au format PDF » · « en pièces jointes, aux formats PDF et Excel » · « …, au format Excel et en fichier CSV »
  const phrasePieces = (formats) => {
    const f = ['pdf', 'xlsx', 'csv'].filter((k) => (formats || []).includes(k));
    if (!f.length) f.push('xlsx');
    const fmt = f.filter((k) => k !== 'csv').map((k) => (k === 'pdf' ? 'PDF' : 'Excel'));
    const csv = f.includes('csv');
    const debut = f.length > 1 ? 'en pièces jointes' : 'en pièce jointe';
    const partie = fmt.length === 2 ? 'aux formats PDF et Excel' : fmt.length ? `au format ${fmt[0]}` : '';
    return `${debut}, ${[partie, csv ? 'en fichier CSV' : ''].filter(Boolean).join(fmt.length === 2 ? ', et ' : ' et ')}`;
  };

  function composer(d) {
    const g = d.grille, c = d.cotation || {}, s = c.saisie || {};
    const tarn = g.modele === 'tarn', colas = g.modele === 'colas';
    const mois = tarn ? (s.mois || String(c.jour || '').slice(0, 7)) : '';
    const valeurs = {
      grille: g.nom,
      // Colas (17/12/2026, Quentin) : {cotation} = date de cotation, {date} = date de livraison
      cotation: tarn ? `du mois de ${moisFr(mois)}` : `du ${jourFr(colas ? (s.date_cotation || c.jour) : c.jour)}`,
      date: dateFr(tarn ? (s.date_remise || c.jour) : colas ? (s.jour || c.jour) : c.jour),
      pieces: phrasePieces(d.formats),
    };
    const remplir = (t) => String(t).replace(/\{([a-z]+)\}/g, (x, k) => (k in valeurs ? valeurs[k] : x));
    const m = modele(g.config);
    const essai = d.cible === 'essai', equipe = d.cible === 'equipe';
    const sujet = ((essai ? '[ESSAI] ' : equipe ? '[À VÉRIFIER] ' : '') + remplir(m.objet)).replace(/\s+/g, ' ').trim();
    const bandeau = essai
      ? `<p style="padding:10px 14px;background:#E8F1FB;border-radius:6px;color:#1B4F8A;font-size:13px"><b>Envoi d'essai.</b> Ce message n'est parti qu'à ${echapper((d.essai_a || []).join(', ') || "l'équipe")} : le client ne l'a pas reçu. Voici exactement ce qu'il recevra.</p>`
      : equipe
        ? `<p style="padding:10px 14px;background:#FDECEA;border-radius:6px;color:#8A1C12;font-size:13px"><b>À vérifier avant envoi.</b> Envoi automatique retenu : un prix varie de ${echapper(d.variation || 'plus de 8 %')} par rapport à la cotation précédente. Le client n'a rien reçu. Si les prix sont bons, envoyez la cotation depuis l'outil (Archives › Envoyer au client). Voici exactement ce qu'il recevra.</p>`
        : '';
    const paragraphes = (t) => t.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
      .map((p) => `<p>${echapper(remplir(p)).replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>')}</p>`).join('\n');
    const SIG = signature();
    const corps = SIG ? SIG.sansNomFinal(m.corps) : m.corps;
    const html = `<div style="font-family:Poppins,Arial,sans-serif;color:#1D2226;font-size:15px;line-height:1.6;max-width:680px">
${bandeau}
${paragraphes(corps)}
${SIG ? SIG.html({ images: d.images }) : `<p style="margin-top:0">Hympyr Energies · <a href="mailto:${MAIL}" style="color:#1F704F">${MAIL}</a> · ${TEL}</p>`}
</div>`;
    const texte = [remplir(corps.replace(/\*\*([^*\n]+)\*\*/g, '$1')), SIG ? SIG.texte() : `${MAIL} · ${TEL}`].join('\n\n');
    return { sujet, html, texte };
  }

  return { MODELE, BALISES, LIMITES, modele, verifier, composer, phrasePieces };
});
