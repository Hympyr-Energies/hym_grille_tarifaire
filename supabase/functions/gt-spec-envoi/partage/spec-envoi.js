/* =====================================================================
   Grilles spécifiques · envoi automatique (demande de Quentin du 11/12/2026 : mêmes réglages que les grilles
   personnalisées : Suspendu / Automatique, fréquence, heure des Réglages, garde-fou, rappel).
   Module pur (UMD) : la page (Paramètres, cartes, Archives) et la fonction Edge gt-spec-envoi (passage planifié),
   copie dans supabase/functions/gt-spec-envoi/partage/, vérifiée par tests/spec.test.mjs.

   config.envoi = { mode: 'arret' | 'auto', frequence: 'journaliere' | 'hebdo' | 'mensuelle' }
     - Suspendu (défaut) : rien ne part tout seul ; « Envoyer au client » reste disponible.
     - Automatique : chaque jour ouvré, à partir de l'heure des Réglages (10 h par défaut, heure de Paris), la DERNIÈRE
       cotation enregistrée de la période part au client si aucune cotation de cette période n'est déjà partie
       (à la main ou automatiquement). Les prix sont saisis à la main : sans cotation enregistrée, rien ne part.
       Période : le jour (journalière), la semaine du lundi au dimanche (hebdo), le mois (mensuelle ; Tarn : mois coté ;
       la cotation du mois suivant, faite à l'avance, part aussi dès qu'elle est enregistrée).
     - Rappel « cotation du jour à enregistrer » : rappel paramétrable de l'écran Rappels (gt-rappels, SQL 55, 14/12/2026) ;
       RAPPEL_AVANT n'est plus utilisé par l'envoi.
     - Garde-fou : si un prix repère varie de plus de 8 % par rapport à la dernière cotation de la période précédente,
       rien ne part chez le client ; l'équipe (copies) reçoit l'e-mail « [À VÉRIFIER] » et l'envoie depuis l'outil.
   ===================================================================== */
(function (racine, fabrique) {
  const api = fabrique();
  if (typeof module === 'object' && module.exports) module.exports = api; else racine.GT_SPEC_ENVOI = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const MODES = [
    { k: 'arret', nom: 'Suspendu', aide: 'Rien ne part tout seul. « Envoyer au client » reste disponible.' },
    { k: 'auto', nom: 'Automatique', aide: 'La cotation enregistrée part au client à l\'heure d\'envoi, une fois par période.' },
  ];
  const FREQUENCES = [
    { k: 'journaliere', nom: 'Journalière', court: 'Journalière', aide: 'Chaque jour ouvré : la cotation du jour.' },
    { k: 'hebdo', nom: 'Hebdomadaire', court: 'Hebdo', aide: 'Une fois par semaine : la cotation de la semaine, dès qu\'elle est enregistrée.' },
    { k: 'mensuelle', nom: 'Mensuelle', court: 'Mensuelle', aide: 'Une fois par mois : la cotation du mois, dès qu\'elle est enregistrée.' },
  ];
  // fréquence naturelle de chaque modèle : Tarn = grille mensuelle, CCJ = cotation journalière, Colas = tarif journalier
  const FREQ_MODELE = { tarn: 'mensuelle', ccj: 'journaliere', colas: 'journaliere' };
  const VARIATION_MAX = 0.08;
  const RAPPEL_AVANT = 30; // minutes
  const TENTATIVES_MAX = 3;

  const mode = g => ((g && g.config && g.config.envoi && g.config.envoi.mode) === 'auto' ? 'auto' : 'arret');
  const frequence = g => {
    const f = g && g.config && g.config.envoi && g.config.envoi.frequence;
    return FREQUENCES.some(x => x.k === f) ? f : (FREQ_MODELE[g && g.modele] || 'journaliere');
  };

  const d10 = iso => String(iso || '').slice(0, 10);
  const lundiDe = iso => { const d = new Date(d10(iso) + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7); return d.toISOString().slice(0, 10); };
  const estOuvre = iso => { const j = new Date(d10(iso) + 'T12:00:00Z').getUTCDay(); return j >= 1 && j <= 5; };
  const minutes = h => { const [a, b] = String(h).split(':'); return +a * 60 + +b; };
  /* Date et heure de Paris (l'envoi automatique tourne en UTC) -> { jour: '2026-12-08', hm: '09:35', min: 575 } */
  function maintenantParis(d = new Date()) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map(x => [x.type, x.value]));
    const hm = `${p.hour}:${p.minute}`;
    return { jour: `${p.year}-${p.month}-${p.day}`, hm, min: minutes(hm) };
  }

  /* période d'un jour : '2026-12-10' (journalière), '2026-12-07' = lundi (hebdo), '2026-12' (mensuelle) */
  const moisSuivant = m => { const [a, b] = String(m).split('-').map(Number); return b === 12 ? `${a + 1}-01` : `${a}-${String(b + 1).padStart(2, '0')}`; };
  const periodeDuJour = (freq, jour) => freq === 'mensuelle' ? d10(jour).slice(0, 7) : freq === 'hebdo' ? lundiDe(jour) : d10(jour);
  /* période d'une cotation ; Tarn en mensuelle : le mois coté (saisie.mois), pas le jour de remise */
  const periodeDe = (g, cot) => {
    const f = frequence(g), s = (cot && cot.saisie) || {};
    if (f === 'mensuelle' && g.modele === 'tarn' && /^\d{4}-\d{2}$/.test(s.mois || '')) return s.mois;
    return periodeDuJour(f, cot && cot.jour);
  };
  const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  const dateFr = iso => { const x = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); return x ? `${x[3]}/${x[2]}/${x[1]}` : ''; };
  const libellePeriode = (freq, p) => {
    if (freq === 'mensuelle') { const x = /^(\d{4})-(\d{2})/.exec(p || ''); return x ? `${MOIS[+x[2] - 1]} ${x[1]}` : ''; }
    if (freq === 'hebdo') return `semaine du ${dateFr(p)}`;
    return dateFr(p);
  };

  const num = v => typeof v === 'number' && isFinite(v);
  /* prix repères d'une cotation (résultat du calcul), pour le garde-fou :
     Tarn : prix de base de chaque produit (1re tranche) ; CCJ : prix net de chaque colonne ; Colas : site de référence. */
  function reperes(modele, res) {
    const r = {};
    if (!res) return r;
    if (modele === 'tarn') for (const [k, l] of Object.entries(res.maitre || {})) { if (Array.isArray(l) && num(l[0])) r[k] = l[0]; }
    else if (modele === 'ccj') for (const c of res.colonnes || []) { if (num(c.PN)) r[c.id] = c.PN; }
    else for (const k of ['ref_gazole', 'ref_gnr']) if (num(res[k])) r[k] = res[k];
    return r;
  }
  /* plus forte variation relative (signée) entre deux jeux de repères, null si rien à comparer */
  function variation(a, b) {
    let v = null;
    for (const k of Object.keys(a || {})) {
      if (!num(a[k]) || !b || !num(b[k]) || b[k] === 0) continue;
      const x = (a[k] - b[k]) / Math.abs(b[k]);
      if (v === null || Math.abs(x) > Math.abs(v)) v = x;
    }
    return v;
  }
  const horsNorme = v => v !== null && Math.abs(v) > VARIATION_MAX;

  return { MODES, FREQUENCES, FREQ_MODELE, VARIATION_MAX, RAPPEL_AVANT, TENTATIVES_MAX, mode, frequence, lundiDe, estOuvre, minutes, maintenantParis,
    periodeDuJour, periodeDe, moisSuivant, libellePeriode, reperes, variation, horsNorme };
});
