/* =====================================================================
   Grille tarifaire · Cotations : ce qu'il faut chiffrer et envoyer, rangé par fréquence
   Demande d'Andréa Deldossi du 28/12/2026 : séparer les cotations journalières des hebdomadaires.
   Demande de Quentin du même jour : c'est la seule entrée ; les onglets Grille TP, Spécifiques, Personnalisées et
   Marchés publics quittent le menu. Leurs écrans s'ouvrent depuis les cartes, leurs ajouts et réglages sont ici.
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
const cotNomSpec = s => s.nom.replace(/^grille\s+tarifaire\s*[-–·:]\s*/i, '');
const cotRetour = () => `<div class="mp-retour" data-st><button class="btn ghost sm mag" data-route="grilles/cotations">${ic('back')}Cotations</button></div>`;
const cotEnvoi = auto => auto ? ['', 'Envoi automatique'] : ['wait', 'Envoi suspendu'];
// la fiche montre toujours la semaine en cours, même après la consultation d'une archive
function cotOuvrirFiche(c) { ST.selId = null; ouvrirFiche(c); }
function cotListe() {
  const j = mpJour(), lundi = MPC.lundiDe(j), L = [], fr = MPC.dateFr;
  const semaine = (ST.grilles || []).find(g => g.lundi === lundi);
  if (!ST.absent) L.push({ cle: 'tp', nom: 'Prix chantiers', sous: 'Grille TP', freq: 'hebdo', etat: semaine ? 'pret' : 'saisir', info: tpCourante() ? `Dernier barème : ${fr(tpCourante().lundi)}` : 'Aucun barème', ic: 'pin', ouvrir: () => naviguer('grilles/pro-generale') });
  CL.liste.forEach(c => {
    const jour = CLI.estJour(c.config), der = jour ? derniereSaisie() : tpCourante();
    const parti = CL.envois.some(e => e.client_id === c.id && e.cible === 'client' && e.statut === 'envoye' && (jour ? e.frequence === 'journaliere' && e.releve_le === j : (e.frequence || 'hebdo') === 'hebdo' && e.lundi === lundi));
    L.push({ cle: 'cli:' + c.id, nom: c.nom, sous: 'Grille personnalisée', logo: c.logo, inactif: !c.actif, envoi: c.actif ? cotEnvoi(c.mode === 'auto') : ['wait', 'Inactive'], freq: jour ? 'journaliere' : 'hebdo',
      etat: parti ? 'envoye' : (jour ? saisieDu(j) : semaine) ? 'pret' : 'saisir', info: der ? `Dernier prix : ${fr(jour ? der.jour : der.lundi)}` : 'Aucun prix',
      ouvrir: () => cotOuvrirFiche(c) });
  });
  COT.specs.forEach(s => {
    const f = SPE.frequence(s), p = SPE.periodeDuJour(f, j), l = COT.cotations.filter(x => x.spec_id === s.id), ici = l.filter(x => SPE.periodeDe(s, x) === p);
    L.push({ cle: 'spec:' + s.id, nom: cotNomSpec(s), sous: 'Grille spécifique', logo: s.logo, envoi: cotEnvoi(SPE.mode(s) === 'auto'), freq: f,
      etat: ici.some(x => COT.envois.some(e => e.cotation_id === x.id)) ? 'envoye' : ici.length ? 'pret' : 'saisir', info: l.length ? `Dernière cotation : ${libCotation(s.modele, l[0])}` : 'Aucune cotation',
      ouvrir: () => cotOuvrirSpec(s.id) });
  });
  MPC.GROUPES.forEach(g => {
    const l = mpMarches(g.k); if (!l.length) return;
    const sans = l.filter(m => !m.valide_le).length;
    const f = mpRythme(g.k), b = MPC.baremeAu(MP.baremes, g.k, j), ok = b && (f === 'hebdo' ? b.date_application >= lundi : b.date_application === j);
    const partis = b ? l.filter(m => MP.envois.some(e => e.marche_id === m.id && e.bareme_id === b.id && e.cible === 'client' && e.statut === 'envoye')).length : 0;
    L.push({ cle: 'mp:' + g.k, nom: g.nom, sous: `Marché public · ${mpPluriel(l.length, 'lot', 'lots')}`, freq: f === 'demande' ? 'journaliere' : f,
      envoi: sans ? ['wait', `${mpPluriel(sans, 'accord', 'accords')} à obtenir`] : cotEnvoi(l.some(m => m.mode === 'auto')),
      etat: f === 'demande' ? 'demande' : ok && partis === l.length ? 'envoye' : ok ? 'pret' : 'saisir',
      info: b ? `Barème du ${fr(b.date_application)}${partis ? ` · ${mpPluriel(partis, 'lot envoyé', 'lots envoyés')}` : ''}` : 'Aucun barème en vigueur',
      ouvrir: () => mpOuvrir(g.k) });
  });
  return L;
}
async function cotOuvrirSpec(id) {
  if (SP.sel !== id) {
    if (SP.dirty && !confirm('Les paramètres modifiés ne sont pas enregistrés. Les abandonner ?')) return;
    Object.assign(SP, { sel: id, onglet: 'cotation', plattsApercu: null, dirty: false, charge: false, limite: 60 }); oublierEnvoi(); store.set('gt-spec-sel', id);
    if (S.tab === 'spec') { renderSpec(); return; }
  }
  await naviguer('grilles/specifiques');
}

