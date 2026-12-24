/* =====================================================================
   Grille tarifaire · Marchés publics (Ville de Castres, groupement Tisséo)
   Demande de Justine Deldossi (direction) des 23 et 24/12/2026.
   - Barème public : saisi avec sa date d'application, HT et TTC ; tout l'historique est gardé, on retrouve le barème
     d'un jour donné et son PDF (à joindre aux factures).
   - Lecture en deux temps : les clients en cartes, puis les grilles du client choisi (adresse propre à chaque écran).
   - Un marché par contrat ou par membre du groupement : remises, prix nets, destinataires, envoi.
   - Castres : comparaison interne avec le prix DGEC, on facture le moins cher des deux.
   - Aucun envoi à un client sans accord de la direction enregistré (verrou en base, SQL 62a).
   Calcul : js/mp-calcul.js. Chargé après clients.js et avant nav.js.
   ===================================================================== */
'use strict';
const MPC = window.GT_MP;
const MP = { charge: false, absent: false, baremes: [], marches: [], envois: [], dgec: [], ecran: null, retour: null, sel: store.get('gt-mp-sel', null), onglet: 'prix', jour: null, histo: null, gestes: {}, nouveau: null, confirme: null };
const mpJour = () => MPC.maintenantParis().jour;
const MP_ROUTE = 'grilles/marches-publics';
// écran : null = cartes des clients, 'castres' ou 'tisseo' = grilles du client, 'nouveau-bareme' = saisie (administrateurs)
const mpEcranAdresse = () => { const x = (new RegExp('^#/?' + MP_ROUTE + '/([a-z-]+)$').exec(location.hash) || [])[1]; return x && (MPC.GROUPE[x] || x === 'nouveau-bareme') ? x : null; };
MP.ecran = mpEcranAdresse();
const mpClient = () => MPC.GROUPE[MP.ecran] || null;
const mpMarches = g => MP.marches.filter(m => m.groupe === g);
const mpSel = () => { const l = mpMarches(MP.ecran); return l.find(m => m.id === MP.sel) || l[0] || null; };
const mpE = v => MPC.num(v) ? MPC.format(v) + ' €' : '—';
const mpNum = t => { const s = String(t ?? '').replace(/[\s\u00A0\u202F€]/g, '').replace(',', '.'); return s === '' ? null : /^-?\d+(\.\d+)?$/.test(s) ? +s : NaN; };
const mpVal = v => MPC.num(v) ? String(v).replace('.', ',') : '';
const mpPastille = p => `<span class="mp-pt" style="background:${MPC.PRODUIT[p].fond}"></span>`;
const mpGroupes = g => g.map(k => MPC.GROUPE[k].nom).join(' et ');
const mpListe = t => [...new Set(String(t || '').split(/[\s,;]+/).map(x => x.trim().toLowerCase()).filter(Boolean))];

/* ---------- données ---------- */
async function chargerMP() {
  const [b, m, d, tp] = await Promise.all([
    sb.from('gt_mp_baremes').select('*').order('date_application', { ascending: false }).order('id', { ascending: false }).limit(1000),
    sb.from('gt_mp_marches').select('*').order('ordre'),
    sb.from('gt_mp_dgec').select('releve_le,prix').order('releve_le', { ascending: false }).limit(300),
    sb.from('gt_tp_grilles').select('releve_le,gazole_ttc,gnr_ttc,fod_ttc').order('lundi', { ascending: false }).limit(300)
  ]);
  MP.absent = !!(b.error || m.error); MP.baremes = b.data || []; MP.marches = m.data || [];
  // relevés DGEC : ceux de la grille TP (€/l, sans le SP95) complétés par ceux enregistrés ici (€/m³)
  const r = new Map();
  (tp.data || []).filter(x => x.releve_le).forEach(x => r.set(x.releve_le, { gazole: MPC.arr(x.gazole_ttc * 1000), gnr: MPC.arr(x.gnr_ttc * 1000), fod: MPC.arr(x.fod_ttc * 1000) }));
  (d.data || []).forEach(x => r.set(x.releve_le, { ...(r.get(x.releve_le) || {}), ...x.prix }));
  MP.dgec = [...r].map(([releve_le, prix]) => ({ releve_le, prix }));
  const e = await sb.from('gt_mp_envois').select('id,marche_id,bareme_id,cible,declencheur,statut,destinataires,message,par_email,cree_le').order('id', { ascending: false }).limit(200);
  MP.envois = e.data || [];
  MP.charge = true;
}

