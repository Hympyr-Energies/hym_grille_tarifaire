/* =====================================================================
   Grille tarifaire · onglet « Chantiers TP » (grille chantiers + SMDEA)
   Chargé après app.js : utilise ses outils communs ($, esc, ic, seg, toast, sb, S, transitions, fenêtres).
   - Une grille par semaine, calculée à partir du barème DIREM (prix moyens hebdomadaires du ministère).
   - Le barème est récupéré automatiquement par la fonction Edge gt-direm ; saisie manuelle si elle échoue.
   - Les prix enregistrés sont calculés par la base (gt_tp_calculer). js/tp-calcul.js ne sert qu'à l'aperçu.
   ===================================================================== */
'use strict';
const TP = window.GT_TP;
I.cone = '<path d="M9.5 4h5l4 15h-13z"/><path d="M8.2 9.5h7.6M6.8 14.5h10.4M3.5 19h17"/>';
I.refresh = '<path d="M20 11a8 8 0 0 0-14.5-4.5L4 8"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.5 4.5L20 16"/><path d="M20 20v-4h-4"/>';
I.up = '<path d="M12 19V5M6 11l6-6 6 6"/>';
I.dn = '<path d="M12 5v14M6 13l6 6 6-6"/>';
I.link = '<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/>';

const ST = {
  params: null, grilles: [], absent: false,
  vue: ['chantiers', 'clients', 'smdea', 'semaines'].includes(store.get('gt-tp-vue', 'chantiers')) ? store.get('gt-tp-vue', 'chantiers') : 'chantiers',
  // unité de prix propre à chaque vue : € / m³ pour les chantiers, € / litre pour SMDEA (comme le bordereau)
  uCh: store.get('gt-tp-unite-ch', 'm3') === 'l' ? 'l' : 'm3', uSm: store.get('gt-tp-unite-sm', 'l') === 'm3' ? 'm3' : 'l',
  selId: null, edit: null, saisie: null, direm: null, diremEtat: null
};
Object.defineProperty(ST, 'unite', {
  get() { return this.vue === 'smdea' && !this.saisie ? this.uSm : this.uCh; },
  set(v) { if (this.vue === 'smdea' && !this.saisie) { this.uSm = v; store.set('gt-tp-unite-sm', v); } else { this.uCh = v; store.set('gt-tp-unite-ch', v); } }
});
const tvaTP = () => S.params ? +S.params.tva : 20;
const trierTP = () => ST.grilles.sort((a, b) => a.lundi < b.lundi ? 1 : a.lundi > b.lundi ? -1 : b.id - a.id);
const tpCourante = () => ST.grilles[0] || null;
const tpSel = () => ST.grilles.find(g => g.id === ST.selId) || tpCourante();
const tpPrec = g => g ? ST.grilles.find(x => x.lundi < g.lundi) || null : null;
const baremeDe = g => ({ gazole_ttc: +g.gazole_ttc, gnr_ttc: +g.gnr_ttc, fod_ttc: +g.fod_ttc });
const libSemaine = g => `Semaine ${g.semaine} · ${g.annee}`;
const dateLongue = iso => new Date(iso + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

async function chargerTP() {
  const [p, g] = await Promise.all([
    sb.from('gt_tp_parametres').select('*').eq('id', 1).maybeSingle(),
    sb.from('gt_tp_grilles').select('*').order('lundi', { ascending: false }).limit(600)
  ]);
  if (p.error || g.error || !p.data) { ST.absent = true; return; }
  ST.absent = false; ST.params = p.data; ST.grilles = g.data || []; trierTP();
  if (typeof chargerClients === 'function') await chargerClients();
}

/* ---------- formats selon l'unité choisie (prix HT) ---------- */
const UNITE = { m3: { lib: '€ HT / m³', court: '/ m³' }, l: { lib: '€ HT / l', court: '/ l' } };
const prixM3 = v => v === null || v === undefined ? null : ST.unite === 'm3' ? TP.format(v, 2) + ' €' : TP.format(v / 1000, 5) + ' €';
const prixL = v => v === null || v === undefined ? null : ST.unite === 'l' ? TP.format(v, 5) + ' €' : TP.format(v * 1000, 2) + ' €';
const ajustL = v => ST.unite === 'l' ? TP.signe(v, 3) + ' €' : TP.signe(v * 1000, 2) + ' €';
/* Prix dans une pastille à la couleur du produit (GNR orange, FOD rouge, gazole jaune ; neutre si prix saisi) */
const tagProduit = ligne => { const k = TP.produitDeLigne(ligne); return k ? `<span class="prodtag ${k}">${TP.PRODUIT[k].nom}</span>` : ''; };
const pastillePrix = (texte, ligne) => `<span class="pp ${TP.produitDeLigne(ligne) || 'neutre'}">${texte}</span>`;
function deltaTP(x) { // x en € par m³
  if (x === null || x === undefined) return '';
  const v = ST.unite === 'm3' ? TP.arrondi(x) : TP.arr(x / 1000, 5);
  const cls = v > 0 ? 'up' : v < 0 ? 'down' : 'eq';
  return `<span class="delta ${cls}">${v > 0 ? '▲' : v < 0 ? '▼' : '='} ${v === 0 ? '' : TP.signe(v, ST.unite === 'm3' ? 2 : 5)}</span>`;
}
function decrireLigne(l) {
  if (l.base === 'MANUEL') return 'Prix saisi chaque semaine';
  const a = +l.ajout || 0;
  return l.base + (a ? ` ${a > 0 ? '+' : '−'} ${TP.format(Math.abs(a))} € / m³` : '');
}

/* =====================================================================
   RENDU
   ===================================================================== */
function renderTP() {
  const box = $('#v-tp');
  if (ST.absent) {
    box.innerHTML = `<div class="head glass" data-st><div class="txt"><span class="label">Chantiers TP</span><h1 style="margin-top:8px">Module à installer</h1>
      <p>Les tables de la grille chantiers n'existent pas encore. Un administrateur exécute le script <b>24_grille_chantiers_tp.sql</b> dans Supabase, puis recharge la page.</p></div></div>`;
    return;
  }
  if (ST.saisie) return renderSaisie(box);
  if (typeof CL !== 'undefined' && CL.edit) return renderEditionClient(box);
  if (ST.edit) return renderEdition(box);
  renderConsultation(box);
}
async function transitionTP() {
  const v = $('#v-tp'); await animOut(v); v.getAnimations().forEach(a => a.cancel());
  renderTP(); scrollTo({ top: 0, behavior: 'instant' }); stagger(v);
}

/* ---------- consultation ---------- */
function renderConsultation(box) {
  const g = tpSel(), p = tpPrec(g), cour = g && g === tpCourante();
  const modif = g && g.modifie_le ? ` Modifiée le ${dateHeure(g.modifie_le).j} par ${esc(g.modifie_par_email || '')}.` : '';
  const src = g ? (g.source === 'auto' ? 'récupéré automatiquement auprès du ministère' : 'saisi à la main') : '';
  box.innerHTML = `
    <div class="head glass" data-st>
      <div class="txt"><span class="label">${g ? (cour ? 'Chantiers TP · semaine en cours' : 'Chantiers TP · archive') : 'Chantiers TP'}</span>
        <h1 style="margin-top:8px">${g ? `Semaine ${g.semaine}` : 'Aucune grille chantiers'}</h1>
        <p>${g ? `Barème DIREM du lundi ${TP.dateFr(g.lundi)}${g.releve_le ? ` (prix moyens du ${TP.dateFr(g.releve_le)})` : ''}, ${src}. Enregistrée le ${dateHeure(g.cree_le).j} par ${esc(g.cree_par_email)}.${modif}`
          : S.admin ? 'Enregistrez la première semaine : le barème DIREM est récupéré automatiquement, et toute la grille se calcule.' : 'La grille apparaîtra ici dès qu\'un administrateur aura enregistré la première semaine.'}</p>
        ${g && !cour ? `<div class="btn-row" style="margin-top:14px"><button class="btn ghost sm mag" data-tp="courante">${ic('undo')}Revenir à la semaine en cours</button></div>` : ''}</div>
      <div class="btn-row">
        ${g ? `<button class="btn ghost mag" data-tp="pdf" data-id="${g.id}" ${ST.vue === 'clients' ? 'hidden' : ''}>${ic('down')}${ST.vue === 'smdea' ? 'PDF SMDEA' : 'PDF chantiers'}</button>` : ''}
        ${S.admin && g ? `<button class="btn ghost mag" data-tp="modifier" data-id="${g.id}">${ic('edit')}Modifier</button>` : ''}
        ${S.admin ? `<button class="btn mag" data-tp="nouvelle">${ic('plus')}Nouvelle semaine</button>` : ''}</div>
    </div>
    ${g ? `<div class="stats tp-stats" data-st>${TP.BAREMES.map(b => tuileBareme(b, g, p)).join('')}</div>` : ''}
    <div class="tp-bar" data-st>
      <div class="seg glass glide" id="tpVue" aria-label="Affichage"></div>
      <div class="btn-row"><div class="seg glass glide" id="tpUnite" aria-label="Unité de prix" ${ST.vue === 'semaines' || ST.vue === 'clients' ? 'hidden' : ''}></div>
        ${S.admin && ST.vue !== 'semaines' && ST.vue !== 'clients' ? `<button class="btn ghost sm mag" data-tp="editer">${ic('sliders')}${ST.vue === 'smdea' ? 'Modifier les lots' : 'Modifier les chantiers'}</button>` : ''}</div>
    </div>
    <div id="tpCorps">${corpsVue(g, p)}</div>`;
  seg($('#tpVue'), [['chantiers', 'Chantiers'], ['clients', 'Clients'], ['smdea', 'SMDEA'], ['semaines', 'Semaines']], ST.vue, k => { ST.vue = k; store.set('gt-tp-vue', k); changerVue(); });
  seg($('#tpUnite'), [['m3', '€ / m³'], ['l', '€ / litre']], ST.unite, k => { ST.unite = k; majCorps(); });
  if (typeof apresCorpsClients === 'function') apresCorpsClients();
}
async function changerVue() {
  // en-tête (bouton PDF, bouton d'édition) et corps changent : fondu court sur le corps seulement
  const pdf = $('[data-tp="pdf"]'); if (pdf) { pdf.innerHTML = ic('down') + (ST.vue === 'smdea' ? 'PDF SMDEA' : 'PDF chantiers'); pdf.hidden = ST.vue === 'clients'; }
  $('#tpUnite').hidden = ST.vue === 'semaines' || ST.vue === 'clients';
  const ed = $('[data-tp="editer"]');
  if ((ST.vue === 'semaines' || ST.vue === 'clients') && ed) ed.remove();
  else if (S.admin && ST.vue !== 'semaines' && ST.vue !== 'clients') {
    const html = `${ic('sliders')}${ST.vue === 'smdea' ? 'Modifier les lots' : 'Modifier les chantiers'}`;
    if (ed) ed.innerHTML = html; else $('#tpUnite').insertAdjacentHTML('afterend', `<button class="btn ghost sm mag" data-tp="editer">${html}</button>`);
  }
  const u = $('#tpUnite');
  $$('button', u).forEach(x => { const on = x.dataset.k === ST.unite; x.classList.toggle('on', on); x.setAttribute('aria-selected', on); });
  if (!u.hidden && u._ind) requestAnimationFrame(() => place(u._ind, $('button.on', u), false));
  await majCorps();
}
async function majCorps() {
  const c = $('#tpCorps'), g = tpSel();
  await animOut(c, -4, 140); c.getAnimations().forEach(a => a.cancel());
  c.innerHTML = corpsVue(g, tpPrec(g));
  if (typeof apresCorpsClients === 'function') apresCorpsClients();
  if (g) $$('.tp-bareme').forEach((t, i) => { t.outerHTML = tuileBareme(TP.BAREMES[i], g, tpPrec(g)); });
  c.animate([{ opacity: 0, transform: `translateY(${RM ? 0 : 8}px)` }, { opacity: 1, transform: 'none' }], { duration: RM ? 120 : 380, easing: EASE });
}
function tuileBareme(b, g, p) {
  const ba = g.calcul.bases[b.base], pb = p ? p.calcul.bases[b.base] : null;
  const val = ST.unite === 'm3' ? TP.format(ba.ht_m3, 2) + ' €' : TP.format(ba.ht_l, 5) + ' €';
  const d = pb ? deltaTP(ba.ht_m3 - pb.ht_m3) : '';
  return `<div class="tile stat tp-bareme" style="--c:${b.couleur}"><span><i class="dot" style="background:${b.couleur}"></i>Barème ${b.nom} · ${b.base}</span>
    <b>${val}<em> HT ${UNITE[ST.unite].court}</em></b><small>${TP.format(ba.ttc_l, 4)} € TTC / l ${d ? '· ' + d.replace('class="delta', 'class="delta inline') + ` <span class="muted">vs semaine ${p.semaine}</span>` : ''}</small></div>`;
}
function corpsVue(g, p) {
  if (ST.vue === 'clients') return panneauClients(g, p);
  if (ST.vue === 'smdea') return panneauSmdea(g);
  if (ST.vue === 'semaines') return panneauSemaines();
  return panneauChantiers(g, p);
}

/* ---------- grille chantiers ---------- */
function lignesChantiers(g) {
  if (g) return g.calcul.lignes;
  return ST.params.chantiers.map(c => ({ id: c.id, nom: c.nom, lignes: c.lignes.map(l => ({ ...l, ht_m3: null })) }));
}
function tableChantiers(lignes, { avant = null, modeCalcul = true, manquant = 'À saisir' } = {}) {
  const prev = {};
  if (avant) avant.forEach(c => c.lignes.forEach(l => { prev[l.id] = l.ht_m3; }));
  return `<div class="tp-table"><table class="g tp">
    <thead><tr><th>Chantier</th><th>Palier</th><th class="prod">Produit</th><th class="r">Prix ${UNITE[ST.unite].lib.replace('€ ', '')}</th>${modeCalcul ? '<th class="mc">Mode de calcul</th>' : ''}</tr></thead>
    ${lignes.map(c => `<tbody class="grp">${c.lignes.map((l, i) => `<tr>
      ${i === 0 ? `<td class="ch" rowspan="${c.lignes.length}">${esc(c.nom)}</td>` : ''}
      <td class="pal">${l.palier ? esc(l.palier) : '<span class="muted">—</span>'}</td>
      <td class="prod">${tagProduit(l)}</td>
      <td class="r ttc prixp">${l.ht_m3 === null ? `<span class="chip ${l.base === 'MANUEL' ? 'warn' : 'wait'}">${l.base === 'MANUEL' ? manquant : '—'}</span>` : pastillePrix(prixM3(l.ht_m3), l) + (prev[l.id] !== undefined && prev[l.id] !== null ? deltaTP(l.ht_m3 - prev[l.id]) : '')}</td>
      ${modeCalcul ? `<td class="mc">${esc(decrireLigne(l))}</td>` : ''}</tr>`).join('')}</tbody>`).join('')}
  </table></div>`;
}
function panneauChantiers(g, p) {
  const nb = ST.params.chantiers.length;
  return `<div class="panel glass">
    <div class="panel-h"><div><h2>Grille chantiers</h2><p>${g ? `${g.calcul.lignes.length} chantiers · prix HT, ${ST.unite === 'm3' ? 'en euros par m³' : 'en euros par litre'}${p ? `, écart avec la semaine ${p.semaine}` : ''}. PGNRD, PGOD et PFODD = barèmes GNR, gazole et fioul domestique HT.`
      : `${nb} chantiers configurés. Les prix apparaissent dès la première semaine enregistrée.`}</p></div></div>
    ${tableChantiers(lignesChantiers(g), { avant: p && p.calcul.lignes, manquant: S.admin ? 'À saisir' : 'Sur demande' })}
  </div>`;
}

/* ---------- SMDEA ---------- */
function lignesSmdea(g) {
  const lots = g ? g.smdea : ST.params.smdea;
  const calc = g ? Object.fromEntries(g.calcul.smdea.map(x => [x.lot, x])) : {};
  return lots.map(l => ({ ...l, designation: TP.designation(l), bareme: calc[l.lot] ? +calc[l.lot].bareme_ht_l : null, net: calc[l.lot] ? +calc[l.lot].net_ht_l : null }));
}
function tableSmdea(lots, lundi) {
  return `<div class="tp-table"><table class="g tp smdea">
    <thead><tr><th>Lot</th><th class="prod">Produit</th><th>Désignation</th><th class="r">Quantité min. annuelle</th><th class="r">Quantité max. annuelle</th>
      <th class="r">Barème DIREM${lundi ? ` du ${TP.dateFr(lundi)}` : ''} HT</th><th class="r">Majoration ou remise</th><th class="r">Prix net remisé HT</th><th>Délai</th></tr></thead>
    <tbody>${lots.map(l => `<tr>
      <td class="pal">Lot n° ${l.lot}</td>
      <td class="prod">${tagProduit(l)}</td>
      <td class="des">${esc(l.designation)}</td>
      <td class="r">${TP.format(l.qmin, 0)} L</td><td class="r">${TP.format(l.qmax, 0)} L</td>
      <td class="r">${l.bareme === null ? '—' : prixL(l.bareme)}</td>
      <td class="r ${l.ajust < 0 ? 'neg' : 'pos'}">${ajustL(l.ajust)}</td>
      <td class="r ttc prixp">${l.net === null ? '—' : pastillePrix(prixL(l.net), l)}</td>
      <td>${esc(l.delai)}</td></tr>`).join('')}</tbody></table></div>`;
}
function panneauSmdea(g) {
  return `<div class="panel glass">
    <div class="panel-h"><div><h2>SMDEA · accord-cadre</h2><p>Prix net = barème DIREM HT de la semaine + majoration ou remise accordée en euros (fixe pour la durée du marché). Prix HT ${ST.unite === 'm3' ? 'par m³ (1 000 litres)' : 'par litre, comme le bordereau'}.</p></div></div>
    ${tableSmdea(lignesSmdea(g), g && g.lundi)}
  </div>`;
}

/* ---------- semaines enregistrées ---------- */
function panneauSemaines() {
  if (!ST.grilles.length) return `<div class="panel glass empty"><span class="ic">${ic('archive')}</span><h3>Aucune semaine enregistrée</h3><p>Chaque semaine enregistrée apparaîtra ici, avec ses PDF chantiers et SMDEA.</p></div>`;
  const sel = tpSel();
  return `<div class="panel glass"><div class="list">${ST.grilles.map(g => `<div class="tile row ${g === sel ? 'current' : ''}">
    <div class="nom"><div><b>Semaine ${g.semaine} · ${g.annee}</b><span class="s">Barème du lundi ${TP.dateFr(g.lundi)}${g === tpCourante() ? ' · en cours' : ''}</span></div></div>
    <div class="c2"><b class="num">GNR ${TP.format(g.gnr_ttc, 4)} · FOD ${TP.format(g.fod_ttc, 4)} · Gazole ${TP.format(g.gazole_ttc, 4)}</b><span class="s">€ TTC par litre · ${g.source === 'auto' ? 'récupéré automatiquement' : 'saisi à la main'}</span></div>
    <div class="c3"><span class="s">par ${esc(g.cree_par_email)}${g.modifie_le ? ' · modifiée le ' + dateHeure(g.modifie_le).j : ''}</span></div>
    <div class="act"><button class="icon-btn sm mag" data-tp="voir" data-id="${g.id}" aria-label="Voir la semaine" title="Voir la semaine">${ic('eye')}</button>
      <button class="icon-btn sm mag" data-tp="pdf-ch" data-id="${g.id}" aria-label="PDF chantiers" title="PDF chantiers">${ic('down')}</button>
      ${S.admin ? `<button class="icon-btn sm mag" data-tp="modifier" data-id="${g.id}" aria-label="Modifier" title="Modifier">${ic('edit')}</button>
      <button class="icon-btn sm mag danger" data-tp="supprimer" data-id="${g.id}" aria-label="Supprimer" title="Supprimer">${ic('trash')}</button>` : ''}</div></div>`).join('')}</div></div>`;
}

/* =====================================================================
   SAISIE D'UNE SEMAINE (nouvelle ou modification)
   ===================================================================== */
const enSaisie = v => v === null || v === undefined || v === '' ? '' : TP.format(v, 4).replace(/\s/g, '');
function ouvrirSaisie(g) {
  if (!S.admin) return;
  const ref = g || tpCourante();
  const man = {};
  if (ref) Object.entries(ref.manuels || {}).forEach(([k, v]) => { man[k] = TP.format(v, 2).replace(/\s/g, ''); });
  ST.saisie = g
    ? { id: g.id, lundi: g.lundi, releve: g.releve_le || '', gazole: enSaisie(g.gazole_ttc), gnr: enSaisie(g.gnr_ttc), fod: enSaisie(g.fod_ttc), source: g.source, detail: g.source_detail || {}, manuels: man, configActuelle: false, auto: null }
    : { id: null, lundi: TP.lundi(isoJour(new Date())), releve: '', gazole: '', gnr: '', fod: '', source: 'manuel', detail: {}, manuels: man, configActuelle: false, auto: null };
  ST.edit = null;
  transitionTP();
  if (!g) recupererDirem(false);
}
function fermerSaisie() { ST.saisie = null; transitionTP(); }

/* Barème automatique : fonction Edge gt-direm (lecture du fichier du ministère). N'écrit rien. */
async function recupererDirem(forcer) {
  ST.diremEtat = 'cours'; majDirem();
  let r;
  try {
    const { data: { session } } = await sb.auth.getSession();
    const rep = await fetch(SB_URL + '/functions/v1/gt-direm' + (forcer ? '?rafraichir=1' : ''), {
      method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SB_KEY, Authorization: 'Bearer ' + (session && session.access_token) }, body: '{}'
    });
    r = await rep.json().catch(() => ({ ok: false, raison: rep.status === 404 ? 'Récupération automatique pas encore installée (fonction gt-direm absente).' : `Erreur ${rep.status}.` }));
    if (rep.status === 404 && !r.raison) r = { ok: false, raison: 'Récupération automatique pas encore installée (fonction gt-direm absente).' };
  } catch (e) { r = { ok: false, raison: navigator.onLine === false ? 'Vous êtes hors ligne : vérifiez votre connexion.' : 'La fonction de récupération gt-direm ne répond pas : elle n\'est probablement pas encore installée dans Supabase (Edge Functions).' }; }
  ST.direm = r; ST.diremEtat = r.ok ? 'ok' : 'echec';
  const s = ST.saisie;
  if (s && r.ok) {
    s.auto = r;
    // pré-remplissage : seulement une nouvelle semaine, ou des champs encore vides
    if (!s.id || (!s.gazole && !s.gnr && !s.fod)) {
      s.gazole = enSaisie(r.ttc.gazole); s.gnr = enSaisie(r.ttc.gnr); s.fod = enSaisie(r.ttc.fod);
      s.releve = r.releve_le;
      if (!s.id) s.lundi = r.lundi;
      ['gazole', 'gnr', 'fod'].forEach(k => { const el = $('#tpIn-' + k); if (el) el.value = s[k]; });
      if ($('#tpLundi')) $('#tpLundi').value = s.lundi;
      if ($('#tpReleve')) $('#tpReleve').value = s.releve;
    }
  }
  majDirem(); if (ST.saisie) majSaisie();
}
function majDirem() {
  const z = $('#tpDirem'); if (!z) return;
  const r = ST.direm, s = ST.saisie;
  if (ST.diremEtat === 'cours') { z.className = 'tp-direm tile'; z.innerHTML = `<span class="spin"></span><div><b>Récupération du barème DIREM</b><p>Lecture du fichier des prix moyens hebdomadaires du ministère…</p></div>`; return; }
  if (ST.diremEtat === 'ok') {
    const vieux = s && !s.id && r.lundi < TP.lundi(isoJour(new Date()));
    z.className = 'tp-direm tile ' + (vieux ? 'warn' : 'ok');
    z.innerHTML = `<span class="ico">${ic(vieux ? 'alert' : 'check')}</span><div><b>${vieux ? 'Barème de la semaine dernière' : 'Barème DIREM récupéré'}</b>
      <p>Prix moyens du vendredi ${TP.dateFr(r.releve_le)}, publiés le lundi ${TP.dateFr(r.lundi)}.${vieux ? ' Le ministère n\'a pas encore publié celui de cette semaine (mise à jour le lundi) : réessayez plus tard ou saisissez-le.' : ''} Vérifiez les trois prix avant d'enregistrer.</p>
      <p class="src">Source : <a href="${esc(TP.SOURCE_URL)}" target="_blank" rel="noopener">ministère de la Transition écologique, prix des produits pétroliers</a> (Licence Ouverte)</p></div>
      <button class="btn ghost sm mag" data-tp="direm">${ic('refresh')}Relire</button>`;
    return;
  }
  if (ST.diremEtat === 'echec') {
    z.className = 'tp-direm tile err';
    z.innerHTML = `<span class="ico">${ic('alert')}</span><div><b>Récupération automatique impossible : saisissez le barème</b><p>${esc(r && r.raison || 'Erreur inconnue.')}</p>
      <p class="src">Les prix sont sur <a href="${esc(TP.SOURCE_URL)}" target="_blank" rel="noopener">la page du ministère</a> (fichier « Prix HTT et TTC », colonnes TTC). Le ticket « Erreur » prévient l'administrateur si le problème dure.</p></div>
      <button class="btn ghost sm mag" data-tp="direm">${ic('refresh')}Réessayer</button>`;
    return;
  }
  z.className = 'tp-direm tile'; z.innerHTML = `<span class="ico">${ic('link')}</span><div><b>Barème saisi</b><p>Relancez la lecture automatique si besoin.</p></div><button class="btn ghost sm mag" data-tp="direm">${ic('refresh')}Lire le barème du ministère</button>`;
}
function configSaisie() {
  const s = ST.saisie, g = s.id ? ST.grilles.find(x => x.id === s.id) : null;
  return g && !s.configActuelle ? { chantiers: g.chantiers, smdea: g.smdea, tva: +g.tva } : { chantiers: ST.params.chantiers, smdea: ST.params.smdea, tva: g ? +g.tva : tvaTP() };
}
function lireSaisie() {
  const s = ST.saisie, e = {}, v = {};
  ['gazole', 'gnr', 'fod'].forEach(k => { v[k] = TP.lireLitre(s[k]); if (s[k] && v[k] === null) e[k] = 'Prix TTC en euros par litre (ex. 1,6370) ou en centimes (163,70).'; });
  if (!s.lundi || new Date(s.lundi + 'T12:00:00').getDay() !== 1) e.lundi = 'Choisissez un lundi.';
  else if (!s.id && ST.grilles.some(g => g.lundi === s.lundi)) e.lundi = 'Cette semaine est déjà enregistrée : modifiez-la depuis « Semaines ».';
  const man = {}, cfg = configSaisie();
  let manquants = 0;
  cfg.chantiers.forEach(c => c.lignes.forEach(l => {
    if (l.base !== 'MANUEL') return;
    const t = (s.manuels[l.id] || '').trim();
    if (!t) { manquants++; return; }
    const m = TP.lireMontant(t);
    if (m === null || m <= 0) e['m-' + l.id] = 'Montant HT en euros par m³.'; else man[l.id] = m;
  }));
  const ok = ['gazole', 'gnr', 'fod'].every(k => v[k] !== null) && !Object.keys(e).length;
  return { v, e, man, manquants, ok, cfg };
}
function renderSaisie(box) {
  const s = ST.saisie, g = s.id ? ST.grilles.find(x => x.id === s.id) : null, prec = g ? tpPrec(g) : tpCourante();
  const cfg = configSaisie();
  const manuelles = cfg.chantiers.flatMap(c => c.lignes.filter(l => l.base === 'MANUEL').map(l => ({ c, l })));
  const rappel = k => prec ? `<span class="rappel">Semaine ${prec.semaine} : <b>${TP.format(prec[k + '_ttc'], 4)} €</b></span>` : '';
  box.innerHTML = `
    <div class="head glass" data-st>
      <div class="txt"><span class="label">${g ? 'Modifier une semaine' : 'Nouvelle semaine'}</span>
        <h1 style="margin-top:8px">${g ? `Semaine ${g.semaine} · ${g.annee}` : 'Barème DIREM de la semaine'}</h1>
        <p>${g ? 'Corrigez le barème ou les prix saisis. La grille est recalculée et la modification est consignée dans l\'historique.' : 'Le barème est lu automatiquement sur le site du ministère. Vérifiez-le, complétez les prix saisis à la main, puis enregistrez : toute la grille chantiers et le tableau SMDEA se calculent.'}</p></div>
      <div class="btn-row"><button class="btn ghost mag" data-tp="annuler">Annuler</button><button class="btn lg mag" id="tpSave" disabled>${ic('check')}${g ? 'Enregistrer les modifications' : 'Enregistrer la semaine'}</button></div>
    </div>
    <div id="tpDirem" class="tp-direm tile" data-st></div>
    <div class="editor">
      <div class="step-c glass" data-st><span class="label">Étape 1 · Barème TTC</span><h3>Prix moyens du ministère, en € par litre TTC</h3><p>HT = TTC ÷ ${TP.format(1 + cfg.tva / 100, 1)}, comme le bordereau SMDEA.</p>
        <div class="fields tp-fields">
          ${TP.BAREMES.map(b => `<label class="field">Barème ${b.nom} · ${esc(b.long)}<div class="money"><input class="in big" id="tpIn-${b.k}" inputmode="decimal" autocomplete="off" value="${esc(s[b.k])}" placeholder="0,0000"><em>€ TTC / l</em></div>
            ${rappel(b.k)}<span class="hint" id="tpH-${b.k}"></span><span class="err" id="tpE-${b.k}"></span></label>`).join('')}
          <label class="field">Semaine (lundi de publication)<input class="in" type="date" id="tpLundi" value="${esc(s.lundi)}" ${g ? 'disabled' : ''}><span class="hint" id="tpHLundi"></span><span class="err" id="tpELundi"></span></label>
        </div></div>
      <div class="step-c glass" data-st><span class="label">Étape 2 · Prix saisis</span><h3>Chantiers au prix fixé à la main</h3><p>Prix HT en euros par m³. ${prec && !g ? 'Pré-remplis avec la semaine précédente.' : ''}</p>
        <div class="fields tp-fields">
          ${manuelles.length ? manuelles.map(({ c, l }) => `<label class="field">${esc(c.nom)}${l.palier ? ' · ' + esc(l.palier) : ''}<div class="money"><input class="in" data-man="${esc(l.id)}" inputmode="decimal" autocomplete="off" value="${esc(s.manuels[l.id] || '')}" placeholder="Laisser vide si inconnu"><em>€ HT / m³</em></div><span class="err" id="tpE-m-${esc(l.id)}"></span></label>`).join('')
            : '<p class="muted">Aucun chantier n\'est au prix saisi.</p>'}
          <label class="field">Date des prix relevés (facultatif)<input class="in" type="date" id="tpReleve" value="${esc(s.releve)}"><span class="hint">Le vendredi précédant la publication.</span></label>
        </div>
        ${g ? `<label class="envoi-case"><input type="checkbox" id="tpCfg" ${s.configActuelle ? 'checked' : ''}><span><b>Appliquer la liste de chantiers actuelle</b> <span>(sinon la semaine garde les chantiers et les modes de calcul de son enregistrement)</span></span></label>` : ''}</div>
    </div>
    <div class="panel glass" data-st><div class="panel-h"><div><span class="label">Étape 3 · Vérifier</span><h2 style="margin-top:6px">Aperçu de la grille chantiers</h2><p id="tpApercuSous"></p></div>
      <div class="seg glass glide" id="tpUniteS" aria-label="Unité de prix"></div></div><div id="tpApercu"></div></div>`;
  majDirem();
  ['gazole', 'gnr', 'fod'].forEach(k => {
    const el = $('#tpIn-' + k);
    el.addEventListener('input', () => { s[k] = el.value; if (s.auto && TP.lireLitre(el.value) !== s.auto.ttc[k]) s.source = 'manuel'; majSaisie(); });
    el.addEventListener('blur', () => majSaisie(true));
  });
  $('#tpLundi').addEventListener('change', e => { s.lundi = e.target.value; majSaisie(true); });
  $('#tpReleve').addEventListener('change', e => { s.releve = e.target.value; });
  $$('[data-man]', box).forEach(el => { el.addEventListener('input', () => { s.manuels[el.dataset.man] = el.value; majSaisie(); }); el.addEventListener('blur', () => majSaisie(true)); });
  if ($('#tpCfg')) $('#tpCfg').onchange = e => { s.configActuelle = e.target.checked; renderSaisie(box); stagger(box); };
  $('#tpSave').onclick = enregistrerSemaine;
  seg($('#tpUniteS'), [['m3', '€ / m³'], ['l', '€ / litre']], ST.unite, k => { ST.unite = k; majSaisie(); });
  majSaisie();
}
function majSaisie(surSortie) {
  if (!$('#tpSave')) return;
  const s = ST.saisie, r = lireSaisie(), cfg = r.cfg;
  const err = (id, inp, msg) => { const el = $('#' + id); if (!el) return; const m = msg && (surSortie || el.textContent); el.textContent = m ? msg : ''; if (inp) inp.classList.toggle('bad', !!m); };
  ['gazole', 'gnr', 'fod'].forEach(k => {
    err('tpE-' + k, $('#tpIn-' + k), r.e[k]);
    const h = $('#tpH-' + k), v = r.v[k];
    h.textContent = v !== null ? `Soit ${TP.format(TP.arr(v / (1 + cfg.tva / 100), 5), 5)} € HT / l, ${TP.format(TP.arrondi(TP.arr(v / (1 + cfg.tva / 100), 5) * 1000), 2)} € HT / m³${s.auto && s.auto.ttc[k] === v ? ' · valeur du ministère' : ''}` : '';
  });
  err('tpELundi', $('#tpLundi'), r.e.lundi);
  const sem = s.lundi ? TP.semaineIso(s.lundi) : null;
  $('#tpHLundi').textContent = sem && !r.e.lundi ? `Semaine ${sem.semaine} de ${sem.annee}` : '';
  cfg.chantiers.forEach(c => c.lignes.forEach(l => { if (l.base === 'MANUEL') err('tpE-m-' + l.id, $(`[data-man="${CSS.escape(l.id)}"]`), r.e['m-' + l.id]); }));
  $('#tpSave').disabled = !r.ok;
  const ap = $('#tpApercu');
  if (!['gazole', 'gnr', 'fod'].every(k => r.v[k] !== null)) {
    $('#tpApercuSous').textContent = '';
    ap.innerHTML = `<div class="empty"><span class="ic">${ic('table')}</span><h3>L'aperçu apparaît avec les trois prix du barème</h3><p>Chaque ligne se calcule selon le mode de calcul du chantier.</p></div>`; return;
  }
  const bar = { gazole_ttc: r.v.gazole, gnr_ttc: r.v.gnr, fod_ttc: r.v.fod };
  const lignes = TP.calculerChantiers(cfg.chantiers, bar, r.man, cfg.tva);
  const g = s.id ? ST.grilles.find(x => x.id === s.id) : null, comp = g ? tpPrec(g) : tpCourante();
  $('#tpApercuSous').textContent = `${r.manquants ? `${r.manquants} prix saisi${r.manquants > 1 ? 's' : ''} manquant${r.manquants > 1 ? 's' : ''} : ${r.manquants > 1 ? 'ces chantiers afficheront' : 'ce chantier affichera'} « Sur demande ». ` : ''}${comp ? `Écarts calculés par rapport à la semaine ${comp.semaine}.` : ''}`;
  ap.innerHTML = tableChantiers(lignes, { avant: comp && comp.calcul.lignes });
}
async function enregistrerSemaine() {
  const r = lireSaisie(); if (!r.ok) { majSaisie(true); return; }
  const s = ST.saisie, btn = $('#tpSave'), lib = btn.innerHTML;
  btn.disabled = true; btn.innerHTML = '<span class="spin" style="border-top-color:#fff"></span>Enregistrement';
  const auto = s.source === 'auto' && s.auto;
  const detail = auto ? { fichier: s.auto.fichier, colonnes: s.auto.colonnes, releve_le: s.auto.releve_le, lu_le: s.auto.lu_le, htt: s.auto.htt } : {};
  const args = { p_releve: s.releve || null, p_gazole: r.v.gazole, p_gnr: r.v.gnr, p_fod: r.v.fod, p_source: auto ? 'auto' : 'manuel', p_source_detail: detail, p_manuels: r.man };
  const { data, error } = s.id
    ? await sb.rpc('gt_tp_modifier_grille', { p_id: s.id, ...args, p_config_actuelle: !!s.configActuelle })
    : await sb.rpc('gt_tp_enregistrer_grille', { p_lundi: s.lundi, ...args });
  if (error || !data) { btn.disabled = false; btn.innerHTML = lib; toast(msgErreur(error, 'Enregistrement impossible. Vérifiez votre connexion puis réessayez.'), 'alert'); return; }
  const g = Array.isArray(data) ? data[0] : data;
  const i = ST.grilles.findIndex(x => x.id === g.id);
  if (i >= 0) ST.grilles[i] = g; else ST.grilles.push(g);
  trierTP();
  ST.selId = g.id; ST.saisie = null; ST.vue = ST.vue === 'semaines' ? 'chantiers' : ST.vue;
  await transitionTP();
  toast(s.id ? `Semaine ${g.semaine} modifiée` : `Semaine ${g.semaine} enregistrée : grille chantiers et SMDEA calculées`);
  chargerJournal();
}

