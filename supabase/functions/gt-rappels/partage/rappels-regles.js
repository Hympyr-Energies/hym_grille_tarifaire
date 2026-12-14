/* =====================================================================
   Grille tarifaire · rappels par e-mail (demande de Quentin du 14/12/2026)
   Un administrateur programme des rappels envoyés depuis appro@hympyr.fr vers des boîtes @hympyr.fr :
   nature (nom + note), récurrence, heure, et déclencheur conditionnel choisi dans une liste courte.
   Volontairement PAS de moteur de règles : six déclencheurs utiles, chacun vérifié par la fonction Edge gt-rappels.

   Module pur (UMD) : la page (écran Rappels) et la fonction Edge gt-rappels (copie dans
   supabase/functions/gt-rappels/partage/, vérifiée par tests/rappels.test.mjs).

   Un rappel (table gt_rappels, SQL 55) :
     { nom, note, declencheur, grilles (null = toutes), recurrence 'ouvres'|'tous'|'jours'|'mois', jours [1..7],
       jour_mois 1..28, heure 'HH:MM', destinataires [@hympyr.fr], actif }
   Passage : la fonction tourne tous les quarts d'heure. Un rappel est « dû » le jour prévu, entre son heure et
   2 heures après ; il est vérifié UNE fois par échéance (jour, ou mois pour la récurrence mensuelle) :
   condition remplie -> e-mail ; sinon rien, et c'est noté dans le journal (gt_rappels_passages).
   Remplace les deux rappels codés en dur (prix du jour des personnalisées, cotation du jour des spécifiques).
   ===================================================================== */
