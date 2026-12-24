// Lecture du fichier « Prix HTT et TTC depuis janvier 2020 » du ministère de la Transition écologique (DGEC),
// ex-barème DIREM : prix moyens hebdomadaires des produits pétroliers, publiés chaque lundi pour le vendredi précédent.
//
// Module pur (aucun accès réseau) : il reçoit les feuilles déjà converties en tableaux de cellules
// (SheetJS, sheet_to_json avec header: 1) et renvoie le dernier barème TTC du gazole, du GNR et du fioul domestique.
// Il est testé par tests/direm.test.mjs sur plusieurs dispositions possibles du fichier.
//
// Le ministère ne documente pas la disposition du fichier et peut la changer : la lecture repère les colonnes
// par leur libellé (gazole, gazole non routier / GNR, fioul domestique ; TTC ou HTT) au lieu de positions fixes,
// accepte les deux formes de tableau (une colonne par produit, ou une ligne par produit et par date), et
// refuse de répondre plutôt que de deviner : en cas de doute, l'administrateur saisit le barème à la main.

const sansAccent = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/* Produit désigné par un libellé, ou null */
export function produitDe(libelle) {
  const s = sansAccent(libelle);
  if (!s) return null;
  if (/fioul lourd|fuel lourd|\bfol\b|bitume|gpl|propane|butane|kerosene|carbureacteur/.test(s)) return null;
  // SP95-E10 : référence des marchés de la Ville de Castres (24/12/2026). Le SP95-E5 et le SP98 ne sont pas lus.
  if (/(sp ?95|sans plomb 95).{0,4}e ?10\b/.test(s)) return "sp95";
  if (/non[ -]?routier|\bgnr\b|gazole nr|gasoil nr/.test(s)) return "gnr";
  if (/fioul domestique|fuel domestique|\bfod\b/.test(s)) return "fod";
  if (/\b(gazole|gasoil|gas-oil|diesel)\b/.test(s) && !/\b(b100|b30|xtl|hvo|premium|e85|sp9|super|essence)\b/.test(s)) return "gazole";
  return null;
}
/* Taxes désignées par un libellé : "ttc", "htt" ou null. « Hors toutes taxes » est testé avant « toutes taxes ». */
// Le fichier réel écrit « H.T.T. » et « T.T.C. » : les points sont retirés avant la recherche. « H.T.V.A. » ne correspond à rien.
export function taxeDe(libelle) {
  const s = sansAccent(libelle).replace(/\./g, "");
  if (/\bhtt\b|hors toutes taxes|hors taxes?\b|\bht\b/.test(s)) return "htt";
  if (/\bttc\b|toutes taxes comprises/.test(s)) return "ttc";
  return null;
}

const iso = (d) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
/* Date d'une cellule (objet Date, numéro de série Excel, ou texte JJ/MM/AAAA ou AAAA-MM-JJ), ou null */
export function dateDe(v) {
  if (v instanceof Date && !isNaN(v)) {
    // SheetJS crée les dates à minuit heure locale : on ajoute 12 h pour ne jamais tomber la veille en UTC
    const d = new Date(v.getTime() + 12 * 3600e3);
    return d.getUTCFullYear() >= 2019 && d.getUTCFullYear() <= 2100 ? iso(d) : null;
  }
  if (typeof v === "number" && v > 43466 && v < 73051) { // 01/01/2019 -> 2100, série Excel (jours depuis le 30/12/1899)
    return iso(new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 864e5));
  }
  if (typeof v === "string") {
    let m = v.trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
    if (m) return dateValide(+m[3], +m[2], +m[1]);
    m = v.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return dateValide(+m[1], +m[2], +m[3]);
  }
  return null;
}
function dateValide(a, m, j) {
  if (a < 2019 || a > 2100 || m < 1 || m > 12 || j < 1 || j > 31) return null;
  const d = new Date(Date.UTC(a, m - 1, j));
  return d.getUTCMonth() === m - 1 ? iso(d) : null;
}
const nombre = (v) => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && /^\s*-?\d+([.,]\d+)?\s*$/.test(v)) return parseFloat(v.replace(",", "."));
  return null;
};
/* Prix en € par litre, quelle que soit l'unité du fichier (€/l, c€/l ou €/hl, €/m³) */
export function enLitre(v) {
  if (v === null || !(v > 0)) return null;
  if (v < 5) return v;
  if (v >= 50 && v < 500) return v / 100;
  if (v >= 500 && v < 5000) return v / 1000;
  return null;
}
/* Lundi de publication : le jour même si la date est un lundi, sinon le lundi suivant */
export function lundiApres(isoJour) {
  const d = new Date(isoJour + "T00:00:00Z");
  const j = d.getUTCDay(); // 0 dimanche … 6 samedi
  d.setUTCDate(d.getUTCDate() + (j === 1 ? 0 : (8 - j) % 7));
  return iso(d);
}

