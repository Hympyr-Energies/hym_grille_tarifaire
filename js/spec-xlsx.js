/* =====================================================================
   Grilles spécifiques · lecture et remplissage des fichiers Excel des clients
   Fichier pur, partagé par la page et les tests. Le zip est ouvert et refermé par fflate dans la page :
   ici on ne manipule qu'un dictionnaire { chemin: Uint8Array } et du XML OOXML.

   importer(fichiers) -> { modele, nom, config, saisie } : un administrateur dépose le fichier Excel du client,
     l'outil y retrouve la structure (produits, tranches, lots, colonnes, sites) et les paramètres. Le fichier
     reste le modèle (gabarit) de l'export : mêmes onglets, mêmes mises en forme, mêmes formules.
   exporter(fichiers, modele, config, saisie, resultat) -> fichiers : remplit le gabarit avec la cotation.
     Les cellules de saisie reçoivent les valeurs ; les formules du client sont gardées et leur valeur mise à jour ;
     Excel recalcule tout à l'ouverture (fullCalcOnLoad).
   Exceptions voulues :
     - Tarn : les prix des onglets lots renvoient à l'onglet « LOT » (='LOT'!F12…), qui conditionne les lots ;
     - Colas : la colonne GNR utilise les cases Platt's GNR et densité GNR (le fichier reprenait celles du gazole) ;
       les lignes de sites sont réécrites depuis la liste de l'outil (écarts modifiables, sites ajoutés ou retirés).
   ===================================================================== */
