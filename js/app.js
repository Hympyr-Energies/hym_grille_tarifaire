/* =====================================================================
   Grille tarifaire Hympyr Energies · application
   - Connexion unique : la session supabase-js du portail Hympyr (même origine) ; sans session -> portail.
   - Droits : rôle « lecteur » ou « admin » sur l'outil grille_tarifaire (portail_acces), lu par gt_role().
     Masquer un bouton n'est pas une protection : la base refuse toute écriture à un non-admin (RLS + fonctions).
   - Les prix enregistrés sont calculés par la base (gt_enregistrer_grille). js/calcul.js ne sert qu'à l'aperçu.
   ===================================================================== */
'use strict';
const C = window.GT_CALCUL;
const SB_URL = 'https://cmvkijtlkzfwnzipgstc.supabase.co', SB_KEY = 'sb_publishable_Q8HVlAGCLlpF5P3Gqsa_9g_fKDDD0bZ'; // clé publique par conception
const PORTAIL_URL = 'https://hympyr-energies.github.io/portail/', OUTIL = 'grille_tarifaire';
let sb = null;
try { if (window.supabase) sb = window.supabase.createClient(SB_URL, SB_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } }); } catch (e) { sb = null; }

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const root = document.documentElement, EASE = 'cubic-bezier(.22,1,.36,1)';
const RM = matchMedia('(prefers-reduced-motion: reduce)').matches, FINE = matchMedia('(hover:hover) and (pointer:fine)').matches;
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = { get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };
const clone = o => JSON.parse(JSON.stringify(o));
Object.defineProperty(Animation.prototype, 'done', { get() { const t = this.effect && this.effect.getTiming ? this.effect.getTiming() : {}; return Promise.race([this.finished.catch(() => {}), new Promise(r => setTimeout(r, (+t.duration || 300) + (+t.delay || 0) + 150))]); } });

const I = {
  table: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M3.5 9.5h17M3.5 14.5h17M9.5 9.5v10"/>',
  chart: '<path d="M4 19h16"/><path d="M6 15l4-4 3 3 5-6"/>',
  archive: '<rect x="3.5" y="4" width="17" height="5" rx="1.5"/><path d="M5 9v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M10 13h4"/>',
  sliders: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
  bolt: '<path d="M13 2.5 4.5 13.5H12l-1 8 8.5-11H12z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  down: '<path d="M12 4v12M7 11l5 5 5-5"/><path d="M4 20h16"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  send: '<path d="M21 3 10 14"/><path d="M21 3l-7 18-4-7-7-4z"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  alert: '<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 2.6 17.2A2 2 0 0 0 4.3 20h15.4a2 2 0 0 0 1.7-2.8L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3M15 8l2 2"/>',
  edit: '<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m4 7 8 6 8-6"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
  grip: '<circle cx="9" cy="6" r="1.2"/><circle cx="15" cy="6" r="1.2"/><circle cx="9" cy="12" r="1.2"/><circle cx="15" cy="12" r="1.2"/><circle cx="9" cy="18" r="1.2"/><circle cx="15" cy="18" r="1.2"/>',
  calc: '<rect x="5" y="2.5" width="14" height="19" rx="2.5"/><path d="M8.5 6.5h7"/><path d="M8.5 11h.01M12 11h.01M15.5 11h.01M8.5 14.5h.01M12 14.5h.01M15.5 14.5h.01M8.5 18h.01M12 18h.01M15.5 18h.01"/>',
  copy: '<rect x="8.5" y="8.5" width="12" height="12" rx="2.5"/><path d="M15.5 8.5V6a2.5 2.5 0 0 0-2.5-2.5H6A2.5 2.5 0 0 0 3.5 6v7A2.5 2.5 0 0 0 6 15.5h2.5"/>',
  doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6"/><path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4.5h6V7"/>'
};
const ic = (n, c = 'i') => `<svg class="${c}" viewBox="0 0 24 24" aria-hidden="true">${I[n] || ''}</svg>`;

/* ---------- état ---------- */
const S = {
  user: null, email: '', nom: '', role: null, admin: false,
  grilles: [], params: null, journal: [],
  tab: 'grille', segment: 'tous', nouvelle: false, draft: null, enregistrement: null,
  edit: null, editTva: null, editRaw: {},
  chart: { produits: new Set(store.get('gt-chart-produits', ['FOD_O', 'GNR_AGRI_O'])), palier: store.get('gt-chart-palier-min', null), mesure: store.get('gt-chart-mesure', 'ttc'), periode: store.get('gt-chart-periode', '3m'), famille: store.get('gt-chart-famille', 'fioul') },
  archAnnee: 'tout', archDate: null, histFiltre: 'tout'
};
/* Vues de la page (une <section data-view> chacune). La navigation (rail, barre mobile, sous-onglets, adresses,
   recherche) est dans js/nav.js : elle choisit une adresse (#grilles/produits…) qui affiche l'une de ces vues. */
const VUES = ['grille', 'tp', 'spec', 'mp', 'cotations', 'donnees', 'archives', 'historique', 'rappels'];
const courante = () => S.grilles[0] || null;
const precedente = () => S.grilles[1] || null;
/* Ordre des grilles : 1 = en vigueur, 2 = précédente (base des variations), puis le reste.
   Automatique : la période qui commence le plus tard d'abord. Un administrateur peut forcer 1 et/ou 2
   (gt_parametres.grille_en_vigueur_id / grille_precedente_id, partagés par tous les utilisateurs). */
function trier() {
  const auto = [...S.grilles].sort((a, b) => a.debut < b.debut ? 1 : a.debut > b.debut ? -1 : (new Date(b.cree_le) - new Date(a.cree_le)) || b.id - a.id);
  const p = S.params || {}, pick = id => id ? auto.find(g => g.id === id) || null : null;
  const v = pick(p.grille_en_vigueur_id), pr = pick(p.grille_precedente_id);
  const reste = auto.filter(g => g !== v && g !== pr);
  const un = v || reste.shift(), deux = pr || reste.shift();
  S.grilles = [un, deux, ...reste].filter(Boolean);
  S.manuel = { 1: !!v, 2: !!pr };
}
const PRODUIT = Object.fromEntries(C.PRODUITS.map(p => [p.k, p]));