/* ---------- écran ---------- */
const cotInitiales = nom => { const m = nom.split(/\s+/).filter(x => x.length > 2); return ((m.length > 1 ? m[0][0] + m[m.length - 1][0] : nom.trim().slice(0, 2)) || '?').toUpperCase(); };
function cotCarte(x) {
  const [c, t] = COT_ETATS[x.etat];
  return `<button type="button" class="cl-carte mag" data-cot="${esc(x.cle)}" aria-label="Ouvrir ${esc(x.nom)}"><span class="cl-carte-logo">${x.logo && x.logo.data ? `<img src="${esc(x.logo.data)}" alt="">` : `<span class="cl-carte-ini">${x.ic ? ic(x.ic) : esc(cotInitiales(x.nom))}</span>`}</span>
    <b>${esc(x.nom)}</b><small>${esc(x.sous)}<br>${esc(x.info)}</small><span class="cl-carte-chips"><span class="chip ${c}">${t}</span>${x.envoi ? `<span class="chip ${x.envoi[0]}">${x.envoi[1]}</span>` : ''}</span></button>`;
}
function cotCorps() {
  const tous = cotListe(), vus = tous.filter(x => !x.inactif && !COT.masques.includes(x.cle)), hors = tous.filter(x => !vus.includes(x));
  return `${enEdition() ? `<div class="panel glass cot-reprise"><p>${ic('alert')}<span>Une modification n'est pas enregistrée.</span></p><button class="btn ghost sm mag" data-cot-act="reprendre">Reprendre</button></div>` : ''}
    ${COT.organiser ? `<div class="panel glass cot-org"><h2>Clients affichés</h2><p class="hint">Pour changer un client de groupe, modifiez sa fréquence dans ses réglages.</p>
      <div class="mp-coches">${tous.filter(x => !x.inactif).map(x => `<label><input type="checkbox" data-cotv="${esc(x.cle)}" ${COT.masques.includes(x.cle) ? '' : 'checked'}><span>${esc(x.nom)}</span></label>`).join('')}</div>
      <div class="btn-row"><button class="btn mag" data-cot-act="enregistrer">${ic('check')}Enregistrer</button></div></div>` : ''}
    ${COT_GROUPES.map(g => { const l = vus.filter(x => x.freq === g.k); return l.length || g.k !== 'mensuelle' ? `<section class="cot-g"><div class="cot-h"><h2>${g.nom}</h2><p>${g.texte}</p></div>
      ${l.length ? `<div class="cl-cartes">${l.map(cotCarte).join('')}</div>` : '<p class="muted">Aucun client dans ce groupe.</p>'}</section>` : ''; }).join('')}
    ${COT.organiser && hors.length ? `<section class="cot-g"><div class="cot-h"><h2>Masqués ou inactifs</h2><p>Visibles seulement ici.</p></div><div class="cl-cartes">${hors.map(cotCarte).join('')}</div></section>` : ''}
    ${S.admin ? `<section class="cot-g"><div class="cot-h"><h2>Ajouter une grille</h2><p>Elle rejoint ensuite le groupe de sa fréquence.</p></div><div class="cl-cartes">
      <button type="button" class="cl-carte nouvelle mag" data-cl="nouvelle"><span class="cl-carte-ic">${ic('plus')}</span><b>Grille personnalisée</b><small>Classique ou par lots, hebdomadaire ou journalière</small></button>
      <button type="button" class="cl-carte nouvelle mag" data-cot-act="importer"><span class="cl-carte-ic">${ic('upload')}</span><b>Grille spécifique</b><small>Au format imposé par le client : déposer son fichier Excel</small></button></div></section>` : ''}`;
}
function renderCotations() {
  const v = $('#v-cotations'); v.onclick = cotClic;
  v.innerHTML = `<div class="head glass" data-st><div class="txt"><span class="label">Grilles tarifaires</span><h1 style="margin-top:8px">Cotations</h1>
      <p>Tous les clients à chiffrer, rangés par fréquence d'envoi. L'état vaut pour la période en cours.</p></div>${S.admin ? `<div class="btn-row"><button class="btn ghost mag" data-cl="reglages">${ic('gear')}Réglages</button><button class="btn ghost mag" data-cot-act="organiser" aria-expanded="${COT.organiser}">${ic('sliders')}Organiser</button><button class="btn mag" data-cot-act="bareme">${ic('plus')}Nouveau barème public</button></div>` : ''}</div>
    ${S.admin && clientsJour().length ? `<div id="clJour" data-st>${panneauPrixJour()}</div>` : ''}
    <input type="file" id="cotFichier" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden>
    <div id="cotCorps" data-st>${COT.charge ? cotCorps() : '<div class="panel glass"><div class="spin" style="width:24px;height:24px;margin:24px auto"></div></div>'}</div>`;
  // relu à chaque visite : l'état du jour doit être juste
  const premier = !COT.charge, avant = premier ? '' : cotCorps();
  chargerCotationsListe().then(() => { if (S.tab !== 'cotations') return; if (premier) mpRedessiner('#cotCorps', cotCorps()); else if (cotCorps() !== avant) $('#cotCorps').innerHTML = cotCorps(); });
}
// après un envoi ou une saisie faite dans une fenêtre : les cartes suivent
function cotMaj() { if (S.tab === 'cotations' && COT.charge && !COT.organiser) $('#cotCorps').innerHTML = cotCorps(); }
async function cotImporter(f) {
  if (!f || (SP.dirty && !confirm('Les paramètres modifiés ne sont pas enregistrés. Les abandonner ?'))) return;
  if (!SP.charge) { await chargerSpec(); preparer(); }
  await importerFichier(f, false);
}
async function cotClic(e) {
  const c = e.target.closest('[data-cot]'), a = e.target.closest('[data-cot-act]');
  if (c) { const x = cotListe().find(y => y.cle === c.dataset.cot); if (x) x.ouvrir(); return; }
  if (!a) return;
  if (a.dataset.cotAct === 'bareme') return mpOuvrir('nouveau-bareme');
  if (a.dataset.cotAct === 'reprendre') return naviguer(routeDeVue('tp'));
  if (a.dataset.cotAct === 'importer') { const i = $('#cotFichier'); i.value = ''; i.onchange = () => cotImporter(i.files[0]); return i.click(); }
  if (!COT.charge) return;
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