/* ---------- écran ---------- */
function renderMP() {
  const v = $('#v-mp');
  v.oninput = mpSaisie; v.onchange = mpChange; v.onclick = mpClic;
  if (!MP.charge) { v.innerHTML = '<div class="panel glass" data-st><div class="spin" style="width:24px;height:24px;margin:24px auto"></div></div>'; chargerMP().then(() => { if (S.tab === 'mp') { renderMP(); stagger(v); } }); return; }
  const tete = `<div class="head glass" data-st><div class="txt"><span class="label">Grilles tarifaires</span><h1 style="margin-top:8px">Marchés publics</h1>
    <p>Choisissez un client pour voir ses grilles. Rien ne part chez un client sans l'accord de la direction.</p></div></div>`;
  if (MP.absent) { v.innerHTML = `${tete}<div class="panel glass empty" data-st><span class="ic">${ic('building')}</span><h3>Marchés publics à installer</h3><p>Un administrateur exécute dans Supabase › SQL Editor les scripts <b>62a</b> à <b>62g</b> (un onglet par fichier), puis recharge la page.</p></div>`; return; }
  MP.jour = MP.jour || mpJour(); MP.histo = MP.histo || mpJour();
  if (MP.ecran === 'nouveau-bareme' && !S.admin) MP.ecran = null;
  const h = '#' + MP_ROUTE + (MP.ecran ? '/' + MP.ecran : '');
  if (location.hash !== h) history.replaceState(null, '', h);
  const c = mpClient();
  if (MP.ecran === 'nouveau-bareme') {
    v.innerHTML = `${mpTete('Nouveau barème', 'Prix publics en euros HT par m³. Le barème s\'applique jusqu\'au suivant.')}
      <div class="panel glass" data-st id="mpBareme">${mpFormBareme()}</div>`;
  } else if (c) {
    v.innerHTML = `${mpTete(c.nom, mpSousTitre(c.k), S.admin ? `<button class="btn mag" data-mp="nouveau">${ic('plus')}Nouveau barème</button>` : '')}
      ${mpMarches(c.k).length > 1 ? '<div class="mp-choix" data-st><div class="seg glass glide" id="mpMarches" role="tablist" aria-label="Marché"></div></div>' : ''}
      <div class="panel glass" data-st id="mpMarche">${mpBlocMarche()}</div>
      <div class="panel glass" data-st id="mpHisto">${mpBlocHisto()}</div>`;
    if ($('#mpMarches')) seg($('#mpMarches'), mpMarches(c.k).map(m => [m.id, mpNomCourt(m)]), mpSel().id, mpChoisir);
    mpOnglets();
  } else {
    v.innerHTML = `${tete}<div class="cl-cartes" data-st>
      ${S.admin ? `<button type="button" class="cl-carte nouvelle mag" data-mp="nouveau"><span class="cl-carte-ic">${ic('plus')}</span><b>Nouveau barème</b><small>Prix publics de la semaine, pour un ou plusieurs clients</small></button>` : ''}
      ${MPC.GROUPES.filter(g => mpMarches(g.k).length).map(mpCarteClient).join('')}</div>`;
  }
}
const mpTete = (titre, texte, actions = '') => `<div class="mp-retour" data-st><button class="btn ghost sm mag" data-mp="retour">${ic('back')}${MP.ecran === 'nouveau-bareme' && MP.retour ? esc(MPC.GROUPE[MP.retour].nom) : 'Tous les clients'}</button></div>
  <div class="head glass" data-st><div class="txt"><span class="label">Marchés publics</span><h1 style="margin-top:8px">${esc(titre)}</h1><p>${esc(texte)}</p></div>${actions ? `<div class="btn-row">${actions}</div>` : ''}</div>`;
const mpPluriel = (n, un, des) => `${n} ${n > 1 ? des : un}`;
const mpSousTitre = g => { const l = mpMarches(g), sites = l.flatMap(m => m.lignes).filter(x => x.site).length; return mpPluriel(l.length, 'marché', 'marchés') + (sites ? ` · ${sites} prix par site` : ''); };
const mpNomCourt = m => { const n = m.nom.replace(/^Castres · /, ''); return n.charAt(0).toUpperCase() + n.slice(1); };
function mpCarteClient(g) {
  const l = mpMarches(g.k), b = MPC.baremeAu(MP.baremes, g.k, mpJour()), sans = l.filter(m => !m.valide_le).length, auto = l.filter(m => m.mode === 'auto').length;
  const ini = g.nom.split(/\s+/).filter(x => x.length > 2).map(x => x[0]).join('').slice(0, 2).toUpperCase();
  return `<button type="button" class="cl-carte mag" data-mp="client-ouvrir" data-g="${g.k}" aria-label="Ouvrir les grilles : ${esc(g.nom)}"><span class="cl-carte-logo"><span class="cl-carte-ini">${esc(ini)}</span></span>
    <b>${esc(g.nom)}</b><small>${esc(mpSousTitre(g.k))}<br>${b ? `Barème du ${MPC.dateFr(b.date_application)}` : 'Aucun barème en vigueur'}</small>
    <span class="cl-carte-chips">${sans ? `<span class="chip wait">${mpPluriel(sans, 'accord', 'accords')} à obtenir</span>` : '<span class="chip">Accords enregistrés</span>'}${auto ? `<span class="chip">${mpPluriel(auto, 'envoi automatique', 'envois automatiques')}</span>` : ''}</span></button>`;
}
/* passer d'un écran à l'autre : fondu, adresse et retour arrière du navigateur */
async function mpVers(ecran, { historique = true, remplacer = false } = {}) {
  if (ecran === MP.ecran) return;
  if (ecran === 'nouveau-bareme') MP.retour = mpClient() ? MP.ecran : null;
  if (MPC.GROUPE[ecran]) { MP.onglet = 'prix'; MP.gestes = {}; }
  MP.ecran = ecran;
  if (historique) history[remplacer ? 'replaceState' : 'pushState'](null, '', '#' + MP_ROUTE + (ecran ? '/' + ecran : ''));
  if (S.tab !== 'mp') return;
  const v = $('#v-mp'); await animOut(v);
  if (S.tab !== 'mp') return;
  renderMP(); scrollTo({ top: 0, behavior: 'instant' }); v.getAnimations().forEach(a => a.cancel()); stagger(v);
}
// retour arrière : l'écran suit l'adresse (js/nav.js ne connaît que « Marchés publics »)
addEventListener('popstate', () => { if (!location.hash.startsWith('#' + MP_ROUTE)) return; const x = mpEcranAdresse(); if (S.tab === 'mp') mpVers(x, { historique: false }); else MP.ecran = x; });
async function mpChoisir(id) { MP.sel = +id; MP.gestes = {}; MP.onglet = 'prix'; store.set('gt-mp-sel', MP.sel); await mpMajMarche(); }
async function mpRedessiner(id, html) {
  const z = $(id); if (!z) return;
  await animOut(z, -4, 120); z.getAnimations().forEach(a => a.cancel()); z.innerHTML = html;
  z.animate([{ opacity: 0, transform: `translateY(${RM ? 0 : 6}px)` }, { opacity: 1, transform: 'none' }], { duration: RM ? 120 : 320, easing: EASE });
}
const mpMajMarche = async () => { await mpRedessiner('#mpMarche', mpBlocMarche()); mpOnglets(); };
async function mpRecharger() { await chargerMP(); if (S.tab === 'mp') { const y = scrollY; renderMP(); scrollTo({ top: y, behavior: 'instant' }); } chargerJournal(); }

