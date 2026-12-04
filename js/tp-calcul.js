/* =====================================================================
   Grille chantiers TP et SMDEA · moteur de calcul
   Fichier pur (aucun accès au DOM ni au réseau) : aperçu en direct dans la page et tests (node --test).
   La base refait le même calcul dans gt_tp_calculer() : le prix enregistré est toujours celui de la base.

   Barème DIREM : prix moyens hebdomadaires publiés chaque lundi par le ministère (DGEC), prix TTC
   du vendredi précédent, en c€/l. On les conserve en € par litre TTC (4 décimales).
   Règle Hympyr (validée le 26/11/2026) : HT = TTC ÷ (1 + TVA). C'est aussi le « prix barème DIREM HT/l »
   de la grille SMDEA (ex. 2,3283 € TTC ÷ 1,2 = 1,94025 € HT/l).

   Bases de calcul (prix HT) :
     PGNRD = barème GNR    PGOD = barème gazole routier    PFODD = barème fioul domestique
     MANUEL = prix saisi chaque semaine (« Par Andréa »)
   Chantiers : prix HT en € par m³ = base HT en € par m³ + ajout en € par m³ (arrondi au centime).
   SMDEA     : prix net HT en € par litre = barème HT/l + majoration ou remise en € par litre (5 décimales).
   ===================================================================== */
