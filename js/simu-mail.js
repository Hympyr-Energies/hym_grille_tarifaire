/* =====================================================================
   Grille tarifaire Hympyr Energies · e-mail « devis » du simulateur de prix (15/12/2026)
   Fichier pur, partagé par la page (aperçu) et la fonction Edge gt-simu-envoi (copie dans
   supabase/functions/gt-simu-envoi/partage/, identique, vérifiée par tests/simulateur.test.mjs).
   Entrée : la simulation calculée par GT_CALCUL.simuler (recalculée par le serveur, jamais reçue de la page).
   Document client : aucun indice interne (PRFOD, PRGNR, FOD1…), seulement des produits et des prix.
   ===================================================================== */
(function (racine, fabrique) {
  const api = fabrique();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else racine.GT_SIMU_MAIL = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fr = (n, d) => (+n).toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d }).replace(/[  ]/g, ' ');
  const eur = n => fr(n, 2) + ' €';
  const litre = n => fr(n, 4) + ' €';
  const dateFr = iso => { if (!iso) return ''; const [a, m, j] = String(iso).slice(0, 10).split('-'); return `${j}/${m}/${a}`; };
  const NOMS_COURTS = { fioul: 'fioul domestique', gnr_tp: 'GNR', gnr_agri: 'GNR agricole', gasoil: 'gasoil' };
  const VERT = '#073D27', ACCENT = '#1F704F', GRIS = '#5B6670', LIGNE = '#E3E9E5';

  /* sim : résultat de simuler() ; opts : { produit, fin, tva, signataire } */
  function composer(sim, { produit, fin, tva = 20, signataire = '' } = {}) {
    const vol = fr(sim.litres, 0) + ' litres';
    const sujet = `Votre tarif Hympyr Energies : ${vol} de ${NOMS_COURTS[produit] || 'carburant'}${sim.urgence ? ' (livraison dans la journée)' : ''}`;
    const lignes = sim.variantes.map(v => v.mode === 'prix'
      ? `<tr><td style="padding:12px 10px;border-bottom:1px solid ${LIGNE};font-weight:600;color:${VERT}">${esc(v.nom)}</td>
          <td style="padding:12px 10px;border-bottom:1px solid ${LIGNE};text-align:right;white-space:nowrap">${litre(v.ttc_l)}<br><span style="color:${GRIS};font-size:12px">${litre(v.ht_l)} HT</span></td>
          <td style="padding:12px 10px;border-bottom:1px solid ${LIGNE};text-align:right;white-space:nowrap;font-weight:700;color:${VERT};font-size:16px">${eur(v.total_ttc)}<br><span style="color:${GRIS};font-size:12px;font-weight:400">${eur(v.total_ht)} HT</span></td></tr>`
      : `<tr><td style="padding:12px 10px;border-bottom:1px solid ${LIGNE};font-weight:600;color:${VERT}">${esc(v.nom)}</td>
          <td colspan="2" style="padding:12px 10px;border-bottom:1px solid ${LIGNE};text-align:right;color:${GRIS}">Nous consulter</td></tr>`).join('');
    const validite = fin ? `Prix valables jusqu'au ${dateFr(fin)}, sous réserve de disponibilité.` : 'Prix sous réserve de disponibilité.';
    const html = `<!doctype html><html lang="fr"><body style="margin:0;background:#F4F7F5;font-family:Poppins,Segoe UI,Arial,sans-serif;color:#1D2226">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F7F5;padding:24px 0"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#fff;border-radius:14px;overflow:hidden">
<tr><td style="background:${VERT};padding:22px 28px;color:#fff;font-size:20px;font-weight:700;letter-spacing:.01em">Hympyr Energies</td></tr>
<tr><td style="padding:28px">
<p style="margin:0 0 14px;font-size:15px">Bonjour,</p>
<p style="margin:0 0 20px;font-size:15px;line-height:1.55">Suite à votre demande, voici notre tarif pour une livraison de <b>${vol}</b>${sim.urgence ? ' <b>dans la journée</b>' : ''}.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px">
<tr><th style="text-align:left;padding:8px 10px;border-bottom:2px solid ${ACCENT};color:${GRIS};font-size:12px;font-weight:600">Produit</th>
<th style="text-align:right;padding:8px 10px;border-bottom:2px solid ${ACCENT};color:${GRIS};font-size:12px;font-weight:600">Prix TTC au litre</th>
<th style="text-align:right;padding:8px 10px;border-bottom:2px solid ${ACCENT};color:${GRIS};font-size:12px;font-weight:600">Total TTC · ${vol}</th></tr>
${lignes}</table>
<p style="margin:18px 0 0;font-size:13px;color:${GRIS};line-height:1.55">${validite} TVA ${fr(tva, 0)} % comprise dans les prix TTC.</p>
<p style="margin:22px 0 0;font-size:15px;line-height:1.55">Pour commander, il vous suffit de répondre à cet e-mail.</p>
<p style="margin:22px 0 0;font-size:15px;line-height:1.55">Bien cordialement,<br><b>${esc(signataire || 'L\'équipe Hympyr Energies')}</b><br><span style="color:${GRIS}">Hympyr Energies</span></p>
</td></tr></table></td></tr></table></body></html>`;
    const texte = [`Bonjour,`, ``, `Suite à votre demande, voici notre tarif pour une livraison de ${vol}${sim.urgence ? ' dans la journée' : ''} :`,
      ...sim.variantes.map(v => v.mode === 'prix' ? `- ${v.nom} : ${litre(v.ttc_l)} TTC le litre, total ${eur(v.total_ttc)} TTC (${eur(v.total_ht)} HT)` : `- ${v.nom} : nous consulter`),
      ``, `${validite} TVA ${fr(tva, 0)} % comprise dans les prix TTC.`, `Pour commander, il vous suffit de répondre à cet e-mail.`, ``, `Bien cordialement,`, signataire || 'L\'équipe Hympyr Energies', 'Hympyr Energies'].join('\n');
    return { sujet, html, texte };
  }
  return { composer };
});