/* ---------- barème public ---------- */
function mpNouveau() {
  const j = mpJour(), d = new Date(j + 'T12:00:00Z');
  if (!MPC.estLundi(j)) d.setUTCDate(d.getUTCDate() + (8 - d.getUTCDay()) % 7);
  return { date: MPC.estJourFixe(j) ? j : d.toISOString().slice(0, 10), prix: {}, groupes: null };
}
// lundi, 30 juin et 31 décembre : barème commun ; autre jour : Tisséo seul, pour ne pas changer le prix hebdomadaire de Castres
// (ou le client depuis lequel on a ouvert la saisie)
const mpGroupesDefaut = d => MPC.dateValide(d) && !MPC.estLundi(d) && !MPC.estJourFixe(d) ? [MP.retour || 'tisseo'] : ['castres', 'tisseo'];
function mpTableBareme(b, prec) {
  return `<div class="sp-scroll"><table class="g sp-t"><thead><tr><th>Produit</th><th class="r">HT</th><th class="r">TTC</th></tr></thead><tbody>${MPC.PRODUITS.filter(p => MPC.num(b.prix[p.k])).map(p => {
    const a = prec && prec.prix[p.k], d = MPC.num(a) ? MPC.arr(b.prix[p.k] - a) : null;
    return `<tr><td class="pal">${mpPastille(p.k)}${esc(p.nom)}</td><td class="r ttc">${mpE(b.prix[p.k])}${d === null ? '' : ` <span class="delta ${d > 0 ? 'up' : d < 0 ? 'down' : 'eq'}">${d > 0 ? '▲ +' : d < 0 ? '▼ −' : '='}${d ? MPC.format(Math.abs(d)) : ''}</span>`}</td><td class="r">${mpE(MPC.ttc(b.prix[p.k]))}</td></tr>`; }).join('')}</tbody></table></div>`;
}
function mpFormBareme() {
  const n = MP.nouveau = MP.nouveau || mpNouveau(), g = n.groupes || mpGroupesDefaut(n.date);
  return `<div class="mp-form">
    <div class="mp-qui"><label class="field">Date d'application<input class="in" type="date" id="mpDate" value="${esc(n.date)}"></label>
      <fieldset class="field"><legend>S'applique à</legend><div class="mp-coches">${MPC.GROUPES.map(x => `<label><input type="checkbox" data-mpg="${x.k}" ${g.includes(x.k) ? 'checked' : ''}><span>${esc(x.nom)}</span></label>`).join('')}</div></fieldset></div>
    <div class="fields sp-saisie mp-prix">${MPC.PRODUITS.map(p => `<label class="field">${esc(p.nom)}<div class="money"><input class="in" data-mpp="${p.k}" inputmode="decimal" autocomplete="off" value="${esc(mpVal(n.prix[p.k]))}"><em>€ HT / m³</em></div><span class="hint" id="mpT-${p.k}">${mpHint(p.k)}</span></label>`).join('')}</div>
    <div class="sp-pied"><div class="sp-err" id="mpErr"></div><div class="btn-row sp-btns"><button class="btn mag" data-mp="bareme">${ic('check')}Enregistrer le barème</button></div></div></div>`;
}
const mpPrecedent = () => { const n = MP.nouveau, g = (n.groupes || mpGroupesDefaut(n.date))[0]; return g && MPC.dateValide(n.date) ? MPC.trier(MP.baremes).find(b => !b.annule_le && b.groupes.includes(g) && b.date_application < n.date) || null : null; };
function mpHint(k) {
  const v = MP.nouveau.prix[k], p = mpPrecedent(), a = p && p.prix[k];
  if (Number.isNaN(v)) return 'Nombre illisible';
  return [MPC.num(v) ? `${mpE(MPC.ttc(v))} TTC` : '', MPC.num(a) ? `précédent ${mpE(a)} HT` : ''].filter(Boolean).join(' · ') || '&nbsp;';
}
async function mpEnregistrerBareme(btn) {
  const n = MP.nouveau, groupes = n.groupes || mpGroupesDefaut(n.date), prix = Object.fromEntries(Object.entries(n.prix).filter(([, v]) => v !== null && v !== undefined));
  const err = MPC.verifierBareme({ date_application: n.date, groupes, prix });
  if (err.length) { $('#mpErr').innerHTML = `<p>${ic('alert')}<span>${err.map(esc).join(' ')}</span></p>`; return; }
  const p = mpPrecedent(), ec = MPC.ecarts(prix, p && p.prix), meme = MP.baremes.filter(b => !b.annule_le && b.date_application === n.date && b.groupes.some(g => groupes.includes(g)));
  const cle = JSON.stringify([n.date, groupes, prix]), avis = [];
  if (ec.length) avis.push(`${ec.map(x => `${MPC.PRODUIT[x.k].nom} ${x.v > 0 ? '+' : '−'}${MPC.format(Math.abs(x.v * 100), 1)} %`).join(', ')} par rapport au barème du ${MPC.dateFr(p.date_application)}.`);
  if (meme.length) avis.push(`Un barème du ${MPC.dateFr(n.date)} existe déjà : celui-ci le remplacera, l'ancien reste dans l'historique.`);
  if (n.date < mpJour()) avis.push('Cette date est passée : les prix des livraisons déjà faites depuis cette date changeront.');
  if (avis.length && MP.confirme !== cle) { MP.confirme = cle; $('#mpErr').innerHTML = `<p>${ic('alert')}<span>${avis.map(esc).join(' ')} Cliquez à nouveau pour confirmer.</span></p>`; btn.innerHTML = `${ic('check')}Confirmer ce barème`; return; }
  btn.disabled = true;
  const { error } = await sb.rpc('gt_mp_bareme_enregistrer', { p_date: n.date, p_groupes: groupes, p_prix: prix });
  if (error) { btn.disabled = false; toast(msgErreur(error, 'Barème non enregistré'), 'alert'); return; }
  MP.nouveau = null; MP.confirme = null; await chargerMP(); chargerJournal(); toast(`Barème du ${MPC.dateFr(n.date)} enregistré`);
  if (MP.ecran === 'nouveau-bareme') mpVers(MP.retour || (groupes.length === 1 ? groupes[0] : null), { remplacer: true });
}

