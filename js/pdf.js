/* =====================================================================
   Grille tarifaire · export PDF (A4 paysage, texte vectoriel, Poppins)
   Mise en page reprise du modèle papier d'Hympyr Energies (produits en colonnes, quantités en lignes,
   couleurs produits conservées), modernisée selon la charte : verre et aplats Craie, Vert profond,
   Vert sauge, rayons doux, Poppins.
   - Titre du document : « Grille Tarifaire - Hympyr Energies »
   - Nom du fichier : grille_tarifaire_JJMMAAAA.pdf (date du dernier enregistrement)
   - Logo en haut à gauche ; période d'effectivité en haut à droite, encadré distinctif « de JJ/MM/AAAA à JJ/MM/AAAA »
   - Variation : une flèche par famille (fioul suit PRFOD, GNR suit PRGNR), verte en hausse, rouge en baisse,
     comparée à la grille précédente
   - Mention « Document interne et confidentiel »
   Le PDF est reconstruit à l'identique depuis l'archive.
   ===================================================================== */
(function () {
  'use strict';
  const C = window.GT_CALCUL;
  const JSPDF = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
  const FONTS = 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/poppins/';
  const TITRE = 'Grille Tarifaire - Hympyr Energies';
  const K = { deep: '#073D27', action: '#1F704F', accent: '#28CB88', sauge: '#D5E7DC', graphite: '#1D2226', gris: '#5B636A', filet: '#DEDCD5', craie: '#F5F4F0', blanc: '#FFFFFF',
    hausse: '#1E9E5A', baisse: '#D93B3B', neutre: '#8A9096', decideur: '#E9E7E1' };
  const W = 297, H = 210, M = 12;

  const cache = {};
  const b64 = buf => { let s = ''; const a = new Uint8Array(buf); for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(s); };
  const charger = src => new Promise((ok, ko) => { if (window.jspdf) return ok(); const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => ko(new Error('jsPDF')); document.head.appendChild(s); });
  async function police(fichier) {
    if (cache[fichier] !== undefined) return cache[fichier];
    try { const r = await fetch(FONTS + fichier); if (!r.ok) throw 0; cache[fichier] = b64(await r.arrayBuffer()); } catch (e) { cache[fichier] = null; }
    return cache[fichier];
  }
  /* Logo SVG -> PNG haute définition (jsPDF n'intègre pas le SVG) */
  function logo(url) {
    if (cache[url] !== undefined) return Promise.resolve(cache[url]);
    return new Promise(res => {
      const im = new Image();
      im.onload = () => {
        try {
          const r = 2647 / 415, w = 1600, h = Math.round(w / r);
          const c = document.createElement('canvas'); c.width = w; c.height = h;
          c.getContext('2d').drawImage(im, 0, 0, w, h);
          cache[url] = { data: c.toDataURL('image/png'), r };
        } catch (e) { cache[url] = null; }
        res(cache[url]);
      };
      im.onerror = () => { cache[url] = null; res(null); };
      im.src = url;
    });
  }
  const rgb = h => h.replace('#', '').match(/../g).map(x => parseInt(x, 16));
  /* Mélange une couleur avec du blanc : teinte légère des colonnes produits */
  const teinte = (h, p) => '#' + rgb(h).map(v => Math.round(255 - (255 - v) * p).toString(16).padStart(2, '0')).join('');
  const clair = h => { const [r, g, b] = rgb(h).map(v => v / 255); return .2126 * r + .7152 * g + .0722 * b > .42; };
  // espaces insécables du format français -> espace simple (absents de certaines polices PDF)
  const txt = s => String(s ?? '').replace(/[  ]/g, ' ');
  const euro = n => txt(C.format(n)) + ' €';

  async function construire(g, prec) {
    await charger(JSPDF);
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape', compress: true });
    doc.setProperties({ title: TITRE, subject: `Grille tarifaire applicable de ${C.dateFr(g.debut)} à ${C.dateFr(g.fin)} · document interne et confidentiel`, author: 'Hympyr Energies', creator: 'Grille tarifaire Hympyr' });

    // Poppins si disponible, sinon Helvetica (le PDF reste lisible hors ligne)
    let F = 'helvetica';
    const [r, sb, b] = await Promise.all(['Poppins-Regular.ttf', 'Poppins-SemiBold.ttf', 'Poppins-Bold.ttf'].map(police));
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
    /* Texte qui tient dans sa largeur : réduit la taille jusqu'à tenir sur `lignes` lignes */
    const ajuste = (t, w, taille, min, lignes, style) => { let s = taille, l; do { font(style, s); l = doc.splitTextToSize(txt(t), w); s -= .2; } while (l.length > lignes && s > min); return { l: l.slice(0, lignes), s: s + .2 }; };
    /* Flèche de variation : pastille verte (hausse), rouge (baisse), grise (inchangé) */
    function fleche(x, y, delta) {
      const up = delta > 0, down = delta < 0;
      const coul = up ? K.hausse : down ? K.baisse : K.neutre;
      const lib = up ? '+' + euro(delta) : down ? '-' + euro(-delta) : 'Inchangé';
      font('semibold', 7.4, K.blanc);
      const w = doc.getTextWidth(lib) + 10.5, h = 5.6;
      box(x - w, y, w, h, 2.8, coul);
      fill(K.blanc);
      const cx = x - w + 4, cy = y + h / 2;
      if (up) doc.triangle(cx - 1.9, cy + 1.2, cx + 1.9, cy + 1.2, cx, cy - 1.5, 'F');
      else if (down) doc.triangle(cx - 1.9, cy - 1.2, cx + 1.9, cy - 1.2, cx, cy + 1.5, 'F');
      else { doc.rect(cx - 1.7, cy - 1, 3.4, .6, 'F'); doc.rect(cx - 1.7, cy + .4, 3.4, .6, 'F'); }
      doc.text(lib, x - w + 7.2, cy + 1.25);
    }

    // fond Craie (charte : remplace le blanc pur des grands aplats)
    fill(K.craie); doc.rect(0, 0, W, H, 'F');
    // halo vert discret en haut à gauche, rappel des arrière-plans flous des outils
    fill(teinte(K.accent, .10)); doc.circle(-6, -10, 60, 'F');
    fill(teinte(K.accent, .16)); doc.circle(-14, -18, 44, 'F');

    /* ---------- 1. en-tête ---------- */
    const lg = await logo(new URL('assets/hympyr-energies-fonce.svg', location.href).href);
    const lh = 11, lw = lg ? lh * lg.r : 60;
    if (lg) doc.addImage(lg.data, 'PNG', M, M, lw, lh);
    else { font('bold', 16, K.deep); doc.text('HYMPYR ENERGIES', M, M + 8); }

    // mention confidentielle, à côté du logo
    font('semibold', 6.4, K.blanc);
    const conf = 'DOCUMENT INTERNE · CONFIDENTIEL';
    const cwr = doc.getTextWidth(conf) + conf.length * .28 + 10; // largeur du texte + espacement des lettres + marges
    box(M + lw + 6, M + 2.6, cwr, 5.8, 2.9, K.deep);
    fill(K.accent); doc.circle(M + lw + 9.2, M + 5.5, .9, 'F');
    doc.text(conf, M + lw + 11.4, M + 6.6, { charSpace: .28 });

    font('bold', 17, K.deep); doc.text(TITRE, M, M + 22);
    font('semibold', 8.6, K.action); doc.text('TARIFS TTC · PARTICULIERS, AGRICULTEURS ET TRAVAUX PUBLICS', M, M + 27.6, { charSpace: .2 });
    font('normal', 7.8, K.gris);
    const ticpeHT = C.arrondi(g.ticpe_gnr / (1 + g.tva / 100));
    doc.text(txt(`Prix en € par m³ · HT = TTC ÷ ${C.format(1 + g.tva / 100)} · TICPE GNR ${g.ticpe_annee} : ${C.format(g.ticpe_gnr)} € TTC, soit ${C.format(ticpeHT)} € HT`), M, M + 32);

    // période d'effectivité : encadré distinctif, en haut à droite
    const pw = 74, ph = 31, px = W - M - pw, py = M;
    box(px, py, pw, ph, 4, K.deep);
    fill(K.action); doc.roundedRect(px, py + ph - 9.5, pw, 9.5, 4, 4, 'F'); doc.rect(px, py + ph - 9.5, pw, 4, 'F');
    font('semibold', 6.4, K.accent); doc.text("PÉRIODE D'EFFECTIVITÉ", px + pw / 2, py + 6.8, { align: 'center', charSpace: .45 });
    font('bold', 12.5, K.blanc); doc.text(`de ${C.dateFr(g.debut)} à ${C.dateFr(g.fin)}`, px + pw / 2, py + 14.4, { align: 'center' });
    const enr = new Date(g.cree_le), heure = enr.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }).replace(':', ' h ');
    font('normal', 6.6, teinte(K.sauge, 1)); doc.text(txt(`Enregistrée le ${enr.toLocaleDateString('fr-FR')} à ${heure}`), px + pw / 2, py + 19.2, { align: 'center' });
    font('normal', 6.4, K.blanc);
    doc.text(prec ? txt(`Variations comparées à la grille du ${C.dateFr(prec.debut)} au ${C.dateFr(prec.fin)}`) : 'Première grille : pas de variation', px + pw / 2, py + ph - 3.7, { align: 'center' });

    // dépôts
    const dw = 50, dx = px - 5 - dw;
    box(dx, py, dw, ph, 4, K.blanc, [K.filet, .25]);
    font('semibold', 6.4, K.action); doc.text('CODES DÉPÔT', dx + 4.5, py + 6.4, { charSpace: .45 });
    C.DEPOTS.forEach((d, i) => {
      const yy = py + 10.6 + i * 4.3;
      fill(K.sauge); doc.circle(dx + 6.3, yy - 1, 1.75, 'F');
      font('bold', 6.6, K.deep); doc.text(String(d.code), dx + 6.3, yy + .25, { align: 'center' });
      font('normal', 7.2, K.graphite); doc.text(txt(d.nom), dx + 10, yy + .2);
    });

    /* ---------- 2. tableau : produits en colonnes, quantités en lignes ---------- */
    const lab = 40, gap = 1.2, x0 = M + lab + gap;
    const cw6 = (W - M - x0 - 5 * gap) / 6;
    const colX = i => x0 + i * (cw6 + gap);
    const ordre = ['FOD_O', 'FOD_A', 'GNR_O', 'GNR_A', 'GNR_AGRI_O', 'GNR_AGRI_A'];
    const P = Object.fromEntries(C.PRODUITS.map(p => [p.k, p]));
    const lignes = g.lignes;
    const cell = (k, pal) => lignes.find(l => l.produit === k && l.palier === pal);
    let y = py + ph + 7;

    // ligne 1 : familles, avec la flèche de variation
    const famH = 8.5;
    C.FAMILLES.forEach(f => {
      const i0 = ordre.indexOf(f.produits[0]), n = f.produits.length;
      const x = colX(i0), w = n * cw6 + (n - 1) * gap;
      box(x, y, w, famH, 2.6, K.deep);
      font('bold', 9.6, K.blanc); doc.text(f.nom.toUpperCase(), x + 4, y + 5.9, { charSpace: .5 });
      font('normal', 6.6, teinte(K.sauge, 1));
      doc.text(`suit ${f.ref === 'prfod_ttc' ? 'PRFOD' : 'PRGNR'}`, x + 4 + doc.getTextWidth(f.nom.toUpperCase()) + f.nom.length * .5 + 9, y + 5.8);
      if (prec) fleche(x + w - 1.6, y + 1.45, C.arrondi(+g[f.ref] - +prec[f.ref]));
    });
    y += famH + gap;

    // ligne 2 : clientèles
    const segH = 5.4;
    [['Particuliers', 0, 2], ['Travaux publics', 2, 2], ['Agricole · taxe réduite', 4, 2]].forEach(([t, i, n]) => {
      const x = colX(i), w = n * cw6 + (n - 1) * gap;
      font('semibold', 6.6, K.gris); doc.text(t.toUpperCase(), x + w / 2, y + 3.8, { align: 'center', charSpace: .35 });
      stroke(K.filet, .3); doc.line(x + 2, y + segH, x + w - 2, y + segH);
    });
    y += segH + gap;

    // ligne 3 : produits (couleur produit conservée, vrai nom du produit)
    const prodH = 13.5;
    ordre.forEach((k, i) => {
      const p = P[k], x = colX(i), fg = clair(p.couleur) ? K.graphite : K.blanc;
      box(x, y, cw6, prodH, 2.6, p.couleur);
      const a = ajuste(p.nom, cw6 - 6, 7.6, 6.2, 2, 'bold');
      font('bold', a.s, fg);
      const top = a.l.length === 1 ? y + 6 : y + 4.6;
      a.l.forEach((t, j) => doc.text(t, x + cw6 / 2, top + j * (a.s * .42), { align: 'center' }));
      font('normal', 6.2, fg); doc.text(`Code ${p.code}`, x + cw6 / 2, y + prodH - 2.2, { align: 'center' });
    });
    font('semibold', 6.6, K.gris); doc.text('QUANTITÉ LIVRÉE', M + 2, y + prodH - 2.2, { charSpace: .35 });
    y += prodH + gap;

    // lignes de prix. Les paliers où tout est « décideur » sont regroupés en une seule ligne.
    const PAL = C.paliersDe(g), paliers = PAL.map((_, i) => i);   // paliers de cette grille (copiés à son enregistrement)
    const toutDecideur = pal => ordre.every(k => { const c = cell(k, pal); return !c || c.mode === 'decideur'; });
    const groupes = [];
    paliers.forEach(pal => { const last = groupes[groupes.length - 1]; if (toutDecideur(pal) && last && last.dec) last.pal.push(pal); else groupes.push({ dec: toutDecideur(pal), pal: [pal] }); });
    const libPalier = pals => {
      if (pals.length === 1) return txt(C.libPalier(PAL[pals[0]])).replace(' – ', ' à ').replace('+ ', 'plus de ') + ' m³';
      return txt(C.libGroupe(PAL, pals));
    };
    // hauteur des lignes de prix : la grille tient toujours sur une page, quel que soit le nombre de paliers.
    // Place disponible = jusqu'au pied de page, moins gasoil (15,5 mm) et prise de commande (21,8 mm) ;
    // s'il reste trop peu de place, la zone de prise de commande (à remplir à la main) est retirée.
    const nPrix = groupes.filter(gp => !gp.dec).length, nDec = groupes.length - nPrix;
    // forfait dépannage journée : une ligne de plus sous les paliers (prix du palier 100-499 L, quel que soit le volume)
    const dep = C.depannage(lignes, PAL), depSerre = nPrix >= 8, hDep = dep ? (depSerre ? 9.5 : 13) : 0, eDep = dep ? hDep + 2.4 : 0;   // version compacte si 8 paliers chiffrés ou plus
    const place = bas => (bas - y - eDep - nDec * (9 + gap) - nPrix * gap) / Math.max(nPrix, 1);
    const limite = H - M - 4.2 - 3 - 15.5;
    const priseCommande = place(limite - 21.8) >= 10;
    const hPrix = Math.max(dep ? 7 : 8, Math.min(16.5, place(priseCommande ? limite - 21.8 : limite)));
    groupes.forEach(gp => {
      if (gp.dec) {
        const h = 9;
        box(M, y, lab, h, 2.6, K.blanc, [K.filet, .25]);
        font('semibold', 8.2, K.deep); doc.text(libPalier(gp.pal), M + 4, y + 5.8);
        box(x0, y, W - M - x0, h, 2.6, K.decideur);
        font('semibold', 7.6, K.gris); doc.text('DEMANDE À DÉCIDEUR', x0 + (W - M - x0) / 2, y + 5.8, { align: 'center', charSpace: .5 });
        y += h + gap; return;
      }
      const pal = gp.pal[0], h = hPrix, serre = h < 13, tres = h < 10.5;
      box(M, y, lab, h, 2.6, K.blanc, [K.filet, .25]);
      font('bold', 9.2, K.deep); doc.text(libPalier([pal]), M + 4, y + h / 2 + (tres ? 1.2 : serre ? -.4 : .4));
      if (!tres) { font('normal', 6.4, K.gris); doc.text(lignes.some(l => l.palier === pal && l.mode === 'ref') ? 'Palier de référence' : 'Livraison', M + 4, y + h / 2 + (serre ? 3.2 : 4.4)); }
      ordre.forEach((k, i) => {
        const p = P[k], x = colX(i), c = cell(k, pal);
        box(x, y, cw6, h, 2.6, teinte(p.couleur, .09));   // pas d'encadré « prix de référence » (demande de Quentin, 27/11)
        fill(p.couleur); doc.roundedRect(x + 1.3, y + 2.2, 1.1, h - 4.4, .55, .55, 'F');   // filet de couleur produit
        if (!c || c.mode === 'decideur') { font('semibold', 7, K.gris); doc.text('DÉCIDEUR', x + cw6 / 2 + .8, y + h / 2 + 1, { align: 'center', charSpace: .3 }); return; }
        font('bold', tres ? 9.6 : serre ? 11.4 : 12.6, K.deep); doc.text(euro(c.ttc), x + cw6 / 2 + .8, y + h / 2 + (serre ? 0 : .6), { align: 'center' });
        font('bold', tres ? 6.2 : serre ? 7 : 7.8, K.graphite); doc.text(txt(`HT ${euro(c.ht)}`), x + cw6 / 2 + .8, y + h / 2 + (tres ? 3.2 : serre ? 3.9 : 5), { align: 'center' });   // HT lisible, le TTC reste le prix mis en valeur
      });
      y += h + gap;
    });

    // forfait dépannage journée : bandeau ambre, cases blanches bordées de la couleur produit, filet pointillé au-dessus
    if (dep) {
      const h = hDep, amb = '#B7791F';
      y += 1.2;
      stroke(teinte(amb, .55), .3); doc.setLineDashPattern([1, 1], 0); doc.line(M, y - .6, W - M, y - .6); doc.setLineDashPattern([], 0);
      box(M, y, lab, h, 2.6, teinte(amb, .16));
      // éclair (pictogramme urgence)
      const ey = y + h / 2 - 3.6; fill(amb); doc.triangle(M + 4.6, ey, M + 2.6, ey + 3.9, M + 4.4, ey + 3.9, 'F'); doc.triangle(M + 4.4, ey + 3.2, M + 6.2, ey + 3.2, M + 3.9, ey + 7.2, 'F');
      if (depSerre) { font('bold', 6.8, K.deep); doc.text('Forfait dépannage', M + 8, y + 4.1); doc.text('journée', M + 8, y + 7); }
      else {
        font('bold', 7.8, K.deep); doc.text('Forfait dépannage', M + 8, y + 4.6); doc.text('journée', M + 8, y + 7.9);
        font('normal', 5.2, K.gris); doc.text('Livré le jour même · tout volume', M + 8, y + 11, { maxWidth: lab - 9 });
      }
      ordre.forEach((k, i) => {
        const p = P[k], x = colX(i), c = dep.find(d => d.produit === k);
        box(x, y, cw6, h, 2.6, K.blanc, [teinte(p.couleur, .55), .35]);
        fill(p.couleur); doc.roundedRect(x + 1.3, y + 2, 1.1, h - 4, .55, .55, 'F');
        if (!c || c.mode === 'decideur') { font('semibold', 7, K.gris); doc.text('DÉCIDEUR', x + cw6 / 2 + .8, y + h / 2 + 1, { align: 'center', charSpace: .3 }); return; }
        font('bold', depSerre ? 9.6 : 11, K.deep); doc.text(euro(c.ttc), x + cw6 / 2 + .8, y + h / 2 + (depSerre ? -.2 : .2), { align: 'center' });
        font('bold', depSerre ? 6 : 6.6, K.graphite); doc.text(txt(`HT ${euro(c.ht)}`), x + cw6 / 2 + .8, y + h / 2 + (depSerre ? 3.1 : 3.9), { align: 'center' });
      });
      y += h + gap;
    }

    // gasoil et gasoil efficient : toujours sur demande au décideur
    {
      const h = 10.5, [ga, ge] = C.AUTRES;
      box(M, y, lab, h, 2.6, teinte(ga.couleur, .22));
      fill(ga.couleur); doc.roundedRect(M + 1.3, y + 2, 1.1, h - 4, .55, .55, 'F');
      font('bold', 7.6, K.graphite); doc.text(`${ga.nom} · ${ga.code}`, M + 4.4, y + 4.4);
      doc.text(`${ge.nom} · ${ge.code}`, M + 4.4, y + 8.3);
      box(x0, y, W - M - x0, h, 2.6, teinte(ga.couleur, .14));
      font('semibold', 7.6, '#6B5300'); doc.text('DEMANDE À DÉCIDEUR', x0 + (W - M - x0) / 2, y + 6.5, { align: 'center', charSpace: .5 });
      y += h + 5;
    }

    /* ---------- 3. prise de commande (zone à remplir à la main, comme le modèle papier) ---------- */
    if (priseCommande) {
    font('semibold', 6.4, K.action); doc.text('PRISE DE COMMANDE', M, y + 2.2, { charSpace: .45 });
    const lpc = doc.getTextWidth('PRISE DE COMMANDE') + 17 * .45 + 4;
    font('normal', 6.4, K.gris); doc.text('Notez le litrage et les commentaires, pas le tarif.', M + lpc, y + 2.2);
    y += 3.8;
    const rh = 6;
    ['Particulier', 'Société', 'Gasoil'].forEach((t, i) => {
      const yy = y + i * rh;
      fill(i % 2 ? K.craie : K.blanc); doc.rect(M, yy, W - 2 * M, rh, 'F');
      font('semibold', 7, K.graphite); doc.text(t, M + 4, yy + 4.1);
    });
    stroke(K.filet, .25);
    doc.roundedRect(M, y, W - 2 * M, 3 * rh, 1.6, 1.6, 'S');
    [1, 2].forEach(i => doc.line(M, y + i * rh, W - M, y + i * rh));
    ordre.forEach((k, i) => doc.line(colX(i) - gap / 2, y, colX(i) - gap / 2, y + 3 * rh));
    y += 3 * rh;
    }

    /* ---------- 4. pied de page ---------- */
    stroke(K.filet, .3); doc.line(M, H - M - 4.2, W - M, H - M - 4.2);
    fill(K.deep); doc.roundedRect(M, H - M - 2.4, 2.6, 2.6, .6, .6, 'F');
    font('semibold', 6.6, K.deep); doc.text('Document interne et confidentiel', M + 4.2, H - M - .3);
    font('normal', 6.6, K.gris); doc.text(' · réservé aux équipes Hympyr Energies, ne pas transmettre aux clients', M + 4.2 + doc.getTextWidth('Document interne et confidentiel') + .4, H - M - .3);
    doc.text(txt(`Hympyr Energies · grille n° ${g.id}`), W - M, H - M - .3, { align: 'right' });
    return doc;
  }

  /* Interface publique : GT_PDF.generer(grille, grillePrecedente) -> { blob, base64, nom } */
  async function generer(g, prec) {
    const doc = await construire(g, prec || null);
    const nom = C.nomFichierPdf(g.modifie_le || g.cree_le);
    const uri = doc.output('datauristring');
    return { blob: doc.output('blob'), base64: uri.slice(uri.indexOf(',') + 1), nom };
  }
  function telecharger({ blob, nom }) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nom;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  /* Outils partagés avec l'export de la grille chantiers TP (js/tp-pdf.js) : même charte, mêmes polices, même logo */
  const outils = { charger: () => charger(JSPDF), police, logo, rgb, teinte, clair, txt, K, W, H, M };
  window.GT_PDF = { generer, telecharger, TITRE, outils };
})();
