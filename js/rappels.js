/* =====================================================================
   Grille tarifaire · écran Rappels (administrateurs, demande de Quentin du 14/12/2026)
   Rappels par e-mail envoyés depuis appro@hympyr.fr vers des adresses @hympyr.fr : nature (nom + note), déclencheur
   choisi dans une liste courte, grilles concernées, récurrence, heure, destinataires, actif ou non.
   Règles communes avec la fonction Edge gt-rappels : js/rappels-regles.js (GT_RAPPELS).
   Base : gt_rappels, gt_rappels_passages, RPC gt_rappel_enregistrer / gt_rappel_supprimer (SQL 55a-55d).
   Chargé après app.js (S, $, ic, ouvrir, fermer, toast…) et avant nav.js (route « rappels »).
   ===================================================================== */
'use strict';
const RG = window.GT_RAPPELS;
I.bell = '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/>';

const RP = { liste: [], passages: [], clients: [], specs: [], heureJour: '10:00', absent: false, charge: false, edit: null, confirmeSuppr: 0 };
const SQL_RAPPELS = '55_rappels (55a, 55b, 55c, 55d)';

/* ---------- données ---------- */
async function chargerRappels() {
  const [r, p, c, s, g] = await Promise.all([
    sb.from('gt_rappels').select('*').order('id'),
    sb.from('gt_rappels_passages').select('id,rappel_id,periode,statut,essai,details,destinataires,message,par_email,cree_le,traite_le').order('cree_le', { ascending: false }).limit(30),
    sb.from('gt_clients').select('id,nom,actif,config,destinataires').order('ordre'),
    sb.from('gt_spec').select('id,nom,modele,config,destinataires').order('ordre'),
    sb.from('gt_cli_reglages').select('heure_jour').eq('id', 1).maybeSingle()
  ]);
  RP.heureJour = (!g.error && g.data && RG.heureValide(g.data.heure_jour)) ? g.data.heure_jour : '10:00';
  RP.absent = !!(r.error && /gt_rappels|does not exist|PGRST205|42P01/i.test(`${r.error.message} ${r.error.code}`));
  RP.liste = r.error ? [] : r.data || [];
  RP.passages = p.error ? [] : p.data || [];
  RP.clients = c.error ? [] : c.data || [];
  RP.specs = s.error ? [] : s.data || [];
  RP.charge = true;
  if (r.error && !RP.absent) toast(msgErreur(r.error, 'Rappels illisibles. Vérifiez votre connexion puis réessayez.'), 'alert');
}

/* ---------- écran ---------- */
async function renderRappels() {
  const v = $('#v-rappels');
  if (!RP.charge) { v.innerHTML = `<div class="head glass"><div class="txt"><span class="label">Rappels</span><h1 style="margin-top:8px">Rappels par e-mail</h1><p>Chargement…</p></div></div>`; await chargerRappels(); }
  v.innerHTML = `
    <div class="head glass" data-st>
      <div class="txt"><span class="label">Rappels</span><h1 style="margin-top:8px">Rappels par e-mail</h1>
        <p>Envoyés depuis appro@hympyr.fr aux adresses @hympyr.fr choisies. Un rappel avec déclencheur ne part que si la condition est remplie à son heure ; sinon, rien ne part et le passage est noté plus bas.</p></div>
      ${RP.absent ? '' : `<div class="btn-row"><button type="button" class="btn mag" data-rp="nouveau">${ic('plus')}Nouveau rappel</button></div>`}
    </div>
    ${RP.absent ? `<div class="panel glass" data-st><div class="empty"><span class="ic">${ic('bell')}</span><h3>Rappels pas encore installés</h3>
      <p>Exécutez les scripts SQL ${esc(SQL_RAPPELS)} dans Supabase, dans l'ordre, un par onglet.</p></div></div>` : `
    <div class="panel glass" data-st>
      <div class="panel-h"><div><h3 class="sp-h3">Rappels programmés</h3><p>Vérifiés tous les quarts d'heure, une seule fois par échéance. Cliquez sur un rappel pour le modifier.</p></div></div>
      <div class="cl-cartes rp-cartes">${RP.liste.map(carteRappel).join('') || `<p class="muted">Aucun rappel pour le moment.</p>`}</div>
    </div>
    <div class="panel glass" data-st>
      <div class="panel-h"><div><h3 class="sp-h3">Derniers passages</h3><p>Ce que chaque rappel a trouvé à son heure, et ce qui est parti.</p></div></div>
      <div class="list" id="rpPassages">${listePassages()}</div>
    </div>`}`;
  stagger(v);
}

