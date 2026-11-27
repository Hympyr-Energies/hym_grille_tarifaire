/* =====================================================================
   Grille tarifaire Hympyr Energies · moteur de calcul
   Fichier pur (aucun accès au DOM ni au réseau) : utilisé par la page pour l'aperçu en direct
   et par les tests (node --test). La base recalcule la même chose dans gt_calculer() :
   le prix enregistré est toujours celui calculé par la base, jamais celui du navigateur.

   Règle : chaque ligne vaut
     - « ref »      : un des deux prix de référence saisis (PRFOD TTC ou PRGNR TTC) ;
     - « calc »     : TTC de la ligne de base + ajout en € (+ montant TICPE si la case est cochée) ;
     - « decideur » : pas de prix, « Demande à décideur ».
   Prix HT = TTC ÷ (1 + TVA). Tous les prix sont en € par m³, arrondis au centime.
   ===================================================================== */
(function (racine, fabrique) {
  const api = fabrique();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else racine.GT_CALCUL = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* Produits : diminutif, libellé complet, code produit, couleur associée, clientèle */
  const PRODUITS = [
    { k: 'FOD_O', court: 'FOD O', nom: 'Fioul domestique ordinaire', code: 1, couleur: '#C62828', nomCouleur: 'Rouge', segment: 'particuliers' },
    { k: 'FOD_A', court: 'FOD A', nom: 'ESSO Fioul 4 saisons plus', code: 3, couleur: '#1E5FB4', nomCouleur: 'Bleu', segment: 'particuliers' },
    { k: 'GNR_O', court: 'GNR O', nom: 'GNR TP ordinaire', code: 4, couleur: '#E07A12', nomCouleur: 'Orange', segment: 'pro_tp' },
    { k: 'GNR_A', court: 'GNR A', nom: 'GNR TP ESSO Motor Plus', code: 8, couleur: '#7A4A24', nomCouleur: 'Marron', segment: 'pro_tp' },
    { k: 'GNR_AGRI_O', court: 'GNR AGRI O', nom: 'GNR agricole taxe réduite ordinaire', code: 4, couleur: '#7CC46B', nomCouleur: 'Vert clair', segment: 'pro_agri' },
    { k: 'GNR_AGRI_A', court: 'GNR AGRI A', nom: 'GNR agricole taxe réduite ESSO Motor Plus', code: 8, couleur: '#1F6B35', nomCouleur: 'Vert foncé', segment: 'pro_agri' }
  ];
  const SEGMENTS = [
    { k: 'particuliers', nom: 'Particuliers', produits: ['FOD_O', 'FOD_A'] },
    { k: 'pro_tp', nom: 'Professionnels TP', produits: ['GNR_O', 'GNR_A'] },
    { k: 'pro_agri', nom: 'Professionnels agricoles', produits: ['GNR_AGRI_O', 'GNR_AGRI_A'] }
  ];
  /* Paliers de volume livré, en m³ */
  const PALIERS = ['0,500 – 0,999', '1,000 – 1,999', '2,000 – 3,000', '3,001 – 4,999', '+ 5,000'];
  /* Dépôts, présentés dans l'ordre de leur code */
  const DEPOTS = [
    { code: 1, nom: 'Labastide' }, { code: 2, nom: 'Saint-Sulpice' }, { code: 4, nom: 'Montréjeau' },
    { code: 5, nom: 'Lannemezan' }, { code: 7, nom: 'Saint-Paul-Cap-de-Joux' }
  ];
  /* Produits hors calcul, toujours sur demande au décideur (affichés dans la grille et le PDF) */
  const AUTRES = [
    { k: 'GASOIL', nom: 'Gasoil', code: '2', couleur: '#E3B505' },
    { k: 'GASOIL_EFF', nom: 'Gasoil efficient', code: '2E', couleur: '#B88A00' }
  ];
  /* Familles : la variation d'une famille suit son prix de référence (PRFOD pour le fioul, PRGNR pour le GNR) */
  const FAMILLES = [
    { k: 'fioul', nom: 'Fioul', ref: 'prfod_ttc', produits: ['FOD_O', 'FOD_A'] },
    { k: 'gnr', nom: 'GNR', ref: 'prgnr_ttc', produits: ['GNR_O', 'GNR_A', 'GNR_AGRI_O', 'GNR_AGRI_A'] }
  ];
  const REFERENCES = { PRFOD: 'prfod', PRGNR: 'prgnr' };

  /* Mode de calcul d'origine (document « outil.pdf » du 26/11/2026) */
  const L = (id, produit, palier, mode, base, ajout, ticpe) => ({ id, produit, palier, mode, base: base || null, ajout: ajout || 0, ticpe: !!ticpe });
  const FORMULES_DEFAUT = [
    L('FOD1', 'FOD_O', 0, 'calc', 'PRFOD', 50), L('PRFOD', 'FOD_O', 1, 'ref'), L('FOD2', 'FOD_O', 2, 'calc', 'PRFOD', -20),
    L('FOD3', 'FOD_O', 3, 'decideur'), L('FOD4', 'FOD_O', 4, 'decideur'),
    L('FOD5', 'FOD_A', 0, 'calc', 'FOD1', 20), L('FOD6', 'FOD_A', 1, 'calc', 'PRFOD', 20), L('FOD7', 'FOD_A', 2, 'calc', 'FOD2', 20),
    L('FOD8', 'FOD_A', 3, 'decideur'), L('FOD9', 'FOD_A', 4, 'decideur'),
    L('GNR1', 'GNR_O', 0, 'calc', 'GNR11', 0, true), L('GNR2', 'GNR_O', 1, 'calc', 'PRGNR', 0, true), L('GNR3', 'GNR_O', 2, 'calc', 'GNR12', 0, true),
    L('GNR4', 'GNR_O', 3, 'decideur'), L('GNR5', 'GNR_O', 4, 'decideur'),
    L('GNR6', 'GNR_A', 0, 'calc', 'GNR15', 0, true), L('GNR7', 'GNR_A', 1, 'calc', 'GNR16', 0, true), L('GNR8', 'GNR_A', 2, 'calc', 'GNR17', 0, true),
    L('GNR9', 'GNR_A', 3, 'decideur'), L('GNR10', 'GNR_A', 4, 'decideur'),
    L('GNR11', 'GNR_AGRI_O', 0, 'calc', 'PRGNR', 40), L('PRGNR', 'GNR_AGRI_O', 1, 'ref'), L('GNR12', 'GNR_AGRI_O', 2, 'calc', 'PRGNR', -20),
    L('GNR13', 'GNR_AGRI_O', 3, 'decideur'), L('GNR14', 'GNR_AGRI_O', 4, 'decideur'),
    L('GNR15', 'GNR_AGRI_A', 0, 'calc', 'GNR11', 20), L('GNR16', 'GNR_AGRI_A', 1, 'calc', 'PRGNR', 20), L('GNR17', 'GNR_AGRI_A', 2, 'calc', 'GNR12', 20),
    L('GNR18', 'GNR_AGRI_A', 3, 'decideur'), L('GNR19', 'GNR_AGRI_A', 4, 'decideur')
  ];
  const TICPE_DEFAUT = 396;
  const TVA_DEFAUT = 20;

  /* Arrondi au centime sans les pièges des flottants (1.005 -> 1.01) */
  const arrondi = n => Math.round((n + Number.EPSILON) * 100) / 100;

  /* Loi de Postel : accepte « 1 234,56 », « 1234.56 », « 1234,5 € », « -20 ».
     Virgule et point valent séparateur des centimes ; plus de deux décimales ou deux séparateurs : refusé.
     Renvoie un nombre, ou null si la saisie n'est pas un montant. */
  function lireMontant(saisie, { negatif = false } = {}) {
    if (typeof saisie === 'number') return Number.isFinite(saisie) ? arrondi(saisie) : null;
    let s = String(saisie ?? '').replace(/[\s  €]/g, '');
    if (!s) return null;
    s = s.replace(/^\+/, '').replace(/^−/, '-');
    const re = negatif ? /^-?\d+([.,]\d{1,2})?$/ : /^\d+([.,]\d{1,2})?$/;
    if (!re.test(s)) return null;
    return arrondi(parseFloat(s.replace(',', '.')));
  }

  /* Contrôle du mode de calcul : identifiants connus, bases existantes, pas de boucle.
     Renvoie la liste des problèmes (vide si tout va bien). */
  function verifierFormules(formules) {
    const pb = [];
    if (!Array.isArray(formules) || !formules.length) return ['Mode de calcul vide.'];
    const parId = new Map(formules.map(f => [f.id, f]));
    if (parId.size !== formules.length) pb.push('Deux lignes portent le même identifiant.');
    for (const f of formules) {
      if (!['ref', 'calc', 'decideur'].includes(f.mode)) pb.push(`${f.id} : mode inconnu.`);
      if (f.mode === 'ref' && !REFERENCES[f.id]) pb.push(`${f.id} : seules PRFOD et PRGNR sont des prix de référence.`);
      if (f.mode === 'calc') {
        const b = parId.get(f.base);
        if (!b) pb.push(`${f.id} : la ligne de base « ${f.base || '—'} » n'existe pas.`);
        else if (b.mode === 'decideur') pb.push(`${f.id} : la base ${f.base} est sur demande au décideur, elle n'a pas de prix.`);
        if (typeof f.ajout !== 'number' || !Number.isFinite(f.ajout)) pb.push(`${f.id} : ajout invalide.`);
      }
    }
    // Boucle : on suit la chaîne des bases depuis chaque ligne
    for (const f of formules) {
      const vus = new Set(); let c = f;
      while (c && c.mode === 'calc') {
        if (vus.has(c.id)) { pb.push(`${f.id} : le calcul tourne en boucle (${[...vus].join(' → ')}).`); break; }
        vus.add(c.id); c = parId.get(c.base);
      }
    }
    return [...new Set(pb)];
  }

  /* Calcule toutes les lignes. Entrées : { prfod, prgnr, ticpe, tva } en € (TVA en %).
     Sortie : [{ id, produit, palier, mode, ttc, ht }] dans l'ordre des formules ; ttc/ht = null pour « décideur ». */
  function calculer(formules, { prfod, prgnr, ticpe = 0, tva = TVA_DEFAUT }) {
    const erreurs = verifierFormules(formules);
    if (erreurs.length) throw new Error(erreurs[0]);
    const entree = { prfod, prgnr };
    const parId = new Map(formules.map(f => [f.id, f]));
    const memo = new Map();
    const ttc = id => {
      if (memo.has(id)) return memo.get(id);
      const f = parId.get(id); let v = null;
      if (f.mode === 'ref') v = arrondi(+entree[REFERENCES[f.id]]);
      else if (f.mode === 'calc') v = arrondi(ttc(f.base) + f.ajout + (f.ticpe ? +ticpe : 0));
      memo.set(id, v); return v;
    };
    return formules.map(f => {
      const t = ttc(f.id);
      return { id: f.id, produit: f.produit, palier: f.palier, mode: f.mode, ttc: t, ht: t === null ? null : arrondi(t / (1 + tva / 100)) };
    });
  }

  /* Texte lisible d'une formule : « PRFOD + 50 € », « GNR11 + TICPE », « Demande à décideur » */
  function decrire(f, { ticpe } = {}) {
    if (f.mode === 'ref') return 'Prix de référence saisi';
    if (f.mode === 'decideur') return 'Demande à décideur';
    const parts = [f.base];
    if (f.ajout) parts.push((f.ajout > 0 ? '+ ' : '− ') + format(Math.abs(f.ajout)) + ' €');
    if (f.ticpe) parts.push('+ TICPE' + (ticpe !== undefined ? ` (${format(ticpe)} €)` : ''));
    return parts.join(' ');
  }

  /* Format français : 1 234,56 (espace fine insécable pour les milliers) */
  function format(n, dec = 2) {
    if (n === null || n === undefined || !Number.isFinite(+n)) return '';
    return (+n).toLocaleString('fr-FR', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }

  /* Dates : « 2026-11-26 » <-> « 26/11/2026 », nom de fichier « 26112026 » */
  const dateFr = iso => { if (!iso) return ''; const [a, m, j] = String(iso).slice(0, 10).split('-'); return `${j}/${m}/${a}`; };
  const dateFichier = d => { const x = new Date(d); const p = n => String(n).padStart(2, '0'); return `${p(x.getDate())}${p(x.getMonth() + 1)}${x.getFullYear()}`; };
  const nomFichierPdf = enregistreLe => `grille_tarifaire_${dateFichier(enregistreLe)}.pdf`;

  return { PRODUITS, SEGMENTS, PALIERS, DEPOTS, AUTRES, FAMILLES, FORMULES_DEFAUT, TICPE_DEFAUT, TVA_DEFAUT, REFERENCES,
    arrondi, lireMontant, verifierFormules, calculer, decrire, format, dateFr, dateFichier, nomFichierPdf };
});
