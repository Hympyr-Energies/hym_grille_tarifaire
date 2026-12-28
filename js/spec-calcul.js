/* =====================================================================
   Grilles spécifiques · moteurs de calcul (demande de Quentin du 10/12/2026)
   Fichier pur (aucun accès au DOM ni au réseau) : page et tests (node --test).

   Trois modèles, chacun avec le mode de calcul du tableau du client, sans rien changer à ses formules :

   tarn  · Département du Tarn, accord-cadre en lots, grille classée par mois, cotée au jour, en € HT par litre.
           L'onglet maître « LOT » conditionne tous les lots (décision de Quentin du 10/12) :
             prix d'une tranche = prix de base du produit (saisi) + écart de la tranche (€/L) ;
             prix remisé d'un lot = prix de la tranche − remise du lot (€/L).

   ccj   · Cadre de cotation journalière 20MC0353AOO (groupement), en € HT par m³, une colonne par produit et tranche :
             D  = A × B × C                (Platt's USD/t × densité t/m³ × parité, formule du cadre)
             PP = D + E + F + G + H        (taxes, transport, frais de structure, biocarburants)
             PN = arrondi(PP × R1 × R2, 4) (remise contractuelle × remise conjoncturelle), PN ÷ 1 000 = € par litre.
           Lignes jaunes saisies chaque jour : A (Platt's), C (parité, lue à la BCE), R2. B change rarement.
           Une case blanche vide reste vide (comptée 0 dans la somme, comme dans Excel).

   colas · Colas, tarif journalier par site en € HT par m³ rendu déchargé :
             prix = Platt's × densité ÷ parité + différentiel + TICPE, au site de référence ;
             autres sites = site de référence + écart fixe du site ; GNR+ = GNR du site + supplément ;
             bord à engin = Platt's GNR × densité ÷ parité + TICPE GNR + différentiel + supplément.

   TICPE GNR : TICPE GNR TP de la grille interne (saisie en TTC, ÷ 1,2), modifiable dans chaque cotation.
   Les prix sont calculés en HT ; l'affichage peut passer en TTC (× 1 + TVA).
   ===================================================================== */
