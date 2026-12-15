/* =====================================================================
   Grille tarifaire Hympyr Energies · PDF du devis client (A4 portrait, texte vectoriel, Poppins), 15/12/2026
   Reprend toutes les informations du gabarit papier (identité et mentions légales de l'entreprise, client et
   adresse de livraison, désignation, quantité, prix unitaire HT, taux et montant de TVA, totaux, paiement,
   RIB, conditions générales, mentions particulières du fioul) dans la charte Hympyr : Craie, Vert profond,
   Vert sauge, Poppins, rayons doux, nouveau logo. Ajoute ce qu'attend un devis : numéro, date, durée de
   validité, échéancier, zone « Bon pour accord ».
   Module pur : l'appelant fournit jsPDF, les polices (base64 ou null : Helvetica), le logo et le symbole.
   dessiner(jsPDF, d, { polices, logo, symbole }) -> doc
     d = { numero, date (ISO), fin (validité, ISO), client, produit_nom, variante_nom, additive, litres, urgence,
           ht_l, ttc_l, montants (GT_DEVIS.montants), mode, type, reglages (GT_DEVIS.normaliser), auteur }
   ===================================================================== */
(function (racine, fabrique) {
  const api = fabrique(racine);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else racine.GT_DEVIS_PDF = api;
})(typeof self !== 'undefined' ? self : this, function (racine) {
  'use strict';
  const DV = () => (typeof module === 'object' && module.exports ? require('./devis.js') : racine.GT_DEVIS);
  const K = { deep: '#073D27', action: '#1F704F', accent: '#28CB88', sauge: '#D5E7DC', graphite: '#1D2226', gris: '#5B636A',
    filet: '#DEDCD5', craie: '#F5F4F0', blanc: '#FFFFFF' };
  const W = 210, H = 297, M = 14;
  const rgb = h => h.replace('#', '').match(/../g).map(x => parseInt(x, 16));
  const teinte = (h, p) => '#' + rgb(h).map(v => Math.round(255 - (255 - v) * p).toString(16).padStart(2, '0')).join('');
  const txt = s => String(s ?? '').replace(/[\u00a0\u202f]/g, ' ').replace(/[’]/g, "'");

  function dessiner(JsPDF, d, res = {}) {
    const D = DV(), r = d.reglages, e = r.entreprise, m = d.montants, c = d.client;
    const eur = n => txt(D.eur(n)), fr = (n, k) => txt(D.fr(n, k));
    const doc = new JsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
    doc.setProperties({ title: `Devis ${d.numero} - ${e.nom}`, subject: `Devis ${d.numero} pour ${D.nomClient(c)}`, author: e.nom, creator: 'Grille tarifaire Hympyr' });
    let F = 'helvetica';
    const p = res.polices;
    if (p && p[0] && p[1] && p[2]) {
      doc.addFileToVFS('P-r.ttf', p[0]); doc.addFont('P-r.ttf', 'Poppins', 'normal');
      doc.addFileToVFS('P-sb.ttf', p[1]); doc.addFont('P-sb.ttf', 'Poppins', 'semibold');
      doc.addFileToVFS('P-b.ttf', p[2]); doc.addFont('P-b.ttf', 'Poppins', 'bold');
      F = 'Poppins';
    }
    const font = (style, size, color) => { doc.setFont(F, F === 'helvetica' && style === 'semibold' ? 'bold' : style); doc.setFontSize(size); doc.setTextColor(...rgb(color || K.graphite)); };
    const fill = col => doc.setFillColor(...rgb(col));
    const stroke = (col, w = .2) => { doc.setDrawColor(...rgb(col)); doc.setLineWidth(w); };
    const box = (x, y, w, h, rr, col, line) => { fill(col); if (line) { stroke(line[0], line[1]); doc.roundedRect(x, y, w, h, rr, rr, 'FD'); } else doc.roundedRect(x, y, w, h, rr, rr, 'F'); };
    const t = (s, x, y, o) => doc.text(txt(s), x, y, o);
    const label = (s, x, y, col) => { font('semibold', 6.4, col || K.action); doc.setCharSpace(.35); t(String(s).toUpperCase(), x, y); doc.setCharSpace(0); };
    const lignesDe = (s, w) => doc.splitTextToSize(txt(s), w);

    /* ---------- fond et décor ---------- */
    fill(K.blanc); doc.rect(0, 0, W, H, 'F');
    fill(K.craie); doc.rect(0, 0, W, 64, 'F');
    fill(teinte(K.accent, .10)); doc.circle(W + 8, -12, 58, 'F');
    fill(teinte(K.accent, .17)); doc.circle(W + 14, -20, 40, 'F');
    fill(K.accent); doc.rect(0, 64, W, .7, 'F');

    /* ---------- en-tête : logo, entreprise, titre ---------- */
    const lg = res.logo, lh = 10.5, lw = lg ? lh * lg.r : 0;
    if (lg) doc.addImage(lg.data, 'PNG', M, 14, lw, lh); else { font('bold', 18, K.deep); t(e.nom, M, 22); }
    font('normal', 7.6, K.gris);
    [e.adresse, e.cp_ville, `${e.tel} · ${e.email}`].forEach((s, i) => t(s, M, 33 + i * 4));
    font('semibold', 6.6, K.action);
    t('Fioul domestique · Gazole · GNR · AdBlue · Lubrifiants · Granulés de bois · Cuves de stockage', M, 47.5);

    font('bold', 30, K.deep); t('Devis', W - M, 25, { align: 'right' });
    const infos = [['N°', d.numero], ['Date', D.dateFr(d.date)], ['Valable jusqu\'au', D.dateFr(d.fin)]];
    if (c.code) infos.push(['Code client', c.code]);
    infos.forEach(([k, v], i) => {
      const y = 33 + i * 4.6;
      font('normal', 7.6, K.gris); t(k, W - M - 34, y, { align: 'right' });
      font('semibold', 8.4, K.graphite); t(v, W - M, y, { align: 'right' });
    });

    /* ---------- client et livraison ---------- */
    let y = 72;
    const bw = (W - 2 * M - 6) / 2, bh = 33;
    box(M, y, bw, bh, 3, K.craie);
    label('Client', M + 5, y + 6.5);
    font('semibold', 10.5, K.deep); t(D.nomClient(c), M + 5, y + 13);
    font('normal', 8, K.graphite);
    const contact = [c.email, c.tel].filter(Boolean);
    contact.forEach((s, i) => t(s, M + 5, y + 19 + i * 4.4));
    if (!contact.length) { font('normal', 8, K.gris); t('Particulier', M + 5, y + 19); }
    const x2 = M + bw + 6;
    box(x2, y, bw, bh, 3, K.blanc, [K.filet, .3]);
    label('Livraison à', x2 + 5, y + 6.5);
    font('semibold', 9.2, K.graphite); t(D.nomClient(c), x2 + 5, y + 13);
    font('normal', 8, K.graphite);
    [c.adresse, c.complement, `${c.cp} ${c.ville}`].filter(Boolean).forEach((s, i) => t(lignesDe(s, bw - 10)[0], x2 + 5, y + 18.4 + i * 4.3));

    /* ---------- désignation ---------- */
    y += bh + 9;
    const cols = [{ k: 'Désignation', x: M + 4, a: 'left' }, { k: 'Quantité', x: 118, a: 'right' }, { k: 'P.U. HT', x: 145, a: 'right' },
      { k: 'TVA', x: 160, a: 'right' }, { k: 'Total HT', x: W - M - 4, a: 'right' }];
    box(M, y, W - 2 * M, 8.5, 2.2, K.deep);
    font('semibold', 7.2, K.blanc); cols.forEach(col => t(col.k, col.x, y + 5.6, { align: col.a }));
    y += 8.5;
    const ligne = (titre, sous, qte, pu, tva, total, haut) => {
      stroke(K.filet, .25); doc.line(M, y + haut, W - M, y + haut);
      font('semibold', 9, K.graphite); t(titre, M + 4, y + 6.4);
      font('normal', 7.2, K.gris); sous.forEach((s, i) => t(s, M + 4, y + 10.6 + i * 3.8));
      font('normal', 8.6, K.graphite);
      if (qte) t(qte, 118, y + 6.4, { align: 'right' });
      if (pu) t(pu, 145, y + 6.4, { align: 'right' });
      t(tva, 160, y + 6.4, { align: 'right' });
      font('semibold', 9, K.graphite); t(total, W - M - 4, y + 6.4, { align: 'right' });
      y += haut;
    };
    const sousProduit = [`${d.urgence ? 'Livraison dans la journée (forfait dépannage) · ' : ''}Tarif en vigueur le ${D.dateFr(d.date)}`,
      `Soit ${fr(d.ttc_l, 4)} € TTC le litre (${fr(d.ht_l, 4)} € HT)`];
    ligne(d.produit_nom, sousProduit, `${fr(d.litres, 0)} L`, `${fr(d.ht_l, 4)} €`, `${fr(m.taux_tva, 0)} %`, eur(m.produit_ht), 18);
    if (m.majoration) ligne(`Majoration paiement en ${d.type.toLowerCase()}`, [`${fr(m.majoration, 2)} % du montant TTC · ${d.mode}`], '', '', `${fr(m.taux_tva, 0)} %`, eur(m.majoration_ht), 14);

    /* ---------- paiement et totaux ---------- */
    y = Math.max(y + 8, 160);
    const tw = 74, tx = W - M - tw;
    const rangs = [['Total HT', eur(m.total_ht)], [`TVA ${fr(m.taux_tva, 0)} %`, eur(m.tva)], ['Total TTC', eur(m.total_ttc)]];
    if (m.majoration) rangs.splice(2, 0, [`dont majoration ${fr(m.majoration, 2)} %`, eur(m.majoration_ttc) + ' TTC']);
    const th = 9 + rangs.length * 6.2 + 15;
    box(tx, y, tw, th, 3.2, K.craie);
    rangs.forEach(([k, v], i) => {
      const yy = y + 8 + i * 6.2, fort = k === 'Total TTC';
      font(fort ? 'semibold' : 'normal', 8.4, fort ? K.graphite : K.gris); t(k, tx + 5, yy);
      font(fort ? 'bold' : 'semibold', fort ? 9.4 : 8.6, K.graphite); t(v, tx + tw - 5, yy, { align: 'right' });
    });
    box(tx, y + th - 14, tw, 14, 3.2, K.deep); fill(K.deep); doc.rect(tx, y + th - 14, tw, 4, 'F');
    font('semibold', 7.4, K.sauge); doc.setCharSpace(.3); t('NET À PAYER', tx + 5, y + th - 5.3); doc.setCharSpace(0);
    font('bold', 14, K.blanc); t(eur(m.total_ttc), tx + tw - 5, y + th - 4.8, { align: 'right' });

    const pw = W - 2 * M - tw - 6;
    box(M, y, pw, th, 3.2, K.blanc, [K.filet, .3]);
    label('Paiement', M + 5, y + 7);
    font('semibold', 10, K.deep); t(`${d.mode} · ${d.type}`, M + 5, y + 14);
    font('normal', 8, K.graphite); lignesDe(D.texteEcheancier(m), pw - 10).forEach((s, i) => t(s, M + 5, y + 20 + i * 4));
    font('normal', 7, K.gris);
    t(m.echeances > 1 ? 'Première échéance à la livraison, les suivantes de mois en mois.' : 'À régler à la livraison, net sans escompte.', M + 5, y + th - 5);

    /* ---------- RIB ---------- */
    y += th + 5;
    box(M, y, W - 2 * M, 11, 2.6, teinte(K.sauge, .55));
    label('Coordonnées bancaires', M + 5, y + 4.6, K.deep);
    font('normal', 7.2, K.graphite);
    t(`IBAN ${e.iban} · BIC ${e.bic} · ${e.banque} · RIB ${e.rib}`, M + 5, y + 8.6);

    /* ---------- bon pour accord ---------- */
    y += 16;
    box(M, y, W - 2 * M, 25, 3, K.blanc, [K.filet, .3]);
    label('Bon pour accord', M + 5, y + 6.5);
    font('normal', 7.4, K.gris);
    t('Date, signature et mention manuscrite « Bon pour accord ».', M + 5, y + 11.5);
    t(`Établi par ${d.auteur || e.nom}`, M + 5, y + 21);
    stroke(K.filet, .3); doc.setLineDashPattern([1, 1.2], 0); doc.line(W / 2 + 6, y + 20.5, W - M - 6, y + 20.5); doc.setLineDashPattern([], 0);
    font('normal', 6.8, K.gris); t('Signature du client', W / 2 + 6, y + 23.6);

    /* ---------- conditions et mentions ---------- */
    y += 30;
    font('normal', 6, K.gris);
    const conds = lignesDe(r.cgv, W - 2 * M), ments = lignesDe(r.mentions, W - 2 * M);
    conds.forEach((s, i) => t(s, M, y + i * 2.9)); y += conds.length * 2.9 + 1.2;
    ments.forEach((s, i) => t(s, M, y + i * 2.9));

    /* ---------- pied : identité légale ---------- */
    fill(K.deep); doc.rect(0, H - 11, W, 11, 'F');
    if (res.symbole) doc.addImage(res.symbole.data, 'PNG', W - M - 6, H - 9, 6, 6);
    font('normal', 6.4, K.sauge);
    t(`${e.nom} · ${e.forme} · ${e.rcs} · SIRET ${e.siret} · TVA ${e.tva} · APE ${e.ape}`, M, H - 6.6);
    t(`${e.adresse}, ${e.cp_ville} · ${e.tel} · ${e.email} · ${e.site}`, M, H - 3.4);
    return doc;
  }
  return { dessiner, W, H };
});