/* ---------- marchés ---------- */
const mpEtat = m => m.mode === 'auto' ? ['', 'Envoi automatique'] : m.valide_le ? ['', 'Accord enregistré'] : ['wait', 'Accord à obtenir'];
function mpBlocMarche() {
  const m = mpSel(); if (!m) return '<p class="muted">Aucun marché.</p>';
  return `<div class="panel-h"><div><span class="label">${esc(m.reference)}</span><h2 style="margin-top:4px">${esc(mpNomCourt(m))}</h2>
      <div class="mp-etat"><span class="chip ${mpEtat(m)[0]}">${mpEtat(m)[1]}</span>${m.destinataires.length ? '' : '<span class="chip wait">Contacts à saisir</span>'}</div>
      <p>${m.groupe === 'tisseo' ? 'Chaque commande est remise en concurrence : les remises du contrat (€ HT par m³) sont un minimum.' : 'Le marché prévoit de facturer le moins cher entre notre prix net et le prix publié par le ministère.'}</p></div>
      ${S.admin ? '<div class="btn-row sp-tools"><div class="seg glass glide" id="mpOnglets" aria-label="Vue"></div></div>' : ''}</div>
    ${MP.onglet === 'reglages' && S.admin ? mpReglages(m) : MP.onglet === 'envois' && S.admin ? mpEnvois(m) : mpPrix(m)}`;
}
function mpOnglets() { const z = $('#mpOnglets'); if (z) seg(z, [['prix', 'Prix'], ['reglages', 'Réglages'], ['envois', 'Envois']], MP.onglet, k => { MP.onglet = k; mpMajMarche(); }); }
const mpCalc = m => { const b = MPC.dateValide(MP.jour) ? MPC.baremeAu(MP.baremes, m.groupe, MP.jour) : null; return { b, lignes: MPC.calculer(m, b, MP.gestes) }; };
function mpPrix(m) {
  const { b, lignes } = mpCalc(m), castres = m.groupe === 'castres', r = castres ? MPC.releveAu(MP.dgec, MP.jour) : null;
  const actuel = MPC.baremeAu(MP.baremes, m.groupe, mpJour()), bloque = !m.valide_le ? 'Accord de la direction à enregistrer dans Réglages' : !m.destinataires.length ? 'Aucun destinataire' : !actuel ? 'Aucun barème en vigueur' : '';
  const vieux = r && (new Date(MP.jour) - new Date(r.releve_le)) / 864e5 > 10;
  const remises = MPC.colonnesRemise(lignes.map(l => ({ ...l, geste: 0 }))); // la remise en plus a déjà sa colonne de saisie
  return `<div class="mp-date"><label class="field">Livraison du<input class="in" type="date" id="mpJour" value="${esc(MP.jour)}"></label>
      <p>${b ? `Barème du <b>${MPC.dateFr(b.date_application)}</b>` : '<b>Aucun barème applicable à cette date.</b>'}${castres ? ` · ${r ? `prix du ministère du <b>${MPC.dateFr(r.releve_le)}</b>${vieux ? ' (ancien, à actualiser)' : ''}` : 'aucun prix du ministère à cette date'}` : ''}</p></div>
    <div class="sp-scroll"><table class="g sp-t mp-t ${castres ? '' : 'mp-large'}"><thead><tr><th>${lignes.some(l => l.site) ? 'Site' : 'Produit'}</th><th class="r">Barème HT</th>${remises.map(c => `<th class="r">${c.t.replace('\n', '<br>').replace(/ HT$/, remises.length > 1 ? '' : ' HT')}</th>`).join('')}${castres ? '' : '<th class="r">Remise<br>en plus</th>'}<th class="r">Net HT</th><th class="r">Net TTC</th>${castres ? '<th class="r">Ministère TTC</th><th class="r">À facturer TTC</th>' : ''}</tr></thead><tbody>
      ${lignes.map(l => { const c = castres ? MPC.comparer(l, r) : null;
        return `<tr><td class="pal">${mpPastille(l.produit)}<span class="mp-site">${esc(MPC.nomLigne(l))}${l.adresse ? `<small>${esc(l.adresse)}</small>` : ''}</span></td><td class="r">${mpE(l.bareme_ht)}</td>${remises.map(c => `<td class="r">− ${mpE(c.v(l))}</td>`).join('')}
        ${castres ? '' : `<td class="r"><input class="in xs r" data-mpgeste="${esc(l.id)}" inputmode="decimal" autocomplete="off" placeholder="0" value="${esc(mpVal(MP.gestes[l.id]))}" aria-label="Remise en plus, ${esc(MPC.nomLigne(l))}"></td>`}
        <td class="r ttc" data-mpn="${esc(l.id)}">${mpE(l.net_ht)}</td><td class="r" data-mpt="${esc(l.id)}">${mpE(l.net_ttc)}</td>
        ${castres ? `<td class="r">${mpE(c.dgec)}</td><td class="r ttc">${c.retenu === null ? '<span class="muted">Prix manquant</span>' : `${mpE(c.retenu)} <span class="chip ${c.source === 'dgec' ? 'warn' : ''}">${c.source === 'dgec' ? 'Ministère' : 'Notre prix'}</span>`}</td>` : ''}</tr>`; }).join('')}</tbody></table></div>
    ${castres ? `<p class="hint sp-note">Usage interne : la comparaison n'apparaît ni dans le PDF, ni dans l'e-mail. Gazole, GNR et fioul : prix moyens du ministère ; SP95 : prix du SP95-E10, comme dans le détail estimatif du marché.</p>${S.admin ? mpDgec(m) : ''}` : ''}
    <div class="sp-pied"><div class="sp-err">${S.admin && bloque ? `<p>${ic('alert')}<span>Envoi au client bloqué : ${bloque.charAt(0).toLowerCase() + bloque.slice(1)}.</span></p>` : ''}</div>
      <div class="btn-row sp-btns"><button class="btn ghost mag" data-mp="pdf" ${b ? '' : 'disabled'}>${ic('down')}PDF</button>
      ${castres ? '' : `<button class="btn ghost mag" data-mp="copier" ${b ? '' : 'disabled'}>${ic('copy')}Copier l'offre</button>`}
      ${S.admin ? `<button class="btn ghost mag" data-mp="essai" ${actuel ? '' : 'disabled'}>${ic('flask')}Test</button><button class="btn mag" data-mp="client" ${bloque ? 'disabled' : ''}>${ic('send')}Envoyer au client</button>` : ''}</div></div>`;
}
function mpDgec(m) {
  const ks = [...new Set(m.lignes.map(l => MPC.PRODUIT[l.produit]))];
  return `<details class="mp-dgec"><summary>Actualiser les prix du ministère</summary><div class="btn-row"><button class="btn ghost sm mag" data-mp="dgec-lire">${ic('refresh')}Lire le dernier relevé publié</button></div>
    <p class="hint">Ou saisissez un relevé à la main, en euros TTC par m³.</p>
    <div class="fields sp-saisie"><label class="field">Date du relevé (vendredi)<input class="in" type="date" id="mpDgecJour"></label>${ks.map(p => `<label class="field">${esc(p.k === 'sp95' ? 'SP95-E10' : p.nom)}<div class="money"><input class="in" data-mpd="${p.dgec}" inputmode="decimal" autocomplete="off"><em>€ TTC / m³</em></div></label>`).join('')}</div>
    <div class="btn-row"><button class="btn sm mag" data-mp="dgec-saisir">${ic('check')}Enregistrer ce relevé</button></div></details>`;
}
async function mpDgecEnregistrer(jour, prix) {
  const { error } = await sb.rpc('gt_mp_dgec_enregistrer', { p_releve: jour, p_prix: prix });
  if (error) { toast(msgErreur(error, 'Relevé non enregistré'), 'alert'); return false; }
  await chargerMP(); await mpMajMarche(); return true;
}
async function mpDgecLire(btn) {
  btn.disabled = true; let r = { ok: false, raison: 'La lecture automatique ne répond pas : saisissez le relevé à la main.' };
  try {
    const { data: { session } } = await sb.auth.getSession();
    const rep = await fetch(SB_URL + '/functions/v1/gt-direm?rafraichir=1', { headers: { apikey: SB_KEY, Authorization: 'Bearer ' + (session && session.access_token) } });
    r = await rep.json();
  } catch (e) { /* message par défaut */ }
  btn.disabled = false;
  if (!r.ok) { toast(r.raison || 'Lecture impossible', 'alert'); return; }
  const m3 = x => MPC.arr(x * 1000), prix = { gazole: m3(r.ttc.gazole), gnr: m3(r.ttc.gnr), fod: m3(r.ttc.fod) };
  if (r.sp95_e10_ttc) prix.sp95 = m3(r.sp95_e10_ttc);
  if (await mpDgecEnregistrer(r.releve_le, prix)) toast(prix.sp95 ? `Relevé du ${MPC.dateFr(r.releve_le)} enregistré` : `Relevé du ${MPC.dateFr(r.releve_le)} enregistré, sauf le SP95-E10 : saisissez-le à la main`, prix.sp95 ? 'check' : 'alert');
}

/* ---------- réglages d'un marché ---------- */
function mpReglages(m) {
  const c = m.config || {}, ks = m.groupe === 'tisseo' ? [['remise_fixe', 'Remise fixe'], ['remise_sup', 'Supplémentaire'], ['remise_exc', 'Exceptionnelle']] : [['remise_fixe', 'Remise']];
  return `<h3 class="sp-h3">Remises, € HT par m³</h3>
    <div class="sp-scroll"><table class="g sp-t"><thead><tr><th>${m.groupe === 'tisseo' ? 'Site' : 'Produit'}</th>${ks.map(k => `<th class="r">${k[1]}</th>`).join('')}</tr></thead><tbody>${m.lignes.map(l => `<tr><td class="pal">${mpPastille(l.produit)}${esc(MPC.nomLigne(l))}</td>${ks.map(k => `<td class="r"><input class="in xs r" data-mpr="${esc(l.id)}" data-k="${k[0]}" inputmode="decimal" autocomplete="off" value="${esc(mpVal(l[k[0]] ?? 0))}" aria-label="${k[1]}, ${esc(MPC.nomLigne(l))}"></td>`).join('')}</tr>`).join('')}</tbody></table></div>
    <h3 class="sp-h3">Envoi</h3>
    <div class="fields"><label class="field">Destinataires chez le client<textarea class="in mp-ta" id="mpDest" rows="2" spellcheck="false" placeholder="prenom.nom@collectivite.fr">${esc(m.destinataires.join(', '))}</textarea></label>
      <label class="field">Copies cachées (@hympyr.fr)<textarea class="in mp-ta" id="mpCop" rows="2" spellcheck="false">${esc(m.copies.join(', '))}</textarea></label></div>
    <div class="fields sp-saisie" style="margin-top:16px"><label class="field">Fréquence<select class="in" id="mpFreq"><option value="">À définir</option><option value="hebdo" ${c.frequence === 'hebdo' ? 'selected' : ''}>Chaque lundi</option></select></label>
      <label class="field">Heure<select class="in" id="mpHeure">${Array.from({ length: 21 }, (_, i) => `${String(7 + (i >> 2)).padStart(2, '0')}:${['00', '15', '30', '45'][i % 4]}`).map(h => `<option value="${h}" ${h === (c.heure || MPC.HEURE_DEFAUT) ? 'selected' : ''}>${MPC.heureFr(h)}</option>`).join('')}</select></label>
      <label class="field">Mode<select class="in" id="mpMode"><option value="arret">Suspendu</option><option value="auto" ${m.mode === 'auto' ? 'selected' : ''} ${m.valide_le ? '' : 'disabled'}>Automatique</option></select></label></div>
    <div class="mp-coches" style="margin-top:12px"><label><input type="checkbox" id="mpFixes" ${c.jours_fixes ? 'checked' : ''}><span>Envoyer aussi le tarif du 30 juin et du 31 décembre (barème daté de ce jour)</span></label></div>
    <div class="sp-pied"><p class="hint" style="margin:0;max-width:560px">Changer une remise ou un destinataire retire l'accord et suspend l'envoi.</p><div class="btn-row sp-btns"><button class="btn mag" data-mp="marche">${ic('check')}Enregistrer les réglages</button></div></div>
    <h3 class="sp-h3">Accord de la direction</h3>
    ${m.valide_le ? `<p>${esc(m.valide_accord)}<br><span class="hint">Enregistré le ${dateHeure(m.valide_le).j} à ${dateHeure(m.valide_le).h} par ${esc(m.valide_par_email || '')}</span></p><div class="btn-row" style="margin-top:12px"><button class="btn ghost sm mag" data-mp="retirer">${ic('x')}Retirer l'accord</button></div>`
      : `<div class="mp-accord"><label class="field">Qui a donné son accord, et comment ?<input class="in" id="mpAccord" maxlength="200" placeholder="Justine Deldossi, e-mail du …"></label><button class="btn mag" data-mp="valider">${ic('check')}Enregistrer l'accord</button></div><p class="hint" style="margin-top:8px">L'accord débloque l'envoi à ${esc(m.destinataires.join(', ') || 'ce client (aucun contact saisi)')}. Il ne déclenche aucun e-mail.</p>`}`;
}
async function mpEnregistrerMarche(btn) {
  const m = mpSel(), lignes = m.lignes.map(l => ({ ...l }));
  $$('#mpMarche [data-mpr]').forEach(i => { lignes.find(l => l.id === i.dataset.mpr)[i.dataset.k] = mpNum(i.value) ?? 0; });
  const dest = mpListe($('#mpDest').value), cop = mpListe($('#mpCop').value), err = MPC.verifierLignes(lignes);
  const faux = dest.find(x => !CLI.estMail(x)), ext = cop.find(x => !CLI.estInterne(x)), mode = $('#mpMode').value, freq = $('#mpFreq').value || null;
  if (faux) err.push(`Adresse invalide : ${faux}`);
  if (ext) err.push(`Copie cachée : adresses @hympyr.fr uniquement (${ext})`);
  if (mode === 'auto' && (!freq || !dest.length)) err.push('Envoi automatique : il faut une fréquence et un destinataire.');
  if (err.length) { toast(err[0], 'alert'); return; }
  if (mode === 'auto' && m.mode !== 'auto' && !confirm(`Passer « ${m.nom} » en envoi automatique ?\n\nLe barème de la semaine partira chaque lundi à ${MPC.heureFr($('#mpHeure').value)} à ${dest.join(', ')}. Si celui de cette semaine est déjà saisi et n'est pas parti, il part au prochain passage.`)) return;
  btn.disabled = true;
  const { data, error } = await sb.rpc('gt_mp_marche_enregistrer', { p_id: m.id, p: { lignes, destinataires: dest, copies: cop, mode, config: { frequence: freq, heure: $('#mpHeure').value, jours_fixes: $('#mpFixes').checked } } });
  btn.disabled = false;
  if (error) { toast(msgErreur(error, 'Réglages non enregistrés'), 'alert'); return; }
  const r = Array.isArray(data) ? data[0] : data, retire = m.valide_le && r && !r.valide_le;
  await mpRecharger(); toast(retire ? 'Réglages enregistrés. L\'accord est à renouveler.' : 'Réglages enregistrés', retire ? 'alert' : 'check');
}
async function mpAccord(btn, texte) {
  const m = mpSel();
  if (texte !== null && texte.trim().length < 5) { toast('Indiquez qui a donné son accord et comment', 'alert'); return; }
  btn.disabled = true;
  const { error } = await sb.rpc('gt_mp_valider', { p_id: m.id, p_accord: texte });
  btn.disabled = false;
  if (error) { toast(msgErreur(error, 'Accord non enregistré'), 'alert'); return; }
  await mpRecharger(); toast(texte ? `Accord enregistré pour ${m.nom}` : 'Accord retiré, envoi suspendu');
}