function dernierPassage(r) { return RP.passages.find(p => p.rappel_id === r.id && !p.essai); }
function carteRappel(r) {
  const p = dernierPassage(r);
  const etat = !p ? '' : p.statut === 'envoye' ? `Parti le ${dateHeure(p.traite_le || p.cree_le).j}` : p.statut === 'rien' ? `Rien à signaler le ${dateHeure(p.cree_le).j}` : p.statut === 'echec' ? 'Dernier envoi en échec' : 'En cours';
  return `<button type="button" class="cl-carte rp-carte mag ${r.actif ? '' : 'off'}" data-rp="ouvrir" data-id="${r.id}" aria-label="Modifier le rappel ${esc(r.nom)}">
    <span class="cl-carte-ini rp-ic">${ic('bell')}</span>
    <b>${esc(r.nom)}</b>
    <small>${esc(RG.resume(r))}</small>
    <span class="cl-carte-chips"><span class="chip ${r.actif ? '' : 'wait'}">${r.actif ? 'Actif' : 'Désactivé'}</span>${p ? `<span class="chip ${p.statut === 'echec' ? 'err' : 'wait'}">${esc(etat)}</span>` : ''}</span>
  </button>`;
}
function listePassages() {
  if (!RP.passages.length) return `<p class="muted" style="font-size:13.5px">Aucun passage pour le moment.</p>`;
  return RP.passages.map(p => {
    const r = RP.liste.find(x => x.id === p.rappel_id), { j, h } = dateHeure(p.traite_le || p.cree_le);
    const [i, c, t] = p.statut === 'envoye' ? ['send', '', `Envoyé à ${(p.destinataires || []).join(', ')}`]
      : p.statut === 'rien' ? ['check', '', 'Rien à signaler : rien n\'est parti']
        : p.statut === 'echec' ? ['alert', 'err', `Échec : ${p.message || 'raison inconnue'}`] : ['clock', '', 'En cours'];
    const det = Array.isArray(p.details) ? p.details : [];
    return `<div class="tile ev"><span class="ico ${c}">${ic(i)}</span><div><b>${esc(r ? r.nom : 'Rappel supprimé')}${p.essai ? ' · essai' : ''}</b><p>${esc(t)}${p.essai && p.par_email ? ' · demandé par ' + esc(p.par_email) : ''}</p>
      ${det.length ? `<ul>${det.slice(0, 8).map(x => `<li>${esc(x)}</li>`).join('')}${det.length > 8 ? `<li>et ${det.length - 8} autre(s)</li>` : ''}</ul>` : ''}</div>
      <time datetime="${esc(p.cree_le)}"><b>${j}</b><br>${h}</time></div>`;
  }).join('');
}

/* ---------- fenêtre de création / modification ---------- */
const brouillon = r => r ? JSON.parse(JSON.stringify({ ...r, grilles: r.grilles || [], jours: r.jours || [] }))
  : { nom: '', note: '', declencheur: 'jour_non_envoye', grilles: [], recurrence: 'ouvres', jours: [1, 2, 3, 4, 5], jour_mois: 1, heure: '10:00', destinataires: [S.email].filter(m => RG.INTERNE.test(m)), actif: true };