/* ---------- une feuille ---------- */
// Renvoie la liste des observations { date, produit, taxe, valeur (€/l), source } trouvées dans la feuille.
function lireFeuille(nom, lignes) {
  const obs = [];
  const taxeFeuille = taxeDe(nom);
  const largeur = Math.max(0, ...lignes.slice(0, 400).map((l) => (l ? l.length : 0)));
  // colonne de dates : celle qui contient le plus de dates
  let colDate = -1, maxDates = 0;
  for (let c = 0; c < largeur; c++) {
    const n = lignes.reduce((a, l) => a + (l && dateDe(l[c]) ? 1 : 0), 0);
    if (n > maxDates) { maxDates = n; colDate = c; }
  }
  if (colDate < 0 || maxDates < 2) return obs;
  const premiere = lignes.findIndex((l) => l && dateDe(l[colDate]));
  // Fin du tableau hebdomadaire : le fichier réel enchaîne, sous une ligne « MOYENNES MENSUELLES », des moyennes
  // datées du 1er du mois puis des moyennes annuelles. Le premier texte qui n'est pas une date dans la colonne
  // des dates clôt les données : les moyennes ne sont jamais lues comme un relevé.
  let fin = lignes.length;
  for (let r = premiere; r < lignes.length; r++) {
    const v = lignes[r] ? lignes[r][colDate] : null;
    if (typeof v === "string" && v.trim() && !dateDe(v)) { fin = r; break; }
  }
  lignes = lignes.slice(0, fin);

  // Forme 1 : une ligne par produit (une colonne contient les noms de produits dans les lignes de données)
  let colProduit = -1;
  for (let c = 0; c < largeur; c++) {
    if (c === colDate) continue;
    const n = lignes.slice(premiere).reduce((a, l) => a + (l && typeof l[c] === "string" && produitDe(l[c]) ? 1 : 0), 0);
    if (n >= 3) { colProduit = c; break; }
  }

  // En-têtes : texte des lignes au-dessus des données, recopié vers la droite (cellules fusionnées)
  const entete = Array.from({ length: largeur }, () => []);
  for (let r = 0; r < premiere; r++) {
    let courant = "";
    for (let c = 0; c < largeur; c++) {
      const v = lignes[r] ? lignes[r][c] : null;
      if (typeof v === "string" && v.trim()) courant = v.trim();
      else if (v !== null && v !== undefined && v !== "") courant = "";
      if (courant) entete[c].push(courant);
    }
  }
  // Un titre de tableau ne porte pas sur une colonne : on garde le libellé propre à la colonne (dernière ligne d'en-tête)
  // et les libellés de groupe (lignes au-dessus) pour la taxe et le produit.
  const libelle = entete.map((l) => l.join(" | "));

  if (colProduit >= 0) {
    for (let r = premiere; r < lignes.length; r++) {
      const l = lignes[r]; if (!l) continue;
      const date = dateDe(l[colDate]), produit = produitDe(l[colProduit]);
      if (!date || !produit) continue;
      for (let c = 0; c < largeur; c++) {
        if (c === colDate || c === colProduit) continue;
        const taxe = taxeDe(libelle[c]) || taxeFeuille, v = enLitre(nombre(l[c]));
        if (taxe && v !== null) obs.push({ date, produit, taxe, valeur: v, source: `${nom} · ${l[colProduit]} · ${libelle[c] || "colonne " + (c + 1)}` });
      }
    }
    return obs;
  }

  // Forme 2 : une colonne par produit (et par taxe)
  const cols = [];
  for (let c = 0; c < largeur; c++) {
    if (c === colDate) continue;
    // produit : le libellé le plus proche de la ligne de données qui désigne un produit
    let produit = null;
    for (let i = entete[c].length - 1; i >= 0 && !produit; i--) produit = produitDe(entete[c][i]);
    if (!produit) continue;
    let taxe = null;
    for (let i = entete[c].length - 1; i >= 0 && !taxe; i--) taxe = taxeDe(entete[c][i]);
    taxe = taxe || taxeFeuille;
    if (taxe) cols.push({ c, produit, taxe });
  }
  for (let r = premiere; r < lignes.length; r++) {
    const l = lignes[r]; if (!l) continue;
    const date = dateDe(l[colDate]); if (!date) continue;
    cols.forEach(({ c, produit, taxe }) => {
      const v = enLitre(nombre(l[c]));
      if (v !== null) obs.push({ date, produit, taxe, valeur: v, source: `${nom} · ${libelle[c]}` });
    });
  }
  return obs;
}

