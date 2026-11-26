/* =====================================================================
   Grille tarifaire · export PDF (A4 portrait, texte vectoriel, Poppins)
   - Titre du document : « Grille Tarifaire - Hympyr Energies »
   - Nom du fichier : grille_tarifaire_JJMMAAAA.pdf (date du dernier enregistrement)
   - Logo Hympyr Energies en haut à gauche ; période d'effectivité en haut à droite du tableau,
     dans un encadré distinctif « de JJ/MM/AAAA à JJ/MM/AAAA »
   - Palette Hympyr Energies : Vert profond, Vert action, Vert énergie, Vert sauge ; Craie, Filet, Gris texte
   Le PDF est reconstruit à l'identique depuis l'archive : une grille ancienne se retélécharge telle qu'elle était.
   ===================================================================== */
(function () {
  'use strict';
  const C = window.GT_CALCUL;
  const JSPDF = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
  const FONTS = 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/poppins/';
  const TITRE = 'Grille Tarifaire - Hympyr Energies';
  const COUL = { deep: '#073D27', action: '#1F704F', accent: '#28CB88', sauge: '#D5E7DC', graphite: '#1D2226', gris: '#5B636A', filet: '#DEDCD5', craie: '#F5F4F0', ref: '#DDF5EA', decideur: '#ECEAE4' };
  const W = 210, H = 297, M = 14;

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
  // espaces insécables du format français -> espace simple (absents de certaines polices PDF)
  const txt = s => String(s ?? '').replace(/[  ]/g, ' ');
  const euro = n => txt(C.format(n)) + ' €';

  async function construire(g) {
    await charger(JSPDF);
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
    doc.setProperties({ title: TITRE, subject: `Grille tarifaire applicable de ${C.dateFr(g.debut)} à ${C.dateFr(g.fin)}`, author: 'Hympyr Energies', creator: 'Grille tarifaire Hympyr' });

    // Poppins si disponible, sinon Helvetica (le PDF reste lisible hors ligne)
    let F = 'helvetica';
    const [r, sb, b] = await Promise.all(['Poppins-Regular.ttf', 'Poppins-SemiBold.ttf', 'Poppins-Bold.ttf'].map(police));
    if (r && sb && b) {
      doc.addFileToVFS('P-r.ttf', r); doc.addFont('P-r.ttf', 'Poppins', 'normal');
      doc.addFileToVFS('P-sb.ttf', sb); doc.addFont('P-sb.ttf', 'Poppins', 'semibold');
      doc.addFileToVFS('P-b.ttf', b); doc.addFont('P-b.ttf', 'Poppins', 'bold');
      F = 'Poppins';
    }
    const font = (style, size, color) => { doc.setFont(F, F === 'helvetica' && style === 'semibold' ? 'bold' : style); doc.setFontSize(size); doc.setTextColor(...rgb(color || COUL.graphite)); };
    const fill = c => doc.setFillColor(...rgb(c));
    const stroke = (c, w = .2) => { doc.setDrawColor(...rgb(c)); doc.setLineWidth(w); };

    // fond Craie (charte : remplace le blanc pur des grands aplats)
    fill(COUL.craie); doc.rect(0, 0, W, H, 'F');

    // 1. logo en haut à gauche
    const lg = await logo(new URL('assets/hympyr-energies-fonce.svg', location.href).href);
    const lh = 11;
    if (lg) doc.addImage(lg.data, 'PNG', M, M, lh * lg.r, lh);
    else { font('bold', 16, COUL.deep); doc.text('HYMPYR ENERGIES', M, M + 8); }

    // 2. titre + informations
    let y = M + lh + 11;
    font('bold', 17, COUL.deep); doc.text(TITRE, M, y);
    font('normal', 8.4, COUL.gris);
    const enr = new Date(g.cree_le);
    const heure = enr.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }).replace(':', ' h ');
    doc.text(txt(`Prix en € par m³ · TVA ${C.format(g.tva, 0)} % · grille enregistrée le ${enr.toLocaleDateString('fr-FR')} à ${heure}`), M, y + 5.8);
    doc.text(txt(`Montant TICPE GNR ${g.ticpe_annee} : ${C.format(g.ticpe_gnr)} € TTC (${C.format(C.arrondi(g.ticpe_gnr / (1 + g.tva / 100)))} € HT) par m³`), M, y + 10.2);

    // 3. période d'effectivité : encadré distinctif, en haut à droite du tableau
    const pw = 62, ph = 17, px = W - M - pw, py = y - 6;
    fill(COUL.sauge); stroke(COUL.action, .6); doc.roundedRect(px, py, pw, ph, 3, 3, 'FD');
    font('semibold', 6.6, COUL.action); doc.text("PÉRIODE D'EFFECTIVITÉ", px + pw / 2, py + 5.6, { align: 'center', charSpace: .35 });
    font('bold', 10.5, COUL.deep); doc.text(`de ${C.dateFr(g.debut)} à ${C.dateFr(g.fin)}`, px + pw / 2, py + 12.2, { align: 'center' });

    // 4. tableau
    y += 17;
    const cols = [{ k: 'produit', w: 62, t: 'Produit' }, { k: 'id', w: 22, t: 'ID' }, { k: 'palier', w: 36, t: 'Palier (m³)' }, { k: 'ht', w: 31, t: 'Prix HT', a: 'right' }, { k: 'ttc', w: 31, t: 'Prix TTC', a: 'right' }];
    const xs = []; cols.reduce((x, c) => (xs.push(x), x + c.w), M);
    const RH = 6.25, HH = 8.5, GAP = 1.6;
    fill(COUL.deep); doc.roundedRect(M, y, W - 2 * M, HH, 2, 2, 'F');
    font('semibold', 8.2, '#FFFFFF');
    cols.forEach((c, i) => doc.text(c.t, c.a === 'right' ? xs[i] + c.w - 3 : xs[i] + 3, y + 5.6, { align: c.a || 'left' }));
    y += HH + GAP;

    const lignes = g.lignes;
    for (const p of C.PRODUITS) {
      const ls = lignes.filter(l => l.produit === p.k).sort((a, b) => a.palier - b.palier);
      if (!ls.length) continue;
      const seg = C.SEGMENTS.find(s => s.k === p.segment);
      const hBloc = ls.length * RH;
      // fond du bloc
      fill('#FFFFFF'); stroke(COUL.filet, .2); doc.roundedRect(M, y, W - 2 * M, hBloc, 1.6, 1.6, 'FD');
      ls.forEach((l, i) => {
        const yy = y + i * RH;
        if (l.mode === 'ref') { fill(COUL.ref); doc.rect(xs[1], yy + .15, W - M - xs[1] - .2, RH - .3, 'F'); }
        if (l.mode === 'decideur') { fill(COUL.decideur); doc.rect(xs[1], yy + .15, W - M - xs[1] - .2, RH - .3, 'F'); }
        if (i > 0) { stroke(COUL.filet, .15); doc.line(xs[1], yy, W - M, yy); }
        const ty = yy + RH / 2 + 1.25;
        font(l.mode === 'ref' ? 'bold' : 'semibold', 8, COUL.graphite); doc.text(l.id, xs[1] + 3, ty);
        font('normal', 8, COUL.graphite); doc.text(txt(C.PALIERS[l.palier]), xs[2] + 3, ty);
        if (l.mode === 'decideur') {
          font('semibold', 7.6, COUL.gris); doc.text('DEMANDE À DÉCIDEUR', W - M - 3, ty, { align: 'right', charSpace: .2 });
        } else {
          font('normal', 8.4, COUL.graphite); doc.text(euro(l.ht), xs[3] + cols[3].w - 3, ty, { align: 'right' });
          font(l.mode === 'ref' ? 'bold' : 'semibold', 8.6, COUL.deep); doc.text(euro(l.ttc), xs[4] + cols[4].w - 3, ty, { align: 'right' });
        }
      });
      // colonne produit : bande de couleur du produit, diminutif, code, clientèle
      fill(p.couleur); doc.roundedRect(M + 1.4, y + 1.4, 2.4, hBloc - 2.8, 1.2, 1.2, 'F');
      stroke(COUL.filet, .15); doc.line(xs[1], y, xs[1], y + hBloc);
      const cx = M + 7, cy = y + hBloc / 2;
      font('bold', 10, COUL.deep); doc.text(p.court, cx, cy - 4.2);
      font('normal', 6.6, COUL.gris); doc.text(doc.splitTextToSize(txt(p.nom), xs[1] - cx - 3)[0], cx, cy);
      font('semibold', 6.6, COUL.action); doc.text(txt(`Code ${p.code} · ${p.nomCouleur} · ${seg ? seg.nom : ''}`), cx, cy + 4);
      y += hBloc + GAP;
    }

    // 5. légende et pied de page
    y += 2;
    fill(COUL.ref); doc.roundedRect(M, y, 4, 3.2, .8, .8, 'F');
    font('normal', 7, COUL.gris); doc.text('Prix de référence (PR)', M + 6, y + 2.6);
    fill(COUL.decideur); doc.roundedRect(M + 42, y, 4, 3.2, .8, .8, 'F');
    doc.text('Au-delà de 3 m³ : prix fixé par le décideur', M + 48, y + 2.6);
    doc.text('HT = TTC ÷ ' + txt(C.format(1 + g.tva / 100, 2)), W - M, y + 2.6, { align: 'right' });

    stroke(COUL.filet, .3); doc.line(M, H - M - 7, W - M, H - M - 7);
    font('normal', 6.8, COUL.gris);
    doc.text(txt('Codes dépôt : ' + C.DEPOTS.map(d => `${d.code} ${d.nom}`).join(' · ')), M, H - M - 2.6);
    doc.text('Document interne · Hympyr Energies', W - M, H - M - 2.6, { align: 'right' });
    return doc;
  }

  /* Interface publique : GT_PDF.generer(grille) -> { blob, base64, nom } */
  async function generer(g) {
    const doc = await construire(g);
    const nom = C.nomFichierPdf(g.cree_le);
    const uri = doc.output('datauristring');
    return { blob: doc.output('blob'), base64: uri.slice(uri.indexOf(',') + 1), nom };
  }
  function telecharger({ blob, nom }) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nom;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  window.GT_PDF = { generer, telecharger, TITRE };
})();
