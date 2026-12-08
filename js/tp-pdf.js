/* =====================================================================
   Grille chantiers TP et SMDEA · export PDF (A4 paysage, texte vectoriel, Poppins)
   Même gabarit que la grille tarifaire générale (js/pdf.js) : fond Craie, logo Hympyr Energies,
   encadré Vert profond en haut à droite (ici la semaine), pastilles de variation vertes / rouges.
   - Grille chantiers : document interne et confidentiel (les prix de chaque client y figurent).
     Fichier grille_chantiers_S49_2026.pdf
   - SMDEA : bordereau de prix destiné au client, sans mention interne. Fichier smdea_S49_2026.pdf
   Les deux se reconstruisent à l'identique depuis la semaine enregistrée.
   ===================================================================== */
(function () {
  'use strict';
  const TP = window.GT_TP;

  async function preparer(titre, sujet) {
    const O = window.GT_PDF.outils, { K, W, H, M, rgb, teinte, txt } = O;
    await O.charger();
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape', compress: true });
    doc.setProperties({ title: titre, subject: sujet, author: 'Hympyr Energies', creator: 'Grille tarifaire Hympyr' });
    let F = 'helvetica';
    const [r, sb, b] = await Promise.all(['Poppins-Regular.ttf', 'Poppins-SemiBold.ttf', 'Poppins-Bold.ttf'].map(O.police));
    if (r && sb && b) {
      doc.addFileToVFS('P-r.ttf', r); doc.addFont('P-r.ttf', 'Poppins', 'normal');
      doc.addFileToVFS('P-sb.ttf', sb); doc.addFont('P-sb.ttf', 'Poppins', 'semibold');
      doc.addFileToVFS('P-b.ttf', b); doc.addFont('P-b.ttf', 'Poppins', 'bold');
      F = 'Poppins';
    }
    const font = (style, size, color) => { doc.setFont(F, F === 'helvetica' && style === 'semibold' ? 'bold' : style); doc.setFontSize(size); doc.setTextColor(...rgb(color || K.graphite)); };
    const fill = c => doc.setFillColor(...rgb(c));
    const stroke = (c, w = .2) => { doc.setDrawColor(...rgb(c)); doc.setLineWidth(w); };
    const box = (x, y, w, h, rr, c, line) => { fill(c); if (line) { stroke(line[0], line[1]); doc.roundedRect(x, y, w, h, rr, rr, 'FD'); } else doc.roundedRect(x, y, w, h, rr, rr, 'F'); };
    const ajuste = (t, w, taille, min, lignes, style) => { let s = taille, l; do { font(style, s); l = doc.splitTextToSize(txt(t), w); s -= .2; } while (l.length > lignes && s > min); return { l: l.slice(0, lignes), s: s + .2 }; };
    function pastille(xDroite, y, delta, dec) { // delta déjà dans l'unité affichée
      const up = delta > 0, down = delta < 0, coul = up ? K.hausse : down ? K.baisse : K.neutre;
      const lib = up ? '+' + txt(TP.format(delta, dec)) + ' €' : down ? '−' + txt(TP.format(-delta, dec)) + ' €' : 'Inchangé';
      font('semibold', 6.8, K.blanc);
      const w = doc.getTextWidth(lib) + 9.6, h = 5.2;
      box(xDroite - w, y, w, h, 2.6, coul); fill(K.blanc);
      const cx = xDroite - w + 3.7, cy = y + h / 2;
      if (up) doc.triangle(cx - 1.7, cy + 1.1, cx + 1.7, cy + 1.1, cx, cy - 1.4, 'F');
      else if (down) doc.triangle(cx - 1.7, cy - 1.1, cx + 1.7, cy - 1.1, cx, cy + 1.4, 'F');
      else { doc.rect(cx - 1.5, cy - .9, 3, .55, 'F'); doc.rect(cx - 1.5, cy + .35, 3, .55, 'F'); }
      doc.text(lib, xDroite - w + 6.6, cy + 1.15);
      return w;
    }
    fill(K.craie); doc.rect(0, 0, W, H, 'F');
    fill(teinte(K.accent, .10)); doc.circle(-6, -10, 60, 'F');
    fill(teinte(K.accent, .16)); doc.circle(-14, -18, 44, 'F');
    const lg = await O.logo(new URL('assets/hympyr-energies-fonce.svg', location.href).href);
    const lh = 11, lw = lg ? lh * lg.r : 60;
    if (lg) doc.addImage(lg.data, 'PNG', M, M, lw, lh);
    else { font('bold', 16, K.deep); doc.text('HYMPYR ENERGIES', M, M + 8); }
    return { doc, font, fill, stroke, box, ajuste, pastille, lw, O, K, W, H, M, txt, teinte };
  }

  /* Encadré de la semaine, en haut à droite (même place et même style que la période de la grille générale) */
  function encadreSemaine(P, g, pied) {
    const { doc, font, fill, box, K, W, M, teinte } = P;
    const pw = 74, ph = 31, px = W - M - pw, py = M;
    box(px, py, pw, ph, 4, K.deep);
    fill(K.action); doc.roundedRect(px, py + ph - 9.5, pw, 9.5, 4, 4, 'F'); doc.rect(px, py + ph - 9.5, pw, 4, 'F');
    font('semibold', 6.4, K.accent); doc.text('BARÈME DIREM', px + pw / 2, py + 6.8, { align: 'center', charSpace: .45 });
    font('bold', 15, K.blanc); doc.text(`Semaine ${g.semaine} · ${g.annee}`, px + pw / 2, py + 14.6, { align: 'center' });
    font('normal', 6.8, teinte(K.sauge, 1)); doc.text(`Publié le lundi ${TP.dateFr(g.lundi)}`, px + pw / 2, py + 19.4, { align: 'center' });
    font('normal', 6.4, K.blanc); doc.text(P.txt(pied), px + pw / 2, py + ph - 3.7, { align: 'center' });
    return { px, pw, ph, py };
  }
  function piedDePage(P, gauche, droite, interne) {
    const { doc, font, fill, stroke, K, W, H, M } = P;
    stroke(K.filet, .3); doc.line(M, H - M - 4.2, W - M, H - M - 4.2);
    if (interne) {
      fill(K.deep); doc.roundedRect(M, H - M - 2.4, 2.6, 2.6, .6, .6, 'F');
      font('semibold', 6.6, K.deep); doc.text('Document interne et confidentiel', M + 4.2, H - M - .3);
      font('normal', 6.6, K.gris); doc.text(P.txt(gauche), M + 4.2 + doc.getTextWidth('Document interne et confidentiel') + .4, H - M - .3);
    } else { font('normal', 6.6, K.gris); doc.text(P.txt(gauche), M, H - M - .3); }
    font('normal', 6.6, K.gris); doc.text(P.txt(droite), W - M, H - M - .3, { align: 'right' });
  }
  const nomFichier = (pref, g) => `${pref}_S${String(g.semaine).padStart(2, '0')}_${g.annee}.pdf`;
  function sortie(doc, nom) {
    const uri = doc.output('datauristring');
    return { blob: doc.output('blob'), base64: uri.slice(uri.indexOf(',') + 1), nom };
  }

  /* ---------- grille chantiers ---------- */
  async function chantiers(g, prec, unite = 'm3') {
    const titre = 'Grille Chantiers TP - Hympyr Energies';
    const P = await preparer(titre, `Grille chantiers TP, semaine ${g.semaine} ${g.annee} · document interne et confidentiel`);
    const { doc, font, fill, stroke, box, pastille, lw, K, W, H, M, txt, teinte } = P;
    const m3 = unite !== 'l', dec = m3 ? 2 : 5, conv = v => m3 ? v : v / 1000, uLib = m3 ? '€ HT / m³' : '€ HT / l';
    const prix = v => txt(TP.format(conv(v), dec)) + ' €';

    // badge confidentiel, titre
    font('semibold', 6.4, K.blanc);
    const conf = 'DOCUMENT INTERNE · CONFIDENTIEL', cwr = doc.getTextWidth(conf) + conf.length * .28 + 10;
    box(M + lw + 6, M + 2.6, cwr, 5.8, 2.9, K.deep);
    fill(K.accent); doc.circle(M + lw + 9.2, M + 5.5, .9, 'F');
    doc.text(conf, M + lw + 11.4, M + 6.6, { charSpace: .28 });
    font('bold', 17, K.deep); doc.text(titre, M, M + 22);
    font('semibold', 8.6, K.action); doc.text('TARIFS HT · CHANTIERS TRAVAUX PUBLICS', M, M + 27.6, { charSpace: .2 });
    font('normal', 7.8, K.gris);
    doc.text(txt(`Prix en ${uLib} · barème HT = barème DIREM TTC ÷ ${TP.format(1 + g.tva / 100, 1)} · PGNRD, PGOD, PFODD = barèmes GNR, gazole et fioul domestique HT`), M, M + 32);

    const S = encadreSemaine(P, g, g.releve_le ? `Prix moyens du vendredi ${TP.dateFr(g.releve_le)}` : (g.source === 'auto' ? 'Récupéré auprès du ministère' : 'Barème saisi'));

    // les trois barèmes, en bandeau sous l'en-tête
    const bh = 15, by = S.py + S.ph + 5, gapB = 4, bw = (W - 2 * M - 2 * gapB) / 3;
    TP.BAREMES.forEach((b, i) => {
      const x = M + i * (bw + gapB), ba = g.calcul.bases[b.base];
      box(x, by, bw, bh, 3.4, K.blanc, [K.filet, .25]);
      fill(b.couleur); doc.roundedRect(x + 3, by + 3, 1.2, bh - 6, .6, .6, 'F');
      font('semibold', 6.2, K.action); doc.text(`BARÈME ${b.nom.toUpperCase()} · ${b.base}`, x + 6.5, by + 5.6, { charSpace: .3 });
      font('bold', 11.5, K.deep); doc.text(prix(ba.ht_m3), x + 6.5, by + 11.8);
      const lv = doc.getTextWidth(prix(ba.ht_m3));
      font('normal', 6.4, K.gris); doc.text(txt(`${uLib} · ${TP.format(ba.ttc_l, 4)} € TTC / l`), x + 6.5 + lv + 2.5, by + 11.6);
      if (prec) {
        const pb = prec.calcul.bases[b.base];
        pastille(x + bw - 3, by + 2.6, TP.arr(conv(ba.ht_m3 - pb.ht_m3), dec), dec);
        font('normal', 5.8, K.gris); doc.text(`vs semaine ${prec.semaine}`, x + bw - 3, by + bh - 2.6, { align: 'right' });
      }
    });

    // tableau
    let y = by + bh + 5;
    const x0 = M, wTot = W - 2 * M, cols = [{ t: 'CHANTIER', w: 84 }, { t: 'PALIER', w: 50 }, { t: 'PRODUIT', w: 28 }, { t: `PRIX ${uLib.toUpperCase()}`, w: 58, r: true }, { t: prec ? `ÉCART VS SEMAINE ${prec.semaine}` : 'ÉCART', w: wTot - 84 - 50 - 28 - 58, r: true }];
    const cx = [x0]; cols.forEach((c, i) => cx.push(cx[i] + c.w));
    box(x0, y, wTot, 8, 2.6, K.deep);
    font('bold', 7.4, K.blanc);
    cols.forEach((c, i) => doc.text(c.t, c.r ? cx[i + 1] - 5 : cx[i] + 5, y + 5.3, { align: c.r ? 'right' : 'left', charSpace: .35 }));
    y += 9.2;
    const lignes = g.calcul.lignes, nb = lignes.reduce((a, c) => a + c.lignes.length, 0);
    const dispo = H - M - 8 - y - (lignes.length - 1) * 1.2;
    const rh = Math.max(5.2, Math.min(8.2, dispo / nb));
    const prev = {}; if (prec) prec.calcul.lignes.forEach(c => c.lignes.forEach(l => { prev[l.id] = l.ht_m3; }));
    lignes.forEach((c, ci) => {
      const h = c.lignes.length * rh;
      box(x0, y, wTot, h, 2.2, ci % 2 ? K.blanc : teinte(K.sauge, .35));
      if (c.lignes.length > 1) { fill(K.accent); doc.roundedRect(x0 + 1.4, y + 1.6, 1, h - 3.2, .5, .5, 'F'); }
      const a = P.ajuste(c.nom, cols[0].w - 9, 8.6, 6.6, 2, 'bold'); font('bold', a.s, K.deep);
      const ty = y + h / 2 + (a.l.length === 1 ? 1.1 : -.6);
      a.l.forEach((t, j) => doc.text(t, x0 + 5, ty + j * a.s * .42));
      c.lignes.forEach((l, li) => {
        const yy = y + li * rh;
        if (li) { stroke(K.filet, .2); doc.line(cx[1] + 2, yy, x0 + wTot - 2, yy); }
        font('normal', 7.8, K.graphite); doc.text(txt(l.palier || '—'), cx[1] + 5, yy + rh / 2 + 1);
        etiquetteProduit(P, l, cx[2] + 5, yy, rh);
        if (l.ht_m3 === null || l.ht_m3 === undefined) {
          font('semibold', 7, K.gris); doc.text('SUR DEMANDE', cx[4] - 5, yy + rh / 2 + 1, { align: 'right', charSpace: .3 });
        } else {
          pastillePrix(P, l, cx[3] + 3, cx[4] - 3, yy, rh, prix(l.ht_m3), 9.2);
          if (prev[l.id] !== undefined && prev[l.id] !== null) pastille(cx[5] - 5, yy + (rh - 5.2) / 2, TP.arr(conv(l.ht_m3 - prev[l.id]), dec), dec);
        }
      });
      y += h + 1.2;
    });
    piedDePage(P, ' · réservé aux équipes Hympyr Energies : ne pas transmettre la grille complète à un client', `Source du barème : ministère de la Transition écologique (DGEC) · Hympyr Energies · semaine ${g.semaine}`, true);
    return sortie(doc, nomFichier('grille_chantiers', g));
  }

  /* Produit de la ligne : petite étiquette teintée (GNR, FOD, Gazole) */
  const TEXTE_ETIQUETTE = { gnr: '#B85F0A', fod: '#A11F1F', gazole: '#7A5F00' };
  function etiquetteProduit(P, ligne, x, y, rh) {
    const { doc, font, fill, teinte } = P, k = TP.produitDeLigne(ligne);
    if (!k) return;
    const lib = TP.PRODUIT[k].nom.toUpperCase();
    font('bold', 6.4, TEXTE_ETIQUETTE[k]);
    const w = doc.getTextWidth(lib) + .2 * Math.max(0, lib.length - 1) + 5, h = Math.min(4.2, rh - 1.6), py = y + (rh - h) / 2;
    fill(teinte(TP.COULEUR_PRODUIT[k].fond, .2)); doc.roundedRect(x, py, w, h, h / 2, h / 2, 'F');
    doc.text(lib, x + 2.5, py + h / 2 + .8, { charSpace: .2 });
  }

  /* Prix dans une pastille à la couleur du produit (GNR orange, FOD rouge, gazole jaune ; neutre pour un prix saisi).
     Largeur de la colonne, hauteur au plus juste, centrée dans la ligne : deux pastilles ne se touchent jamais. */
  function pastillePrix(P, ligne, x1, x2, y, rh, texte, taille) {
    const { doc, font, fill, K, teinte } = P;
    const c = TP.COULEUR_PRODUIT[TP.produitDeLigne(ligne)];
    const h = Math.min(5.6, rh - 1.4), py = y + (rh - h) / 2;
    fill(c ? c.fond : teinte(K.deep, .1));
    doc.roundedRect(x1, py, x2 - x1, h, h / 2, h / 2, 'F');
    font('bold', Math.min(taille, h * 1.75), c ? c.texte : K.deep);
    doc.text(texte, (x1 + x2) / 2, py + h / 2 + Math.min(taille, h * 1.75) * .125, { align: 'center' });
  }

  /* ---------- SMDEA ---------- */
  async function smdea(g, unite = 'l') {
    const titre = 'Accord-cadre SMDEA - Hympyr Energies';
    const P = await preparer(titre, `Bordereau de prix SMDEA, barème DIREM du ${TP.dateFr(g.lundi)}`);
    const { doc, font, box, K, W, H, M, txt, teinte } = P;
    const m3 = unite === 'm3', dec = m3 ? 2 : 5, u = m3 ? 'HT/m³' : 'HT/l';
    const conv = v => m3 ? v * 1000 : v;

    font('bold', 17, K.deep); doc.text('Accord-cadre SMDEA', M, M + 22);
    font('semibold', 8.6, K.action); doc.text('FOURNITURE DE GAZOLE ET DE GNR SUPÉRIEURS LIVRÉS EN CUVE', M, M + 27.6, { charSpace: .2 });
    font('normal', 7.8, K.gris);
    doc.text(txt(`Prix ${m3 ? 'au m³ (1 000 litres)' : 'au litre'} hors TVA · prix net = barème DIREM de la semaine + majoration ou remise accordée en euros`), M, M + 32);
    const S = encadreSemaine(P, g, g.releve_le ? `Prix moyens du vendredi ${TP.dateFr(g.releve_le)}` : 'Prix moyens hebdomadaires');
    void S;

    const lots = g.smdea, calc = Object.fromEntries(g.calcul.smdea.map(x => [x.lot, x]));
    let y = M + 31 + 7;
    const wTot = W - 2 * M;
    const cols = [
      { t: ['LOTS'], w: 17 }, { t: ['DÉSIGNATION'], w: 96 }, { t: ['QUANTITÉ MIN.', 'ANNUELLE (L)'], w: 24, r: true }, { t: ['QUANTITÉ MAX.', 'ANNUELLE (L)'], w: 24, r: true },
      { t: ['BARÈME DIREM', `DU ${TP.dateFr(g.lundi)} ${u}`], w: 32, r: true, fort: true }, { t: ['MAJORATION OU', `REMISE EN EURO`], w: 27, r: true },
      { t: ['PRIX NET', `REMISÉ ${u}`], w: 28, r: true }, { t: ['DÉLAI DE', 'LIVRAISON'], w: 0 }];
    cols[cols.length - 1].w = wTot - cols.slice(0, -1).reduce((a, c) => a + c.w, 0);
    const cx = [M]; cols.forEach((c, i) => cx.push(cx[i] + c.w));
    box(M, y, wTot, 11, 2.6, K.deep);
    cols.forEach((c, i) => {
      font('bold', 6.6, c.fort ? K.accent : K.blanc);
      c.t.forEach((t, j) => doc.text(t, c.r ? cx[i + 1] - 3.5 : cx[i] + 3.5, y + (c.t.length === 1 ? 6.8 : 4.6 + j * 3.6), { align: c.r ? 'right' : 'left', charSpace: .25 }));
    });
    y += 12.2;
    const rh = Math.min(10.6, (H - M - 34 - y) / lots.length);
    lots.forEach((l, i) => {
      const c = calc[l.lot] || {}, yy = y + i * (rh + .8);
      box(M, yy, wTot, rh, 2, i % 2 ? K.blanc : teinte(K.sauge, .35));
      const mid = yy + rh / 2 + 1;
      font('semibold', 7.6, K.deep); doc.text(`Lot n° ${l.lot}`, cx[0] + 3.5, mid);
      // désignation : produit en couleur (bleu gazole, rouge GNR, comme le bordereau d'origine), lieu en clair
      const des = TP.designation(l), a = P.ajuste(des, cols[1].w - 7, 7.2, 5.8, 2, 'normal');
      font('normal', a.s, K.graphite);
      const t0 = a.l.length === 1 ? mid : yy + rh / 2 - .6;
      a.l.forEach((t, j) => doc.text(t, cx[1] + 3.5, t0 + j * a.s * .42));
      font('normal', 7.6, K.graphite);
      doc.text(txt(TP.format(l.qmin, 0)), cx[3] - 3.5, mid, { align: 'right' });
      doc.text(txt(TP.format(l.qmax, 0)), cx[4] - 3.5, mid, { align: 'right' });
      doc.text(txt(TP.format(conv(+c.bareme_ht_l), dec)), cx[5] - 3.5, mid, { align: 'right' });
      font('semibold', 7.6, +l.ajust < 0 ? K.action : '#8A5A00');
      doc.text(txt(TP.signe(conv(+l.ajust), m3 ? 2 : 3)), cx[6] - 3.5, mid, { align: 'right' });
      pastillePrix(P, l, cx[6] + 2.5, cx[7] - 2.5, yy, rh, txt(TP.format(conv(+c.net_ht_l), dec)), 8.6);
      font('normal', 7.4, K.graphite); doc.text(txt(l.delai), cx[7] + 3.5, mid);
    });
    y += lots.length * (rh + .8) + 3;
    font('normal', 6.6, K.gris);
    [
      'Prix barème : prix moyen hebdomadaire TTC publié par le ministère de la Transition écologique (DGEC), converti hors TVA (TTC ÷ 1,2).',
      'La majoration ou la remise est exprimée en euro et reste ferme pour toute la durée du marché, y compris les périodes de reconduction.',
      'Les quantités annuelles sont données à titre purement indicatif. Délai de livraison plafonné à 2 jours (article 1.4 du C.C.A.P.).'
    ].forEach((t, i) => doc.text(txt(t), M, y + 3 + i * 3.6));
    piedDePage(P, `Hympyr Energies · bordereau de prix SMDEA, semaine ${g.semaine} ${g.annee}`, `Barème DIREM du lundi ${TP.dateFr(g.lundi)}`, false);
    return sortie(doc, nomFichier('smdea', g));
  }

  window.GT_TP_PDF = { chantiers, smdea };
})();
