/* =====================================================================
   Grille tarifaire · Marchés publics (Ville de Castres, groupement Tisséo)
   Demande de Justine Deldossi (direction) des 23 et 24/12/2026.
   - Barème public : saisi avec sa date d'application, HT et TTC ; tout l'historique est gardé, on retrouve le barème
     d'un jour donné et son PDF (à joindre aux factures).
   - Un écran par client (adresse propre), ouvert depuis Cotations, où sont les cartes des clients.
   - Un marché par contrat ou par membre du groupement : remises, prix nets, destinataires, envoi.
   - Castres : comparaison interne avec le prix DGEC, on facture le moins cher des deux.
   - Aucun envoi à un client sans accord de la direction enregistré (verrou en base, SQL 62a).
   - Tisséo : réponse à une demande de cotation, site par site, relue puis envoyée à la main (28/12/2026).
   Calcul : js/mp-calcul.js. Chargé après clients.js et avant nav.js.
   ===================================================================== */
'use strict';
const MPC = window.GT_MP;
const MP = { charge: false, absent: false, baremes: [], marches: [], envois: [], dgec: [], ecran: null, retour: null, sel: store.get('gt-mp-sel', null), onglet: 'prix', jour: null, histo: null, gestes: {}, nouveau: null, confirme: null, brouillon: null, demandes: [], sansDemandes: false, dem: null };
const mpJour = () => MPC.maintenantParis().jour;
const MP_ROUTE = 'grilles/marches-publics';
// écran : null = aucun (renvoi vers Cotations), 'castres' ou 'tisseo' = grilles du client, 'nouveau-bareme' = saisie (administrateurs)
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
  await chargerDemandes();
  MP.charge = true;
}
// réponses aux demandes de cotation (SQL 64c) ; absentes tant que le script n'est pas passé
async function chargerDemandes() {
  const r = await sb.from('gt_mp_demandes').select('*').order('id', { ascending: false }).limit(300);
  MP.sansDemandes = !!r.error; MP.demandes = r.data || [];
}