/* =====================================================================
   ÉDITION DES CHANTIERS ET DES LOTS SMDEA
   Les montants restent en texte pendant la saisie (virgule, signe moins) et sont convertis à l'enregistrement.
   ===================================================================== */
function ouvrirEdition() {
  if (!S.admin) return;
  ST.edit = {
    chantiers: clone(ST.params.chantiers).map(c => ({ ...c, lignes: c.lignes.map(l => ({ ...l, palier: l.palier || '', produit: TP.produitDeLigne(l), ajout: l.base === 'MANUEL' ? '0' : TP.format(l.ajout, 2).replace(/\s/g, '') })) })),
    smdea: clone(ST.params.smdea).map(l => ({ ...l, qmin: String(l.qmin), qmax: String(l.qmax), ajust: TP.format(l.ajust, 3).replace(/\s/g, ''), lot: String(l.lot) }))
  };
  transitionTP();
}
function normaliser(ed) {
  const ent = t => { const s = String(t).replace(/[\s  ]/g, ''); return /^\d+$/.test(s) ? parseInt(s, 10) : NaN; };
  const chantiers = ed.chantiers.map(c => ({ id: c.id, nom: c.nom.trim(), lignes: c.lignes.map(l => ({ id: l.id, palier: l.palier.trim() || null, base: l.base, produit: l.produit, ajout: l.base === 'MANUEL' ? 0 : (TP.lireMontant(l.ajout || '0') ?? NaN) })) }));
  const smdea = ed.smdea.map(l => ({ lot: ent(l.lot), produit: l.produit, lieu: l.lieu.trim(), qmin: ent(l.qmin), qmax: ent(l.qmax), ajust: TP.lireMontant(l.ajust || '0', 3) ?? NaN, delai: (l.delai || '').trim() || '24h à 48h' }));
  const pbs = [...TP.verifierChantiers(chantiers), ...TP.verifierSmdea(smdea)];
  return { chantiers, smdea, pbs };
}
function renderEdition(box) {
  const ed = ST.edit, chantiers = ST.vue !== 'smdea';
  box.innerHTML = `
    <div class="head glass" data-st>
      <div class="txt"><span class="label">${chantiers ? 'Modifier les chantiers' : 'Modifier les lots SMDEA'}</span>
        <h1 style="margin-top:8px">${chantiers ? 'Chantiers, paliers et mode de calcul' : 'Accord-cadre SMDEA'}</h1>
        <p>${chantiers ? 'Ajoutez, renommez ou supprimez un chantier, ses paliers, et choisissez pour chaque ligne son produit (couleur du prix), sa base (barème GNR, gazole, fioul, ou prix saisi chaque semaine) et le montant ajouté en euros par m³ (négatif pour une remise).'
          : 'Majoration ou remise en euros par litre HT, fixe pour la durée du marché. Le prix net suit le barème DIREM de chaque semaine.'}
          Les semaines déjà enregistrées ne changent pas.</p></div>
      <div class="seg glass glide" id="tpEdVue" aria-label="Que modifier"></div>
    </div>
    <div id="tpEdCorps">${chantiers ? editeurChantiers(ed) : editeurSmdea(ed)}</div>
    <div class="calc-bar glass" id="tpEdBar"><span id="tpEdTxt"></span>
      <div class="btn-row"><button class="btn ghost sm mag" data-tp="ed-annuler">Annuler</button><button class="btn sm mag" id="tpEdSave">Enregistrer</button></div></div>`;
  seg($('#tpEdVue'), [['chantiers', 'Chantiers'], ['smdea', 'Lots SMDEA']], chantiers ? 'chantiers' : 'smdea', async k => {
    ST.vue = k; store.set('gt-tp-vue', k);
    const c = $('#tpEdCorps'); await animOut(c, -4, 140); c.getAnimations().forEach(a => a.cancel());
    renderEdition(box); stagger(box);
  });
  $('#tpEdSave').onclick = enregistrerEdition;
  majEdition();
}
const optProduits = sel => TP.PRODUITS.map(p => `<option value="${p.k}" ${p.k === sel ? 'selected' : ''}>${p.nom}</option>`).join('');
const optBases = sel => TP.BASES.map(b => `<option value="${b.k}" ${b.k === sel ? 'selected' : ''}>${b.k === 'MANUEL' ? 'Prix saisi' : b.k + ' · ' + b.court}</option>`).join('');
function editeurChantiers(ed) {
  return `<div class="tp-ed">${ed.chantiers.map((c, ci) => `<article class="tp-card glass" data-c="${ci}" data-st>
      <div class="tp-card-h"><input class="in nom" data-f="nom" value="${esc(c.nom)}" maxlength="80" aria-label="Nom du chantier" placeholder="Nom du chantier">
        <div class="btn-row">
          <button class="icon-btn sm mag" data-ed="haut" aria-label="Monter" title="Monter" ${ci === 0 ? 'disabled' : ''}>${ic('up')}</button>
          <button class="icon-btn sm mag" data-ed="bas" aria-label="Descendre" title="Descendre" ${ci === ed.chantiers.length - 1 ? 'disabled' : ''}>${ic('dn')}</button>
          <button class="icon-btn sm mag danger" data-ed="suppr-ch" aria-label="Supprimer le chantier" title="Supprimer le chantier">${ic('trash')}</button></div></div>
      ${c.lignes.map((l, li) => `<div class="tp-ln" data-l="${li}">
        <input class="in" data-f="palier" value="${esc(l.palier)}" maxlength="40" placeholder="${c.lignes.length > 1 ? 'Palier (ex. < 500 L)' : 'Palier (facultatif)'}" aria-label="Palier">
        <select class="in prodsel ${esc(l.produit)}" data-f="produit" aria-label="Produit (couleur du prix)" title="Produit : couleur du prix">${optProduits(l.produit)}</select>
        <select class="in" data-f="base" aria-label="Base de calcul">${optBases(l.base)}</select>
        <span class="eg">${l.base === 'MANUEL' ? '' : '+'}</span>
        <div class="money" ${l.base === 'MANUEL' ? 'hidden' : ''}><input class="in aj" data-f="ajout" inputmode="decimal" value="${esc(l.ajout)}" aria-label="Montant ajouté"><em>€ / m³</em></div>
        <span class="res"></span>
        <button class="icon-btn sm mag danger" data-ed="suppr-l" aria-label="Supprimer la ligne" title="Supprimer la ligne" ${c.lignes.length === 1 ? 'disabled' : ''}>${ic('x')}</button></div>`).join('')}
      <div class="tp-card-f"><button type="button" class="lien" data-ed="ajout-l">${ic('plus')}Ajouter un palier</button></div>
    </article>`).join('')}
    <button class="btn ghost mag tp-ajout" data-ed="ajout-ch">${ic('plus')}Ajouter un chantier</button></div>`;
}
function editeurSmdea(ed) {
  return `<div class="panel glass" data-st><div class="tp-table"><table class="g tp ed-smdea"><thead><tr><th>Lot</th><th>Produit</th><th>Livré…</th><th class="r">Qté min. (L)</th><th class="r">Qté max. (L)</th><th class="r">Majoration ou remise</th><th>Délai</th><th class="r">Prix net HT / l</th><th></th></tr></thead>
    <tbody>${ed.smdea.map((l, i) => `<tr data-s="${i}">
      <td><input class="in xs" data-f="lot" inputmode="numeric" value="${esc(l.lot)}" aria-label="Numéro de lot"></td>
      <td><select class="in xs" data-f="produit" aria-label="Produit"><option value="GO" ${l.produit === 'GO' ? 'selected' : ''}>Gazole</option><option value="GNR" ${l.produit === 'GNR' ? 'selected' : ''}>GNR</option></select></td>
      <td><input class="in xs wide" data-f="lieu" value="${esc(l.lieu)}" aria-label="Lieu de livraison"></td>
      <td><input class="in xs r" data-f="qmin" inputmode="numeric" value="${esc(l.qmin)}" aria-label="Quantité minimum"></td>
      <td><input class="in xs r" data-f="qmax" inputmode="numeric" value="${esc(l.qmax)}" aria-label="Quantité maximum"></td>
      <td><div class="money"><input class="in xs r" data-f="ajust" inputmode="decimal" value="${esc(l.ajust)}" aria-label="Majoration ou remise"><em>€ / l</em></div></td>
      <td><input class="in xs" data-f="delai" value="${esc(l.delai)}" aria-label="Délai de livraison"></td>
      <td class="r res"></td>
      <td><button class="icon-btn sm mag danger" data-ed="suppr-lot" aria-label="Supprimer le lot" title="Supprimer le lot">${ic('x')}</button></td></tr>`).join('')}</tbody></table></div>
    <div class="tp-card-f" style="padding:16px 0 0"><button type="button" class="lien" data-ed="ajout-lot">${ic('plus')}Ajouter un lot</button></div></div>`;
}
function majEdition() {
  const ed = ST.edit, n = normaliser(ed), g = tpCourante();
  const bar = g ? baremeDe(g) : null, tva = tvaTP();
  // résultat de chaque ligne avec le barème de la semaine en cours
  if (ST.vue !== 'smdea') {
    $$('.tp-card').forEach(card => {
      const c = n.chantiers[+card.dataset.c];
      $$('.tp-ln', card).forEach(ln => {
        const l = c.lignes[+ln.dataset.l], res = $('.res', ln), aj = $('[data-f="ajout"]', ln);
        if (aj) aj.classList.toggle('bad', l.base !== 'MANUEL' && !Number.isFinite(l.ajout));
        if (l.base === 'MANUEL') { res.innerHTML = '<small>Saisi chaque semaine</small>'; return; }
        if (!bar || !Number.isFinite(l.ajout)) { res.innerHTML = '<small>—</small>'; return; }
        const v = TP.calculerChantiers([{ id: 'x', nom: 'x', lignes: [l] }], bar, {}, tva)[0].lignes[0].ht_m3;
        res.innerHTML = `${prixM3(v)}<small>semaine ${g.semaine}</small>`;
      });
    });
  } else {
    $$('tr[data-s]').forEach(tr => {
      const l = n.smdea[+tr.dataset.s], res = $('.res', tr);
      const aj = $('[data-f="ajust"]', tr); aj.classList.toggle('bad', !Number.isFinite(l.ajust));
      if (!bar || !Number.isFinite(l.ajust)) { res.textContent = '—'; return; }
      res.textContent = TP.format(TP.calculerSmdea([l], bar, tva)[0].net_ht_l, 5) + ' €';
    });
  }
  const orig = { chantiers: ST.params.chantiers, smdea: ST.params.smdea };
  const chg = JSON.stringify({ c: n.chantiers, s: n.smdea }) !== JSON.stringify({ c: orig.chantiers.map(c => ({ id: c.id, nom: c.nom, lignes: c.lignes.map(l => ({ id: l.id, palier: l.palier || null, base: l.base, produit: TP.produitDeLigne(l), ajout: +l.ajout })) })), s: orig.smdea.map(l => ({ lot: l.lot, produit: l.produit, lieu: l.lieu, qmin: +l.qmin, qmax: +l.qmax, ajust: +l.ajust, delai: l.delai })) });
  $('#tpEdTxt').innerHTML = n.pbs.length ? `<span style="color:var(--err)">${esc(n.pbs[0])}</span>` : chg ? 'Modifications non enregistrées' : 'Aucune modification';
  $('#tpEdSave').disabled = !!n.pbs.length || !chg;
}
async function enregistrerEdition() {
  const n = normaliser(ST.edit); if (n.pbs.length) { majEdition(); return; }
  const btn = $('#tpEdSave'); btn.disabled = true; btn.textContent = 'Enregistrement';
  const { data, error } = await sb.rpc('gt_tp_enregistrer_parametres', { p_chantiers: n.chantiers, p_smdea: n.smdea });
  btn.disabled = false; btn.textContent = 'Enregistrer';
  if (error || !data) { toast(msgErreur(error, 'Enregistrement impossible. Vérifiez votre connexion puis réessayez.'), 'alert'); return; }
  ST.params = Array.isArray(data) ? data[0] : data; ST.edit = null;
  await transitionTP();
  toast('Enregistré : s\'applique à la prochaine semaine enregistrée');
  chargerJournal();
}
/* saisie dans l'éditeur */
$('#v-tp').addEventListener('input', e => {
  if (!ST.edit) return;
  const f = e.target.dataset.f; if (!f) return;
  const card = e.target.closest('[data-c]'), ln = e.target.closest('[data-l]'), tr = e.target.closest('[data-s]');
  if (tr) ST.edit.smdea[+tr.dataset.s][f] = e.target.value;
  else if (card && ln) ST.edit.chantiers[+card.dataset.c].lignes[+ln.dataset.l][f] = e.target.value;
  else if (card && f === 'nom') ST.edit.chantiers[+card.dataset.c].nom = e.target.value;
  majEdition();
});
$('#v-tp').addEventListener('change', e => {
  if (!ST.edit || !['base', 'produit'].includes(e.target.dataset.f)) return;
  const card = e.target.closest('[data-c]'), ln = e.target.closest('[data-l]');
  if (!card || !ln) return;
  const l = ST.edit.chantiers[+card.dataset.c].lignes[+ln.dataset.l];
  const ps = $('[data-f="produit"]', ln);
  if (e.target.dataset.f === 'produit') { l.produit = e.target.value; ps.className = `in prodsel ${l.produit}`; majEdition(); return; }
  // un barème choisi entraîne son produit (PGOD -> gazole…) ; le produit reste modifiable ensuite
  l.base = e.target.value; if (l.base === 'MANUEL') l.ajout = '0';
  if (l.base !== 'MANUEL') { l.produit = TP.produitParDefaut(l.base); ps.value = l.produit; ps.className = `in prodsel ${l.produit}`; }
  const m = $('.money', ln); m.hidden = l.base === 'MANUEL'; $('.eg', ln).textContent = l.base === 'MANUEL' ? '' : '+';
  if (!m.hidden) m.animate([{ opacity: 0 }, { opacity: 1 }], { duration: RM ? 100 : 260, easing: EASE });
  majEdition();
});
/* ajout, suppression, déplacement : la carte concernée apparaît ou disparaît en douceur */
async function structure(action, card, ln, tr) {
  const ed = ST.edit, ci = card ? +card.dataset.c : -1;
  const corps = $('#tpEdCorps');
  const refaire = (focus) => { corps.innerHTML = ST.vue === 'smdea' ? editeurSmdea(ed) : editeurChantiers(ed); majEdition(); if (focus) { const el = $(focus, corps); if (el) { el.focus({ preventScroll: true }); el.closest('.tp-card,tr').animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: RM ? 120 : 420, easing: EASE }); } } };
  const sortir = el => el ? el.animate([{ opacity: 1 }, { opacity: 0, transform: 'scale(.98)' }], { duration: RM ? 100 : 200, easing: EASE, fill: 'forwards' }).done : Promise.resolve();
  const ids = () => ed.chantiers.flatMap(c => c.lignes.map(l => l.id));
  switch (action) {
    case 'ajout-ch': {
      const id = TP.nouvelId('c', ed.chantiers.map(c => c.id));
      ed.chantiers.push({ id, nom: '', lignes: [{ id: TP.nouvelId('l', ids()), palier: '', base: 'PGNRD', produit: 'gnr', ajout: '0' }] });
      refaire(`[data-c="${ed.chantiers.length - 1}"] [data-f="nom"]`); break;
    }
    case 'suppr-ch': await sortir(card); ed.chantiers.splice(ci, 1); refaire(); break;
    case 'haut': case 'bas': {
      const j = action === 'haut' ? ci - 1 : ci + 1; if (j < 0 || j >= ed.chantiers.length) return;
      [ed.chantiers[ci], ed.chantiers[j]] = [ed.chantiers[j], ed.chantiers[ci]];
      refaire(`[data-c="${j}"] [data-f="nom"]`); break;
    }
    case 'ajout-l': {
      const c = ed.chantiers[ci], dern = c.lignes[c.lignes.length - 1];
      c.lignes.push({ id: TP.nouvelId('l', ids()), palier: '', base: dern ? dern.base : 'PGNRD', produit: dern ? dern.produit : 'gnr', ajout: '0' });
      refaire(`[data-c="${ci}"] [data-l="${c.lignes.length - 1}"] [data-f="palier"]`); break;
    }
    case 'suppr-l': await sortir(ln); ed.chantiers[ci].lignes.splice(+ln.dataset.l, 1); refaire(); break;
    case 'ajout-lot': {
      const n = Math.max(0, ...ed.smdea.map(l => parseInt(l.lot, 10) || 0)) + 1;
      ed.smdea.push({ lot: String(n), produit: 'GO', lieu: 'dans la cuve située au centre de ', qmin: '0', qmax: '0', ajust: '0,000', delai: '24h à 48h' });
      refaire(`tr[data-s="${ed.smdea.length - 1}"] [data-f="lieu"]`); break;
    }
    case 'suppr-lot': await sortir(tr); ed.smdea.splice(+tr.dataset.s, 1); refaire(); break;
  }
}

