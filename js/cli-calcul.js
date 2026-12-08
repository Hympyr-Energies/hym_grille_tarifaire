/* =====================================================================
   Grilles clients (Sablières Malet, NGE…) · moteur de calcul
   Fichier pur (aucun accès au DOM ni au réseau), partagé par :
     - la page (onglet « Grilles clients » : aperçu, PDF) ;
     - la fonction Edge gt-clients-envoi (PDF et e-mail automatiques après chaque barème DIREM) ;
     - les tests (node --test).

   Une grille client = des sections (ex. « Chantiers BAB », « Dépotage cuve »), chacune avec :
     - des colonnes produit (ex. GNR, GNR additivé), chacune avec sa base de calcul (PGNRD, PGOD, PFODD) et son produit
       (couleur du prix : GNR TP orange, GNR TP Esso Motor Plus marron foncé, FOD rouge, gazole jaune) ;
     - des paliers de quantité (lignes) ; chaque case = ajout en € HT par m³ sur la base de sa colonne.
   Prix en € HT par m³ = base HT en € par m³ + ajout (arrondi au centime). Une case vide = « sur demande ».
   Base HT = barème DIREM TTC ÷ (1 + TVA), 5 décimales par litre, × 1 000 (même règle que la grille chantiers).
   Le « PRGNR » des offres clients est le barème GNR HT (PGNRD) : 1 406,50 € en semaine 49 (vérifié le 07/12/2026).
   ===================================================================== */