/* ---------- écran ---------- */
function renderMP() {
  const v = $('#v-mp');
  v.oninput = mpSaisie; v.onchange = mpChange; v.onclick = mpClic;
  if (!MP.charge) { v.innerHTML = '<div class="panel glass" data-st><div class="spin" style="width:24px;height:24px;margin:24px auto"></div></div>'; chargerMP().then(() => { if (S.tab === 'mp') { renderMP(); stagger(v); } }); return; }
  const tete = `${cotRetour()}<div class="head glass" data-st><div class="txt"><span class="label">Grilles tarifaires</span><h1 style="margin-top:8px">Marchés publics</h1>
    <p>Rien ne part chez un client sans l'accord de la direction.</p></div></div>`;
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
      ${mpMarches(c.k).length > 1 ? `<div class="cl-cartes mp-lots" id="mpMarches" data-st>${mpMarches(c.k).map(mpCarteLot).join('')}</div>` : ''}
      <div class="panel glass" data-st id="mpMarche">${mpBlocMarche()}</div>
      <div class="panel glass" data-st id="mpHisto">${mpBlocHisto()}</div>`;
    mpOnglets();
  }
}
const mpTete = (titre, texte, actions = '') => `<div class="mp-retour" data-st><button class="btn ghost sm mag" data-mp="retour">${ic('back')}${MP.ecran === 'nouveau-bareme' && MP.retour ? esc(MPC.GROUPE[MP.retour].nom) : 'Cotations'}</button></div>
  <div class="head glass" data-st><div class="txt"><span class="label">Marchés publics</span><h1 style="margin-top:8px">${esc(titre)}</h1><p>${esc(texte)}</p></div>${actions ? `<div class="btn-row">${actions}</div>` : ''}</div>`;
const mpPluriel = (n, un, des) => `${n} ${n > 1 ? des : un}`;
// une carte par lot : sites, volumes et état visibles sans l'ouvrir (Andréa Deldossi, 28/12/2026)
const mpContenuLot = m => m.lignes.map(l => esc((l.site ? `${l.site}${l.produit === 'gazole' ? '' : ' (' + MPC.PRODUIT[l.produit].nom + ')'}` : MPC.PRODUIT[l.produit].nom) + (l.volume ? ` · ${l.volume.replace(/ /g, '\u00A0')}` : ''))).join('<br>');
function mpCarteLot(m) {
  const on = m.id === mpSel().id, [c, t] = mpEtat(m);
  return `<button type="button" class="cl-carte mag ${on ? 'on' : ''}" data-mp="lot" data-lot="${m.id}" aria-pressed="${on}"><b>${esc(mpNomCourt(m))}</b>
    <small>${mpContenuLot(m)}</small><span class="cl-carte-chips"><span class="chip ${c}">${t}</span>${m.destinataires.length ? '' : '<span class="chip wait">Contacts à saisir</span>'}</span></button>`;
}
const mpSousTitre = g => { const l = mpMarches(g), sites = l.flatMap(m => m.lignes).filter(x => x.site).length; return mpPluriel(l.length, 'lot', 'lots') + (sites ? ` · ${sites} prix par site` : ''); };
const mpNomCourt = m => { const n = m.nom.replace(/^Castres · /, ''); return n.charAt(0).toUpperCase() + n.slice(1); };
/* passer d'un écran à l'autre : fondu, adresse et retour arrière du navigateur */
function mpPreparer(ecran) {
  if (ecran === 'nouveau-bareme') { MP.retour = S.tab === 'mp' && mpClient() ? MP.ecran : null; if (MP.nouveau && !Object.keys(MP.nouveau.prix).length) MP.nouveau = null; }
  if (MPC.GROUPE[ecran]) { MP.onglet = 'prix'; MP.gestes = {}; MP.brouillon = null; }
  MP.ecran = ecran;
}
// ouvrir l'écran d'un client (ou la saisie du barème) depuis n'importe où
async function mpOuvrir(ecran) {
  if (S.tab === 'mp') return mpVers(ecran);
  mpPreparer(ecran); await naviguer('grilles/marches-publics');
}
async function mpVers(ecran, { historique = true, remplacer = false } = {}) {
  if (ecran === MP.ecran) return;
  mpPreparer(ecran);
  if (!ecran) return naviguer('grilles/cotations', { remplacer: remplacer || !historique });
  if (historique) history[remplacer ? 'replaceState' : 'pushState'](null, '', '#' + MP_ROUTE + (ecran ? '/' + ecran : ''));
  if (S.tab !== 'mp') return;
  const v = $('#v-mp'); await animOut(v);
  if (S.tab !== 'mp') return;
  renderMP(); scrollTo({ top: 0, behavior: 'instant' }); v.getAnimations().forEach(a => a.cancel()); stagger(v);
}
// retour arrière : l'écran suit l'adresse (js/nav.js ne connaît que « Marchés publics »)
addEventListener('popstate', () => { if (!location.hash.startsWith('#' + MP_ROUTE)) return; const x = mpEcranAdresse(); if (S.tab === 'mp') mpVers(x, { historique: false }); else MP.ecran = x; });
async function mpChoisir(id) { MP.sel = +id; MP.gestes = {}; MP.brouillon = null; MP.onglet = 'prix'; store.set('gt-mp-sel', MP.sel);
  $$('#mpMarches [data-lot]').forEach(b => { const on = +b.dataset.lot === MP.sel; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  await mpMajMarche(); const z = $('#mpMarche'); if (z && z.getBoundingClientRect().top > innerHeight * .6) z.scrollIntoView({ block: 'start', behavior: RM ? 'auto' : 'smooth' });
}
async function mpRedessiner(id, html) {
  const z = $(id); if (!z) return;
  await animOut(z, -4, 120); z.getAnimations().forEach(a => a.cancel()); z.innerHTML = html;
  z.animate([{ opacity: 0, transform: `translateY(${RM ? 0 : 6}px)` }, { opacity: 1, transform: 'none' }], { duration: RM ? 120 : 320, easing: EASE });
}
const mpMajMarche = async () => { await mpRedessiner('#mpMarche', mpBlocMarche()); mpOnglets(); };
async function mpRecharger() { await chargerMP(); if (S.tab === 'mp') { const y = scrollY; renderMP(); scrollTo({ top: y, behavior: 'instant' }); } chargerJournal(); }

/* ---------- barème public ---------- */
function mpNouveau() {
  // client à barème hebdomadaire (Castres) ou week-end : le prochain lundi ; sinon aujourd'hui
  const j = mpJour(), d = new Date(j + 'T12:00:00Z'), hebdo = MP.retour && mpRythme(MP.retour) === 'hebdo';
  if (!MPC.estLundi(j) && (hebdo || !MPC.estOuvre(j))) d.setUTCDate(d.getUTCDate() + (8 - d.getUTCDay()) % 7);
  return { date: MPC.estJourFixe(j) ? j : d.toISOString().slice(0, 10), prix: {}, groupes: null };
}
// rythme d'un client : le plus régulier de ses marchés
const mpRythme = g => ['hebdo', 'journaliere'].find(f => mpMarches(g).some(m => MPC.frequence(m) === f)) || 'demande';
// lundi, 30 juin et 31 décembre : barème commun ; autre jour : sans les clients hebdomadaires, pour ne pas changer leur prix
// de la semaine (ou le client depuis lequel on a ouvert la saisie)
function mpGroupesDefaut(d) {
  const tous = MPC.GROUPES.map(g => g.k).filter(g => mpMarches(g).length);
  if (!MPC.dateValide(d) || MPC.estLundi(d) || MPC.estJourFixe(d)) return tous;
  return MP.retour ? [MP.retour] : tous.filter(g => mpRythme(g) !== 'hebdo');
}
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
    <div class="fields sp-saisie mp-prix" id="mpPrix">${mpChampsPrix(g)}</div>
    <div class="sp-pied"><div class="sp-err" id="mpErr"></div><div class="btn-row sp-btns"><button class="btn mag" data-mp="bareme">${ic('check')}Enregistrer le barème</button></div></div></div>`;
}
// seulement les produits vendus aux clients cochés
function mpChampsPrix(g) {
  const n = MP.nouveau, ks = MPC.produitsRequis(g, MP.marches);
  return ks.length ? `${MPC.PRODUITS.filter(p => ks.includes(p.k)).map(p => `<label class="field">${esc(p.nom)}<div class="money"><input class="in" data-mpp="${p.k}" inputmode="decimal" autocomplete="off" value="${esc(mpVal(n.prix[p.k]))}"><em>€ HT / m³</em></div><span class="hint" id="mpT-${p.k}">${mpHint(p.k)}</span></label>`).join('')}` : '<p class="muted">Cochez au moins un client.</p>';
}
const mpPrecedent = () => { const n = MP.nouveau, g = (n.groupes || mpGroupesDefaut(n.date))[0]; return g && MPC.dateValide(n.date) ? MPC.trier(MP.baremes).find(b => !b.annule_le && b.groupes.includes(g) && b.date_application < n.date) || null : null; };
function mpHint(k) {
  const v = MP.nouveau.prix[k], p = mpPrecedent(), a = p && p.prix[k];
  if (Number.isNaN(v)) return 'Nombre illisible';
  return [MPC.num(v) ? `${mpE(MPC.ttc(v))} TTC` : '', MPC.num(a) ? `précédent ${mpE(a)} HT` : ''].filter(Boolean).join(' · ') || '&nbsp;';
}
async function mpEnregistrerBareme(btn) {
  const n = MP.nouveau, groupes = n.groupes || mpGroupesDefaut(n.date), vendus = MPC.produitsRequis(groupes, MP.marches), prix = Object.fromEntries(Object.entries(n.prix).filter(([k, v]) => vendus.includes(k) && v !== null && v !== undefined));
  const err = MPC.verifierBareme({ date_application: n.date, groupes, prix }, MP.marches);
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
      <div class="mp-etat"><span class="chip ${mpEtat(m)[0]}">${mpEtat(m)[1]}</span><span class="chip">${MPC.FREQUENCES.find(f => f.k === MPC.frequence(m)).nom}</span>${m.destinataires.length ? '' : '<span class="chip wait">Contacts à saisir</span>'}</div>
      <p>${m.groupe === 'tisseo' ? 'Chaque commande est remise en concurrence : les remises du contrat (€ HT par m³) sont un minimum. Chaque lot s\'envoie séparément.' : 'Le marché prévoit de facturer le moins cher entre notre prix net et le prix publié par le ministère.'}</p></div>
      ${S.admin ? '<div class="btn-row sp-tools"><div class="seg glass glide" id="mpOnglets" aria-label="Vue"></div></div>' : ''}</div>
    ${MP.onglet === 'reglages' && S.admin ? mpReglages(m) : MP.onglet === 'envois' && S.admin ? mpEnvois(m) : MP.onglet === 'demandes' && S.admin ? mpDemandes(m) : mpPrix(m)}`;
}
const mpAppelOffres = m => MPC.frequence(m) === 'demande'; // lots cotés à la demande : onglet Demandes
function mpOnglets() {
  const z = $('#mpOnglets'); if (!z) return;
  seg(z, [['prix', 'Prix'], ...(mpAppelOffres(mpSel()) ? [['demandes', 'Demandes']] : []), ['reglages', 'Réglages'], ['envois', 'Envois']], MP.onglet, k => { MP.onglet = k; MP.brouillon = null; mpMajMarche(); });
  mpDemBrancher();
}
const mpCalc = m => { const b = MPC.dateValide(MP.jour) ? MPC.baremeAu(MP.baremes, m.groupe, MP.jour) : null; return { b, lignes: MPC.calculer(m, b, MP.gestes) }; };
function mpPrix(m) {
  const { b, lignes } = mpCalc(m), castres = m.groupe === 'castres', r = castres ? MPC.releveAu(MP.dgec, MP.jour) : null;
  const actuel = MPC.baremeAu(MP.baremes, m.groupe, mpJour()), bloque = !m.valide_le ? 'Accord de la direction à enregistrer dans Réglages' : !m.destinataires.length ? 'Aucun destinataire' : !actuel ? 'Aucun barème en vigueur' : '';
  const vieux = r && (new Date(MP.jour) - new Date(r.releve_le)) / 864e5 > 10;
  const remises = MPC.colonnesRemise(lignes.map(l => ({ ...l, geste: 0 }))); // la remise en plus a déjà sa colonne de saisie
  const vol = MPC.avecVolume(lignes);
  return `<div class="mp-date"><label class="field">Livraison du<input class="in" type="date" id="mpJour" value="${esc(MP.jour)}"></label>
      <p>${b ? `Barème du <b>${MPC.dateFr(b.date_application)}</b>` : '<b>Aucun barème applicable à cette date.</b>'}${castres ? ` · ${r ? `prix du ministère du <b>${MPC.dateFr(r.releve_le)}</b>${vieux ? ' (ancien, à actualiser)' : ''}` : 'aucun prix du ministère à cette date'}` : ''}</p></div>
    <div class="sp-scroll"><table class="g sp-t mp-t ${castres ? '' : 'mp-large'}"><thead><tr><th>${lignes.some(l => l.site) ? 'Site' : 'Produit'}</th>${vol ? '<th class="r">Volume par<br>commande</th>' : ''}<th class="r">Barème HT</th>${remises.map(c => `<th class="r">${c.t.replace('\n', '<br>').replace(/ HT$/, remises.length > 1 ? '' : ' HT')}</th>`).join('')}${castres ? '' : '<th class="r">Remise<br>en plus</th>'}<th class="r">Net HT</th><th class="r">Net TTC</th>${castres ? '<th class="r">Ministère TTC</th><th class="r">À facturer TTC</th>' : ''}</tr></thead><tbody>
      ${lignes.map(l => { const c = castres ? MPC.comparer(l, r) : null;
        return `<tr><td class="pal">${mpPastille(l.produit)}<span class="mp-site">${esc(MPC.nomLigne(l))}${l.adresse ? `<small>${esc(l.adresse)}</small>` : ''}</span></td>${vol ? `<td class="r">${esc(l.volume || '—')}</td>` : ''}<td class="r">${mpE(l.bareme_ht)}</td>${remises.map(c => `<td class="r">− ${mpE(c.v(l))}</td>`).join('')}
        ${castres ? '' : `<td class="r"><input class="in xs r" data-mpgeste="${esc(l.id)}" inputmode="decimal" autocomplete="off" placeholder="0" value="${esc(mpVal(MP.gestes[l.id]))}" aria-label="Remise en plus, ${esc(MPC.nomLigne(l))}"></td>`}
        <td class="r ttc" data-mpn="${esc(l.id)}">${mpE(l.net_ht)}</td><td class="r" data-mpt="${esc(l.id)}">${mpE(l.net_ttc)}</td>
        ${castres ? `<td class="r">${mpE(c.dgec)}</td><td class="r ttc">${c.retenu === null ? '<span class="muted">Prix manquant</span>' : `${mpE(c.retenu)} <span class="chip ${c.source === 'dgec' ? 'warn' : ''}">${c.source === 'dgec' ? 'Ministère' : 'Notre prix'}</span>`}</td>` : ''}</tr>`; }).join('')}</tbody></table></div>
    ${castres ? `<p class="hint sp-note">Usage interne : la comparaison n'apparaît ni dans le PDF, ni dans l'e-mail. Gazole, GNR et fioul : prix moyens du ministère ; SP95 : prix du SP95-E10, comme dans le détail estimatif du marché.</p>${S.admin ? mpDgec(m) : ''}` : ''}
    <div class="sp-pied"><div class="sp-err">${S.admin && bloque ? `<p>${ic('alert')}<span>Envoi au client bloqué : ${bloque.charAt(0).toLowerCase() + bloque.slice(1)}.</span></p>` : ''}</div>
      <div class="btn-row sp-btns"><button class="btn ghost mag" data-mp="pdf" ${b ? '' : 'disabled'}>${ic('down')}PDF</button>
      ${castres ? '' : `<button class="btn ghost mag" data-mp="copier" ${b ? '' : 'disabled'}>${ic('copy')}Copier l'offre</button>`}
      ${S.admin ? `<button class="btn ghost mag" data-mp="essai" ${actuel ? '' : 'disabled'}>${ic('flask')}Test</button><button class="btn ${mpAppelOffres(m) ? 'ghost ' : ''}mag" data-mp="client" ${bloque ? 'disabled' : ''}>${ic('send')}${mpAppelOffres(m) ? 'Envoyer le barème' : 'Envoyer au client'}</button>${mpAppelOffres(m) ? `<button class="btn mag" data-mp="repondre">${ic('mail')}Répondre à une demande</button>` : ''}` : ''}</div></div>`;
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

/* ---------- réglages d'un marché (tout est modifiable ici : contrat, sites, produits, remises, volumes, barème joint, envoi) ---------- */
const mpBrouillon = m => (MP.brouillon && MP.brouillon.id === m.id ? MP.brouillon : MP.brouillon = { id: m.id, lignes: m.lignes.map(l => ({ ...l })) });
const mpParSite = m => m.groupe === 'tisseo' || m.lignes.some(l => l.site);
const mpColsRemise = m => mpParSite(m) ? [['remise_fixe', 'Remise<br>fixe'], ['remise_sup', 'Remise<br>supplémentaire'], ['remise_exc', 'Remise suppl.<br>exceptionnelle']] : [['remise_fixe', 'Remise']];
function mpTableLignes(m) {
  const site = mpParSite(m), ks = mpColsRemise(m), l = mpBrouillon(m).lignes, nom = x => esc(x.site || (MPC.PRODUIT[x.produit] || {}).nom || '');
  const produit = x => `<select class="in xs" data-mpl="produit" aria-label="Produit, ${nom(x)}">${MPC.PRODUITS.map(p => `<option value="${p.k}" ${p.k === x.produit ? 'selected' : ''}>${esc(p.nom)}</option>`).join('')}</select>`;
  return `<div class="sp-scroll"><table class="g sp-t mp-lignes"><thead><tr>${site ? '<th>Site et adresse</th>' : ''}<th>Produit</th>${site ? '<th>Volume par<br>commande</th>' : ''}${ks.map(k => `<th class="r">${k[1]}</th>`).join('')}<th></th></tr></thead><tbody>${l.map(x => `<tr data-mpid="${esc(x.id)}">
      ${site ? `<td class="mp-l-site"><input class="in xs" data-mpl="site" maxlength="80" autocomplete="off" placeholder="Nom du site" value="${esc(x.site || '')}" aria-label="Nom du site"><input class="in xs" data-mpl="adresse" maxlength="160" autocomplete="off" placeholder="Adresse" value="${esc(x.adresse || '')}" aria-label="Adresse, ${nom(x)}"></td>` : ''}
      <td>${produit(x)}</td>
      ${site ? `<td><input class="in xs mp-l-vol" data-mpl="volume" maxlength="40" autocomplete="off" placeholder="36 m³" value="${esc(x.volume || '')}" aria-label="Volume par commande, ${nom(x)}"></td>` : ''}
      ${ks.map(k => `<td class="r"><input class="in xs r" data-mpl="${k[0]}" inputmode="decimal" autocomplete="off" value="${esc(Number.isNaN(x[k[0]]) ? '' : mpVal(x[k[0]] ?? 0))}" aria-label="${k[1].replace('<br>', ' ')}, ${nom(x)}"></td>`).join('')}
      <td class="r"><button type="button" class="icon-btn sm mag" data-mp="ligne-retirer" aria-label="Retirer ${nom(x)}" title="Retirer cette ligne" ${l.length < 2 ? 'disabled' : ''}>${ic('trash')}</button></td></tr>`).join('')}</tbody></table></div>
    <div class="btn-row" style="margin-top:12px"><button type="button" class="btn ghost sm mag" data-mp="ligne-ajouter">${ic('plus')}${site ? 'Ajouter un site' : 'Ajouter un produit'}</button></div>`;
}
// relit les champs du tableau dans le brouillon (avant d'ajouter, de retirer ou d'enregistrer)
function mpLireLignes(m) {
  const b = mpBrouillon(m);
  $$('#mpLignes [data-mpid]').forEach(tr => {
    const l = b.lignes.find(x => x.id === tr.dataset.mpid);
    $$('[data-mpl]', tr).forEach(i => { const k = i.dataset.mpl; l[k] = k.startsWith('remise') ? mpNum(i.value) ?? 0 : k === 'produit' ? i.value : i.value.trim() || null; });
  });
  return b.lignes;
}
async function mpLigneAjouter() {
  const m = mpSel(), l = mpLireLignes(m); let n = l.length + 1; while (l.some(x => x.id === 'ligne-' + n)) n++;
  const libre = MPC.PRODUITS.find(p => !l.some(x => x.produit === p.k)) || MPC.PRODUITS[0], der = l[l.length - 1] || {};
  l.push(mpParSite(m) ? { id: 'ligne-' + n, produit: 'gazole', site: '', adresse: '', volume: '', remise_fixe: 0, remise_sup: der.remise_sup || 0, remise_exc: der.remise_exc || 0 } : { id: 'ligne-' + n, produit: libre.k, remise_fixe: 0 });
  await mpRedessiner('#mpLignes', mpTableLignes(m)); const i = $('#mpLignes tbody tr:last-child [data-mpl]'); if (i) i.focus();
}
async function mpLigneRetirer(btn) {
  const m = mpSel(), l = mpLireLignes(m), id = btn.closest('[data-mpid]').dataset.mpid;
  MP.brouillon.lignes = l.filter(x => x.id !== id); await mpRedessiner('#mpLignes', mpTableLignes(m));
}
function mpReglages(m) {
  const c = m.config || {}, f = MPC.frequence(m), vus = MPC.produitsMarche(m);
  return `<h3 class="sp-h3">Contrat</h3>
    <div class="fields sp-saisie"><label class="field">Nom<input class="in" id="mpNom" maxlength="80" autocomplete="off" value="${esc(m.nom)}"></label>
      <label class="field">Référence<input class="in" id="mpRef" maxlength="80" autocomplete="off" value="${esc(m.reference)}"></label>
      <label class="field">Début<input class="in" type="date" id="mpDebut" value="${esc(m.debut || '')}"></label>
      <label class="field">Fin<input class="in" type="date" id="mpFin" value="${esc(m.fin || '')}"></label></div>
    <h3 class="sp-h3">Prix : remises en € HT par m³</h3>
    <div id="mpLignes">${mpTableLignes(m)}</div>
    <h3 class="sp-h3">Barème public joint au client</h3>
    <div class="mp-coches">${MPC.PRODUITS.map(p => `<label><input type="checkbox" data-mpv="${p.k}" ${vus.includes(p.k) ? 'checked' : ''}><span>${esc(p.nom)}</span></label>`).join('')}</div>
    <p class="hint">Un produit vendu dans le tableau ci-dessus reste toujours affiché.</p>
    <h3 class="sp-h3">Envoi</h3>
    <div class="fields"><label class="field">Destinataires chez le client<textarea class="in mp-ta" id="mpDest" rows="2" spellcheck="false" placeholder="prenom.nom@collectivite.fr">${esc(m.destinataires.join(', '))}</textarea></label>
      <label class="field">Copies cachées (@hympyr.fr)<textarea class="in mp-ta" id="mpCop" rows="2" spellcheck="false">${esc(m.copies.join(', '))}</textarea></label></div>
    <div class="fields sp-saisie" style="margin-top:16px"><label class="field">Fréquence<select class="in" id="mpFreq">${MPC.FREQUENCES.map(x => `<option value="${x.k}" ${x.k === f ? 'selected' : ''}>${x.nom}</option>`).join('')}</select><span class="hint" id="mpFreqAide">${MPC.FREQUENCES.find(x => x.k === f).aide}</span></label>
      <label class="field" data-mpauto>Heure<select class="in" id="mpHeure" ${f === 'demande' ? 'disabled' : ''}>${Array.from({ length: 21 }, (_, i) => `${String(7 + (i >> 2)).padStart(2, '0')}:${['00', '15', '30', '45'][i % 4]}`).map(h => `<option value="${h}" ${h === (c.heure || MPC.HEURE_DEFAUT) ? 'selected' : ''}>${MPC.heureFr(h)}</option>`).join('')}</select></label>
      <label class="field" data-mpauto>Mode<select class="in" id="mpMode" ${f === 'demande' ? 'disabled' : ''}><option value="arret">Suspendu</option><option value="auto" ${m.mode === 'auto' ? 'selected' : ''} ${m.valide_le ? '' : 'disabled'}>Automatique</option></select></label></div>
    <div class="mp-coches" style="margin-top:12px"><label data-mpauto><input type="checkbox" id="mpFixes" ${c.jours_fixes ? 'checked' : ''} ${f === 'demande' ? 'disabled' : ''}><span>Envoyer aussi le tarif du 30 juin et du 31 décembre (barème daté de ce jour)</span></label></div>
    <h3 class="sp-h3">Réponse aux demandes</h3>
    <div class="fields sp-saisie"><label class="field">Heure limite de réponse<input class="in" type="time" id="mpLimite" value="${esc(MPC.heureLimite(m))}"></label>
      <label class="field">Prix ferme jusqu'à<input class="in" type="time" id="mpValidite" value="${esc(MPC.validite(m))}"></label></div>
    <p class="hint">Proposées par défaut pour chaque demande, modifiables à la réponse.</p>
    <div class="sp-pied"><p class="hint" style="margin:0;max-width:560px">Changer un site, un produit, une remise ou un destinataire retire l'accord et suspend l'envoi.</p><div class="btn-row sp-btns"><button class="btn mag" data-mp="marche">${ic('check')}Enregistrer les réglages</button></div></div>
    <h3 class="sp-h3">Accord de la direction</h3>
    ${m.valide_le ? `<p>${esc(m.valide_accord)}<br><span class="hint">Enregistré le ${dateHeure(m.valide_le).j} à ${dateHeure(m.valide_le).h} par ${esc(m.valide_par_email || '')}</span></p><div class="btn-row" style="margin-top:12px"><button class="btn ghost sm mag" data-mp="retirer">${ic('x')}Retirer l'accord</button></div>`
      : `<div class="mp-accord"><label class="field">Qui a donné son accord, et comment ?<input class="in" id="mpAccord" maxlength="200" placeholder="Justine Deldossi, e-mail du …"></label><button class="btn mag" data-mp="valider">${ic('check')}Enregistrer l'accord</button></div><p class="hint" style="margin-top:8px">L'accord débloque l'envoi à ${esc(m.destinataires.join(', ') || 'ce client (aucun contact saisi)')}. Il ne déclenche aucun e-mail.</p>`}`;
}
// « À la demande » : l'heure et le mode ne servent pas
function mpFrequence(f) {
  const non = f === 'demande'; $('#mpFreqAide').textContent = MPC.FREQUENCES.find(x => x.k === f).aide;
  ['#mpHeure', '#mpMode', '#mpFixes'].forEach(s => { $(s).disabled = non; });
  if (non) { $('#mpMode').value = 'arret'; $('#mpFixes').checked = false; }
}
async function mpEnregistrerMarche(btn) {
  const m = mpSel(), lignes = mpLireLignes(m), nom = $('#mpNom').value.trim(), reference = $('#mpRef').value.trim(), debut = $('#mpDebut').value, fin = $('#mpFin').value || null;
  const dest = mpListe($('#mpDest').value), cop = mpListe($('#mpCop').value), err = MPC.verifierLignes(lignes);
  const faux = dest.find(x => !CLI.estMail(x)), ext = cop.find(x => !CLI.estInterne(x)), freq = $('#mpFreq').value, mode = freq === 'demande' ? 'arret' : $('#mpMode').value;
  if (!nom || !reference || !debut) err.push('Nom, référence et date de début obligatoires.');
  if (fin && fin < debut) err.push('La fin du contrat est avant son début.');
  if (faux) err.push(`Adresse invalide : ${faux}`);
  if (ext) err.push(`Copie cachée : adresses @hympyr.fr uniquement (${ext})`);
  const limite = $('#mpLimite').value, ferme = $('#mpValidite').value;
  if (!MPC.heureJour(limite) || !MPC.heureJour(ferme) || ferme < limite) err.push('Le prix doit rester ferme au moins jusqu\'à l\'heure limite.');
  if (mode === 'auto' && !dest.length) err.push('Envoi automatique : il faut un destinataire.');
  if (err.length) { toast(err[0], 'alert'); return; }
  if (mode === 'auto' && m.mode !== 'auto' && !confirm(`Passer « ${m.nom} » en envoi automatique ?\n\nLe barème partira ${freq === 'hebdo' ? 'chaque lundi' : 'chaque jour ouvré'} à ${MPC.heureFr($('#mpHeure').value)} à ${dest.join(', ')}. Si celui de la période en cours est déjà saisi et n'est pas parti, il part au prochain passage.`)) return;
  const produits = $$('#mpMarche [data-mpv]').filter(i => i.checked).map(i => i.dataset.mpv);
  btn.disabled = true;
  const { data, error } = await sb.rpc('gt_mp_marche_enregistrer', { p_id: m.id, p: { nom, reference, debut, fin, lignes, destinataires: dest, copies: cop, mode, config: { frequence: freq, heure: $('#mpHeure').value, jours_fixes: $('#mpFixes').checked, produits, heure_limite: limite, validite: ferme } } });
  btn.disabled = false;
  if (error) { toast(msgErreur(error, 'Réglages non enregistrés'), 'alert'); return; }
  const r = Array.isArray(data) ? data[0] : data, retire = m.valide_le && r && !r.valide_le;
  MP.brouillon = null; MP.dem = null; await mpRecharger(); toast(retire ? 'Réglages enregistrés. L\'accord est à renouveler.' : 'Réglages enregistrés', retire ? 'alert' : 'check');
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
// fonction Edge gt-mp-envoi -> { r: réponse, statut HTTP }
async function mpAppel(corps) {
  try {
    const { data: { session } } = await sb.auth.getSession();
    const rep = await fetch(SB_URL + '/functions/v1/gt-mp-envoi', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SB_KEY, Authorization: 'Bearer ' + (session && session.access_token) }, body: JSON.stringify(corps) });
    return { statut: rep.status, r: rep.status === 404 ? { ok: false, message: 'Envoi pas encore installé (fonction gt-mp-envoi).' } : await rep.json() };
  } catch (e) { return { statut: 0, r: { ok: false, message: 'Envoi impossible. Vérifiez votre connexion puis réessayez.' } }; }
}
async function mpEnvoyer(btn, action, renvoi = false) {
  const m = mpSel(), b = MPC.baremeAu(MP.baremes, m.groupe, mpJour()); if (!b) return;
  if (action === 'client' && !renvoi && !confirm(`Envoyer le barème du ${MPC.dateFr(b.date_application)} à ${m.nom} ?\n\nÀ : ${m.destinataires.join(', ')}\nCci : ${m.copies.join(', ') || 'personne'}${Object.keys(MP.gestes).length ? '\n\nLes remises en plus saisies dans le tableau sont comprises.' : ''}`)) return;
  btn.disabled = true; const html = btn.innerHTML; btn.innerHTML = `${ic('send')}Envoi…`;
  const { r, statut } = await mpAppel({ marche_id: m.id, bareme_id: b.id, action, renvoi, gestes: MP.gestes });
  btn.disabled = false; btn.innerHTML = html;
  if (r.statut === 'deja_envoye' && statut === 409 && !renvoi) { if (confirm('Ce barème est déjà parti chez ce client. Le renvoyer ?')) return mpEnvoyer(btn, action, true); return; }
  toast(r.ok ? `${action === 'essai' ? 'Test envoyé' : 'Tarifs envoyés'} à ${r.a.join(', ')}` : r.message || 'L\'e-mail n\'est pas parti', r.ok ? 'send' : 'alert');
  await chargerMP();
}