/* ---------- envois ---------- */
function mpEnvois(m) {
  const l = MP.envois.filter(e => e.marche_id === m.id);
  if (!l.length) return '<p class="muted">Aucun envoi pour le moment.</p>';
  const C1 = { client: 'Client', essai: 'Test', equipe: 'À vérifier (équipe)' }, ST1 = { envoye: ['', 'Envoyé'], echec: ['err', 'Échec'], en_cours: ['wait', 'En cours'] };
  return `<div class="list">${l.map(e => { const q = dateHeure(e.cree_le), b = MP.baremes.find(x => x.id === e.bareme_id), s = ST1[e.statut];
    return `<div class="tile row cl-env"><div><b>${C1[e.cible]}${b ? ` · barème du ${MPC.dateFr(b.date_application)}` : ''}</b><small>${q.j} à ${q.h} · ${e.declencheur === 'auto' ? 'automatique' : esc(e.par_email || '')} · à ${esc(e.destinataires.join(', '))}${e.message ? `<br><span style="color:var(--err)">${esc(e.message)}</span>` : ''}</small></div><span class="chip ${s[0]}">${s[1]}</span></div>`; }).join('')}</div>`;
}
async function mpEnvoyer(btn, action, renvoi = false) {
  const m = mpSel(), b = MPC.baremeAu(MP.baremes, m.groupe, mpJour()); if (!b) return;
  if (action === 'client' && !renvoi && !confirm(`Envoyer le barème du ${MPC.dateFr(b.date_application)} à ${m.nom} ?\n\nÀ : ${m.destinataires.join(', ')}\nCci : ${m.copies.join(', ') || 'personne'}`)) return;
  btn.disabled = true; const html = btn.innerHTML; btn.innerHTML = `${ic('send')}Envoi…`;
  let r = { ok: false, message: 'Envoi impossible. Vérifiez votre connexion puis réessayez.' }, statut = 0;
  try {
    const { data: { session } } = await sb.auth.getSession();
    const rep = await fetch(SB_URL + '/functions/v1/gt-mp-envoi', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SB_KEY, Authorization: 'Bearer ' + (session && session.access_token) }, body: JSON.stringify({ marche_id: m.id, bareme_id: b.id, action, renvoi }) });
    statut = rep.status; r = statut === 404 ? { ok: false, message: 'Envoi pas encore installé (fonction gt-mp-envoi).' } : await rep.json();
  } catch (e) { /* message par défaut : fonction absente ou hors ligne */ }
  btn.disabled = false; btn.innerHTML = html;
  if (r.statut === 'deja_envoye' && statut === 409 && !renvoi) { if (confirm('Ce barème est déjà parti chez ce client. Le renvoyer ?')) return mpEnvoyer(btn, action, true); return; }
  toast(r.ok ? `${action === 'essai' ? 'Test envoyé' : 'Tarifs envoyés'} à ${r.a.join(', ')}` : r.message || 'L\'e-mail n\'est pas parti', r.ok ? 'send' : 'alert');
  await chargerMP();
}

