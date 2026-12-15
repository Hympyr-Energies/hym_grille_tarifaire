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
  /* Paliers de quantité livrée, en m³ (modifiables depuis le mode de calcul, SQL 48).
     Un palier = { min, max } ; max = null pour le dernier palier ouvert (« + 5,000 »).
     Le champ « palier » d'une ligne de calcul est la position du palier dans cette liste (0, 1, 2…).
     Chaque grille enregistrée garde sa propre liste (gt_grilles.paliers) : les archives ne bougent pas. */
  const PALIERS_DEFAUT = [{ min: 0.5, max: 0.999 }, { min: 1, max: 1.999 }, { min: 2, max: 3 }, { min: 3.001, max: 4.999 }, { min: 5, max: null }];
  const MAX_PALIERS = 10;
  const libPalier = p => p ? (p.max === null || p.max === undefined ? '+ ' + format(p.min, 3) : format(p.min, 3) + ' – ' + format(p.max, 3)) : '—';
  /* Libellé court (graphiques, titres) : « 0,5 à 1 m³ », « 2 à 3 m³ », « plus de 5 m³ ».
     Une fin en ,999 est arrondie au millier suivant (1,999 -> 2) : c'est ainsi que les équipes nomment les paliers. */
  const court = n => format(n, 3).replace(/0+$/, '').replace(/,$/, '');
  const finRonde = m => Math.round(m * 1000) % 10 === 9 ? arrondi3(m + 0.001) : m;
  const debutRond = m => Math.round(m * 1000) % 10 === 1 ? arrondi3(m - 0.001) : m;   // 3,001 -> 3
  const libCourt = p => !p ? '—' : (p.max === null || p.max === undefined ? `plus de ${court(debutRond(p.min))} m³` : `${court(debutRond(p.min))} à ${court(finRonde(p.max))} m³`);
  /* Plusieurs paliers consécutifs regroupés (PDF : lignes toutes « Demande à décideur ») */
  function libGroupe(paliers, idx) {
    const a = paliers[idx[0]], b = paliers[idx[idx.length - 1]], prec = paliers[idx[0] - 1];
    if (idx.length === 1) return libCourt(a);
    if (b.max === null || b.max === undefined) return `Plus de ${court(prec && prec.max !== null ? prec.max : a.min)} m³`;
    return `${court(debutRond(a.min))} à ${court(finRonde(b.max))} m³`;
  }
  const PALIERS = PALIERS_DEFAUT.map(libPalier);   // libellés historiques (compatibilité)
  const paliersDe = x => (x && Array.isArray(x.paliers) && x.paliers.length ? x.paliers : PALIERS_DEFAUT);
  /* Dépôts, présentés dans l'ordre de leur code */
  const DEPOTS = [
    { code: 1, nom: 'Labastide' }, { code: 2, nom: 'Saint-Sulpice' }, { code: 4, nom: 'Montréjeau' },
    { code: 5, nom: 'Lannemezan' }, { code: 7, nom: 'Saint-Paul-Cap-de-Joux' }
  ];
  /* Forfait dépannage journée (15/12/2026, demande de la direction) : tarif des urgences, livraison dans la journée.
     Il vaut, quel que soit le volume commandé, le prix du palier qui couvre les commandes de 100 à 499 litres.
     Ce n'est pas une ligne de calcul : il se lit dans les lignes de la grille, donc rien à enregistrer en base
     et les anciennes grilles l'affichent aussi dès qu'elles ont ce palier. */
  const DEPANNAGE = { nom: 'Forfait dépannage journée', detail: 'Urgence · livraison dans la journée, quel que soit le volume', min: 0.1, max: 0.499 };
  /* Position du palier qui couvre tout l'intervalle 0,100 – 0,499 m³, ou -1 si la grille n'en a pas */
  function palierDepannage(paliers) {
    return (paliers || []).findIndex(p => p && p.min <= DEPANNAGE.min + 1e-9 && (p.max === null || p.max === undefined || p.max >= DEPANNAGE.max - 1e-9));
  }
  /* Lignes du forfait, une par produit (même ordre que PRODUITS) : { produit, id, mode, ttc, ht }, ou null sans palier 100-499 L */
  function depannage(lignes, paliers) {
    const pal = palierDepannage(paliers);
    if (pal < 0) return null;
    return PRODUITS.map(p => {
      const l = (lignes || []).find(x => x.produit === p.k && x.palier === pal);
      return l && l.mode !== 'decideur' && l.ttc !== null && l.ttc !== undefined
        ? { produit: p.k, id: l.id, mode: 'calc', ttc: l.ttc, ht: l.ht }
        : { produit: p.k, id: l ? l.id : null, mode: 'decideur', ttc: null, ht: null };
    });
  }
  /* ---------- Simulateur de prix (15/12/2026) ----------
     Un produit « de base » et sa variante additivée, un volume en litres : le simulateur retrouve le palier
     de la grille qui couvre ce volume et donne le prix au litre, au m³ et le total, en HT et en TTC.
     Il ne calcule rien de neuf : il lit les lignes de la grille enregistrée (prix calculés par la base). */
  const SIMU_PRODUITS = [
    { k: 'fioul', nom: 'Fioul domestique', sous: 'Particuliers', ordinaire: 'FOD_O', additive: 'FOD_A' },
    { k: 'gnr_tp', nom: 'GNR TP', sous: 'Professionnels TP', ordinaire: 'GNR_O', additive: 'GNR_A' },
    { k: 'gnr_agri', nom: 'GNR agricole', sous: 'Professionnels agricoles', ordinaire: 'GNR_AGRI_O', additive: 'GNR_AGRI_A' },
    { k: 'gasoil', nom: 'Gasoil routier', sous: 'Toujours sur demande', ordinaire: 'GASOIL', additive: 'GASOIL_EFF' }
  ];
  const VOLUME_MAX_L = 100000;
  /* Saisie d'un volume (loi de Postel) : « 1500 », « 1 500 L », « 1500 litres », « 1,5 m3 », « 1.5 m³ ».
     Sans unité, c'est un nombre de litres. Renvoie un nombre entier de litres (> 0), ou null. */
  function lireVolume(saisie) {
    let s = String(saisie ?? '').toLowerCase().replace(/[\s\u00a0\u202f]/g, '');
    if (!s) return null;
    let m3 = false;
    if (/(m3|m³)$/.test(s)) { m3 = true; s = s.replace(/(m3|m³)$/, ''); }
    else s = s.replace(/(litres?|l)$/, '');
    if (!/^\d+([.,]\d+)?$/.test(s)) return null;
    const n = parseFloat(s.replace(',', '.'));
    const litres = Math.round(m3 ? n * 1000 : n);
    return litres > 0 && litres <= VOLUME_MAX_L ? litres : null;
  }
  /* Position du palier qui couvre un volume en m³ (bornes incluses), ou -1 */
  function palierDuVolume(paliers, m3) {
    const v = arrondi3(m3);
    return (paliers || []).findIndex(p => p && v >= p.min - 1e-9 && (p.max === null || p.max === undefined || v <= p.max + 1e-9));
  }
  const arrondi3b = n => Math.round((n + Number.EPSILON) * 1000) / 1000;
  /* Prix au litre à 4 décimales (comme le barème DIREM) : 1 416,50 €/m³ = 1,4165 €/l, sans perte visible */
  const arrondi4 = n => Math.round((n + Number.EPSILON) * 10000) / 10000;
  /* Simulation. grille = { lignes, paliers?, tva } ; produit = clé de SIMU_PRODUITS ; litres = entier ;
     urgence = true pour le forfait dépannage journée (prix du palier 100-499 L, tout volume).
     Renvoie { litres, m3, palier, libelle, urgence, motif, variantes: [{ produit, nom, additive, mode, ht_m3, ttc_m3, ht_l, ttc_l, total_ht, total_ttc }] }.
     motif : null, 'sous_minimum' (volume sous le premier palier), 'urgence_indispo' (pas de palier 100-499 L). */
  function simuler(grille, produit, litres, { urgence = false } = {}) {
    const sp = SIMU_PRODUITS.find(x => x.k === produit);
    if (!sp) throw new Error('Produit inconnu : ' + produit);
    const paliers = paliersDe(grille), lignes = (grille && grille.lignes) || [];
    const m3 = arrondi3b(litres / 1000), tva = grille && Number.isFinite(+grille.tva) && grille.tva !== null ? +grille.tva : null;
    let palier = -1, motif = null;
    if (urgence) { palier = palierDepannage(paliers); if (palier < 0) motif = 'urgence_indispo'; }
    else { palier = palierDuVolume(paliers, m3); if (palier < 0 && paliers.length && m3 < paliers[0].min) motif = 'sous_minimum'; }
    const nomDe = k => (PRODUITS.find(p => p.k === k) || AUTRES.find(a => a.k === k) || { nom: k }).nom;
    const variantes = [sp.ordinaire, sp.additive].map((k, i) => {
      const base = { produit: k, nom: nomDe(k), additive: i === 1 };
      const l = palier < 0 ? null : lignes.find(x => x.produit === k && x.palier === palier);
      if (!l || l.mode === 'decideur' || l.ttc === null || l.ttc === undefined) return { ...base, mode: 'decideur' };
      return { ...base, mode: 'prix', ht_m3: l.ht, ttc_m3: l.ttc,
        ht_l: arrondi4(l.ht / 1000), ttc_l: arrondi4(l.ttc / 1000),
        total_ttc: arrondi(l.ttc * m3),
        total_ht: tva !== null ? arrondi(arrondi(l.ttc * m3) / (1 + tva / 100)) : arrondi(l.ht * m3) };
    });
    const p = palier >= 0 ? paliers[palier] : null;
    return { litres, m3, palier, libelle: urgence && p ? DEPANNAGE.nom : (p ? libCourt(p) : null), urgence: !!urgence, motif, variantes };
  }
  /* Palier suivant moins cher pour l'ordinaire du produit (incitation à commander un peu plus).
     Renvoie { litres, manque, ttc_l, gain_l, libelle } : à partir de « litres », le prix au litre TTC baisse de « gain_l ».
     null si aucun palier plus loin n'a un prix plus bas (au-delà : demande à décideur), ou en urgence. */
  function palierSuivant(grille, produit, litres) {
    const sp = SIMU_PRODUITS.find(x => x.k === produit); if (!sp) return null;
    const paliers = paliersDe(grille), lignes = (grille && grille.lignes) || [];
    const prix = i => { const l = lignes.find(x => x.produit === sp.ordinaire && x.palier === i); return l && l.mode !== 'decideur' && l.ttc !== null && l.ttc !== undefined ? l.ttc : null; };
    const m3 = arrondi3b(litres / 1000), ici = palierDuVolume(paliers, m3);
    const actuel = ici >= 0 ? prix(ici) : null;
    for (let i = (ici >= 0 ? ici + 1 : 0); i < paliers.length; i++) {
      if (paliers[i].min <= m3) continue;
      const p = prix(i); if (p === null) return null;
      if (actuel !== null && p >= actuel) continue;
      const seuil = Math.round(paliers[i].min * 1000);
      return { litres: seuil, manque: seuil - litres, ttc_l: arrondi4(p / 1000), gain_l: actuel === null ? null : arrondi4((actuel - p) / 1000), libelle: libCourt(paliers[i]) };
    }
    return null;
  }
  /* Texte prêt à coller (e-mail, SMS, note CRM). Aucun indice interne (PRFOD, PRGNR…) : seulement des prix. */
  function texteSimulation(sim, { fin } = {}) {
    const l = n => format(n, 4), lignes = [];
    lignes.push(`Tarif Hympyr Energies pour ${format(sim.litres, 0)} litres${sim.urgence ? ' (livraison dans la journée)' : ''} :`);
    for (const v of sim.variantes) {
      if (v.mode !== 'prix') { lignes.push(`- ${v.nom} : prix sur demande`); continue; }
      lignes.push(`- ${v.nom} : ${l(v.ttc_l)} € TTC le litre (${l(v.ht_l)} € HT), soit ${format(v.total_ttc)} € TTC (${format(v.total_ht)} € HT)`);
    }
    if (fin) lignes.push(`Prix valables jusqu'au ${dateFr(fin)}, sous réserve de disponibilité.`);
    return lignes.join('\n');
  }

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
  function verifierFormules(formules, paliers) {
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
    // Paliers : chaque produit a exactement une ligne par palier
    if (paliers) {
      pb.push(...verifierPaliers(paliers));
      for (const p of PRODUITS) {
        const pals = formules.filter(f => f.produit === p.k).map(f => f.palier).sort((a, b) => a - b);
        if (pals.length !== paliers.length || pals.some((x, i) => x !== i)) pb.push(`${p.court} : une ligne par palier est attendue.`);
      }
    }
    return [...new Set(pb)];
  }

  /* Contrôle des paliers : bornes positives, 3 décimales au plus, dans l'ordre et sans chevauchement,
     seul le dernier peut rester ouvert (max = null). Renvoie la liste des problèmes. */
  function verifierPaliers(paliers) {
    const pb = [];
    if (!Array.isArray(paliers) || !paliers.length) return ['Il faut au moins un palier de quantité.'];
    if (paliers.length > MAX_PALIERS) pb.push(`${MAX_PALIERS} paliers au maximum.`);
    const ok3 = n => typeof n === 'number' && Number.isFinite(n) && n >= 0 && Math.abs(n * 1000 - Math.round(n * 1000)) < 1e-6;
    paliers.forEach((p, i) => {
      const n = `Palier ${i + 1}`;
      if (!ok3(p.min)) pb.push(`${n} : quantité de début invalide (ex. 0,5 ou 1,000).`);
      if (p.max === null || p.max === undefined) { if (i < paliers.length - 1) pb.push(`${n} : seul le dernier palier peut rester sans fin.`); }
      else if (!ok3(p.max)) pb.push(`${n} : quantité de fin invalide (ex. 1,999).`);
      else if (ok3(p.min) && p.max <= p.min) pb.push(`${n} : la fin doit être supérieure au début.`);
      const s = paliers[i + 1];
      if (s && ok3(s.min) && ok3(p.max) && s.min <= p.max) pb.push(`Palier ${i + 2} : il doit commencer après la fin du palier ${i + 1} (${format(p.max, 3)} m³).`);
    });
    return [...new Set(pb)];
  }

  /* Identifiant libre pour une nouvelle ligne : FOD10, GNR20… (préfixe de la famille du produit) */
  const prefixe = produit => produit.startsWith('FOD') ? 'FOD' : 'GNR';
  function nouvelId(produit, ids) {
    const pre = prefixe(produit); let n = 1;
    for (const id of ids) { const m = new RegExp('^' + pre + '(\\d+)$').exec(id); if (m) n = Math.max(n, +m[1] + 1); }
    return pre + n;
  }

  /* Ajoute un palier. Sans bornes données, il prolonge la grille : après un dernier palier ouvert « + 5 »,
     celui-ci devient « 5,000 – 9,999 » et le nouveau « + 10,000 ». Chaque produit reçoit une ligne
     « Demande à décideur » pour ce palier. Renvoie { paliers, formules } (copies). */
  function ajouterPalier(formules, paliers, borne) {
    if (paliers.length >= MAX_PALIERS) throw new Error(`${MAX_PALIERS} paliers au maximum.`);
    const ps = paliers.map(p => ({ ...p }));
    let nv = borne;
    if (!nv) {
      const d = ps[ps.length - 1];
      if (d.max === null || d.max === undefined) { const debut = Math.floor(d.min) + 5; d.max = arrondi3(debut - 0.001); nv = { min: debut, max: null }; }
      else nv = { min: arrondi3(d.max + 0.001), max: null };
    }
    ps.push({ min: nv.min, max: nv.max ?? null });
    const ids = formules.map(f => f.id), fs = formules.map(f => ({ ...f }));
    for (const p of PRODUITS) { const id = nouvelId(p.k, ids); ids.push(id); fs.push({ id, produit: p.k, palier: ps.length - 1, mode: 'decideur', base: null, ajout: 0, ticpe: false }); }
    return trierPaliers(fs, ps);
  }

  /* Raison pour laquelle un palier ne peut pas être supprimé, ou null s'il peut l'être */
  function blocageSuppression(formules, paliers, index) {
    if (paliers.length <= 1) return 'La grille garde au moins un palier.';
    const lignes = formules.filter(f => f.palier === index), ids = new Set(lignes.map(f => f.id));
    const ref = lignes.find(f => f.mode === 'ref');
    if (ref) return `Ce palier porte le prix de référence ${ref.id} : il ne peut pas être supprimé.`;
    const dep = formules.filter(f => !ids.has(f.id) && f.mode === 'calc' && ids.has(f.base));
    if (dep.length) return `D'autres lignes partent de ce palier (${dep.map(f => f.id + ' ← ' + f.base).join(', ')}) : changez d'abord leur ligne de départ.`;
    return null;
  }
  /* Supprime un palier et ses lignes, puis renumérote les suivants. Les quantités du palier supprimé
     rejoignent son voisin pour ne pas laisser de trou : le palier précédent s'étend jusqu'à sa fin
     (et redevient ouvert si c'était le dernier), ou, pour le premier palier, le suivant commence à son début.
     Renvoie { paliers, formules }. */
  function supprimerPalier(formules, paliers, index) {
    const raison = blocageSuppression(formules, paliers, index);
    if (raison) throw new Error(raison);
    const ps = paliers.map(p => ({ ...p })), x = ps[index];
    if (index > 0) ps[index - 1].max = x.max ?? null; else ps[1].min = x.min;
    return {
      paliers: ps.filter((_, i) => i !== index),
      formules: formules.filter(f => f.palier !== index).map(f => ({ ...f, palier: f.palier > index ? f.palier - 1 : f.palier }))
    };
  }
  /* Range les paliers par quantité de début et renumérote les lignes en conséquence */
  function trierPaliers(formules, paliers) {
    const ordre = paliers.map((p, i) => ({ p, i })).sort((a, b) => a.p.min - b.p.min || a.i - b.i);
    const nouv = new Map(ordre.map((o, j) => [o.i, j]));
    return { paliers: ordre.map(o => ({ ...o.p })), formules: formules.map(f => ({ ...f, palier: nouv.has(f.palier) ? nouv.get(f.palier) : f.palier })) };
  }
  const arrondi3 = n => Math.round((n + Number.EPSILON) * 1000) / 1000;
  /* Saisie d'une quantité en m³ : « 1,5 », « 1.500 », « 2 » ; 3 décimales au plus. null si illisible. */
  function lireQuantite(saisie) {
    const s = String(saisie ?? '').replace(/[\s  ]|m³|m3/gi, '');
    if (!/^\d+([.,]\d{1,3})?$/.test(s)) return null;
    return arrondi3(parseFloat(s.replace(',', '.')));
  }

  /* Calcule toutes les lignes. Entrées : { prfod, prgnr, ticpe, tva } en € (TVA en %).
     Sortie : [{ id, produit, palier, mode, ttc, ht }] dans l'ordre des formules ; ttc/ht = null pour « décideur ». */
  function calculer(formules, { prfod, prgnr, ticpe = 0, tva = TVA_DEFAUT, paliers = null }) {
    const erreurs = verifierFormules(formules, paliers);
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

  return { SIMU_PRODUITS, VOLUME_MAX_L, lireVolume, palierDuVolume, simuler, palierSuivant, texteSimulation,
    PALIERS_DEFAUT, MAX_PALIERS, DEPANNAGE, palierDepannage, depannage, libPalier, libCourt, libGroupe, paliersDe, verifierPaliers, ajouterPalier, supprimerPalier, blocageSuppression, trierPaliers, lireQuantite, nouvelId,
    PRODUITS, SEGMENTS, PALIERS, DEPOTS, AUTRES, FAMILLES, FORMULES_DEFAUT, TICPE_DEFAUT, TVA_DEFAUT, REFERENCES,
    arrondi, lireMontant, verifierFormules, calculer, decrire, format, dateFr, dateFichier, nomFichierPdf };
});