/* ---------- répondre à une demande de cotation (Tisséo : chaque commande est remise en concurrence) ----------
   Demande d'Andréa Deldossi du 28/12/2026. La personne saisit la demande reçue, relit l'e-mail, puis envoie :
   rien ne part tout seul. Même contrôle et même e-mail que la fonction Edge (js/mp-calcul.js, js/mp-mail.js). */
const mpBaremeJour = m => MPC.baremeAu(MP.baremes, m.groupe, mpJour());
const mpDemandesDe = m => MP.demandes.filter(d => d.marche_id === m.id);
function mpDem(m) {
  if (MP.dem && MP.dem.marche === m.id) return MP.dem;
  const l = m.lignes[0];
  return MP.dem = { marche: m.id, type: 'offre', numero: '', ligne: l.id, quantite: MPC.volumeUnique(l.volume), livraison: '', limite: `${mpJour()}T${MPC.heureLimite(m)}`, validite: MPC.validite(m), geste: 0, motif: '', message: '' };
}
function mpDemandes(m) {
  if (MP.sansDemandes) return `<div class="empty"><span class="ic">${ic('mail')}</span><h3>Réponses à installer</h3><p>Un administrateur exécute dans Supabase › SQL Editor les scripts <b>64c</b>, <b>64d</b> puis <b>64e</b>, puis recharge la page.</p></div>`;
  const d = mpDem(m), b = mpBaremeJour(m), offre = d.type === 'offre';
  const vieux = b && b.date_application !== mpJour();
  return `<div class="cl-mail mp-dem"><div class="cl-mail-ed">
      <div class="seg glass glide" id="mpDemType" role="tablist" aria-label="Réponse"></div>
      <div class="fields"><label class="field">Numéro de la demande<input class="in" data-mpq="numero" maxlength="60" autocomplete="off" value="${esc(d.numero)}"></label>
        <label class="field">Site et produit<select class="in" data-mpq="ligne">${m.lignes.map(l => `<option value="${esc(l.id)}" ${l.id === d.ligne ? 'selected' : ''}>${esc(MPC.nomLigne(l))}</option>`).join('')}</select></label>
        <label class="field">Quantité<div class="money"><input class="in" data-mpq="quantite" inputmode="decimal" autocomplete="off" value="${esc(mpVal(d.quantite))}"><em>m³</em></div></label>
        <label class="field">Livraison demandée<input class="in" type="date" data-mpq="livraison" value="${esc(d.livraison)}"></label>
        <label class="field">Réponse avant le<input class="in" type="date" data-mpq="limite_j" value="${esc(d.limite.split('T')[0])}"></label>
        <label class="field">Heure limite<input class="in" type="time" data-mpq="limite_h" value="${esc(d.limite.split('T')[1] || '')}"></label>
        ${offre ? `<label class="field">Prix ferme jusqu'à<input class="in" type="time" data-mpq="validite" value="${esc(d.validite)}"></label>
        <label class="field">Remise en plus<div class="money"><input class="in" data-mpq="geste" inputmode="decimal" autocomplete="off" placeholder="0" value="${esc(d.geste ? mpVal(d.geste) : '')}"><em>€ HT / m³</em></div></label>` : ''}</div>
      ${offre ? `<div class="mp-dem-prix" id="mpDemPrix"></div>${vieux ? `<p class="mp-avenir">${ic('alert')}<span>Pas de barème daté d'aujourd'hui : c'est celui du ${MPC.dateFr(b.date_application)} qui s'applique.</span></p>` : ''}`
        : `<label class="field">Motif<textarea class="in mp-ta" data-mpq="motif" rows="2" maxlength="500" placeholder="Pourquoi la livraison est impossible">${esc(d.motif)}</textarea></label>`}
      <label class="field">Message ajouté (facultatif)<textarea class="in mp-ta" data-mpq="message" rows="2" maxlength="1000">${esc(d.message)}</textarea></label></div>
    <div class="cl-mail-apercu"><span class="label">E-mail au client</span><div class="cl-mail-objet" id="mpDemObjet"></div><div class="cl-mail-html" id="mpDemHtml"></div>
      <p class="hint">À : ${esc(m.destinataires.join(', ') || 'aucun contact saisi')}${m.copies.length ? `<br>Copie cachée : ${esc(m.copies.join(', '))}` : ''}</p></div></div>
    <div class="sp-pied"><div class="sp-err" id="mpDemErr"></div><div class="btn-row sp-btns"><button class="btn ghost mag" data-mp="dem-essai">${ic('flask')}Test</button><button class="btn mag" data-mp="dem-client">${ic('send')}Envoyer la réponse</button></div></div>
    <h3 class="sp-h3">Réponses envoyées</h3><div id="mpDemHisto">${mpDemHisto(m)}</div>`;
}
/* prix, aperçu de l'e-mail et contrôles, à chaque frappe */
function mpDemMaj() {
  const m = mpSel(), z = $('#mpDemHtml'); if (!z) return;
  const d = mpDem(m), b = mpBaremeJour(m), t = MPC.maintenantParis(), err = MPC.verifierDemande(m, b, d, t), l = MPC.ligneDemande(m, b, d);
  const p = $('#mpDemPrix'), net = l && MPC.num(l.net_ht), qte = MPC.num(d.quantite) && d.quantite > 0;
  if (p) p.innerHTML = `<div><span>Prix net HT</span><b>${net ? mpE(l.net_ht) : '—'}</b><small>par m³</small></div><p>${net ? `Barème ${mpE(l.bareme_ht)} − remises ${mpE(MPC.arr(l.remise + l.geste))}${qte ? `<br>Total de la commande : ${mpE(MPC.arr(l.net_ht * d.quantite))} HT` : ''}` : 'Saisissez d\'abord le barème du jour (Nouveau barème).'}</p>`;
  const lisible = l && (net || d.type !== 'offre');
  z.classList.toggle('pale', err.length > 0);
  if (lisible) {
    const mail = GT_MP_MAIL.composerReponse(MPC, { marche: m, ligne: l, cible: 'client', demande: { ...d, numero: d.numero || '…', quantite: qte ? d.quantite : 0, motif: d.motif || '…' } });
    $('#mpDemObjet').textContent = mail.sujet; z.innerHTML = mail.html;
  } else { $('#mpDemObjet').textContent = '—'; z.innerHTML = ''; }
  const tard = !err.length && MPC.tropTard(d, t), bloque = !m.valide_le ? 'Envoi au client bloqué : accord de la direction à enregistrer dans Réglages.' : !m.destinataires.length ? 'Envoi au client bloqué : aucun destinataire.' : '';
  const dire = err[0] || (tard ? 'L\'heure limite est passée : l\'offre peut être écartée.' : bloque);
  $('#mpDemErr').innerHTML = dire ? `<p>${ic('alert')}<span>${esc(dire)}</span></p>` : '';
  $('[data-mp="dem-essai"]').disabled = err.length > 0; $('[data-mp="dem-client"]').disabled = err.length > 0 || !!bloque;
}
function mpDemSaisie(t) {
  const m = mpSel(), d = mpDem(m), k = t.dataset.mpq, v = t.value;
  if (k === 'quantite' || k === 'geste') { const n = mpNum(v); d[k] = n === null && k === 'geste' ? 0 : n; t.classList.toggle('bad', Number.isNaN(n)); }
  else if (k === 'limite_j') d.limite = `${v}T${d.limite.split('T')[1] || ''}`;
  else if (k === 'limite_h') {
    d.limite = `${d.limite.split('T')[0]}T${v}`;
    // le prix reste ferme au moins jusqu'à l'heure limite
    const i = $('[data-mpq="validite"]'); if (v && d.validite < v) { d.validite = v; if (i) i.value = v; }
  } else if (k === 'ligne') {
    d.ligne = v; const l = m.lignes.find(x => x.id === v); d.quantite = MPC.volumeUnique(l.volume);
    const q = $('[data-mpq="quantite"]'); q.value = mpVal(d.quantite); q.classList.remove('bad');
  } else d[k] = v;
  mpDemMaj();
}
function mpDemBrancher() {
  const m = mpSel(), z = $('#mpDemType'); if (!z) return;
  seg(z, [['offre', 'Proposer un prix'], ['indisponible', 'Indisponible']], mpDem(m).type, async k => { mpDem(m).type = k; await mpMajMarche(); });
  mpDemMaj();
}
function mpDemHisto(m) {
  const l = mpDemandesDe(m); if (!l.length) return '<p class="muted">Aucune réponse pour le moment.</p>';
  const jugees = l.filter(d => d.resultat), g = jugees.filter(d => d.resultat === 'gagnee').length;
  return `${jugees.length ? `<p class="hint" style="margin-bottom:12px">${mpPluriel(g, 'demande gagnée', 'demandes gagnées')} sur ${jugees.length}</p>` : ''}<div class="list">${l.map(d => {
    const q = dateHeure(d.traite_le || d.cree_le), offre = d.type === 'offre', reel = d.cible === 'client' && d.statut === 'envoye';
    const puce = d.statut === 'echec' ? '<span class="chip err">Échec</span>' : d.statut === 'en_cours' ? '<span class="chip wait">En cours</span>' : d.cible === 'essai' ? '<span class="chip wait">Test</span>' : d.resultat === 'gagnee' ? '<span class="chip">Gagnée</span>' : d.resultat === 'perdue' ? '<span class="chip err">Perdue</span>' : '<span class="chip">Envoyée</span>';
    const bouton = (r, t) => `<button class="btn ghost sm mag" data-mp="dem-resultat" data-dem="${d.id}" data-r="${r}">${t}</button>`;
    return `<div class="tile row cl-env"><div><b>N° ${esc(d.numero)} · ${esc(MPC.nomLigne(d.ligne))}</b><small>${offre ? `${mpE(d.ligne.net_ht)} HT par m³` : `Indisponible : ${esc(d.motif)}`} · ${MPC.quantite(+d.quantite)} m³ · livraison ${MPC.dateFr(d.livraison)}<br>${d.statut === 'envoye' ? 'Envoyée' : 'Créée'} le ${q.j} à ${q.h} par ${esc(d.par_email || '')} (limite ${MPC.dateFr(d.limite)} à ${MPC.heureFr(String(d.limite).slice(11, 16))})${d.erreur ? `<br><span style="color:var(--err)">${esc(d.erreur)}</span>` : ''}</small></div>
      <div class="btn-row mp-ha">${puce}${reel && offre ? (d.resultat ? bouton('', 'Corriger') : bouton('gagnee', 'Gagnée') + bouton('perdue', 'Perdue')) : ''}</div></div>`; }).join('')}</div>`;
}
async function mpDemResultat(btn) {
  btn.disabled = true;
  const { error } = await sb.rpc('gt_mp_demande_resultat', { p_id: +btn.dataset.dem, p_resultat: btn.dataset.r || null });
  if (error) { btn.disabled = false; toast(msgErreur(error, 'Résultat non enregistré'), 'alert'); return; }
  await chargerDemandes(); await mpRedessiner('#mpDemHisto', mpDemHisto(mpSel()));
}
async function mpDemEnvoyer(btn, cible, plus = {}) {
  const m = mpSel(), d = mpDem(m), b = mpBaremeJour(m), l = MPC.ligneDemande(m, b, d);
  if (MPC.verifierDemande(m, b, d, MPC.maintenantParis()).length) return mpDemMaj();
  if (cible === 'client' && !plus.renvoi && !plus.tard && !confirm(`Envoyer la réponse à la demande n° ${d.numero} ?\n\n${MPC.nomLigne(l)}, ${MPC.quantite(d.quantite)} m³\n${d.type === 'offre' ? `Prix net : ${mpE(l.net_ht)} HT par m³` : `Indisponible : ${d.motif}`}\n\nÀ : ${m.destinataires.join(', ')}`)) return;
  btn.disabled = true; const html = btn.innerHTML; btn.innerHTML = `${ic('send')}Envoi…`;
  const { r, statut } = await mpAppel({ marche_id: m.id, action: 'demande', cible, demande: d, net_ht: d.type === 'offre' ? l.net_ht : null, ...plus });
  btn.disabled = false; btn.innerHTML = html;
  if (statut === 409 && r.statut === 'tard' && !plus.tard) { if (confirm('L\'heure limite est passée : l\'offre peut être écartée. Envoyer quand même ?')) return mpDemEnvoyer(btn, cible, { ...plus, tard: true }); return; }
  if (statut === 409 && r.statut === 'deja_envoye' && !plus.renvoi) { if (confirm('Une réponse est déjà partie pour cette demande et ce site. En envoyer une nouvelle ?')) return mpDemEnvoyer(btn, cible, { ...plus, renvoi: true }); return; }
  toast(r.ok ? `${cible === 'essai' ? 'Test envoyé' : 'Réponse envoyée'} à ${r.a.join(', ')}` : r.message || 'L\'e-mail n\'est pas parti', r.ok ? 'send' : 'alert');
  await chargerDemandes();
  if (mpSel().id !== m.id || MP.onglet !== 'demandes') return;
  if (r.ok && cible === 'client') { MP.dem = null; await mpMajMarche(); } else await mpRedessiner('#mpDemHisto', mpDemHisto(m));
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
  const t = [`${m.nom} · ${m.reference}`, `Barème public Hympyr Energies du ${MPC.dateFr(b.date_application)}, prix par m³`, '', ...lignes.map(l => `${MPC.nomLigne(l)}${l.volume ? ` (${l.volume})` : ''} : barème ${mpE(l.bareme_ht)} HT, ${MPC.colonnesRemise(lignes).map(c => `${c.t.replace('\n', ' ').replace(' HT', '').replace('suppl.', 'supplémentaire').toLowerCase()} ${mpE(c.v(l))}`).join(', ')}, net ${mpE(l.net_ht)} HT (${mpE(l.net_ttc)} TTC)`)].join('\n');
  try { await navigator.clipboard.writeText(t); toast('Offre copiée', 'copy'); } catch (e) { toast('Copie refusée par le navigateur', 'alert'); }
}