(function (racine, fabrique) {
  const api = fabrique();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else racine.GT_TP = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const BASES = [
    { k: 'PGNRD', nom: 'Barème GNR', court: 'GNR', produit: 'gnr' },
    { k: 'PGOD', nom: 'Barème gazole routier', court: 'Gazole', produit: 'gazole' },
    { k: 'PFODD', nom: 'Barème fioul domestique', court: 'FOD', produit: 'fod' },
    { k: 'MANUEL', nom: 'Prix saisi chaque semaine', court: 'Saisi', produit: null }
  ];
  const BASE = Object.fromEntries(BASES.map(b => [b.k, b]));
  /* Produit d'une ligne chantier : choisi par l'administrateur (colonne « Produit »), il donne la couleur du prix.
     Sans choix, déduit de la base ; un prix saisi à la main est du GNR (précision de Quentin, 04/12/2026). */
  const PRODUITS = [{ k: 'gnr', nom: 'GNR' }, { k: 'fod', nom: 'FOD' }, { k: 'gazole', nom: 'Gazole' }];
  const PRODUIT = Object.fromEntries(PRODUITS.map(p => [p.k, p]));
  const produitParDefaut = base => (BASE[base] && BASE[base].produit) || 'gnr';
  /* Les trois barèmes, dans l'ordre d'affichage demandé (GNR, FOD, gazole) */
  const BAREMES = [
    { k: 'gnr', base: 'PGNRD', nom: 'GNR', long: 'Gazole non routier', couleur: '#E07A12' },
    { k: 'fod', base: 'PFODD', nom: 'FOD', long: 'Fioul domestique', couleur: '#C62828' },
    { k: 'gazole', base: 'PGOD', nom: 'Gazole', long: 'Gazole routier', couleur: '#E3B505' }
  ];
  const SOURCE_URL = 'https://www.ecologie.gouv.fr/politiques-publiques/prix-produits-petroliers';

  /* Grille chantiers par défaut (message de Quentin du 04/12/2026). Ajout en € par m³ HT. */
  let n = 0;
  const L = (palier, base, ajout) => ({ id: 'l' + (++n), palier: palier || null, base, produit: produitParDefaut(base), ajout: ajout || 0 });
  const CH = (id, nom, lignes) => ({ id, nom, lignes });
  const NGE = a => [L('< 500 L', 'PGNRD', a[0]), L('500 L – 1 500 L', 'PGNRD', a[1]), L('1 501 L – 5 000 L', 'PGNRD', a[2]), L('+ 5 000 L', 'PGNRD', a[3])];
  const CHANTIERS_DEFAUT = [
    CH('c1', 'Tous', [L(null, 'MANUEL')]),
    CH('c2', 'Enrobés Sud', [L(null, 'MANUEL')]),
    CH('c3', 'Eiffage Saint-Béat', [L(null, 'PGNRD', 60)]),
    CH('c4', 'Guintoli Tarbes', [L(null, 'PGNRD', 0)]),
    CH('c5', 'Omni Travaux', [L(null, 'MANUEL')]),
    CH('c6', 'Razel-Bec tous', [L(null, 'PGNRD', 30)]),
    CH('c7', 'Sablière Malet', [L(null, 'PGNRD', -15)]),
    CH('c8', 'Lherm TP GNR', [L(null, 'PGNRD', -10)]),
    CH('c9', 'Lherm TP GO', [L(null, 'PGOD', -10)]),
    CH('c10', 'NGE 31-81-82', NGE([60, 0, -15, -20])),
    CH('c11', 'NGE 11-09-65', NGE([90, 30, 5, -5]))
  ];

  /* SMDEA : accord-cadre (bordereau signé le 16/10/2026). Ajustement en € par litre HT. */
  const LOT = (lot, produit, lieu, qmin, qmax, ajust) => ({ lot, produit, lieu, qmin, qmax, ajust, delai: '24h à 48h' });
  const SMDEA_DEFAUT = [
    LOT(1, 'GO', 'dans la cuve située au centre de LE FOSSAT', 20000, 50000, -0.010),
    LOT(2, 'GNR', 'dans la cuve située au centre de LE FOSSAT', 1000, 5000, -0.040),
    LOT(3, 'GO', 'dans la cuve située au centre de ST PAUL DE JARRAT', 40000, 110000, -0.010),
    LOT(4, 'GNR', 'dans la cuve située au centre de ST PAUL DE JARRAT', 2000, 8000, -0.040),
    LOT(5, 'GO', 'dans la cuve pour le centre de VILLENEUVE D\'OLMES', 12000, 30000, -0.010),
    LOT(6, 'GO', 'dans la cuve pour l\'usine de compostage de VILLENEUVE D\'OLMES', 15000, 32000, -0.010),
    LOT(7, 'GNR', 'dans la cuve pour l\'usine de compostage de VILLENEUVE D\'OLMES', 10000, 30000, -0.040),
    LOT(8, 'GO', 'dans la cuve pour le centre de LUZENAC', 5000, 30000, 0.010),
    LOT(9, 'GO', 'dans la cuve pour le centre de LATOUR DU CRIEU', 5000, 30000, 0.010),
    LOT(10, 'GO', 'dans la cuve pour le centre de FOIX', 5000, 30000, 0.010),
    LOT(11, 'GO', 'dans la cuve pour la station d\'épuration du PAYS DE FOIX', 15000, 60000, 0.010),
    LOT(12, 'GO', 'dans la cuve pour la station d\'épuration de PAMIERS', 15000, 60000, -0.010)
  ];
  const PRODUIT_SMDEA = { GO: { nom: 'gazole supérieur', bareme: 'gazole' }, GNR: { nom: 'GNR supérieur', bareme: 'gnr' } };
  /* Couleur du prix selon le produit (demande de Quentin du 04/12) : orange GNR, rouge FOD, jaune gazole routier.
     Texte foncé sur l'orange et le jaune, blanc sur le rouge, pour rester lisible (contraste >= 4,5:1). */
  const COULEUR_PRODUIT = {
    gnr: { fond: '#E07A12', texte: '#1C1206' },
    fod: { fond: '#C62828', texte: '#FFFFFF' },
    gazole: { fond: '#E3B505', texte: '#1C1806' }
  };
  /* Produit d'une ligne chantier (choisi, sinon déduit de la base) ou d'un lot SMDEA (GO / GNR) : gnr, fod ou gazole */
  const produitDeLigne = l => l.base ? (PRODUIT[l.produit] ? l.produit : produitParDefaut(l.base)) : (PRODUIT_SMDEA[l.produit] ? PRODUIT_SMDEA[l.produit].bareme : null);
  const designation = l => `Fourniture de ${PRODUIT_SMDEA[l.produit].nom} livré ${l.lieu}`;

  /* ---------- nombres ---------- */
  const arr = (x, d) => { const p = 10 ** d; return Math.round((x + Math.sign(x) * Number.EPSILON * p) * p) / p; };
  const arrondi = x => arr(x, 2);
  /* Saisie française tolérante : « 2,0193 », « 2.0193 », « 201,93 » (c€/l) -> 2.0193 € par litre */
  function lireLitre(saisie) {
    if (saisie === null || saisie === undefined) return null;
    const s = String(saisie).replace(/[\s  €]/g, '').replace(/\/?l$/i, '').replace(',', '.');
    if (!/^\d+(\.\d+)?$/.test(s)) return null;
    let v = parseFloat(s);
    if (v >= 50 && v < 500) v /= 100;          // c€/l ou €/hl
    else if (v >= 500 && v < 5000) v /= 1000;  // € par m³
    if (!(v > 0.3 && v < 5)) return null;      // hors de toute réalité pour un carburant au litre
    return arr(v, 4);
  }
  /* Montant en euros, signe accepté, `dec` décimales au maximum */
  function lireMontant(saisie, dec = 2) {
    if (typeof saisie === 'number') return Number.isFinite(saisie) ? arr(saisie, dec) : null;
    const s = String(saisie ?? '').replace(/[\s  €]/g, '').replace('−', '-').replace(',', '.');
    if (!new RegExp(`^[+-]?\\d+(\\.\\d{1,${dec}})?$`).test(s)) return null;
    return arr(parseFloat(s), dec);
  }

  /* ---------- barème ---------- */
  /* bareme : { gazole_ttc, gnr_ttc, fod_ttc } en € par litre TTC -> bases HT */
  function bases(bareme, tva = 20) {
    const k = 1 + tva / 100, out = {};
    BAREMES.forEach(b => {
      const ttc = +bareme[b.k + '_ttc'];
      const htL = arr(ttc / k, 5);
      out[b.base] = { ttc_l: ttc, ht_l: htL, ht_m3: arrondi(htL * 1000) };
    });
    return out;
  }

  /* ---------- chantiers ---------- */
  /* manuels : { idLigne: prix HT € par m³ } pour les lignes « MANUEL ». Une ligne manuelle sans prix reste à null. */
  function calculerChantiers(chantiers, bareme, manuels = {}, tva = 20) {
    const b = bases(bareme, tva);
    return chantiers.map(c => ({
      id: c.id, nom: c.nom,
      lignes: c.lignes.map(l => {
        let ht = null;
        if (l.base === 'MANUEL') { const m = manuels[l.id]; ht = m === null || m === undefined || m === '' ? null : arrondi(+m); }
        else if (b[l.base]) ht = arrondi(b[l.base].ht_m3 + (+l.ajout || 0));
        else throw new Error(`${c.nom} : base de calcul inconnue (${l.base}).`);
        return { id: l.id, palier: l.palier, base: l.base, produit: produitDeLigne(l), ajout: l.base === 'MANUEL' ? 0 : +l.ajout || 0, ht_m3: ht };
      })
    }));
  }
  /* Contrôles d'une grille chantiers saisie par un administrateur. Renvoie la liste des problèmes. */
  function verifierChantiers(chantiers) {
    const pbs = [], noms = new Set(), ids = new Set();
    if (!Array.isArray(chantiers) || !chantiers.length) return ['La grille doit compter au moins un chantier.'];
    chantiers.forEach((c, i) => {
      const nom = String(c.nom || '').trim();
      if (!nom) pbs.push(`Chantier n° ${i + 1} : nom manquant.`);
      else if (noms.has(nom.toLowerCase())) pbs.push(`${nom} : ce nom est déjà utilisé.`);
      noms.add(nom.toLowerCase());
      if (!c.lignes || !c.lignes.length) pbs.push(`${nom || 'Chantier n° ' + (i + 1)} : au moins une ligne.`);
      const paliers = new Set();
      (c.lignes || []).forEach(l => {
        if (ids.has(l.id)) pbs.push(`${nom} : identifiant de ligne en double.`);
        ids.add(l.id);
        if (!BASE[l.base]) pbs.push(`${nom} : base de calcul inconnue.`);
        if (l.produit !== undefined && l.produit !== null && l.produit !== '' && !PRODUIT[l.produit]) pbs.push(`${nom} : produit GNR, FOD ou gazole.`);
        if (l.base !== 'MANUEL' && (typeof l.ajout !== 'number' || !Number.isFinite(l.ajout) || arrondi(l.ajout) !== l.ajout)) pbs.push(`${nom} : montant ajouté en euros, deux décimales au maximum.`);
        const p = String(l.palier || '').trim().toLowerCase();
        if (c.lignes.length > 1 && !p) pbs.push(`${nom} : chaque palier doit avoir un libellé quand le chantier en a plusieurs.`);
        if (p && paliers.has(p)) pbs.push(`${nom} : palier « ${l.palier} » en double.`);
        paliers.add(p);
      });
    });
    return pbs;
  }

  /* ---------- SMDEA ---------- */
  function calculerSmdea(lots, bareme, tva = 20) {
    const b = bases(bareme, tva);
    return lots.map(l => {
      const ref = b[PRODUIT_SMDEA[l.produit].bareme === 'gnr' ? 'PGNRD' : 'PGOD'].ht_l;
      return { lot: l.lot, produit: l.produit, designation: designation(l), qmin: l.qmin, qmax: l.qmax, delai: l.delai,
        ajust: +l.ajust, bareme_ht_l: ref, net_ht_l: arr(ref + (+l.ajust), 5) };
    });
  }
  function verifierSmdea(lots) {
    const pbs = [], nums = new Set();
    if (!Array.isArray(lots) || !lots.length) return ['Au moins un lot.'];
    lots.forEach(l => {
      const t = `Lot ${l.lot || '?'}`;
      if (!Number.isInteger(l.lot) || l.lot < 1) pbs.push(`${t} : numéro de lot invalide.`);
      if (nums.has(l.lot)) pbs.push(`${t} : numéro déjà utilisé.`);
      nums.add(l.lot);
      if (!PRODUIT_SMDEA[l.produit]) pbs.push(`${t} : produit GO ou GNR.`);
      if (!String(l.lieu || '').trim()) pbs.push(`${t} : lieu de livraison manquant.`);
      if (!Number.isInteger(l.qmin) || !Number.isInteger(l.qmax) || l.qmin < 0 || l.qmax < l.qmin) pbs.push(`${t} : quantités minimum et maximum en litres, maximum au moins égal au minimum.`);
      if (typeof l.ajust !== 'number' || !Number.isFinite(l.ajust) || arr(l.ajust, 3) !== l.ajust || Math.abs(l.ajust) >= 1) pbs.push(`${t} : majoration ou remise en euros par litre, trois décimales au maximum.`);
    });
    return pbs;
  }

  /* ---------- semaines ---------- */
  const isoJour = d => { const p = x => String(x).padStart(2, '0'); return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`; };
  const jour = iso => new Date(String(iso).slice(0, 10) + 'T00:00:00Z');
  /* Lundi de la semaine qui contient la date */
  function lundi(iso) { const d = jour(iso); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return isoJour(d); }
  function ajouterJours(iso, nb) { const d = jour(iso); d.setUTCDate(d.getUTCDate() + nb); return isoJour(d); }
  /* Semaine ISO 8601 : { annee, semaine } (la semaine 1 contient le premier jeudi de janvier) */
  function semaineIso(iso) {
    const d = jour(iso); d.setUTCDate(d.getUTCDate() + 3 - ((d.getUTCDay() + 6) % 7)); // jeudi de la semaine
    const annee = d.getUTCFullYear(), j1 = new Date(Date.UTC(annee, 0, 4));
    return { annee, semaine: 1 + Math.round(((d - j1) / 864e5 - 3 + ((j1.getUTCDay() + 6) % 7)) / 7) };
  }

  /* ---------- formats ---------- */
  function format(x, dec = 2) {
    if (x === null || x === undefined || !Number.isFinite(+x)) return '';
    return (+x).toLocaleString('fr-FR', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }
  const signe = (x, dec) => (x > 0 ? '+' : x < 0 ? '−' : '') + format(Math.abs(x), dec);
  function decrire(l) {
    if (l.base === 'MANUEL') return 'Prix saisi chaque semaine';
    const a = +l.ajout || 0;
    return l.base + (a ? ` ${a > 0 ? '+' : '−'} ${format(Math.abs(a))} €` : '');
  }
  const dateFr = iso => { if (!iso) return ''; const [a, m, j] = String(iso).slice(0, 10).split('-'); return `${j}/${m}/${a}`; };
  /* Identifiant court et unique pour une nouvelle ligne ou un nouveau chantier */
  const nouvelId = (prefixe, existants) => { let i = existants.length + 1; const s = new Set(existants); while (s.has(prefixe + i)) i++; return prefixe + i; };

  return { BASES, BASE, BAREMES, SOURCE_URL, CHANTIERS_DEFAUT, SMDEA_DEFAUT, PRODUIT_SMDEA, COULEUR_PRODUIT, produitDeLigne, PRODUITS, PRODUIT, produitParDefaut,
    arr, arrondi, lireLitre, lireMontant, bases, calculerChantiers, verifierChantiers, calculerSmdea, verifierSmdea,
    designation, lundi, ajouterJours, semaineIso, format, signe, decrire, dateFr, nouvelId };
});
