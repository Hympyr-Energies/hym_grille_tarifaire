/* =====================================================================
   Grille tarifaire · navigation
   - Ordinateur : rail en verre à gauche. Icônes seules ; au survol (immédiatement) ou au clavier, il se déplie par-dessus la page
     pour afficher les noms et les sous-onglets, sans pousser le contenu.
   - Mobile : barre de 5 icônes en bas (Grilles au centre, mise en avant), la dernière ouvre le menu général.
   - Sous-onglets de la section en pilules en haut de la page.
   - Adresses : chaque écran a la sienne (#grilles/pro-specifiques…) : retour arrière, liens directs, rechargement.
   - Recherche (Ctrl K / ⌘ K, « / », loupe) : onglets, clients, chantiers, semaines, grilles et actions.
   Chargé en dernier : utilise app.js (S, afficherVue, seg, ouvrir…), tp.js (ST, transitionTP) et clients.js (CL).
   ===================================================================== */
'use strict';
I.back = '<path d="M19 12H5M11 6l-6 6 6 6"/>';
I.search = '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>';
I.menu = '<path d="M4 7h16M4 12h16M4 17h10"/>';
I.layers = '<path d="m12 3 9 5-9 5-9-5 9-5z"/><path d="m3 13 9 5 9-5"/>';
I.apps = '<rect x="3.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.8"/>';
I.moon = '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>';
I.ticket = '<path d="M21 12a8 8 0 0 1-11.8 7L4 20l1.1-4.6A8 8 0 1 1 21 12z"/>';
I.go = '<path d="M5 12h14M13 6l6 6-6 6"/>';
I.building = '<path d="M4 21V5.5A1.5 1.5 0 0 1 5.5 4h7A1.5 1.5 0 0 1 14 5.5V21M14 10h4.5a1.5 1.5 0 0 1 1.5 1.5V21M3 21h18M7.5 8h3M7.5 12h3M7.5 16h3"/>';
I.pin = '<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>';
I.cal = '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>';

