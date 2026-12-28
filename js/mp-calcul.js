/* =====================================================================
   Marchés publics (Ville de Castres, groupement Tisséo) · moteur de calcul
   Demande de la direction (Justine Deldossi, 23 et 24/12/2026).
   Fichier pur (aucun accès au DOM ni au réseau), partagé par la page, la fonction Edge gt-mp-envoi et les tests.

   - Barème public : prix saisis en € HT par m³, avec une date d'application. Un barème s'applique à un ou plusieurs
     groupes de marchés (Castres, Tisséo) jusqu'au suivant. Une correction n'efface rien : elle remplace le barème de la
     même date et l'ancien reste dans l'historique.
   - Prix net HT = barème − remise totale du marché ; TTC = HT × 1,2, arrondi au centime.
   - Castres : le marché prévoit de facturer le moins cher entre notre prix net TTC et le prix publié par le ministère
     (DGEC), relevé le plus récent à la date de livraison. Usage interne : jamais dans un document client.
   - Tisséo : chaque commande est remise en concurrence ; la remise du BPU est un minimum, on peut y ajouter un geste.
   - Tout se règle marché par marché (28/12/2026) : sites, produits, remises, volume par commande, barème joint au client
     (config.produits) et fréquence (config.frequence : hebdo, journaliere ou demande).
   ===================================================================== */
