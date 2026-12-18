/* =====================================================================
   Grilles spécifiques · import du fichier Platt's (demande de Quentin du 17/12/2026)
   Module pur (UMD), testé par tests/spec.test.mjs.

   Fichier reçu chaque jour (CSV, une valeur par ligne, sans en-tête) :
     GO,981          gazole ULSD 10 ppm, USD / tonne
     FOD,974         fioul domestique, USD / tonne
     MOGAS,859       essence (SP95), USD / tonne
     €/$,1.0764      parité, USD pour 1 €
   Lecture tolérante : UTF-8 ou Windows-1252 (le « € » d'Excel), séparateur virgule, point-virgule ou tabulation,
   décimale point ou virgule, libellés sans casse ni espaces, lignes vides ignorées, ligne « DATE » facultative.

   Correspondance avec les grilles (vérifiée sur les cotations enregistrées les 11, 15 et 16/12/2026) :
     CCJ   : ligne A ULSD (gazole et GNR) = GO · ligne A fioul = FOD · ligne A SP95 = MOGAS · ligne C = parité
     Colas : Platt's gazole = GO · Platt's GNR = GO · parité = parité · date de cotation = DATE du fichier (si présente)
     Tarn  : pas de Platt's (prix de base saisis en € par litre)
   ===================================================================== */