/* ---------- PDF et copie ---------- */
async function mpPdf(btn, marche, b, lignes) {
  btn.disabled = true;
  try {
    const O = GT_PDF.outils; await O.charger();
    const polices = await Promise.all(['Poppins-Regular.ttf', 'Poppins-SemiBold.ttf', 'Poppins-Bold.ttf'].map(O.police));
    const logo = await O.logo(new URL('assets/hympyr-energies-fonce.svg', location.href).href);
    GT_PDF.telecharger({ blob: GT_MP_PDF.dessiner(window.jspdf.jsPDF, MPC, { marche, bareme: b, lignes }, { polices, logo }).output('blob'), nom: MPC.nomFichier(marche, b) });
  } catch (e) { console.error(e); toast('PDF impossible à créer : vérifiez votre connexion puis réessayez', 'alert'); }
  btn.disabled = false;
}
async function mpCopier() {
  const m = mpSel(), { b, lignes } = mpCalc(m);
  const t = [`${m.nom} · ${m.reference}`, `Barème public Hympyr Energies du ${MPC.dateFr(b.date_application)}, prix par m³`, '', ...lignes.map(l => `${MPC.nomLigne(l)} : barème ${mpE(l.bareme_ht)} HT, ${MPC.colonnesRemise(lignes).map(c => `${c.t.replace('\n', ' ').replace(' HT', '').replace('suppl.', 'supplémentaire').toLowerCase()} ${mpE(c.v(l))}`).join(', ')}, net ${mpE(l.net_ht)} HT (${mpE(l.net_ttc)} TTC)`)].join('\n');
  try { await navigator.clipboard.writeText(t); toast('Offre copiée', 'copy'); } catch (e) { toast('Copie refusée par le navigateur', 'alert'); }
}