/* ---------- carte des écrans ---------- */
// vue = section de la page ; tp = sous-vue de js/tp.js ; admin = réservé aux administrateurs
// parent = écran sans onglet, ouvert depuis Cotations (demande de Quentin du 28/12/2026) : l'onglet du parent reste allumé
const ROUTES = {
  'grilles/cotations': { vue: 'cotations', groupe: 'grilles', nom: 'Cotations', long: 'Grilles tarifaires · Cotations', mots: 'cotations journalieres hebdomadaires jour semaine a la demande a faire envoyer clients liste frequence grilles personnalisees specifiques marches publics tp' },
  'grilles/produits': { vue: 'grille', groupe: 'grilles', nom: 'Grille interne', long: 'Grilles tarifaires · Grille interne', mots: 'produits grille interne fioul gnr fod prfod prgnr en vigueur particuliers agricole' },
  'grilles/pro-generale': { vue: 'tp', tp: 'chantiers', groupe: 'grilles', parent: 'grilles/cotations', nom: 'Grille TP', long: 'Grilles tarifaires · Grille TP', mots: 'pro generale chantiers tp travaux publics direm bareme pgnrd pgod pfodd semaine' },
  'grilles/pro-specifiques': { vue: 'tp', tp: 'clients', groupe: 'grilles', parent: 'grilles/cotations', nom: 'Grilles personnalisées', long: 'Grilles tarifaires · Grilles personnalisées', mots: 'pro specifiques personnalisees clients malet nge smdea lots offre envoi automatique hebdomadaire bordereau' },
  'grilles/specifiques': { vue: 'spec', groupe: 'grilles', parent: 'grilles/cotations', nom: 'Grilles spécifiques', long: 'Grilles tarifaires · Grilles spécifiques', mots: 'specifiques cotation journaliere mensuelle tarn departement lots colas ccj 20mc0353aoo groupement platts parite bce excel' },
  'grilles/marches-publics': { vue: 'mp', groupe: 'grilles', parent: 'grilles/cotations', nom: 'Marchés publics', long: 'Grilles tarifaires · Marchés publics', mots: 'marches publics castres tisseo spl tarn rtca rrt 66 31 bareme public remise dgec ministere sp95 gazole gnr fioul contrat 2604002 2604001 26-073 facture' },
  'tableau-de-bord': { vue: 'donnees', groupe: 'tdb', nom: 'Tableau de bord', long: 'Tableau de bord', mots: 'donnees courbe evolution prix graphique variations' },
  'archives/produits': { vue: 'archives', groupe: 'archives', nom: 'Grille interne', long: 'Archives · Grille interne', mots: 'produits anciennes grilles date historique prix' },
  'archives/pro-generale': { vue: 'tp', tp: 'semaines', groupe: 'archives', nom: 'Grille TP', long: 'Archives · Grille TP', mots: 'pro generale tp semaines chantiers anciennes' },
  'archives/pro-specifiques': { vue: 'tp', tp: 'archives-cli', groupe: 'archives', nom: 'Grilles personnalisées', long: 'Archives · Grilles personnalisées', mots: 'pro specifiques personnalisees clients envois anciennes semaines smdea malet nge hebdo journaliere' },
  'rappels': { vue: 'rappels', groupe: 'rappels', nom: 'Rappels', long: 'Rappels par e-mail', mots: 'rappel rappels notification alerte relance oubli email mail heure recurrence declencheur', admin: true },
  'historique': { vue: 'historique', groupe: 'historique', nom: 'Historique', long: 'Historique des actions', mots: 'journal qui quoi quand modifications acces', admin: true }
};
const GROUPES = [
  { k: 'grilles', nom: 'Grilles tarifaires', ic: 'table', route: 'grilles/produits' },
  { k: 'tdb', nom: 'Tableau de bord', ic: 'chart', route: 'tableau-de-bord' },
  { k: 'archives', nom: 'Archives', ic: 'archive', route: 'archives/produits' },
  { k: 'rappels', nom: 'Rappels', ic: 'bell', route: 'rappels', admin: true },
  { k: 'historique', nom: 'Historique', ic: 'clock', route: 'historique', admin: true }
];
const ROUTE_TP = { chantiers: 'grilles/pro-generale', clients: 'grilles/pro-specifiques', semaines: 'archives/pro-generale', 'archives-cli': 'archives/pro-specifiques' };
// anciennes adresses (#grille, #tp…) : les favoris et liens déjà partagés continuent de fonctionner
// « grilles/smdea » : SMDEA est devenue une grille spécifique par lots (lot 3)
const ANCIENNES = { cotations: 'grilles/cotations', spec: 'grilles/specifiques', mp: 'grilles/marches-publics', grille: 'grilles/produits', donnees: 'tableau-de-bord', archives: 'archives/produits', calcul: 'grilles/produits', historique: 'historique', 'grilles/smdea': 'grilles/pro-specifiques' };
const MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