(function (racine, fabrique) {
  const api = fabrique();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else racine.GT_CLI = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const BASES = [
    { k: 'PGNRD', bareme: 'gnr', nom: 'Barème GNR' },
    { k: 'PGOD', bareme: 'gazole', nom: 'Barème gazole routier' },
    { k: 'PFODD', bareme: 'fod', nom: 'Barème fioul domestique' }
  ];
  const BASE = Object.fromEntries(BASES.map(b => [b.k, b]));
  const PRODUITS = [{ k: 'gnr', nom: 'GNR TP' }, { k: 'gnr_plus', nom: 'GNR TP Esso Motor Plus' }, { k: 'fod', nom: 'FOD' }, { k: 'gazole', nom: 'Gazole' }];
  const PRODUIT = Object.fromEntries(PRODUITS.map(p => [p.k, p]));
  const COULEUR_PRODUIT = { gnr: { fond: '#E07A12', texte: '#1C1206' }, gnr_plus: { fond: '#5C3A1E', texte: '#FFFFFF' }, fod: { fond: '#C62828', texte: '#FFFFFF' }, gazole: { fond: '#E3B505', texte: '#1C1806' } };
  const MODES = [
    { k: 'arret', nom: 'Suspendu', aide: 'Aucun envoi automatique (mode par défaut).' },
    { k: 'auto', nom: 'Automatique', aide: 'Après chaque barème, l\'e-mail part au client, avec les collaborateurs en copie cachée (Cci).' }
  ];
  /* Garde-fou : au-delà de cette variation du barème GNR d'une semaine à l'autre, l'envoi automatique au client
     est bloqué et l'équipe reçoit l'e-mail pour vérification (envoi au client ensuite depuis l'outil). */
  const VARIATION_MAX = 0.08;
  const ADBLUE_MAX = 5; // € HT par litre, au-delà = erreur de saisie
  // fichiers joints à l'e-mail (config.formats) ; vide ou absent = PDF + Excel
  const FORMATS = [{ k: 'pdf', nom: 'PDF', phrase: 'en PDF' }, { k: 'xlsx', nom: 'Excel', phrase: 'en fichier Excel' }, { k: 'csv', nom: 'CSV', phrase: 'en fichier CSV' }];
  const FORMATS_DEFAUT = ['pdf', 'xlsx'];
  const formats = config => { const f = Array.isArray(config && config.formats) ? FORMATS.map(x => x.k).filter(k => config.formats.includes(k)) : []; return f.length ? f : [...FORMATS_DEFAUT]; };
  /** « en pièce jointe, en PDF » / « en pièces jointes, en PDF et en fichier Excel » */
  const phrasePieces = config => {
    const l = formats(config).map(k => FORMATS.find(x => x.k === k).phrase);
    return `en pièce${l.length > 1 ? 's jointes' : ' jointe'}, ${l.length > 1 ? l.slice(0, -1).join(', ') + ' et ' + l[l.length - 1] : l[0]}`;
  };
  const LIMITES = { sections: 6, colonnes: 4, lignes: 12, mentions: 8, destinataires: 10, copies: 10 };

  const arr = (x, d = 2) => { const p = 10 ** d; return Math.round((x + Math.sign(x) * Number.EPSILON * p) * p) / p; };
  const baseM3 = (ttc, tva = 20) => arr(arr(+ttc / (1 + tva / 100), 5) * 1000, 2);
  function bases(ttc, tva = 20) {
    const o = {};
    BASES.forEach(b => {
      const v = ttc && ttc[b.bareme] !== undefined && ttc[b.bareme] !== null && ttc[b.bareme] !== '' ? +ttc[b.bareme] : NaN;
      o[b.k] = Number.isFinite(v) && v > 0 ? baseM3(v, tva) : null;
    });
    return o;
  }

  const estMail = m => /^[^@\s,;<>"']+@[^@\s,;<>"']+\.[a-z]{2,}$/i.test(String(m || ''));
  const estInterne = m => /^[^@\s,;<>"']+@hympyr\.fr$/i.test(String(m || ''));
  const nettoyerListe = l => [...new Set((Array.isArray(l) ? l : String(l || '').split(/[\s,;]+/)).map(m => String(m).trim().toLowerCase()).filter(Boolean))];

  /* Contrôle d'une grille client (mêmes règles que gt_cli_verifier en base). -> liste de messages, vide si tout va bien */
  function verifier(g) {
    const e = [];
    if (!g || typeof g !== 'object') return ['Grille absente.'];
    if (!String(g.nom || '').trim()) e.push('Le nom du client est obligatoire.');
    const c = g.config || {};
    const S = Array.isArray(c.sections) ? c.sections : [];
    if (!S.length) e.push('Ajoutez au moins une section.');
    if (S.length > LIMITES.sections) e.push(`${LIMITES.sections} sections au plus.`);
    S.forEach((s, i) => {
      const n = `Section ${i + 1}`;
      if (!String(s.titre || '').trim()) e.push(`${n} : titre obligatoire.`);
      const C = Array.isArray(s.colonnes) ? s.colonnes : [];
      if (!C.length || C.length > LIMITES.colonnes) e.push(`${n} : de 1 à ${LIMITES.colonnes} colonnes produit.`);
      C.forEach(k => {
        if (!BASE[k.base]) e.push(`${n} : base de calcul inconnue (${k.base}).`);
        if (!PRODUIT[k.produit]) e.push(`${n} : produit inconnu (${k.produit}).`);
        if (!String(k.libelle || '').trim()) e.push(`${n} : chaque colonne a un libellé.`);
      });
      const L = Array.isArray(s.lignes) ? s.lignes : [];
      if (!L.length || L.length > LIMITES.lignes) e.push(`${n} : de 1 à ${LIMITES.lignes} paliers.`);
      L.forEach(l => {
        if (!String(l.palier || '').trim()) e.push(`${n} : chaque palier a un libellé.`);
        C.forEach(k => {
          const a = l.ajouts ? l.ajouts[k.id] : null;
          if (a !== null && a !== undefined && a !== '' && (!Number.isFinite(+a) || Math.abs(+a) > 1000)) e.push(`${n}, ${l.palier} : ajout invalide (entre −1 000 et +1 000 € par m³).`);
        });
      });
    });
    if ((c.mentions || []).length > LIMITES.mentions) e.push(`${LIMITES.mentions} mentions au plus.`);
    const d = nettoyerListe(g.destinataires), cp = nettoyerListe(g.copies);
    if (d.length > LIMITES.destinataires) e.push(`${LIMITES.destinataires} destinataires au plus.`);
    d.filter(m => !estMail(m)).forEach(m => e.push(`Adresse client invalide : ${m}.`));
    if (cp.length > LIMITES.copies) e.push(`${LIMITES.copies} copies au plus.`);
    cp.filter(m => !estInterne(m)).forEach(m => e.push(`Copie interne : adresse @hympyr.fr uniquement (${m}).`));
    const ad = c.adblue && c.adblue.prix;
    if (ad !== null && ad !== undefined && ad !== '' && (!Number.isFinite(+ad) || +ad < 0 || +ad > ADBLUE_MAX)) e.push(`Prix AdBlue invalide (entre 0 et ${ADBLUE_MAX} € HT par litre).`);
    if (g.mode === 'auto' && !d.length) e.push('Mode automatique : au moins un destinataire client.');
    if (g.mode && !MODES.some(m => m.k === g.mode)) e.push('Mode d\'envoi inconnu.');
    if (Array.isArray(c.formats) && c.formats.length && !c.formats.every(k => FORMATS.some(x => x.k === k))) e.push('Format de fichier inconnu.');
    if (Array.isArray(c.formats) && !c.formats.length) e.push('Choisissez au moins un format de fichier (PDF, Excel ou CSV).');
    return e;
  }

  /* Prix de chaque case. ttc = { gnr, gazole, fod } en € TTC par litre. */
  function calculer(config, ttc, tva = 20) {
    const b = bases(ttc, tva);
    return {
      bases: b,
      sections: (config.sections || []).map(s => ({
        id: s.id, titre: s.titre, sous_titre: s.sous_titre || '',
        colonnes: s.colonnes.map(k => ({ ...k })),
        lignes: s.lignes.map(l => ({
          id: l.id, palier: l.palier,
          prix: Object.fromEntries(s.colonnes.map(k => {
            const a = l.ajouts ? l.ajouts[k.id] : null;
            const vide = a === null || a === undefined || a === '';
            return [k.id, vide || b[k.base] === null ? null : arr(b[k.base] + +a, 2)];
          }))
        }))
      }))
    };
  }

  /* Variation du barème GNR (relative) entre deux relevés ; null sans référence */
  function variationGnr(ttc, precedent) {
    const a = precedent && precedent.gnr !== undefined ? +precedent.gnr : NaN, n = +(ttc && ttc.gnr);
    return Number.isFinite(a) && a > 0 && Number.isFinite(n) ? (n - a) / a : null;
  }
  const horsNorme = (ttc, precedent) => { const v = variationGnr(ttc, precedent); return v !== null && Math.abs(v) > VARIATION_MAX; };

  /* Conditions affichées sous la grille : celles saisies, puis la ligne AdBlue (prix au litre modifiable). */
  function mentions(config) {
    const m = ((config && config.mentions) || []).map(x => String(x).trim()).filter(Boolean);
    const a = config && config.adblue, p = a ? a.prix : null;
    if (p !== null && p !== undefined && p !== '' && Number.isFinite(+p)) {
      const cond = String(a.condition || '').trim();
      m.push(`AdBlue vrac${cond ? ' ' + cond : ''} : ${format(+p, 3)} € HT / litre.`);
    }
    return m;
  }

  /* Description lisible d'une case : « PGNRD + 60 € » */
  const decrire = (k, a) => (a === null || a === undefined || a === '') ? 'sur demande' : k.base + (+a ? ` ${+a > 0 ? '+' : '−'} ${format(Math.abs(+a))} €` : '');

  function format(x, dec = 2) {
    if (x === null || x === undefined || !Number.isFinite(+x)) return '—';
    const n = arr(Math.abs(+x), dec).toFixed(dec), [e, d] = n.split('.');
    return (+x < 0 && +n !== 0 ? '-' : '') + e.replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + (d ? ',' + d : '');
  }
  const signe = (x, dec = 2) => (x > 0 ? '+' : x < 0 ? '−' : '') + format(Math.abs(x), dec);
  const dateFr = iso => { if (!iso) return ''; const [a, m, j] = String(iso).slice(0, 10).split('-'); return `${j}/${m}/${a}`; };
  function semaineIso(iso) {
    const d = new Date(String(iso).slice(0, 10) + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + 3 - ((d.getUTCDay() + 6) % 7));
    const annee = d.getUTCFullYear(), j1 = new Date(Date.UTC(annee, 0, 4));
    return { annee, semaine: 1 + Math.round(((d - j1) / 864e5 - 3 + ((j1.getUTCDay() + 6) % 7)) / 7) };
  }
  const ajouterJours = (iso, n) => { const d = new Date(String(iso).slice(0, 10) + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  /* Période de validité des tarifs : du lundi de publication du barème au vendredi
     (semaine 50 : du 07/12 au 11/12, décision de Quentin du 07/12/2026). */
  const periode = lundi => ({ debut: String(lundi).slice(0, 10), fin: ajouterJours(lundi, 4) });
  const nomFichier = (g, lundi) => { const { semaine, annee } = semaineIso(lundi); return `tarifs_${String(g.slug || 'client').replace(/[^a-z0-9-]/gi, '')}_S${String(semaine).padStart(2, '0')}_${annee}.pdf`; };
  const nouvelId = (pref, existants) => { let i = 1; const s = new Set(existants); while (s.has(pref + i)) i++; return pref + i; };

  /* Grilles de départ (message de Quentin du 07/12/2026, fichiers « sablière Malet 30.11.2026 » et
     « Prix Chantier NGE 30.11.2026 »). Le SQL 36 les crée en base ; ces copies servent aux tests et à l'aperçu. */
  const K1 = (libelle, produit = 'gnr') => ({ id: 'k1', libelle, base: 'PGNRD', produit });
  const K2 = (libelle, produit = 'gnr') => ({ id: 'k2', libelle, base: 'PGNRD', produit });
  const PAL = ['< 500 L', '500 à 1 499 L', '1 500 à 4 999 L', '5 000 L et plus'];
  const lignes = (paliers, a1, a2) => paliers.map((p, i) => ({ id: 'l' + (i + 1), palier: p, ajouts: a2 ? { k1: a1[i], k2: a2[i] } : { k1: a1[i] } }));
  const MENTION_DEPLACEMENT = 'Frais de déplacement : 50 € HT pour toute livraison inférieure à 200 litres.';
  const MODELES = {
    malet: {
      nom: 'Sablières Malet', slug: 'malet',
      config: {
        titre: 'Offre Sablières Malet',
        sections: [
          { id: 's1', titre: 'Chantiers BAB', sous_titre: 'Livraison bord à bord · chantiers 31, 81, 82, 65, 09', colonnes: [K1('GNR')], lignes: lignes(PAL, [60, 0, -15, -20]) },
          { id: 's2', titre: 'Dépotage cuve', sous_titre: 'Livraison en cuve', colonnes: [K1('GNR')],
            lignes: lignes(['< 1 500 L', '1 500 à 2 499 L', '2 500 à 4 999 L', '5 000 à 9 999 L', '10 000 à 15 000 L'], [-15, -20, -25, -50, -80]) }
        ],
        mentions: [MENTION_DEPLACEMENT, 'Au-delà de 15 000 litres : cotation spot sur demande (appro@hympyr.fr, 05 61 70 03 27).'],
        adblue: { prix: 0.495, condition: 'à partir de 600 litres' }
      },
      destinataires: ['franck.seguela@carrieres-malet.fr']
    },
    nge: {
      nom: 'NGE', slug: 'nge',
      config: {
        titre: 'Tarifs hebdomadaires NGE',
        sections: [
          { id: 's1', titre: 'Chantiers BAB NGE 31 · 81 · 82', sous_titre: 'Livraison bord à bord', colonnes: [K1('GNR'), K2('GNR additivé')], lignes: lignes(PAL, [60, 0, -15, -20], [80, 20, 5, 0]) },
          { id: 's2', titre: 'Chantiers BAB NGE 11 · 09 · 65', sous_titre: 'Livraison bord à bord', colonnes: [K1('GNR'), K2('GNR additivé')], lignes: lignes(PAL, [80, 20, 5, 0], [100, 40, 25, 20]) }
        ],
        mentions: [MENTION_DEPLACEMENT, 'Livraisons en cuve : cotation spot sur demande (appro@hympyr.fr, 05 61 70 03 27).'],
        adblue: { prix: 0.47, condition: '' }
      },
      destinataires: ['pamartinod@nge.fr', 'lrotsaert@nge.fr']
    }
  };
  const COPIES_DEFAUT = ['romain.b@hympyr.fr', 'marie.c@hympyr.fr', 'andrea.d@hympyr.fr'];
  // destinataires du bouton « Envoyer un essai » (jamais le client)
  const ESSAI_A = ['quentin.d@hympyr.fr', 'andrea.d@hympyr.fr'];

  return {
    BASES, BASE, PRODUITS, PRODUIT, COULEUR_PRODUIT, FORMATS, FORMATS_DEFAUT, formats, phrasePieces, MODES, VARIATION_MAX, LIMITES, ADBLUE_MAX, MODELES, COPIES_DEFAUT, ESSAI_A,
    arr, baseM3, bases, verifier, calculer, mentions, variationGnr, horsNorme, decrire, format, signe, dateFr, semaineIso,
    ajouterJours, periode, nomFichier, nouvelId, estMail, estInterne, nettoyerListe
  };
});