/* ---------- barèmes d'un client : celui d'un jour donné, puis tout l'historique ---------- */
function mpBlocHisto() {
  const g = MP.ecran, j = mpJour(), l = MPC.trier(MP.baremes).filter(b => b.groupes.includes(g));
  const b = MPC.dateValide(MP.histo) ? MPC.baremeAu(MP.baremes, g, MP.histo) : null;
  const avenir = l.filter(x => !x.annule_le && x.date_application > j && !MPC.remplace(MP.baremes, x));
  const saisi = x => `Saisi le ${dateHeure(x.cree_le).j} à ${dateHeure(x.cree_le).h} par ${esc(x.cree_par_email || '')}`;
  const ligne = x => { const remp = MPC.remplace(MP.baremes, x);
    return `<div class="tile row cl-env"><div><b>${MPC.jourFr(x.date_application)}</b><small>${esc(mpGroupes(x.groupes))} · ${MPC.PRODUITS.filter(p => MPC.num(x.prix[p.k])).map(p => `${p.nom} ${mpE(x.prix[p.k])}`).join(' · ')}<br>${saisi(x)}</small></div>
      <div class="btn-row mp-ha">${x.annule_le ? '<span class="chip err">Annulé</span>' : remp ? '<span class="chip wait">Remplacé</span>' : ''}<button class="btn ghost sm mag" data-mp="pdf-bareme" data-id="${x.id}" ${x.annule_le || remp ? 'disabled' : ''}>${ic('down')}PDF</button>
      ${S.admin && !x.annule_le ? `<button class="icon-btn sm mag" data-mp="annuler" data-id="${x.id}" aria-label="Annuler ce barème" title="Annuler ce barème">${ic('trash')}</button>` : ''}</div></div>`; };
  return `<div class="panel-h"><div><h2>Barème public</h2><p>Choisissez le jour de la livraison pour joindre le bon barème à la facture.</p></div>
      <div class="arch-date"><label for="mpHJour">Applicable le</label><input class="in" type="date" id="mpHJour" value="${esc(MP.histo)}"></div></div>
    ${b ? `<div class="mp-act-h"><div><b>Barème du ${MPC.jourFr(b.date_application)}</b><small class="muted">${saisi(b)}</small></div><button class="btn ghost sm mag" data-mp="pdf-bareme" data-id="${b.id}">${ic('down')}PDF</button></div>${mpTableBareme(b, MPC.baremeAvant(MP.baremes, g, b))}`
      : '<p class="muted">Aucun barème applicable à cette date.</p>'}
    ${avenir.length ? `<p class="mp-avenir">${ic('clock')}<span>Déjà saisi pour la suite : ${avenir.map(x => MPC.jourFr(x.date_application)).join(', ')}.</span></p>` : ''}
    ${l.length ? `<details class="mp-dgec"><summary>Tous les barèmes (${l.length})</summary><div class="list" style="margin-top:14px">${l.map(ligne).join('')}</div></details>` : ''}`;
}
async function mpAnnuler(btn, b) {
  const parti = MP.envois.some(e => e.bareme_id === b.id && e.cible === 'client' && e.statut === 'envoye');
  if (!confirm(`Annuler le barème du ${MPC.dateFr(b.date_application)} ?${parti ? ' Il est déjà parti chez un client.' : ''}\n\nIl reste visible dans l'historique, mais ne s'applique plus.`)) return;
  btn.disabled = true;
  const { error } = await sb.rpc('gt_mp_bareme_annuler', { p_id: b.id });
  if (error) { btn.disabled = false; toast(msgErreur(error, 'Annulation impossible'), 'alert'); return; }
  await mpRecharger(); toast('Barème annulé');
}