(function (racine, fabrique) {
  const api = fabrique();
  if (typeof module === 'object' && module.exports) module.exports = api; else racine.GT_RAPPELS = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const OUTIL = 'https://hympyr-energies.github.io/hym_grille_tarifaire/';

  // grilles : quelles grilles le déclencheur regarde ('jour' = journalières, 'hebdo' = hebdomadaires), null = aucune
  const DECLENCHEURS = [
    { k: 'jour_non_envoye', nom: 'Grilles journalières non envoyées', grilles: 'jour', route: 'grilles/specifiques',
      aide: 'Part si une grille journalière n\'est pas encore partie chez le client aujourd\'hui (bouton « Envoyer au client » ou envoi automatique).' },
    { k: 'saisie_jour', nom: 'Prix du jour non saisi', grilles: 'jour', route: 'grilles/pro-specifiques',
      aide: 'Part si, pour une grille journalière, le prix du jour (grilles personnalisées) ou la cotation du jour (grilles spécifiques) n\'est pas encore enregistré.' },
    { k: 'hebdo_non_envoye', nom: 'Grilles hebdomadaires non envoyées', grilles: 'hebdo', route: 'grilles/pro-specifiques',
      aide: 'Part si une grille hebdomadaire n\'est pas partie chez le client : dernier barème DIREM pour les personnalisées, semaine en cours pour les spécifiques.' },
    { k: 'interne_absente', nom: 'Grille interne du jour absente', grilles: null, route: 'grilles/produits',
      aide: 'Part si aucune grille interne (fioul et GNR) n\'a été enregistrée pour aujourd\'hui.' },
    { k: 'envoi_echec', nom: 'Envoi en échec', grilles: null, route: 'archives/pro-specifiques',
      aide: 'Part si un e-mail de l\'outil (grille interne, personnalisée ou spécifique) a échoué depuis le passage précédent de ce rappel.' },
    { k: 'toujours', nom: 'Sans condition', grilles: null, route: 'grilles/produits',
      aide: 'Part à chaque échéance, sans rien vérifier : un pense-bête.' }
  ];
  const DECL = Object.fromEntries(DECLENCHEURS.map(d => [d.k, d]));
  const RECURRENCES = [
    { k: 'ouvres', nom: 'Jours ouvrés' },
    { k: 'tous', nom: 'Tous les jours' },
    { k: 'jours', nom: 'Jours choisis' },
    { k: 'mois', nom: 'Chaque mois' }
  ];
  const JOURS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche']; // ISO : 1 = lundi
  // quarts d'heure de 6 h à 20 h (heure de Paris) : le passage planifié couvre cette plage hiver comme été
  const HEURES = [];
  for (let m = 6 * 60; m <= 20 * 60; m += 15) HEURES.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
  const FENETRE = 120;   // minutes après l'heure pendant lesquelles un rappel en retard part encore
  const LIMITES = { nom: 80, note: 500, destinataires: 10 };
  const INTERNE = /^[^@\s,;<>"']+@hympyr\.fr$/i;

  const minutes = h => { const [a, b] = String(h).split(':'); return +a * 60 + +b; };
  const heureFr = h => { const [a, b] = String(h || '').split(':'); return b === '00' ? `${+a} h` : `${+a} h ${b}`; };
  const heureValide = h => HEURES.includes(h);
  const d10 = iso => String(iso || '').slice(0, 10);
  const jourIso = iso => { const j = new Date(d10(iso) + 'T12:00:00Z').getUTCDay(); return j === 0 ? 7 : j; };
  const estOuvre = iso => jourIso(iso) <= 5;
  const dateFr = iso => { const x = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); return x ? `${x[3]}/${x[2]}/${x[1]}` : ''; };
  const lundiDe = iso => { const d = new Date(d10(iso) + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7); return d.toISOString().slice(0, 10); };
  /* date et heure de Paris (le passage planifié tourne en UTC) */
  function maintenantParis(d = new Date()) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map(x => [x.type, x.value]));
    const hm = `${p.hour}:${p.minute}`;
    return { jour: `${p.year}-${p.month}-${p.day}`, hm, min: minutes(hm) };
  }
  const nettoyerListe = t => [...new Set(String(t || '').split(/[\s,;]+/).map(m => m.trim().toLowerCase()).filter(Boolean))];

  /* fréquence d'une grille personnalisée (gt_clients.config) et d'une grille spécifique (gt_spec), comme l'envoi */
  const frequenceCli = config => (config && config.frequence === 'journaliere' ? 'journaliere' : 'hebdo');
  const FREQ_MODELE = { tarn: 'mensuelle', ccj: 'journaliere', colas: 'journaliere' };
  const frequenceSpec = g => {
    const f = g && g.config && g.config.envoi && g.config.envoi.frequence;
    return ['journaliere', 'hebdo', 'mensuelle'].includes(f) ? f : (FREQ_MODELE[g && g.modele] || 'journaliere');
  };
  /* grilles que le déclencheur peut regarder : [{ cle: 'cli:1' | 'spec:2', nom, famille }] */
  function grillesPossibles(declencheur, clients, specs) {
    const d = DECL[declencheur]; if (!d || !d.grilles) return [];
    const f = d.grilles === 'jour' ? 'journaliere' : 'hebdo';
    return [
      ...(clients || []).filter(c => c.actif !== false && frequenceCli(c.config) === f).map(c => ({ cle: 'cli:' + c.id, nom: c.nom, famille: 'Personnalisée' })),
      ...(specs || []).filter(g => frequenceSpec(g) === f).map(g => ({ cle: 'spec:' + g.id, nom: g.nom, famille: 'Spécifique' }))
    ];
  }
  const concerne = (r, cle) => !Array.isArray(r.grilles) || !r.grilles.length || r.grilles.includes(cle);

  /* échéance du rappel à l'instant t (maintenantParis) : clé de période ('2026-12-14', ou '2026-12' en mensuel), sinon null */
  function echeance(r, t) {
    if (!r || !r.actif || !heureValide(r.heure)) return null;
    const h = minutes(r.heure);
    if (t.min < h || t.min >= h + FENETRE) return null;
    const j = jourIso(t.jour);
    if (r.recurrence === 'ouvres') return j <= 5 ? t.jour : null;
    if (r.recurrence === 'tous') return t.jour;
    if (r.recurrence === 'jours') return (r.jours || []).map(Number).includes(j) ? t.jour : null;
    // mensuel : le jour choisi, ou le premier jour ouvré qui suit (une seule fois par mois, garanti par le journal)
    if (r.recurrence === 'mois') return j <= 5 && +t.jour.slice(8, 10) >= +r.jour_mois ? t.jour.slice(0, 7) : null;
    return null;
  }

  function libelleRecurrence(r) {
    const a = ` à ${heureFr(r.heure)}`;
    if (r.recurrence === 'ouvres') return 'Jours ouvrés' + a;
    if (r.recurrence === 'tous') return 'Tous les jours' + a;
    if (r.recurrence === 'jours') {
      const l = [...new Set((r.jours || []).map(Number))].sort().map(n => JOURS[n - 1]).filter(Boolean);
      return (l.length ? l.map((x, i) => i ? x.toLowerCase() : x).join(', ') : 'Aucun jour') + a;
    }
    if (r.recurrence === 'mois') return `Le ${r.jour_mois === 1 ? '1er' : r.jour_mois} du mois (ou le jour ouvré suivant)` + a;
    return '';
  }
  const libelleCondition = r => r.declencheur === 'toujours' ? 'sans condition' : 'si ' + (DECL[r.declencheur] ? DECL[r.declencheur].nom.charAt(0).toLowerCase() + DECL[r.declencheur].nom.slice(1) : '?');
  const resume = r => `${libelleRecurrence(r)}, ${libelleCondition(r)}`;

  /* contrôles (les mêmes sont refaits par la base, gt_rappel_enregistrer) */
  function verifier(r) {
    const e = [];
    const nom = String(r.nom || '').trim();
    if (!nom) e.push('Donnez un nom au rappel.');
    if (nom.length > LIMITES.nom) e.push(`Nom : ${LIMITES.nom} caractères au plus.`);
    if (String(r.note || '').length > LIMITES.note) e.push(`Note : ${LIMITES.note} caractères au plus.`);
    if (!DECL[r.declencheur]) e.push('Choisissez un déclencheur.');
    if (!RECURRENCES.some(x => x.k === r.recurrence)) e.push('Choisissez une récurrence.');
    if (r.recurrence === 'jours' && !(r.jours || []).length) e.push('Cochez au moins un jour.');
    if (r.recurrence === 'mois' && !(Number.isInteger(+r.jour_mois) && +r.jour_mois >= 1 && +r.jour_mois <= 28)) e.push('Jour du mois : entre 1 et 28.');
    if (!heureValide(r.heure)) e.push('Heure : un quart d\'heure entre 6 h et 20 h.');
    const d = r.destinataires || [];
    if (!d.length) e.push('Indiquez au moins un destinataire.');
    if (d.length > LIMITES.destinataires) e.push(`${LIMITES.destinataires} destinataires au plus.`);
    const faux = d.filter(m => !INTERNE.test(m));
    if (faux.length) e.push(`Adresses @hympyr.fr uniquement (${faux.join(', ')}).`);
    return e;
  }

  /* e-mail du rappel. details = ce que le déclencheur a trouvé (une ligne par grille ou par envoi). */
  const echapper = x => String(x ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function composer(r, { jour, details = [], essai = false, condition = true, par = '' } = {}) {
    const d = DECL[r.declencheur] || DECL.toujours;
    const lien = OUTIL + '#' + d.route;
    const sujet = `${essai ? '[ESSAI] ' : ''}Rappel · ${String(r.nom || '').trim()}`;
    const note = String(r.note || '').trim();
    const etat = r.declencheur === 'toujours' ? ''
      : condition ? `<p><b>${echapper(d.nom)}</b> au ${echapper(dateFr(jour))} :</p><ul style="margin:0 0 12px 18px;padding:0">${details.map(x => `<li>${echapper(x)}</li>`).join('')}</ul>`
        : `<p><b>${echapper(d.nom)}</b> : rien à signaler au ${echapper(dateFr(jour))}. En temps normal, ce rappel ne serait pas parti.</p>`;
    const html = `<div style="font-family:Arial,Helvetica,sans-serif;color:#1D2226;font-size:14px;line-height:1.5">
${essai ? `<p style="color:#8A9096">Essai demandé${par ? ' par ' + echapper(par) : ''} : ce message n'est envoyé qu'à vous.</p>` : ''}<p style="font-size:16px"><b>${echapper(String(r.nom || '').trim())}</b></p>
${note ? `<p>${echapper(note).replace(/\n/g, '<br>')}</p>` : ''}${etat}
<p><a href="${lien}" style="color:#073D27;font-weight:bold">Ouvrir la grille tarifaire</a></p>
<p style="color:#8A9096;font-size:11.5px">Rappel automatique de l'outil Grille tarifaire : ${echapper(resume(r))}. Pour le modifier ou l'arrêter : écran Rappels de l'outil.</p></div>`;
    return { sujet, html };
  }

  return { OUTIL, DECLENCHEURS, DECL, RECURRENCES, JOURS, HEURES, FENETRE, LIMITES, INTERNE, minutes, heureFr, heureValide, jourIso, estOuvre,
    dateFr, lundiDe, maintenantParis, nettoyerListe, frequenceCli, frequenceSpec, grillesPossibles, concerne, echeance,
    libelleRecurrence, libelleCondition, resume, verifier, composer };
});
