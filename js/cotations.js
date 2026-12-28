/* =====================================================================
   Grille tarifaire · Cotations : ce qu'il faut chiffrer et envoyer, rangé par fréquence
   Demande d'Andréa Deldossi du 28/12/2026 : séparer les cotations journalières des hebdomadaires.
   - Une carte par client, quelle que soit sa famille (personnalisée, spécifique, marché public, grille TP).
   - Le rangement suit la fréquence réglée dans la fiche de chaque client : la changer déplace la carte.
   - L'état vaut pour la période en cours (le jour, la semaine, le mois) : à saisir, prêt, envoyé.
   - Administrateurs : clients masqués, réglage commun à l'équipe (SQL 63e).
   Chargé après clients.js, spec.js et mp.js, avant nav.js.
   ===================================================================== */
'use strict';
const COT = { charge: false, specs: [], cotations: [], envois: [], masques: [], reglage: false, organiser: false };
const COT_GROUPES = [
  { k: 'journaliere', nom: 'Journalières', texte: 'À chiffrer chaque jour ouvré, ou à la demande du client.' },
  { k: 'hebdo', nom: 'Hebdomadaires', texte: 'À chiffrer une fois par semaine, à partir du lundi.' },
  { k: 'mensuelle', nom: 'Mensuelles', texte: 'À chiffrer une fois par mois.' }
];
const COT_ETATS = { saisir: ['warn', 'À saisir'], pret: ['wait', 'Prêt'], envoye: ['', 'Envoyé'], demande: ['wait', 'À la demande'] };

async function chargerCotationsListe() {
  const [s, c, e, r] = await Promise.all([
    sb.from('gt_spec').select('id,nom,modele,config,logo').order('ordre').order('id'),
    sb.from('gt_spec_cotations').select('id,spec_id,jour,saisie').order('jour', { ascending: false }).order('id', { ascending: false }).limit(200),
    sb.from('gt_spec_envois').select('cotation_id,cible,statut').eq('cible', 'client').eq('statut', 'envoye').order('cree_le', { ascending: false }).limit(300),
    sb.from('gt_cotations_reglages').select('masques').eq('id', 1).maybeSingle(),
    chargerMP()
  ]);
  COT.specs = s.data || []; COT.cotations = c.data || []; COT.envois = e.data || [];
  COT.reglage = !r.error && !!r.data; COT.masques = (r.data && r.data.masques) || [];
  COT.charge = true;
}

/* ---------- les clients, toutes familles confondues ---------- */
function cotListe() {
  const j = mpJour(), lundi = MPC.lundiDe(j), L = [], fr = MPC.dateFr;
  const semaine = (ST.grilles || []).find(g => g.lundi === lundi);
  if (!ST.absent) L.push({ cle: 'tp', nom: 'Prix chantiers', sous: 'Grille TP', freq: 'hebdo', etat: semaine ? 'pret' : 'saisir', info: tpCourante() ? `Dernier barème : ${fr(tpCourante().lundi)}` : 'Aucun barème', ic: 'pin', ouvrir: () => naviguer('grilles/pro-generale') });
  CL.liste.filter(c => c.actif).forEach(c => {
    const jour = CLI.estJour(c.config), der = jour ? derniereSaisie() : tpCourante();
    const parti = CL.envois.some(e => e.client_id === c.id && e.cible === 'client' && e.statut === 'envoye' && (jour ? e.frequence === 'journaliere' && e.releve_le === j : (e.frequence || 'hebdo') === 'hebdo' && e.lundi === lundi));
    L.push({ cle: 'cli:' + c.id, nom: c.nom, sous: 'Grille personnalisée', logo: c.logo, freq: jour ? 'journaliere' : 'hebdo',
      etat: parti ? 'envoye' : (jour ? saisieDu(j) : semaine) ? 'pret' : 'saisir', info: der ? `Dernier prix : ${fr(jour ? der.jour : der.lundi)}` : 'Aucun prix',
      ouvrir: () => apres('grilles/pro-specifiques', () => { if (!enEdition()) ouvrirFiche(c); }) });
  });
  COT.specs.forEach(s => {
    const f = SPE.frequence(s), p = SPE.periodeDuJour(f, j), l = COT.cotations.filter(x => x.spec_id === s.id), ici = l.filter(x => SPE.periodeDe(s, x) === p);
    L.push({ cle: 'spec:' + s.id, nom: s.nom.replace(/^grille\s+tarifaire\s*[-–·:]\s*/i, ''), sous: 'Grille spécifique', logo: s.logo, freq: f,
      etat: ici.some(x => COT.envois.some(e => e.cotation_id === x.id)) ? 'envoye' : ici.length ? 'pret' : 'saisir', info: l.length ? `Dernière cotation : ${libCotation(s.modele, l[0])}` : 'Aucune cotation',
      ouvrir: () => cotOuvrirSpec(s.id) });
  });
  MPC.GROUPES.forEach(g => {
    const l = mpMarches(g.k); if (!l.length) return;
    const f = mpRythme(g.k), b = MPC.baremeAu(MP.baremes, g.k, j), ok = b && (f === 'hebdo' ? b.date_application >= lundi : b.date_application === j);
    const partis = b ? l.filter(m => MP.envois.some(e => e.marche_id === m.id && e.bareme_id === b.id && e.cible === 'client' && e.statut === 'envoye')).length : 0;
    L.push({ cle: 'mp:' + g.k, nom: g.nom, sous: `Marché public · ${mpPluriel(l.length, 'lot', 'lots')}`, freq: f === 'demande' ? 'journaliere' : f,
      etat: f === 'demande' ? 'demande' : ok && partis === l.length ? 'envoye' : ok ? 'pret' : 'saisir',
      info: b ? `Barème du ${fr(b.date_application)}${partis ? ` · ${mpPluriel(partis, 'lot envoyé', 'lots envoyés')}` : ''}` : 'Aucun barème en vigueur',
      ouvrir: async () => { await naviguer('grilles/marches-publics'); mpVers(g.k); } });
  });
  return L;
}
async function cotOuvrirSpec(id) {
  const deja = SP.charge && SP.sel !== id;
  if (!SP.charge) { SP.sel = id; store.set('gt-spec-sel', id); }
  await naviguer('grilles/specifiques');
  if (deja) choisirSpec(id);
}