const pills = (k, liste, actif, multi = false) => liste.map(x => `<button type="button" class="cl-format" data-rp="${k}" data-v="${esc(x.k)}" aria-pressed="${multi ? actif.includes(x.k) : x.k === actif}">${ic('check')}${esc(x.nom)}</button>`).join('');

function ouvrirRappel(r) {
  RP.edit = brouillon(r); RP.confirmeSuppr = 0;
  const e = RP.edit;
  $('#rpCorps').innerHTML = `
    <div class="mhead"><div><span class="label">Rappel par e-mail</span><h2 id="rpTitre" style="margin-top:6px">${r ? 'Modifier le rappel' : 'Nouveau rappel'}</h2>
      <p>Envoyé depuis appro@hympyr.fr. Heure de Paris ; le rappel part dans le quart d'heure qui suit l'heure choisie.</p></div>
      <button class="icon-btn" data-close aria-label="Fermer">${ic('x')}</button></div>
    <div class="fields cl-fields rp-fields">
      <label class="field wide"><span>Nature du rappel</span><input class="in" id="rpNom" maxlength="${RG.LIMITES.nom}" value="${esc(e.nom)}" placeholder="Ex. Envoyer les grilles journalières" autocomplete="off"></label>
      <div class="field wide"><span>Déclencheur</span><div class="cl-formats" role="group" aria-label="Déclencheur">${pills('decl', RG.DECLENCHEURS, e.declencheur)}</div>
        <span class="hint" id="rpDeclAide"></span></div>
      <div class="field wide rp-cond" id="rpGrillesF"><span>Grilles regardées</span><div class="cl-formats" id="rpGrilles" role="group" aria-label="Grilles regardées"></div>
        <span class="hint" id="rpGrillesAide"></span></div>
      <div class="field wide"><span>Récurrence</span><div class="cl-formats" role="group" aria-label="Récurrence">${pills('rec', RG.RECURRENCES, e.recurrence)}</div></div>
      <div class="field wide rp-cond" id="rpJoursF"><span>Jours</span><div class="cl-formats" role="group" aria-label="Jours">${pills('jour', RG.JOURS.map((n, i) => ({ k: String(i + 1), nom: n })), e.jours.map(String), true)}</div></div>
      <label class="field rp-cond" id="rpMoisF"><span>Jour du mois</span><select class="in" id="rpMois">${Array.from({ length: 28 }, (_, i) => `<option value="${i + 1}" ${+e.jour_mois === i + 1 ? 'selected' : ''}>${i + 1 === 1 ? '1er' : i + 1}</option>`).join('')}</select>
        <span class="hint">Un samedi ou un dimanche : le jour ouvré suivant.</span></label>
      <label class="field"><span>Heure</span><select class="in" id="rpHeure">${RG.HEURES.map(h => `<option value="${h}" ${h === e.heure ? 'selected' : ''}>${RG.heureFr(h)}</option>`).join('')}</select>
        <span class="hint" id="rpHeureAide">Heure de Paris.</span></label>
      <div class="field"><span>État</span><div class="cl-formats" role="group" aria-label="État">${pills('actif', [{ k: 'oui', nom: 'Actif' }, { k: 'non', nom: 'Désactivé' }], e.actif ? 'oui' : 'non')}</div>
        <span class="hint">Désactivé : rien ne part, le rappel est gardé.</span></div>
      <label class="field wide"><span>Destinataires</span><textarea class="in" id="rpDest" rows="2" style="min-height:64px" spellcheck="false">${esc(e.destinataires.join(', '))}</textarea>
        <span class="hint">Adresses @hympyr.fr, séparées par des virgules, ${RG.LIMITES.destinataires} au plus.</span></label>
      <label class="field wide"><span>Note <em class="opt">facultatif, reprise dans l'e-mail</em></span><textarea class="in" id="rpNote" rows="3" maxlength="${RG.LIMITES.note}" placeholder="Ex. Bouton « Envoyer au client » de chaque grille journalière.">${esc(e.note)}</textarea></label>
    </div>
    <p class="rp-resume" id="rpResume" aria-live="polite"></p>
    <div class="btn-row rp-actions">
      ${r ? `<button type="button" class="btn ghost danger sm mag" data-rp="supprimer">${ic('trash')}Supprimer</button>` : ''}
      <span class="rp-espace"></span>
      <button type="button" class="btn ghost sm mag" data-rp="essai" title="Vérifie la condition maintenant et vous envoie le rappel, objet [ESSAI]">${ic('send')}M'envoyer un essai</button>
      <button type="button" class="btn ghost sm mag" data-close>Annuler</button>
      <button type="button" class="btn sm mag" data-rp="enregistrer">${ic('check')}Enregistrer</button>
    </div>`;
  ['rpGrillesF', 'rpJoursF', 'rpMoisF'].forEach(id => { $('#' + id).hidden = true; });
  majFormulaire(true);
  ouvrir($('#rpOverlay'));
}