/* ---------- barèmes d'un client : celui d'un jour donné, puis tout l'historique ---------- */
// barème réduit aux produits du client affiché (Tisséo : gazole et SP95)
const mpBaremeClient = b => b && mpClient() ? MPC.baremePour(b, MPC.produitsRequis([MP.ecran], MP.marches)) : b;
function mpBlocHisto() {
  const g = MP.ecran, j = mpJour(), l = MPC.trier(MP.baremes).filter(b => b.groupes.includes(g));
  const b = MPC.dateValide(MP.histo) ? MPC.baremeAu(MP.baremes, g, MP.histo) : null;
  const avenir = l.filter(x => !x.annule_le && x.date_application > j && !MPC.remplace(MP.baremes, x));
  const saisi = x => `Saisi le ${dateHeure(x.cree_le).j} à ${dateHeure(x.cree_le).h} par ${esc(x.cree_par_email || '')}`;
  const ligne = x => { const remp = MPC.remplace(MP.baremes, x);
    return `<div class="tile row cl-env"><div><b>${MPC.jourFr(x.date_application)}</b><small>${esc(mpGroupes(x.groupes))} · ${MPC.PRODUITS.filter(p => MPC.num(mpBaremeClient(x).prix[p.k])).map(p => `${p.nom} ${mpE(x.prix[p.k])}`).join(' · ')}<br>${saisi(x)}</small></div>
      <div class="btn-row mp-ha">${x.annule_le ? '<span class="chip err">Annulé</span>' : remp ? '<span class="chip wait">Remplacé</span>' : ''}<button class="btn ghost sm mag" data-mp="pdf-bareme" data-id="${x.id}" ${x.annule_le || remp ? 'disabled' : ''}>${ic('down')}PDF</button>
      ${S.admin && !x.annule_le ? `<button class="icon-btn sm mag" data-mp="annuler" data-id="${x.id}" aria-label="Annuler ce barème" title="Annuler ce barème">${ic('trash')}</button>` : ''}</div></div>`; };
  return `<div class="panel-h"><div><h2>Barème public</h2><p>Choisissez le jour de la livraison pour joindre le bon barème à la facture.</p></div>
      <div class="arch-date"><label for="mpHJour">Applicable le</label><input class="in" type="date" id="mpHJour" value="${esc(MP.histo)}"></div></div>
    ${b ? `<div class="mp-act-h"><div><b>Barème du ${MPC.jourFr(b.date_application)}</b><small class="muted">${saisi(b)}</small></div><button class="btn ghost sm mag" data-mp="pdf-bareme" data-id="${b.id}">${ic('down')}PDF</button></div>${mpTableBareme(mpBaremeClient(b), MPC.baremeAvant(MP.baremes, g, b))}`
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
  if (d.mpq) return mpDemSaisie(t);
  if (d.mpp) { const v = mpNum(t.value); if (v === null) delete MP.nouveau.prix[d.mpp]; else MP.nouveau.prix[d.mpp] = v; t.classList.toggle('bad', Number.isNaN(v)); $('#mpT-' + d.mpp).innerHTML = mpHint(d.mpp); mpDeconfirmer(); }
  else if (d.mpgeste) {
    const v = mpNum(t.value), ok = v === null || (MPC.num(v) && v >= 0 && v <= MPC.REMISE_MAX); t.classList.toggle('bad', !ok);
    if (ok && v) MP.gestes[d.mpgeste] = v; else delete MP.gestes[d.mpgeste];
    const l = mpCalc(mpSel()).lignes.find(x => x.id === d.mpgeste);
    $(`#mpMarche [data-mpn="${d.mpgeste}"]`).textContent = mpE(l.net_ht); $(`#mpMarche [data-mpt="${d.mpgeste}"]`).textContent = mpE(l.net_ttc);
  }
}
// les champs changent avec les clients cochés ; les prix déjà saisis sont gardés
function mpMajPrix(g) {
  const avant = $$('#mpPrix [data-mpp]').map(i => i.dataset.mpp).join(), html = mpChampsPrix(g);
  if (avant && avant === MPC.produitsRequis(g, MP.marches).join()) MPC.PRODUITS.forEach(p => { const h = $('#mpT-' + p.k); if (h) h.innerHTML = mpHint(p.k); });
  else mpRedessiner('#mpPrix', html);
}
function mpDeconfirmer() { MP.confirme = null; $('#mpErr').innerHTML = ''; $('#mpBareme [data-mp="bareme"]').innerHTML = `${ic('check')}Enregistrer le barème`; }
function mpChange(e) {
  const t = e.target;
  if (t.id === 'mpDate') { MP.nouveau.date = t.value; MP.nouveau.groupes = null; const g = mpGroupesDefaut(t.value); $$('#mpBareme [data-mpg]').forEach(c => { c.checked = g.includes(c.dataset.mpg); }); mpMajPrix(g); }
  else if (t.dataset.mpg) { MP.nouveau.groupes = $$('#mpBareme [data-mpg]').filter(c => c.checked).map(c => c.dataset.mpg); mpMajPrix(MP.nouveau.groupes); }
  else if (t.id === 'mpFreq') { mpFrequence(t.value); return; }
  else if (t.id === 'mpJour') { MP.jour = t.value; mpMajMarche(); return; }
  else if (t.id === 'mpHJour') { MP.histo = t.value; mpRedessiner('#mpHisto', mpBlocHisto()); return; }
  else return;
  mpDeconfirmer();
}
async function mpClic(e) {
  const b = e.target.closest('[data-mp]'); if (!b || b.disabled) return;
  const m = mpClient() ? mpSel() : null, bar = b.dataset.id ? MP.baremes.find(x => x.id === +b.dataset.id) : null;
  switch (b.dataset.mp) {
    case 'bareme': return mpEnregistrerBareme(b);
    case 'nouveau': return mpVers('nouveau-bareme');
    case 'lot': return +b.dataset.lot === m.id ? undefined : mpChoisir(b.dataset.lot);
    case 'repondre': MP.onglet = 'demandes'; await mpMajMarche(); return $('#mpMarche').scrollIntoView({ block: 'start', behavior: RM ? 'auto' : 'smooth' });
    case 'dem-essai': return mpDemEnvoyer(b, 'essai');
    case 'dem-client': return mpDemEnvoyer(b, 'client');
    case 'dem-resultat': return mpDemResultat(b);
    case 'retour': return mpVers(MP.ecran === 'nouveau-bareme' ? MP.retour : null);
    case 'pdf-bareme': return mpPdf(b, null, mpBaremeClient(bar), []);
    case 'ligne-ajouter': return mpLigneAjouter();
    case 'ligne-retirer': return mpLigneRetirer(b);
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
    case 'mp_demande_reponse': return { t: `Demande n° ${d.numero} : ${d.type === 'offre' ? 'offre envoyée' : 'indisponibilité signalée'}`, i: 'send', c: '', p: [d.nom, d.site, d.net_ht ? `${mpE(d.net_ht)} HT / m³` : ''].filter(Boolean).join(' · '), l: [`À : ${(d.a || []).join(', ')}`] };
    default: return null;
  }
}