/* =====================================================================
   ACTIONS
   ===================================================================== */
document.addEventListener('click', async e => {
  const ed = e.target.closest('[data-ed]');
  if (ed && ST.edit && !ed.disabled) { e.preventDefault(); structure(ed.dataset.ed, ed.closest('[data-c]'), ed.closest('[data-l]'), ed.closest('[data-s]')); return; }
  const b = e.target.closest('[data-tp]'); if (!b) return;
  const g = b.dataset.id ? ST.grilles.find(x => String(x.id) === b.dataset.id) : null;
  switch (b.dataset.tp) {
    case 'nouvelle': ouvrirSaisie(null); break;
    case 'modifier': if (g) ouvrirSaisie(g); break;
    case 'annuler': fermerSaisie(); break;
    case 'direm': recupererDirem(true); break;
    case 'editer': ouvrirEdition(); break;
    case 'ed-annuler': ST.edit = null; transitionTP(); toast('Modifications annulées', 'undo'); break;
    case 'courante': ST.selId = null; transitionTP(); break;
    case 'voir': if (g) { ST.selId = g.id; ST.vue = 'chantiers'; store.set('gt-tp-vue', 'chantiers'); transitionTP(); } break;
    case 'supprimer': if (g) demanderSuppressionTP(g); break;
    case 'supprimer-ok': if (g) supprimerTP(g, b); break;
    case 'pdf': case 'pdf-ch': if (!g) break;
      b.disabled = true;
      try {
        const smdea = b.dataset.tp === 'pdf' && ST.vue === 'smdea';
        const pdf = smdea ? await GT_TP_PDF.smdea(g, ST.unite) : await GT_TP_PDF.chantiers(g, tpPrec(g), ST.unite);
        GT_PDF.telecharger(pdf);
      } catch (err) { console.error(err); toast('PDF impossible à créer : vérifiez votre connexion internet puis réessayez', 'alert'); }
      b.disabled = false; break;
  }
});
function demanderSuppressionTP(g) {
  if (!S.admin) return;
  fermerToutes();
  $('#tsTexte').textContent = `Semaine ${g.semaine} · ${g.annee} · barème du lundi ${TP.dateFr(g.lundi)}.`;
  $('#tsOk').dataset.id = g.id;
  ouvrir($('#tpSupprOverlay'));
}
async function supprimerTP(g, btn) {
  btn.disabled = true;
  const { error } = await sb.rpc('gt_tp_supprimer_grille', { p_id: g.id });
  btn.disabled = false;
  if (error) { toast(msgErreur(error, 'Suppression impossible. Vérifiez votre connexion puis réessayez.'), 'alert'); return; }
  ST.grilles = ST.grilles.filter(x => x.id !== g.id);
  if (ST.selId === g.id) ST.selId = null;
  await fermer($('#tpSupprOverlay'));
  toast('Semaine supprimée : une copie reste dans l\'historique');
  renderTP(); stagger($('#v-tp'));
  chargerJournal();
}