(function (racine, fabrique) {
  const api = fabrique();
  if (typeof module === 'object' && module.exports) module.exports = api; else racine.GT_SPEC_PLATTS = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const PRODUITS = [
    { k: 'go', nom: 'GO', long: 'Gazole ULSD 10 ppm', unite: 'USD / t', min: 100, max: 5000 },
    { k: 'fod', nom: 'FOD', long: 'Fioul domestique', unite: 'USD / t', min: 100, max: 5000 },
    { k: 'mogas', nom: 'MOGAS', long: 'Essence (SP95)', unite: 'USD / t', min: 100, max: 5000 },
    { k: 'parite', nom: '€/$', long: 'Parité', unite: 'USD / €', min: 0.5, max: 2.5 },
  ];
  // libellés reconnus, comparés sans casse, accents, espaces ni ponctuation
  const ALIAS = {
    go: ['go', 'gazole', 'gasoil', 'gasoile', 'ulsd', 'ulsd10ppm', 'diesel', 'gnr'],
    fod: ['fod', 'fioul', 'fuel', 'fiouldomestique', 'heatingoil', 'ho', 'gasoil01', 'go01'],
    mogas: ['mogas', 'sp95', 'essence', 'eurobob', 'sp95e10', 'super'],
    parite: ['eur', 'eurusd', 'usdeur', 'parite', 'change', 'tauxdechange', 'fx'],
    date: ['date', 'datedecotation', 'jour', 'cotationdu'],
  };
  const cle = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');

  /** Texte du fichier : UTF-8 si valide, sinon Windows-1252 (fichier enregistré par Excel sous Windows). */
  function decoder(octets) {
    const u = octets instanceof Uint8Array ? octets : new Uint8Array(octets);
    const sans = u[0] === 0xef && u[1] === 0xbb && u[2] === 0xbf ? u.subarray(3) : u;
    try { return { texte: new TextDecoder('utf-8', { fatal: true }).decode(sans), encodage: 'UTF-8' }; }
    catch (e) { return { texte: new TextDecoder('windows-1252').decode(sans), encodage: 'Windows-1252' }; }
  }
  // 981 · 981,5 · 1 044,75 · 1.0764 · 1,0764
  function nombre(t) {
    let s = String(t || '').replace(/[\s\u00a0\u202f"']/g, '');
    if (!s) return null;
    if (s.includes(',') && s.includes('.')) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    else s = s.replace(',', '.');
    if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
    return Number(s);
  }
  // 16/12/2026 · 16-12-26 · 2026-12-16 -> '2026-12-16'
  function date(t) {
    const s = String(t || '').trim();
    let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(s);
    if (!m) return null;
    const a = m[3].length === 2 ? 2000 + +m[3] : +m[3], mo = +m[2], j = +m[1];
    if (mo < 1 || mo > 12 || j < 1 || j > 31) return null;
    return `${a}-${String(mo).padStart(2, '0')}-${String(j).padStart(2, '0')}`;
  }
  // libellé de la parité : « €/$ » (ou ce qu'en fait un mauvais décodage : « â‚¬/$ », « ?/$ ») ou EUR/USD
  const estParite = (brut, k) => ALIAS.parite.includes(k) || /\/\s*\$|\$\s*\/|€|eur.*usd|usd.*eur/i.test(brut);

  /**
   * Lit le fichier -> { valeurs: { go, fod, mogas, parite }, date, lignes: [{ brut, k, valeur, ok }], alertes: [], encodage }
   * Une valeur hors bornes n'est pas reprise (alerte). Un libellé inconnu est signalé, sans bloquer.
   */
  function lire(octets) {
    const { texte, encodage } = decoder(octets);
    const valeurs = {}, lignes = [], alertes = [];
    let jour = null;
    for (const l of texte.split(/\r\n|\r|\n/)) {
      if (!l.trim()) continue;
      const sep = l.includes(';') ? ';' : l.includes('\t') ? '\t' : ',';
      const i = l.indexOf(sep);
      const lib = (i < 0 ? l : l.slice(0, i)).trim(), reste = i < 0 ? '' : l.slice(i + 1).trim();
      // séparateur virgule : « GO,981,5 » = 981,5 ; au-delà, seule la première valeur compte
      const brutVal = sep === ',' && /^\d+,\d+$/.test(reste) ? reste : reste.split(sep)[0];
      if (!lib && !brutVal.replace(/[,;\s]/g, '')) continue;
      const k0 = cle(lib);
      if (ALIAS.date.includes(k0)) {
        jour = date(brutVal);
        lignes.push({ brut: lib, k: 'date', valeur: jour, ok: !!jour });
        if (!jour) alertes.push(`Date illisible : « ${brutVal} ».`);
        continue;
      }
      const k = ['go', 'fod', 'mogas'].find((p) => ALIAS[p].includes(k0)) || (estParite(lib, k0) ? 'parite' : null);
      const v = nombre(brutVal);
      if (!k) { lignes.push({ brut: lib, k: null, valeur: v, ok: false }); alertes.push(`Ligne non reconnue : « ${lib} ».`); continue; }
      const p = PRODUITS.find((x) => x.k === k);
      const ok = v !== null && v >= p.min && v <= p.max;
      lignes.push({ brut: lib, k, valeur: v, ok });
      if (!ok) alertes.push(`${p.nom} : valeur « ${brutVal} » ${v === null ? 'illisible' : `hors bornes (${p.min} à ${p.max} ${p.unite})`}.`);
      else if (k in valeurs && valeurs[k] !== v) alertes.push(`${p.nom} présent deux fois : la dernière valeur est reprise.`);
      if (ok) valeurs[k] = v;
    }
    if (!Object.keys(valeurs).length) alertes.unshift('Aucune valeur Platt\'s reconnue dans ce fichier.');
    return { valeurs, date: jour, lignes, alertes, encodage };
  }

  /**
   * Champs de la cotation remplis pour un modèle -> [{ chemin, libelle, source, valeur }]
   * ccj : seuls les Platt's des colonnes du cadre (config.colonnes[].platts).
   */
  function correspondance(modele, config, p) {
    const v = (p && p.valeurs) || {}, l = [];
    const ajout = (chemin, libelle, source) => { if (source in v) l.push({ chemin, libelle, source, valeur: v[source] }); };
    if (modele === 'ccj') {
      const pl = new Set(((config && config.colonnes) || []).map((c) => c.platts));
      if (pl.has('ulsd')) ajout('platts.ulsd', 'Platt\'s gazole et GNR (ligne A)', 'go');
      if (pl.has('fioul')) ajout('platts.fioul', 'Platt\'s fioul (ligne A)', 'fod');
      if (pl.has('sp95')) ajout('platts.sp95', 'Platt\'s SP95 (ligne A)', 'mogas');
      ajout('parite', 'Parité USD / EURO (ligne C)', 'parite');
    } else if (modele === 'colas') {
      ajout('platts_gazole', 'Platt\'s gazole', 'go');
      ajout('platts_gnr', 'Platt\'s gazole non routier', 'go');
      ajout('parite', 'Parité €/$', 'parite');
      if (p && p.date) l.push({ chemin: 'date_cotation', libelle: 'Date de cotation', source: 'date', valeur: p.date });
    }
    return l;
  }
  /** Produits du fichier que la grille n'utilise pas (affichés dans l'aperçu, pas une erreur). */
  function nonUtilises(modele, config, p) {
    const pris = new Set(correspondance(modele, config, p).map((x) => x.source));
    return PRODUITS.filter((x) => p && x.k in p.valeurs && !pris.has(x.k)).map((x) => x.nom);
  }
  /** Nouvelle saisie : copie de la saisie avec les champs de correspondance() ; la parité devient « saisie à la main ». */
  function appliquer(modele, config, saisie, p) {
    const s = JSON.parse(JSON.stringify(saisie || {}));
    for (const c of correspondance(modele, config, p)) {
      const k = c.chemin.split('.');
      let o = s;
      for (let i = 0; i < k.length - 1; i++) { if (o[k[i]] == null || typeof o[k[i]] !== 'object') o[k[i]] = {}; o = o[k[i]]; }
      o[k[k.length - 1]] = c.valeur;
      if (c.chemin === 'parite') { s.parite_auto = false; s.parite_jour = null; }
    }
    return s;
  }

  return { PRODUITS, decoder, nombre, date, lire, correspondance, nonUtilises, appliquer };
});