/* affiche ou masque un champ en douceur (jamais d'apparition brute) */
function montrer(el, oui, instant) {
  if (!el || el.hidden === !oui) return;
  el.getAnimations().forEach(a => a.cancel());
  if (oui) {
    el.hidden = false;
    if (!instant) el.animate([{ opacity: 0, transform: `translateY(${RM ? 0 : -6}px)` }, { opacity: 1, transform: 'none' }], { duration: RM ? 120 : 320, easing: EASE });
  } else if (instant) el.hidden = true;
  else el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: RM ? 80 : 160, easing: 'cubic-bezier(.4,0,1,1)' }).done.then(() => { if (!RP.edit || !visible(el.id)) el.hidden = true; });
}
function visible(id) {
  const e = RP.edit, d = RG.DECL[e.declencheur];
  return id === 'rpGrillesF' ? !!(d && d.grilles) : id === 'rpJoursF' ? e.recurrence === 'jours' : id === 'rpMoisF' ? e.recurrence === 'mois' : true;
}
function majFormulaire(instant = false) {
  const e = RP.edit; if (!e) return;
  const d = RG.DECL[e.declencheur];
  $('#rpDeclAide').textContent = d ? d.aide : '';
  // grilles regardées : celles de la bonne fréquence ; « Toutes » = liste vide (les grilles créées plus tard comprises)
  const possibles = RG.grillesPossibles(e.declencheur, RP.clients, RP.specs);
  e.grilles = e.grilles.filter(k => possibles.some(g => g.cle === k));
  if (d && d.grilles) {
    $('#rpGrilles').innerHTML = `<button type="button" class="cl-format" data-rp="grille" data-v="" aria-pressed="${!e.grilles.length}">${ic('check')}Toutes</button>`
      + possibles.map(g => `<button type="button" class="cl-format" data-rp="grille" data-v="${esc(g.cle)}" aria-pressed="${e.grilles.includes(g.cle)}">${ic('check')}<span>${esc(g.nom)} <span class="fam">· ${esc(g.famille)}</span></span></button>`).join('');
    const sansDest = possibles.filter(g => { const x = g.cle.startsWith('cli:') ? RP.clients.find(c => 'cli:' + c.id === g.cle) : RP.specs.find(s => 'spec:' + s.id === g.cle); return !(x && (x.destinataires || []).length); });
    $('#rpGrillesAide').textContent = !possibles.length ? `Aucune grille ${d.grilles === 'jour' ? 'journalière' : 'hebdomadaire'} pour le moment : le rappel ne trouvera rien tant qu'il n'y en a pas.`
      : `Les grilles sans destinataire client sont ignorées${sansDest.length ? ` (aujourd'hui : ${sansDest.map(g => g.nom).join(', ')})` : ''}.`;
  }
  ['rpGrillesF', 'rpJoursF', 'rpMoisF'].forEach(id => montrer($('#' + id), visible(id), instant));
  // l'envoi automatique des journalières part à l'heure des Réglages : un rappel « non envoyées » doit passer après
  const hJour = RP.heureJour;
  $('#rpHeureAide').textContent = e.declencheur === 'jour_non_envoye' && RG.minutes(e.heure) <= RG.minutes(hJour) + 10
    ? `Heure de Paris. Les grilles en envoi automatique partent à ${RG.heureFr(hJour)} (Réglages) : choisissez au moins 15 minutes après pour ne pas les signaler à tort.`
    : 'Heure de Paris.';
  $('#rpResume').innerHTML = `${ic('bell')}<span>${esc(RG.resume(e))}${e.actif ? '' : ' (désactivé)'}.</span>`;
}
function lireFormulaire() {
  const e = RP.edit;
  e.nom = $('#rpNom').value.trim();
  e.note = $('#rpNote').value.trim();
  e.heure = $('#rpHeure').value;
  e.jour_mois = +$('#rpMois').value;
  e.destinataires = RG.nettoyerListe($('#rpDest').value);
  return e;
}

async function enregistrerRappel(btn) {
  const e = lireFormulaire(), pbs = RG.verifier(e);
  if (pbs.length) { toast(pbs[0], 'alert'); return; }
  btn.disabled = true;
  const p = { ...(e.id ? { id: e.id } : {}), nom: e.nom, note: e.note, declencheur: e.declencheur, grilles: RG.DECL[e.declencheur].grilles ? e.grilles : [],
    recurrence: e.recurrence, jours: e.jours.map(Number), jour_mois: e.jour_mois, heure: e.heure, destinataires: e.destinataires, actif: e.actif };
  const { error } = await sb.rpc('gt_rappel_enregistrer', { p });
  btn.disabled = false;
  if (error) { toast(msgErreur(error, 'Rappel non enregistré. Vérifiez votre connexion puis réessayez.'), 'alert'); return; }
  await fermer($('#rpOverlay'));
  RP.edit = null;
  toast(e.id ? 'Rappel modifié' : 'Rappel créé', 'bell');
  await chargerRappels(); if (S.tab === 'rappels') renderRappels();
}
async function supprimerRappel(btn) {
  const e = RP.edit; if (!e || !e.id) return;
  // deux clics : le premier arme le bouton pendant 4 secondes (pas de fenêtre de confirmation par-dessus la fenêtre)
  if (Date.now() - RP.confirmeSuppr > 4000) { RP.confirmeSuppr = Date.now(); btn.innerHTML = `${ic('trash')}Confirmer la suppression`; setTimeout(() => { if (btn.isConnected && Date.now() - RP.confirmeSuppr >= 4000) btn.innerHTML = `${ic('trash')}Supprimer`; }, 4100); return; }
  btn.disabled = true;
  const { error } = await sb.rpc('gt_rappel_supprimer', { p_id: e.id });
  btn.disabled = false;
  if (error) { toast(msgErreur(error, 'Rappel non supprimé. Vérifiez votre connexion puis réessayez.'), 'alert'); return; }
  await fermer($('#rpOverlay')); RP.edit = null;
  toast('Rappel supprimé (copie dans l\'historique)', 'trash');
  await chargerRappels(); if (S.tab === 'rappels') renderRappels();
}
async function essaiRappel(btn) {
  const e = lireFormulaire(), pbs = RG.verifier(e);
  if (pbs.length) { toast(pbs[0], 'alert'); return; }
  btn.disabled = true; const html = btn.innerHTML; btn.innerHTML = `${ic('send')}Envoi…`;
  let res = { ok: false, message: 'Essai impossible. Vérifiez votre connexion puis réessayez.' };
  try {
    const { data: { session } } = await sb.auth.getSession();
    const r = await fetch(SB_URL + '/functions/v1/gt-rappels', {
      method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SB_KEY, Authorization: 'Bearer ' + (session && session.access_token) },
      body: JSON.stringify({ action: 'essai', rappel: e })
    });
    res = await r.json().catch(() => ({ ok: false, message: r.status === 404 ? 'Rappels pas encore installés (fonction gt-rappels absente).' : `Erreur ${r.status}.` }));
  } catch (x) {
    // fonction absente : Supabase répond 404 sans en-tête CORS, le navigateur ne voit qu'une erreur réseau
    res = { ok: false, message: navigator.onLine === false ? 'Pas de connexion internet : réessayez une fois reconnecté.'
      : 'La fonction d\'envoi des rappels (gt-rappels) ne répond pas : elle n\'est sans doute pas encore déployée dans Supabase.' };
  }
  btn.disabled = false; btn.innerHTML = html;
  if (!res.ok) { toast(res.message || 'L\'essai n\'est pas parti', 'alert'); return; }
  toast(e.declencheur === 'toujours' ? `Essai envoyé à ${res.a}` : res.condition ? `Essai envoyé à ${res.a} : condition remplie (${res.details.length})` : `Essai envoyé à ${res.a} : rien à signaler maintenant`, 'send');
  if (e.id) { await chargerRappels(); const l = $('#rpPassages'); if (l) l.innerHTML = listePassages(); }
}