/* ---------- mouvement ---------- */
function animOut(el, y = -6, d = 180) { if (!el || el.hidden) return Promise.resolve(); el.getAnimations().forEach(a => a.cancel()); return el.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateY(${RM ? 0 : y}px)` }], { duration: RM ? 140 : d, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' }).done; }
function stagger(scope) { $$('[data-st]', scope).filter(k => !k.hidden && k.offsetParent !== null).slice(0, 10).forEach((k, i) => k.animate([{ opacity: 0, transform: `translateY(${RM ? 0 : 16}px)` }, { opacity: 1, transform: 'none' }], { duration: RM ? 200 : 560, delay: RM ? 0 : 60 + i * 60, easing: EASE, fill: 'backwards' })); }
function place(p, b, instant) { if (!p) return; if (!b) { p.style.opacity = 0; return; } if (instant) p.classList.add('no-tr'); p.style.width = b.offsetWidth + 'px'; p.style.height = b.offsetHeight + 'px'; p.style.transform = `translate(${b.offsetLeft}px,${b.offsetTop}px)`; p.style.opacity = 1; if (instant) { void p.offsetWidth; p.classList.remove('no-tr'); } }
function setupGlide(box) { if (box._g) { if (!box.contains(box._g)) box.prepend(box._g); return; } const g = document.createElement('span'); g.className = 'glider'; box.prepend(g); box._g = g; let shown = false;
  box.addEventListener('pointerover', e => { const b = e.target.closest('button'); if (!b || !box.contains(b) || !FINE) return; if (b.classList.contains('on')) { g.style.opacity = 0; shown = false; return; } place(g, b, !shown); shown = true; });
  box.addEventListener('pointerleave', () => { g.style.opacity = 0; shown = false; }); }
/* L'indicateur doit survivre à un innerHTML (sinon le bouton actif, texte blanc, devient invisible) et se replacer
   quand le segment change de taille ou devient visible (onglet masqué au premier rendu). */
const roInd = typeof ResizeObserver === 'function' ? new ResizeObserver(es => es.forEach(e => { const b = e.target; if (b._ind) place(b._ind, $('button.on', b), true); })) : null;
function setupInd(box) {
  if (!box._ind) { const p = document.createElement('span'); p.className = 'ind'; box._ind = p; if (roInd) roInd.observe(box); }
  if (!box.contains(box._ind)) box.prepend(box._ind);
  return box._ind;
}
addEventListener('resize', () => $$('.seg,.tabs,.rail-nav').forEach(b => { if (b._ind) place(b._ind, $('button.on', b), true); }));

/* Segment animé générique : items [[clé, libellé, couleur?]] */
function seg(box, items, actif, surChoix) {
  box.innerHTML = items.map(([k, l, c]) => `<button type="button" data-k="${esc(k)}" class="${String(k) === String(actif) ? 'on' : ''}" role="tab" aria-selected="${String(k) === String(actif)}">${c ? `<span class="dot" style="background:${c}"></span>` : ''}${esc(l)}</button>`).join('');
  setupInd(box); setupGlide(box);
  requestAnimationFrame(() => place(box._ind, $('button.on', box), true));
  box.onclick = e => { const b = e.target.closest('button[data-k]'); if (!b || b.classList.contains('on')) return;
    $$('button', box).forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', x === b); }); place(box._ind, b, false); surChoix(b.dataset.k); };
}

let magEl = null;
if (FINE) document.addEventListener('pointermove', e => { const el = e.target.closest('.btn,.icon-btn,.mag'); if (el !== magEl) { if (magEl) magEl.style.transform = ''; magEl = el; } if (!el) return; const r = el.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; el.style.setProperty('--mx', x + 'px'); el.style.setProperty('--my', y + 'px'); if (el.classList.contains('mag') && !RM) el.style.transform = `translate(${((x / r.width - .5) * 8).toFixed(2)}px,${((y / r.height - .5) * 6).toFixed(2)}px)`; }, { passive: true });
document.addEventListener('pointerdown', e => { const b = e.target.closest('.btn,.icon-btn'); if (!b) return; b.classList.add('pressed'); const up = () => { b.classList.remove('pressed'); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); }; addEventListener('pointerup', up); addEventListener('pointercancel', up); });

let toastT; function toast(m, i = 'check') { const t = $('#toast'); t.innerHTML = ic(i) + `<span>${esc(m)}</span>`; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 3200); }

/* thème : onde circulaire depuis l'angle supérieur droit */
function syncTheme() {
  const l = root.dataset.theme === 'dark' ? 'Passer en mode clair' : 'Passer en mode sombre';
  $$('.theme-btn').forEach(b => { b.setAttribute('aria-label', l); const t = $('.lib', b); if (t) t.textContent = root.dataset.theme === 'dark' ? 'Mode clair' : 'Mode sombre'; });
}
function setTheme(next) { const apply = () => { root.dataset.theme = next; store.set('hy-theme', next); syncTheme(); if (S.tab === 'donnees') { renderChart(); renderVariations(); } };
  if (!document.startViewTransition || RM) { root.classList.add('soft-swap'); apply(); setTimeout(() => root.classList.remove('soft-swap'), 760); return; }
  const vt = document.startViewTransition(apply);
  vt.ready.then(() => { const r = Math.hypot(innerWidth, innerHeight); root.animate({ clipPath: ['circle(0px at 100% 0%)', `circle(${r}px at 100% 0%)`] }, { duration: 950, easing: 'cubic-bezier(.65,0,.35,1)', pseudoElement: '::view-transition-new(root)' }); }).catch(() => {});
  vt.finished.catch(() => {}); }
const basculerTheme = () => setTheme(root.dataset.theme === 'dark' ? 'light' : 'dark');
$$('.theme-btn').forEach(b => b.onclick = basculerTheme);

/* ---------- formats ---------- */
const eur = n => n === null || n === undefined ? '' : C.format(n) + ' €';
const dateHeure = iso => { const d = new Date(iso); return { j: d.toLocaleDateString('fr-FR'), h: d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }).replace(':', ' h ') }; };
const periode = g => `du ${C.dateFr(g.debut)} au ${C.dateFr(g.fin)}`;
const isoJour = d => { const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const ajouterJours = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return isoJour(d); };
const ROLE_L = { admin: 'Administrateur', lecteur: 'Lecture seule' };
function msgErreur(e, defaut) { const m = (e && (e.message || e.error_description)) || ''; if (/JWT|session/i.test(m)) return 'Session expirée : rechargez la page pour vous reconnecter.'; return m && !/fetch|network/i.test(m) ? m : defaut; }

/* =====================================================================
   NAVIGATION
   ===================================================================== */
let viewTok = 0;
/* Affiche une vue avec un fondu (sortie de l'ancienne, entrée échelonnée de la nouvelle). Appelée par naviguer() (js/nav.js). */
async function afficherVue(tab, { instant } = {}) {
  if (!VUES.includes(tab)) tab = 'grille';
  if (tab === S.tab && !instant) { if (tab === 'grille' && S.nouvelle) fermerNouvelle(); return; }
  const prev = S.tab; S.tab = tab; const tok = ++viewTok;
  const from = $('#v-' + prev); if (!instant && prev !== tab) await animOut(from);
  if (tok !== viewTok) return;
  renderTab(tab);
  $$('main > .view').forEach(v => v.hidden = v.dataset.view !== tab);
  scrollTo({ top: 0, behavior: 'instant' });
  const to = $('#v-' + tab); to.getAnimations().forEach(a => a.cancel());
  requestAnimationFrame(() => $$('.seg', to).forEach(b => { if (b._ind) place(b._ind, $('button.on', b), true); }));
  stagger(to);
}
function renderTab(tab) {
  if (tab === 'grille') { if (S.enregistrement) { S.nouvelle = false; S.enregistrement = null; } renderGrille(); } // revenir sur l'onglet après un enregistrement montre la grille en vigueur
  else if (tab === 'tp') renderTP();
  else if (tab === 'spec') renderSpec();
  else if (tab === 'mp') renderMP();
  else if (tab === 'cotations') renderCotations();
  else if (tab === 'donnees') renderDonnees();
  else if (tab === 'archives') renderArchives();
  else if (tab === 'calcul') renderCalcul();
  else if (tab === 'historique') renderHistorique();
  else if (tab === 'rappels') renderRappels();
}

/* =====================================================================
   TABLEAU DE GRILLE (onglet Grille, aperçu, archives)
   ===================================================================== */
function tableauProduits(lignes, { avant = null, segment = 'tous', idSt = true, paliers = C.PALIERS_DEFAUT } = {}) {
  const libP = i => C.libPalier(paliers[i]);
  const prev = avant ? Object.fromEntries(avant.map(l => [l.id, l])) : null;
  const dep = C.depannage(lignes, paliers);   // forfait dépannage journée (null si la grille n'a pas de palier 100-499 L)
  const ligneDep = k => {
    const d = dep && dep.find(x => x.produit === k);
    if (!d) return '';
    const lib = `<td class="pal"><span class="dep-t">${ic('bolt')}Forfait dépannage journée</span><small>Livraison le jour même · tout volume</small></td>`;
    return d.mode === 'decideur'
      ? `<tr class="dep">${lib}<td class="dec r" colspan="2">Demande à décideur</td></tr>`
      : `<tr class="dep" title="Même tarif que les commandes de 100 à 499 litres, quel que soit le volume">${lib}<td class="r">${eur(d.ht)}</td><td class="r ttc">${eur(d.ttc)}</td></tr>`;
  };
  return `<div class="produits">${C.PRODUITS.map(p => {
    const ls = lignes.filter(l => l.produit === p.k).sort((a, b) => a.palier - b.palier);
    const seg = C.SEGMENTS.find(s => s.k === p.segment);
    const out = segment !== 'tous' && segment !== p.segment;
    return `<article class="prod glass ${out ? 'out' : ''}" data-seg="${p.segment}" ${idSt ? 'data-st' : ''}>
      <div class="prod-h"><span class="pastille" style="background:${p.couleur}" title="${esc(p.nomCouleur)}"></span>
        <div class="t"><b>${esc(p.nom)}</b><span>Code ${p.code} · ${esc(seg.nom)}</span></div></div>
      <table class="g"><thead><tr><th>Quantité (m³)</th><th class="r">Prix HT</th><th class="r">Prix TTC</th></tr></thead><tbody>
      ${ls.map(l => {
        if (l.mode === 'decideur') return `<tr class="dec"><td>${esc(libP(l.palier))}</td><td class="dec r" colspan="2">Demande à décideur</td></tr>`;
        let d = '';
        if (prev && prev[l.id] && prev[l.id].ttc !== null && l.ttc !== null) d = deltaHTML(C.arrondi(l.ttc - prev[l.id].ttc));
        return `<tr class="${l.mode === 'ref' ? 'ref' : ''}"><td class="pal">${esc(libP(l.palier))}</td><td class="r">${eur(l.ht)}</td><td class="r ttc">${eur(l.ttc)}${d}</td></tr>`;
      }).join('')}${ligneDep(p.k)}</tbody></table></article>`;
  }).join('')}
  <article class="prod glass autres ${segment !== 'tous' && segment !== 'pro_tp' ? 'out' : ''}" data-seg="pro_tp" ${idSt ? 'data-st' : ''}>
    ${C.AUTRES.map(a => `<div class="prod-h"><span class="pastille" style="background:${a.couleur}"></span><div class="t"><b>${esc(a.nom)}</b><span>Code ${esc(a.code)}</span></div><span class="chip wait">Demande à décideur</span></div>`).join('')}
  </article></div>`;
}
/* Variation : flèche verte en hausse, rouge en baisse (même code couleur que le PDF) */
function deltaHTML(x, long) {
  const cls = x > 0 ? 'up' : x < 0 ? 'down' : 'eq';
  const fl = x > 0 ? '▲' : x < 0 ? '▼' : '=';
  return `<span class="delta ${cls}">${fl} ${x === 0 ? (long ? 'Inchangé' : '') : (x > 0 ? '+' : '−') + C.format(Math.abs(x)) + (long ? ' €' : '')}</span>`;
}
const indexDe = g => S.grilles.indexOf(g);
const precedenteDe = g => { const i = indexDe(g); return i >= 0 ? S.grilles[i + 1] || null : courante(); };
const actionsGrille = (g, petit) => !S.admin ? '' : petit
  ? `<button class="icon-btn sm mag" data-act="envoyer" data-id="${g.id}" aria-label="Envoyer par e-mail à l'équipe" title="Envoyer par e-mail à l'équipe">${ic('send')}</button>
     <button class="icon-btn sm mag" data-act="modifier" data-id="${g.id}" aria-label="Modifier la grille" title="Modifier la grille">${ic('edit')}</button>
     <button class="icon-btn sm mag danger" data-act="supprimer" data-id="${g.id}" aria-label="Supprimer la grille" title="Supprimer la grille">${ic('trash')}</button>`
  : `<button class="btn ghost sm mag" data-act="envoyer" data-id="${g.id}">${ic('send')}Envoyer par e-mail</button>
     <button class="btn ghost sm mag" data-act="modifier" data-id="${g.id}">${ic('edit')}Modifier</button>
     <button class="btn ghost sm mag danger" data-act="supprimer" data-id="${g.id}">${ic('trash')}Supprimer</button>`;

/* =====================================================================
   ONGLET GRILLE
   ===================================================================== */
function renderGrille() {
  const box = $('#grilleCourante'), g = courante();
  $('#nouvelle').hidden = !S.nouvelle; box.hidden = S.nouvelle;
  if (S.nouvelle) { renderNouvelle(); return; }
  if (!g) {
    box.innerHTML = `<div class="head glass" data-st><div class="txt"><span class="label">Grille tarifaire</span><h1 style="margin-top:8px">Aucune grille enregistrée</h1>
      <p>${S.admin ? 'Saisissez les deux prix de référence : toute la grille se calcule à partir d\'eux.' : 'La première grille apparaîtra ici dès qu\'un administrateur l\'aura enregistrée.'}</p></div>
      ${S.admin ? `<div class="btn-row"><button class="btn lg mag" data-act="nouvelle">${ic('plus')}Créer la première grille</button></div>` : ''}</div>
      ${referentielHTML()}`;
    return;
  }
  const { j, h } = dateHeure(g.cree_le), p = precedente();
  const modif = g.modifie_le ? ` Modifiée le ${dateHeure(g.modifie_le).j} à ${dateHeure(g.modifie_le).h} par ${esc(g.modifie_par_email || '')}.` : '';
  box.innerHTML = `
    <div class="head glass" data-st>
      <div class="txt"><span class="label">Grille en vigueur${S.manuel && S.manuel[1] ? ' · choisie à la main' : ''}</span><h1 style="margin-top:8px"><span data-nom-outil>${esc(window.HYM_NOM_OUTIL ? HYM_NOM_OUTIL() : 'Grille tarifaire')}</span></h1>
        <p>Enregistrée le ${j} à ${h} par ${esc(g.cree_par_email)}.${modif} Prix en € par m³, TVA ${C.format(g.tva, 0)} %.</p>
        ${S.admin ? `<div class="btn-row" style="margin-top:14px">${actionsGrille(g)}</div>` : ''}</div>
      <div class="btn-row"><button class="btn ghost mag" data-act="mode-calcul">${ic('sliders')}Mode de calcul</button>
        <button class="btn ghost mag" data-act="pdf" data-id="${g.id}">${ic('down')}Télécharger le PDF</button>
        ${S.admin ? `<button class="btn mag" data-act="nouvelle">${ic('plus')}Nouvelle grille</button>` : ''}</div>
    </div>
    ${typeof ctaSimulateur === 'function' ? ctaSimulateur() : ''}
    <div class="stats" data-st>
      <div class="tile stat periode"><span>Période d'effectivité</span><b>${C.dateFr(g.debut)} → ${C.dateFr(g.fin)}</b><small>${esc(etatPeriode(g))}</small></div>
      <div class="tile stat"><span>Prix de référence fioul · PRFOD TTC</span><b>${eur(g.prfod_ttc)}</b><small>${deltaTexte(g.prfod_ttc, p && p.prfod_ttc)}</small></div>
      <div class="tile stat"><span>Prix de référence GNR · PRGNR TTC</span><b>${eur(g.prgnr_ttc)}</b><small>${deltaTexte(g.prgnr_ttc, p && p.prgnr_ttc)}</small></div>
      <div class="tile stat"><span>Montant TICPE GNR ${g.ticpe_annee} · TTC</span><b>${eur(g.ticpe_gnr)}</b><small>Soit ${eur(C.arrondi(g.ticpe_gnr / (1 + g.tva / 100)))} HT · ajouté aux GNR TP</small></div>
    </div>
    <div data-st><div class="seg glass glide" id="segClient" aria-label="Clientèle"></div></div>
    <div id="tableCourante">${tableauProduits(g.lignes, { avant: p && p.lignes, segment: S.segment, paliers: C.paliersDe(g) })}</div>
    ${referentielHTML()}`;
  seg($('#segClient'), [['tous', 'Toute la grille'], ...C.SEGMENTS.map(s => [s.k, s.nom])], S.segment, k => {
    S.segment = k;
    $$('#tableCourante .prod').forEach(p => {
      const show = k === 'tous' || p.dataset.seg === k;
      if (show && p.classList.contains('out')) { p.classList.remove('out'); p.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: RM ? 120 : 420, easing: EASE }); }
      else if (!show) p.classList.add('out');
    });
  });
}
function etatPeriode(g) {
  const auj = isoJour(new Date());
  if (auj < g.debut) return 'Commence dans ' + Math.round((new Date(g.debut) - new Date(auj)) / 864e5) + ' j';
  if (auj > g.fin) return 'Période terminée : pensez à enregistrer la suivante';
  const r = Math.round((new Date(g.fin) - new Date(auj)) / 864e5);
  return r === 0 ? 'Dernier jour de validité' : `Encore ${r} jour${r > 1 ? 's' : ''}`;
}
function deltaTexte(v, p) {
  if (p === null || p === undefined) return 'Première grille';
  const x = C.arrondi(v - p);
  return x === 0 ? deltaHTML(0, true) + ' depuis la précédente' : deltaHTML(x, true) + ' depuis la précédente';
}
function referentielHTML() {
  return `<div class="ref-legend" data-st>
    ${C.SEGMENTS.map(s => `<div class="tile"><b>${esc(s.nom)}</b><ul>${s.produits.map(k => { const p = PRODUIT[k]; return `<li><span class="dot" style="background:${p.couleur}"></span><span>${esc(p.nom)} · code ${p.code}</span></li>`; }).join('')}
      ${s.k === 'pro_tp' ? C.AUTRES.map(a => `<li><span class="dot" style="background:${a.couleur}"></span><span>${esc(a.nom)} · code ${esc(a.code)} · sur demande</span></li>`).join('') : ''}</ul></div>`).join('')}
    <div class="tile" style="grid-column:1 / -1"><b>Codes dépôt</b><ul style="flex-direction:row;flex-wrap:wrap;gap:8px 24px">${C.DEPOTS.map(d => `<li><span class="chip wait">${d.code}</span>${esc(d.nom)}</li>`).join('')}</ul></div>
  </div>`;
}

/* ---------- nouvelle grille, ou modification d'une grille existante ---------- */
const montantSaisie = n => C.format(n).replace(/\s/g, '');
function ouvrirNouvelle() {
  if (!S.admin) return;
  const g = courante(), auj = isoJour(new Date());
  const debut = g && g.fin >= auj ? ajouterJours(g.fin, 1) : auj;
  S.draft = { id: null, prfod: '', prgnr: '', ticpe: montantSaisie(g ? g.ticpe_gnr : C.TICPE_DEFAUT), annee: String(Number(debut.slice(0, 4))), debut, fin: ajouterJours(debut, 6), envoyer: true };
  S.enregistrement = null; S.nouvelle = true;
  if (S.tab !== 'grille') go('grille'); else transitionGrille();
}
function ouvrirModification(g) {
  if (!S.admin || !g) return;
  fermerToutes();
  S.draft = { id: g.id, prfod: montantSaisie(g.prfod_ttc), prgnr: montantSaisie(g.prgnr_ttc), ticpe: montantSaisie(g.ticpe_gnr), annee: String(g.ticpe_annee), debut: g.debut, fin: g.fin, envoyer: false };
  S.enregistrement = null; S.nouvelle = true;
  if (S.tab !== 'grille') go('grille'); else transitionGrille();
}
function fermerNouvelle() { S.nouvelle = false; S.enregistrement = null; transitionGrille(); }
async function transitionGrille() {
  const v = $('#v-grille'); await animOut(v); v.getAnimations().forEach(a => a.cancel());
  renderGrille(); scrollTo({ top: 0, behavior: 'instant' }); stagger(v);
}
function lireDraft() {
  const d = S.draft, e = {};
  const prfod = C.lireMontant(d.prfod), prgnr = C.lireMontant(d.prgnr), ticpe = C.lireMontant(d.ticpe), annee = Number(d.annee);
  if (d.prfod && (prfod === null || prfod <= 0)) e.prfod = 'Montant en euros, deux décimales au maximum (ex. 1150,50).';
  if (d.prgnr && (prgnr === null || prgnr <= 0)) e.prgnr = 'Montant en euros, deux décimales au maximum (ex. 980,25).';
  if (ticpe === null) e.ticpe = 'Montant en euros, positif ou nul.';
  if (!Number.isInteger(annee) || annee < 2020 || annee > 2100) e.annee = 'Année sur quatre chiffres.';
  if (!d.debut || !d.fin) e.periode = 'Choisissez les deux dates.';
  else if (d.fin < d.debut) e.periode = 'La fin doit suivre le début.';
  const ok = { prfod: prfod > 0 && !e.prfod, prgnr: prgnr > 0 && !e.prgnr, ticpe: !e.ticpe && !e.annee, periode: !e.periode };
  return { prfod, prgnr, ticpe, annee, e, ok, complet: Object.values(ok).every(Boolean) };
}
/* Contexte de la saisie : grille modifiée (son mode de calcul et sa TVA) et grille de comparaison */
function contexteDraft() {
  const g = S.draft.id ? S.grilles.find(x => x.id === S.draft.id) : null;
  return g
    ? { g, formules: g.formules, paliers: C.paliersDe(g), tva: +g.tva, compare: precedenteDe(g), libCompare: 'grille précédente' }
    : { g: null, formules: S.params && S.params.formules, paliers: C.paliersDe(S.params), tva: S.params ? +S.params.tva : C.TVA_DEFAUT, compare: courante(), libCompare: 'grille en vigueur' };
}
function renderNouvelle() {
  const box = $('#nouvelle');
  if (S.enregistrement) { renderEnregistrement(box); return; }
  const d = S.draft, ctx = contexteDraft(), cmp = ctx.compare;
  const rappel = k => cmp ? `<span class="rappel">${ctx.g ? 'Grille précédente' : 'Grille en vigueur'} : <b>${eur(cmp[k])}</b>${ctx.g ? '' : ` <button type="button" class="lien" data-reprendre="${k}">Reprendre</button>`}</span>` : '<span class="rappel">Aucune grille précédente</span>';
  box.innerHTML = `
    <div class="head glass" data-st>
      <div class="txt"><span class="label">${ctx.g ? 'Modifier une grille' : 'Nouvelle grille'}</span>
        <h1 style="margin-top:8px">${ctx.g ? `Grille du ${C.dateFr(ctx.g.debut)} au ${C.dateFr(ctx.g.fin)}` : 'Deux prix, et la grille se calcule'}</h1>
        <p>${ctx.g ? 'Corrigez les prix de référence, la TICPE ou la période. Les prix sont recalculés avec le mode de calcul de cette grille, et la modification est consignée dans l\'historique.' : 'Saisissez PRFOD et PRGNR TTC. Virgule ou point pour les centimes : 1150,50 et 1150.50 donnent le même prix.'}</p></div>
      <div class="progress"><div class="ring-p"><svg viewBox="0 0 100 100"><circle class="trk" cx="50" cy="50" r="42"/><circle class="val" id="nRing" cx="50" cy="50" r="42" stroke-dasharray="263.9" stroke-dashoffset="263.9"/></svg>
        <div class="c"><div><b id="nPct">0</b><span>sur 4</span></div></div></div></div>
    </div>
    <div class="editor">
      <div class="step-c glass" data-st><span class="label">Étape 1 · Prix de référence</span><h3>Prix TTC du palier ${esc(palierRef(ctx.formules, ctx.paliers))}</h3><p>Toutes les autres lignes en découlent.</p>
        <div class="fields">
          <label class="field">PRFOD TTC · fioul ordinaire<div class="money"><input class="in big" id="nPrfod" inputmode="decimal" autocomplete="off" value="${esc(d.prfod)}" placeholder="0,00"><em>€ / m³</em></div>${rappel('prfod_ttc')}<span class="err" id="ePrfod"></span></label>
          <label class="field">PRGNR TTC · GNR agricole ordinaire<div class="money"><input class="in big" id="nPrgnr" inputmode="decimal" autocomplete="off" value="${esc(d.prgnr)}" placeholder="0,00"><em>€ / m³</em></div>${rappel('prgnr_ttc')}<span class="err" id="ePrgnr"></span></label>
        </div></div>
      <div class="step-c glass" data-st><span class="label">Étape 2 · TICPE et période</span><h3>Ce qui change moins souvent</h3><p>${ctx.g ? 'Valeurs actuelles de cette grille.' : 'Pré-rempli depuis la grille précédente.'}</p>
        <div class="fields">
          <label class="field">Montant TICPE sur le GNR, TTC<div class="money"><input class="in" id="nTicpe" inputmode="decimal" autocomplete="off" value="${esc(d.ticpe)}"><em>€ / m³</em></div><span class="hint" id="hTicpe"></span><span class="err" id="eTicpe"></span></label>
          <label class="field">Année N de la TICPE<input class="in" id="nAnnee" inputmode="numeric" maxlength="4" value="${esc(d.annee)}"><span class="err" id="eAnnee"></span></label>
          <label class="field">Prix valables du<input class="in" type="date" id="nDebut" value="${esc(d.debut)}"></label>
          <label class="field">au<input class="in" type="date" id="nFin" value="${esc(d.fin)}"><span class="err" id="ePeriode"></span></label>
        </div></div>
    </div>
    <div class="head glass" data-st style="padding:24px 32px">
      <div class="txt"><span class="label">Étape 3 · Vérifier et enregistrer</span><h2 style="margin-top:6px">Aperçu de la grille</h2>
        <p>${ctx.g ? 'Les écarts affichés sont calculés par rapport à la grille précédente.' : 'L\'enregistrement archive la grille, qui devient la grille en vigueur pour tous les utilisateurs de l\'outil.'}</p>
        <label class="envoi-case"><input type="checkbox" id="nEnvoi" ${d.envoyer ? 'checked' : ''}><span><b>${ctx.g ? 'Envoyer un rectificatif par e-mail' : 'Envoyer la grille par e-mail à l\'équipe'}</b> <span id="nEnvoiNb">${libDest()}</span></span></label>
        <div class="envoi-com" id="nComBox" ${d.envoyer ? '' : 'hidden'}>${champCommentaire('nCom', d.commentaire || '')}</div></div>
      <div class="btn-row"><button class="btn ghost mag" data-act="annuler-nouvelle">Annuler</button><button class="btn lg mag" id="nSave" disabled>${ic('check')}${ctx.g ? 'Enregistrer les modifications' : 'Enregistrer la grille tarifaire'}</button></div>
    </div>
    <div id="nApercu"></div>`;
  const bind = (id, k) => { const el = $('#' + id); el.addEventListener('input', () => { S.draft[k] = el.value; majApercu(); }); el.addEventListener('blur', () => majApercu(true)); };
  bind('nPrfod', 'prfod'); bind('nPrgnr', 'prgnr'); bind('nTicpe', 'ticpe'); bind('nAnnee', 'annee'); bind('nDebut', 'debut'); bind('nFin', 'fin');
  $('#nDebut').addEventListener('change', () => { if (S.draft.fin < S.draft.debut) { S.draft.fin = ajouterJours(S.draft.debut, 6); $('#nFin').value = S.draft.fin; } S.draft.annee = S.draft.debut.slice(0, 4); $('#nAnnee').value = S.draft.annee; majApercu(); });
  $$('[data-reprendre]', box).forEach(b => b.onclick = e => { e.preventDefault(); const k = b.dataset.reprendre, v = montantSaisie(cmp[k]), id = k === 'prfod_ttc' ? 'nPrfod' : 'nPrgnr';
    S.draft[k === 'prfod_ttc' ? 'prfod' : 'prgnr'] = v; $('#' + id).value = v; majApercu(); $('#' + id).focus(); });
  $('#nSave').onclick = enregistrerGrille;
  $('#nEnvoi').onchange = e => { S.draft.envoyer = e.target.checked; montrerCommentaire($('#nComBox'), e.target.checked); };
  lierCommentaire('nCom', v => { S.draft.commentaire = v; });
  majApercu();
  setTimeout(() => $('#nPrfod') && $('#nPrfod').focus({ preventScroll: true }), RM ? 0 : 500);
}
function majApercu(surSortie) {
  const r = lireDraft(), ctx = contexteDraft();
  const err = (id, champ, msg) => { const el = $('#' + id); if (!el) return; const montrer = msg && (surSortie || el.textContent); el.textContent = montrer ? msg : ''; const inp = champ && $('#' + champ); if (inp) inp.classList.toggle('bad', !!montrer); };
  err('ePrfod', 'nPrfod', r.e.prfod); err('ePrgnr', 'nPrgnr', r.e.prgnr); err('eTicpe', 'nTicpe', r.e.ticpe); err('eAnnee', 'nAnnee', r.e.annee); err('ePeriode', 'nFin', r.e.periode);
  $('#hTicpe').textContent = r.ticpe !== null ? `Soit ${eur(C.arrondi(r.ticpe / (1 + ctx.tva / 100)))} HT, ajouté aux 6 lignes GNR TP.` : '';
  const n = Object.values(r.ok).filter(Boolean).length;
  $('#nPct').textContent = n; $('#nRing').style.strokeDashoffset = 263.9 * (1 - n / 4);
  $('#nSave').disabled = !r.complet;
  const ap = $('#nApercu');
  if (!(r.ok.prfod && r.ok.prgnr) || !ctx.formules) { ap.innerHTML = `<div class="panel glass empty"><span class="ic">${ic('table')}</span><h3>L'aperçu apparaît après la saisie des deux prix</h3><p>Chaque ligne se calcule selon le mode de calcul en vigueur, visible dans l'onglet « Mode de calcul ».</p></div>`; return; }
  try {
    const lignes = C.calculer(ctx.formules, { prfod: r.prfod, prgnr: r.prgnr, ticpe: r.ticpe || 0, tva: ctx.tva });
    ap.innerHTML = tableauProduits(lignes, { avant: ctx.compare && ctx.compare.lignes, idSt: false, paliers: ctx.paliers });
  } catch (e) { ap.innerHTML = `<div class="panel glass empty"><span class="ic">${ic('alert')}</span><h3>Mode de calcul incohérent</h3><p>${esc(e.message)}</p></div>`; }
}
async function enregistrerGrille() {
  const r = lireDraft(); if (!r.complet) { majApercu(true); return; }
  const id = S.draft.id, lib = id ? 'Enregistrer les modifications' : 'Enregistrer la grille tarifaire';
  const btn = $('#nSave'); btn.disabled = true; btn.innerHTML = '<span class="spin" style="border-top-color:#fff"></span>Enregistrement';
  const args = { p_prfod: r.prfod, p_prgnr: r.prgnr, p_ticpe: r.ticpe, p_annee: r.annee, p_debut: S.draft.debut, p_fin: S.draft.fin };
  const { data, error } = id ? await sb.rpc('gt_modifier_grille', { p_id: id, ...args }) : await sb.rpc('gt_enregistrer_grille', args);
  if (error || !data) { btn.disabled = false; btn.innerHTML = ic('check') + lib; toast(msgErreur(error, 'Enregistrement impossible. Vérifiez votre connexion puis réessayez.'), 'alert'); return; }
  const g = Array.isArray(data) ? data[0] : data;
  if (id) { const i = S.grilles.findIndex(x => x.id === id); if (i >= 0) S.grilles[i] = g; }
  else { S.grilles.unshift(g); if (S.params) { S.params.grille_en_vigueur_id = null; S.params.grille_precedente_id = null; } } // la base remet l'ordre en automatique
  trier();
  const envoyer = !!S.draft.envoyer;
  const commentaire = (S.draft.commentaire || '').trim();
  S.enregistrement = { g, modif: !!id, envoi: envoyer ? 'cours' : null, commentaire };
  await transitionGrille();
  if (envoyer) await envoyerGrille(g, id ? 'modification' : 'nouvelle', commentaire);
  else chargerJournal();
}

/* ---------- envoi par e-mail aux équipes internes ----------
   La page génère le PDF (le même que « Télécharger le PDF ») et appelle la fonction Edge gt-envoi.
   Destinataires calculés par la base (gt_destinataires : collaborateurs actifs ayant accès à l'outil) ;
   la page ne fait que les afficher. Envoi depuis appro@hympyr.fr par Microsoft 365. */
const libDest = () => S.dest ? `(${S.dest.length} personne${S.dest.length > 1 ? 's' : ''} ayant accès à l'outil)` : '(personnes ayant accès à l\'outil)';
async function chargerDestinataires() {
  if (!S.admin) return;
  const { data, error } = await sb.rpc('gt_destinataires');
  S.dest = error ? null : (data || []);
  const el = $('#nEnvoiNb'); if (el) el.textContent = libDest();
}
/* Commentaire de la direction : texte simple, 1 000 caractères au plus, affiché en encadré en haut de l'e-mail.
   La variation fioul / GNR par rapport à la grille de comparaison (celle du PDF) est ajoutée par la fonction. */
const COM_MAX = 1000;
const champCommentaire = (id, val) => `<label class="field envoi-com-f"><span>Commentaire de la direction <span class="opt">· facultatif</span></span>
  <textarea class="in" id="${id}" maxlength="${COM_MAX}" rows="4" placeholder="Tendance du marché, conseil aux commerciaux, information pratique… Laissé vide, l'e-mail ne contient que la grille et la variation des prix.">${esc(val)}</textarea>
  <span class="hint"><span id="${id}N">${val.length}</span> / ${COM_MAX} · la variation fioul et GNR par rapport à la grille précédente est ajoutée automatiquement.</span></label>`;
function lierCommentaire(id, surSaisie) {
  const t = $('#' + id); if (!t) return;
  t.addEventListener('input', () => { $('#' + id + 'N').textContent = t.value.length; if (surSaisie) surSaisie(t.value); });
}
function montrerCommentaire(box, oui) {
  if (!box) return;
  if (!oui) { box.animate([{ opacity: 1 }, { opacity: 0 }], { duration: RM ? 0 : 180, easing: EASE }).done.then(() => { box.hidden = true; }); return; }
  box.hidden = false;
  box.animate([{ opacity: 0, transform: 'translateY(-6px)' }, { opacity: 1, transform: 'none' }], { duration: RM ? 0 : 320, easing: EASE });
}
async function envoyerGrille(g, motif, commentaire = '') {
  const maj = etat => { if (S.enregistrement && S.enregistrement.g.id === g.id) { S.enregistrement.envoi = etat; const z = $('#envoiEtat'); if (z) z.outerHTML = etatEnvoiHTML(); } };
  maj('cours');
  let res = { ok: false, message: 'Envoi impossible. Vérifiez votre connexion puis réessayez.' };
  try {
    let pdf;
    try { pdf = await GT_PDF.generer(g, precedenteDe(g)); }
    catch (e) { throw new Error('Le PDF n\'a pas pu être créé : vérifiez votre connexion internet puis réessayez.'); }
    const { data: { session } } = await sb.auth.getSession();
    const r = await fetch(SB_URL + '/functions/v1/gt-envoi', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: SB_KEY, Authorization: 'Bearer ' + (session && session.access_token) },
      body: JSON.stringify({ grille_id: g.id, pdf: pdf.base64, nom_fichier: pdf.nom, motif, precedente_id: (precedenteDe(g) || {}).id || null, commentaire: String(commentaire || '').slice(0, COM_MAX) })
    });
    res = await r.json().catch(() => ({ ok: false, message: r.status === 404 ? 'Envoi pas encore installé (fonction gt-envoi absente).' : `Erreur ${r.status}.` }));
  } catch (e) { if (e && /PDF/.test(e.message)) res.message = e.message; }
  const x = S.grilles.find(y => y.id === g.id);
  if (x) { x.envoi_statut = res.ok ? 'envoye' : 'echec'; x.envoi_le = new Date().toISOString(); x.envoi_detail = res.ok ? `À ${res.nb} personnes` : res.message; if (res.ok) x.envoi_commentaire = String(commentaire || '').trim() || null; }
  maj(res.ok ? { ok: true, nb: res.nb } : { ok: false, message: res.message });
  if (res.ok) toast(`Grille envoyée par e-mail à ${res.nb} personnes`, 'send');
  else toast(res.message || 'L\'e-mail n\'est pas parti', 'alert');
  if (S.tab === 'archives' && !S.nouvelle) renderTab('archives');
  chargerJournal();
  return res.ok;
}
function demanderEnvoi(g) {
  if (!S.admin || !g) return;
  fermerToutes();
  $('#eTexte').textContent = `Grille du ${C.dateFr(g.debut)} au ${C.dateFr(g.fin)} · PRFOD ${eur(g.prfod_ttc)} · PRGNR ${eur(g.prgnr_ttc)}.${g.modifie_le ? ' Elle a été modifiée : l\'e-mail sera présenté comme un rectificatif.' : ''}${g.envoi_statut === 'envoye' ? ` Déjà envoyée le ${dateHeure(g.envoi_le).j}.` : ''}`;
  $('#eDest').textContent = S.dest ? `${S.dest.length} destinataire${S.dest.length > 1 ? 's' : ''} : ${S.dest.map(d => d.email).join(', ')}` : 'Destinataires : les collaborateurs actifs ayant accès à l\'outil.';
  $('#eOk').dataset.id = g.id;
  $('#eComBox').innerHTML = champCommentaire('eCom', g.envoi_commentaire || '');
  lierCommentaire('eCom');
  ouvrir($('#envoiOverlay'));
}
function etatEnvoiHTML() {
  const e = S.enregistrement && S.enregistrement.envoi;
  if (!e) return '<p id="envoiEtat" hidden></p>';
  if (e === 'cours') return `<p id="envoiEtat" class="envoi-etat"><span class="spin"></span>Envoi de la grille par e-mail à l'équipe…</p>`;
  if (e.ok) return `<p id="envoiEtat" class="envoi-etat ok">${ic('send')}Grille envoyée par e-mail à ${e.nb} personnes, depuis appro@hympyr.fr.</p>`;
  return `<p id="envoiEtat" class="envoi-etat err">${ic('alert')}<span>L'e-mail n'est pas parti : ${esc(e.message || 'erreur inconnue')}. La grille, elle, est bien enregistrée.</span>
    <button class="btn ghost sm mag" data-act="envoyer-confirme" data-id="${S.enregistrement.g.id}">Réessayer</button></p>`;
}
const chipEnvoi = g => g.envoi_statut === 'envoye' ? `<span class="chip" title="${esc(g.envoi_detail || '')}">${ic('send')}Envoyée le ${dateHeure(g.envoi_le).j}</span> `
  : g.envoi_statut === 'echec' ? `<span class="chip err" title="${esc(g.envoi_detail || '')}">Envoi échoué</span> ` : '';
function renderEnregistrement(box) {
  const { g, modif } = S.enregistrement;
  box.innerHTML = `<div class="done-card glass" data-st><div class="ok-c draw">${ic('check')}</div><span class="label">${modif ? 'Grille modifiée' : 'Grille enregistrée'}</span>
    <h1>Applicable ${esc(periode(g))}</h1><p>PRFOD ${eur(g.prfod_ttc)} · PRGNR ${eur(g.prgnr_ttc)} · TICPE ${eur(g.ticpe_gnr)}. ${modif ? 'Les prix sont recalculés et la modification est consignée dans l\'historique.' : 'La grille est archivée, consignée dans l\'historique et visible par tous les utilisateurs de l\'outil.'}</p>
    ${etatEnvoiHTML()}
    <div class="btn-row" style="justify-content:center;margin-top:8px">
      <button class="btn ghost mag" data-act="pdf" data-id="${g.id}">${ic('down')}Télécharger le PDF</button>
      <button class="btn mag" data-act="voir-courante">Voir la grille en vigueur</button></div></div>`;
}

/* ---------- suppression : confirmation explicite ---------- */
function demanderSuppression(g) {
  if (!S.admin || !g) return;
  fermerToutes();
  const ov = $('#supprOverlay');
  $('#sTexte').textContent = `Grille du ${C.dateFr(g.debut)} au ${C.dateFr(g.fin)} · PRFOD ${eur(g.prfod_ttc)} · PRGNR ${eur(g.prgnr_ttc)}.`;
  $('#sNote').textContent = g === courante() ? 'C\'est la grille en vigueur : après suppression, la grille de la période la plus récente devient la grille en vigueur.' : 'Elle disparaît des archives et de la courbe des prix.';
  $('#sOk').dataset.id = g.id;
  ouvrir(ov);
}
async function supprimerGrille(id) {
  const btn = $('#sOk'); btn.disabled = true; btn.textContent = 'Suppression';
  const { error } = await sb.rpc('gt_supprimer_grille', { p_id: id });
  btn.disabled = false; btn.innerHTML = ic('trash') + 'Supprimer la grille';
  if (error) { toast(msgErreur(error, 'Suppression impossible. Vérifiez votre connexion puis réessayez.'), 'alert'); return; }
  S.grilles = S.grilles.filter(x => x.id !== id);
  if (S.params) { if (S.params.grille_en_vigueur_id === id) S.params.grille_en_vigueur_id = null; if (S.params.grille_precedente_id === id) S.params.grille_precedente_id = null; }
  trier();
  await fermer($('#supprOverlay'));
  toast('Grille supprimée : une copie reste dans l\'historique');
  if (S.nouvelle && S.draft && S.draft.id === id) { S.nouvelle = false; S.enregistrement = null; }
  renderTab(S.tab); stagger($('#v-' + S.tab));
  chargerJournal();
}

/* =====================================================================
   ONGLET DONNÉES
   ===================================================================== */
let chart = null, chartVar = null;
/* Périodes de lecture : la fenêtre se termine aujourd'hui (ou au début de la dernière grille si elle est déjà publiée pour plus tard). */
const PERIODES = [['1s', '1S', { j: 7 }, '1 semaine'], ['1m', '1M', { m: 1 }, '1 mois'], ['3m', '3M', { m: 3 }, '3 mois'], ['6m', '6M', { m: 6 }, '6 mois'], ['1a', '1A', { m: 12 }, '1 an'], ['tout', 'Tout', null, 'tout l\'historique']];
if (!PERIODES.some(p => p[0] === S.chart.periode)) S.chart.periode = '3m';
if (!['fioul', 'gnr'].includes(S.chart.famille)) S.chart.famille = 'fioul';
const REF_LIGNE = { fioul: ['FOD_O', 'PRFOD'], gnr: ['GNR_AGRI_O', 'PRGNR'] }; // PRFOD = fioul ordinaire 1-2 m³, PRGNR = GNR agricole ordinaire 1-2 m³
const ms = iso => new Date(iso + 'T12:00:00').getTime();
const dateCourte = (t, an) => new Date(t).toLocaleDateString('fr-FR', an ? { month: 'short', year: '2-digit' } : { day: '2-digit', month: 'short' });
/* Le graphique suit un palier par sa quantité de début (ex. 1 m³) : d'une grille à l'autre la position d'un palier peut changer
   (ajout, suppression), sa quantité de début reste le repère commun. Une grille sans ce palier n'a pas de point. */
const prix = (g, k, min = palierChart()) => { if (!g) return null; const i = C.paliersDe(g).findIndex(p => p.min === min); const l = i < 0 ? null : g.lignes.find(x => x.produit === k && x.palier === i); return l ? l[S.chart.mesure] : null; };
const prixRef = (g, ref) => { const l = g && g.lignes.find(x => x.id === ref); return l ? l[S.chart.mesure] : null; };
/* Paliers proposés : ceux de la grille en vigueur qui ont au moins un prix calculé */
function palierOptions() {
  const g = courante(), src = g || S.params, ps = C.paliersDe(src), ls = g ? g.lignes : (S.params ? S.params.formules : []);
  return ps.filter((p, i) => ls.some(l => l.palier === i && l.mode !== 'decideur'));
}
function palierChart() {
  const ops = palierOptions();
  if (ops.some(p => p.min === S.chart.palier)) return S.chart.palier;
  const g = courante(), ref = g && g.lignes.find(l => l.id === 'PRFOD');
  return ref ? C.paliersDe(g)[ref.palier].min : (ops[0] ? ops[0].min : 1);
}
const libPalierChart = () => { const m = palierChart(); return C.libCourt(palierOptions().find(p => p.min === m) || { min: m, max: null }); };
/* Libellé du palier qui porte le prix de référence (PRFOD) : « 1 à 2 m³ » */
function palierRef(formules, paliers) { const f = (formules || []).find(x => x.id === 'PRFOD'); return f ? C.libCourt(paliers[f.palier]) : '1 à 2 m³'; }
const libPeriode = () => PERIODES.find(p => p[0] === S.chart.periode)[3];

function renderDonnees() {
  const box = $('#chartProduits');
  box.innerHTML = C.PRODUITS.map(p => `<button type="button" class="lchip ${S.chart.produits.has(p.k) ? 'on' : ''}" data-k="${p.k}" style="--c:${p.couleur}" aria-pressed="${S.chart.produits.has(p.k)}"><span class="dot" style="background:${p.couleur}"></span>${esc(p.nom)}</button>`).join('');
  box.onclick = e => { const b = e.target.closest('[data-k]'); if (!b) return; const k = b.dataset.k;
    if (S.chart.produits.has(k)) { if (S.chart.produits.size === 1) { toast('Gardez au moins un produit affiché', 'alert'); return; } S.chart.produits.delete(k); } else S.chart.produits.add(k);
    b.classList.toggle('on'); b.setAttribute('aria-pressed', S.chart.produits.has(k)); store.set('gt-chart-produits', [...S.chart.produits]); renderChart(); renderLecture(); };
  const tout = () => { renderChart(); renderLecture(); renderVariations(); };
  seg($('#chartPeriode'), PERIODES.map(([k, l]) => [k, l]), S.chart.periode, k => { S.chart.periode = k; store.set('gt-chart-periode', k); tout(); });
  seg($('#chartPalier'), palierOptions().map(p => [String(p.min), C.libCourt(p)]), String(palierChart()), k => { S.chart.palier = +k; store.set('gt-chart-palier-min', +k); renderChart(); renderLecture(); renderEvo(); });
  seg($('#chartMesure'), [['ttc', 'TTC'], ['ht', 'HT']], S.chart.mesure, k => { S.chart.mesure = k; store.set('gt-chart-mesure', k); tout(); renderEvo(); });
  seg($('#varFamille'), [['fioul', 'Fioul · PRFOD'], ['gnr', 'GNR · PRGNR']], S.chart.famille, k => { S.chart.famille = k; store.set('gt-chart-famille', k); renderVariations(); });
  tout(); renderEvo();
}
/* Une grille par date de début : si deux grilles commencent le même jour, la plus récemment enregistrée l'emporte. */
function serie() {
  const parJour = new Map();
  [...S.grilles].sort((a, b) => new Date(a.cree_le) - new Date(b.cree_le) || a.id - b.id).forEach(g => parJour.set(g.debut, g));
  return [...parJour.values()].sort((a, b) => a.debut < b.debut ? -1 : 1);
}
/* Grilles visibles dans la période choisie. La première est la grille en vigueur au début de la période (ancrée à cette date),
   pour que la courbe et les variations partent du prix réellement pratiqué ce jour-là. */
function fenetre() {
  const gs = serie(); if (!gs.length) return { gs: [], pts: [] };
  const auj = isoJour(new Date()), fin = gs[gs.length - 1].debut > auj ? gs[gs.length - 1].debut : auj;
  const p = PERIODES.find(x => x[0] === S.chart.periode)[2];
  let debut = gs[0].debut;
  if (p) { const d = new Date(fin + 'T12:00:00'); if (p.j) d.setDate(d.getDate() - p.j); else d.setMonth(d.getMonth() - p.m); debut = isoJour(d) > gs[0].debut ? isoJour(d) : gs[0].debut; }
  const avant = gs.filter(g => g.debut <= debut), dans = gs.filter(g => g.debut > debut && g.debut <= fin);
  const pts = [...(avant.length ? [{ g: avant[avant.length - 1], t: ms(debut), ancre: avant[avant.length - 1].debut < debut }] : []), ...dans.map(g => ({ g, t: ms(g.debut) }))];
  return { gs, pts, debut, fin, tDebut: ms(debut), tFin: ms(fin) };
}
function couleursTheme() {
  const dark = root.dataset.theme === 'dark', cs = getComputedStyle(root);
  return { dark, txt: dark ? 'rgba(245,244,240,.72)' : '#5B636A', grid: dark ? 'rgba(255,255,255,.08)' : 'rgba(29,34,38,.08)',
    up: cs.getPropertyValue('--up').trim() || '#13774A', down: cs.getPropertyValue('--down').trim() || '#B42318',
    tip: { backgroundColor: dark ? '#0d1f17' : '#073D27', titleFont: { family: 'Poppins', weight: '600' }, bodyFont: { family: 'Poppins' }, padding: 12, cornerRadius: 12 } };
}
function renderChart() {
  const F = fenetre(), vide = F.gs.length < 2;
  $('#chartVide').hidden = !vide; $('#chart').parentElement.hidden = vide;
  if (vide || !window.Chart) { if (chart) { chart.destroy(); chart = null; } if (!window.Chart && !vide) toast('Graphique indisponible : vérifiez votre connexion internet', 'alert'); return; }
  const T = couleursTheme(), an = F.tFin - F.tDebut > 200 * 864e5, dense = F.pts.length > 45;
  /* Le dernier prix est prolongé jusqu'à la fin de la période (point invisible) : un prix reste en vigueur jusqu'à la grille suivante. */
  const pts = [...F.pts, { g: F.pts[F.pts.length - 1].g, t: F.tFin, fin: true }];
  const datasets = C.PRODUITS.filter(p => S.chart.produits.has(p.k)).map(p => ({
    label: p.nom, borderColor: p.couleur, backgroundColor: p.couleur, stepped: 'before', borderWidth: 2.5,
    pointRadius: pts.map(x => x.fin || x.ancre || dense ? 0 : 3.5), pointHoverRadius: pts.map(x => x.fin ? 0 : 6),
    data: pts.map(x => ({ x: x.t, y: prix(x.g, p.k) })), spanGaps: true
  }));
  const cfg = {
    type: 'line', data: { datasets },
    options: { responsive: true, maintainAspectRatio: false, animation: { duration: RM ? 0 : 700, easing: 'easeOutQuart' }, interaction: { mode: 'index', intersect: false },
      plugins: { legend: { display: false }, tooltip: { ...T.tip, filter: it => !pts[it.dataIndex].fin || it.dataIndex === 0,
        callbacks: { title: it => { const x = pts[it[0].dataIndex]; return x.ancre ? `Grille en vigueur au ${C.dateFr(F.debut)}` : `Grille ${periode(x.g)}`; }, label: c => ` ${c.dataset.label} : ${eur(c.parsed.y)}` } } },
      scales: { x: { type: 'linear', min: F.tDebut, max: F.tFin, grid: { display: false }, ticks: { color: T.txt, font: { family: 'Poppins', size: 12 }, maxTicksLimit: 8, maxRotation: 0, callback: v => dateCourte(v, an) } },
        y: { grid: { color: T.grid }, border: { display: false }, ticks: { color: T.txt, font: { family: 'Poppins', size: 12 }, callback: v => C.format(v, 0) + ' €' } } } }
  };
  if (chart) { chart.data = cfg.data; chart.options = cfg.options; chart.update(); } else chart = new Chart($('#chart'), cfg);
}
/* Lecture de la période : où se situe le prix actuel entre le plus bas et le plus haut de la période. C'est l'argument commercial :
   « le prix est au plus bas depuis 3 mois » ou « il a pris 12 % en un mois ». */
function renderLecture() {
  const F = fenetre(), box = $('#lecture');
  $('#lectureSous').textContent = `Sur ${libPeriode()}, palier ${libPalierChart()}, prix ${S.chart.mesure.toUpperCase()}. Le repère montre où se situe le prix actuel entre le plus bas et le plus haut de la période.`;
  if (!F.pts.length) { box.innerHTML = '<p class="muted">Aucune grille enregistrée.</p>'; return; }
  box.innerHTML = C.PRODUITS.filter(p => S.chart.produits.has(p.k)).map(p => {
    const v = F.pts.map(x => ({ y: prix(x.g, p.k), x })).filter(o => o.y !== null);
    if (!v.length) return `<div class="tile lec"><div class="lec-h"><span class="dot" style="background:${p.couleur}"></span><b>${esc(p.nom)}</b></div><p class="muted">Sur demande au décideur pour ce palier.</p></div>`;
    const cur = v[v.length - 1].y, dep = v[0].y, d = C.arrondi(cur - dep), pc = dep ? d / dep * 100 : 0;
    const mn = v.reduce((a, o) => o.y < a.y ? o : a), mx = v.reduce((a, o) => o.y > a.y ? o : a);
    const pos = mx.y === mn.y ? 50 : (cur - mn.y) / (mx.y - mn.y) * 100;
    const jour = o => o.x.ancre ? `avant le ${C.dateFr(F.debut)}` : `le ${C.dateFr(o.x.g.debut)}`;
    const lecture = v.length < 2 || mx.y === mn.y ? 'Prix stable sur la période'
      : pos <= 10 ? 'Au plus bas de la période' : pos >= 90 ? 'Au plus haut de la période'
      : `${C.format(cur - mn.y, 0)} € au-dessus du plus bas`;
    return `<div class="tile lec">
      <div class="lec-h"><span class="dot" style="background:${p.couleur}"></span><b>${esc(p.nom)}</b></div>
      <div class="lec-v"><b>${eur(cur)}</b><span class="delta ${d > 0 ? 'up' : d < 0 ? 'down' : 'eq'}">${d === 0 ? 'Inchangé' : `${d > 0 ? '+' : '−'}${C.format(Math.abs(d))} € · ${d > 0 ? '+' : '−'}${C.format(Math.abs(pc), 1)} %`} sur ${libPeriode()}</span></div>
      <div class="rng" role="img" aria-label="Prix actuel ${eur(cur)}, plus bas ${eur(mn.y)}, plus haut ${eur(mx.y)}"><span class="rng-t"></span><span class="rng-m" style="left:${pos.toFixed(1)}%;--c:${p.couleur}"></span></div>
      <div class="rng-l"><span>Plus bas <b>${C.format(mn.y, 0)} €</b><small>${jour(mn)}</small></span><span>Plus haut <b>${C.format(mx.y, 0)} €</b><small>${jour(mx)}</small></span></div>
      <p class="lec-t">${lecture}</p>
    </div>`;
  }).join('');
}
/* Variations : tous les produits d'une famille suivent son prix de référence au centime près (le mode de calcul ajoute des montants fixes),
   donc une seule série par famille suffit. Une variation très supérieure à l'habitude signale souvent une erreur de saisie. */
function renderVariations() {
  const F = fenetre(), [k, ref] = REF_LIGNE[S.chart.famille];
  const v = []; for (let i = 1; i < F.pts.length; i++) { const a = prixRef(F.pts[i - 1].g, ref), b = prixRef(F.pts[i].g, ref); if (a !== null && b !== null) v.push({ g: F.pts[i].g, d: C.arrondi(b - a), avant: a, apres: b }); }
  $('#varSous').textContent = `Écart de ${ref} ${S.chart.mesure.toUpperCase()} entre chaque grille et la précédente, sur ${libPeriode()}. Tous les produits ${S.chart.famille === 'fioul' ? 'fioul' : 'GNR'} bougent du même montant.`;
  const box = $('#chartVar').parentElement, res = $('#varResume');
  if (!v.length) { box.hidden = true; res.innerHTML = '<p class="muted">Pas de changement de grille sur cette période.</p>'; if (chartVar) { chartVar.destroy(); chartVar = null; } return; }
  box.hidden = false;
  const h = v.filter(x => x.d > 0), b = v.filter(x => x.d < 0), cumul = C.arrondi(v.reduce((s, x) => s + x.d, 0));
  const maxH = h.length ? h.reduce((a, x) => x.d > a.d ? x : a) : null, maxB = b.length ? b.reduce((a, x) => x.d < a.d ? x : a) : null;
  const abs = v.map(x => Math.abs(x.d)).filter(Boolean).sort((a, c) => a - c), med = abs.length ? abs[Math.floor(abs.length / 2)] : 0;
  /* Erreur de saisie probable : un gros écart aussitôt annulé par la grille suivante (aller-retour), pas un vrai mouvement de marché. */
  const seuil = Math.max(80, med * 4), suspects = S.admin ? v.filter((x, i) => { const n = v[i + 1]; return Math.abs(x.d) >= seuil && n && Math.sign(n.d) === -Math.sign(x.d) && Math.abs(n.d) >= Math.abs(x.d) * .6; }) : [];
  const sg = n => `${n > 0 ? '+' : n < 0 ? '−' : ''}${C.format(Math.abs(n))} €`;
  res.innerHTML = `<div class="var-k"><span>Hausses</span><b class="up">${h.length}</b></div>
    <div class="var-k"><span>Baisses</span><b class="down">${b.length}</b></div>
    <div class="var-k"><span>Variation moyenne</span><b>${C.format(abs.length ? abs.reduce((s, x) => s + x, 0) / v.length : 0)} €</b></div>
    <div class="var-k"><span>Plus forte hausse</span><b class="up">${maxH ? sg(maxH.d) : '—'}</b>${maxH ? `<small>le ${C.dateFr(maxH.g.debut)}</small>` : ''}</div>
    <div class="var-k"><span>Plus forte baisse</span><b class="down">${maxB ? sg(maxB.d) : '—'}</b>${maxB ? `<small>le ${C.dateFr(maxB.g.debut)}</small>` : ''}</div>
    <div class="var-k"><span>Solde de la période</span><b class="${cumul > 0 ? 'up' : cumul < 0 ? 'down' : ''}">${sg(cumul)}</b></div>
    ${suspects.length ? `<p class="var-alerte">${ic('alert')}<span>Aller-retour inhabituel (${suspects.map(x => `${sg(x.d)} le ${C.dateFr(x.g.debut)}`).join(', ')}, aussitôt compensé par la grille suivante) : vérifiez la saisie de ${suspects.length > 1 ? 'ces grilles' : 'cette grille'} dans les archives. Visible des administrateurs seulement.</span></p>` : ''}`;
  if (!window.Chart) return;
  const T = couleursTheme(), an = F.tFin - F.tDebut > 200 * 864e5;
  const cfg = {
    type: 'bar', data: { labels: v.map(x => dateCourte(ms(x.g.debut), false) + (an ? ' ' + x.g.debut.slice(2, 4) : '')),
      datasets: [{ data: v.map(x => x.d), backgroundColor: v.map(x => x.d > 0 ? T.up : x.d < 0 ? T.down : T.txt), borderRadius: 4, maxBarThickness: 28, minBarLength: 2 }] },
    options: { responsive: true, maintainAspectRatio: false, animation: { duration: RM ? 0 : 600, easing: 'easeOutQuart' },
      plugins: { legend: { display: false }, tooltip: { ...T.tip, displayColors: false,
        callbacks: { title: it => `Grille ${periode(v[it[0].dataIndex].g)}`, label: c => { const x = v[c.dataIndex]; return [`${ref} : ${eur(x.avant)} → ${eur(x.apres)}`, `Variation : ${x.d === 0 ? 'inchangé' : sg(x.d)}`]; } } } },
      scales: { x: { grid: { display: false }, ticks: { color: T.txt, font: { family: 'Poppins', size: 11 }, maxRotation: 0, autoSkip: true, maxTicksLimit: 10 } },
        y: { grid: { color: c => c.tick.value === 0 ? T.txt : T.grid }, border: { display: false }, ticks: { color: T.txt, font: { family: 'Poppins', size: 12 }, callback: n => (n > 0 ? '+' : '') + C.format(n, 0) + ' €' } } } }
  };
  if (chartVar) { chartVar.data = cfg.data; chartVar.options = cfg.options; chartVar.update(); } else chartVar = new Chart($('#chartVar'), cfg);
}
function renderEvo() {
  const g = courante(), p = precedente(), box = $('#evo');
  $('#evoSous').textContent = `Grille en vigueur comparée à la précédente, palier ${libPalierChart()}, prix ${S.chart.mesure.toUpperCase()}.`;
  if (!g) { box.innerHTML = '<p class="muted">Aucune grille enregistrée.</p>'; return; }
  box.innerHTML = C.PRODUITS.map(pr => {
    const v = x => prix(x, pr.k);
    const a = v(g), b = v(p);
    let d = '<span>Première grille</span>';
    if (a !== null && b !== null) { const x = C.arrondi(a - b), pc = b ? (x / b * 100) : 0; d = `<span class="delta ${x > 0 ? 'up' : x < 0 ? 'down' : 'eq'}" style="font-size:12.5px">${x === 0 ? 'Inchangé' : `${x > 0 ? '+' : '−'}${C.format(Math.abs(x))} € · ${x > 0 ? '+' : '−'}${C.format(Math.abs(pc), 1)} %`}</span>`; }
    return `<div class="tile"><span class="dot" style="background:${pr.couleur}"></span><div><b>${esc(pr.nom)}</b><span>Code ${pr.code}</span></div><div class="v"><b>${a === null ? 'Décideur' : eur(a)}</b>${d}</div></div>`;
  }).join('');
}

/* =====================================================================
   ONGLET ARCHIVES
   ===================================================================== */
function renderArchives() {
  const n = S.grilles.length;
  $('#archCount').textContent = n; $('#archRing').style.strokeDashoffset = 263.9 * (1 - Math.min(1, n / 52)); // objectif : une grille par semaine sur un an
  const annees = [...new Set(S.grilles.map(g => g.debut.slice(0, 4)))].sort().reverse();
  if (S.archAnnee !== 'tout' && !annees.includes(S.archAnnee)) S.archAnnee = 'tout';
  seg($('#archAnnee'), [['tout', 'Toutes'], ...annees.map(a => [a, a])], S.archAnnee, k => { S.archAnnee = k; S.archDate = null; $('#archDate').value = ''; listeArchives(true); });
  renderOrdre();
  const inp = $('#archDate');
  inp.value = S.archDate || '';
  inp.oninput = () => { S.archDate = inp.value || null; listeArchives(true); };
  $('#archDateForm').onsubmit = e => e.preventDefault();
  $('#archDateEff').onclick = () => { inp.value = ''; S.archDate = null; listeArchives(true); inp.focus(); };
  listeArchives(false);
}
/* Recherche par date : la grille applicable un jour J est celle dont la période commence le plus tard sans dépasser J
   (même règle que la courbe de l'onglet Données ; à début égal, la plus récemment enregistrée).
   On montre aussi les autres grilles dont la période couvre J, car des périodes peuvent se chevaucher. */
function rechercheDate(jour) {
  const avant = S.grilles.filter(g => g.debut <= jour)
    .sort((a, b) => a.debut < b.debut ? 1 : a.debut > b.debut ? -1 : (new Date(b.cree_le) - new Date(a.cree_le)) || b.id - a.id);
  const applicable = avant[0] || null;
  const autres = S.grilles.filter(g => g !== applicable && g.debut <= jour && g.fin >= jour);
  return { applicable, couvre: !!applicable && applicable.fin >= jour, autres };
}
function bandeauDate(jour, R) {
  const box = $('#archTrouve');
  if (!jour) { box.innerHTML = ''; return; }
  const g = R.applicable, j = C.dateFr(jour);
  if (!g) { box.innerHTML = `<div class="trouve tile vide">${ic('alert')}<div><b>Aucune grille le ${j}</b><span class="s">La première grille enregistrée commence le ${S.grilles.length ? C.dateFr(S.grilles.reduce((a, x) => x.debut < a.debut ? x : a).debut) : '…'}.</span></div></div>`; return; }
  const note = R.couvre ? `Période ${periode(g)}.` : `Sa période (${periode(g)}) était terminée le ${j} et aucune grille plus récente n'avait commencé : c'est la dernière grille publiée avant cette date.`;
  box.innerHTML = `<div class="trouve tile ${R.couvre ? '' : 'hors'}">
    <div class="trouve-t"><span class="label">Le ${j}</span><b>PRFOD ${eur(g.prfod_ttc)} · PRGNR ${eur(g.prgnr_ttc)}</b><span class="s">${note}${R.autres.length ? ` ${R.autres.length} autre${R.autres.length > 1 ? 's grilles couvrent' : ' grille couvre'} aussi cette date, voir la liste des archives.` : ''}</span></div>
    <div class="btn-row"><button class="btn ghost sm mag" data-act="voir" data-id="${g.id}">${ic('eye')}Voir la grille</button><button class="btn sm mag" data-act="pdf" data-id="${g.id}">${ic('down')}PDF</button></div></div>`;
}
/* ---------- ordre de référence : emplacements 1 (en vigueur) et 2 (précédente) ---------- */
function renderOrdre() {
  const box = $('#archOrdre');
  if (!S.grilles.length) { box.hidden = true; return; }
  box.hidden = false;
  const slot = (pos, lib, aide) => {
    const g = S.grilles[pos - 1] || null, man = S.manuel[pos];
    const opts = `<option value="">Automatique (période la plus récente)</option>` + S.grilles.map(x => `<option value="${x.id}" ${man && g === x ? 'selected' : ''}>Grille ${esc(periode(x))}</option>`).join('');
    return `<div class="slot tile" data-pos="${pos}">
      <span class="rang">${pos}</span>
      <div class="slot-t"><span class="label">${lib}</span>
        <b>${g ? esc(C.dateFr(g.debut) + ' → ' + C.dateFr(g.fin)) : 'Aucune grille'}</b>
        <span class="s">${g ? `PRFOD ${eur(g.prfod_ttc)} · PRGNR ${eur(g.prgnr_ttc)}` : ''}</span>
        <span class="chip ${man ? '' : 'wait'}" style="margin-top:8px">${man ? 'Choisie à la main' : 'Automatique'}</span>
        ${S.admin ? `<select class="in sm" data-ordre="${pos}" aria-label="Choisir la ${lib.toLowerCase()}">${opts}</select>` : ''}
        <span class="hint">${aide}</span></div></div>`;
  };
  box.innerHTML = `<div class="panel-h ordre-h"><div><h3>Ordre de référence</h3>
      <p>${S.admin ? 'Glissez une grille de la liste sur l\'emplacement 1 ou 2, ou choisissez-la dans la liste. Une nouvelle grille remet l\'ordre en automatique.' : 'Choisi par les administrateurs. Par défaut : la période la plus récente.'}</p></div>
      ${S.admin && (S.manuel[1] || S.manuel[2]) ? `<button class="btn ghost sm mag" data-act="ordre-auto">${ic('undo')}Revenir à l'automatique</button>` : ''}</div>
    <div class="ordre">${slot(1, 'Grille en vigueur', 'Affichée dans l\'onglet Grille et dans le PDF.')}${slot(2, 'Grille précédente', 'Sert aux flèches de variation et au rappel des prix à la saisie.')}</div>`;
  if (!S.admin) return;
  $$('[data-ordre]', box).forEach(sel => sel.onchange = () => definirOrdre(+sel.dataset.ordre, sel.value ? +sel.value : null));
  $$('.slot', box).forEach(sl => {
    sl.addEventListener('dragover', e => { if (!S.drag) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; sl.classList.add('over'); });
    sl.addEventListener('dragleave', () => sl.classList.remove('over'));
    sl.addEventListener('drop', e => { e.preventDefault(); sl.classList.remove('over'); const id = +e.dataTransfer.getData('text/plain') || S.drag; S.drag = null; if (id) definirOrdre(+sl.dataset.pos, id); });
  });
}
async function definirOrdre(pos, id) {
  const p = S.params || {};
  let ev = p.grille_en_vigueur_id || null, pr = p.grille_precedente_id || null;
  if (pos === 0) { ev = null; pr = null; }   // retour à l'automatique
  else if (pos === 1) { if (id && pr === id) pr = ev; ev = id; } else { if (id && ev === id) ev = pr; pr = id; }
  if (ev && ev === pr) pr = null;
  const { data, error } = await sb.rpc('gt_definir_ordre', { p_en_vigueur: ev, p_precedente: pr });
  if (error) { toast(msgErreur(error, 'Changement impossible. Vérifiez votre connexion puis réessayez.'), 'alert'); renderOrdre(); return; }
  S.params = Array.isArray(data) ? data[0] : data; trier();
  renderOrdre(); listeArchives(true);
  toast(!ev && !pr ? 'Ordre automatique rétabli' : pos === 1 ? 'Grille en vigueur mise à jour pour tous' : 'Grille précédente mise à jour pour tous');
  chargerJournal();
}
function listeArchives(anim) {
  const jour = S.archDate, R = jour ? rechercheDate(jour) : null, box = $('#archList');
  $('#archDateEff').hidden = !jour; $('#archAnnee').classList.toggle('off', !!jour);
  bandeauDate(jour, R);
  const l = R ? [R.applicable, ...R.autres].filter(Boolean) : S.grilles.filter(g => S.archAnnee === 'tout' || g.debut.startsWith(S.archAnnee));
  if (!l.length && jour) { box.innerHTML = ''; return; }
  if (!l.length) { box.innerHTML = `<div class="empty"><span class="ic">${ic('archive')}</span><h3>Aucune grille archivée</h3><p>Chaque grille enregistrée apparaîtra ici, avec son PDF.</p></div>`; return; }
  box.innerHTML = l.map(g => { const { j, h } = dateHeure(g.cree_le), r = indexDe(g) + 1; return `<div class="tile row ${g === courante() ? 'current' : ''} ${S.admin ? 'drag' : ''}" data-id="${g.id}" ${S.admin ? 'draggable="true" title="Glisser sur l\'emplacement 1 ou 2"' : ''}>
    <div class="nom">${S.admin ? `<span class="grip" aria-hidden="true">${ic('grip')}</span>` : ''}${r <= 2 ? `<span class="rang sm">${r}</span>` : ''}<div><b>${C.dateFr(g.debut)} → ${C.dateFr(g.fin)}</b><span class="s">${R && g === R.applicable ? `<span class="chip">Applicable le ${C.dateFr(jour)}</span> ` : ''}${chipEnvoi(g)}${r === 1 ? 'En vigueur · ' : r === 2 ? 'Précédente · ' : ''}enregistrée le ${j} à ${h}${g.modifie_le ? ' · modifiée le ' + dateHeure(g.modifie_le).j : ''}</span></div></div>
    <div class="c2"><b class="num">PRFOD ${eur(g.prfod_ttc)} · PRGNR ${eur(g.prgnr_ttc)}</b><span class="s">TICPE ${g.ticpe_annee} : ${eur(g.ticpe_gnr)} · par ${esc(g.cree_par_email)}</span></div>
    <div class="c3"><span class="s">TVA ${C.format(g.tva, 0)} %</span></div>
    <div class="act"><button class="icon-btn sm mag" data-act="voir" data-id="${g.id}" aria-label="Voir la grille" title="Voir la grille">${ic('eye')}</button>
      <button class="icon-btn sm mag" data-act="pdf" data-id="${g.id}" aria-label="Télécharger le PDF" title="Télécharger le PDF">${ic('down')}</button>
      ${actionsGrille(g, true)}</div></div>`; }).join('');
  if (S.admin) $$('.row.drag', box).forEach(r => {
    r.addEventListener('dragstart', e => { S.drag = +r.dataset.id; e.dataTransfer.setData('text/plain', r.dataset.id); e.dataTransfer.effectAllowed = 'move'; r.classList.add('dragging'); $('#archOrdre').classList.add('cible'); });
    r.addEventListener('dragend', () => { r.classList.remove('dragging'); $('#archOrdre').classList.remove('cible'); $$('.slot.over').forEach(x => x.classList.remove('over')); });
  });
  if (anim) $$('.row', box).slice(0, 12).forEach((r, i) => r.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: RM ? 120 : 380, delay: RM ? 0 : i * 30, easing: EASE, fill: 'backwards' }));
}
function voirGrille(g) {
  const avant = S.grilles[indexDe(g) + 1];
  const { j, h } = dateHeure(g.cree_le);
  $('#vLabel').textContent = g === courante() ? 'Grille en vigueur' : 'Archive';
  $('#vTitle').textContent = 'Grille ' + periode(g);
  $('#vSous').textContent = `Enregistrée le ${j} à ${h} par ${g.cree_par_email}${g.modifie_le ? `, modifiée le ${dateHeure(g.modifie_le).j} à ${dateHeure(g.modifie_le).h}` : ''} · PRFOD ${eur(g.prfod_ttc)} · PRGNR ${eur(g.prgnr_ttc)} · TICPE ${g.ticpe_annee} ${eur(g.ticpe_gnr)} · TVA ${C.format(g.tva, 0)} %`;
  $('#vCorps').innerHTML = `<div class="btn-row"><button class="btn ghost sm mag" data-act="pdf" data-id="${g.id}">${ic('down')}Télécharger le PDF</button>${actionsGrille(g)}</div>${tableauProduits(g.lignes, { avant: avant && avant.lignes, idSt: false, paliers: C.paliersDe(g) })}`;
  ouvrir($('#voirOverlay'));
}

/* =====================================================================
   ONGLET MODE DE CALCUL
   ===================================================================== */
function exemple() { const g = courante(); return g ? { prfod: +g.prfod_ttc, prgnr: +g.prgnr_ttc, ticpe: +g.ticpe_gnr } : { prfod: 1000, prgnr: 1000, ticpe: C.TICPE_DEFAUT }; }
/* Paliers en cours d'édition : S.editPal = saisies brutes [{ min: '0,500', max: '0,999' }] ;
   S.editPaliers = dernière liste lisible, celle qu'utilisent les lignes de calcul (champ « palier » = position). */
const q3 = n => n === null || n === undefined ? '' : C.format(n, 3).replace(/\s/g, '');
const palBrut = ps => ps.map(p => ({ min: q3(p.min), max: q3(p.max) }));
function lirePaliers() {
  const out = [], pbs = [];
  S.editPal.forEach((r, i) => {
    const min = C.lireQuantite(r.min), max = String(r.max).trim() === '' ? null : C.lireQuantite(r.max);
    if (min === null) pbs.push({ i, c: 'min', m: `Palier ${i + 1} : début illisible (ex. 1 ou 1,000).` });
    if (String(r.max).trim() !== '' && max === null) pbs.push({ i, c: 'max', m: `Palier ${i + 1} : fin illisible (ex. 1,999).` });
    out.push({ min, max });
  });
  return { paliers: out, pbs };
}
function renderCalcul() {
  if (!S.params) { $('#calcList').innerHTML = `<div class="panel glass empty"><span class="ic">${ic('alert')}</span><h3>Mode de calcul introuvable</h3><p>Le script d'installation de l'outil n'a pas encore été exécuté dans Supabase.</p></div>`; return; }
  if (!S.edit) { S.edit = clone(S.params.formules); S.editTva = String(S.params.tva).replace('.', ','); S.editRaw = {}; S.editPaliers = clone(C.paliersDe(S.params)); S.editPal = palBrut(S.editPaliers); }
  $('#calcIntro').textContent = S.admin
    ? 'Toute la grille découle des deux prix de référence. Réglez les paliers de quantité, puis pour chaque ligne choisissez la ligne de départ, le montant à ajouter (négatif pour retirer) et cochez TICPE pour ajouter le montant TICPE. Les grilles déjà enregistrées ne changent pas.'
    : 'Toute la grille découle des deux prix de référence PRFOD et PRGNR. Chaque ligne part d\'une autre ligne et ajoute un montant en euros, et le montant TICPE pour le GNR TP.';
  const ex = exemple();
  $('#calcParams').innerHTML = `
    <label class="field">Taux de TVA<div class="money"><input class="in" id="cTva" inputmode="decimal" value="${esc(S.editTva)}" ${S.admin ? '' : 'disabled'}><em>%</em></div><span class="hint">Prix HT = prix TTC ÷ (1 + TVA).</span></label>
    <div class="field">Exemple de calcul<div class="tile" style="padding:12px 16px;font-size:13.5px">PRFOD ${eur(ex.prfod)} · PRGNR ${eur(ex.prgnr)} · TICPE ${eur(ex.ticpe)}</div><span class="hint">${courante() ? 'Prix de la grille en vigueur.' : 'Valeurs d\'exemple : aucune grille enregistrée.'}</span></div>`;
  if (S.admin) $('#cTva').addEventListener('input', e => { S.editTva = e.target.value; majCalcul(); });
  renderPaliers();
  renderLignesCalcul();
  $('#referentiel').innerHTML = referentielHTML().replace(/^<div class="ref-legend" data-st>|<\/div>\s*$/g, '');
  majCalcul();
}
function renderLignesCalcul() {
  $('#calcList').innerHTML = C.PRODUITS.map(p => `<article class="calc-prod glass" data-st>
      <div class="prod-h"><span class="pastille" style="background:${p.couleur}"></span><div class="t"><b>${esc(p.court)}</b><span>${esc(p.nom)}</span></div><div class="code">Code ${p.code}</div></div>
      ${S.edit.filter(f => f.produit === p.k).sort((a, b) => a.palier - b.palier).map(f => `<div class="calc-row" data-id="${f.id}">${ligneCalcul(f)}</div>`).join('')}
    </article>`).join('');
}

/* ---------- paliers de quantité (ajouter, modifier, supprimer) ---------- */
function renderPaliers() {
  const box = $('#palList'), n = S.editPal.length;
  $('#palSous').textContent = S.admin
    ? 'Chaque palier ajoute une ligne par produit, « Demande à décideur » au départ. Laissez la fin du dernier palier vide pour « et plus ». Les paliers se rangent d\'eux-mêmes par quantité.'
    : 'Quantités livrées, en m³. Chaque palier a une ligne par produit.';
  if (!S.admin) {
    box.innerHTML = `<div class="pal-chips">${S.editPaliers.map((p, i) => `<span class="chip">${i + 1} · ${esc(C.libPalier(p))} m³</span>`).join('')}</div>`;
    return;
  }
  box.innerHTML = `<div class="pal-row pal-h" aria-hidden="true"><span>N°</span><span>De</span><span>À</span><span>Lignes du palier</span><span></span></div>` + S.editPal.map((r, i) => {
    const bloc = C.blocageSuppression(S.edit, S.editPaliers, i);
    const dernier = i === n - 1;
    return `<div class="pal-row" data-i="${i}">
      <span class="pal-n">${i + 1}</span>
      <label class="field"><div class="money"><input class="in" data-pal="min" inputmode="decimal" autocomplete="off" value="${esc(r.min)}" aria-label="Palier ${i + 1}, début"><em>m³</em></div></label>
      <label class="field"><div class="money"><input class="in" data-pal="max" inputmode="decimal" autocomplete="off" value="${esc(r.max)}" placeholder="${dernier ? 'et plus' : ''}" aria-label="Palier ${i + 1}, fin${dernier ? ' (vide = et plus)' : ''}"><em>m³</em></div></label>
      <span class="pal-res">${resumePalier(i)}</span>
      <button type="button" class="icon-btn sm mag danger ${bloc ? 'off' : ''}" data-pal-suppr aria-label="Supprimer le palier ${i + 1}" title="${esc(bloc || 'Supprimer ce palier et ses 6 lignes')}" aria-disabled="${!!bloc}">${ic('trash')}</button>
    </div>`;
  }).join('') + `<div class="pal-f"><button type="button" class="lien" data-pal-ajout ${n >= C.MAX_PALIERS ? 'disabled' : ''}>${ic('plus')}Ajouter un palier</button><span class="err" id="palErr"></span></div>`;
}
function resumePalier(i) {
  const ls = S.edit.filter(f => f.palier === i), calc = ls.filter(f => f.mode !== 'decideur').length;
  return calc ? `${calc} prix calculé${calc > 1 ? 's' : ''} sur ${ls.length}` : 'Demande à décideur';
}
/* Lignes de calcul : libellés de palier mis à jour sans tout redessiner */
function majLibellesPaliers() {
  $$('.calc-row').forEach(r => { const f = S.edit.find(x => x.id === r.dataset.id); const el = $('.pal', r); if (f && el) el.textContent = C.libPalier(S.editPaliers[f.palier]) + ' m³'; });
  $$('#palList .pal-row').forEach(r => { const el = $('.pal-res', r); if (el) el.innerHTML = resumePalier(+r.dataset.i); });
}
/* Changement de structure (ajout, suppression, tri) : les deux listes se redessinent en fondu */
function refairePaliers(nouv, { focus = null } = {}) {
  S.edit = nouv.formules; S.editPaliers = nouv.paliers; S.editPal = palBrut(nouv.paliers);
  const zones = [$('#palList'), $('#calcList')];
  const fin = () => {
    renderPaliers(); renderLignesCalcul(); majCalcul();
    zones.forEach(z => z.animate([{ opacity: .35, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: RM ? 120 : 320, easing: EASE }));
    if (focus !== null) { const r = $(`#palList .pal-row[data-i="${focus}"]`); if (r) { r.animate([{ background: 'color-mix(in srgb,var(--accent) 16%,transparent)' }, { background: 'transparent' }], { duration: RM ? 200 : 1400, easing: EASE }); $('[data-pal="max"]', r).focus(); } }
  };
  if (RM) { fin(); return; }
  Promise.all(zones.map(z => z.animate([{ opacity: 1 }, { opacity: .35 }], { duration: 140, easing: EASE, fill: 'forwards' }).finished)).then(() => { zones.forEach(z => z.getAnimations().forEach(a => a.cancel())); fin(); });
}
$('#palList').addEventListener('input', e => {
  const inp = e.target.closest('[data-pal]'); if (!inp || !S.admin) return;
  const i = +inp.closest('.pal-row').dataset.i;
  S.editPal[i][inp.dataset.pal] = inp.value;
  const { paliers, pbs } = lirePaliers();
  $$('#palList [data-pal]').forEach(x => x.classList.toggle('bad', pbs.some(p => p.i === +x.closest('.pal-row').dataset.i && p.c === x.dataset.pal)));
  if (!pbs.length) { S.editPaliers = paliers; majLibellesPaliers(); }
  majCalcul();
});
/* À la sortie d'un champ : les paliers se rangent par quantité de début si l'ordre a changé */
$('#palList').addEventListener('change', e => {
  if (!e.target.closest('[data-pal]') || !S.admin) return;
  const { paliers, pbs } = lirePaliers(); if (pbs.length) return;
  const tri = C.trierPaliers(S.edit, paliers);
  const bouge = tri.paliers.some((p, i) => p.min !== paliers[i].min);
  if (bouge) { const moved = tri.paliers.findIndex(p => p.min === paliers[+e.target.closest('.pal-row').dataset.i].min); refairePaliers(tri, { focus: moved }); }
  else S.editPal = S.editPal.map((r, i) => ({ min: paliers[i].min === null ? r.min : q3(paliers[i].min), max: paliers[i].max === null ? (String(r.max).trim() === '' ? '' : r.max) : q3(paliers[i].max) }));
});
$('#palList').addEventListener('click', e => {
  if (!S.admin) return;
  const lire = () => { const r = lirePaliers(); if (r.pbs.length) { toast(r.pbs[0].m, 'alert'); return null; } return r.paliers; };
  if (e.target.closest('[data-pal-ajout]')) {
    const ps = lire(); if (!ps) return;
    try { const r = C.ajouterPalier(S.edit, ps); refairePaliers(r, { focus: r.paliers.length - 1 }); toast('Palier ajouté, ses lignes en « Demande à décideur »', 'plus'); }
    catch (x) { toast(x.message, 'alert'); }
    return;
  }
  const del = e.target.closest('[data-pal-suppr]'); if (!del) return;
  const ps = lire(); if (!ps) return;
  const i = +del.closest('.pal-row').dataset.i, raison = C.blocageSuppression(S.edit, ps, i);
  if (raison) { toast(raison, 'alert'); return; }
  const row = del.closest('.pal-row'), go = () => { refairePaliers(C.supprimerPalier(S.edit, ps, i)); toast(`Palier ${C.libPalier(ps[i])} m³ supprimé (non enregistré)`, 'trash'); };
  if (RM) go(); else row.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(-12px)' }], { duration: 220, easing: EASE, fill: 'forwards' }).finished.then(go);
});

function ligneCalcul(f) {
  const base = `<span class="id">${esc(f.id)}</span><span class="pal">${esc(C.libPalier(S.editPaliers[f.palier]))} m³</span>`;
  const res = '<span class="res"></span>';
  if (f.mode === 'ref') return base + `<div class="formule"><span class="chip">Prix de référence saisi</span></div>` + res;
  if (!S.admin) return base + `<div class="formule">${esc(C.decrire(f))}</div>` + res;
  const modes = `<span class="mini-seg"><button type="button" data-mode="calc" class="${f.mode === 'calc' ? 'on' : ''}">Calcul</button><button type="button" data-mode="decideur" class="${f.mode === 'decideur' ? 'on' : ''}">Décideur</button></span>`;
  if (f.mode === 'decideur') return base + `<div class="formule">${modes}<span class="eg">Demande à décideur</span></div>` + res;
  const opts = S.edit.filter(x => x.id !== f.id).map(x => `<option value="${x.id}" ${x.id === f.base ? 'selected' : ''} ${x.mode === 'decideur' ? 'disabled' : ''}>${x.id}</option>`).join('');
  const raw = S.editRaw[f.id] !== undefined ? S.editRaw[f.id] : (f.ajout ? C.format(f.ajout).replace(/\s/g, '') : '0');
  return base + `<div class="formule">${modes}<span class="eg">=</span><select class="in" data-base aria-label="Ligne de départ de ${f.id}">${opts}</select><span class="eg">+</span>
    <div class="money"><input class="in aj" data-ajout inputmode="decimal" value="${esc(raw)}" aria-label="Montant ajouté à ${f.id}"><em>€</em></div>
    <button type="button" class="tog ${f.ticpe ? 'on' : ''}" data-ticpe aria-pressed="${f.ticpe}"><span class="bx">${ic('check')}</span>TICPE</button></div>` + res;
}
$('#calcList').addEventListener('click', e => {
  if (!S.admin) return;
  const row = e.target.closest('.calc-row'); if (!row) return;
  const f = S.edit.find(x => x.id === row.dataset.id);
  const m = e.target.closest('[data-mode]');
  if (m && m.dataset.mode !== f.mode) {
    f.mode = m.dataset.mode;
    if (f.mode === 'calc' && !f.base) { f.base = f.produit.startsWith('FOD') ? 'PRFOD' : 'PRGNR'; f.ajout = 0; f.ticpe = false; }
    $$('.calc-row').forEach(r => { const x = S.edit.find(y => y.id === r.dataset.id); r.innerHTML = ligneCalcul(x); }); // les listes de bases changent
    if (S.admin && $('#palList .pal-row')) renderPaliers();   // résumé des paliers et possibilité de suppression
    majCalcul(); return;
  }
  const t = e.target.closest('[data-ticpe]');
  if (t) { f.ticpe = !f.ticpe; t.classList.toggle('on', f.ticpe); t.setAttribute('aria-pressed', f.ticpe); majCalcul(); }
});
$('#calcList').addEventListener('input', e => {
  const row = e.target.closest('.calc-row'); if (!row || !S.admin) return;
  const f = S.edit.find(x => x.id === row.dataset.id);
  if (e.target.matches('[data-ajout]')) { S.editRaw[f.id] = e.target.value; const v = C.lireMontant(e.target.value || '0', { negatif: true }); f.ajout = v === null ? NaN : v; e.target.classList.toggle('bad', v === null); }
  majCalcul();
});
$('#calcList').addEventListener('change', e => {
  const row = e.target.closest('.calc-row'); if (!row || !S.admin || !e.target.matches('[data-base]')) return;
  S.edit.find(x => x.id === row.dataset.id).base = e.target.value;
  renderPaliers();   // une ligne de départ change : un palier peut devenir supprimable (ou ne plus l'être)
  majCalcul();
});
const memePaliers = (a, b) => a.length === b.length && a.every((p, i) => p.min === b[i].min && (p.max ?? null) === (b[i].max ?? null));
function majCalcul() {
  const tva = C.lireMontant(S.editTva);
  const lus = lirePaliers();
  const pbs = [...lus.pbs.map(p => p.m), ...(lus.pbs.length ? [] : C.verifierFormules(S.edit, lus.paliers))];
  if (tva === null || tva >= 100) pbs.unshift('Taux de TVA invalide.');
  $('#palErr') && ($('#palErr').textContent = pbs.find(p => /^Palier|palier/.test(p)) || '');
  let lignes = null;
  if (!pbs.length) { try { lignes = C.calculer(S.edit, { ...exemple(), tva, paliers: lus.paliers }); } catch (e) { pbs.push(e.message); } }
  const parId = lignes ? Object.fromEntries(lignes.map(l => [l.id, l])) : {};
  const orig = Object.fromEntries(S.params.formules.map(f => [f.id, f]));
  const same = (a, b) => b && a.mode === b.mode && (a.mode !== 'calc' || (a.base === b.base && +a.ajout === +b.ajout && !!a.ticpe === !!b.ticpe));
  let n = 0;
  $$('.calc-row').forEach(r => {
    const f = S.edit.find(x => x.id === r.dataset.id), l = parId[f.id], chg = !same(f, orig[f.id]);
    if (chg && orig[f.id]) n++;
    r.classList.toggle('changed', chg);
    r.classList.toggle('bad', pbs.some(p => p.startsWith(f.id + ' ')));
    $('.res', r).innerHTML = f.mode === 'decideur' ? '<small>Décideur</small>' : l ? `${eur(l.ttc)}<small>${eur(l.ht)} HT</small>` : '<small>—</small>';
  });
  const tvaChg = tva !== +S.params.tva;
  const palChg = lus.pbs.length > 0 || !memePaliers(lus.paliers, C.paliersDe(S.params));
  const parts = [];
  if (palChg) parts.push('paliers modifiés');
  if (n) parts.push(`${n} ligne${n > 1 ? 's' : ''} modifiée${n > 1 ? 's' : ''}`);
  if (tvaChg) parts.push('TVA modifiée');
  const bar = $('#calcBar');
  const montrer = S.admin && parts.length > 0;
  if (montrer && bar.hidden) { bar.hidden = false; bar.animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: RM ? 120 : 420, easing: EASE }); }
  else if (!montrer) bar.hidden = true;
  const txt = parts.join(' · ');
  $('#calcBarTxt').innerHTML = pbs.length ? `<span style="color:var(--err)">${esc(pbs[0])}</span>` : esc(txt.charAt(0).toUpperCase() + txt.slice(1) + ' · à enregistrer');
  $('#calcEnregistrer').disabled = pbs.length > 0;
}
$('#calcAnnuler').onclick = () => { S.edit = null; renderCalcul(); toast('Modifications annulées', 'undo'); };
$('#calcEnregistrer').onclick = async () => {
  const btn = $('#calcEnregistrer'); btn.disabled = true; btn.textContent = 'Enregistrement';
  const paliers = lirePaliers().paliers, tva = C.lireMontant(S.editTva);
  let { data, error } = await sb.rpc('gt_enregistrer_formules', { p_formules: S.edit, p_tva: tva, p_paliers: paliers });
  // script SQL 48 pas encore exécuté : sans changement de paliers, l'ancienne fonction suffit
  if (error && /PGRST202|Could not find the function/i.test(`${error.code} ${error.message}`)) {
    if (memePaliers(paliers, C.paliersDe(S.params)) && S.edit.length === S.params.formules.length) ({ data, error } = await sb.rpc('gt_enregistrer_formules', { p_formules: S.edit, p_tva: tva }));
    else error = { message: 'La gestion des paliers n\'est pas encore installée : exécutez le script SQL 48 dans Supabase.' };
  }
  btn.disabled = false; btn.textContent = 'Enregistrer le mode de calcul';
  if (error) { toast(msgErreur(error, 'Enregistrement impossible. Vérifiez votre connexion puis réessayez.'), 'alert'); return; }
  S.params = Array.isArray(data) ? data[0] : data; S.edit = null; renderCalcul(); toast('Mode de calcul enregistré : il s\'applique à la prochaine grille'); chargerJournal();
};