/* ---------- écran ---------- */
const cotInitiales = nom => { const m = nom.split(/\s+/).filter(x => x.length > 2); return ((m.length > 1 ? m[0][0] + m[m.length - 1][0] : nom.trim().slice(0, 2)) || '?').toUpperCase(); };
function cotCarte(x) {
  const [c, t] = COT_ETATS[x.etat];
  return `<button type="button" class="cl-carte mag" data-cot="${esc(x.cle)}" aria-label="Ouvrir ${esc(x.nom)}"><span class="cl-carte-logo">${x.logo && x.logo.data ? `<img src="${esc(x.logo.data)}" alt="">` : `<span class="cl-carte-ini">${x.ic ? ic(x.ic) : esc(cotInitiales(x.nom))}</span>`}</span>
    <b>${esc(x.nom)}</b><small>${esc(x.sous)}<br>${esc(x.info)}</small><span class="cl-carte-chips"><span class="chip ${c}">${t}</span></span></button>`;
}
function cotCorps() {
  const tous = cotListe(), vus = tous.filter(x => !COT.masques.includes(x.cle));
  return `${COT.organiser ? `<div class="panel glass cot-org"><h2>Clients affichés</h2><p class="hint">Pour changer un client de groupe, modifiez sa fréquence dans ses réglages.</p>
      <div class="mp-coches">${tous.map(x => `<label><input type="checkbox" data-cotv="${esc(x.cle)}" ${COT.masques.includes(x.cle) ? '' : 'checked'}><span>${esc(x.nom)}</span></label>`).join('')}</div>
      <div class="btn-row"><button class="btn mag" data-cot-act="enregistrer">${ic('check')}Enregistrer</button></div></div>` : ''}
    ${COT_GROUPES.map(g => { const l = vus.filter(x => x.freq === g.k); return l.length || g.k !== 'mensuelle' ? `<section class="cot-g"><div class="cot-h"><h2>${g.nom}</h2><p>${g.texte}</p></div>
      ${l.length ? `<div class="cl-cartes">${l.map(cotCarte).join('')}</div>` : '<p class="muted">Aucun client dans ce groupe.</p>'}</section>` : ''; }).join('')}`;
}
function renderCotations() {
  const v = $('#v-cotations'); v.onclick = cotClic;
  v.innerHTML = `<div class="head glass" data-st><div class="txt"><span class="label">Grilles tarifaires</span><h1 style="margin-top:8px">Cotations</h1>
      <p>Tous les clients à chiffrer, rangés par fréquence d'envoi. L'état vaut pour la période en cours.</p></div>${S.admin ? `<div class="btn-row"><button class="btn ghost mag" data-cot-act="organiser" aria-expanded="${COT.organiser}">${ic('gear')}Organiser</button></div>` : ''}</div>
    <div id="cotCorps" data-st>${COT.charge ? cotCorps() : '<div class="panel glass"><div class="spin" style="width:24px;height:24px;margin:24px auto"></div></div>'}</div>`;
  // relu à chaque visite : l'état du jour doit être juste
  const premier = !COT.charge, avant = premier ? '' : cotCorps();
  chargerCotationsListe().then(() => { if (S.tab !== 'cotations') return; if (premier) mpRedessiner('#cotCorps', cotCorps()); else if (cotCorps() !== avant) $('#cotCorps').innerHTML = cotCorps(); });
}
async function cotClic(e) {
  const c = e.target.closest('[data-cot]'), a = e.target.closest('[data-cot-act]');
  if (c) { const x = cotListe().find(y => y.cle === c.dataset.cot); if (x) x.ouvrir(); return; }
  if (!a || !COT.charge) return;
  if (a.dataset.cotAct === 'organiser') {
    if (!COT.reglage) { toast('Réglage pas encore installé : exécutez le script 63e dans Supabase', 'alert'); return; }
    COT.organiser = !COT.organiser; a.setAttribute('aria-expanded', COT.organiser); mpRedessiner('#cotCorps', cotCorps()); return;
  }
  const masques = $$('#cotCorps [data-cotv]').filter(i => !i.checked).map(i => i.dataset.cotv);
  a.disabled = true;
  const { error } = await sb.rpc('gt_cotations_masquer', { p_masques: masques });
  if (error) { a.disabled = false; toast(msgErreur(error, 'Réglage non enregistré'), 'alert'); return; }
  COT.masques = masques; COT.organiser = false; $('[data-cot-act="organiser"]').setAttribute('aria-expanded', 'false');
  await mpRedessiner('#cotCorps', cotCorps()); toast('Clients affichés enregistrés');
}