/* ---------- clics ---------- */
document.addEventListener('click', e => {
  const b = e.target.closest('[data-rp]'); if (!b || b.disabled) return;
  const x = RP.edit, v = b.dataset.v;
  switch (b.dataset.rp) {
    case 'nouveau': ouvrirRappel(null); return;
    case 'ouvrir': ouvrirRappel(RP.liste.find(r => String(r.id) === b.dataset.id)); return;
    case 'enregistrer': enregistrerRappel(b); return;
    case 'supprimer': supprimerRappel(b); return;
    case 'essai': essaiRappel(b); return;
  }
  if (!x) return;
  const presser = (sel, f) => $$(`[data-rp="${sel}"]`, $('#rpCorps')).forEach(y => y.setAttribute('aria-pressed', f(y.dataset.v)));
  if (b.dataset.rp === 'decl') { x.declencheur = v; presser('decl', k => k === v); }
  else if (b.dataset.rp === 'rec') {
    x.recurrence = v; presser('rec', k => k === v);
    if (v === 'jours' && !x.jours.length) { x.jours = [1, 2, 3, 4, 5]; presser('jour', k => x.jours.map(String).includes(k)); } // point de départ : la semaine ouvrée
  }
  else if (b.dataset.rp === 'actif') { x.actif = v === 'oui'; presser('actif', k => k === v); }
  else if (b.dataset.rp === 'jour') { const n = +v; x.jours = x.jours.map(Number).includes(n) ? x.jours.filter(j => +j !== n) : [...x.jours.map(Number), n].sort(); presser('jour', k => x.jours.map(String).includes(k)); }
  else if (b.dataset.rp === 'grille') { x.grilles = !v ? [] : x.grilles.includes(v) ? x.grilles.filter(k => k !== v) : [...x.grilles, v]; }
  else return;
  lireFormulaire(); majFormulaire();
});
document.addEventListener('change', e => { if (RP.edit && e.target.closest('#rpCorps') && e.target.matches('select')) { lireFormulaire(); majFormulaire(); } });

/* ---------- historique ---------- */
function decrireJournalRappel(e) {
  const d = e.detail || {}, a = d.apres || d.avant || {};
  if (e.action === 'rappel_supprime') return { t: `Rappel supprimé : ${a.nom || ''}`, i: 'trash', c: 'err', p: 'Copie conservée dans l\'historique', l: [] };
  if (e.action !== 'rappel_enregistre') return null;
  const l = [RG.resume(a), `Destinataires : ${(a.destinataires || []).join(', ')}`, ...(a.actif ? [] : ['Désactivé'])];
  return { t: `Rappel ${d.nouveau ? 'créé' : 'modifié'} : ${a.nom || ''}`, i: 'bell', c: '', p: 'Rappels par e-mail', l };
}
