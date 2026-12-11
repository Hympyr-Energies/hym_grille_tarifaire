/* =====================================================================
   Grilles spécifiques · PDF et CSV d'une cotation (demande de Quentin du 10/12/2026)
   Fichier pur (aucun accès au DOM ni au réseau) : page et tests (node --test).

   « Respecter le fichier de base » : le PDF et le CSV reprennent la mise en page du tableau du client
   (mêmes titres, mêmes libellés, mêmes lignes et colonnes, lignes de saisie en jaune), sans la charte Hympyr,
   jusqu'à validation de la direction. Le logo du client (facultatif) figure en haut à gauche du PDF.
   Aucun code interne (indices de la grille interne, identifiants techniques) n'apparaît.

   contenu(modele, { nom, config, saisie, resultat, ttc, tva }) -> { titre, sous_titre, infos, tableaux, notes }
     tableau = { titre, entetes: [[{ t, span }]], lignes: [{ cel: [texte | { n, d }], jaune, fort }], poids: [..] }
   csv(contenu) -> texte (point-virgule, virgule décimale, UTF-8 avec BOM)
   pdf(jsPDF, contenu, { polices, logo_client, logo }) -> doc jsPDF (A4 paysage)
   ===================================================================== */
(function (racine, fabrique) {
  const api = fabrique(racine);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else racine.GT_SPEC_DOC = api;
})(typeof self !== 'undefined' ? self : this, function (racine) {
  'use strict';
  const SPEC = () => (typeof module === 'object' && module.exports ? require('./spec-calcul.js') : racine.GT_SPEC);

  const lib = s => String(s ?? '').replace(/\s*\r?\n\s*/g, ' ').replace(/\s{2,}/g, ' ').trim();
  const N = (n, d) => ({ n: typeof n === 'number' && isFinite(n) ? n : null, d });
  const CONTACT = 'Hympyr Energies · appro@hympyr.fr · 05 61 70 03 27';

  /* ---------------------------------------------------------------- contenu */
  function contenu(modele, o) {
    const S = SPEC(), tva = o.tva || 20;
    const prix = x => o.ttc && S.num(x) ? S.ttc(x, tva) : x;
    const taxe = o.ttc ? 'TTC' : 'HT';
    const res = o.resultat || S.calculer(modele, o.config, o.saisie);
    return { tarn: tarn, ccj: ccj, colas: colas }[modele](S, o.nom, o.config, o.saisie || {}, res, prix, taxe);
  }

  // en-tête « produit » sur une ligne (cellules fusionnées) puis tranches sur la suivante, comme dans le fichier
  function entetesProduits(premiere, produits) {
    return [
      [{ t: premiere, span: 1, rows: 2 }, ...produits.map(p => ({ t: p.nom, span: p.tranches.length }))],
      produits.flatMap(p => p.tranches.map(t => ({ t, span: 1 })))
    ];
  }

  function tarn(S, nom, c, sa, res, prix, taxe) {
    const produits = c.produits.map(p => ({ nom: lib(p.libelle), tranches: p.tranches.map(t => lib(t.libelle)) }));
    const tableaux = [{
      titre: `LOT · ${lib(c.sous_titre) || `Prix ${taxe} non remisé en € par litre`}${taxe === 'TTC' ? ' (TTC)' : ''}`,
      entetes: entetesProduits('Tranches de volume (litres)', produits),
      lignes: [{ cel: [`Prix ${taxe} non remisé (€ / L)`, ...c.produits.flatMap(p => res.maitre[p.id].map(v => N(prix(v), 3)))], fort: true }],
      poids: [2.2, ...produits.flatMap(p => p.tranches.map(() => 1))]
    }];
    c.lots.forEach((l, li) => {
      const r = res.lots[li];
      const ps = l.produits.map(lp => ({ nom: lib((c.produits.find(x => x.id === lp.id) || {}).libelle), tranches: lp.tranches.map(lib) }));
      tableaux.push({
        titre: `${lib(l.nom)} · ${lib(l.reference)}`,
        entetes: entetesProduits('Tranches de volume (litres)', ps),
        lignes: [
          { cel: [`Prix ${taxe} non remisé en € par litre`, ...r.produits.flatMap(p => p.prix.map(v => N(prix(v), 3)))] },
          { cel: ['Remise en € par litre', ...r.produits.flatMap(p => p.remises.map(v => N(v, 3)))] },
          { cel: [`Prix ${taxe} remisé en € par litre`, ...r.produits.flatMap(p => p.remise_prix.map(v => N(prix(v), 3)))], fort: true }
        ],
        poids: [2.2, ...ps.flatMap(p => p.tranches.map(() => 1))]
      });
    });
    return {
      titre: `Grille tarifaire du mois de ${S.moisFr(sa.mois)}`, sous_titre: lib(nom),
      infos: [['Date de remise de la cotation', S.dateFr(sa.date_remise)], ['Date de livraison', S.dateFr(sa.date_livraison)]],
      tableaux, notes: []
    };
  }

  const CODES_CCJ = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'PP', 'R1', 'R2', 'PN', 'L'];
  const DEC_CCJ = { A: 3, B: 3, C: 4, D: 4, E: 2, F: 2, G: 2, H: 2, PP: 4, R1: 4, R2: 4, PN: 4, L: 4 };
  function ccj(S, nom, c, sa, res, prix, taxe) {
    const groupes = [];
    for (const k of c.colonnes) { const g = groupes[groupes.length - 1]; if (g && g.nom === lib(k.groupe)) g.tranches.push(lib(k.tranche)); else groupes.push({ nom: lib(k.groupe), tranches: [lib(k.tranche)] }); }
    const L = c.libelles || {};
    const lignes = CODES_CCJ.map(k => ({
      cel: [`${k}   ${lib(L[k] || k)}`, ...res.colonnes.map(col => N(k === 'PN' || k === 'L' ? prix(col[k]) : col[k], DEC_CCJ[k]))],
      jaune: ['A', 'B', 'C', 'R2'].includes(k), fort: k === 'PN'
    }));
    return {
      titre: lib(c.titre) || lib(nom), sous_titre: taxe === 'TTC' ? 'Prix nets affichés TTC' : '',
      infos: [['Entreprise', lib(c.entreprise)], ['Date de la cotation', S.dateFr(sa.jour)]],
      tableaux: [{ titre: '', entetes: [
        [{ t: 'Produit', span: 1 }, ...groupes.map(g => ({ t: g.nom, span: g.tranches.length }))],
        [{ t: 'Tranche', span: 1 }, ...groupes.flatMap(g => g.tranches.map(t => ({ t, span: 1 })))]
      ], lignes, poids: [3.4, ...c.colonnes.map(() => 1)] }],
      notes: ['Lignes jaunes : valeurs du jour. Les autres lignes sont calculées.']
    };
  }

  function colas(S, nom, c, sa, res, prix, taxe) {
    const plus = S.num(c.differentiels && c.differentiels.gazole_plus);
    const ent = ['ID', 'Filiale', 'Site', 'Activité', 'Adresse', 'CP', 'Ville', 'Gazole', ...(plus ? ['Gazole +'] : []), 'GNR', 'GNR +'];
    const tableaux = [{
      titre: `Livraison cuve · prix ${taxe} en € par m³ rendu déchargé`,
      entetes: [ent.map(t => ({ t, span: 1 }))],
      lignes: c.sites.map((x, i) => {
        const r = res.sites[i] || {};
        return { cel: [x.id == null ? '' : String(x.id), lib(x.filiale), lib(x.site), lib(x.activite), lib(x.adresse), x.cp == null ? '' : String(x.cp).padStart(5, '0'), lib(x.ville),
          N(prix(r.gazole), 2), ...(plus ? [N(prix(r.gazole_plus), 2)] : []), N(prix(r.gnr), 2), N(prix(r.gnr_plus), 2)], fort: !!x.ref };
      }),
      poids: [0.6, 0.7, 1.3, 2.6, 2.4, 0.7, 1.4, 1, ...(plus ? [1] : []), 1, 1]
    }];
    if (c.bord) tableaux.push({
      titre: `Bord à engin · GNR, prix ${taxe} en € par m³`,
      entetes: [['Département', 'Nom', 'Zone Platt\'s', 'GNR'].map(t => ({ t, span: 1 }))],
      lignes: c.bord.lignes.map(l => ({ cel: [String(l.dep).padStart(2, '0'), lib(l.nom), lib(l.zone), N(prix(res.bord), 2)] })),
      poids: [1, 2, 1, 1], largeur: .5
    });
    return {
      titre: lib(nom), sous_titre: lib(c.formule),
      infos: [['Date de livraison', S.dateFr(sa.jour)], ['Date de cotation', S.dateFr(sa.date_cotation)],
        ['Platt\'s gazole (USD / t)', S.format(sa.platts_gazole, 2)], ['Platt\'s GNR (USD / t)', S.format(sa.platts_gnr, 2)],
        ['Parité €/$', S.format(sa.parite, 4)], ['TICPE gazole (€ / m³)', S.format(sa.ticpe_go, 2)], ['TICPE GNR (€ / m³)', S.format(sa.ticpe_gnr, 2)]],
      tableaux, notes: ['(*) Prix rendu déchargé, hors TVA, différentiel incluant TGAP, CEE et CPSSP.']
    };
  }

  /* ---------------------------------------------------------------- CSV */
  const fr = (x, d) => x.toFixed(d).replace('.', ',');
  const celTexte = (c, csv) => c && typeof c === 'object' ? (c.n === null ? '' : csv ? fr(c.n, c.d) : SPEC().format(c.n, c.d, c.d)) : String(c ?? '');
  function csv(d) {
    const champ = v => { const t = String(v ?? ''); return /[;"\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
    const L = [[d.titre]];
    if (d.sous_titre) L.push([d.sous_titre]);
    d.infos.forEach(([k, v]) => L.push([k, v]));
    for (const t of d.tableaux) {
      L.push([]);
      if (t.titre) L.push([t.titre]);
      // en-têtes fusionnés : le libellé est répété sur chaque colonne qu'il couvre (lisible après import)
      t.entetes.forEach(r => L.push(r.flatMap(h => Array(h.span).fill(h.t))));
      t.lignes.forEach(l => L.push(l.cel.map(c => celTexte(c, true))));
    }
    d.notes.forEach(n => L.push([], [n]));
    return '﻿' + L.map(l => l.map(champ).join(';')).join('\r\n') + '\r\n';
  }

  /* ---------------------------------------------------------------- PDF */
  const W = 297, H = 210, M = 10;
  const K = { texte: '#1D2226', gris: '#5B636A', filet: '#9AA0A6', entete: '#D9D9D9', jaune: '#FFF2CC', fort: '#EEF3EA', blanc: '#FFFFFF' };
  const rgb = h => h.replace('#', '').match(/../g).map(x => parseInt(x, 16));
  const pdfTxt = s => String(s ?? '').replace(/[  ]/g, ' ').replace(/−/g, '-');

  function pdf(JsPDF, d, res = {}) {
    const doc = new JsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape', compress: true });
    doc.setProperties({ title: d.titre, author: 'Hympyr Energies', creator: 'Grille tarifaire Hympyr' });
    let F = 'helvetica';
    const p = res.polices;
    if (p && p[0] && p[2]) {
      doc.addFileToVFS('P-r.ttf', p[0]); doc.addFont('P-r.ttf', 'Poppins', 'normal');
      doc.addFileToVFS('P-b.ttf', p[2]); doc.addFont('P-b.ttf', 'Poppins', 'bold');
      F = 'Poppins';
    }
    const font = (style, size, color) => { doc.setFont(F, style); doc.setFontSize(size); doc.setTextColor(...rgb(color || K.texte)); };
    const lignesDe = (t, w) => doc.splitTextToSize(pdfTxt(t), Math.max(2, w));

    /* ---- en-tête : logo du client à gauche, logo Hympyr à droite, titre ---- */
    let y = M;
    const lc = res.logo_client, lh = res.logo;
    let hLogo = 0;
    if (lc && lc.data && +lc.r > 0) {
      let h = 16, w = h * lc.r; if (w > 80) { w = 80; h = w / lc.r; }
      try { doc.addImage(lc.data, 'PNG', M, y, w, h); hLogo = h; } catch (e) { /* logo illisible : PDF sans logo */ }
    }
    if (lh && lh.data && +lh.r > 0) {
      const h = 9, w = h * lh.r;
      try { doc.addImage(lh.data, 'PNG', W - M - w, y + 1, w, h); } catch (e) { /* sans logo */ }
    }
    y += Math.max(hLogo, 11) + 4;
    font('bold', 13); const tl = lignesDe(d.titre, W - 2 * M); doc.text(tl, W / 2, y, { align: 'center' }); y += tl.length * 5.4;
    if (d.sous_titre) { font('normal', 8.5, K.gris); const sl = lignesDe(d.sous_titre, W - 2 * M); doc.text(sl, W / 2, y, { align: 'center' }); y += sl.length * 3.8; }
    // informations de la cotation, en ligne(s), comme les cases du haut du fichier
    if (d.infos.length) {
      y += 2; let x = M;
      for (const [k, v] of d.infos) {
        font('normal', 7.5, K.gris); const wk = doc.getTextWidth(pdfTxt(k + ' : '));
        font('bold', 7.5); const wv = doc.getTextWidth(pdfTxt(v || '—'));
        if (x + wk + wv > W - M) { x = M; y += 4.6; }
        font('normal', 7.5, K.gris); doc.text(pdfTxt(k + ' : '), x, y);
        font('bold', 7.5); doc.text(pdfTxt(v || '—'), x + wk, y);
        x += wk + wv + 7;
      }
      y += 5;
    }

    /* ---- tableaux ---- */
    const bas = H - M - 6;
    for (const t of d.tableaux) {
      const nc = t.poids.length, larg = (W - 2 * M) * (t.largeur || 1);
      const somme = t.poids.reduce((a, b) => a + b, 0);
      const cw = t.poids.map(p => larg * p / somme);
      const pad = 1.2;
      // un nombre ne se coupe jamais : la taille du texte baisse jusqu'à ce que le plus large tienne dans sa colonne
      let taille = nc > 14 ? 6.4 : nc > 9 ? 6.8 : 7.4;
      const tropLarge = () => t.lignes.some(l => l.cel.some((c, i) => { if (!c || typeof c !== 'object') return false; font(l.fort ? 'bold' : 'normal', taille); return doc.getTextWidth(pdfTxt(celTexte(c))) > cw[i] - 2 * pad; }));
      while (taille > 4.6 && tropLarge()) taille -= .2;
      const lh = taille * .42;
      // hauteur de chaque rangée d'en-tête (texte replié dans la largeur des cellules fusionnées)
      const hauteurEntete = r => { let i = 0, h = 0; for (const c of r) { const w = cw.slice(i, i + c.span).reduce((a, b) => a + b, 0); font('bold', taille); h = Math.max(h, lignesDe(c.t, w - 2 * pad).length); i += c.span; } return h * lh + 2 * pad + .6; };
      const hauteurLigne = l => { let h = 1; l.cel.forEach((c, i) => { font(l.fort ? 'bold' : 'normal', taille); h = Math.max(h, lignesDe(celTexte(c), cw[i] - 2 * pad).length); }); return h * lh + 2 * pad + .6; };
      const hE = t.entetes.map(hauteurEntete);
      const dessinerEntetes = () => {
        // cellules sur deux rangées (rows: 2) : dessinées une fois, sur la hauteur totale
        const occupe = t.entetes.map(() => Array(nc).fill(false));
        t.entetes.forEach((r, ri) => {
          let i = 0;
          for (const c of r) {
            while (occupe[ri][i]) i++;
            const x = M + cw.slice(0, i).reduce((a, b) => a + b, 0), w = cw.slice(i, i + c.span).reduce((a, b) => a + b, 0);
            const rows = c.rows || 1, h = hE.slice(ri, ri + rows).reduce((a, b) => a + b, 0);
            for (let k = 1; k < rows; k++) for (let j = i; j < i + c.span; j++) occupe[ri + k][j] = true;
            doc.setFillColor(...rgb(K.entete)); doc.setDrawColor(...rgb(K.filet)); doc.setLineWidth(.15); doc.rect(x, y, w, h, 'FD');
            font('bold', taille); const ls = lignesDe(c.t, w - 2 * pad);
            doc.text(ls, x + w / 2, y + h / 2 - (ls.length - 1) * lh / 2 + taille * .14, { align: 'center' });
            i += c.span;
          }
          y += hE[ri];
        });
      };
      const hTitre = t.titre ? 6 : 0;
      if (y + hTitre + hE.reduce((a, b) => a + b, 0) + 8 > bas) { doc.addPage(); y = M; }
      if (t.titre) { font('bold', 8.5); doc.text(pdfTxt(t.titre), M, y + 3.5); y += hTitre; }
      dessinerEntetes();
      for (const l of t.lignes) {
        const h = hauteurLigne(l);
        if (y + h > bas) { doc.addPage(); y = M; dessinerEntetes(); }
        let x = M;
        l.cel.forEach((c, i) => {
          const num = c && typeof c === 'object';
          const fond = l.jaune && i > 0 ? K.jaune : l.fort ? K.fort : K.blanc;
          doc.setFillColor(...rgb(fond)); doc.setDrawColor(...rgb(K.filet)); doc.setLineWidth(.15); doc.rect(x, y, cw[i], h, 'FD');
          font(l.fort ? 'bold' : 'normal', taille);
          const ls = lignesDe(celTexte(c), cw[i] - 2 * pad), ty = y + h / 2 - (ls.length - 1) * lh / 2 + taille * .14;
          if (num) doc.text(ls, x + cw[i] - pad, ty, { align: 'right' }); else doc.text(ls, x + pad, ty);
          x += cw[i];
        });
        y += h;
      }
      y += 5;
    }
    if (d.notes.length) {
      font('normal', 7, K.gris);
      for (const n of d.notes) { const ls = lignesDe(n, W - 2 * M); if (y + ls.length * 3.2 > bas) { doc.addPage(); y = M; } doc.text(ls, M, y); y += ls.length * 3.2 + 1; }
    }
    const n = doc.getNumberOfPages();
    for (let i = 1; i <= n; i++) {
      doc.setPage(i); font('normal', 6.5, K.gris);
      doc.text(pdfTxt(CONTACT), M, H - M + 2);
      if (n > 1) doc.text(`${i} / ${n}`, W - M, H - M + 2, { align: 'right' });
    }
    return doc;
  }

  const nomFichier = (nomXlsx, ext) => String(nomXlsx).replace(/\.xlsx$/, '.' + ext);

  return { contenu, csv, pdf, nomFichier, lib };
});