(function (racine, fabrique) {
  const api = fabrique();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else racine.GT_SPEC = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MODELES = {
    tarn: { nom: 'Grille par lots', long: 'Une cotation par jour, archives classées par mois, prix en € HT par litre', frequence: 'Journalière', unite: '€ HT / L' },
    ccj: { nom: 'Cotation journalière Platt\'s', long: 'Cadre de cotation journalière imposé par le marché, en € HT par m³', frequence: 'Journalière', unite: '€ HT / m³' },
    colas: { nom: 'Tarif journalier par site', long: 'Platt\'s, différentiel et écart par site, en € HT par m³ rendu déchargé', frequence: 'Journalière', unite: '€ HT / m³' }
  };
  const PLATTS_CCJ = [
    { k: 'ulsd', nom: 'Gazole et GNR' },
    { k: 'fioul', nom: 'Fioul' },
    { k: 'sp95', nom: 'SP95' }
  ];

  const num = x => typeof x === 'number' && isFinite(x);
  const arr = (x, n = 4) => { if (!num(x)) return null; const f = Math.pow(10, n); return Math.round((x + Math.sign(x) * 1e-12) * f) / f; };
  // Excel ROUND(x, n) : arrondi au plus proche, moitié vers l'extérieur
  const arrExcel = (x, n) => arr(x, n);
  const lireNombre = t => {
    if (num(t)) return t;
    if (t === null || t === undefined) return null;
    const s = String(t).replace(/[\s  €]/g, '').replace(',', '.');
    if (!/^[+-]?\d+(\.\d+)?$/.test(s)) return null;
    return parseFloat(s);
  };
  const format = (x, min = 2, max = min) => num(x) ? x.toLocaleString('fr-FR', { minimumFractionDigits: min, maximumFractionDigits: max }) : '';
  const ttc = (x, tva) => num(x) ? x * (1 + (num(tva) ? tva : 20) / 100) : x;
  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
  const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  const moisFr = m => { const x = /^(\d{4})-(\d{2})$/.exec(m || ''); return x ? `${MOIS[+x[2] - 1]} ${x[1]}` : ''; };
  const dateFr = j => { const x = /^(\d{4})-(\d{2})-(\d{2})$/.exec(j || ''); return x ? `${x[3]}/${x[2]}/${x[1]}` : ''; };

  /* ---------------------------------------------------------------- tarn */
  function calculerTarn(config, saisie) {
    const bases = (saisie && saisie.bases) || {};
    const maitre = {};
    for (const p of config.produits) {
      const b = num(bases[p.id]) ? bases[p.id] : null;
      maitre[p.id] = p.tranches.map(t => b === null ? null : arr(b + (num(t.ecart) ? t.ecart : 0)));
    }
    const lots = config.lots.map(l => ({
      id: l.id,
      produits: l.produits.map(lp => {
        const prix = maitre[lp.id] || [];
        return {
          id: lp.id,
          prix,
          remises: lp.remises,
          remise_prix: prix.map((v, i) => v === null || !num(lp.remises[i]) ? null : arr(v - lp.remises[i]))
        };
      })
    }));
    return { maitre, lots };
  }
  function verifierTarn(config, saisie) {
    const err = [];
    if (!/^\d{4}-\d{2}$/.test((saisie && saisie.mois) || '')) err.push('Choisissez le mois de la grille.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test((saisie && saisie.date_remise) || '')) err.push('Date de remise manquante.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test((saisie && saisie.date_livraison) || '')) err.push('Date de livraison manquante.');
    for (const p of config.produits) {
      const v = saisie && saisie.bases ? saisie.bases[p.id] : null;
      if (!num(v)) err.push(`Prix de base ${p.libelle} manquant.`);
      else if (v <= 0 || v > 10) err.push(`Prix de base ${p.libelle} hors bornes (0 à 10 € par litre).`);
    }
    return err;
  }

  /* ---------------------------------------------------------------- ccj */
  // valeur d'une ligne pour une colonne : saisie du jour si la ligne est jaune, sinon paramètre de la grille
  function ligneCcj(config, saisie, c, k) {
    if (k === 'A') return saisie && saisie.platts ? saisie.platts[c.platts] : null;
    if (k === 'C') return saisie ? saisie.parite : null;
    if (k === 'R2') return saisie && saisie.r2 ? saisie.r2[c.id] : null;
    if (k === 'E' && c.ticpe === 'gnr' && saisie && num(saisie.ticpe_gnr)) return saisie.ticpe_gnr;
    return c[k];
  }
  function calculerCcj(config, saisie) {
    const colonnes = config.colonnes.map(c => {
      const v = {};
      for (const k of ['A', 'B', 'C', 'E', 'F', 'G', 'H', 'R1', 'R2']) v[k] = ligneCcj(config, saisie, c, k);
      const D = num(v.A) && num(v.B) && num(v.C) ? v.A * v.B * v.C : null;
      // SUM d'Excel : une case vide ou du texte compte 0
      const PP = D === null ? null : D + ['E', 'F', 'G', 'H'].reduce((s, k) => s + (num(v[k]) ? v[k] : 0), 0);
      const PN = PP === null || !num(v.R1) || !num(v.R2) ? null : arrExcel(PP * v.R1 * v.R2, 4);
      return { id: c.id, ...v, D, PP, PN, L: PN === null ? null : PN / 1000 };
    });
    return { colonnes };
  }
  // Remise conjoncturelle (R2) : une seule case de saisie par produit (Quentin, 17/12/2026). Les colonnes qui se suivent
  // avec le même groupe sont réunies ; les sites fioul à une seule tranche (Jurvielle, Antichan) partagent une case.
  // L'enregistrement, l'Excel et le PDF gardent une valeur par colonne.
  const cleR2 = g => /jurvielle|antichan/i.test(g || '') ? 'fioul-sites' : String(g || '');
  function groupesR2(colonnes) {
    const out = [];
    for (const c of colonnes || []) {
      const k = cleR2(c.groupe), g = out[out.length - 1];
      if (g && g.cle === k) g.ids.push(c.id); else out.push({ cle: k, ids: [c.id] });
    }
    return out;
  }
  function verifierCcj(config, saisie) {
    const err = [];
    if (!/^\d{4}-\d{2}-\d{2}$/.test((saisie && saisie.jour) || '')) err.push('Date de la cotation manquante.');
    const pl = new Set(config.colonnes.map(c => c.platts));
    for (const g of PLATTS_CCJ) if (pl.has(g.k)) {
      const v = saisie && saisie.platts ? saisie.platts[g.k] : null;
      if (!num(v) || v < 100 || v > 5000) err.push(`Platt's ${g.nom} manquant ou hors bornes (100 à 5 000 USD/t).`);
    }
    if (!num(saisie && saisie.parite) || saisie.parite < 0.5 || saisie.parite > 2.5) err.push('Parité USD / EURO manquante ou hors bornes.');
    if (config.colonnes.some(c => c.ticpe === 'gnr') && (!num(saisie && saisie.ticpe_gnr) || saisie.ticpe_gnr < 0 || saisie.ticpe_gnr > 2000)) err.push('TICPE GNR manquante.');
    for (const c of config.colonnes) {
      const v = saisie && saisie.r2 ? saisie.r2[c.id] : null;
      if (!num(v) || v <= 0 || v > 1.5) { err.push('Remise conjoncturelle (R2) manquante ou hors bornes dans au moins une colonne.'); break; }
    }
    return err;
  }

  /* ---------------------------------------------------------------- colas */
  function calculerColas(config, saisie) {
    const s = saisie || {}, d = config.densites || {}, df = config.differentiels || {};
    const ok = num(s.parite) && s.parite > 0;
    const partGo = ok && num(s.platts_gazole) && num(d.gazole) ? s.platts_gazole * d.gazole / s.parite : null;
    const partGnr = ok && num(s.platts_gnr) && num(d.gnr) ? s.platts_gnr * d.gnr / s.parite : null;
    const refGo = partGo !== null && num(s.ticpe_go) ? partGo + (num(df.gazole) ? df.gazole : 0) + s.ticpe_go : null;
    const refGnr = partGnr !== null && num(s.ticpe_gnr) ? partGnr + (num(df.gnr) ? df.gnr : 0) + s.ticpe_gnr : null;
    const plus = (v, x) => v === null || !num(x) ? null : v + x;
    const sites = config.sites.map(x => {
      const e = x.ecarts || {};
      const gazole = num(e.gazole) && refGo !== null ? refGo + e.gazole : null;
      const gnr = num(e.gnr) && refGnr !== null ? refGnr + e.gnr : null;
      return { id: x.id, gazole, gazole_plus: plus(gazole, df.gazole_plus), gnr, gnr_plus: plus(gnr, df.gnr_plus) };
    });
    const b = config.bord || {};
    const bord = partGnr !== null && num(s.ticpe_gnr) ? partGnr + s.ticpe_gnr + (num(b.diff) ? b.diff : 0) + (num(b.plus) ? b.plus : 0) : null;
    return { part_gazole: partGo, part_gnr: partGnr, ref_gazole: refGo, ref_gnr: refGnr, sites, bord };
  }
  function verifierColas(config, saisie) {
    const err = [], s = saisie || {};
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s.jour || '')) err.push('Date de livraison manquante.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s.date_cotation || '')) err.push('Date de cotation manquante.');
    else if (/^\d{4}-\d{2}-\d{2}$/.test(s.jour || '') && s.jour < s.date_cotation) err.push('La date de livraison précède la date de cotation : dates inversées ?');
    for (const [k, n] of [['platts_gazole', 'Platt\'s gazole'], ['platts_gnr', 'Platt\'s GNR']]) if (!num(s[k]) || s[k] < 100 || s[k] > 5000) err.push(`${n} manquant ou hors bornes (100 à 5 000 USD/t).`);
    if (!num(s.parite) || s.parite < 0.5 || s.parite > 2.5) err.push('Parité €/$ manquante ou hors bornes.');
    for (const [k, n] of [['ticpe_go', 'TICPE gazole'], ['ticpe_gnr', 'TICPE GNR']]) if (!num(s[k]) || s[k] < 0 || s[k] > 2000) err.push(`${n} manquante.`);
    return err;
  }

  const CALCUL = { tarn: calculerTarn, ccj: calculerCcj, colas: calculerColas };
  const VERIF = { tarn: verifierTarn, ccj: verifierCcj, colas: verifierColas };
  const calculer = (modele, config, saisie) => CALCUL[modele](config, saisie);
  const verifier = (modele, config, saisie) => VERIF[modele](config, saisie);

  // date qui identifie la cotation (archives, envoi, e-mail, nom de fichier) ; Colas : la DATE DE COTATION, pas la date de
  // livraison (demande de Quentin du 17/12/2026 : on cote le jour J pour une livraison le jour ouvré suivant)
  // Tarn : la DATE DE REMISE (Andréa Deldossi, 28/12/2026 : cotation journalière, seules les grilles sont classées par mois)
  const jourCotation = (modele, saisie) => modele === 'tarn' ? (saisie && saisie.date_remise) || null
    : modele === 'colas' ? (saisie && (saisie.date_cotation || saisie.jour)) || null : (saisie && saisie.jour) || null;
  // jour ouvré suivant (lundi après un vendredi) : date de livraison par défaut d'une cotation Colas
  const jourOuvreSuivant = j => { const d = new Date(j + 'T12:00:00Z'); do d.setUTCDate(d.getUTCDate() + 1); while (d.getUTCDay() === 0 || d.getUTCDay() === 6); return d.toISOString().slice(0, 10); };

  /* nouvelle saisie : reprend la précédente (les valeurs bougent peu), date du jour, parité et TICPE GNR fraîches */
  function nouvelleSaisie(modele, precedente, { jour, parite, ticpe_gnr } = {}) {
    const p = precedente ? JSON.parse(JSON.stringify(precedente)) : {};
    if (modele === 'tarn') {
      const m = jour ? jour.slice(0, 7) : p.mois;
      // nouvelle cotation : remise aujourd'hui, livraison à saisir (l'ancienne date serait antérieure à la remise)
      return { mois: m || '', date_remise: jour || p.date_remise || '', date_livraison: jour ? '' : p.date_livraison || '', bases: p.bases || {} };
    }
    if (modele === 'ccj') return { jour: jour || p.jour || '', platts: p.platts || {}, parite: num(parite) ? parite : p.parite ?? null, parite_jour: null, ticpe_gnr: num(ticpe_gnr) ? ticpe_gnr : p.ticpe_gnr ?? null, r2: p.r2 || {} };
    return { jour: jour ? jourOuvreSuivant(jour) : p.jour || '', date_cotation: jour || p.date_cotation || '', platts_gazole: p.platts_gazole ?? null, platts_gnr: p.platts_gnr ?? null,
      parite: num(parite) ? parite : p.parite ?? null, parite_jour: null, ticpe_go: p.ticpe_go ?? 607.5, ticpe_gnr: num(ticpe_gnr) ? ticpe_gnr : p.ticpe_gnr ?? null };
  }

  /* dernière parité connue au jour J (taux BCE publié au plus tard ce jour-là) */
  function pariteDu(liste, jour) {
    const l = (liste || []).filter(x => x && x.jour && (!jour || x.jour <= jour)).sort((a, b) => a.jour < b.jour ? 1 : -1);
    return l.length ? { jour: l[0].jour, valeur: +l[0].usd_eur } : null;
  }
  // TICPE GNR TP de la grille interne : saisie en TTC (396 € TTC = 330 € HT par m³ en 2026)
  const ticpeGnrHt = (ticpeTtc, tva = 20) => num(ticpeTtc) ? arr(ticpeTtc / (1 + tva / 100), 2) : null;

  return {
    MODELES, PLATTS_CCJ, MOIS, groupesR2, num, arr, lireNombre, format, ttc, norm, moisFr, dateFr,
    calculer, verifier, calculerTarn, calculerCcj, calculerColas, jourCotation, jourOuvreSuivant, nouvelleSaisie, pariteDu, ticpeGnrHt
  };
});