const groupesVisibles = () => GROUPES.filter(g => !g.admin || S.admin);
const sousRoutes = gk => Object.keys(ROUTES).filter(r => ROUTES[r].groupe === gk && (!ROUTES[r].admin || S.admin));
const ongletsDe = gk => sousRoutes(gk).filter(r => !ROUTES[r].parent);
const ongletActif = () => (ROUTES[S.route] && ROUTES[S.route].parent) || S.route;
const routeValide = r => ROUTES[r] && (!ROUTES[r].admin || S.admin) ? r : null;
const routeDeVue = v => v === 'tp' ? ROUTE_TP[ST.vue] || 'grilles/pro-generale' : ANCIENNES[v] || 'grilles/produits';
const enEdition = () => !!(ST.edit || ST.saisie || (typeof CL !== 'undefined' && CL.edit));
function routeDepuisAdresse() {
  const h = decodeURIComponent(location.hash.slice(1)).replace(/^\//, '');
  if (h === 'tp') return { route: routeDeVue('tp') };
  if (h.startsWith('grilles/marches-publics/')) return { route: 'grilles/marches-publics' }; // écran d'un client : js/mp.js
  return { route: routeValide(h) || routeValide(ANCIENNES[h]) || 'grilles/produits', calcul: h === 'calcul' };
}

/* ---------- aller à un écran ---------- */
async function naviguer(route, { remplacer = false, instant = false } = {}) {
  route = routeValide(route) || 'grilles/produits';
  // les anciennes listes (grilles personnalisées, marchés publics) sont dans Cotations ; leurs adresses y mènent
  if ((route === 'grilles/pro-specifiques' && !CL.edit) || (route === 'grilles/marches-publics' && !MP.ecran)) route = 'grilles/cotations';
  let d = ROUTES[route];
  fermerMenu();
  // Une modification en cours dans les grilles PRO garde la main : on n'écrase pas une saisie non enregistrée.
  if (d.vue === 'tp' && d.tp !== ST.vue && enEdition()) {
    toast('Enregistrez ou annulez la modification en cours avant de changer de grille', 'alert');
    if (S.tab === 'tp') { syncNav(); return; }
    route = routeDeVue('tp'); d = ROUTES[route];
  }
  if (route === S.route && !instant) {
    if (route === 'grilles/cotations' && location.hash !== '#' + route) history.replaceState(null, '', '#' + route);
    if (d.vue === 'grille' && S.nouvelle) fermerNouvelle(); return;
  }
  S.route = route;
  const h = '#' + route + (d.vue === 'mp' ? '/' + MP.ecran : '');
  if (location.hash !== h) history[remplacer ? 'replaceState' : 'pushState'](null, '', h);
  syncNav();
  if (d.vue === 'tp') {
    const change = ST.vue !== d.tp;
    ST.vue = d.tp; store.set('gt-tp-vue', d.tp);
    if (S.tab === 'tp' && !instant) { if (change) await transitionTP(); return; }
  }
  await afficherVue(d.vue, { instant });
}
// Ancienne API (« go('grille') ») encore utilisée par les écrans : elle passe par les adresses.
function go(vue) { return naviguer(routeDeVue(vue)); }
// js/tp.js change parfois de sous-vue lui-même (voir une semaine, enregistrer un client) : l'adresse suit.
function syncRouteTP() {
  if (S.tab !== 'tp' || !S.route) return;
  const r = routeDeVue('tp');
  if (r !== S.route) { S.route = r; history.replaceState(null, '', '#' + r); syncNav(); }
}
addEventListener('popstate', () => { if (S.user) naviguer(routeDepuisAdresse().route, { remplacer: true }); });

/* ---------- rendu : rail, sous-onglets, barre mobile ---------- */
function renderNav() {
  const nav = $('#railNav');
  nav.innerHTML = groupesVisibles().map(g => {
    const subs = ongletsDe(g.k);
    return `<button type="button" class="rail-item" data-route="${g.route}" data-groupe="${g.k}">${ic(g.ic)}<span class="lib">${esc(g.nom)}</span></button>
      ${subs.length > 1 ? `<div class="rail-subs" data-groupe="${g.k}"><div>${subs.map(r => `<button type="button" class="rail-sub" data-route="${r}" tabindex="-1"><span class="lib">${esc(ROUTES[r].nom)}</span></button>`).join('')}</div></div>` : ''}`;
  }).join('');
  setupInd(nav); setupGlide(nav);
  $('#bottombar').innerHTML = [
    ['tdb', 'tableau-de-bord', 'chart', 'Tableau'],
    ['archives', 'archives/produits', 'archive', 'Archives'],
    ['grilles', 'grilles/produits', 'table', 'Grilles'],
    ['recherche', null, 'search', 'Rechercher'],
    ['menu', null, 'menu', 'Menu']
  ].map(([k, r, i, l], n) => `<button type="button" class="bb ${n === 2 ? 'main' : ''}" data-bb="${k}" ${r ? `data-route="${r}"` : k === 'recherche' ? 'data-recherche' : 'data-menu'}>${ic(i)}<span>${l}</span></button>`).join('');
  const nom = $('#whoName').textContent.trim(), ini = nom.includes('@') ? nom[0] : nom.split(/\s+/).map(x => x[0]).join('').slice(0, 2);
  $('#whoAv').textContent = $('#menuAv').textContent = (ini || '?').toUpperCase();
  $('#menuWho').textContent = `${nom} · ${$('#whoRole').textContent}`;
  $$('[data-kbd]').forEach(k => k.textContent = MAC ? '⌘ K' : 'Ctrl K');
}
function syncNav() {
  const d = ROUTES[S.route]; if (!d) return;
  const nav = $('#railNav');
  $$('.rail-item[data-groupe]', nav).forEach(b => { const on = b.dataset.groupe === d.groupe; b.classList.toggle('on', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  $$('.rail-sub', nav).forEach(b => b.classList.toggle('on', b.dataset.route === ongletActif()));
  place(nav._ind, $('.rail-item.on', nav), false);
  $$('#bottombar .bb').forEach(b => b.classList.toggle('on', b.dataset.bb === d.groupe));
  $$('.scene').forEach(s => s.classList.toggle('on', s.dataset.scene === d.vue));
  // sous-onglets
  const wrap = $('#subnavWrap'), box = $('#subnav'), subs = ongletsDe(d.groupe), actif = ongletActif();
  if (subs.length < 2) { if (!wrap.hidden) { animOut(wrap, -4, 160).then(() => { if (ongletsDe(ROUTES[S.route].groupe).length < 2) { wrap.hidden = true; wrap.getAnimations().forEach(a => a.cancel()); } }); } return; }
  if (box.dataset.groupe !== d.groupe) {
    box.dataset.groupe = d.groupe;
    seg(box, subs.map(r => [r, ROUTES[r].nom]), actif, r => naviguer(r));
    const etaitCache = wrap.hidden; wrap.hidden = false; wrap.getAnimations().forEach(a => a.cancel());
    wrap.animate([{ opacity: 0, transform: `translateY(${RM ? 0 : -6}px)` }, { opacity: 1, transform: 'none' }], { duration: RM ? 120 : etaitCache ? 420 : 300, easing: EASE });
    requestAnimationFrame(() => place(box._ind, $('button.on', box), true));
  } else {
    $$('button[data-k]', box).forEach(b => { const on = b.dataset.k === actif; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
    place(box._ind, $('button.on', box), false);
  }
  // mobile : la pilule active reste visible quand les sous-onglets défilent
  requestAnimationFrame(() => { const b = $('button.on', box); if (b && box.scrollWidth > box.clientWidth) box.scrollTo({ left: b.offsetLeft - (box.clientWidth - b.offsetWidth) / 2, behavior: RM ? 'auto' : 'smooth' }); });
}

/* ---------- rail : dépliage immédiat au survol ; fermeture avec un court délai pour ne pas clignoter ---------- */
(function () {
  const rail = $('#rail'); let tFerme = 0;
  const ouvre = () => { clearTimeout(tFerme); rail.classList.add('open'); $$('.rail-sub', rail).forEach(b => b.tabIndex = 0); };
  const ferme = () => { if (rail.contains(document.activeElement) && document.activeElement.matches(':focus-visible')) return; rail.classList.remove('open'); $$('.rail-sub', rail).forEach(b => b.tabIndex = -1); };
  rail.addEventListener('pointerenter', e => { if (e.pointerType !== 'mouse') return; ouvre(); });
  rail.addEventListener('pointerleave', e => { if (e.pointerType !== 'mouse') return; tFerme = setTimeout(ferme, 180); });
  rail.addEventListener('focusin', e => { if (e.target.matches(':focus-visible')) ouvre(); });
  rail.addEventListener('focusout', () => setTimeout(() => { if (!rail.contains(document.activeElement)) { rail.classList.remove('open'); $$('.rail-sub', rail).forEach(b => b.tabIndex = -1); } }, 0));
  // la largeur change pendant le dépliage : l'indicateur du groupe actif suit
  // (et le surlignage de survol, calculé avant que les sous-onglets ne s'ouvrent)
  rail.addEventListener('transitionend', e => {
    if (e.target !== rail && !e.target.classList.contains('rail-subs')) return;
    const nav = $('#railNav'); place(nav._ind, $('.rail-item.on', nav), true);
    const h = $$('button', nav).find(b => b.matches(':hover'));
    if (h && nav._g && !h.classList.contains('on')) place(nav._g, h, true);
  });
})();

/* ---------- clics de navigation (rail, logo, barre mobile, menu) ---------- */
document.addEventListener('click', e => {
  const r = e.target.closest('[data-route]');
  if (r) { e.preventDefault(); naviguer(r.dataset.route); if (r.closest('#rail')) $('#rail').classList.remove('open'); return; }
  // onglet déjà allumé depuis la grille d'un client : il ramène à la liste
  const o = e.target.closest('#subnav button.on');
  if (o && o.dataset.k !== S.route) { naviguer(o.dataset.k); return; }
  if (e.target.closest('[data-recherche]')) { ouvrirRecherche(); return; }
  if (e.target.closest('[data-menu]')) { ouvrirMenu(); return; }
  const a = e.target.closest('[data-menu-act]');
  if (a) { const act = ACTIONS_MENU[a.dataset.menuAct]; fermerMenu().then(() => act && act()); }
});

/* ---------- mode de calcul (fenêtre) ---------- */
function ouvrirCalcul() {
  renderCalcul();
  const ov = $('#calcOverlay'); ouvrir(ov); $('.modal', ov).scrollTop = 0;
  stagger($('#v-calcul'));
}

/* ---------- menu général (mobile) ---------- */
const ACTIONS_MENU = {
  calcul: () => ouvrirCalcul(),
  simuler: () => ouvrirSimulateur(),
  ticket: () => ouvrir($('#ticketOverlay')),
  theme: () => basculerTheme()
};
function ouvrirMenu() {
  const d = ROUTES[S.route] || {};
  $('#menuCorps').innerHTML = groupesVisibles().map(g => {
    const subs = ongletsDe(g.k);
    return `<div class="menu-g ${g.k === d.groupe ? 'on' : ''}">
      <button type="button" class="menu-item" data-route="${g.route}">${ic(g.ic)}<span>${esc(g.nom)}</span>${ic('go', 'i go')}</button>
      ${subs.length > 1 ? `<div class="menu-subs">${subs.map(r => `<button type="button" class="menu-sub ${r === ongletActif() ? 'on' : ''}" data-route="${r}">${esc(ROUTES[r].nom)}</button>`).join('')}</div>` : ''}</div>`;
  }).join('') + `<div class="menu-sep"></div>
    <button type="button" class="menu-item" data-menu-act="simuler">${ic('calc')}<span>Simuler un prix</span></button>
    <button type="button" class="menu-item" data-menu-act="calcul">${ic('sliders')}<span>Mode de calcul de la grille interne</span></button>
    <button type="button" class="menu-item" data-menu-act="theme">${ic('moon')}<span>${root.dataset.theme === 'dark' ? 'Passer en mode clair' : 'Passer en mode sombre'}</span></button>
    <button type="button" class="menu-item" data-menu-act="ticket">${ic('ticket')}<span>Envoyer un ticket</span></button>
    <a class="menu-item" href="https://hympyr-energies.github.io/portail/">${ic('apps')}<span>Retour aux outils Hympyr</span></a>`;
  ouvrir($('#menuOverlay'));
}
const fermerMenu = () => fermer($('#menuOverlay'));

/* =====================================================================
   RECHERCHE
   ===================================================================== */
const sansAccents = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const RCH = { liste: [], i: 0 };
const TYPES = { onglet: 'Onglets', client: 'Clients', action: 'Actions', chantier: 'Chantiers', semaine: 'Semaines PRO', grille: 'Grilles internes' };
// Après un changement d'écran, attendre la fin du fondu avant d'agir sur la page (clic sur un bouton, défilement).
const apres = async (route, f) => { await naviguer(route); setTimeout(f, RM ? 60 : 420); };
function indexRecherche() {
  const L = [];
  Object.entries(ROUTES).forEach(([r, d]) => { if (routeValide(r) && (!d.parent || d.tp === 'chantiers')) L.push({ t: 'onglet', titre: d.long, sous: GROUPES.find(g => g.k === d.groupe).nom, ic: GROUPES.find(g => g.k === d.groupe).ic, mots: d.mots, faire: () => naviguer(r) }); });
  (typeof CL !== 'undefined' ? CL.liste : []).forEach(c => L.push({
    t: 'client', titre: c.nom, sous: `Grille personnalisée · ${c.mode === 'auto' ? 'envoi automatique' : 'envoi suspendu'}${(c.destinataires || []).length ? ' · ' + c.destinataires.join(', ') : ''}`, ic: 'building',
    mots: `client ${c.slug || ''} ${(c.destinataires || []).join(' ')}`,
    faire: () => apres('grilles/cotations', () => cotOuvrirFiche(c))
  }));
  COT.specs.forEach(s => L.push({ t: 'client', titre: cotNomSpec(s), sous: 'Grille spécifique', ic: 'building', mots: `client cotation ${s.nom} ${s.modele}`, faire: () => cotOuvrirSpec(s.id) }));
  (typeof MP !== 'undefined' ? MPC.GROUPES : []).forEach(g => L.push({
    t: 'client', titre: g.nom, sous: 'Marché public', ic: 'building', mots: `client marche public ${g.k} ${mpMarches(g.k).map(m => `${m.nom} ${m.reference} ${m.lignes.map(l => l.site || '').join(' ')}`).join(' ')}`,
    faire: () => mpOuvrir(g.k)
  }));
  ((ST.params && ST.params.chantiers) || []).forEach(c => L.push({
    t: 'chantier', titre: c.nom, sous: 'Grille TP', ic: 'pin', mots: 'chantier ' + (c.lignes || []).map(l => l.palier || '').join(' '),
    faire: () => apres('grilles/pro-generale', () => {
      const td = $$('#v-tp td.ch').find(x => x.textContent.trim() === c.nom); if (!td) return;
      td.scrollIntoView({ block: 'center', behavior: RM ? 'auto' : 'smooth' });
      td.closest('tbody').animate([{ background: 'color-mix(in srgb,var(--accent) 22%,transparent)' }, { background: 'transparent' }], { duration: 1800, delay: 300, easing: EASE });
    })
  }));
  (ST.grilles || []).forEach(g => L.push({
    t: 'semaine', titre: `Semaine ${g.semaine} · ${g.annee}`, sous: `Grille TP · barème du lundi ${TP.dateFr(g.lundi)}`, ic: 'cal', mots: `s${g.semaine} ${TP.dateFr(g.lundi)}`,
    faire: async () => { ST.selId = g.id; if (S.route === 'grilles/pro-generale' && !enEdition()) await transitionTP(); else await naviguer('grilles/pro-generale'); }
  }));
  S.grilles.forEach((g, n) => L.push({
    t: 'grille', titre: `Grille du ${C.dateFr(g.debut)}`, sous: `${n === 0 ? 'En vigueur · ' : ''}période du ${C.dateFr(g.debut)} au ${C.dateFr(g.fin)}`, ic: 'table', mots: `${g.debut} ${C.dateFr(g.fin)}`,
    faire: async () => { S.archDate = g.debut; S.archAnnee = 'tout'; if (S.route === 'archives/produits') renderTab('archives'); else await naviguer('archives/produits'); }
  }));
  const act = (titre, sous, i, mots, faire, admin) => { if (!admin || S.admin) L.push({ t: 'action', titre, sous, ic: i, mots, faire }); };
  act('Simuler un prix', 'Produit, volume, prix HT et TTC de la grille en vigueur', 'calc', 'simulateur simulation devis tarif client litres volume prix additive', () => ouvrirSimulateur());
  act('Mode de calcul de la grille interne', 'Grilles tarifaires · Grille interne', 'sliders', 'formules tva ticpe calcul', () => ouvrirCalcul());
  act('Télécharger le PDF de la grille en vigueur', 'Grilles tarifaires · Grille interne', 'down', 'pdf imprimer', () => apres('grilles/produits', () => { const b = $('#v-grille [data-act="pdf"]'); if (b) b.click(); }));
  act('Créer une grille interne', 'Nouvelle grille fioul et GNR', 'plus', 'nouvelle ajouter enregistrer', () => apres('grilles/produits', () => { const b = $('#v-grille [data-act="nouvelle"]'); if (b) b.click(); }), true);
  act('Enregistrer une nouvelle semaine PRO', 'Barème DIREM de la semaine', 'plus', 'nouvelle semaine direm bareme', () => apres('grilles/pro-generale', () => { const b = $('#v-tp [data-tp="nouvelle"]'); if (b) b.click(); }), true);
  act('Créer une grille personnalisée', 'Grilles personnalisées', 'plus', 'nouveau client nouvelle offre', () => apres('grilles/cotations', () => ouvrir($('#clTypeOverlay'))), true);
  act('Réglages des grilles personnalisées', 'Destinataires du Test, heure d\'envoi des journalières', 'sliders', 'parametres configuration essai test destinataires heure envoi journaliere', () => apres('grilles/cotations', () => ouvrirReglages()), true);
  act('Saisir le barème des marchés publics', 'Marchés publics', 'plus', 'nouveau bareme public castres tisseo', () => mpOuvrir('nouveau-bareme'), true);
  act('Créer un rappel par e-mail', 'Rappels', 'bell', 'nouveau rappel notification alerte relance', () => apres('rappels', () => ouvrirRappel(null)), true);
  act('Saisir le prix du jour', 'Grilles journalières', 'plus', 'prix du jour journaliere saisie matin base', () => apres('grilles/cotations', () => { const i = $('#clJour [data-jour]'); if (i) i.focus(); else toast('Aucun client en journalière : passez-en un en Journalière dans sa fiche › Modifier', 'alert'); }), true);
  act(root.dataset.theme === 'dark' ? 'Passer en mode clair' : 'Passer en mode sombre', 'Affichage', 'moon', 'theme sombre clair nuit jour', () => basculerTheme());
  act('Envoyer un ticket', 'Support', 'ticket', 'aide probleme erreur suggestion', () => ouvrir($('#ticketOverlay')));
  act('Retour aux outils Hympyr', 'Portail', 'apps', 'portail accueil outils', () => { location.href = 'https://hympyr-energies.github.io/portail/'; });
  return L.map(x => ({ ...x, cle: sansAccents(`${x.titre} ${x.sous} ${x.mots || ''}`), ct: sansAccents(x.titre) }));
}
function chercher(q) {
  const mots = sansAccents(q).split(/[\s,;]+/).filter(Boolean);
  const tout = indexRecherche();
  if (!mots.length) { // sans saisie : les écrans, les clients et les actions courantes
    const ordre = ['onglet', 'client', 'action'];
    return tout.filter(x => ordre.includes(x.t)).sort((a, b) => ordre.indexOf(a.t) - ordre.indexOf(b.t));
  }
  return tout.map(x => {
    if (!mots.every(m => x.cle.includes(m))) return null;
    let sc = 0;
    mots.forEach(m => { if (x.ct.startsWith(m)) sc += 6; else if (new RegExp('(^|[^a-z0-9])' + m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(x.ct)) sc += 4; else if (x.ct.includes(m)) sc += 2; else sc += 1; });
    sc += { client: 1.5, onglet: 1.2, action: 1, chantier: .8, semaine: .5, grille: .4 }[x.t] || 0;
    return { ...x, sc };
  }).filter(Boolean).sort((a, b) => b.sc - a.sc).slice(0, 40);
}
const surligner = (t, q) => {
  const mots = sansAccents(q).split(/[\s,;]+/).filter(m => m.length > 1); let h = esc(t);
  if (!mots.length) return h;
  const base = sansAccents(t), marques = new Array(t.length).fill(false);
  mots.forEach(m => { let i = base.indexOf(m); while (i >= 0) { for (let k = i; k < i + m.length; k++) marques[k] = true; i = base.indexOf(m, i + m.length); } });
  let out = '', dedans = false;
  [...t].forEach((c, i) => { if (marques[i] && !dedans) { out += '<mark>'; dedans = true; } if (!marques[i] && dedans) { out += '</mark>'; dedans = false; } out += esc(c); });
  return out + (dedans ? '</mark>' : '');
};
function afficherResultats() {
  const q = $('#rchInput').value, box = $('#rchListe');
  RCH.liste = chercher(q); RCH.i = 0;
  if (!RCH.liste.length) { box.innerHTML = `<div class="rch-vide">${ic('search')}<b>Aucun résultat</b><span>Essayez un nom de client, de chantier, une semaine (« 49 ») ou un écran (« archives »).</span></div>`; return; }
  let type = null, n = 0;
  box.innerHTML = RCH.liste.map(x => {
    const tete = x.t !== type ? `<div class="rch-groupe">${TYPES[x.t]}</div>` : ''; type = x.t;
    return `${tete}<button type="button" class="rch-item" role="option" id="rch-${n}" data-n="${n++}" aria-selected="false">
      <span class="ri">${ic(x.ic)}</span><span class="rt"><b>${surligner(x.titre, q)}</b><small>${surligner(x.sous, q)}</small></span>${ic('go', 'i go')}</button>`;
  }).join('');
  selection(0, false);
}
function selection(i, defiler = true) {
  const items = $$('.rch-item', $('#rchListe')); if (!items.length) return;
  RCH.i = (i + items.length) % items.length;
  items.forEach((b, k) => { b.classList.toggle('on', k === RCH.i); b.setAttribute('aria-selected', k === RCH.i); });
  $('#rchInput').setAttribute('aria-activedescendant', 'rch-' + RCH.i);
  if (defiler) items[RCH.i].scrollIntoView({ block: 'nearest' });
}
async function choisir(i) {
  const x = RCH.liste[i]; if (!x) return;
  await fermer($('#rechercheOverlay'));
  await fermerMenu();
  x.faire();
}
function ouvrirRecherche() {
  const ov = $('#rechercheOverlay'); if (!ov.hidden || !S.user) return;
  $$('.overlay').filter(o => !o.hidden && o !== ov).forEach(o => { o.hidden = true; });
  $('#rchInput').value = ''; afficherResultats(); ouvrir(ov);
  setTimeout(() => $('#rchInput').focus(), 60);
}
$('#rchInput').addEventListener('input', afficherResultats);
$('#rchInput').addEventListener('keydown', e => {
  if (e.key === 'ArrowDown') { e.preventDefault(); selection(RCH.i + 1); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); selection(RCH.i - 1); }
  else if (e.key === 'Enter') { e.preventDefault(); choisir(RCH.i); }
});
$('#rchListe').addEventListener('click', e => { const b = e.target.closest('.rch-item'); if (b) choisir(+b.dataset.n); });
$('#rchListe').addEventListener('pointermove', e => { const b = e.target.closest('.rch-item'); if (b && +b.dataset.n !== RCH.i) selection(+b.dataset.n, false); });
addEventListener('keydown', e => {
  if (!S.user) return;
  const k = e.key.toLowerCase();
  if ((e.metaKey || e.ctrlKey) && k === 'k') { e.preventDefault(); ouvrirRecherche(); return; }
  if (k === '/' && !e.metaKey && !e.ctrlKey && !e.target.closest('input,textarea,select,[contenteditable]')) { e.preventDefault(); ouvrirRecherche(); }
});

/* ---------- démarrage (appelé par entrer() dans app.js, une fois les droits connus) ---------- */
function demarrerNavigation() {
  renderNav();
  const r = routeDepuisAdresse();
  S.route = null;
  naviguer(r.route, { remplacer: true, instant: true });
  if (r.calcul) setTimeout(ouvrirCalcul, 300);
  if (!COT.charge) chargerCotationsListe().catch(() => {}); // la recherche connaît aussi les grilles spécifiques et les marchés
  const rail = $('#rail');
  rail.animate([{ opacity: 0, transform: `translateX(${RM ? 0 : -14}px)` }, { opacity: 1, transform: 'none' }], { duration: RM ? 150 : 620, easing: EASE });
  $('.mtop').animate([{ opacity: 0, transform: `translateY(${RM ? 0 : -12}px)` }, { opacity: 1, transform: 'none' }], { duration: RM ? 150 : 620, easing: EASE });
  requestAnimationFrame(() => place($('#railNav')._ind, $('#railNav .rail-item.on'), true));
}