/* =====================================================================
   HISTORIQUE (appelé par decrireJournal d'app.js)
   ===================================================================== */
function decrireJournalTP(e) {
  if (e.action.startsWith('cli_') && typeof decrireJournalCli === 'function') return decrireJournalCli(e);
  const d = e.detail || {}, f4 = v => v === undefined || v === null ? '' : TP.format(v, 4) + ' €';
  const bar = x => `GNR ${f4(x.gnr_ttc)} · FOD ${f4(x.fod_ttc)} · Gazole ${f4(x.gazole_ttc)} TTC / l`;
  switch (e.action) {
    case 'tp_grille_enregistree':
      return { t: `Chantiers TP : semaine ${d.semaine} enregistrée`, i: 'cone', c: '', p: `Barème du lundi ${TP.dateFr(d.lundi)}, ${d.source === 'auto' ? 'récupéré automatiquement' : 'saisi à la main'}`, l: [bar(d)] };
    case 'tp_grille_modifiee': {
      const a = d.avant || {}, n = d.apres || {}, l = [];
      ['gnr_ttc', 'fod_ttc', 'gazole_ttc'].forEach(k => { if (+a[k] !== +n[k]) l.push(`${k === 'gnr_ttc' ? 'GNR' : k === 'fod_ttc' ? 'FOD' : 'Gazole'} : ${f4(a[k])} → ${f4(n[k])}`); });
      if (JSON.stringify(a.manuels) !== JSON.stringify(n.manuels)) l.push('Prix saisis modifiés');
      if (d.config_actuelle) l.push('Liste de chantiers actuelle appliquée');
      return { t: `Chantiers TP : semaine ${n.semaine} modifiée`, i: 'edit', c: '', p: `Barème du lundi ${TP.dateFr(n.lundi)}`, l };
    }
    case 'tp_grille_supprimee': {
      const r = d.resume || {};
      return { t: `Chantiers TP : semaine ${r.semaine} supprimée`, i: 'trash', c: 'err', p: `Barème du lundi ${TP.dateFr(r.lundi)} · copie conservée`, l: [bar(r)] };
    }
    case 'tp_parametres_modifies': {
      const l = [];
      (d.ajoutes || []).forEach(n => l.push(`Chantier ajouté : ${n}`));
      (d.supprimes || []).forEach(n => l.push(`Chantier supprimé : ${n}`));
      (d.modifies || []).forEach(m => {
        const a = m.avant || {}, n = m.apres || {};
        if (a.nom !== n.nom) l.push(`Chantier renommé : ${a.nom} → ${n.nom}`);
        const desc = c => (c.lignes || []).map(x => `${x.palier ? x.palier + ' : ' : ''}${decrireLigne(x)}`).join(' ; ');
        if (desc(a) !== desc(n)) l.push(`${n.nom} : ${desc(a)} → ${desc(n)}`);
      });
      (d.lots || []).forEach(m => {
        const a = m.avant, n = m.apres;
        if (!a) l.push(`SMDEA lot ${n.lot} ajouté`); else if (!n) l.push(`SMDEA lot ${a.lot} supprimé`);
        else l.push(`SMDEA lot ${n.lot}${+a.ajust !== +n.ajust ? ` : ${TP.signe(+a.ajust, 3)} € → ${TP.signe(+n.ajust, 3)} € / l` : ' modifié'}`);
      });
      return { t: 'Chantiers TP : chantiers ou lots modifiés', i: 'sliders', c: '', p: `${l.length} changement${l.length > 1 ? 's' : ''}`, l };
    }
  }
  return null;
}