/* ---------- événements ---------- */
function mpSaisie(e) {
  const t = e.target, d = t.dataset;
  if (d.mpp) { const v = mpNum(t.value); if (v === null) delete MP.nouveau.prix[d.mpp]; else MP.nouveau.prix[d.mpp] = v; t.classList.toggle('bad', Number.isNaN(v)); $('#mpT-' + d.mpp).innerHTML = mpHint(d.mpp); mpDeconfirmer(); }
  else if (d.mpgeste) {
    const v = mpNum(t.value), ok = v === null || (MPC.num(v) && v >= 0 && v <= MPC.REMISE_MAX); t.classList.toggle('bad', !ok);
    if (ok && v) MP.gestes[d.mpgeste] = v; else delete MP.gestes[d.mpgeste];
    const l = mpCalc(mpSel()).lignes.find(x => x.id === d.mpgeste);
    $(`#mpMarche [data-mpn="${d.mpgeste}"]`).textContent = mpE(l.net_ht); $(`#mpMarche [data-mpt="${d.mpgeste}"]`).textContent = mpE(l.net_ttc);
  }
}
function mpDeconfirmer() { MP.confirme = null; $('#mpErr').innerHTML = ''; $('#mpBareme [data-mp="bareme"]').innerHTML = `${ic('check')}Enregistrer le barème`; }
function mpChange(e) {
  const t = e.target;
  if (t.id === 'mpDate') { MP.nouveau.date = t.value; MP.nouveau.groupes = null; const g = mpGroupesDefaut(t.value); $$('#mpBareme [data-mpg]').forEach(c => { c.checked = g.includes(c.dataset.mpg); }); }
  else if (t.dataset.mpg) MP.nouveau.groupes = $$('#mpBareme [data-mpg]').filter(c => c.checked).map(c => c.dataset.mpg);
  else if (t.id === 'mpJour') { MP.jour = t.value; mpMajMarche(); return; }
  else if (t.id === 'mpHJour') { MP.histo = t.value; mpRedessiner('#mpHisto', mpBlocHisto()); return; }
  else return;
  MPC.PRODUITS.forEach(p => { $('#mpT-' + p.k).innerHTML = mpHint(p.k); }); mpDeconfirmer();
}
async function mpClic(e) {
  const b = e.target.closest('[data-mp]'); if (!b || b.disabled) return;
  const m = mpClient() ? mpSel() : null, bar = b.dataset.id ? MP.baremes.find(x => x.id === +b.dataset.id) : null;
  switch (b.dataset.mp) {
    case 'bareme': return mpEnregistrerBareme(b);
    case 'nouveau': return mpVers('nouveau-bareme');
    case 'client-ouvrir': return mpVers(b.dataset.g);
    case 'retour': return mpVers(MP.ecran === 'nouveau-bareme' ? MP.retour : null);
    case 'pdf-bareme': return mpPdf(b, null, bar, []);
    case 'pdf': { const x = mpCalc(m); return mpPdf(b, m, x.b, x.lignes); }
    case 'copier': return mpCopier();
    case 'essai': case 'client': return mpEnvoyer(b, b.dataset.mp);
    case 'marche': return mpEnregistrerMarche(b);
    case 'valider': return mpAccord(b, $('#mpAccord').value);
    case 'retirer': return mpAccord(b, null);
    case 'annuler': return mpAnnuler(b, bar);
    case 'dgec-lire': return mpDgecLire(b);
    case 'dgec-saisir': {
      const prix = {}; let faux = false; $$('#mpMarche [data-mpd]').forEach(i => { const v = mpNum(i.value); if (Number.isNaN(v)) faux = true; else if (v !== null) prix[i.dataset.mpd] = v; });
      const j = $('#mpDgecJour').value; if (faux || !j || !Object.keys(prix).length) { toast('Indiquez la date du relevé et au moins un prix', 'alert'); return; }
      if (await mpDgecEnregistrer(j, prix)) toast(`Relevé du ${MPC.dateFr(j)} enregistré`);
    }
  }
}

/* ---------- historique des actions (js/app.js) ---------- */
function decrireJournalMP(e) {
  const d = e.detail || {}, prix = d.prix ? MPC.PRODUITS.filter(p => MPC.num(d.prix[p.k])).map(p => `${p.nom} : ${mpE(d.prix[p.k])} HT / m³`) : [];
  switch (e.action) {
    case 'mp_bareme_enregistre': return { t: `Barème public du ${MPC.dateFr(d.date)} enregistré`, i: 'check', c: '', p: mpGroupes(d.groupes || []), l: prix };
    case 'mp_bareme_annule': return { t: `Barème public du ${MPC.dateFr(d.date)} annulé`, i: 'trash', c: 'err', p: mpGroupes(d.groupes || []), l: prix };
    case 'mp_marche_modifie': return { t: `Marché modifié : ${d.nom}`, i: 'sliders', c: '', p: d.accord_retire ? 'Accord retiré, à renouveler' : '', l: d.apres ? [`Destinataires : ${(d.apres.destinataires || []).join(', ') || 'aucun'}`, `Mode : ${d.apres.mode === 'auto' ? 'automatique' : 'suspendu'}`] : [] };
    case 'mp_accord_enregistre': return { t: `Accord enregistré : ${d.nom}`, i: 'check', c: '', p: d.accord || '', l: [] };
    case 'mp_accord_retire': return { t: `Accord retiré : ${d.nom}`, i: 'x', c: 'err', p: 'Envoi suspendu', l: [] };
    case 'mp_envoi': return { t: `Tarifs envoyés : ${d.nom}`, i: 'send', c: '', p: `Barème du ${MPC.dateFr(d.date)}${d.declencheur === 'auto' ? ', envoi automatique' : ''}`, l: [`À : ${(d.a || []).join(', ')}`] };
    default: return null;
  }
}