/* ---------- classeur ---------- */
// feuilles : [{ nom, lignes: any[][] }]
// -> { ok: true, releve_le, lundi, ttc: { gazole, gnr, fod }, htt: {…} | null, colonnes: {…} }
// -> { ok: false, raison, diagnostic }
export function analyser(feuilles) {
  const obs = feuilles.flatMap((f) => lireFeuille(f.nom, f.lignes || []));
  const diagnostic = { feuilles: feuilles.map((f) => ({ nom: f.nom, lignes: (f.lignes || []).length, debut: (f.lignes || []).slice(0, 6) })), observations: obs.length };
  const PRODUITS = ["gazole", "gnr", "fod"];
  // pour chaque produit et chaque taxe : une seule colonne retenue. Le fioul domestique est publié pour plusieurs
  // tranches de livraison (2 000 à 4 999 l, plus de 27 000 l) : la tranche 2 000 à 4 999 l, référence du barème, passe
  // en premier. Sinon, la première colonne rencontrée.
  const sources = new Map();
  for (const o of obs) {
    const k = `${o.produit}|${o.taxe}`;
    if (!sources.has(k)) sources.set(k, new Map());
    const parSource = sources.get(k);
    if (!parSource.has(o.source)) parSource.set(o.source, new Map());
    const pts = parSource.get(o.source);
    if (!pts.has(o.date)) pts.set(o.date, o.valeur);
  }
  const prefere = (k, src) => (k.startsWith("fod|") && /2 ?000 a 4 ?999/.test(sansAccent(src)) ? 0 : 1);
  const parCle = new Map();
  for (const [k, parSource] of sources) {
    const [source, points] = [...parSource].sort((a, b) => prefere(k, a[0]) - prefere(k, b[0]))[0];
    parCle.set(k, { source, points });
  }
  const manquants = PRODUITS.filter((p) => !parCle.has(`${p}|ttc`));
  if (manquants.length) {
    return { ok: false, raison: `Colonnes TTC introuvables pour : ${manquants.join(", ")}. La disposition du fichier a peut-être changé.`, diagnostic };
  }
  // dernière date commune aux trois prix TTC
  const dates = [...parCle.get("gazole|ttc").points.keys()].filter((d) => PRODUITS.every((p) => parCle.get(`${p}|ttc`).points.has(d))).sort();
  if (!dates.length) return { ok: false, raison: "Aucune date commune aux trois prix TTC.", diagnostic };
  const releve = dates[dates.length - 1];
  const r4 = (x) => Math.round(x * 1e4) / 1e4;
  const ttc = Object.fromEntries(PRODUITS.map((p) => [p, r4(parCle.get(`${p}|ttc`).points.get(releve))]));
  const htt = PRODUITS.every((p) => parCle.has(`${p}|htt`) && parCle.get(`${p}|htt`).points.has(releve))
    ? Object.fromEntries(PRODUITS.map((p) => [p, r4(parCle.get(`${p}|htt`).points.get(releve))])) : null;

  // garde-fous : prix plausibles, HTT inférieur au TTC
  for (const p of PRODUITS) {
    if (!(ttc[p] > 0.5 && ttc[p] < 4)) return { ok: false, raison: `Prix TTC ${p} invraisemblable (${ttc[p]} € par litre).`, diagnostic };
    if (htt && !(htt[p] < ttc[p])) return { ok: false, raison: `Prix HTT ${p} supérieur ou égal au TTC : colonnes probablement inversées.`, diagnostic };
  }
  // SP95-E10 : facultatif, son absence ne bloque jamais la lecture du barème
  const v95 = parCle.get("sp95|ttc")?.points.get(releve);
  const sp95_e10_ttc = v95 > 0.5 && v95 < 4 ? r4(v95) : null;
  // précédent relevé, pour l'affichage de la variation et le contrôle d'un écart anormal
  const prec = dates.length > 1 ? dates[dates.length - 2] : null;
  const precedent = prec ? { releve_le: prec, ttc: Object.fromEntries(PRODUITS.map((p) => [p, r4(parCle.get(`${p}|ttc`).points.get(prec))])) } : null;
  return {
    ok: true, releve_le: releve, lundi: lundiApres(releve), ttc, htt, sp95_e10_ttc, precedent,
    colonnes: Object.fromEntries(PRODUITS.map((p) => [p, parCle.get(`${p}|ttc`).source])),
  };
}
