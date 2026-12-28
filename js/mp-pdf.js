/* Marchés publics — PDF à la charte Hympyr Energies (A4 paysage, une page).
   Module pur partagé par la page et la fonction Edge gt-mp-envoi. Deux documents :
     - avec marché : barème public + prix nets du marché (pièce jointe de l'e-mail) ;
     - sans marché : barème public seul (à joindre aux factures).
   Document client : ni comparaison DGEC, ni mention interne.
   dessiner(jsPDF, M, { marche, bareme, lignes }, { polices: [regular, semibold, bold] base64 | null, logo: { data, r } | null }) -> doc */
(function (racine, fabrique) {
  const api = fabrique();
  if (typeof module === 'object' && module.exports) module.exports = api; else racine.GT_MP_PDF = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const K = { deep: '#073D27', action: '#1F704F', accent: '#28CB88', sauge: '#D5E7DC', graphite: '#1D2226', gris: '#5B636A', filet: '#DEDCD5', craie: '#F5F4F0', blanc: '#FFFFFF' };
  const W = 297, H = 210, MG = 14;
  const rgb = h => h.replace('#', '').match(/../g).map(x => parseInt(x, 16));
  const txt = s => String(s ?? '').replace(/[\u00A0\u202F]/g, ' ').replace(/\u2212/g, '-');

  function dessiner(JsPDF, M, d, res = {}) {
    const doc = new JsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape', compress: true });
    const m = d.marche || null, b = d.bareme, titre = m ? m.nom : 'Barème public';
    doc.setProperties({ title: `${titre} - Hympyr Energies`, subject: `Tarifs applicables au ${M.dateFr(b.date_application)}`, author: 'Hympyr Energies', creator: 'Grille tarifaire Hympyr' });
    let F = 'helvetica';
    const p = res.polices;
    if (p && p[0] && p[1] && p[2]) {
      [['normal', p[0]], ['semibold', p[1]], ['bold', p[2]]].forEach(([s, x]) => { doc.addFileToVFS(`P-${s}.ttf`, x); doc.addFont(`P-${s}.ttf`, 'Poppins', s); });
      F = 'Poppins';
    }
    const font = (s, t, c = K.graphite) => { doc.setFont(F, F === 'helvetica' && s === 'semibold' ? 'bold' : s); doc.setFontSize(t); doc.setTextColor(...rgb(c)); };
    const boite = (x, y, w, h, r, c) => { doc.setFillColor(...rgb(c)); doc.roundedRect(x, y, w, h, r, r, 'F'); };
    // police réduite si le texte dépasse la place disponible : jamais de chevauchement
    const ecrire = (t, x, y, w, s, taille, c, align = 'left') => { t = txt(t); let k = taille; font(s, k, c); while (doc.getTextWidth(t) > w && k > 5) { k -= .2; font(s, k, c); } doc.text(t, x, y, { align }); };

    doc.setFillColor(...rgb(K.craie)); doc.rect(0, 0, W, H, 'F');
    if (res.logo) doc.addImage(res.logo.data, 'PNG', MG, MG, 11 * res.logo.r, 11); else ecrire('HYMPYR ENERGIES', MG, MG + 8, 100, 'bold', 16, K.deep);
    const pw = 82, px = W - MG - pw;
    boite(px, MG, pw, 27, 4, K.deep);
    ecrire('TARIFS APPLICABLES À COMPTER DU', px + pw / 2, MG + 8, pw - 8, 'semibold', 7, K.accent, 'center');
    ecrire(M.dateFr(b.date_application), px + pw / 2, MG + 17.5, pw - 8, 'bold', 17, K.blanc, 'center');
    ecrire('Prix en euros par m³ (1 000 litres)', px + pw / 2, MG + 23, pw - 8, 'normal', 7, K.sauge, 'center');
    ecrire(titre, MG, MG + 22, px - MG - 8, 'bold', 18, K.deep);
    ecrire(m ? `${m.reference} · barème public et prix nets remisés` : 'Barème public Hympyr Energies, prix HT et TTC (TVA 20 %)', MG, MG + 28, px - MG - 8, 'normal', 9, K.gris);

    /* tableau : colonnes [{ t, w (part), r }], lignes [{ c: [textes], coul }] */
    function tableau(y, nom, cols, lignes, rh) {
      ecrire(nom.toUpperCase(), MG, y, W - 2 * MG, 'semibold', 8.5, K.action);
      y += 3.5;
      const wt = W - 2 * MG, tot = cols.reduce((a, c) => a + c.w, 0), xs = [MG];
      cols.forEach((c, i) => xs.push(xs[i] + wt * c.w / tot));
      const he = cols.some(c => c.t.includes('\n')) ? 11 : 9; // en-tête sur deux lignes si besoin
      boite(MG, y, wt, he, 2.5, K.deep);
      cols.forEach((c, i) => { const l = c.t.split('\n'); l.forEach((t, k) => ecrire(t, i ? xs[i + 1] - 5 : xs[i] + 8, y + he / 2 + 1.4 + (k - (l.length - 1) / 2) * 3.4, xs[i + 1] - xs[i] - 6, 'semibold', he > 9 ? 6.6 : 7.6, K.blanc, i ? 'right' : 'left')); });
      y += he + 1;
      lignes.forEach(l => {
        boite(MG, y, wt, rh, 2.5, K.blanc);
        boite(MG + 3, y + 2, 1.4, rh - 4, .7, l.coul);
        l.c.forEach((t, i) => {
          const fort = i === l.c.length - (m && cols.length > 3 ? 2 : 1);
          if (!i && l.sous) { ecrire(t, xs[0] + 8, y + rh / 2 - .3, xs[1] - xs[0] - 10, 'semibold', 9, K.deep); ecrire(l.sous, xs[0] + 8, y + rh / 2 + 3.4, xs[1] - xs[0] - 10, 'normal', 6.4, K.gris); }
          else ecrire(t, i ? xs[i + 1] - 5 : xs[i] + 8, y + rh / 2 + 1.3, xs[i + 1] - xs[i] - 8, !i || fort ? 'semibold' : 'normal', fort && i ? 10.5 : 9.5, !i || fort ? K.deep : K.graphite, i ? 'right' : 'left');
        });
        y += rh + 1;
      });
      return y + 7;
    }
    const e = v => M.format(v) + ' €';
    const visibles = m ? M.produitsMarche(m) : null, publics = M.PRODUITS.filter(x => (!visibles || visibles.includes(x.k)) && M.num(b.prix[x.k])).map(x => ({ coul: x.fond, c: [x.nom, e(b.prix[x.k]), e(M.ttc(b.prix[x.k]))] }));
    const n = publics.length + (m ? d.lignes.length : 0), dispo = H - MG - 16 - 52 - (m ? 2 : 1) * 22;
    const rh = Math.min(m ? 11.5 : 15, dispo / n - 1);
    let y = MG + 40;
    if (m) {
      const remises = M.colonnesRemise(d.lignes), vol = M.avecVolume(d.lignes), wr = remises.length > 1 ? 15 : 16;
      const nets = d.lignes.map(l => ({ coul: M.PRODUIT[l.produit].fond, sous: l.adresse, c: [M.nomLigne(l), ...(vol ? [l.volume || '-'] : []), e(l.bareme_ht), ...remises.map(c => c.v(l) ? '- ' + e(c.v(l)) : '0,00 €'), e(l.net_ht), e(l.net_ttc)] }));
      y = tableau(y, 'Vos prix nets', [{ t: nets.some(x => x.sous) ? 'Site' : 'Produit', w: remises.length > 3 ? 38 : 34 }, ...(vol ? [{ t: 'Volume par\ncommande', w: 14 }] : []), { t: 'Barème HT', w: 16 }, ...remises.map(c => ({ t: c.t, w: wr })), { t: 'Prix net HT', w: 17 }, { t: 'Prix net TTC', w: 17 }], nets, rh);
    }
    y = tableau(y, 'Barème public Hympyr Energies', [{ t: 'Produit', w: 50 }, { t: 'Prix HT', w: 25 }, { t: 'Prix TTC', w: 25 }], publics, rh);

    doc.setDrawColor(...rgb(K.filet)); doc.setLineWidth(.3); doc.line(MG, H - MG - 5, W - MG, H - MG - 5);
    ecrire('TVA 20 %. Prix applicables jusqu\'à la publication du barème suivant.', MG, H - MG, 130, 'normal', 7.4, K.gris);
    ecrire('Hympyr Energies · appro@hympyr.fr · 05 61 70 03 27', W - MG, H - MG, 120, 'semibold', 7.4, K.deep, 'right');
    return doc;
  }
  return { dessiner };
});
