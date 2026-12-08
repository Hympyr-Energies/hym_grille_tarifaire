/* =====================================================================
   Grilles clients · PDF au gabarit Hympyr Energies (A4 paysage, texte vectoriel, Poppins)
   Même charte que la grille tarifaire et la grille chantiers : fond Craie, logo, encadré Vert profond de la semaine,
   pastilles de prix à la couleur du produit (GNR orange, FOD rouge, gazole jaune).
   Document DESTINÉ AU CLIENT : aucune mention interne, aucune autre grille client.

   Module pur, partagé par la page (bouton « PDF ») et la fonction Edge gt-clients-envoi (PDF joint à l'e-mail
   automatique) : il ne charge rien lui-même. L'appelant fournit le constructeur jsPDF, les polices Poppins
   (base64, ou null : Helvetica) et le logo ({ data: PNG en data URI ou base64, r: largeur / hauteur }, ou null).

   dessiner(jsPDF, d, ressources) -> doc jsPDF
     d = { client: { nom, slug, config }, calcul (GT_CLI.calculer), bases_prec (bases de la semaine précédente ou null),
           lundi, releve_le, tva }
   ===================================================================== */
(function (racine, fabrique) {
  const api = fabrique(racine);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else racine.GT_CLI_PDF = api;
})(typeof self !== 'undefined' ? self : this, function (racine) {
  'use strict';
  const CLI = () => (typeof module === 'object' && module.exports ? require('./cli-calcul.js') : racine.GT_CLI);

  const K = { deep: '#073D27', action: '#1F704F', accent: '#28CB88', sauge: '#D5E7DC', graphite: '#1D2226', gris: '#5B636A', filet: '#DEDCD5', craie: '#F5F4F0', blanc: '#FFFFFF',
    hausse: '#1E9E5A', baisse: '#D93B3B', neutre: '#8A9096' };
  const W = 297, H = 210, M = 12;
  const TEXTE_ETIQUETTE = { gnr: '#B85F0A', gnr_plus: '#5C3A1E', fod: '#A11F1F', gazole: '#7A5F00' };
  const CONTACT = 'Commandes et cotations : appro@hympyr.fr · 05 61 70 03 27';
  const rgb = h => h.replace('#', '').match(/../g).map(x => parseInt(x, 16));
  const teinte = (h, p) => '#' + rgb(h).map(v => Math.round(255 - (255 - v) * p).toString(16).padStart(2, '0')).join('');
  const txt = s => String(s ?? '').replace(/[  ]/g, ' ');

  function dessiner(JsPDF, d, res = {}) {
    const C = CLI();
    const { semaine, annee } = C.semaineIso(d.lundi);
    const cfg = d.client.config || {};
    const titre = cfg.titre || `Tarifs ${d.client.nom}`;
    const doc = new JsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape', compress: true });
    doc.setProperties({ title: `${titre} - Hympyr Energies`, subject: `Tarifs ${d.client.nom}, semaine ${semaine} ${annee}, barème DIREM du ${C.dateFr(d.lundi)}`, author: 'Hympyr Energies', creator: 'Grille tarifaire Hympyr' });

    let F = 'helvetica';
    const p = res.polices;
    if (p && p[0] && p[1] && p[2]) {
      doc.addFileToVFS('P-r.ttf', p[0]); doc.addFont('P-r.ttf', 'Poppins', 'normal');
      doc.addFileToVFS('P-sb.ttf', p[1]); doc.addFont('P-sb.ttf', 'Poppins', 'semibold');
      doc.addFileToVFS('P-b.ttf', p[2]); doc.addFont('P-b.ttf', 'Poppins', 'bold');
      F = 'Poppins';
    }
    const font = (style, size, color) => { doc.setFont(F, F === 'helvetica' && style === 'semibold' ? 'bold' : style); doc.setFontSize(size); doc.setTextColor(...rgb(color || K.graphite)); };
    const fill = c => doc.setFillColor(...rgb(c));
    const stroke = (c, w = .2) => { doc.setDrawColor(...rgb(c)); doc.setLineWidth(w); };
    const box = (x, y, w, h, rr, c, line) => { fill(c); if (line) { stroke(line[0], line[1]); doc.roundedRect(x, y, w, h, rr, rr, 'FD'); } else doc.roundedRect(x, y, w, h, rr, rr, 'F'); };
    const ajuste = (t, w, taille, min, style) => { let s = taille; do { font(style, s); if (doc.getTextWidth(txt(t)) <= w) break; s -= .2; } while (s > min); return s; };
    const prixTxt = v => txt(C.format(v, 2)) + ' €';

    function pastille(xDroite, y, delta) {
      const up = delta > 0, down = delta < 0, coul = up ? K.hausse : down ? K.baisse : K.neutre;
      const lib = up ? '+' + txt(C.format(delta, 2)) + ' €' : down ? '−' + txt(C.format(-delta, 2)) + ' €' : 'Inchangé';
      font('semibold', 6.8, K.blanc);
      const w = doc.getTextWidth(lib) + 9.6, h = 5.2;
      box(xDroite - w, y, w, h, 2.6, coul); fill(K.blanc);
      const cx = xDroite - w + 3.7, cy = y + h / 2;
      if (up) doc.triangle(cx - 1.7, cy + 1.1, cx + 1.7, cy + 1.1, cx, cy - 1.4, 'F');
      else if (down) doc.triangle(cx - 1.7, cy - 1.1, cx + 1.7, cy - 1.1, cx, cy + 1.4, 'F');
      else { doc.rect(cx - 1.5, cy - .9, 3, .55, 'F'); doc.rect(cx - 1.5, cy + .35, 3, .55, 'F'); }
      doc.text(lib, xDroite - w + 6.6, cy + 1.15);
    }

    /* ---------- fond, logo, titre ---------- */
    fill(K.craie); doc.rect(0, 0, W, H, 'F');
    fill(teinte(K.accent, .10)); doc.circle(-6, -10, 60, 'F');
    fill(teinte(K.accent, .16)); doc.circle(-14, -18, 44, 'F');
    const lg = res.logo, lh = 11, lw = lg ? lh * lg.r : 60;
    if (lg) doc.addImage(lg.data, 'PNG', M, M, lw, lh);
    else { font('bold', 16, K.deep); doc.text('HYMPYR ENERGIES', M, M + 8); }

    // badge « offre réservée », à côté du logo
    const badge = `OFFRE RÉSERVÉE · ${txt(d.client.nom).toUpperCase()}`;
    font('semibold', 6.4, K.blanc);
    const bw = doc.getTextWidth(badge) + badge.length * .28 + 10;
    box(M + lw + 6, M + 2.6, bw, 5.8, 2.9, K.deep);
    fill(K.accent); doc.circle(M + lw + 9.2, M + 5.5, .9, 'F');
    doc.text(badge, M + lw + 11.4, M + 6.6, { charSpace: .28 });

    // logo du client (facultatif, PNG) : aligné à droite, juste avant l'encadré de la semaine, 13 mm de haut au plus
    const lc = d.client.logo;
    if (lc && lc.data && +lc.r > 0) {
      const xFin = W - M - 74 - 7, xDebut = M + lw + 6 + bw + 6;
      let ch = 13, cw = ch * lc.r;
      if (cw > xFin - xDebut) { cw = Math.max(0, xFin - xDebut); ch = cw / lc.r; }
      if (cw > 8) { try { doc.addImage(lc.data, 'PNG', xFin - cw, M + (13 - ch) / 2, cw, ch); } catch (e) { /* logo illisible : PDF sans logo */ } }
    }

    const tw = W - 2 * M - 74 - 8;
    font('bold', ajuste(titre, tw, 17, 12, 'bold'), K.deep); doc.text(txt(titre), M, M + 22);
    font('semibold', 8.6, K.action); doc.text('TARIFS HT · INDEXÉS CHAQUE SEMAINE SUR LE BARÈME DIREM', M, M + 27.6, { charSpace: .2 });
    font('normal', 7.8, K.gris);
    doc.text(txt(`Prix en euros hors taxes par m³ (1 000 litres), livrés · barème DIREM HT = prix moyen TTC publié par le ministère ÷ ${C.format(1 + d.tva / 100, 1)}`), M, M + 32);

    /* ---------- encadré de la semaine (haut droite) ---------- */
    const pw = 74, ph = 31, px = W - M - pw, py = M;
    box(px, py, pw, ph, 4, K.deep);
    fill(K.action); doc.roundedRect(px, py + ph - 9.5, pw, 9.5, 4, 4, 'F'); doc.rect(px, py + ph - 9.5, pw, 4, 'F');
    font('semibold', 6.4, K.accent); doc.text('TARIFS VALABLES', px + pw / 2, py + 6.8, { align: 'center', charSpace: .45 });
    font('bold', 15, K.blanc); doc.text(`Semaine ${semaine} · ${annee}`, px + pw / 2, py + 14.6, { align: 'center' });
    font('normal', 6.8, K.sauge); doc.text((P => `Du lundi ${C.dateFr(P.debut)} au vendredi ${C.dateFr(P.fin)}`)(C.periode(d.lundi)), px + pw / 2, py + 19.4, { align: 'center' });
    font('normal', 6.4, K.blanc); doc.text(txt(`Barème DIREM publié le lundi ${C.dateFr(d.lundi)}`), px + pw / 2, py + ph - 3.7, { align: 'center' });

    /* ---------- bandeau : barèmes utilisés par la grille + contact ---------- */
    const utilisees = [...new Set((cfg.sections || []).flatMap(s => s.colonnes.map(k => k.base)))];
    const by = py + ph + 5, bh = 15, gap = 4;
    const cartes = utilisees.length + 1, cw = (W - 2 * M - (cartes - 1) * gap) / cartes;
    const NOMS = { PGNRD: ['GNR', 'gnr'], PGOD: ['GAZOLE ROUTIER', 'gazole'], PFODD: ['FIOUL DOMESTIQUE', 'fod'] };
    utilisees.forEach((b, i) => {
      const x = M + i * (cw + gap), v = d.calcul.bases[b];
      box(x, by, cw, bh, 3.4, K.blanc, [K.filet, .25]);
      fill(C.COULEUR_PRODUIT[NOMS[b][1]].fond); doc.roundedRect(x + 3, by + 3, 1.2, bh - 6, .6, .6, 'F');
      font('semibold', 6.2, K.action); doc.text(`BARÈME DIREM ${NOMS[b][0]} HT · ${b}`, x + 6.5, by + 5.6, { charSpace: .3 });
      font('bold', 11.5, K.deep); doc.text(v === null ? '—' : prixTxt(v), x + 6.5, by + 11.8);
      const l = doc.getTextWidth(v === null ? '—' : prixTxt(v));
      font('normal', 6.4, K.gris); doc.text('HT / m³', x + 6.5 + l + 2.5, by + 11.6);
      const avant = d.bases_prec ? d.bases_prec[b] : null;
      if (v !== null && avant !== null && avant !== undefined) {
        pastille(x + cw - 3, by + 2.6, C.arr(v - avant, 2));
        font('normal', 5.8, K.gris); doc.text('vs semaine précédente', x + cw - 3, by + bh - 2.6, { align: 'right' });
      }
    });
    {
      const x = M + utilisees.length * (cw + gap);
      box(x, by, cw, bh, 3.4, teinte(K.sauge, .55));
      font('semibold', 6.2, K.action); doc.text('COMMANDES ET COTATIONS', x + 5, by + 5.6, { charSpace: .3 });
      font('bold', 9.4, K.deep); doc.text('appro@hympyr.fr', x + 5, by + 11.4);
      font('normal', 7.6, K.graphite); doc.text('05 61 70 03 27', x + cw - 5, by + 11.4, { align: 'right' });
    }

    /* ---------- sections : deux par rangée ---------- */
    const secs = d.calcul.sections, men = C.mentions(cfg);
    const top = by + bh + 6, piedH = 8, menH = men.length ? 6 + men.length * 3.9 : 0;
    const zone = H - M - piedH - (menH ? menH + 4 : 0) - top;
    const parRangee = secs.length > 1 ? 2 : 1, rangees = Math.ceil(secs.length / parRangee);
    const sgap = 5, sw = (W - 2 * M - (parRangee - 1) * sgap) / parRangee;
    // hauteur de ligne commune : la plus grande section de chaque rangée doit tenir
    const nbMax = r => Math.max(...secs.slice(r * parRangee, r * parRangee + parRangee).map(s => s.lignes.length));
    const totalLignes = Array.from({ length: rangees }, (_, r) => nbMax(r)).reduce((a, b) => a + b, 0);
    const entete = 19.5;
    const rh = Math.max(6.4, Math.min(11, (zone - rangees * entete - (rangees - 1) * sgap) / totalLignes));
    let y = top;
    for (let r = 0; r < rangees; r++) {
      const hr = entete + nbMax(r) * rh;
      secs.slice(r * parRangee, r * parRangee + parRangee).forEach((s, i) => section(s, M + i * (sw + sgap), y, sw, hr));
      y += hr + sgap;
    }

    function section(s, x, y0, w, h) {
      box(x, y0, w, h, 3.4, K.blanc, [K.filet, .25]);
      // bandeau titre
      box(x, y0, w, 10.5, 3.4, K.deep); fill(K.deep); doc.rect(x, y0 + 6, w, 4.5, 'F');
      font('bold', ajuste(s.titre, w * .58, 9.6, 7, 'bold'), K.blanc); doc.text(txt(s.titre), x + 5, y0 + 6.9);
      if (s.sous_titre) { font('normal', ajuste(s.sous_titre, w * .38, 6.6, 5.4, 'normal'), K.sauge); doc.text(txt(s.sous_titre), x + w - 5, y0 + 6.7, { align: 'right' }); }
      // en-tête des colonnes
      const cPal = Math.min(42, w * .34), cols = s.colonnes, cwk = (w - cPal - 4) / cols.length;
      const yh = y0 + 10.5;
      fill(teinte(K.sauge, .45)); doc.rect(x + .15, yh, w - .3, 9, 'F');
      font('semibold', 6.2, K.action); doc.text('QUANTITÉ LIVRÉE', x + 5, yh + 5.6, { charSpace: .3 });
      cols.forEach((k, j) => {
        const cx = x + cPal + j * cwk + cwk / 2;
        // Pastille ajustée au nom : la largeur compte l'espacement des lettres (getTextWidth l'ignore),
        // et la police se réduit si le nom dépasse la colonne.
        const lib = txt(k.libelle).toUpperCase(), cs = .2, larg = () => doc.getTextWidth(lib) + cs * Math.max(0, lib.length - 1);
        let tl = 7; font('bold', tl, TEXTE_ETIQUETTE[k.produit] || K.deep);
        while (larg() + 6 > cwk - 2 && tl > 5) { tl -= .2; font('bold', tl, TEXTE_ETIQUETTE[k.produit] || K.deep); }
        const tw = larg(), lw2 = tw + 6;
        fill(teinte(C.COULEUR_PRODUIT[k.produit].fond, .2)); doc.roundedRect(cx - lw2 / 2, yh + 2.2, lw2, 4.6, 2.3, 2.3, 'F');
        doc.text(lib, cx - tw / 2, yh + 5.4, { charSpace: cs });
      });
      // paliers
      s.lignes.forEach((l, i) => {
        const yy = yh + 9 + i * rh;
        if (i) { stroke(K.filet, .2); doc.line(x + 4, yy, x + w - 4, yy); }
        font('semibold', 8.4, K.deep); doc.text(txt(l.palier), x + 5, yy + rh / 2 + 1.1);
        cols.forEach((k, j) => {
          const v = l.prix[k.id], x1 = x + cPal + j * cwk + 2, x2 = x1 + cwk - 4;
          if (v === null || v === undefined) { font('semibold', 6.6, K.gris); doc.text('SUR DEMANDE', (x1 + x2) / 2, yy + rh / 2 + 1, { align: 'center', charSpace: .3 }); return; }
          const c = C.COULEUR_PRODUIT[k.produit], ph2 = Math.min(6.2, rh - 1.6), pyy = yy + (rh - ph2) / 2;
          fill(c.fond); doc.roundedRect(x1, pyy, x2 - x1, ph2, ph2 / 2, ph2 / 2, 'F');
          const t = Math.min(9.6, ph2 * 1.7);
          font('bold', t, c.texte); doc.text(prixTxt(v), (x1 + x2) / 2, pyy + ph2 / 2 + t * .125, { align: 'center' });
        });
      });
    }

    /* ---------- mentions ---------- */
    if (men.length) {
      const my = Math.min(y, H - M - piedH - menH); // juste sous les grilles
      box(M, my, W - 2 * M, menH, 3.4, teinte(K.sauge, .35));
      font('semibold', 6.2, K.action); doc.text('CONDITIONS', M + 5, my + 5, { charSpace: .3 });
      men.forEach((m, i) => {
        fill(K.accent); doc.circle(M + 6, my + 8.6 + i * 3.9, .7, 'F');
        font('normal', 7.2, K.graphite); doc.text(txt(m), M + 8.5, my + 9.5 + i * 3.9);
      });
    }

    /* ---------- pied de page ---------- */
    stroke(K.filet, .3); doc.line(M, H - M - 4.2, W - M, H - M - 4.2);
    font('normal', 6.6, K.gris);
    doc.text(txt(`Hympyr Energies · tarifs ${d.client.nom}, semaine ${semaine} ${annee} · prix révisés chaque lundi selon le barème DIREM`), M, H - M - .3);
    doc.text(txt(`Source : ministère de la Transition écologique (DGEC)${d.releve_le ? `, prix moyens du vendredi ${C.dateFr(d.releve_le)}` : ''}`), W - M, H - M - .3, { align: 'right' });
    return doc;
  }

  return { dessiner, CONTACT, K };
});