(function (racine, fabrique) {
  const api = fabrique();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else racine.GT_MP = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TVA = 20;
  // dgec : colonne du relevé du ministère qui sert de comparaison (DE de Castres : SP95-E10, GNR et fioul 2 000 à 4 999 l)
  const PRODUITS = [
    { k: 'gazole', nom: 'Gazole', dgec: 'gazole', fond: '#E3B505', texte: '#1C1806' },
    { k: 'gnr', nom: 'GNR', dgec: 'gnr', fond: '#E07A12', texte: '#1C1206' },
    { k: 'sp95', nom: 'SP95', dgec: 'sp95', fond: '#2E8B57', texte: '#FFFFFF' },
    { k: 'fioul', nom: 'Fioul 4 Saisons', dgec: 'fod', fond: '#C62828', texte: '#FFFFFF' }
  ];
  const PRODUIT = Object.fromEntries(PRODUITS.map(p => [p.k, p]));
  const GROUPES = [
    { k: 'castres', nom: 'Ville de Castres', produits: ['gazole', 'gnr', 'sp95', 'fioul'], frequence: 'hebdo' },
    { k: 'tisseo', nom: 'Groupement Tisséo', produits: ['gazole', 'sp95'], frequence: 'demande' }
  ];
  const GROUPE = Object.fromEntries(GROUPES.map(g => [g.k, g]));
  const FREQUENCES = [
    { k: 'hebdo', nom: 'Hebdomadaire', aide: 'Le barème de la semaine, chaque lundi.' },
    { k: 'journaliere', nom: 'Journalière', aide: 'Le barème daté du jour, chaque jour ouvré.' },
    { k: 'demande', nom: 'À la demande', aide: 'Aucun envoi automatique : vous envoyez ce lot quand le client le demande.' }
  ];
  const PRIX = { min: 300, max: 9000 };       // € HT par m³, au-delà = erreur de frappe
  const REMISE_MAX = 1000;                    // € HT par m³
  const VARIATION_MAX = 0.08;                 // garde-fou des autres grilles de l'outil
  const JOURS_FIXES = ['06-30', '12-31'];     // Castres lot 2 : envoi du tarif de ce jour précis
  const HEURE_DEFAUT = '08:30';

  const num = x => typeof x === 'number' && Number.isFinite(x);
  const arr = (x, d = 2) => { const p = 10 ** d; return Math.round((x + Math.sign(x) * Number.EPSILON * p) * p) / p; };
  const ttc = ht => num(ht) ? arr(ht * (1 + TVA / 100)) : null;
  const remiseTotale = l => arr((+l.remise_fixe || 0) + (+l.remise_sup || 0) + (+l.remise_exc || 0));

  /* ---------- barèmes ---------- */
  // le plus récent en premier ; à date égale, la dernière saisie (correction) l'emporte
  const trier = l => [...l].sort((a, b) => a.date_application < b.date_application ? 1 : a.date_application > b.date_application ? -1 : b.id - a.id);
  /* barème d'un groupe applicable un jour donné : le dernier dont la date d'application est atteinte */
  const baremeAu = (baremes, groupe, jour) => trier(baremes).find(b => !b.annule_le && b.groupes.includes(groupe) && b.date_application <= jour) || null;
  const baremeAvant = (baremes, groupe, b) => baremes && b ? trier(baremes).find(x => !x.annule_le && x.groupes.includes(groupe) && x.date_application < b.date_application) || null : null;
  /* barème encore en usage pour au moins un de ses groupes à sa propre date (sinon : remplacé par une correction) */
  const remplace = (baremes, b) => !b.annule_le && b.groupes.every(g => { const x = baremeAu(baremes, g, b.date_application); return x && x.id !== b.id; });
  // réglages d'un marché ; sans réglage enregistré, ceux du client (GROUPES)
  const frequence = m => { const f = m && m.config && m.config.frequence; return FREQUENCES.some(x => x.k === f) ? f : (GROUPE[m && m.groupe] || {}).frequence || 'demande'; };
  /* produits du barème montrés à un client : ceux choisis dans les réglages, et toujours ceux des lignes de prix */
  function produitsMarche(m) {
    const c = m.config && Array.isArray(m.config.produits) ? m.config.produits : (GROUPE[m.groupe] || { produits: [] }).produits;
    return PRODUITS.map(p => p.k).filter(k => c.includes(k) || (m.lignes || []).some(l => l.produit === k));
  }
  /* produits à saisir pour un barème : ceux des marchés des clients choisis */
  const produitsRequis = (groupes, marches = []) => PRODUITS.map(p => p.k).filter(k => groupes.some(g => {
    const l = marches.filter(m => m.groupe === g);
    return l.length ? l.some(m => produitsMarche(m).includes(k)) : GROUPE[g] && GROUPE[g].produits.includes(k);
  }));
  /* le même barème, réduit à certains produits (documents d'un client) */
  const baremePour = (b, produits) => ({ ...b, prix: Object.fromEntries(Object.entries(b.prix).filter(([k]) => produits.includes(k))) });

  /* contrôle d'une saisie (mêmes règles que gt_mp_bareme_enregistrer en base) */
  function verifierBareme(b, marches = []) {
    const e = [], g = (b && b.groupes) || [], prix = (b && b.prix) || {};
    if (!b || !dateValide(b.date_application)) e.push('Date d\'application obligatoire.');
    if (!g.length || g.some(k => !GROUPE[k])) e.push('Choisissez au moins un groupe de marchés.');
    for (const p of PRODUITS) {
      const v = prix[p.k];
      if (v === null || v === undefined) { if (produitsRequis(g, marches).includes(p.k)) e.push(`${p.nom} : prix obligatoire.`); continue; }
      if (!num(v) || arr(v) !== v) e.push(`${p.nom} : nombre à deux décimales au plus.`);
      else if (v < PRIX.min || v > PRIX.max) e.push(`${p.nom} : entre ${format(PRIX.min, 0)} et ${format(PRIX.max, 0)} € HT par m³.`);
    }
    return e;
  }
  /* écarts de plus de 8 % avec le barème précédent -> [{ k, v }] */
  function ecarts(prix, precedent) {
    if (!precedent) return [];
    return PRODUITS.filter(p => num(prix[p.k]) && num(precedent[p.k])).map(p => ({ k: p.k, v: prix[p.k] / precedent[p.k] - 1 })).filter(x => Math.abs(x.v) > VARIATION_MAX);
  }

  /* ---------- prix d'un marché ----------
     gestes : { id de ligne: remise ajoutée au cas par cas, € HT par m³ } (Tisséo) */
  function calculer(marche, bareme, gestes = {}) {
    return marche.lignes.map(l => {
      const base = bareme && num(bareme.prix[l.produit]) ? bareme.prix[l.produit] : null;
      const remise = remiseTotale(l), geste = Math.max(0, +gestes[l.id] || 0);
      const net = base === null ? null : arr(base - remise - geste);
      return { ...l, bareme_ht: base, bareme_ttc: ttc(base), remise, geste, net_ht: net, net_ttc: ttc(net) };
    });
  }
  /* Colonnes de remise d'un tableau de prix -> [{ t (« \n » = retour à la ligne), v(ligne) }].
     Tisséo : les trois remises du BPU, affichées séparément (demande de la direction du 24/12/2026) ;
     la remise ajoutée au cas par cas n'a sa colonne que si elle est utilisée. Castres : une seule remise. */
  function colonnesRemise(lignes) {
    const c = lignes.some(l => l.site)
      ? [{ t: 'Remise\nfixe HT', v: l => l.remise_fixe || 0 }, { t: 'Remise\nsupplémentaire HT', v: l => l.remise_sup || 0 }, { t: 'Remise suppl.\nexceptionnelle HT', v: l => l.remise_exc || 0 }]
      : [{ t: 'Remise HT', v: l => l.remise }];
    if (lignes.some(l => l.geste)) c.push({ t: 'Remise\nen plus HT', v: l => l.geste });
    return c;
  }
  // colonne « Volume par commande » : seulement si au moins un site en a un
  const avecVolume = lignes => lignes.some(l => l.volume);
  function verifierLignes(lignes) {
    const e = [], ids = new Set();
    if (!(lignes || []).length) e.push('Il faut au moins une ligne de prix.');
    const sites = (lignes || []).some(l => l.site !== undefined && l.site !== null);
    (lignes || []).forEach(l => {
      if (ids.has(l.id)) e.push('Deux lignes portent le même identifiant.'); ids.add(l.id);
      if (sites && !String(l.site || '').trim()) e.push('Chaque ligne doit avoir un nom de site.');
      if (!PRODUIT[l.produit]) e.push('Produit inconnu.');
    });
    (lignes || []).filter(l => PRODUIT[l.produit]).forEach(l => ['remise_fixe', 'remise_sup', 'remise_exc'].forEach(k => {
      const v = l[k] ?? 0;
      if (!num(v) || v < 0 || v > REMISE_MAX || arr(v) !== v) e.push(`${l.site || PRODUIT[l.produit].nom} : remise entre 0 et ${format(REMISE_MAX, 0)} € HT par m³, deux décimales au plus.`);
    }));
    return [...new Set(e)];
  }

  /* ---------- réponse à une demande de cotation (Tisséo : remise en concurrence à chaque commande) ----------
     demande : { type: 'offre' | 'indisponible', numero, ligne: id, quantite (m³), livraison, limite: 'AAAA-MM-JJTHH:MM' (Paris), validite: 'HH:MM', geste, motif, message } */
  const heureLimite = m => heureJour(m && m.config && m.config.heure_limite) ? m.config.heure_limite : '11:00';
  const validite = m => heureJour(m && m.config && m.config.validite) ? m.config.validite : '12:00';
  const heureJour = h => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(h || ''));
  const dateHeureValide = x => { const [d, h, reste] = String(x || '').split('T'); return reste === undefined && dateValide(d) && heureJour(h); };
  const horodatage = t => `${t.jour}T${String(Math.floor(t.min / 60)).padStart(2, '0')}:${String(t.min % 60).padStart(2, '0')}`;
  const tropTard = (d, t) => d.limite <= horodatage(t);
  /* « 13 à 16 m³ » : rien à proposer ; « 36 m³ » : 36 */
  const volumeUnique = v => { const x = /^(\d+(?:,\d+)?)\s*m³$/.exec(String(v || '').trim()); return x ? +x[1].replace(',', '.') : null; };
  /* la seule ligne demandée, avec son prix net ; null si le site n'est pas au contrat */
  function ligneDemande(marche, bareme, d) {
    const l = marche.lignes.find(x => x.id === d.ligne);
    return l ? calculer({ lignes: [l] }, bareme, { [l.id]: d.geste || 0 })[0] : null;
  }
  function verifierDemande(marche, bareme, d, t) {
    const e = [], n = String(d.numero || '').trim(), l = ligneDemande(marche, bareme, d), offre = d.type === 'offre';
    if (!n || n.length > 60) e.push('Numéro de la demande obligatoire (60 caractères au plus).');
    if (!l) e.push('Choisissez le site demandé.');
    if (!num(d.quantite) || d.quantite <= 0 || d.quantite > 500 || arr(d.quantite, 3) !== d.quantite) e.push('Quantité : entre 0 et 500 m³.');
    if (!dateValide(d.livraison)) e.push('Date de livraison obligatoire.');
    else if (d.livraison < t.jour) e.push('La date de livraison est passée.');
    if (!dateHeureValide(d.limite)) e.push('Heure limite de réponse obligatoire.');
    if (!offre && d.type !== 'indisponible') e.push('Choisissez un prix ou une indisponibilité.');
    if (offre && !heureJour(d.validite)) e.push('Durée du prix ferme obligatoire.');
    else if (offre && dateHeureValide(d.limite) && d.validite < d.limite.slice(11)) e.push('Le prix doit rester ferme au moins jusqu\'à l\'heure limite.');
    if (offre && l && l.net_ht === null) e.push('Aucun barème applicable aujourd\'hui pour ce produit.');
    if (offre && !(d.geste === undefined || (num(d.geste) && d.geste >= 0 && d.geste <= REMISE_MAX && arr(d.geste) === d.geste))) e.push(`Remise en plus : entre 0 et ${format(REMISE_MAX, 0)} € HT par m³.`);
    else if (offre && l && l.net_ht !== null && l.net_ht <= 0) e.push('La remise dépasse le prix.');
    if (!offre && String(d.motif || '').trim().length < 5) e.push('Motif de l\'indisponibilité obligatoire.');
    if (String(d.motif || '').length > 500 || String(d.message || '').length > 1000) e.push('Texte trop long.');
    return e;
  }

  /* ---------- comparaison DGEC (interne) ----------
     releves : [{ releve_le, prix: { gazole, gnr, sp95, fod } }] en € TTC par m³ */
  const releveAu = (releves, jour) => [...(releves || [])].sort((a, b) => a.releve_le < b.releve_le ? 1 : -1).find(r => r.releve_le <= jour) || null;
  function comparer(ligne, releve) {
    const d = releve ? releve.prix[PRODUIT[ligne.produit].dgec] : null;
    const nous = ligne.net_ttc;
    if (!num(d) || !num(nous)) return { dgec: num(d) ? d : null, retenu: null, source: null, ecart: null };
    return { dgec: d, retenu: Math.min(nous, d), source: nous <= d ? 'hympyr' : 'dgec', ecart: arr(nous - d) };
  }

  /* ---------- calendrier des envois ---------- */
  const utc = iso => new Date(String(iso).slice(0, 10) + 'T12:00:00Z');
  const dateValide = iso => /^\d{4}-\d{2}-\d{2}$/.test(String(iso || '')) && !isNaN(utc(iso)) && utc(iso).toISOString().slice(0, 10) === iso;
  const lundiDe = iso => { const d = utc(iso); d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7); return d.toISOString().slice(0, 10); };
  const estLundi = iso => utc(iso).getUTCDay() === 1;
  const estOuvre = iso => { const j = utc(iso).getUTCDay(); return j >= 1 && j <= 5; };
  const estJourFixe = iso => JOURS_FIXES.includes(String(iso).slice(5, 10));
  const minutes = h => { const [a, b] = String(h).split(':'); return +a * 60 + +b; };
  const heureValide = h => /^(0[7-9]|1[0-2]):(00|15|30|45)$/.test(String(h || '')) && h <= '12:00';
  const heureFr = h => { const [a, b] = String(h || HEURE_DEFAUT).split(':'); return `${+a} h${b === '00' ? '' : ' ' + b}`; };
  /* Barème à envoyer aujourd'hui, ou null avec le motif. Deux cas, dans cet ordre :
       - 30 juin et 31 décembre : seulement un barème daté de ce jour précis (samedi et dimanche compris) ;
       - semaine : le dernier barème daté de la semaine en cours (le lundi, ou dès qu'il est saisi si on a pris du retard). */
  function aEnvoyer(marche, baremes, t) {
    const c = marche.config || {};
    if (marche.mode !== 'auto') return { bareme: null, motif: 'suspendu' };
    if (!marche.valide_le) return { bareme: null, motif: 'non_valide' };
    if (marche.debut > t.jour || (marche.fin && marche.fin < t.jour)) return { bareme: null, motif: 'hors_contrat' };
    if (t.min < minutes(heureValide(c.heure) ? c.heure : HEURE_DEFAUT)) return { bareme: null, motif: 'attente' };
    if (frequence(marche) === 'demande') return { bareme: null, motif: 'a_la_demande' };
    const b = baremeAu(baremes, marche.groupe, t.jour);
    if (c.jours_fixes && estJourFixe(t.jour)) {
      if (b && b.date_application === t.jour) return { bareme: b, periode: 'jour-' + t.jour };
    }
    if (!estOuvre(t.jour)) return { bareme: null, motif: 'pas_aujourd_hui' };
    if (frequence(marche) === 'journaliere') return b && b.date_application === t.jour ? { bareme: b, periode: 'jour-' + t.jour } : { bareme: null, motif: 'bareme_absent' };
    if (!b || b.date_application < lundiDe(t.jour)) return { bareme: null, motif: 'bareme_absent' };
    return { bareme: b, periode: 'semaine-' + lundiDe(t.jour) };
  }
  function maintenantParis(d = new Date()) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map(x => [x.type, x.value]));
    return { jour: `${p.year}-${p.month}-${p.day}`, min: +p.hour * 60 + +p.minute };
  }

  /* ---------- textes ---------- */
  function format(x, dec = 2) {
    if (!num(x)) return '—';
    const [e, d] = Math.abs(arr(x, dec)).toFixed(dec).split('.');
    return (x < 0 ? '-' : '') + e.replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + (d ? ',' + d : '');
  }
  const quantite = q => String(arr(q, 3)).replace('.', ',');
  const dateFr = iso => iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '';
  const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  const jourFr = iso => iso ? `${JOURS[utc(iso).getUTCDay()]} ${dateFr(iso)}` : '';
  const nomLigne = l => l.site ? `${l.site} · ${PRODUIT[l.produit].nom}` : PRODUIT[l.produit].nom;
  const nomFichier = (marche, b) => marche ? `tarifs_${marche.slug}_${b.date_application}.pdf` : `bareme_public_hympyr_${b.date_application}.pdf`;

  return { TVA, PRODUITS, PRODUIT, GROUPES, GROUPE, FREQUENCES, frequence, produitsMarche, baremePour, PRIX, REMISE_MAX, VARIATION_MAX, HEURE_DEFAUT, num, arr, ttc, remiseTotale, trier, baremeAu, baremeAvant, remplace,
    produitsRequis, verifierBareme, ecarts, calculer, verifierLignes, colonnesRemise, avecVolume, releveAu, comparer, dateValide, lundiDe, estLundi, estOuvre, estJourFixe, minutes, heureValide,
    heureFr, heureLimite, validite, heureJour, horodatage, tropTard, volumeUnique, ligneDemande, verifierDemande, aEnvoyer, maintenantParis, format, quantite, dateFr, jourFr, nomLigne, nomFichier };
});