/* =====================================================================
   ONGLET HISTORIQUE
   ===================================================================== */
const HIST_F = [['tout', 'Tout'], ['grille', 'Grilles'], ['tp', 'Grilles PRO'], ['formules', 'Mode de calcul'], ['acces', 'Accès'], ['envoi', 'E-mails']];
function renderHistorique() {
  seg($('#histFiltre'), HIST_F, S.histFiltre, k => { S.histFiltre = k; listeHistorique(true); });
  listeHistorique(false);
}
function decrireJournal(e) {
  const d = e.detail || {}, f = a => a === null || a === undefined ? '' : eur(a);
  const roleL = r => ROLE_L[r] || r || '';
  const jusque = x => x ? 'jusqu\'au ' + dateHeure(x).j + ' à ' + dateHeure(x).h : 'sans limite de durée';
  switch (e.action) {
    case 'grille_enregistree': {
      const p = d.precedent, chg = (k, l) => `${l} ${f(d[k])}${p && +p[k] !== +d[k] ? ` (avant ${f(p[k])})` : ''}`;
      return { t: 'Grille enregistrée', i: 'table', c: '', p: `Applicable du ${C.dateFr(d.debut)} au ${C.dateFr(d.fin)}`, l: [chg('prfod_ttc', 'PRFOD TTC'), chg('prgnr_ttc', 'PRGNR TTC'), chg('ticpe_gnr', `TICPE ${d.ticpe_annee}`)] };
    }
    case 'grille_modifiee': {
      const a = d.avant || {}, n = d.apres || {}, l = [];
      [['prfod_ttc', 'PRFOD TTC'], ['prgnr_ttc', 'PRGNR TTC'], ['ticpe_gnr', 'TICPE']].forEach(([k, lib]) => { if (+a[k] !== +n[k]) l.push(`${lib} : ${f(a[k])} → ${f(n[k])}`); });
      if (a.ticpe_annee !== n.ticpe_annee) l.push(`Année TICPE : ${a.ticpe_annee} → ${n.ticpe_annee}`);
      if (a.debut !== n.debut || a.fin !== n.fin) l.push(`Période : du ${C.dateFr(a.debut)} au ${C.dateFr(a.fin)} → du ${C.dateFr(n.debut)} au ${C.dateFr(n.fin)}`);
      return { t: 'Grille modifiée', i: 'edit', c: '', p: `Grille du ${C.dateFr(n.debut)} au ${C.dateFr(n.fin)}`, l };
    }
    case 'grille_supprimee': {
      const g = d.copie || {};
      return { t: 'Grille supprimée', i: 'trash', c: 'err', p: `Grille du ${C.dateFr(g.debut)} au ${C.dateFr(g.fin)} · copie conservée`, l: [`PRFOD TTC ${f(g.prfod_ttc)} · PRGNR TTC ${f(g.prgnr_ttc)} · TICPE ${g.ticpe_annee} ${f(g.ticpe_gnr)}`] };
    }
    case 'ordre_modifie': {
      const r = x => x ? `grille du ${C.dateFr(x.debut)} au ${C.dateFr(x.fin)}` : 'automatique';
      const l = [];
      if (JSON.stringify(d.en_vigueur_avant) !== JSON.stringify(d.en_vigueur)) l.push(`Grille en vigueur : ${r(d.en_vigueur_avant)} → ${r(d.en_vigueur)}`);
      if (JSON.stringify(d.precedente_avant) !== JSON.stringify(d.precedente)) l.push(`Grille précédente : ${r(d.precedente_avant)} → ${r(d.precedente)}`);
      return { t: d.raison === 'nouvelle_grille' ? 'Ordre remis en automatique (nouvelle grille)' : 'Ordre des grilles modifié', i: 'archive', c: '', p: '', l };
    }
    case 'formules_modifiees': {
      const l = [];
      if (d.paliers) l.push(`Paliers : ${(d.paliers_avant || []).map(C.libPalier).join(' · ')} → ${d.paliers.map(C.libPalier).join(' · ')}`);
      if (d.lignes_ajoutees) l.push(`Lignes ajoutées (Demande à décideur au départ) : ${d.lignes_ajoutees.join(', ')}`);
      if (d.lignes_supprimees) l.push(`Lignes supprimées : ${d.lignes_supprimees.join(', ')}`);
      l.push(...(d.lignes || []).map(x => `${x.id} : ${C.decrire(x.avant)} → ${C.decrire(x.apres)}`));
      if (d.tva !== undefined) l.push(`TVA : ${C.format(d.tva_avant, 2)} % → ${C.format(d.tva, 2)} %`);
      return { t: 'Mode de calcul modifié', i: 'sliders', c: '', p: `${l.length} changement${l.length > 1 ? 's' : ''}`, l };
    }
    case 'acces_ajoute':
      return { t: d.role === 'admin' && d.temporaire ? 'Administrateur temporaire ajouté' : 'Accès ajouté', i: 'key', c: 'acces', p: `${d.email || 'Compte supprimé'} · ${roleL(d.role)} · ${jusque(d.expire_le)}`, l: [] };
    case 'acces_modifie': {
      const l = [];
      if (d.role_avant !== d.role) l.push(`Rôle : ${roleL(d.role_avant)} → ${roleL(d.role)}`);
      if ((d.expire_le || null) !== (d.expire_le_avant || null)) l.push(`Fin d'accès : ${d.expire_le_avant ? jusque(d.expire_le_avant) : 'sans limite'} → ${d.expire_le ? jusque(d.expire_le) : 'sans limite'}`);
      return { t: d.role === 'admin' && d.temporaire ? 'Administrateur temporaire modifié' : 'Accès modifié', i: 'key', c: 'acces', p: d.email || '', l };
    }
    case 'acces_retire':
      return { t: 'Accès retiré', i: 'key', c: 'acces', p: `${d.email || 'Compte supprimé'} · était ${roleL(d.role_avant)}`, l: [] };
    case 'simu_envoi':
      return { t: 'Devis du simulateur envoyé au client', i: 'send', c: '', p: `${d.litres ? C.format(d.litres, 0) + ' L' : ''}${d.urgence ? ' · urgence' : ''}`, l: [`À : ${d.a || ''}`, ...((d.prix || []).filter(x => x.total_ttc !== null).map(x => `${x.nom} : ${eur(x.total_ttc)} TTC`))] };
    case 'envoi_email':
      return d.statut === 'envoye'
        ? { t: d.motif === 'modification' ? 'Rectificatif envoyé par e-mail' : 'Grille envoyée par e-mail', i: 'mail', c: '', p: (d.nb ? `Grille n° ${d.grille_id} · de ${d.de} à ${d.nb} personnes : ${(d.destinataires || []).join(', ')}` : `De ${d.de} à ${d.a}, copie ${d.copie} · ${d.fichier}`) + (d.commentaire ? ` · Commentaire : « ${d.commentaire.length > 220 ? d.commentaire.slice(0, 220) + '…' : d.commentaire} »` : ''), l: [] }
        : { t: 'Échec de l\'envoi de l\'e-mail', i: 'alert', c: 'err', p: d.erreur || '', l: [] };
    default: return (e.action.startsWith('mp_') && typeof decrireJournalMP === 'function' && decrireJournalMP(e)) || (e.action.startsWith('rappel_') && typeof decrireJournalRappel === 'function' && decrireJournalRappel(e)) || (typeof decrireJournalTP === 'function' && decrireJournalTP(e)) || { t: e.action, i: 'clock', c: '', p: '', l: [] };
  }
}
function listeHistorique(anim) {
  const box = $('#histList');
  const fl = { tout: () => true, grille: e => e.action.startsWith('grille') || e.action === 'ordre_modifie', tp: e => e.action.startsWith('tp_') || e.action.startsWith('cli_') || e.action.startsWith('spec_') || e.action.startsWith('mp_'), formules: e => e.action === 'formules_modifiees', acces: e => e.action.startsWith('acces'), envoi: e => e.action === 'envoi_email' || e.action === 'simu_envoi' || e.action.startsWith('rappel_') }[S.histFiltre];
  const l = S.journal.filter(fl);
  if (!l.length) { box.innerHTML = `<div class="empty"><span class="ic">${ic('clock')}</span><h3>Rien pour le moment</h3><p>Chaque action sur la grille sera consignée ici, avec sa date et son heure.</p></div>`; return; }
  box.innerHTML = l.map(e => { const x = decrireJournal(e), { j, h } = dateHeure(e.le);
    return `<div class="tile ev"><span class="ico ${x.c}">${ic(x.i)}</span><div><b>${esc(x.t)}</b><p>${esc(x.p)}</p>${x.l.length ? `<ul>${x.l.map(s => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}
      <p style="margin-top:6px">par ${esc(e.par_email || 'la base de données (SQL Editor)')}</p></div><time datetime="${esc(e.le)}"><b>${j}</b><br>${h}</time></div>`; }).join('');
  if (anim) $$('.ev', box).slice(0, 12).forEach((r, i) => r.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: RM ? 120 : 380, delay: RM ? 0 : i * 30, easing: EASE, fill: 'backwards' }));
}

/* =====================================================================
   ACTIONS COMMUNES (délégation)
   ===================================================================== */
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const g = b.dataset.id ? S.grilles.find(x => String(x.id) === b.dataset.id) : null;
  switch (b.dataset.act) {
    case 'nouvelle': ouvrirNouvelle(); break;
    case 'mode-calcul': ouvrirCalcul(); break;
    case 'simuler': ouvrirSimulateur(); break;
    case 'annuler-nouvelle': fermerNouvelle(); break;
    case 'voir-courante': fermerNouvelle(); break;
    case 'voir': if (g) voirGrille(g); break;
    case 'modifier': if (g) ouvrirModification(g); break;
    case 'ordre-auto': definirOrdre(0, null); break;
    case 'supprimer': if (g) demanderSuppression(g); break;
    case 'envoyer': if (g) demanderEnvoi(g); break;
    case 'envoyer-confirme': if (!g) break;
      { // depuis la fenêtre d'envoi : son champ ; depuis « Réessayer » : le commentaire saisi à l'enregistrement
        const com = b.id === 'eOk' ? ($('#eCom') ? $('#eCom').value : '') : ((S.enregistrement && S.enregistrement.commentaire) || '');
        const motif = b.id === 'eOk' ? (g.modifie_le ? 'modification' : 'renvoi') : (S.enregistrement && S.enregistrement.modif ? 'modification' : 'nouvelle');
        b.disabled = true; await fermer($('#envoiOverlay'));
        await envoyerGrille(g, motif, com); b.disabled = false; }
      break;
    case 'pdf': if (!g) break;
      b.disabled = true;
      try { GT_PDF.telecharger(await GT_PDF.generer(g, precedenteDe(g))); }
      catch (err) { toast('PDF impossible à créer : vérifiez votre connexion internet puis réessayez', 'alert'); }
      b.disabled = false; break;
  }
});

/* ---------- fenêtres ---------- */
let lastFocus = null;
function ouvrir(ov) { lastFocus = document.activeElement; ov.hidden = false; ov.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: EASE }); $('.modal', ov).animate([{ opacity: 0, transform: 'translateY(16px) scale(.98)' }, { opacity: 1, transform: 'none' }], { duration: RM ? 150 : 480, easing: EASE }); setTimeout(() => { const f = $('input,select,textarea,[data-close]', ov); if (f) f.focus(); }, 60); }
async function fermer(ov) { if (ov.hidden) return; await Promise.all([ov.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: EASE, fill: 'forwards' }).done, $('.modal', ov).animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(10px) scale(.98)' }], { duration: 200, easing: EASE, fill: 'forwards' }).done]); ov.hidden = true; ov.getAnimations().forEach(a => a.cancel()); $('.modal', ov).getAnimations().forEach(a => a.cancel()); if (lastFocus) lastFocus.focus(); }
function fermerToutes() { $$('.overlay').filter(o => !o.hidden).forEach(o => { o.hidden = true; o.getAnimations().forEach(a => a.cancel()); }); }
$('#sOk').onclick = () => supprimerGrille(+$('#sOk').dataset.id);
$$('.overlay').forEach(ov => { ov.addEventListener('click', e => { if (e.target === ov || e.target.closest('[data-close]')) fermer(ov); }); });
addEventListener('keydown', e => { if (e.key !== 'Escape') return; const v = $$('.overlay').filter(o => !o.hidden); if (v.length) fermer(v[v.length - 1]); }); // seulement la fenêtre du dessus

/* ---------- ticket -> portail_tickets (Administration > Tickets du portail) ---------- */
$('#ticketBtn').onclick = () => ouvrir($('#ticketOverlay'));
$('#ticketForm').onsubmit = async e => {
  e.preventDefault();
  const s = $('#tSubject'), b = $('#tBody'), btn = $('#tSend');
  s.classList.toggle('bad', s.value.trim().length < 3); b.classList.toggle('bad', b.value.trim().length < 5);
  if (s.value.trim().length < 3 || b.value.trim().length < 5) { toast('Indiquez un sujet et un message', 'alert'); return; }
  const g = courante();
  const message = `${b.value.trim()}\n\nOnglet : ${S.route || S.tab}${g ? ` · grille en vigueur n° ${g.id} (${periode(g)})` : ''}`;
  btn.disabled = true; btn.textContent = 'Envoi en cours';
  const { error } = await sb.from('portail_tickets').insert({ type: $('#tType').value, sujet: s.value.trim().slice(0, 140), message: message.slice(0, 4000), outil_slug: OUTIL, user_id: S.user.id, auteur_email: S.user.email });
  btn.disabled = false; btn.textContent = 'Envoyer le ticket';
  if (error) { toast('Envoi impossible pour le moment. Vérifiez votre connexion puis réessayez.', 'alert'); return; }
  s.value = ''; b.value = ''; fermer($('#ticketOverlay')); toast('Ticket envoyé à l\'administration Hympyr');
};

/* =====================================================================
   DONNÉES ET CONNEXION
   ===================================================================== */
async function chargerTout() {
  const [p, g, j] = await Promise.all([
    sb.from('gt_parametres').select('*').eq('id', 1).maybeSingle(),
    sb.from('gt_grilles').select('*').order('cree_le', { ascending: false }).order('id', { ascending: false }).limit(1000),
    sb.from('gt_journal').select('*').order('le', { ascending: false }).limit(500)
  ]);
  if (p.error || g.error) throw p.error || g.error;
  S.params = p.data; S.grilles = g.data || []; S.journal = j.data || []; trier();
  try { await chargerTP(); } catch (e) { ST.absent = true; } // module Chantiers TP : absent tant que le script 24 n'est pas exécuté
}
async function chargerJournal() {
  const j = await sb.from('gt_journal').select('*').order('le', { ascending: false }).limit(500);
  if (!j.error) S.journal = j.data || [];
  if (S.tab === 'historique') listeHistorique(false);
  if (S.tab === 'archives') listeArchives(false);
}
const versPortail = (params = {}) => { const u = new URL(PORTAIL_URL); Object.entries(params).forEach(([k, v]) => { if (v) u.searchParams.set(k, v); }); return u.href; };
/* Sans session : direction le portail, qui ramène ici une fois connecté. Anti-boucle de 20 s. */
function allerAuPortail() {
  const k = 'hym.redirection.' + OUTIL; let d = 0;
  try { d = +sessionStorage.getItem(k) || 0; sessionStorage.setItem(k, String(Date.now())); } catch (e) {}
  if (Date.now() - d < 20000) return false;
  location.replace(versPortail({ retour: location.href, outil: OUTIL })); return true;
}
function porte(titre, msg, lien) {
  $('#gate').hidden = false; $('#app').hidden = true; $('#gateSpin').hidden = true;
  $('#gateTitle').textContent = titre; $('#gateMsg').textContent = msg;
  const a = $('#gateBtn'); a.hidden = !lien; if (lien) a.href = lien;
}
async function entrer(session) {
  S.user = session.user; S.email = (session.user.email || '').toLowerCase();
  const { data: role, error } = await sb.rpc('gt_role');
  if (error) { porte('Outil pas encore installé', 'La base de données de la grille tarifaire n\'est pas encore prête. Exécutez le script 12_grille_tarifaire.sql dans Supabase.', PORTAIL_URL); return; }
  if (!role) { location.replace(versPortail({ outil: OUTIL, refus: '1' })); return; }
  S.role = role; S.admin = role === 'admin';
  chargerDestinataires();
  try { await chargerTout(); }
  catch (e) { console.error(e); porte('Chargement impossible', 'Les données de la grille n\'ont pas pu être lues. Vérifiez votre connexion puis rechargez la page.', location.href); return; }
  const { data: moi } = await sb.rpc('portail_moi').then(r => r, () => ({ data: null }));
  const m = Array.isArray(moi) ? moi[0] : moi;
  $('#whoName').textContent = (m && m.nom) || S.email; $('#whoRole').textContent = ROLE_L[S.role] || S.role;
  const gate = $('#gate');
  await gate.animate([{ opacity: 1 }, { opacity: 0, transform: 'scale(.98)' }], { duration: RM ? 100 : 320, easing: EASE, fill: 'forwards' }).done;
  gate.hidden = true; $('#app').hidden = false;
  demarrerNavigation(); // js/nav.js : rail, barre mobile, adresse de départ, recherche
  $('#ticketBtn').animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: 560, delay: 300, easing: EASE, fill: 'backwards' });
  if (window.HYM_NOM_OUTIL) $$('[data-nom-outil]').forEach(x => x.textContent = HYM_NOM_OUTIL());
}
/* Démarrage après le chargement de tous les scripts de la page (js/tp.js est chargé après ce fichier). */
async function boot() {
  syncTheme();
  $('#gateLogo').src = root.dataset.theme === 'dark' ? 'assets/hympyr-energies-clair.svg' : 'assets/hympyr-energies-fonce.svg';
  // Ancien lien « mot de passe oublié » arrivé ici : le nouveau mot de passe se choisit au portail.
  const hp = new URLSearchParams(location.hash.slice(1));
  if (hp.get('type') === 'recovery' && hp.get('access_token')) { location.replace(PORTAIL_URL + location.hash); return; }
  if (!sb) { porte('Service indisponible', 'Le service de connexion ne répond pas. Vérifiez votre connexion internet puis rechargez la page.', location.href); return; }
  sb.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT' && S.user) { S.user = null; if (!allerAuPortail()) porte('Session fermée', 'Vous êtes déconnecté. Reconnectez-vous au portail Hympyr.', versPortail({ retour: location.href, outil: OUTIL })); } });
  const { data } = await sb.auth.getSession();
  if (!data.session) { if (!allerAuPortail()) porte('Connexion requise', 'Connectez-vous au portail Hympyr : vous reviendrez ici automatiquement.', versPortail({ retour: location.href, outil: OUTIL })); return; }
  await entrer(data.session);
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
