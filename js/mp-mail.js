/* Marchés publics — e-mail des tarifs envoyé à une collectivité depuis appro@hympyr.fr.
   Module partagé (UMD) : aperçu dans la page, envoi par la fonction Edge gt-mp-envoi (copie dans partage/, vérifiée par les tests).
   Contenu demandé le 23/12/2026 : la grille publique (HT et TTC) et, pour chaque produit, le barème, la remise et le prix net.
   Document client : ni comparaison DGEC, ni mention interne.
   composer(M, d) -> { sujet, html } ; d = { marche, bareme, lignes (GT_MP.calculer), cible: 'client' | 'essai' | 'equipe', ecarts, images } */
(function (racine, fabrique) {
  const api = fabrique();
  if (typeof module === 'object' && module.exports) module.exports = api; else racine.GT_MP_MAIL = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const signature = () => (typeof self !== 'undefined' && self.GT_MAIL_SIGNATURE) || (typeof globalThis !== 'undefined' && globalThis.GT_MAIL_SIGNATURE)
    || (typeof require === 'function' ? require('./mail-signature.js') : null);
  const ech = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const POLICE = 'font-family:Poppins,Arial,sans-serif;font-size:14px;color:#1D2226';

  function tableau(entetes, lignes) {
    const large = entetes.length > 5, marge = large ? '9px 7px' : '9px 12px';
    const c = (t, i, th) => `<${th ? 'th' : 'td'} style="${POLICE};padding:${marge};border-bottom:1px solid #DEDCD5;text-align:${i ? 'right' : 'left'};white-space:nowrap;vertical-align:middle;${large ? 'font-size:13px;' : ''}${th ? 'font-size:12px;color:#FFFFFF;background:#073D27' : ''}">${t}</${th ? 'th' : 'td'}>`;
    return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin:8px 0 22px;width:100%;max-width:${large ? 800 : 680}px"><tr>${entetes.map((t, i) => c(ech(t).replace('\n', '<br>'), i, true)).join('')}</tr>${lignes.map(l => `<tr>${l.map((t, i) => c(t, i)).join('')}</tr>`).join('')}</table>`;
  }

  function composer(M, d) {
    const jour = M.jourFr(d.bareme.date_application), e = v => M.format(v) + ' €';
    const base = `Hympyr Energies · Tarifs du ${jour} · ${d.marche.nom}`;
    const sujet = (d.cible === 'essai' ? '[ESSAI] ' : d.cible === 'equipe' ? '[À VÉRIFIER] ' : '') + base;
    const bandeau = d.cible === 'essai' ? 'Essai interne : cet e-mail n\'est pas parti chez le client.'
      : d.cible === 'equipe' ? `Rien n'est parti chez le client : ${(d.ecarts || []).map(x => `${M.PRODUIT[x.k].nom} ${x.v > 0 ? '+' : ''}${M.format(x.v * 100, 1)} %`).join(', ')} par rapport au barème précédent. Vérifiez, puis envoyez depuis l'outil (Marchés publics).` : '';
    const visibles = M.produitsMarche(d.marche), publics = M.PRODUITS.filter(p => visibles.includes(p.k) && M.num(d.bareme.prix[p.k])).map(p => [ech(p.nom), e(d.bareme.prix[p.k]), e(M.ttc(d.bareme.prix[p.k]))]);
    const remises = M.colonnesRemise(d.lignes), vol = M.avecVolume(d.lignes);
    const nets = d.lignes.map(l => [ech(M.nomLigne(l)), ...(vol ? [ech(l.volume || '—')] : []), e(l.bareme_ht), ...remises.map(c => c.v(l) ? `− ${e(c.v(l))}` : e(0)), `<b>${e(l.net_ht)}</b>`, e(l.net_ttc)]);
    const SIG = signature();
    const html = `<div style="${POLICE};font-size:15px;line-height:1.6;max-width:680px">
${bandeau ? `<p style="background:#FFF3D6;border-left:4px solid #E3B505;padding:10px 14px;margin:0 0 18px"><b>${ech(bandeau)}</b></p>` : ''}
<p>Bonjour,</p>
<p>Voici vos tarifs applicables à compter du <b>${ech(jour)}</b> (${ech(d.marche.reference)}). Tous les prix sont en euros par m³ (1 000 litres).</p>
<p style="margin-bottom:0"><b>Vos prix nets</b></p>
${tableau([d.lignes.some(l => l.site) ? 'Site' : 'Produit', ...(vol ? ['Volume par\ncommande'] : []), 'Barème HT', ...remises.map(c => c.t), 'Prix net HT', 'Prix net TTC'], nets)}
<p style="margin-bottom:0"><b>Barème public Hympyr Energies</b></p>
${tableau(['Produit', 'Prix HT', 'Prix TTC'], publics)}
<p>Le détail est joint en PDF. Pour commander, répondez à cet e-mail ou appelez le 05 61 70 03 27.</p>
<p>Bien cordialement,</p>
${SIG ? SIG.html({ images: d.images }) : ''}
</div>`;
    return { sujet, html };
  }
  return { composer };
});
