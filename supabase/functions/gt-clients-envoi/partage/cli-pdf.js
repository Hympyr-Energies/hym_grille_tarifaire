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
           lundi, releve_le, tva, jour }
     jour (grille journalière, lot 4) : date des tarifs ; les prix partent du prix de base saisi ce matin-là
     (« PRIX DE BASE » au lieu de « BARÈME DIREM », encadré du jour au lieu de la semaine, pas de source ministère).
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
    const jour = d.jour ? String(d.jour).slice(0, 10) : null;
    const doc = new JsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape', compress: true });
    doc.setProperties({ title: `${titre} - Hympyr Energies`, subject: jour ? `Tarifs ${d.client.nom} du ${C.jourFr(jour)}` : `Tarifs ${d.client.nom}, semaine ${semaine} ${annee}, barème DIREM du ${C.dateFr(d.lundi)}`, author: 'Hympyr Energies', creator: 'Grille tarifaire Hympyr' });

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

    const lots = d.calcul.type === 'lots';
    const dec = lots ? 5 : 2, enUnite = v => v === null || v === undefined ? null : lots ? C.arr(v / 1000, 5) : v;
    const libPastille = delta => delta > 0 ? '+' + txt(C.format(delta, dec)) + ' €' : delta < 0 ? '−' + txt(C.format(-delta, dec)) + ' €' : 'Inchangé';
    const largeurPastille = delta => { font('semibold', 6.8); return doc.getTextWidth(libPastille(delta)) + 9.6; };
    function pastille(xDroite, y, delta) {
      const up = delta > 0, down = delta < 0, coul = up ? K.hausse : down ? K.baisse : K.neutre;
      const lib = up ? '+' + txt(C.format(delta, dec)) + ' €' : down ? '−' + txt(C.format(-delta, dec)) + ' €' : 'Inchangé';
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
    font('semibold', 8.6, K.action); doc.text(jour ? 'TARIFS HT DU JOUR · RÉVISÉS CHAQUE JOUR OUVRÉ' : 'TARIFS HT · INDEXÉS CHAQUE SEMAINE SUR LE BARÈME DIREM', M, M + 27.6, { charSpace: .2 });
    font('normal', 7.8, K.gris);
    const voirBase = C.baseVisible(cfg, jour);
    doc.text(txt(jour ? (lots ? 'Prix en euros hors taxes par litre, livrés · prix net = prix de base HT du jour + majoration ou remise'
      : voirBase ? 'Prix en euros hors taxes par m³ (1 000 litres), livrés · prix de base du jour fixé par Hympyr Energies'
      : 'Prix en euros hors taxes par m³ (1 000 litres), livrés')
      : lots ? `Prix en euros hors taxes par litre, livrés · prix net = barème DIREM HT de la semaine (prix moyen TTC du ministère ÷ ${C.format(1 + d.tva / 100, 1)}) + majoration ou remise`
      : `Prix en euros hors taxes par m³ (1 000 litres), livrés · barème DIREM HT = prix moyen TTC publié par le ministère ÷ ${C.format(1 + d.tva / 100, 1)}`), M, M + 32);

    /* ---------- encadré de la semaine (haut droite) ---------- */
    const pw = 74, ph = 31, px = W - M - pw, py = M;
    box(px, py, pw, ph, 4, K.deep);
    fill(K.action); doc.roundedRect(px, py + ph - 9.5, pw, 9.5, 4, 4, 'F'); doc.rect(px, py + ph - 9.5, pw, 4, 'F');
    font('semibold', 6.4, K.accent); doc.text(jour ? 'TARIFS VALABLES LE' : 'TARIFS VALABLES', px + pw / 2, py + 6.8, { align: 'center', charSpace: .45 });
    if (jour) {
      const nomJour = C.jourFr(jour).split(' ')[0];
      font('bold', 15, K.blanc); doc.text(C.dateFr(jour), px + pw / 2, py + 14.6, { align: 'center' });
      font('normal', 6.8, K.sauge); doc.text(`${nomJour.charAt(0).toUpperCase() + nomJour.slice(1)} · semaine ${semaine}`, px + pw / 2, py + 19.4, { align: 'center' });
      font('normal', 6.4, K.blanc); doc.text(txt(voirBase ? `Prix de base du ${C.dateFr(jour)}` : 'Prix révisés chaque jour ouvré'), px + pw / 2, py + ph - 3.7, { align: 'center' });
    } else {
      font('bold', 15, K.blanc); doc.text(`Semaine ${semaine} · ${annee}`, px + pw / 2, py + 14.6, { align: 'center' });
      font('normal', 6.8, K.sauge); doc.text((P => `Du lundi ${C.dateFr(P.debut)} au vendredi ${C.dateFr(P.fin)}`)(C.periode(d.lundi)), px + pw / 2, py + 19.4, { align: 'center' });
      font('normal', 6.4, K.blanc); doc.text(txt(`Barème DIREM publié le lundi ${C.dateFr(d.lundi)}`), px + pw / 2, py + ph - 3.7, { align: 'center' });
    }

    /* ---------- bandeau : barèmes utilisés par la grille + contact ---------- */
    // grille journalière sans « Afficher le prix de base » : pas de carte de prix de base, le contact prend la largeur
    const utilisees = voirBase ? C.basesUtilisees(d.calcul) : [];
    const by = py + ph + 5, bh = 15, gap = 4;
    const cartes = utilisees.length + 1, cw = (W - 2 * M - (cartes - 1) * gap) / cartes;
    const NOMS = { PGNRD: ['GNR', 'gnr'], PGOD: ['GAZOLE ROUTIER', 'gazole'], PFODD: ['FIOUL DOMESTIQUE', 'fod'] };
    utilisees.forEach((b, i) => {
      const x = M + i * (cw + gap), v = enUnite(d.calcul.bases[b]);
      box(x, by, cw, bh, 3.4, K.blanc, [K.filet, .25]);
      fill(C.COULEUR_PRODUIT[NOMS[b][1]].fond); doc.roundedRect(x + 3, by + 3, 1.2, bh - 6, .6, .6, 'F');
      // libellé réduit si besoin pour ne jamais passer sous la pastille de variation (cartes étroites)
      const avant0 = d.bases_prec ? enUnite(d.bases_prec[b]) : null, avecPast = v !== null && avant0 !== null && avant0 !== undefined;
      const libB = `${jour ? 'PRIX DE BASE' : 'BARÈME DIREM'} ${NOMS[b][0]} HT`, place = cw - 9.5 - (avecPast ? largeurPastille(C.arr(v - avant0, dec)) + 3 : 0);
      let tB = 6.2; font('semibold', tB, K.action);
      while (doc.getTextWidth(libB) + .3 * (libB.length - 1) > place && tB > 4.6) { tB -= .2; font('semibold', tB, K.action); }
      doc.text(libB, x + 6.5, by + 5.6, { charSpace: .3 });
      const vt = v === null ? '—' : txt(C.format(v, dec)) + ' €';
      font('bold', 11.5, K.deep); doc.text(vt, x + 6.5, by + 11.8);
      const l = doc.getTextWidth(vt);
      font('normal', 6.4, K.gris); doc.text(lots ? 'HT / l' : 'HT / m³', x + 6.5 + l + 2.5, by + 11.6);
      const avant = d.bases_prec ? enUnite(d.bases_prec[b]) : null;
      if (v !== null && avant !== null && avant !== undefined) {
        pastille(x + cw - 3, by + 2.6, C.arr(v - avant, dec));
        font('normal', 5.8, K.gris); doc.text(jour ? 'vs prix précédent' : 'vs semaine précédente', x + cw - 3, by + bh - 2.6, { align: 'right' });
      }
    });
    {
      const x = M + utilisees.length * (cw + gap);
      box(x, by, cw, bh, 3.4, teinte(K.sauge, .55));
      font('semibold', 6.2, K.action); doc.text('COMMANDES ET COTATIONS', x + 5, by + 5.6, { charSpace: .3 });
      font('bold', 9.4, K.deep); doc.text('appro@hympyr.fr', x + 5, by + 11.4);
      font('normal', 7.6, K.graphite); doc.text('05 61 70 03 27', x + cw - 5, by + 11.4, { align: 'right' });
    }

    /* ---------- sections : deux par rangée (grille par lots : un tableau, comme le bordereau) ---------- */
    const secs = d.calcul.sections, men = C.mentions(cfg);
    const top = by + bh + 6, piedH = 8, menH = men.length ? 6 + men.length * 3.9 : 0;
    const zone = H - M - piedH - (menH ? menH + 4 : 0) - top;
    let y = top, rhS = 0; // hauteur de ligne des sections
    if (lots) y = tableLots(d.calcul.lots, top, zone);
    else y = tableSections();
    function tableSections() {
    const parRangee = secs.length > 1 ? 2 : 1, rangees = Math.ceil(secs.length / parRangee);
    const sgap = 5, sw = (W - 2 * M - (parRangee - 1) * sgap) / parRangee;
    // hauteur de ligne commune : la plus grande section de chaque rangée doit tenir
    const nbMax = r => Math.max(...secs.slice(r * parRangee, r * parRangee + parRangee).map(s => s.lignes.length));
    const totalLignes = Array.from({ length: rangees }, (_, r) => nbMax(r)).reduce((a, b) => a + b, 0);
    const entete = 19.5;
    rhS = Math.max(6.4, Math.min(11, (zone - rangees * entete - (rangees - 1) * sgap) / totalLignes));
    let yy = top;
    for (let r = 0; r < rangees; r++) {
      const hr = entete + nbMax(r) * rhS;
      secs.slice(r * parRangee, r * parRangee + parRangee).forEach((s, i) => section(s, M + i * (sw + sgap), yy, sw, hr));
      yy += hr + sgap;
    }
    return yy;
    }

    /* Grille par lots : Lot · Désignation · Ville · quantités · barème · majoration · prix net (pastille produit) · délai.
       La ville a sa colonne pour aérer la désignation (demande de Quentin du 08/12/2026). */
    function tableLots(L, y0, h) {
      const wTot = W - 2 * M;
      const cols = [
        { t: ['LOT'], w: 15 }, { t: ['DÉSIGNATION'], w: 0 }, { t: ['VILLE'], w: 34 },
        { t: ['QTÉ MIN.', 'ANNUELLE (L)'], w: 21, r: true }, { t: ['QTÉ MAX.', 'ANNUELLE (L)'], w: 21, r: true },
        { t: [jour ? 'PRIX DE BASE' : 'BARÈME DIREM', `DU ${C.dateFr(jour || d.lundi)} HT/L`], w: 27, r: true, fort: true }, { t: ['MAJORATION', 'OU REMISE'], w: 21, r: true },
        { t: ['PRIX NET', 'REMISÉ HT/L'], w: 28, r: true }, { t: ['DÉLAI DE', 'LIVRAISON'], w: 20 }];
      cols[1].w = wTot - cols.reduce((a, c) => a + c.w, 0);
      const cx = [M]; cols.forEach((c, i) => cx.push(cx[i] + c.w));
      box(M, y0, wTot, 11, 2.6, K.deep);
      cols.forEach((c, i) => {
        font('bold', 6.2, c.fort ? K.accent : K.blanc);
        c.t.forEach((t, j) => doc.text(t, c.r ? cx[i + 1] - 3 : cx[i] + 3, y0 + (c.t.length === 1 ? 6.8 : 4.6 + j * 3.6), { align: c.r ? 'right' : 'left', charSpace: .2 }));
      });
      const y1 = y0 + 12.2, rh = Math.max(5.2, Math.min(10.6, (h - 12.2) / Math.max(1, L.length) - .8));
      const coupe = (t, w, taille, min) => { // une ou deux lignes, police réduite si besoin : jamais de texte qui déborde
        for (let s2 = taille; s2 >= min; s2 -= .2) {
          font('normal', s2); const l = doc.splitTextToSize(txt(t), w);
          if (l.length <= (rh >= 8 ? 2 : 1)) return { l, s: s2 };
        }
        font('normal', min); return { l: doc.splitTextToSize(txt(t), w).slice(0, rh >= 8 ? 2 : 1), s: min };
      };
      L.forEach((l, i) => {
        const yy = y1 + i * (rh + .8), mid = yy + rh / 2 + 1;
        box(M, yy, wTot, rh, 2, i % 2 ? K.blanc : teinte(K.sauge, .35));
        font('semibold', 7.4, K.deep); doc.text(`N° ${l.lot}`, cx[0] + 3, mid);
        const a = coupe(l.designation, cols[1].w - 6, 7.2, 5.6);
        font('normal', a.s, K.graphite);
        const t0 = a.l.length === 1 ? mid : yy + rh / 2 - .6;
        a.l.forEach((t, j) => doc.text(t, cx[1] + 3, t0 + j * a.s * .42));
        font('semibold', ajuste(l.ville || '', cols[2].w - 6, 7.2, 5.4, 'semibold'), K.deep); doc.text(txt(l.ville || ''), cx[2] + 3, mid);
        font('normal', 7.2, K.graphite);
        doc.text(txt(C.format(l.qmin, 0)), cx[4] - 3, mid, { align: 'right' });
        doc.text(txt(C.format(l.qmax, 0)), cx[5] - 3, mid, { align: 'right' });
        doc.text(l.bareme_ht_l === null ? '—' : txt(C.format(l.bareme_ht_l, 5)), cx[6] - 3, mid, { align: 'right' });
        font('semibold', 7.2, +l.ajust < 0 ? K.action : '#8A5A00');
        doc.text(txt(C.signe(+l.ajust, 3)), cx[7] - 3, mid, { align: 'right' });
        if (l.net_ht_l === null) { font('semibold', 6.6, K.gris); doc.text('—', (cx[7] + cx[8]) / 2, mid, { align: 'center' }); }
        else {
          const c = C.COULEUR_PRODUIT[l.produit] || C.COULEUR_PRODUIT.gnr, ph2 = Math.min(6, rh - 1.4), pyy = yy + (rh - ph2) / 2;
          fill(c.fond); doc.roundedRect(cx[7] + 2, pyy, cols[7].w - 4, ph2, ph2 / 2, ph2 / 2, 'F');
          const t = Math.min(8.4, ph2 * 1.55);
          font('bold', t, c.texte); doc.text(txt(C.format(l.net_ht_l, 5)) + ' €', (cx[7] + cx[8]) / 2, pyy + ph2 / 2 + t * .125, { align: 'center' });
        }
        font('normal', ajuste(l.delai || '', cols[8].w - 5, 6.8, 5.4, 'normal'), K.graphite); doc.text(txt(l.delai || ''), cx[8] + 3, mid);
      });
      return y1 + L.length * (rh + .8) + 3;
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
        const yy = yh + 9 + i * rhS;
        if (i) { stroke(K.filet, .2); doc.line(x + 4, yy, x + w - 4, yy); }
        font('semibold', 8.4, K.deep); doc.text(txt(l.palier), x + 5, yy + rhS / 2 + 1.1);
        cols.forEach((k, j) => {
          const v = l.prix[k.id], x1 = x + cPal + j * cwk + 2, x2 = x1 + cwk - 4;
          if (v === null || v === undefined) { font('semibold', 6.6, K.gris); doc.text('SUR DEMANDE', (x1 + x2) / 2, yy + rhS / 2 + 1, { align: 'center', charSpace: .3 }); return; }
          const c = C.COULEUR_PRODUIT[k.produit], ph2 = Math.min(6.2, rhS - 1.6), pyy = yy + (rhS - ph2) / 2;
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
    if (jour) {
      doc.text(txt(`Hympyr Energies · tarifs ${d.client.nom} du ${C.jourFr(jour)} · prix révisés chaque jour ouvré`), M, H - M - .3);
      doc.text(txt(voirBase ? 'Prix de base fixés chaque matin par Hympyr Energies' : 'Commandes et cotations : appro@hympyr.fr'), W - M, H - M - .3, { align: 'right' });
    } else {
      doc.text(txt(`Hympyr Energies · tarifs ${d.client.nom}, semaine ${semaine} ${annee} · prix révisés chaque lundi selon le barème DIREM`), M, H - M - .3);
      doc.text(txt(`Source : ministère de la Transition écologique (DGEC)${d.releve_le ? `, prix moyens du vendredi ${C.dateFr(d.releve_le)}` : ''}`), W - M, H - M - .3, { align: 'right' });
    }
    return doc;
  }

  return { dessiner, CONTACT, K };
});