(function (racine, fabrique) {
  const api = fabrique(racine);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else racine.GT_SPEC_XLSX = api;
})(typeof self !== 'undefined' ? self : this, function (racine) {
  'use strict';
  const SPEC = () => (typeof module === 'object' && module.exports ? require('./spec-calcul.js') : racine.GT_SPEC);
  const TD = new TextDecoder(), TE = new TextEncoder();
  const txt = u => typeof u === 'string' ? u : TD.decode(u);

  /* ---------- outils XML ---------- */
  const desc = s => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16))).replace(/&amp;/g, '&');
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  const attr = (a, k) => { const m = new RegExp('\\b' + k + '="([^"]*)"').exec(a || ''); return m ? m[1] : null; };
  const colNum = c => [...c].reduce((n, x) => n * 26 + x.charCodeAt(0) - 64, 0);
  const colLet = n => { let s = ''; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; };
  const decoupe = ref => { const m = /^([A-Z]+)(\d+)$/.exec(ref); return { c: m[1], r: +m[2] }; };
  const RE_CELL = /<c r="([A-Z]+\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;

  // date Excel (numéro de série) <-> AAAA-MM-JJ
  const versSerie = j => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(j || ''); return m ? (Date.UTC(+m[1], +m[2] - 1, +m[3]) - Date.UTC(1899, 11, 30)) / 864e5 : null; };
  const depuisSerie = n => typeof n === 'number' && n > 1 ? new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 864e5).toISOString().slice(0, 10) : '';

  /* ---------- lecture ---------- */
  function lire(fichiers) {
    const wb = txt(fichiers['xl/workbook.xml'] || '');
    const rels = txt(fichiers['xl/_rels/workbook.xml.rels'] || '');
    const cibles = {};
    for (const m of rels.matchAll(/<Relationship\b([^>]*)\/?>/g)) cibles[attr(m[1], 'Id')] = attr(m[1], 'Target');
    const ss = [];
    const sst = fichiers['xl/sharedStrings.xml'] ? txt(fichiers['xl/sharedStrings.xml']) : '';
    for (const m of sst.matchAll(/<si>([\s\S]*?)<\/si>/g)) ss.push(desc([...m[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(x => x[1]).join('')));
    const feuilles = [];
    for (const m of wb.matchAll(/<sheet\b([^>]*)\/>/g)) {
      const nom = desc(attr(m[1], 'name')), id = attr(m[1], 'r:id');
      let chemin = cibles[id] || ''; chemin = chemin.replace(/^\/?xl\//, '').replace(/^\//, '');
      chemin = 'xl/' + chemin;
      if (!fichiers[chemin]) continue;
      const xml = txt(fichiers[chemin]);
      const cellules = {};
      for (const c of xml.matchAll(RE_CELL)) {
        const t = attr(c[2], 't'), inner = c[3] || '';
        const fm = /<f(?:\s[^>]*)?>([\s\S]*?)<\/f>/.exec(inner), vm = /<v>([\s\S]*?)<\/v>/.exec(inner);
        let v = null;
        if (t === 's' && vm) v = ss[+vm[1]] ?? '';
        else if (t === 'inlineStr') v = desc([...inner.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(x => x[1]).join(''));
        else if (t === 'str' && vm) v = desc(vm[1]);
        else if (t === 'b' && vm) v = vm[1] === '1';
        else if (vm) v = +vm[1];
        cellules[c[1]] = { v, f: fm ? desc(fm[1]) : null };
      }
      feuilles.push({ nom, chemin, cellules });
    }
    return { feuilles, tables: Object.keys(fichiers).filter(k => /^xl\/tables\/[^/]+\.xml$/.test(k)).map(k => ({ chemin: k, xml: txt(fichiers[k]) })) };
  }
  const val = (f, ref) => f && f.cellules[ref] ? f.cellules[ref].v : null;
  const form = (f, ref) => f && f.cellules[ref] ? f.cellules[ref].f : null;
  const nombre = (f, ref) => { const v = val(f, ref); return typeof v === 'number' ? v : null; };
  const texte = (f, ref) => { const v = val(f, ref); return v === null || v === undefined ? '' : String(v); };
  const lignes = f => { const r = {}; for (const ref of Object.keys(f.cellules)) { const { c, r: n } = decoupe(ref); (r[n] = r[n] || []).push(c); } for (const n in r) r[n].sort((a, b) => colNum(a) - colNum(b)); return r; };
  const chercher = (f, test) => Object.keys(f.cellules).filter(ref => { const v = f.cellules[ref].v; return typeof v === 'string' && test(SPEC().norm(v)); })
    .sort((a, b) => decoupe(a).r - decoupe(b).r || colNum(decoupe(a).c) - colNum(decoupe(b).c));

  /* ---------- détection du modèle ---------- */
  function detecter(cl) {
    const N = SPEC().norm;
    if (cl.feuilles.some(f => chercher(f, s => s.startsWith('PRIX PUBLIC')).length && chercher(f, s => s.startsWith('PRIX NET')).length)) return 'ccj';
    if (cl.feuilles.some(f => N(f.nom) === 'VRAC') && cl.tables.length) return 'colas';
    if (cl.feuilles.some(f => N(f.nom) === 'LOT')) return 'tarn';
    return null;
  }

  /* ================================================================ Tarn */
  const PRODUITS_TARN = { 'GAZOLE': 'gazole', 'GNR': 'gnr', 'FIOUL': 'fioul', 'FIOUL SUPERIEUR': 'fioul_sup', 'SP95': 'sp95' };
  // structure d'un onglet : ligne des produits, tranches, prix (et remises pour un lot)
  function structureTarn(f) {
    const N = SPEC().norm;
    const ent = chercher(f, s => PRODUITS_TARN[s]);
    if (!ent.length) return null;
    const rp = decoupe(ent[0]).r;
    const heads = ent.filter(r => decoupe(r).r === rp).map(r => ({ col: decoupe(r).c, nom: texte(f, r).trim(), id: PRODUITS_TARN[N(texte(f, r))] }));
    const L = lignes(f);
    const trCols = (L[rp + 1] || []).filter(c => /\d/.test(texte(f, c + (rp + 1))));
    const libLigne = n => (L[n] || []).map(c => N(texte(f, c + n))).find(s => s) || '';
    let prix = null, remise = null, remisee = null;
    for (let n = rp + 2; n <= rp + 6; n++) {
      const l = libLigne(n);
      if (!prix && l.startsWith('PRIX')) prix = n;
      else if (prix && !remise && l.startsWith('REMISE')) remise = n;
      else if (prix && l.startsWith('PRIX REMISE')) remisee = n;
    }
    if (!prix) return null;
    const produits = heads.map((h, i) => {
      const fin = i + 1 < heads.length ? colNum(heads[i + 1].col) : Infinity;
      const cols = trCols.filter(c => colNum(c) >= colNum(h.col) && colNum(c) < fin);
      const indice = texte(f, h.col + (rp - 1)).trim();
      return { id: h.id, libelle: h.nom, indice, cols, tranches: cols.map(c => texte(f, c + (rp + 1)).trim()) };
    });
    return { rp, prix, remise, remisee, produits };
  }
  function trouverDate(f, debut) {
    const r = chercher(f, s => s.startsWith(debut))[0]; if (!r) return null;
    const { c, r: n } = decoupe(r); return colLet(colNum(c) + 1) + n;
  }
  function importerTarn(cl) {
    const N = SPEC().norm, A = SPEC().arr;
    const m = cl.feuilles.find(f => N(f.nom) === 'LOT');
    const sm = structureTarn(m);
    if (!sm) throw new Error('Onglet « LOT » : ligne des produits introuvable.');
    const bases = {};
    const produits = sm.produits.map(p => {
      const refs = p.cols.map(c => c + sm.prix);
      const iBase = refs.findIndex(r => !form(m, r) && typeof val(m, r) === 'number');
      if (iBase < 0) throw new Error(`Onglet « LOT » : prix de base introuvable pour ${p.libelle}.`);
      const b = nombre(m, refs[iBase]); bases[p.id] = b;
      return { id: p.id, libelle: p.libelle, indice: p.indice, cols: p.cols, base: iBase,
        tranches: p.tranches.map((lib, i) => ({ libelle: lib, ecart: i === iBase ? 0 : A((nombre(m, refs[i]) ?? b) - b, 4) })) };
    });
    const lots = [];
    for (const f of cl.feuilles) {
      if (f === m) continue;
      const s = structureTarn(f);
      if (!s || !s.remise) continue;
      const titre = texte(f, 'A1').split(/\r?\n/).map(x => x.trim()).filter(Boolean);
      lots.push({
        id: 'l' + (lots.length + 1), feuille: f.nom, nom: f.nom.trim(), reference: titre[2] || f.nom.trim(),
        lignes: { prix: s.prix, remise: s.remise, remisee: s.remisee },
        produits: s.produits.filter(p => produits.some(q => q.id === p.id)).map(p => ({
          id: p.id, cols: p.cols, tranches: p.tranches, remises: p.cols.map(c => nombre(f, c + s.remise) ?? 0)
        }))
      });
    }
    const dRem = trouverDate(m, 'DATE DE REMISE'), dLiv = trouverDate(m, 'DATE DE LIVRAISON');
    const dateRem = depuisSerie(nombre(m, dRem)), dateLiv = depuisSerie(nombre(m, dLiv));
    const titre = texte(m, 'A1').split(/\r?\n/);
    const config = { feuille: m.nom, ligne_prix: sm.prix, cellules: { titre: 'A1', date_remise: dRem, date_livraison: dLiv },
      sous_titre: (titre[1] || '').trim(), produits, lots };
    const saisie = { mois: (dateRem || dateLiv).slice(0, 7), date_remise: dateRem, date_livraison: dateLiv, bases };
    return { modele: 'tarn', nom: 'Département du Tarn', config, saisie };
  }

  /* ================================================================ CCJ */
  const LIGNES_CCJ = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'PP', 'R1', 'R2', 'PN'];
  function importerCcj(cl) {
    const N = SPEC().norm;
    const f = cl.feuilles.find(x => chercher(x, s => s.startsWith('PRIX PUBLIC')).length);
    const L = lignes(f);
    const rows = {};
    for (const n of Object.keys(L)) {
      const a = N(texte(f, 'A' + n)).replace(/\s*\(\d\)\s*$/, '');
      if (LIGNES_CCJ.includes(a) && !rows[a]) rows[a] = +n;
    }
    for (const k of LIGNES_CCJ) if (!rows[k]) throw new Error(`Ligne ${k} du cadre de cotation introuvable.`);
    rows.L = rows.PN + 1;
    const rA = rows.A, rTr = rA - 1, rGr = rA - 2, rInd = rA - 3;
    const cols = (L[rA] || []).filter(c => colNum(c) > 2 && typeof val(f, c + rA) === 'number');
    const libAGauche = (n, c) => { for (let i = colNum(c); i > 2; i--) { const t = texte(f, colLet(i) + n).trim(); if (t) return t; } return ''; };
    const nb = ref => { const v = val(f, ref); return typeof v === 'number' ? v : null; };
    const colonnes = cols.map(c => {
      const groupe = libAGauche(rGr, c), g = N(groupe);
      return {
        id: c, groupe, tranche: texte(f, c + rTr).trim(), indice: libAGauche(rInd, c),
        platts: g.startsWith('SP') ? 'sp95' : g.startsWith('FIOUL') ? 'fioul' : 'ulsd',
        ticpe: g.startsWith('GNR') ? 'gnr' : null,
        B: nb(c + rows.B), E: nb(c + rows.E), F: nb(c + rows.F), G: nb(c + rows.G), H: nb(c + rows.H), R1: nb(c + rows.R1)
      };
    });
    const libelles = {}; for (const k of [...LIGNES_CCJ, 'L']) libelles[k] = texte(f, 'B' + rows[k]).trim();
    const ent = chercher(f, s => s.startsWith('ENTREPRISE'))[0], dat = chercher(f, s => s.startsWith('DATE DE LA COTATION'))[0];
    const voisin = r => r ? colLet(colNum(decoupe(r).c) + 1) + decoupe(r).r : null;
    const platts = {}, r2 = {};
    for (const c of colonnes) { if (platts[c.platts] === undefined) platts[c.platts] = nb(c.id + rows.A); r2[c.id] = nb(c.id + rows.R2); }
    const gnr = colonnes.find(c => c.ticpe === 'gnr');
    const titre = texte(f, 'A1').trim();
    const config = { feuille: f.nom, lignes: rows, libelles, colonnes, cellules: { entreprise: voisin(ent), date: voisin(dat) },
      titre, entreprise: texte(f, voisin(ent)).trim() || 'HYMPYR' };
    const saisie = { jour: depuisSerie(nb(voisin(dat))), platts, parite: nb(colonnes[0].id + rows.C), parite_jour: null, ticpe_gnr: gnr ? gnr.E : null, r2 };
    return { modele: 'ccj', nom: titre.replace(/\s*-\s*FOURNITURES DE CARBURANTS\s*$/i, '').trim() || 'Cadre de cotation journalière', config, saisie };
  }

  /* ================================================================ Colas */
  const COLS_COLAS = { 'ID': 'id', 'FILIALE': 'filiale', 'SITE': 'site', 'ACTIVITE': 'activite', 'DEPARTEMENT': 'adresse', 'CP': 'cp', 'VILLE': 'ville',
    'ZONE PLATTS': 'zone', 'TYPE CUVE': 'type_cuve', 'ACCES GP?': 'acces_gp', 'GP OU PP': 'gp_pp', 'STOCKAGE GNR': 'stock_gnr', 'STOCKAGE GAZOLE': 'stock_gazole',
    'STOCKAGE FIOUL': 'stock_fioul', 'TOTAL STOCKAGE': 'stock_total', 'CONSO GNR': 'conso_gnr', 'CONSO GAZOLE': 'conso_gazole', 'CONSO FIOUL': 'conso_fioul',
    'TOTAL CONSO': 'conso_total', 'GAZOLE': 'gazole', 'GAZOLE +': 'gazole_plus', 'GNR': 'gnr', 'GNR +': 'gnr_plus' };
  const PARAMS_COLAS = [
    ['decalage', s => s.startsWith('DECALAGE')], ['platts_gnr', s => s === "PLATT'S GAZOLE NON ROUTIER"], ['platts_gazole', s => s === "PLATT'S GAZOLE"],
    ['parite', s => s.startsWith('PARITE')], ['ticpe_go', s => s === 'TICPE GO'], ['ticpe_gnr', s => s === 'TICPE GNR'],
    ['jour', s => s.startsWith('DATE DE LIVRAISON')], ['date_cotation', s => s.startsWith('DATE DE COTATION')],
    ['densite_gazole', s => s.startsWith('DENSITE GAZOLE')], ['densite_gnr', s => s.startsWith('DENSITE GNR')], ['densite_fod', s => s.startsWith('DENSITE FIOUL')]
  ];
  function importerColas(cl) {
    const N = SPEC().norm, A = SPEC().arr;
    const f = cl.feuilles.find(x => N(x.nom) === 'VRAC');
    const cel = {};
    for (const [k, t] of PARAMS_COLAS) {
      const r = chercher(f, t).find(x => decoupe(x).c === 'B');
      if (!r) throw new Error(`Paramètre « ${k} » introuvable dans l'onglet VRAC.`);
      const n = decoupe(r).r;
      const c = ['E', 'D', 'C', 'F'].find(x => f.cellules[x + n] && f.cellules[x + n].v !== null) || 'E';
      cel[k] = c + n;
    }
    const nb = ref => { const v = val(f, ref); return typeof v === 'number' ? v : null; };
    const tab = cl.tables[0];
    const tref = attr(/<table\b([^>]*)>/.exec(tab.xml)[1], 'ref');
    const [d1, d2] = tref.split(':').map(decoupe);
    const entetes = {};
    for (let i = colNum(d1.c); i <= colNum(d2.c); i++) { const k = COLS_COLAS[N(texte(f, colLet(i) + d1.r))]; if (k) entetes[k] = colLet(i); }
    for (const k of ['id', 'gazole', 'gnr']) if (!entetes[k]) throw new Error(`Colonne ${k} introuvable dans le tableau des sites.`);
    const partGo = nb(cel.platts_gazole) * nb(cel.densite_gazole) / nb(cel.parite);
    const partGnr = nb(cel.platts_gnr) * nb(cel.densite_gnr) / nb(cel.parite);
    const rows = []; for (let r = d1.r + 1; r <= d2.r; r++) rows.push(r);
    const estRef = (k, r) => /\//.test(form(f, entetes[k] + r) || '');
    const rRef = rows.find(r => estRef('gazole', r) || estRef('gnr', r));
    if (!rRef) throw new Error('Site de référence (formule Platt\'s) introuvable.');
    const refGo = nb(entetes.gazole + rRef), refGnr = nb(entetes.gnr + rRef);
    const plusRef = (k, base) => entetes[k] && nb(entetes[k] + rRef) !== null && base !== null ? A(nb(entetes[k] + rRef) - base, 4) : null;
    const differentiels = {
      gazole: refGo !== null ? A(refGo - partGo - nb(cel.ticpe_go), 4) : null,
      gnr: refGnr !== null ? A(refGnr - partGnr - nb(cel.ticpe_gnr), 4) : null,
      gazole_plus: plusRef('gazole_plus', refGo), gnr_plus: plusRef('gnr_plus', refGnr)
    };
    const TXT = ['filiale', 'site', 'activite', 'adresse', 'ville', 'zone', 'type_cuve', 'acces_gp', 'gp_pp'];
    const NUM = ['cp', 'stock_gnr', 'stock_gazole', 'stock_fioul', 'conso_gnr', 'conso_gazole', 'conso_fioul'];
    const sites = rows.filter(r => val(f, entetes.id + r) !== null || val(f, (entetes.site || 'C') + r) !== null).map(r => {
      const s = { id: val(f, entetes.id + r), ref: r === rRef, ecarts: {} };
      for (const k of TXT) s[k] = entetes[k] ? texte(f, entetes[k] + r).trim() : '';
      for (const k of NUM) s[k] = entetes[k] ? nb(entetes[k] + r) : null;
      const go = nb(entetes.gazole + r), gn = nb(entetes.gnr + r);
      s.ecarts.gazole = go === null || refGo === null ? null : A(go - refGo, 4);
      s.ecarts.gnr = gn === null || refGnr === null ? null : A(gn - refGnr, 4);
      return s;
    });
    // bord à engin : 245 + TICPE GNR + Platt's € + 50
    const fb = cl.feuilles.find(x => N(x.nom).startsWith('BORD'));
    let bord = null;
    if (fb) {
      const L = lignes(fb), lb = [];
      let colPrix = null, diff = null, plus = null;
      for (const n of Object.keys(L).map(Number).sort((a, b) => a - b)) {
        const cs = L[n], dep = cs.find(c => typeof val(fb, c + n) === 'number' && Number.isInteger(val(fb, c + n)) && val(fb, c + n) < 100);
        const px = cs.find(c => form(fb, c + n));
        if (!dep || !px) continue;
        const i = colNum(dep);
        lb.push({ ligne: n, dep: val(fb, dep + n), nom: texte(fb, colLet(i + 1) + n).trim(), zone: texte(fb, colLet(i + 2) + n).trim() });
        colPrix = colPrix || px;
        if (diff === null) {
          const fm = form(fb, px + n).replace(/\s/g, '');
          const a = /^([\d.]+)\+/.exec(fm), b = /\+([\d.]+)$/.exec(fm);
          diff = a ? +a[1] : null; plus = b && !/\)$/.test(fm) ? +b[1] : 0;
          if (diff === null) diff = A(nb2(fb, px + n) - partGnr - nb(cel.ticpe_gnr) - plus, 4);
        }
      }
      const colLib = lb.length ? colLet(colNum(colPrix)) : null;
      bord = { feuille: fb.nom, col: colLib, diff, plus, lignes: lb };
    }
    function nb2(ff, ref) { const v = val(ff, ref); return typeof v === 'number' ? v : 0; }
    const config = { feuille: f.nom, cellules: cel, table: tab.chemin, entetes, ligne_entete: d1.r,
      densites: { gazole: nb(cel.densite_gazole), gnr: nb(cel.densite_gnr), fod: nb(cel.densite_fod) },
      decalage: nb(cel.decalage), formule: texte(f, 'B1').trim(), differentiels, sites, bord };
    const saisie = { jour: depuisSerie(nb(cel.jour)), date_cotation: depuisSerie(nb(cel.date_cotation)),
      platts_gazole: nb(cel.platts_gazole), platts_gnr: nb(cel.platts_gnr), parite: nb(cel.parite), parite_jour: null,
      ticpe_go: nb(cel.ticpe_go), ticpe_gnr: nb(cel.ticpe_gnr) };
    return { modele: 'colas', nom: 'Colas', config, saisie };
  }

  function importer(fichiers) {
    const cl = lire(fichiers);
    const m = detecter(cl);
    if (!m) throw new Error('Fichier non reconnu : ni la grille du Département du Tarn, ni le cadre de cotation journalière, ni le tarif Colas.');
    return { tarn: importerTarn, ccj: importerCcj, colas: importerColas }[m](cl);
  }

  /* ================================================================ écriture */
  // une cellule : { v } valeur (nombre, texte, null = vide) ; { f } nouvelle formule ; { garder: true } garde la formule, met à jour sa valeur
  function celluleXml(ref, s, x, ancienF) {
    const S = s ? ` s="${s}"` : '';
    const v = x.v;
    if (x.f || (x.garder && ancienF)) {
      const fx = x.f ? `<f>${esc(x.f)}</f>` : ancienF;
      if (typeof v === 'number' && isFinite(v)) return `<c r="${ref}"${S}>${fx}<v>${v}</v></c>`;
      if (typeof v === 'string') return `<c r="${ref}"${S} t="str">${fx}<v>${esc(v)}</v></c>`;
      return `<c r="${ref}"${S}>${fx}</c>`;
    }
    if (typeof v === 'number' && isFinite(v)) return `<c r="${ref}"${S}><v>${v}</v></c>`;
    if (typeof v === 'string' && v !== '') return `<c r="${ref}"${S} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
    return `<c r="${ref}"${S}/>`;
  }
  function ecrire(xml, ref, x, style) {
    const re = new RegExp(`<c r="${ref}"([^>]*?)(?:/>|>([\\s\\S]*?)</c>)`);
    const m = re.exec(xml);
    if (m) {
      const s = style !== undefined ? style : attr(m[1], 's');
      const fm = /<f(?:\s[^>]*)?(?:\/>|>[\s\S]*?<\/f>)/.exec(m[2] || '');
      return xml.slice(0, m.index) + celluleXml(ref, s, x, fm ? fm[0] : null) + xml.slice(m.index + m[0].length);
    }
    const { c, r } = decoupe(ref);
    const cellule = celluleXml(ref, style, x, null);
    const rr = new RegExp(`<row r="${r}"([^>]*?)(?:/>|>([\\s\\S]*?)</row>)`).exec(xml);
    if (rr) {
      const inner = rr[2] || '';
      let pos = inner.length;
      for (const cm of inner.matchAll(/<c r="([A-Z]+)\d+"/g)) if (colNum(cm[1]) > colNum(c)) { pos = cm.index; break; }
      const neuf = `<row r="${r}"${rr[1]}>${inner.slice(0, pos)}${cellule}${inner.slice(pos)}</row>`;
      return xml.slice(0, rr.index) + neuf + xml.slice(rr.index + rr[0].length);
    }
    let pos = xml.indexOf('</sheetData>');
    for (const rm of xml.matchAll(/<row r="(\d+)"/g)) if (+rm[1] > r) { pos = rm.index; break; }
    if (xml.includes('<sheetData/>')) return xml.replace('<sheetData/>', `<sheetData><row r="${r}">${cellule}</row></sheetData>`);
    return xml.slice(0, pos) + `<row r="${r}">${cellule}</row>` + xml.slice(pos);
  }
  const styleDe = (xml, ref) => { const m = new RegExp(`<c r="${ref}"([^>]*?)(?:/>|>)`).exec(xml); return m ? attr(m[1], 's') : null; };
  function supprimerLigne(xml, r) { return xml.replace(new RegExp(`<row r="${r}"[^>]*?(?:/>|>[\\s\\S]*?</row>)`), ''); }

  // classeur modifié : recalcul complet à l'ouverture, chaîne de calcul d'Excel retirée (elle serait périmée)
  // Dates : le format intégré 14 (et 22) d'Excel suit la langue de la machine qui ouvre ou convertit le fichier
  // (mois avant le jour sur un poste ou un serveur en anglais, dont la conversion PDF Microsoft 365).
  // On le remplace par un format explicite jour/mois/année, identique partout (demande de Quentin, 15/12/2026).
  const DATES_FR = { 14: 'dd/mm/yyyy', 22: 'dd/mm/yyyy hh:mm' };
  function datesFr(st) {
    if (!/numFmtId="(14|22)"/.test(st)) return st;
    const ids = [...st.matchAll(/<numFmt\b[^>]*numFmtId="(\d+)"/g)].map(m => +m[1]);
    let suivant = Math.max(163, ...ids) + 1;
    const neuf = {}, ajout = [];
    for (const k of Object.keys(DATES_FR)) {
      if (!new RegExp(`numFmtId="${k}"`).test(st)) continue;
      neuf[k] = suivant++;
      ajout.push(`<numFmt numFmtId="${neuf[k]}" formatCode="${DATES_FR[k]}"/>`);
    }
    // seulement dans les styles de cellule (xf), pas dans d'autres balises
    st = st.replace(/<xf\b[^>]*>/g, x => x.replace(/numFmtId="(14|22)"/, (m, k) => `numFmtId="${neuf[k]}" applyNumberFormat="1"`).replace(/(applyNumberFormat="1")([^>]*?)\s+applyNumberFormat="[01]"/, '$1$2'));
    if (/<numFmts\b[^>]*\/>/.test(st)) st = st.replace(/<numFmts\b[^>]*\/>/, `<numFmts count="${ajout.length}">${ajout.join('')}</numFmts>`);
    else if (/<numFmts\b/.test(st)) st = st.replace(/<numFmts\b([^>]*)>([\s\S]*?)<\/numFmts>/, (m, a, c) => {
      const tout = c + ajout.join('');
      return `<numFmts count="${(tout.match(/<numFmt\b/g) || []).length}">${tout}</numFmts>`; });
    else st = st.replace(/(<styleSheet\b[^>]*>)/, `$1<numFmts count="${ajout.length}">${ajout.join('')}</numFmts>`);
    return st;
  }
  function finaliser(out) {
    if (out['xl/styles.xml']) out['xl/styles.xml'] = datesFr(txt(out['xl/styles.xml']));
    let wb = txt(out['xl/workbook.xml']);
    wb = /<calcPr\b/.test(wb) ? wb.replace(/<calcPr\b([^>]*?)\/?>/, (m, a) => `<calcPr${a.replace(/\s*fullCalcOnLoad="[^"]*"/, '')} fullCalcOnLoad="1"/>`)
      : wb.replace('</workbook>', '<calcPr fullCalcOnLoad="1"/></workbook>');
    out['xl/workbook.xml'] = wb;
    if (out['xl/calcChain.xml']) {
      delete out['xl/calcChain.xml'];
      out['xl/_rels/workbook.xml.rels'] = txt(out['xl/_rels/workbook.xml.rels']).replace(/<Relationship\b[^>]*calcChain[^>]*\/>/, '');
      out['[Content_Types].xml'] = txt(out['[Content_Types].xml']).replace(/<Override\b[^>]*calcChain[^>]*\/>/, '');
    }
    for (const k of Object.keys(out)) if (typeof out[k] === 'string') out[k] = TE.encode(out[k]);
    return out;
  }
  function cheminFeuille(fichiers, nom) {
    const f = lire(fichiers).feuilles.find(x => x.nom === nom);
    if (!f) throw new Error(`Onglet « ${nom} » absent du modèle Excel.`);
    return f.chemin;
  }
  const feuilleRef = nom => /^[A-Za-z_][A-Za-z0-9_]*$/.test(nom) ? nom : `'${nom.replace(/'/g, "''")}'`;
  const nombreXl = x => { const n = SPEC().arr(x, 10); return n === null ? null : n; };

  function exporterTarn(fichiers, config, saisie, res) {
    const out = { ...fichiers }, MOIS = SPEC().moisFr(saisie.mois).toUpperCase();
    const ligne1 = t => { const l = String(t || '').split('\n'); l[0] = `Grille tarifaire du mois de ${MOIS}`; return l.join('\n'); };
    const lc = lire(fichiers);
    const fm = lc.feuilles.find(x => x.nom === config.feuille);
    let x = txt(out[fm.chemin]);
    x = ecrire(x, config.cellules.titre, { v: ligne1(texte(fm, config.cellules.titre)) });
    if (config.cellules.date_remise) x = ecrire(x, config.cellules.date_remise, { v: versSerie(saisie.date_remise) });
    if (config.cellules.date_livraison) x = ecrire(x, config.cellules.date_livraison, { v: versSerie(saisie.date_livraison) });
    const celluleMaitre = {};
    for (const p of config.produits) {
      const baseRef = p.cols[p.base] + config.ligne_prix;
      p.cols.forEach((c, i) => {
        const ref = c + config.ligne_prix, v = res.maitre[p.id][i];
        celluleMaitre[p.id + ':' + i] = ref;
        if (i === p.base) x = ecrire(x, ref, { v: saisie.bases[p.id] });
        else { const e = p.tranches[i].ecart || 0; x = ecrire(x, ref, { f: `${baseRef}${e < 0 ? '-' : '+'}${Math.abs(e)}`, v }); }
      });
    }
    out[fm.chemin] = x;
    for (const l of config.lots) {
      const fl = lc.feuilles.find(y => y.nom === l.feuille); if (!fl) continue;
      const rl = res.lots.find(y => y.id === l.id);
      let y = txt(out[fl.chemin]);
      y = ecrire(y, 'A1', { v: ligne1(texte(fl, 'A1')) });
      for (const c of ['D' + (l.lignes.prix - 7), 'D' + (l.lignes.prix - 6)]) if (fl.cellules[c] && fl.cellules[c].f) y = ecrire(y, c, { garder: true, v: versSerie(c === 'D' + (l.lignes.prix - 7) ? saisie.date_remise : saisie.date_livraison) });
      for (const lp of l.produits) {
        const rp = rl.produits.find(z => z.id === lp.id);
        lp.cols.forEach((c, i) => {
          const src = celluleMaitre[lp.id + ':' + i];
          y = ecrire(y, c + l.lignes.prix, src ? { f: `${feuilleRef(config.feuille)}!${src}`, v: rp.prix[i] } : { v: rp.prix[i] });
          y = ecrire(y, c + l.lignes.remise, { v: lp.remises[i] });
          if (l.lignes.remisee) y = ecrire(y, c + l.lignes.remisee, { garder: true, v: rp.remise_prix[i] });
        });
      }
      out[fl.chemin] = y;
    }
    return finaliser(out);
  }

  function exporterCcj(fichiers, config, saisie, res) {
    const out = { ...fichiers }, ch = cheminFeuille(fichiers, config.feuille), L = config.lignes;
    let x = txt(out[ch]);
    if (config.cellules.entreprise) x = ecrire(x, config.cellules.entreprise, { v: config.entreprise || 'HYMPYR' });
    if (config.cellules.date) x = ecrire(x, config.cellules.date, { v: versSerie(saisie.jour) });
    for (const c of res.colonnes) {
      for (const k of ['A', 'B', 'C', 'E', 'F', 'G', 'H', 'R1', 'R2']) x = ecrire(x, c.id + L[k], { v: SPEC().num(c[k]) ? c[k] : null });
      x = ecrire(x, c.id + L.D, { garder: true, v: nombreXl(c.D) });
      x = ecrire(x, c.id + L.PP, { garder: true, v: nombreXl(c.PP) });
      x = ecrire(x, c.id + L.PN, { garder: true, v: c.PN });
      x = ecrire(x, c.id + L.L, { garder: true, v: nombreXl(c.L) });
    }
    out[ch] = x;
    return finaliser(out);
  }

  function exporterColas(fichiers, config, saisie, res) {
    const out = { ...fichiers }, ch = cheminFeuille(fichiers, config.feuille), K = config.cellules, E = config.entetes, num = SPEC().num;
    let x = txt(out[ch]);
    const vals = { platts_gazole: saisie.platts_gazole, platts_gnr: saisie.platts_gnr, parite: saisie.parite, ticpe_go: saisie.ticpe_go, ticpe_gnr: saisie.ticpe_gnr,
      jour: versSerie(saisie.jour), date_cotation: versSerie(saisie.date_cotation),
      densite_gazole: config.densites.gazole, densite_gnr: config.densites.gnr, densite_fod: config.densites.fod };
    for (const k of Object.keys(vals)) if (K[k]) x = ecrire(x, K[k], { v: vals[k] });
    const $ = k => '$' + K[k].replace(/(\d+)$/, '$$$1');
    const df = config.differentiels, r0 = config.ligne_entete + 1;
    const old = (() => { const m = /<table\b[^>]*\bref="([^"]+)"/.exec(txt(fichiers[config.table])); return decoupe(m[1].split(':')[1]).r; })();
    const n = config.sites.length, fin = r0 + Math.max(n, 1) - 1;
    const iRef = Math.max(0, config.sites.findIndex(s => s.ref)), rRef = r0 + iRef;
    // styles par colonne : ceux de la ligne du site de référence et ceux d'une ligne ordinaire
    const lastCol = colNum(Object.values(E).sort((a, b) => colNum(b) - colNum(a))[0]);
    const stRef = {}, stAut = {};
    const rAut = r0 + (iRef === 0 ? 1 : 0);
    for (let i = 1; i <= lastCol; i++) { const c = colLet(i); stRef[c] = styleDe(x, c + (r0 + iRef)); stAut[c] = styleDe(x, c + rAut) ?? stRef[c]; }
    for (let r = r0; r <= Math.max(old, fin); r++) x = supprimerLigne(x, r);
    const pf = (v, e) => `${v}${e < 0 ? '-' : '+'}${Math.abs(e)}`;
    config.sites.forEach((s, i) => {
      const r = r0 + i, st = i === iRef ? stRef : stAut, rs = res.sites[i];
      const cellules = {};
      const put = (k, v) => { if (E[k]) cellules[E[k]] = v; };
      put('id', { v: s.id }); for (const k of ['filiale', 'site', 'activite', 'adresse', 'ville', 'zone', 'type_cuve', 'acces_gp', 'gp_pp']) put(k, { v: s[k] || null });
      for (const k of ['cp', 'stock_gnr', 'stock_gazole', 'stock_fioul', 'conso_gnr', 'conso_gazole', 'conso_fioul']) put(k, { v: num(s[k]) ? s[k] : null });
      const somme = a => [a + '_gnr', a + '_gazole', a + '_fioul'].reduce((t, k) => t + (num(s[k]) ? s[k] : 0), 0);
      put('stock_total', { f: `SUM(${E.stock_gnr}${r}:${E.stock_fioul}${r})`, v: somme('stock') });
      put('conso_total', { f: `SUM(${E.conso_gnr}${r}:${E.conso_fioul}${r})`, v: somme('conso') });
      const e = s.ecarts || {};
      if (num(e.gazole)) put('gazole', i === iRef ? { f: `${$('platts_gazole')}*${$('densite_gazole')}/${$('parite')}+${df.gazole}+${$('ticpe_go')}`, v: rs.gazole } : { f: pf(E.gazole + rRef, e.gazole), v: rs.gazole });
      else put('gazole', { v: null });
      if (num(e.gazole) && num(df.gazole_plus)) put('gazole_plus', { f: pf(E.gazole + r, df.gazole_plus), v: rs.gazole_plus }); else put('gazole_plus', { v: null });
      if (num(e.gnr)) put('gnr', i === iRef ? { f: `${$('platts_gnr')}*${$('densite_gnr')}/${$('parite')}+${df.gnr}+${$('ticpe_gnr')}`, v: rs.gnr } : { f: pf(E.gnr + rRef, e.gnr), v: rs.gnr });
      else put('gnr', { v: null });
      if (num(e.gnr) && num(df.gnr_plus)) put('gnr_plus', { f: pf(E.gnr + r, df.gnr_plus), v: rs.gnr_plus }); else put('gnr_plus', { v: null });
      const ordre = Object.keys(cellules).sort((a, b) => colNum(a) - colNum(b));
      const row = `<row r="${r}">${ordre.map(c => celluleXml(c + r, st[c], cellules[c], null)).join('')}</row>`;
      let pos = x.indexOf('</sheetData>');
      for (const rm of x.matchAll(/<row r="(\d+)"/g)) if (+rm[1] > r) { pos = rm.index; break; }
      x = x.slice(0, pos) + row + x.slice(pos);
    });
    out[ch] = x;
    // le tableau Excel couvre exactement les sites
    out[config.table] = txt(fichiers[config.table]).replace(/(<table\b[^>]*\bref="[A-Z]+\d+:[A-Z]+)\d+"/, `$1${fin}"`)
      .replace(/(<autoFilter\b[^>]*\bref="[A-Z]+\d+:[A-Z]+)\d+"/, `$1${fin}"`).replace(/<sortState\b[\s\S]*?<\/sortState>/, '');
    if (config.bord && config.bord.lignes.length) {
      const cb = cheminFeuille(fichiers, config.bord.feuille), V = feuilleRef(config.feuille);
      let y = txt(out[cb]);
      const absolu = k => `${V}!${$(k)}`;
      for (const l of config.bord.lignes) {
        const f = `${config.bord.diff}+${absolu('ticpe_gnr')}+(${absolu('platts_gnr')}*${absolu('densite_gnr')}/${absolu('parite')})${num(config.bord.plus) && config.bord.plus ? '+' + config.bord.plus : ''}`;
        y = ecrire(y, config.bord.col + l.ligne, { f, v: res.bord });
      }
      out[cb] = y;
    }
    return finaliser(out);
  }

  function exporter(fichiers, modele, config, saisie, resultat) {
    return { tarn: exporterTarn, ccj: exporterCcj, colas: exporterColas }[modele](fichiers, config, saisie, resultat);
  }
  const nomFichier = (nom, modele, saisie) => {
    const base = String(nom || 'grille').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');
    const j = modele === 'tarn' ? (saisie.mois || '') : modele === 'colas' ? (saisie.date_cotation || saisie.jour || '') : (saisie.jour || '');
    return `${base}_${j.split('-').reverse().join('')}.xlsx`;
  };

  return { lire, detecter, importer, exporter, nomFichier, versSerie, depuisSerie, ecrire, colNum, colLet, datesFr };
});
