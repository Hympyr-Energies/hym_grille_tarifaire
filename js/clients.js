/* =====================================================================
   Grille tarifaire · Chantiers TP, vue « Clients » (grilles propres à un client : Sablières Malet, NGE…)
   Chargé après tp.js : utilise ses outils (ST, tpSel, tpPrec, transitionTP) et ceux d'app.js.
   - Chaque grille client se calcule sur le barème DIREM de la semaine affichée (mêmes bases PGNRD, PGOD, PFODD).
   - PDF au gabarit Hympyr Energies, destiné au client (js/cli-pdf.js, le même que l'e-mail automatique).
   - Envoi : automatique après chaque barème (fonction Edge gt-clients-envoi), ou depuis cette page (« Envoyer au client »).
   - Modification : sections, colonnes produit, paliers, ajouts en € HT par m³ (mode de calcul par grille),
     destinataires, copies internes, mode d'envoi. Réservée aux administrateurs ; contrôlée par la base (SQL 36).
   ===================================================================== */
'use strict';
const CLI = window.GT_CLI;
const MAILCLI = window.GT_CLI_MAIL;
I.users = '<circle cx="9" cy="8" r="3.2"/><path d="M3 19c.6-3.2 3-5 6-5s5.4 1.8 6 5"/><path d="M16 5.2a3 3 0 0 1 0 5.6M18 14.4c1.6.7 2.7 2.2 3 4.6"/>';
I.send = '<path d="M21 3 10 14"/><path d="M21 3l-7 18-4-7-7-4z"/>';
I.flask = '<path d="M9 3h6M10 3v6L4.5 18.5A1.7 1.7 0 0 0 6 21h12a1.7 1.7 0 0 0 1.5-2.5L14 9V3"/><path d="M7 15h10"/>';

const CL = { liste: [], envois: [], absent: false, sel: store.get('gt-cli-sel', null), edit: null, reglages: null, jour: [], confirmeJour: null };
I.gear = '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>';
I.files = '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>';
I.xls = '<rect x="4" y="3" width="16" height="18" rx="2.5"/><path d="M4 9h16M4 15h16M10 3v18"/>';
I.csv = '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M8.5 13h.01M8.5 17h.01M12 13h3.5M12 17h3.5"/>';
const essaiA = () => (CL.reglages && CL.reglages.essai_a && CL.reglages.essai_a.length ? CL.reglages.essai_a : CLI.ESSAI_A);
const MODE_CHIP = { arret: ['wait', 'Envoi suspendu'], auto: ['', 'Envoi automatique'] };

async function chargerClients() {
  const r = await sb.from('gt_clients').select('*').order('ordre').order('id');
  if (r.error) { CL.absent = true; CL.liste = []; return; }
  CL.absent = false; CL.liste = r.data || [];
  // prix de base des grilles journalières (SQL 44) : les 90 dernières saisies ; table absente = lot 4 pas installé
  const j = await sb.from('gt_cli_jour').select('*').order('jour', { ascending: false }).limit(90);
  CL.jourAbsent = !!j.error; CL.jour = j.error ? [] : j.data || [];
  if (S.admin) {
    let e = await sb.from('gt_clients_envois').select('id,client_id,frequence,releve_le,lundi,cible,declencheur,statut,destinataires,copies,motif,sujet,message,par_email,cree_le,traite_le').order('id', { ascending: false }).limit(300);
    if (e.error) e = await sb.from('gt_clients_envois').select('id,client_id,releve_le,lundi,cible,declencheur,statut,destinataires,copies,motif,sujet,message,par_email,cree_le,traite_le').order('id', { ascending: false }).limit(300);
    CL.envois = e.error ? [] : e.data || [];
    let r2 = await sb.from('gt_cli_reglages').select('essai_a,heure_jour,maj_le,maj_par_email').eq('id', 1).maybeSingle();
    if (r2.error) r2 = await sb.from('gt_cli_reglages').select('essai_a,maj_le,maj_par_email').eq('id', 1).maybeSingle();
    CL.reglages = r2.error ? { absent: true } : r2.data || null;
  }
}
/* ---------- grilles journalières (lot 4) : prix de base saisi chaque matin ---------- */
const aujourdhui = () => CLI.maintenantParis().jour;
const aDesPrix = x => !!x && !!x.bases && Object.values(x.bases).some(v => typeof v === 'number');
const saisieDu = jour => CL.jour.find(x => x.jour === jour && aDesPrix(x)) || null;
const derniereSaisie = () => CL.jour.find(aDesPrix) || null;
const saisieAvant = jour => CL.jour.find(x => x.jour < jour && aDesPrix(x)) || null;
const heureJour = () => (CL.reglages && CLI.heureValide(CL.reglages.heure_jour) ? CL.reglages.heure_jour : CLI.HEURE_DEFAUT);
const clientsJour = () => CL.liste.filter(c => c.actif && CLI.estJour(c.config));
// bases à saisir chaque matin : celles des grilles journalières actives (GNR par défaut)
const basesJour = () => { const b = new Set([...CLI.BASES_JOUR, ...clientsJour().flatMap(c => CLI.basesDeGrille(c.config))]); return CLI.BASES.map(x => x.k).filter(k => b.has(k)); };
const nomPrix = k => CLI.BASE[k].nom.replace('Barème ', 'Prix ');
/* données d'un document (PDF, Excel, CSV, aperçu) : semaine affichée (hebdo) ou prix du jour, sinon dernière saisie (journalière) */
function donneesDoc(c, g, p) {
  if (CLI.estJour(c.config)) {
    const x = saisieDu(aujourdhui()) || derniereSaisie(); if (!x) return null;
    const prec = saisieAvant(x.jour);
    return { client: c, calcul: CLI.calculer(c.config, null, tvaTP(), x.bases), bases_prec: prec ? CLI.nettoyerBases(prec.bases) : null, lundi: CLI.lundiDe(x.jour), releve_le: '', jour: x.jour, tva: tvaTP() };
  }
  if (!g) return null;
  return { client: c, calcul: CLI.calculer(c.config, ttcDe(g), tvaTP()), bases_prec: p ? CLI.bases(ttcDe(p), tvaTP()) : null, lundi: g.lundi, releve_le: g.releve_le, tva: tvaTP() };
}
const clientSel = () => CL.liste.find(c => c.id === CL.sel) || CL.liste[0] || null;
const ttcDe = g => g ? { gnr: +g.gnr_ttc, gazole: +g.gazole_ttc, fod: +g.fod_ttc } : null;
const listeMails = l => (l || []).map(esc).join(', ');

/* ---------- consultation : une carte par client ; la fiche complète s'ouvre dans une fenêtre ---------- */
const TYPE_GRILLE = { hebdo: 'Grille hebdomadaire', journaliere: 'Grille journalière' };
// « Grille hebdomadaire » / « Grille hebdomadaire · par lots » (SMDEA)
const libelleType = c => (TYPE_GRILLE[(c.config && c.config.frequence) || 'hebdo'] || TYPE_GRILLE.hebdo) + (CLI.estLots(c.config) ? ' · par lots' : '');
function panneauClients() {
  if (CL.absent) return `<div class="panel glass empty"><span class="ic">${ic('users')}</span><h3>Grilles clients à installer</h3><p>Un administrateur exécute le script <b>36_grilles_clients.sql</b> dans Supabase, puis recharge la page.</p></div>`;
  if (!CL.liste.length && !S.admin) return `<div class="panel glass empty"><span class="ic">${ic('users')}</span><h3>Aucune grille personnalisée</h3><p>Les grilles propres à un client apparaîtront ici.</p></div>`;
  return `
    <div class="cl-choix" data-st>${CL.liste.length ? '' : '<p class="muted">Aucune grille personnalisée pour le moment.</p>'}
      ${S.admin ? `<button class="btn ghost sm mag" data-cl="reglages">${ic('gear')}Réglages</button>` : ''}</div>
    ${S.admin ? (clientsJour().length ? `<div id="clJour" data-st>${panneauPrixJour()}</div>` : `<p class="cl-jour-vide muted" data-st>${ic('alert')}<span>La saisie du prix du jour apparaît ici dès qu'un client est en fréquence <b>Journalière</b> (fiche › Modifier › Fréquence).</span></p>`) : ''}
    <div class="cl-cartes" data-st>
      ${S.admin ? `<button type="button" class="cl-carte nouvelle mag" data-cl="nouvelle"><span class="cl-carte-ic">${ic('plus')}</span><b>Nouvelle grille</b><small>Classique ou par lots, hebdomadaire ou journalière</small></button>` : ''}
      ${CL.liste.map(carteClient).join('')}
    </div>`;
}
/* saisie du prix de base du jour (administrateurs) : une fois par jour pour toutes les grilles journalières */
function panneauPrixJour() {
  if (CL.jourAbsent) return `<div class="panel glass cl-jour"><div class="panel-h"><div><h2>Prix du jour</h2><p>Grilles journalières pas encore installées : exécutez le script <b>44_clients_journaliere.sql</b> dans Supabase, puis rechargez la page.</p></div></div></div>`;
  const t = CLI.maintenantParis(), x = saisieDu(t.jour), prec = saisieAvant(t.jour), h = heureJour(), ouvre = CLI.estOuvre(t.jour);
  const requises = basesJour(), partis = CL.envois.filter(e => e.frequence === 'journaliere' && e.releve_le === t.jour && e.cible === 'client' && e.statut === 'envoye').length;
  const chip = !ouvre ? ['wait', 'Pas d\'envoi automatique le week-end']
    : x ? (partis ? ['', `Saisi · ${partis} envoi${partis > 1 ? 's' : ''} parti${partis > 1 ? 's' : ''}`] : ['', t.hm >= h ? 'Saisi · part au prochain passage' : `Saisi · envoi à ${CLI.heureFr(h)}`])
    : t.hm >= h ? ['err', 'Pas saisi : rien n\'est parti'] : ['wait', `À saisir avant ${CLI.heureFr(h)}`];
  const val = k => x && typeof x.bases[k] === 'number' ? CLI.format(x.bases[k], 2).replace(/\s/g, '') : '';
  return `<div class="panel glass cl-jour"><div class="panel-h"><div><h2>Prix du jour · ${esc(CLI.jourFr(t.jour))} <span class="chip ${chip[0]}">${chip[1]}</span></h2>
      <p>Prix de base en euros HT par m³, saisi chaque matin pour ${clientsJour().map(c => esc(c.nom)).join(', ')}. L'envoi automatique part à ${CLI.heureFr(h)} (heure réglable dans Réglages) ; sans saisie, rien ne part et un rappel part 30 minutes avant aux destinataires du Test.</p></div></div>
    <div class="cl-jour-f">${requises.map(k => `<label class="field"><span>${nomPrix(k)}</span>
        <div class="money"><input class="in r" data-jour="${k}" inputmode="decimal" value="${esc(val(k))}" placeholder="1 333,58" aria-label="${nomPrix(k)} du jour, en euros HT par m³"><em>€ HT / m³</em></div>
        <small class="hint">${prec && typeof prec.bases[k] === 'number' ? `Précédent : ${CLI.format(prec.bases[k])} € le ${CLI.dateFr(prec.jour)}` : 'Aucune saisie précédente'}</small></label>`).join('')}
      <div class="cl-jour-act"><button class="btn mag" id="clJourSave">${ic('check')}${x ? 'Corriger le prix du jour' : 'Enregistrer le prix du jour'}</button></div></div>
    <p class="cl-jour-note" id="clJourNote">${x ? `Saisi le ${dateHeure(x.saisi_le).j} à ${dateHeure(x.saisi_le).h} par ${esc(x.saisi_par_email || '')}.${partis ? ' Les tarifs du jour déjà partis ne repartent pas : utilisez Test pour vérifier une correction.' : ''}` : ''}</p></div>`;
}
function lirePrixJour() {
  const b = {};
  $$('#clJour [data-jour]').forEach(i => { const t = i.value.trim(); b[i.dataset.jour] = t === '' ? null : (TP.lireMontant(t) ?? NaN); });
  return b;
}
async function enregistrerPrixJour(btn) {
  const b = lirePrixJour(), note = $('#clJourNote');
  $$('#clJour [data-jour]').forEach(i => i.classList.toggle('bad', Number.isNaN(b[i.dataset.jour])));
  if (Object.values(b).some(v => Number.isNaN(v))) { toast('Prix illisible : nombre en euros, deux décimales au plus (ex. 1333,58)', 'alert'); return; }
  const pbs = CLI.verifierPrixJour(b, basesJour());
  if (pbs.length) { toast(pbs[0], 'alert'); return; }
  // garde-fou : plus de 8 % d'écart avec la saisie précédente -> confirmation (l'envoi partira à l'équipe, « À vérifier »)
  const prec = saisieAvant(aujourdhui()), ecarts = CLI.ecartsBases(b, prec && prec.bases), cle = JSON.stringify(b);
  if (ecarts.length && CL.confirmeJour !== cle) {
    CL.confirmeJour = cle;
    note.innerHTML = `<span style="color:var(--err)"><b>${ecarts.map(({ k, v }) => `${nomPrix(k)} ${v > 0 ? '+' : '−'}${CLI.format(Math.abs(v * 100), 1)} %`).join(', ')} depuis le ${CLI.dateFr(prec.jour)}.</b> Au-delà de ${CLI.format(CLI.VARIATION_MAX * 100, 0)} %, l'envoi automatique part seulement à l'équipe, avec « [À VÉRIFIER] ». Vérifiez le montant, puis cliquez à nouveau pour confirmer.</span>`;
    btn.innerHTML = `${ic('check')}Confirmer ce prix`; return;
  }
  btn.disabled = true;
  const { error } = await sb.rpc('gt_cli_jour_saisir', { p_bases: b });
  btn.disabled = false; CL.confirmeJour = null;
  if (error) { toast(msgErreur(error, 'Prix du jour non enregistré. Vérifiez votre connexion puis réessayez.'), 'alert'); return; }
  await chargerClients(); majPrixJour(); rafraichirFiche(); chargerJournal();
  toast(CLI.maintenantParis().hm >= heureJour() ? 'Prix du jour enregistré : les tarifs partent au prochain passage (15 minutes au plus)' : `Prix du jour enregistré : envoi à ${CLI.heureFr(heureJour())}`);
}
// le panneau se redessine en fondu, sans toucher aux cartes
async function majPrixJour() {
  const z = $('#clJour'); if (!z) return;
  await animOut(z, -4, 140); z.getAnimations().forEach(a => a.cancel());
  z.innerHTML = panneauPrixJour();
  z.animate([{ opacity: 0, transform: `translateY(${RM ? 0 : 6}px)` }, { opacity: 1, transform: 'none' }], { duration: RM ? 120 : 320, easing: EASE });
}
$('#v-tp').addEventListener('input', e => { if (e.target.dataset && e.target.dataset.jour) { e.target.classList.remove('bad'); if (CL.confirmeJour) { CL.confirmeJour = null; $('#clJourNote').textContent = ''; $('#clJourSave').innerHTML = `${ic('check')}Enregistrer le prix du jour`; } } });
$('#v-tp').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.dataset && e.target.dataset.jour) { e.preventDefault(); const b = $('#clJourSave'); if (b && !b.disabled) enregistrerPrixJour(b); } });
function carteClient(c) {
  const [mc, ml] = MODE_CHIP[c.mode] || MODE_CHIP.arret;
  const type = libelleType(c);
  return `<button type="button" class="cl-carte mag" data-cl="fiche" data-id="${c.id}" aria-label="Ouvrir la fiche ${esc(c.nom)}">
    <span class="cl-carte-logo">${c.logo && c.logo.data ? `<img src="${esc(c.logo.data)}" alt="">` : `<span class="cl-carte-ini">${esc((c.nom || '?').trim().slice(0, 2).toUpperCase())}</span>`}</span>
    <b>${esc(c.nom)}</b>
    <small>${type}</small>
    <span class="cl-carte-chips"><span class="chip ${mc}">${ml}</span>${c.actif ? '' : '<span class="chip wait">Inactive</span>'}</span>
  </button>`;
}
/* contenu de la fiche (fenêtre) : en-tête, boutons 2 × 2, prix, conditions, derniers envois */
function ficheClient(c, g, p) {
  const jour = CLI.estJour(c.config), d = donneesDoc(c, g, p);
  const calc = d ? d.calcul : null;
  const avant = jour ? (d && d.bases_prec ? CLI.calculer(c.config, null, tvaTP(), d.bases_prec) : null) : p ? CLI.calculer(c.config, ttcDe(p), tvaTP()) : null;
  const t = CLI.maintenantParis(), duJour = jour && d && d.jour === t.jour, prec = d && d.jour ? saisieAvant(d.jour) : null;
  const intro = jour
    ? (d ? `Prix HT en euros par ${CLI.estLots(c.config) ? 'litre (prix net = prix de base + majoration ou remise)' : 'm³'}, calculés sur le prix de base ${duJour ? 'du jour' : `du ${CLI.jourFr(d.jour)} (prix du jour pas encore saisi)`}${prec ? `, écart avec le ${CLI.dateFr(prec.jour)}` : ''}. Envoi chaque jour ouvré à ${CLI.heureFr(heureJour())}.`
      : `Aucun prix de base saisi : les prix apparaîtront avec la première saisie du prix du jour. Envoi chaque jour ouvré à ${CLI.heureFr(heureJour())}.`)
    : g ? `Prix HT en euros par ${CLI.estLots(c.config) ? 'litre (prix net = barème + majoration ou remise)' : 'm³'}, calculés sur le barème DIREM de la semaine ${g.semaine} (lundi ${TP.dateFr(g.lundi)})${p ? `, écart avec la semaine ${p.semaine}` : ''}.` : 'Aucun barème enregistré : les prix apparaîtront avec la première semaine.';
  const [mc, ml] = MODE_CHIP[c.mode] || MODE_CHIP.arret;
  const envois = CL.envois.filter(e => e.client_id === c.id).slice(0, 6);
  return `
    <div class="mhead cl-fiche-h"><div>${c.logo && c.logo.data ? `<img class="cl-logo" src="${esc(c.logo.data)}" alt="Logo ${esc(c.nom)}">` : ''}
        <span class="label">${libelleType(c)}</span>
        <h2 id="clFicheTitre" style="margin-top:6px">${esc(c.nom)} <span class="chip ${mc}" style="margin-left:8px;vertical-align:4px">${ml}</span>${c.actif ? '' : ' <span class="chip wait">Inactive</span>'}</h2>
        <p>${intro}</p>
        ${S.admin ? `<p class="cl-dest">${ic('send')}<span><b>Client :</b> ${listeMails(c.destinataires) || '<span class="muted">aucun destinataire</span>'}${c.copies.length ? ` · <b>Cci :</b> ${listeMails(c.copies)}` : ''}</span></p>` : ''}</div>
      <button class="icon-btn" data-close aria-label="Fermer la fiche">${ic('x')}</button></div>
    <div class="cl-actions ${S.admin ? '' : 'seul'}">
      <button class="btn ghost mag" data-cl="fichiers" data-id="${c.id}" ${d ? '' : 'disabled'}>${ic('files')}Fichiers</button>
      ${S.admin ? `<button class="btn ghost mag" data-cl="essai" data-id="${c.id}" title="Le même e-mail, seulement à ${esc(essaiA().join(', '))}">${ic('flask')}Test</button>
        <button class="btn ghost mag" data-cl="client" data-id="${c.id}" ${c.destinataires.length ? '' : 'disabled'}>${ic('send')}Envoyer au client</button>
        <button class="btn mag" data-cl="modifier" data-id="${c.id}">${ic('sliders')}Modifier</button>` : ''}</div>
    <div class="cl-secs">${CLI.estLots(c.config) ? tableLots(calc ? calc.lots : c.config.lots.map(l => ({ ...l, bareme_ht_l: null, net_ht_l: null })), avant ? avant.lots : null, g, d && d.jour)
      : (calc ? calc.sections : c.config.sections.map(s => ({ ...s, lignes: s.lignes.map(l => ({ ...l, prix: {} })) }))).map((s, si) => tableSection(s, avant ? avant.sections[si] : null, c.config.sections[si])).join('')}</div>
    ${CLI.mentions(c.config).length ? `<ul class="cl-mentions">${CLI.mentions(c.config).map(m => `<li>${esc(m)}</li>`).join('')}</ul>` : ''}
    ${S.admin ? `<div class="cl-envois"><span class="label">Derniers envois</span>${envois.length ? `<div class="list">${envois.map(ligneEnvoi).join('')}</div>` : `<p class="muted">Aucun envoi pour le moment. ${c.mode === 'arret' ? 'Envoi automatique suspendu.' : jour ? `Le prochain part un jour ouvré à ${CLI.heureFr(heureJour())}, dès que le prix du jour est saisi.` : 'Le prochain part dès la publication du barème DIREM.'}</p>`}</div>` : ''}`;
}
function ouvrirFiche(c) {
  CL.sel = c.id; store.set('gt-cli-sel', c.id);
  const g = tpSel(); $('#clFicheCorps').innerHTML = ficheClient(c, g, tpPrec(g));
  const ov = $('#clFicheOverlay'); if (ov.hidden) ouvrir(ov);
  $('.modal', ov).scrollTop = 0;
}
// après un envoi ou un rechargement : la fiche ouverte se met à jour sans se fermer
function rafraichirFiche() {
  const ov = $('#clFicheOverlay'); if (ov.hidden) return;
  const c = clientSel(); if (!c) { fermer(ov); return; }
  const m = $('.modal', ov), y = m.scrollTop, g = tpSel();
  $('#clFicheCorps').innerHTML = ficheClient(c, g, tpPrec(g)); m.scrollTop = y;
}
function ouvrirFichiers(c) {
  $('#clFichiersTitre').textContent = `Fichiers · ${c.nom}`;
  $$('#clFichiersOverlay [data-cl]').forEach(b => { b.dataset.id = c.id; });
  const g = tpSel(), d = donneesDoc(c, g, tpPrec(g));
  $('#clFichiersSous').textContent = d && d.jour ? `Tarifs du ${CLI.jourFr(d.jour)} (prix de base ${d.jour === aujourdhui() ? 'du jour' : 'de la dernière saisie'})` : g ? `Tarifs de la semaine ${g.semaine} (barème du lundi ${TP.dateFr(g.lundi)})` : '';
  ouvrir($('#clFichiersOverlay'));
}
/* réglages généraux des grilles spécifiques : destinataires du Test */
function ouvrirReglages() {
  const r = CL.reglages || {};
  $('#clRegEssai').value = essaiA().join(', ');
  $('#clRegHeure').value = heureJour();
  $('#clRegNote').innerHTML = r.absent ? 'Réglages pas encore installés : exécutez le script <b>42_clients_reglages.sql</b> dans Supabase. En attendant, le Test part à la liste par défaut.'
    : r.maj_le ? `Modifié le ${dateHeure(r.maj_le).j} par ${esc(r.maj_par_email || '')}.` : '';
  $('#clRegSave').disabled = !!r.absent;
  ouvrir($('#clReglagesOverlay'));
}
async function enregistrerReglages() {
  const liste = CLI.nettoyerListe($('#clRegEssai').value);
  const faux = liste.filter(m => !CLI.estInterne(m));
  if (!liste.length) { toast('Indiquez au moins un destinataire pour le Test', 'alert'); return; }
  if (faux.length) { toast(`Test : adresses @hympyr.fr uniquement (${faux.join(', ')})`, 'alert'); return; }
  if (liste.length > 10) { toast('10 destinataires au plus pour le Test', 'alert'); return; }
  const b = $('#clRegSave'); b.disabled = true;
  const heure = $('#clRegHeure').value;
  if (!CLI.heureValide(heure)) { toast('Heure d\'envoi : un quart d\'heure entre 8 h 30 et 18 h 30', 'alert'); return; }
  // avant le SQL 44, la fonction n'a que p_essai_a
  const args = CL.reglages && 'heure_jour' in CL.reglages ? { p_essai_a: liste, p_heure_jour: heure } : { p_essai_a: liste };
  const { data, error } = await sb.rpc('gt_cli_reglages_enregistrer', args);
  b.disabled = false;
  if (error) { toast(msgErreur(error, 'Réglages non enregistrés. Vérifiez votre connexion puis réessayez.'), 'alert'); return; }
  CL.reglages = Array.isArray(data) ? data[0] : data;
  await fermer($('#clReglagesOverlay'));
  toast('Réglages enregistrés'); rafraichirFiche(); majPrixJour(); chargerJournal();
}
$('#clRegSave').onclick = enregistrerReglages;
function tableSection(s, avant, conf) {
  const prev = {}; if (avant) avant.lignes.forEach(l => { prev[l.id] = l.prix; });
  return `<div class="cl-sec"><h3>${esc(s.titre)}${s.sous_titre ? ` <small>${esc(s.sous_titre)}</small>` : ''}</h3>
    <div class="tp-table"><table class="g tp cl"><thead><tr><th>Quantité livrée</th>${s.colonnes.map(k => `<th class="c"><span class="prodtag ${k.produit}">${esc(k.libelle)}</span></th>`).join('')}</tr></thead>
    <tbody>${s.lignes.map((l, li) => `<tr><td class="pal"><b>${esc(l.palier)}</b></td>${s.colonnes.map(k => {
      const v = l.prix[k.id], a = conf.lignes[li].ajouts ? conf.lignes[li].ajouts[k.id] : null, pv = prev[l.id] ? prev[l.id][k.id] : null;
      return `<td class="ttc prixp" title="${esc(CLI.decrire(k, a))}">${v === null || v === undefined ? `<span class="chip wait">${a === null || a === undefined ? 'Sur demande' : '—'}</span>` : `<span class="pp ${k.produit}">${CLI.format(v)} €</span>${pv !== null && pv !== undefined ? deltaTP(v - pv) : ''}`}<small class="mcx">${esc(CLI.decrire(k, a))}</small></td>`;
    }).join('')}</tr>`).join('')}</tbody></table></div></div>`;
}
/* grille par lots : comme le bordereau SMDEA, avec la ville dans sa colonne (aère la désignation) */
const deltaL = x => { if (x === null || x === undefined) return ''; const v = CLI.arr(x, 5), cls = v > 0 ? 'up' : v < 0 ? 'down' : 'eq';
  return `<span class="delta ${cls}">${v > 0 ? '▲' : v < 0 ? '▼' : '='} ${v === 0 ? '' : CLI.signe(v, 5)}</span>`; };
function tableLots(lots, avant, g, jour = null) {
  const prev = {}; if (avant) avant.forEach(l => { prev[l.id] = l.net_ht_l; });
  return `<div class="cl-sec"><div class="tp-table"><table class="g tp smdea cl-lots">
    <thead><tr><th>Lot</th><th>Désignation</th><th>Ville</th><th class="r">Qté annuelle (L)</th>${jour ? `<th class="r" title="Prix de base HT du ${CLI.dateFr(jour)}">Prix de base HT / l</th>` : `<th class="r" title="Barème DIREM HT${g ? ` du lundi ${TP.dateFr(g.lundi)}` : ''}">Barème HT / l</th>`}<th class="r">Majoration ou remise</th><th class="r">Prix net HT / l</th><th>Délai</th></tr></thead>
    <tbody>${lots.map(l => `<tr>
      <td class="pal">N° ${esc(l.lot)}</td>
      <td class="des">${esc(l.designation)}</td>
      <td class="ville"><b>${esc(l.ville || '')}</b></td>
      <td class="r">${CLI.format(l.qmin, 0)} à ${CLI.format(l.qmax, 0)}</td>
      <td class="r">${l.bareme_ht_l === null || l.bareme_ht_l === undefined ? '—' : CLI.format(l.bareme_ht_l, 5) + ' €'}</td>
      <td class="r ${+l.ajust < 0 ? 'neg' : 'pos'}">${CLI.signe(+l.ajust, 3)} €</td>
      <td class="r ttc prixp">${l.net_ht_l === null || l.net_ht_l === undefined ? '—' : `<span class="pp ${esc(l.produit)}">${CLI.format(l.net_ht_l, 5)} €</span>${prev[l.id] !== undefined && prev[l.id] !== null ? deltaL(l.net_ht_l - prev[l.id]) : ''}`}</td>
      <td>${esc(l.delai || '')}</td></tr>`).join('')}</tbody></table></div></div>`;
}
function ligneEnvoi(e) {
  const quand = dateHeure(e.traite_le || e.cree_le);
  const cible = e.cible === 'test' ? 'Test' : e.cible === 'equipe' ? 'À vérifier (bloqué)' : 'Client';
  const st = e.statut === 'envoye' ? ['', 'Envoyé'] : e.statut === 'echec' ? ['err', 'Échec'] : ['wait', 'En cours'];
  return `<div class="tile row cl-env"><div><b>${cible} · ${e.frequence === 'journaliere' ? `tarifs du ${CLI.jourFr(e.releve_le)}` : `semaine du ${TP.dateFr(e.lundi)}`}</b>
    <small>${quand.j} à ${quand.h} · ${e.declencheur === 'auto' ? 'automatique' : 'depuis l\'outil' + (e.par_email ? ' par ' + esc(e.par_email) : '')} · à ${listeMails(e.destinataires)}${e.copies && e.copies.length ? ` (copie ${listeMails(e.copies)})` : ''}${e.message ? `<br><span style="color:var(--err)">${esc(e.message)}</span>` : ''}</small></div>
    <span class="chip ${st[0]}">${st[1]}</span></div>`;
}
/* ---------- PDF (navigateur) : mêmes polices et logo que les autres PDF ---------- */
async function pdfClient(c, g, p) {
  const O = GT_PDF.outils; await O.charger();
  const polices = await Promise.all(['Poppins-Regular.ttf', 'Poppins-SemiBold.ttf', 'Poppins-Bold.ttf'].map(O.police));
  const logo = await O.logo(new URL('assets/hympyr-energies-fonce.svg', location.href).href);
  const d = donneesDoc(c, g, p);
  const doc = GT_CLI_PDF.dessiner(window.jspdf.jsPDF, d, { polices, logo });
  return { blob: doc.output('blob'), nom: CLI.nomFichier(c, d.lundi, d.jour) };
}

/* fichier Excel : même contenu que la pièce jointe de l'e-mail (js/cli-xlsx.js), fflate chargé à la demande */
const FFLATE = 'https://cdn.jsdelivr.net/npm/fflate@0.8.2/umd/index.js';
const chargerFflate = () => new Promise((ok, ko) => { if (window.fflate) return ok(); const s = document.createElement('script'); s.src = FFLATE; s.onload = ok; s.onerror = () => ko(new Error('fflate')); document.head.appendChild(s); });
async function xlsxClient(c, g, p) {
  await chargerFflate();
  const d = donneesDoc(c, g, p);
  const octets = GT_CLI_XLSX.construire(window.fflate, d);
  return { blob: new Blob([octets], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), nom: GT_CLI_XLSX.nomFichierXlsx(c, d.lundi, d.jour) };
}
/* fichier CSV : une ligne par prix (point-virgule, virgule décimale), même contenu que la pièce jointe */
function csvClient(c, g, p) {
  const d = donneesDoc(c, g, p);
  const t = GT_CLI_XLSX.construireCsv(d);
  return { blob: new Blob([t], { type: 'text/csv;charset=utf-8' }), nom: GT_CLI_XLSX.nomFichierCsv(c, d.lundi, d.jour) };
}

/* logo client : image choisie (PNG, JPG ou SVG) -> PNG de 120 px de haut au plus, fond transparent conservé */
function lireLogo(fichier) {
  return new Promise((ok, ko) => {
    if (!/^image\/(png|jpeg|svg\+xml|webp)$/.test(fichier.type)) return ko(new Error('Format accepté : PNG, JPG, SVG ou WebP.'));
    if (fichier.size > 5e6) return ko(new Error('Image trop lourde (5 Mo au plus).'));
    const url = URL.createObjectURL(fichier), img = new Image();
    img.onload = () => {
      const w0 = img.naturalWidth || 600, h0 = img.naturalHeight || 200;
      const h = Math.min(120, h0), w = Math.round(w0 * h / h0);
      if (w / h > 12 || h / w > 3) { URL.revokeObjectURL(url); return ko(new Error('Logo trop étiré : choisissez une image plus proche d\'un bandeau horizontal.')); }
      const cv = document.createElement('canvas'); cv.width = Math.min(w, 1200); cv.height = Math.round(cv.width * h / w);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(url);
      const data = cv.toDataURL('image/png');
      if (data.length > 280000) return ko(new Error('Logo trop détaillé : choisissez une image plus simple.'));
      ok({ data, r: +(cv.width / cv.height).toFixed(4) });
    };
    img.onerror = () => { URL.revokeObjectURL(url); ko(new Error('Image illisible.')); };
    img.src = url;
  });
}

/* ---------- envois depuis l'outil ---------- */
async function envoyerClient(c, action, btn) {
  btn.disabled = true; const html = btn.innerHTML; btn.innerHTML = `${ic('send')}Envoi…`;
  let res = { ok: false, message: 'Envoi impossible. Vérifiez votre connexion puis réessayez.' };
  try {
    const { data: { session } } = await sb.auth.getSession();
    const r = await fetch(SB_URL + '/functions/v1/gt-clients-envoi', {
      method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SB_KEY, Authorization: 'Bearer ' + (session && session.access_token) },
      body: JSON.stringify({ client_id: c.id, action })
    });
    res = await r.json().catch(() => ({ ok: false, message: r.status === 404 ? 'Envoi pas encore installé (fonction gt-clients-envoi absente).' : `Erreur ${r.status}.` }));
  } catch (e) { /* message par défaut */ }
  btn.disabled = false; btn.innerHTML = html;
  if (res.ok) toast(action === 'essai' ? `Test envoyé à ${res.a.join(', ')}` : `Tarifs envoyés à ${c.nom} (${res.a.length} destinataire${res.a.length > 1 ? 's' : ''})`, 'send');
  else toast(res.message || 'L\'e-mail n\'est pas parti', 'alert');
  await chargerClients(); if (!ST.edit && !CL.edit && ST.vue === 'clients') majCorps();
  rafraichirFiche();
  return res.ok;
}
function demanderEnvoiClient(c) {
  const g = tpCourante(), jour = CLI.estJour(c.config);
  if (jour && !saisieDu(aujourdhui())) { toast(`Saisissez d'abord le prix du jour (${CLI.jourFr(aujourdhui())})`, 'alert'); return; }
  $('#clEnvTexte').innerHTML = `${jour ? `Tarifs du ${CLI.jourFr(aujourdhui())}, calculés sur le prix de base saisi ce matin.` : `Tarifs de la semaine en cours${g ? ` (barème du lundi ${TP.dateFr(g.lundi)})` : ''}, calculés sur le dernier barème DIREM signalé à l'équipe.`}<br><b>À :</b> ${listeMails(c.destinataires)}${c.copies.length ? `<br><b>Cci :</b> ${listeMails(c.copies)}` : ''}`;
  $('#clEnvTitre').textContent = `Envoyer ses tarifs à ${c.nom} ?`;
  $('#clEnvOk').dataset.id = c.id;
  ouvrir($('#clEnvoiOverlay'));
}

/* =====================================================================
   MODIFICATION D'UNE GRILLE CLIENT (mode de calcul par grille)
   ===================================================================== */
const montantTxt = v => v === null || v === undefined ? '' : CLI.format(v, 2).replace(/\s/g, '');
const LOT_VIDE = n => ({ id: 'l' + n, lot: n, produit: 'gazole', base: 'PGOD', designation: 'Fourniture de gazole livré dans la cuve', ville: '', qmin: 0, qmax: 0, ajust: 0, delai: '24h à 48h' });
const lotTxt = l => ({ ...l, lot: String(l.lot), qmin: String(l.qmin), qmax: String(l.qmax), ajust: CLI.format(+l.ajust, 3).replace(/\s/g, ''), ville: l.ville || '', delai: l.delai || '' });
function ouvrirEditionClient(c, type = 'classique') {
  if (!S.admin) return;
  const base = c || { id: null, nom: '', mode: 'arret', actif: true, destinataires: [], copies: [...CLI.COPIES_DEFAUT],
    config: type === 'lots' ? { type: 'lots', titre: '', mentions: [], lots: [LOT_VIDE(1)] }
      : { type: 'classique', titre: '', mentions: [], sections: [{ id: 's1', titre: 'Chantiers', sous_titre: '', colonnes: [{ id: 'k1', libelle: 'GNR', base: 'PGNRD', produit: 'gnr' }], lignes: [{ id: 'l1', palier: '< 500 L', ajouts: { k1: 0 } }] }] } };
  const lots = CLI.estLots(base.config);
  CL.edit = {
    id: base.id, nom: base.nom, mode: base.mode, actif: base.actif, titre: base.config.titre || '', frequence: CLI.frequence(base.config),
    type: lots ? 'lots' : 'classique', lots: lots ? (base.config.lots || []).map(lotTxt) : [],
    adblue_prix: base.config.adblue && base.config.adblue.prix !== null && base.config.adblue.prix !== undefined ? String(base.config.adblue.prix).replace('.', ',') : '',
    adblue_cond: (base.config.adblue && base.config.adblue.condition) || '',
    destinataires: base.destinataires.join(', '), copies: base.copies.join(', '), mentions: (base.config.mentions || []).join('\n'),
    sections: clone(base.config.sections || []).map(s => ({ ...s, lignes: s.lignes.map(l => ({ ...l, ajouts: Object.fromEntries(s.colonnes.map(k => [k.id, montantTxt(l.ajouts ? l.ajouts[k.id] : null)])) })) })),
    logo: base.logo && base.logo.data ? { data: base.logo.data, r: +base.logo.r } : null, logo_change: false,
    formats: CLI.formats(base.config), afficher_base: base.config.afficher_base === true,
    mail_objet: MAILCLI.modele(base.config).objet, mail_corps: MAILCLI.modele(base.config).corps,
    origine: ''
  };
  // référence pour « modifications non enregistrées » : même transformation que l'enregistrement
  if (c) CL.edit.origine = JSON.stringify(versClient(CL.edit));
  transitionTP();
}
/* forme envoyée à la base (et comparée pour savoir s'il y a des modifications) */
const entier = t => /^\d{1,9}$/.test(String(t).replace(/[\s  ]/g, '')) ? parseInt(String(t).replace(/[\s  ]/g, ''), 10) : NaN;
function versClient(ed) {
  const lots = ed.lots.map(l => ({ id: l.id, lot: entier(l.lot), produit: l.produit, base: l.base, designation: String(l.designation || '').trim(), ville: String(l.ville || '').trim(),
    qmin: entier(l.qmin), qmax: entier(l.qmax), ajust: TP.lireMontant(String(l.ajust || '0'), 3) ?? NaN, delai: String(l.delai || '').trim() }));
  const sections = ed.sections.map(s => ({ id: s.id, titre: s.titre.trim(), sous_titre: (s.sous_titre || '').trim(), colonnes: s.colonnes.map(k => ({ id: k.id, libelle: k.libelle.trim(), base: k.base, produit: k.produit })),
    lignes: s.lignes.map(l => ({ id: l.id, palier: l.palier.trim(), ajouts: Object.fromEntries(s.colonnes.map(k => { const t = String(l.ajouts[k.id] ?? '').trim(); return [k.id, t === '' ? null : (TP.lireMontant(t) ?? NaN)]; })) })) }));
  const ap = String(ed.adblue_prix || '').trim();
  const adblue = { prix: ap === '' ? null : (TP.lireMontant(ap, 3) ?? NaN), condition: String(ed.adblue_cond || '').trim() };
  return { nom: ed.nom.trim(), mode: ed.mode, actif: ed.actif, destinataires: CLI.nettoyerListe(ed.destinataires), copies: CLI.nettoyerListe(ed.copies),
    config: { type: ed.type, frequence: ed.frequence, titre: ed.titre.trim() || null, ...(ed.type === 'lots' ? { lots } : { sections }), mentions: ed.mentions.split('\n').map(m => m.trim()).filter(Boolean), adblue, formats: CLI.FORMATS.map(f => f.k).filter(k => ed.formats.includes(k)), afficher_base: !!ed.afficher_base, mail: versMail(ed) } };
}
/* texte de l'e-mail : vide en base quand il est identique au modèle par défaut (il suit alors les évolutions du modèle) */
function versMail(ed) {
  const objet = String(ed.mail_objet || '').replace(/\s+/g, ' ').trim(), corps = String(ed.mail_corps || '').replace(/\r\n?/g, '\n').trim();
  const def = MAILCLI.modeleDefaut({ frequence: ed.frequence });
  return { objet: objet === def.objet ? '' : objet, corps: corps === def.corps ? '' : corps };
}
function problemes(x) {
  const pbs = [...CLI.verifier(x), ...MAILCLI.verifier(x.config.mail)];
  (x.config.lots || []).forEach(l => { if (Number.isNaN(l.ajust)) pbs.unshift(`Lot ${l.lot || '?'} : majoration ou remise illisible (ex. -0,010).`); if (Number.isNaN(l.qmin) || Number.isNaN(l.qmax)) pbs.unshift(`Lot ${l.lot || '?'} : quantités en litres, nombres entiers.`); });
  (x.config.sections || []).forEach((s, i) => s.lignes.forEach(l => s.colonnes.forEach(k => { if (Number.isNaN(l.ajouts[k.id])) pbs.push(`Section ${i + 1}, ${l.palier || 'palier'} : montant illisible (ex. -15 ou 20,5).`); })));
  return [...new Set(pbs)];
}
const optBasesCl = sel => CLI.BASES.map(b => `<option value="${b.k}" ${b.k === sel ? 'selected' : ''}>${b.k} · ${b.nom.replace('Barème ', '')}</option>`).join('');
const optProduitsCl = sel => CLI.PRODUITS.map(p => `<option value="${p.k}" ${p.k === sel ? 'selected' : ''}>${p.nom}</option>`).join('');
function renderEditionClient(box) {
  const ed = CL.edit;
  box.innerHTML = `
    <div class="head glass" data-st>
      <div class="txt"><span class="label">${ed.id ? 'Modifier la grille client' : 'Nouvelle grille client'}</span>
        <h1 style="margin-top:8px">${esc(ed.nom || 'Nouveau client')}</h1>
        <p id="clEdIntro">${introEdition(ed)}</p></div>
      ${ed.id ? `<div class="btn-row"><button class="btn ghost sm mag danger" data-cl="supprimer">${ic('trash')}Supprimer la grille</button></div>` : ''}
    </div>
    <div class="panel glass" data-st>
      <div class="panel-h"><div><h2>Client et envoi</h2><p>Un e-mail par client, depuis appro@hympyr.fr, avec la grille dans les formats choisis (PDF, Excel, CSV). Les collaborateurs (@hympyr.fr) sont toujours en copie cachée (Cci) : le client ne voit pas leurs adresses.</p></div></div>
      <div class="fields cl-fields">
        <label class="field"><span>Nom du client</span><input class="in" data-cf="nom" value="${esc(ed.nom)}" maxlength="80"></label>
        <label class="field"><span>Titre du PDF <em class="opt">facultatif</em></span><input class="in" data-cf="titre" value="${esc(ed.titre)}" maxlength="80" placeholder="Tarifs ${esc(ed.nom || 'du client')}"></label>
        <label class="field wide"><span>Destinataires chez le client <em class="opt">séparés par des virgules</em></span><input class="in" data-cf="destinataires" value="${esc(ed.destinataires)}" inputmode="email"></label>
        <label class="field wide"><span>Copies cachées (Cci) <em class="opt">collaborateurs @hympyr.fr</em></span><input class="in" data-cf="copies" value="${esc(ed.copies)}" inputmode="email"></label>
        <div class="field wide"><span>Logo du client <em class="opt">facultatif · PNG, JPG ou SVG · affiché sur le PDF et l'Excel</em></span>
          <div class="cl-logo-ed"><div class="cl-logo-apercu" id="clLogoApercu">${logoApercu(ed)}</div>
            <label class="btn ghost sm mag">${ic('plus')}Choisir une image<input type="file" id="clLogoFichier" accept="image/png,image/jpeg,image/svg+xml,image/webp" hidden></label>
            <button class="btn ghost sm mag" data-cle="logo-retirer" ${ed.logo ? '' : 'disabled'}>${ic('trash')}Retirer</button></div></div>
        <label class="field"><span>Prix AdBlue vrac <em class="opt">vide = non affiché</em></span><div class="money"><input class="in r" data-cf="adblue_prix" value="${esc(ed.adblue_prix)}" inputmode="decimal" placeholder="0,470"><em>€ HT / L</em></div></label>
        <label class="field"><span>Condition AdBlue <em class="opt">facultatif</em></span><input class="in" data-cf="adblue_cond" value="${esc(ed.adblue_cond)}" maxlength="60" placeholder="à partir de 600 litres"></label>
        <div class="field"><span>Fichiers joints à l'e-mail <em class="opt">au moins un</em></span>
          <div class="cl-formats" role="group" aria-label="Fichiers joints">${CLI.FORMATS.map(f => `<button type="button" class="cl-format" data-cle="format" data-f="${f.k}" aria-pressed="${ed.formats.includes(f.k)}">${ic('check')}${f.nom}</button>`).join('')}</div></div>
        <div class="field"><span>Fréquence des tarifs</span><div class="seg glass glide" id="clFreq" aria-label="Fréquence des tarifs"></div><small class="hint" id="clFreqAide"></small></div>
        <div class="field" id="clBaseF" hidden><span>Prix de base dans les documents client</span>
          <div class="cl-formats"><button type="button" class="cl-format" data-cle="afficher-base" aria-pressed="${!!ed.afficher_base}">${ic('check')}Afficher le prix de base</button></div>
          <small class="hint">Décoché : le client ne voit que les prix finaux. À cocher seulement si son contrat est rédigé en « prix de base ± X € ».</small></div>
        <div class="field"><span>Envoi automatique</span><div class="seg glass glide" id="clMode" aria-label="Mode d'envoi"></div><small class="hint" id="clModeAide"></small></div>
        <label class="field wide"><span>Conditions en bas de grille <em class="opt">une par ligne</em></span><textarea class="in" data-cf="mentions" rows="3">${esc(ed.mentions)}</textarea></label>
      </div>
    </div>
    <div class="panel glass" data-st>
      <div class="panel-h"><div><h2>E-mail au client</h2><p>Les balises se remplacent à chaque envoi : les dates suivent la semaine du barème. <b>{grille}</b> marque l'emplacement des barèmes, des prix et des conditions. Ligne vide = nouveau paragraphe, **texte** = gras.</p></div>
        <div class="btn-row"><button class="btn ghost sm mag" data-cle="mail-defaut">${ic('undo')}Texte par défaut</button></div></div>
      <div class="cl-mail">
        <div class="cl-mail-ed">
          <label class="field"><span>Objet</span><input class="in" data-cf="mail_objet" value="${esc(ed.mail_objet)}" maxlength="${MAILCLI.LIMITES.objet}"></label>
          <div class="cl-balises" aria-label="Insérer une balise">${MAILCLI.BALISES.map(b => `<button type="button" class="chip cl-balise" data-cle="balise" data-balise="${b.k}" title="${esc(b.aide)}">{${b.k}}</button>`).join('')}</div>
          <label class="field"><span>Texte</span><textarea class="in cl-mail-corps" data-cf="mail_corps" rows="14" maxlength="${MAILCLI.LIMITES.corps}">${esc(ed.mail_corps)}</textarea></label></div>
        <div class="cl-mail-apercu"><span class="label" id="clMailLib">Aperçu · semaine affichée</span><div class="cl-mail-objet" id="clMailObjet"></div><div class="cl-mail-html" id="clMailApercu"></div></div>
      </div>
    </div>
    <div class="tp-ed" id="clSecs">${ed.type === 'lots' ? editeurLots(ed) : ed.sections.map((s, si) => editeurSection(s, si)).join('') + boutonSection(ed)}</div>
    <div class="calc-bar glass" id="clEdBar"><span id="clEdTxt"></span>
      <div class="btn-row"><button class="btn ghost sm mag" data-cl="ed-annuler">Annuler</button><button class="btn sm mag" id="clEdSave">Enregistrer</button></div></div>`;
  seg($('#clMode'), CLI.MODES.map(m => [m.k, m.nom]), ed.mode, k => { ed.mode = k; majEditionClient(); });
  seg($('#clFreq'), CLI.FREQUENCES.map(f => [f.k, f.nom]), ed.frequence, changerFrequence);
  $('#clEdSave').onclick = enregistrerClient;
  majEditionClient();
}
/* texte d'en-tête de l'éditeur, selon le type et la fréquence */
function introEdition(ed) {
  const jour = ed.frequence === 'journaliere', base = jour ? 'prix de base du jour' : 'barème DIREM', rythme = jour ? 'chaque jour ouvré, avec le prix saisi le matin' : 'chaque semaine';
  return ed.type === 'lots' ? `Grille par lots : chaque lot = ${base} HT par litre de sa base (gazole, GNR ou fioul) + la majoration ou remise en euros par litre (3 décimales, négative pour une remise). Les prix se recalculent ${rythme}.`
    : `Chaque case = base de sa colonne (${base} GNR, gazole ou fioul, HT par m³) + le montant ajouté en euros par m³ (négatif pour une remise). Une case vide affiche « Sur demande ». Les prix se recalculent ${rythme}.`;
}
/* changer de fréquence : le texte de l'e-mail suit le modèle de la nouvelle fréquence s'il n'a pas été personnalisé */
function changerFrequence(k) {
  const ed = CL.edit, avant = MAILCLI.modeleDefaut({ frequence: ed.frequence }), apres = MAILCLI.modeleDefaut({ frequence: k });
  ed.frequence = k;
  if (ed.mail_objet.trim() === avant.objet) { ed.mail_objet = apres.objet; $('[data-cf="mail_objet"]').value = apres.objet; }
  if (ed.mail_corps.replace(/\r\n?/g, '\n').trim() === avant.corps) { ed.mail_corps = apres.corps; $('[data-cf="mail_corps"]').value = apres.corps; }
  const p = $('#clEdIntro'); if (p) p.textContent = introEdition(ed);
  majEditionClient();
}
const boutonSection = ed => `<button class="btn ghost mag tp-ajout" data-cle="ajout-s" ${ed.sections.length >= CLI.LIMITES.sections ? 'disabled' : ''}>${ic('plus')}Ajouter une section</button>`;
/* éditeur d'une grille par lots : une carte par lot sur deux lignes alignées d'un lot à l'autre
   (aucun défilement horizontal) ; la ville a son propre champ */
function editeurLots(ed) {
  const champ = (l, f, lib, attrs = '', cls = '') => `<label class="lot-f"><span>${lib}</span><input class="in xs ${cls}" data-lot-f="${f}" value="${esc(l[f])}" ${attrs}></label>`;
  return `<div class="panel glass cl-lots-ed" data-st><div class="panel-h"><div><h2>Lots</h2><p>La désignation reste courte : la ville a sa propre colonne dans le PDF, l'Excel et l'e-mail. Prix net HT par litre = barème de la base + majoration ou remise.</p></div></div>
    <div class="lots-ed">${ed.lots.map((l, i) => `<div class="lot-ed" data-lot="${i}">
      <div class="lot-l1">
        ${champ(l, 'lot', 'Lot', 'inputmode="numeric" maxlength="3"')}
        <label class="lot-f"><span>Produit</span><select class="in xs prodsel ${esc(l.produit)}" data-lot-f="produit">${optProduitsCl(l.produit)}</select></label>
        <label class="lot-f"><span>Base</span><select class="in xs" data-lot-f="base">${optBasesCl(l.base)}</select></label>
        ${champ(l, 'designation', 'Désignation', 'maxlength="200"')}
      </div>
      <div class="lot-l2">
        ${champ(l, 'ville', 'Ville', 'maxlength="60" placeholder="Ville"')}
        ${champ(l, 'qmin', 'Qté min. (L)', 'inputmode="numeric"', 'r')}
        ${champ(l, 'qmax', 'Qté max. (L)', 'inputmode="numeric"', 'r')}
        <label class="lot-f"><span>Majoration ou remise</span><div class="money"><input class="in xs r aj" data-lot-f="ajust" inputmode="decimal" value="${esc(l.ajust)}"><em>€ / l</em></div></label>
        ${champ(l, 'delai', 'Délai', 'maxlength="40"')}
        <div class="lot-f lot-res"><span>Prix net HT / l</span><b class="res"></b></div>
      </div>
      <button class="icon-btn sm mag danger lot-x" data-cle="suppr-lot" aria-label="Supprimer le lot ${esc(l.lot)}" title="Supprimer le lot" ${ed.lots.length === 1 ? 'disabled' : ''}>${ic('x')}</button>
    </div>`).join('')}</div>
    <div class="tp-card-f" style="padding:16px 0 0"><button type="button" class="lien" data-cle="ajout-lot" ${ed.lots.length >= CLI.LIMITES.lots ? 'disabled' : ''}>${ic('plus')}Ajouter un lot</button></div></div>`;
}
function editeurSection(s, si) {
  const ed = CL.edit;
  return `<article class="tp-card glass cl-card" data-s="${si}" data-st>
    <div class="tp-card-h"><input class="in nom" data-sf="titre" value="${esc(s.titre)}" maxlength="80" placeholder="Titre de la section (ex. Chantiers BAB)" aria-label="Titre de la section">
      <input class="in" data-sf="sous_titre" value="${esc(s.sous_titre || '')}" maxlength="90" placeholder="Précision (facultatif)" aria-label="Précision" style="flex:1;min-width:0">
      <div class="btn-row">
        <button class="icon-btn sm mag" data-cle="haut" aria-label="Monter" title="Monter" ${si === 0 ? 'disabled' : ''}>${ic('up')}</button>
        <button class="icon-btn sm mag" data-cle="bas" aria-label="Descendre" title="Descendre" ${si === ed.sections.length - 1 ? 'disabled' : ''}>${ic('dn')}</button>
        <button class="icon-btn sm mag danger" data-cle="suppr-s" aria-label="Supprimer la section" title="Supprimer la section" ${ed.sections.length === 1 ? 'disabled' : ''}>${ic('trash')}</button></div></div>
    <div class="cl-grid" style="--n:${s.colonnes.length}">
      <div class="cl-hd"><span class="label">Colonnes produit</span></div>
      ${s.colonnes.map((k, ki) => `<div class="cl-col" data-k="${ki}">
        <input class="in xs" data-kf="libelle" value="${esc(k.libelle)}" maxlength="30" aria-label="Libellé de la colonne" placeholder="Libellé">
        <div class="cl-col2"><select class="in xs" data-kf="base" aria-label="Base de calcul">${optBasesCl(k.base)}</select>
          <select class="in xs prodsel ${esc(k.produit)}" data-kf="produit" aria-label="Produit (couleur du prix)">${optProduitsCl(k.produit)}</select>
          <button class="icon-btn sm mag danger" data-cle="suppr-k" aria-label="Supprimer la colonne" title="Supprimer la colonne" ${s.colonnes.length === 1 ? 'disabled' : ''}>${ic('x')}</button></div></div>`).join('')}
      <div></div>
      ${s.lignes.map((l, li) => `<div class="cl-pal" data-l="${li}"><input class="in xs" data-lf="palier" value="${esc(l.palier)}" maxlength="40" placeholder="Palier (ex. < 500 L)" aria-label="Palier"></div>
        ${s.colonnes.map((k, ki) => `<div class="cl-cell" data-l="${li}" data-k="${ki}"><div class="money"><input class="in xs r aj" data-af="${esc(k.id)}" inputmode="decimal" value="${esc(l.ajouts[k.id] ?? '')}" placeholder="vide = sur demande" aria-label="Montant ajouté, ${esc(k.libelle)}, ${esc(l.palier)}"><em>€ / m³</em></div><span class="res"></span></div>`).join('')}
        <div class="cl-x" data-l="${li}"><button class="icon-btn sm mag danger" data-cle="suppr-l" aria-label="Supprimer le palier" title="Supprimer le palier" ${s.lignes.length === 1 ? 'disabled' : ''}>${ic('x')}</button></div>`).join('')}
    </div>
    <div class="tp-card-f"><button type="button" class="lien" data-cle="ajout-l" ${s.lignes.length >= CLI.LIMITES.lignes ? 'disabled' : ''}>${ic('plus')}Ajouter un palier</button>
      <button type="button" class="lien" data-cle="ajout-k" style="margin-left:18px" ${s.colonnes.length >= CLI.LIMITES.colonnes ? 'disabled' : ''}>${ic('plus')}Ajouter une colonne produit</button></div>
  </article>`;
}
function majEditionClient() {
  const ed = CL.edit, x = versClient(ed), g = tpCourante(), ttc = ttcDe(g), jour = ed.frequence === 'journaliere';
  const m = CLI.MODES.find(z => z.k === ed.mode);
  { const f = $('#clBaseF'); if (f) f.hidden = !(jour && ed.type !== 'lots'); }
  $('#clFreqAide').textContent = CLI.FREQUENCES.find(f => f.k === ed.frequence).aide + (jour ? ` Envoi à ${CLI.heureFr(heureJour())} (Réglages).` : '');
  $('#clModeAide').textContent = (jour ? m.aide.replace('Après chaque barème', `Chaque jour ouvré à ${CLI.heureFr(heureJour())}, une fois le prix du jour saisi`) : m.aide) + (ed.mode === 'auto' ? (jour ? ' Si les tarifs du jour ne sont pas encore partis et que l\'heure d\'envoi est passée, ils partent au prochain passage (15 minutes au plus).' : ' Si les tarifs de la semaine en cours ne sont pas encore partis chez le client, ils partent au prochain passage (15 minutes au plus).') : '');
  // résultats : prix du jour (ou dernière saisie) pour une grille journalière, barème de la semaine sinon
  const sj = jour ? (saisieDu(aujourdhui()) || derniereSaisie()) : null;
  const b = jour ? (sj ? CLI.nettoyerBases(sj.bases) : null) : ttc ? CLI.bases(ttc, tvaTP()) : null, bl = b ? CLI.basesLitre(b) : null;
  const ref = jour ? (sj ? CLI.dateFr(sj.jour).slice(0, 5) : '') : g ? 'S' + g.semaine : '';
  $$('.lot-ed[data-lot]').forEach(tr => {
    const l = x.config.lots[+tr.dataset.lot], res = $('.res', tr);
    $('.aj', tr).classList.toggle('bad', Number.isNaN(l.ajust));
    res.textContent = !bl || Number.isNaN(l.ajust) || bl[l.base] === null ? '—' : `${CLI.format(CLI.arr(bl[l.base] + l.ajust, 5), 5)} € · ${ref}`;
  });
  $$('.cl-card').forEach(card => {
    const s = x.config.sections[+card.dataset.s];
    $$('.cl-cell', card).forEach(cell => {
      const l = s.lignes[+cell.dataset.l], k = s.colonnes[+cell.dataset.k], a = l.ajouts[k.id], res = $('.res', cell);
      $('.aj', cell).classList.toggle('bad', Number.isNaN(a));
      res.textContent = a === null ? 'Sur demande' : !b || Number.isNaN(a) || b[k.base] === null ? '—' : `${CLI.format(CLI.arr(b[k.base] + a, 2))} € · ${ref}`;
    });
  });
  majApercuMail(x, g);
  const pbs = problemes(x), chg = JSON.stringify(x) !== ed.origine || ed.logo_change;
  $('#clEdTxt').innerHTML = pbs.length ? `<span style="color:var(--err)">${esc(pbs[0])}</span>` : chg ? 'Modifications non enregistrées' : 'Aucune modification';
  $('#clEdSave').disabled = !!pbs.length || !chg;
}
/* aperçu de l'e-mail : le même code que l'envoi (js/cli-mail.js), sur le barème de la semaine affichée */
function majApercuMail(x, g) {
  const box = $('#clMailApercu'); if (!box) return;
  $('#clMailLib').textContent = CLI.estJour(x.config) ? 'Aperçu · prix du jour' : 'Aperçu · semaine affichée';
  if (MAILCLI.verifier(x.config.mail).length) { box.classList.add('pale'); return; }
  box.classList.remove('pale');
  const lundi = g ? g.lundi : (d => { d.setDate(d.getDate() - (d.getDay() + 6) % 7); return d.toISOString().slice(0, 10); })(new Date());
  const p = g ? tpPrec(g) : null;
  let m;
  try {
    if (CLI.estJour(x.config)) {
      // aperçu journalier : prix du jour, sinon dernière saisie, sinon aujourd'hui sans prix
      const sj = saisieDu(aujourdhui()) || derniereSaisie(), j = sj ? sj.jour : aujourdhui(), prec = saisieAvant(j);
      m = MAILCLI.composer(CLI, { client: { nom: x.nom || 'Client', config: x.config }, calcul: CLI.calculer(x.config, null, tvaTP(), sj ? sj.bases : {}),
        bases_prec: prec ? CLI.nettoyerBases(prec.bases) : null, lundi: CLI.lundiDe(j), releve_le: '', jour: j, cible: 'client' });
    } else m = MAILCLI.composer(CLI, { client: { nom: x.nom || 'Client', config: x.config }, calcul: CLI.calculer(x.config, ttcDe(g) || {}, tvaTP()),
      bases_prec: p ? CLI.bases(ttcDe(p), tvaTP()) : null, lundi, releve_le: g && g.releve_le ? g.releve_le : '', cible: 'client' });
  } catch (err) { console.error(err); return; }
  $('#clMailObjet').textContent = m.sujet;
  box.innerHTML = m.html;
}
async function enregistrerClient() {
  const ed = CL.edit, x = versClient(ed); if (problemes(x).length) { majEditionClient(); return; }
  const btn = $('#clEdSave'); btn.disabled = true; btn.textContent = 'Enregistrement';
  const { data, error } = await sb.rpc('gt_cli_enregistrer', { p_id: ed.id, p_client: x });
  btn.disabled = false; btn.textContent = 'Enregistrer';
  if (error || !data) { toast(msgErreur(error, 'Enregistrement impossible. Vérifiez votre connexion puis réessayez.'), 'alert'); return; }
  const c = Array.isArray(data) ? data[0] : data;
  if (ed.logo_change) {
    const r = await sb.rpc('gt_cli_logo', { p_id: c.id, p_logo: ed.logo });
    if (r.error) toast(msgErreur(r.error, 'Grille enregistrée, mais le logo n\'a pas pu l\'être. Réessayez depuis Modifier.'), 'alert');
  }
  CL.sel = c.id; store.set('gt-cli-sel', c.id); CL.edit = null;
  await chargerClients(); ST.vue = 'clients'; store.set('gt-tp-vue', 'clients');
  await transitionTP();
  toast(ed.id ? 'Grille client enregistrée' : 'Grille client créée');
  chargerJournal();
}
async function supprimerClient(btn) {
  const id = CL.edit && CL.edit.id; if (!id) return;
  btn.disabled = true;
  const { error } = await sb.rpc('gt_cli_supprimer', { p_id: id });
  btn.disabled = false;
  if (error) { toast(msgErreur(error, 'Suppression impossible.'), 'alert'); return; }
  await fermer($('#clSupprOverlay'));
  CL.edit = null; CL.sel = null; await chargerClients(); await transitionTP();
  toast('Grille client supprimée : une copie reste dans l\'historique');
  chargerJournal();
}

/* saisie dans l'éditeur */
$('#v-tp').addEventListener('input', e => {
  if (!CL.edit) return;
  const t = e.target, ed = CL.edit, card = t.closest('[data-s]');
  if (t.dataset.cf) { ed[t.dataset.cf] = t.value; if (t.dataset.cf === 'nom') $('#v-tp h1').textContent = t.value || 'Nouveau client'; }
  else if (t.dataset.lotF && t.closest('[data-lot]')) ed.lots[+t.closest('[data-lot]').dataset.lot][t.dataset.lotF] = t.value;
  else if (card) {
    const s = ed.sections[+card.dataset.s];
    if (t.dataset.sf) s[t.dataset.sf] = t.value;
    else if (t.dataset.kf) s.colonnes[+t.closest('[data-k]').dataset.k][t.dataset.kf] = t.value;
    else if (t.dataset.lf) s.lignes[+t.closest('[data-l]').dataset.l][t.dataset.lf] = t.value;
    else if (t.dataset.af) s.lignes[+t.closest('[data-l]').dataset.l].ajouts[t.dataset.af] = t.value;
  }
  majEditionClient();
});
const logoApercu = ed => ed.logo ? `<img src="${esc(ed.logo.data)}" alt="Logo">` : '<span class="muted">Aucun logo</span>';
function majLogo() {
  const a = $('#clLogoApercu'); if (!a) return;
  a.style.opacity = 0;
  setTimeout(() => { a.innerHTML = logoApercu(CL.edit); a.style.opacity = 1; const r = $('[data-cle="logo-retirer"]'); if (r) r.disabled = !CL.edit.logo; majEditionClient(); }, 160);
}
$('#v-tp').addEventListener('change', async e => {
  if (CL.edit && e.target.id === 'clLogoFichier') {
    const f = e.target.files && e.target.files[0]; e.target.value = '';
    if (!f) return;
    try { CL.edit.logo = await lireLogo(f); CL.edit.logo_change = true; majLogo(); }
    catch (err) { toast(err.message || 'Image illisible.', 'alert'); }
    return;
  }
  if (CL.edit && e.target.dataset.lotF && (e.target.dataset.lotF === 'base' || e.target.dataset.lotF === 'produit')) {
    const t = e.target, tr = t.closest('[data-lot]'), l = CL.edit.lots[+tr.dataset.lot];
    l[t.dataset.lotF] = t.value;
    if (t.dataset.lotF === 'base') l.produit = CLI.PRODUIT_DE_BASE[t.value];
    const ps = $('[data-lot-f="produit"]', tr); ps.value = l.produit; ps.className = `in xs prodsel ${l.produit}`;
    majEditionClient(); return;
  }
  if (!CL.edit || !e.target.dataset.kf) return;
  const t = e.target, s = CL.edit.sections[+t.closest('[data-s]').dataset.s], k = s.colonnes[+t.closest('[data-k]').dataset.k];
  k[t.dataset.kf] = t.value;
  // un barème choisi entraîne son produit (PGOD -> gazole…) ; le produit reste modifiable ensuite
  if (t.dataset.kf === 'base') { k.produit = { PGNRD: 'gnr', PGOD: 'gazole', PFODD: 'fod' }[t.value]; }
  const ps = $('[data-kf="produit"]', t.closest('[data-k]')); ps.value = k.produit; ps.className = `in xs prodsel ${k.produit}`;
  majEditionClient();
});
/* balise insérée là où se trouve le curseur (objet ou texte, le dernier champ utilisé) */
let champMail = 'mail_corps';
$('#v-tp').addEventListener('focusin', e => { const k = e.target.dataset && e.target.dataset.cf; if (k === 'mail_objet' || k === 'mail_corps') champMail = k; });
function insererBalise(k) {
  const champ = k === 'grille' ? 'mail_corps' : champMail, t = $(`[data-cf="${champ}"]`); if (!t) return;
  const txt = `{${k}}`, a = t.selectionStart ?? t.value.length, b = t.selectionEnd ?? a;
  t.focus(); t.setRangeText(txt, a, b, 'end');
  CL.edit[champ] = t.value; majEditionClient();
}
/* structure : sections, colonnes, paliers ; la carte concernée se redessine en douceur */
async function structureClient(action, card, el) {
  const ed = CL.edit, si = card ? +card.dataset.s : -1, s = si >= 0 ? ed.sections[si] : null;
  const ids = (l, p) => CLI.nouvelId(p, l.map(x => x.id));
  switch (action) {
    case 'ajout-s': { const k = { id: 'k1', libelle: 'GNR', base: 'PGNRD', produit: 'gnr' }; ed.sections.push({ id: ids(ed.sections, 's'), titre: '', sous_titre: '', colonnes: [k], lignes: [{ id: 'l1', palier: '', ajouts: { k1: '0' } }] }); break; }
    case 'suppr-s': ed.sections.splice(si, 1); break;
    case 'haut': case 'bas': { const j = action === 'haut' ? si - 1 : si + 1; [ed.sections[si], ed.sections[j]] = [ed.sections[j], ed.sections[si]]; break; }
    case 'ajout-l': { const l = { id: ids(s.lignes, 'l'), palier: '', ajouts: Object.fromEntries(s.colonnes.map(k => [k.id, '0'])) }; s.lignes.push(l); break; }
    case 'suppr-l': s.lignes.splice(+el.closest('[data-l]').dataset.l, 1); break;
    case 'ajout-k': { const k = { id: ids(s.colonnes, 'k'), libelle: '', base: 'PGNRD', produit: 'gnr' }; s.colonnes.push(k); s.lignes.forEach(l => { l.ajouts[k.id] = '0'; }); break; }
    case 'suppr-k': { const k = s.colonnes.splice(+el.closest('[data-k]').dataset.k, 1)[0]; s.lignes.forEach(l => { delete l.ajouts[k.id]; }); break; }
    case 'ajout-lot': {
      const n = Math.max(0, ...ed.lots.map(l => parseInt(l.lot, 10) || 0)) + 1, pre = ed.lots[ed.lots.length - 1];
      // le nouveau lot reprend le produit et la désignation du précédent : il ne reste souvent que la ville et les quantités
      ed.lots.push(pre ? { ...pre, id: ids(ed.lots, 'l'), lot: String(n), ville: '', qmin: '0', qmax: '0' } : lotTxt(LOT_VIDE(n))); break;
    }
    case 'suppr-lot': ed.lots.splice(+el.closest('[data-lot]').dataset.lot, 1); break;
    default: return;
  }
  const zone = $('#clSecs'); await animOut(zone, -4, 140); zone.getAnimations().forEach(a => a.cancel());
  zone.innerHTML = ed.type === 'lots' ? editeurLots(ed) : ed.sections.map((x, i) => editeurSection(x, i)).join('') + boutonSection(ed);
  zone.animate([{ opacity: 0, transform: `translateY(${RM ? 0 : 6}px)` }, { opacity: 1, transform: 'none' }], { duration: RM ? 120 : 320, easing: EASE });
  majEditionClient();
  if (action === 'ajout-lot') { const v = $(`.lot-ed[data-lot="${ed.lots.length - 1}"] [data-lot-f="ville"]`); if (v) v.focus({ preventScroll: false }); }
}

document.addEventListener('click', async e => {
  const se = e.target.closest('[data-cle]');
  if (se && CL.edit && se.dataset.cle === 'logo-retirer') { CL.edit.logo = null; CL.edit.logo_change = true; majLogo(); return; }
  if (se && CL.edit && se.dataset.cle === 'format') {
    const f = se.dataset.f, l = CL.edit.formats, on = l.includes(f);
    if (on && l.length === 1) { toast('Gardez au moins un format de fichier', 'alert'); return; }
    CL.edit.formats = on ? l.filter(x => x !== f) : [...l, f];
    se.setAttribute('aria-pressed', String(!on)); majEditionClient(); return;
  }
  if (se && CL.edit && se.dataset.cle === 'afficher-base') {
    CL.edit.afficher_base = !CL.edit.afficher_base;
    se.setAttribute('aria-pressed', String(CL.edit.afficher_base)); majEditionClient(); return;
  }
  if (se && CL.edit && se.dataset.cle === 'balise') { insererBalise(se.dataset.balise); return; }
  if (se && CL.edit && se.dataset.cle === 'mail-defaut') {
    const def = MAILCLI.modeleDefaut({ frequence: CL.edit.frequence });
    CL.edit.mail_objet = def.objet; CL.edit.mail_corps = def.corps;
    $('[data-cf="mail_objet"]').value = CL.edit.mail_objet; $('[data-cf="mail_corps"]').value = CL.edit.mail_corps;
    majEditionClient(); toast('Texte par défaut rétabli', 'undo'); return;
  }
  if (se && CL.edit) { structureClient(se.dataset.cle, se.closest('[data-s]'), se); return; }
  if (e.target.closest('#clJourSave')) { enregistrerPrixJour(e.target.closest('#clJourSave')); return; }
  const b = e.target.closest('[data-cl]'); if (!b) return;
  const c = b.dataset.id ? CL.liste.find(x => x.id === +b.dataset.id) : clientSel();
  switch (b.dataset.cl) {
    case 'nouvelle': ouvrir($('#clTypeOverlay')); break;
    case 'type-classique': case 'type-lots': await fermer($('#clTypeOverlay')); ouvrirEditionClient(null, b.dataset.cl === 'type-lots' ? 'lots' : 'classique'); break;
    case 'fiche': if (c) ouvrirFiche(c); break;
    case 'fichiers': if (c) ouvrirFichiers(c); break;
    case 'reglages': ouvrirReglages(); break;
    case 'modifier': if (c) { await fermer($('#clFicheOverlay')); ouvrirEditionClient(c); } break;
    case 'ed-annuler': CL.edit = null; transitionTP(); toast('Modifications annulées', 'undo'); break;
    case 'supprimer': fermerToutes(); $('#clSupprTexte').textContent = `${CL.edit.nom} : la grille, ses destinataires et son journal d'envois disparaissent. Une copie de la grille reste dans l'historique.`; ouvrir($('#clSupprOverlay')); break;
    case 'supprimer-ok': supprimerClient(b); break;
    case 'client': if (c) demanderEnvoiClient(c); break;
    case 'essai': if (c) envoyerClient(c, 'essai', b); break;
    case 'client-ok': if (c && await envoyerClient(c, 'client', b)) fermer($('#clEnvoiOverlay')); break;
    case 'arch-pdf': {
      const g = ST.grilles.find(x => x.id === +b.dataset.g); if (!c || !g) break;
      b.disabled = true;
      try { GT_PDF.telecharger(await pdfArchiveCli(c, g, b.dataset.env ? +b.dataset.env : null)); }
      catch (err) { console.error(err); toast('PDF impossible à créer : vérifiez votre connexion internet puis réessayez', 'alert'); }
      b.disabled = false; break;
    }
    case 'arch-pdf-jour': {
      if (!c) break;
      b.disabled = true;
      try { GT_PDF.telecharger(await pdfArchiveCliJour(c, b.dataset.jour, b.dataset.env ? +b.dataset.env : null)); }
      catch (err) { console.error(err); toast('PDF impossible à créer : vérifiez votre connexion internet puis réessayez', 'alert'); }
      b.disabled = false; break;
    }
    case 'csv': {
      const g = tpSel(); if (!c || !donneesDoc(c, g, tpPrec(g))) break;
      GT_PDF.telecharger(csvClient(c, g, tpPrec(g))); fermerFichiers(b); break;
    }
    case 'xlsx': {
      const g = tpSel(); if (!c || !donneesDoc(c, g, tpPrec(g))) break;
      b.disabled = true;
      try { GT_PDF.telecharger(await xlsxClient(c, g, tpPrec(g))); fermerFichiers(b); }
      catch (err) { console.error(err); toast('Fichier Excel impossible à créer : vérifiez votre connexion internet puis réessayez', 'alert'); }
      b.disabled = false; break;
    }
    case 'pdf': {
      const g = tpSel(); if (!c || !donneesDoc(c, g, tpPrec(g))) break;
      b.disabled = true;
      try { GT_PDF.telecharger(await pdfClient(c, g, tpPrec(g))); fermerFichiers(b); }
      catch (err) { console.error(err); toast('PDF impossible à créer : vérifiez votre connexion internet puis réessayez', 'alert'); }
      b.disabled = false; break;
    }
  }
});

const fermerFichiers = b => { if (b.closest('#clFichiersOverlay')) fermer($('#clFichiersOverlay')); };

/* =====================================================================
   ARCHIVES · GRILLES PRO SPÉCIFIQUES (refonte, lot 3)
   Une ligne par semaine (barème DIREM) et par client. Si les tarifs sont partis chez le client, le PDF reprend
   exactement les prix envoyés (instantané gt_clients_envois.prix) ; sinon ils sont recalculés avec la grille actuelle.
   Filtre Tout / Hebdo / Journalière : les grilles journalières ont une ligne par jour de prix saisi (lot 4).
   ===================================================================== */
const ARCH = { type: store.get('gt-arch-cli-type', 'tout'), client: store.get('gt-arch-cli-client', 'tous') };
const FREQ = c => (c.config && c.config.frequence) || 'hebdo';
function renderArchivesCli(box) {
  box.innerHTML = `<div class="head glass" data-st><div class="txt"><span class="label">Archives · Grilles personnalisées</span>
      <h1 style="margin-top:8px">Toutes les grilles clients</h1>
      <p>Une grille par client et par barème DIREM (hebdomadaires) ou par jour de prix saisi (journalières). ${S.admin ? 'Quand les tarifs sont partis chez le client, le PDF reprend exactement les prix envoyés ; sinon, ils sont recalculés avec la grille actuelle du client.' : 'Prix recalculés avec la grille actuelle de chaque client.'}</p></div></div>
    <div class="tp-bar arch-cli-bar" data-st><div class="btn-row">
      <div class="field"><span id="archCliTypeL">Type de grille</span><div class="seg glass glide" id="archCliType" aria-labelledby="archCliTypeL"></div></div>
      <label class="field arch-cli-client"><span>Client</span><select class="in" id="archCliClient"></select></label></div></div>
    <div id="tpCorps" data-st>${panneauArchivesCli()}</div>`;
  seg($('#archCliType'), [['tout', 'Tout'], ['hebdo', 'Hebdo'], ['journaliere', 'Journalière']], ARCH.type, k => { ARCH.type = k; store.set('gt-arch-cli-type', k); majArchivesCli(); });
  const cl = CL.liste.some(c => String(c.id) === String(ARCH.client)) ? ARCH.client : 'tous';
  // liste déroulante (charte : contrôle segmenté de 2 à 4 options seulement ; la liste des clients s'allonge)
  const sel = $('#archCliClient');
  sel.innerHTML = [['tous', 'Tous les clients'], ...CL.liste.map(c => [String(c.id), c.nom])].map(([k, n]) => `<option value="${esc(k)}" ${k === String(cl) ? 'selected' : ''}>${esc(n)}</option>`).join('');
  sel.addEventListener('change', () => { ARCH.client = sel.value; store.set('gt-arch-cli-client', sel.value); majArchivesCli(); });
}
async function majArchivesCli() {
  const c = $('#tpCorps'); if (!c) return;
  await animOut(c, -4, 140); c.getAnimations().forEach(a => a.cancel());
  c.innerHTML = panneauArchivesCli();
  c.animate([{ opacity: 0, transform: `translateY(${RM ? 0 : 8}px)` }, { opacity: 1, transform: 'none' }], { duration: RM ? 120 : 380, easing: EASE });
}
/* dernier envoi réussi au client pour ce lundi (sinon le dernier essai), pour le statut et le PDF fidèle */
const envoiDe = (c, lundi, cible) => CL.envois.find(e => e.client_id === c.id && (e.frequence || 'hebdo') === 'hebdo' && e.lundi === lundi && e.statut === 'envoye' && (!cible || e.cible === cible));
const envoiDuJour = (c, jour, cible) => CL.envois.find(e => e.client_id === c.id && e.frequence === 'journaliere' && e.releve_le === jour && e.statut === 'envoye' && (!cible || e.cible === cible));
function panneauArchivesCli() {
  if (CL.absent) return `<div class="panel glass empty"><span class="ic">${ic('archive')}</span><h3>Grilles clients à installer</h3><p>Un administrateur exécute le script <b>36_grilles_clients.sql</b> dans Supabase.</p></div>`;
  const clients = CL.liste.filter(c => (ARCH.type === 'tout' || FREQ(c) === ARCH.type) && (ARCH.client === 'tous' || String(c.id) === String(ARCH.client)));
  if (ARCH.type === 'journaliere' && !clients.length) return `<div class="panel glass empty"><span class="ic">${ic('cal')}</span><h3>Aucune grille journalière</h3><p>Les grilles journalières (envoi chaque matin) apparaîtront ici dès qu'un client en aura une.</p></div>`;
  const hebdo = clients.filter(c => FREQ(c) === 'hebdo'), jour = clients.filter(c => FREQ(c) === 'journaliere'), jours = CL.jour.filter(aDesPrix);
  if (!clients.length || (!ST.grilles.length || !hebdo.length) && (!jours.length || !jour.length)) return `<div class="panel glass empty"><span class="ic">${ic('archive')}</span><h3>Aucune archive</h3><p>${!clients.length ? 'Aucun client ne correspond au filtre.' : jour.length && !hebdo.length ? 'Les archives apparaissent avec le premier prix du jour saisi.' : 'Les archives apparaissent avec la première semaine enregistrée.'}</p></div>`;
  // journalières d'abord (les plus récentes), puis les semaines
  const blocJour = jour.length ? jours.map(x => `<div class="arch-sem" data-st><div class="arch-sem-h"><b>${esc(CLI.jourFr(x.jour).replace(/^./, m => m.toUpperCase()))}</b><span class="s">Prix de base saisi${x.saisi_par_email ? ` par ${esc(x.saisi_par_email)}` : ''}${x.jour === aujourdhui() ? ' · aujourd\'hui' : ''}</span></div>
    <div class="panel glass"><div class="list">${jour.map(c => ligneArchiveCliJour(c, x)).join('')}</div></div></div>`).join('') : '';
  const blocHebdo = hebdo.length ? ST.grilles.map(g => `<div class="arch-sem" data-st><div class="arch-sem-h"><b>Semaine ${g.semaine} · ${g.annee}</b><span class="s">Barème du lundi ${TP.dateFr(g.lundi)}${g === tpCourante() ? ' · en cours' : ''}</span></div>
    <div class="panel glass"><div class="list">${hebdo.map(c => ligneArchiveCli(c, g)).join('')}</div></div></div>`).join('') : '';
  return (blocJour && blocHebdo ? `<h3 class="arch-grp" data-st>Grilles journalières</h3>${blocJour}<h3 class="arch-grp" data-st>Grilles hebdomadaires</h3>${blocHebdo}` : blocJour + blocHebdo);
}
function ligneArchiveCliJour(c, x) {
  const env = S.admin ? envoiDuJour(c, x.jour, 'client') : null, essai = S.admin && !env ? envoiDuJour(c, x.jour, 'test') : null;
  const st = env ? ['', `Envoyé au client à ${dateHeure(env.traite_le || env.cree_le).h}`] : essai ? ['wait', 'Test seulement'] : ['wait', S.admin ? 'Non envoyé' : ''];
  return `<div class="tile row arch-cli">
    <div class="nom"><span class="cl-mini">${c.logo && c.logo.data ? `<img src="${esc(c.logo.data)}" alt="">` : esc((c.nom || '?').trim().slice(0, 2).toUpperCase())}</span><div><b>${esc(c.nom)}</b><span class="s">${libelleType(c)}</span></div></div>
    <div class="c2">${st[1] ? `<span class="chip ${st[0]}">${st[1]}</span>` : ''}</div>
    <div class="c3"><span class="s">${env ? 'Prix envoyés' : 'Prix recalculés avec la grille actuelle'}</span></div>
    <div class="act"><button class="icon-btn sm mag" data-cl="arch-pdf-jour" data-id="${c.id}" data-jour="${x.jour}" ${env ? `data-env="${env.id}"` : ''} aria-label="PDF ${esc(c.nom)}, ${esc(CLI.jourFr(x.jour))}" title="PDF">${ic('down')}</button></div></div>`;
}
/* PDF d'archive d'un jour : instantané envoyé si disponible, sinon recalcul sur le prix de base de ce jour */
async function pdfArchiveCliJour(c, jour, envId) {
  const x = CL.jour.find(y => y.jour === jour), prec = saisieAvant(jour);
  let calcul = null;
  if (envId) { const r = await sb.from('gt_clients_envois').select('prix').eq('id', envId).maybeSingle(); if (!r.error && r.data && r.data.prix) calcul = r.data.prix; }
  if (!calcul) calcul = CLI.calculer(c.config, null, tvaTP(), x ? x.bases : {});
  const O = GT_PDF.outils; await O.charger();
  const polices = await Promise.all(['Poppins-Regular.ttf', 'Poppins-SemiBold.ttf', 'Poppins-Bold.ttf'].map(O.police));
  const logo = await O.logo(new URL('assets/hympyr-energies-fonce.svg', location.href).href);
  const doc = GT_CLI_PDF.dessiner(window.jspdf.jsPDF, { client: c, calcul, bases_prec: prec ? CLI.nettoyerBases(prec.bases) : null, lundi: CLI.lundiDe(jour), releve_le: '', jour, tva: tvaTP() }, { polices, logo });
  return { blob: doc.output('blob'), nom: CLI.nomFichier(c, CLI.lundiDe(jour), jour) };
}
function ligneArchiveCli(c, g) {
  const env = S.admin ? envoiDe(c, g.lundi, 'client') : null, essai = S.admin && !env ? envoiDe(c, g.lundi, 'test') : null;
  const st = env ? ['', `Envoyé au client le ${dateHeure(env.traite_le || env.cree_le).j}`] : essai ? ['wait', 'Test seulement'] : ['wait', S.admin ? 'Non envoyé' : ''];
  return `<div class="tile row arch-cli">
    <div class="nom"><span class="cl-mini">${c.logo && c.logo.data ? `<img src="${esc(c.logo.data)}" alt="">` : esc((c.nom || '?').trim().slice(0, 2).toUpperCase())}</span><div><b>${esc(c.nom)}</b><span class="s">${libelleType(c)}</span></div></div>
    <div class="c2">${st[1] ? `<span class="chip ${st[0]}">${st[1]}</span>` : ''}</div>
    <div class="c3"><span class="s">${env ? 'Prix envoyés' : 'Prix recalculés avec la grille actuelle'}</span></div>
    <div class="act"><button class="icon-btn sm mag" data-cl="arch-pdf" data-id="${c.id}" data-g="${g.id}" ${env ? `data-env="${env.id}"` : ''} aria-label="PDF ${esc(c.nom)}, semaine ${g.semaine}" title="PDF">${ic('down')}</button></div></div>`;
}
/* PDF d'archive : instantané envoyé si disponible, sinon recalcul */
async function pdfArchiveCli(c, g, envId) {
  let calcul = null;
  if (envId) {
    const r = await sb.from('gt_clients_envois').select('prix').eq('id', envId).maybeSingle();
    if (!r.error && r.data && r.data.prix) calcul = r.data.prix;
  }
  if (!calcul) calcul = CLI.calculer(c.config, ttcDe(g), tvaTP());
  const O = GT_PDF.outils; await O.charger();
  const polices = await Promise.all(['Poppins-Regular.ttf', 'Poppins-SemiBold.ttf', 'Poppins-Bold.ttf'].map(O.police));
  const logo = await O.logo(new URL('assets/hympyr-energies-fonce.svg', location.href).href);
  const p = tpPrec(g);
  const doc = GT_CLI_PDF.dessiner(window.jspdf.jsPDF, { client: c, calcul, bases_prec: p ? CLI.bases(ttcDe(p), tvaTP()) : null, lundi: g.lundi, releve_le: g.releve_le, tva: tvaTP() }, { polices, logo });
  return { blob: doc.output('blob'), nom: CLI.nomFichier(c, g.lundi) };
}

/* ---------- historique ---------- */
function decrireJournalCli(e) {
  const d = e.detail || {};
  if (e.action === 'cli_reglages_modifies') return { t: 'Réglages des grilles personnalisées modifiés', i: 'sliders', c: '', p: 'Grilles personnalisées', l: [`Destinataires du Test : ${((d.apres && d.apres.essai_a) || []).join(', ')}`, ...(d.apres && d.apres.heure_jour ? [`Envoi des grilles journalières : ${CLI.heureFr(d.apres.heure_jour)}`] : [])] };
  if (e.action === 'cli_prix_jour_saisi') {
    const prix = x => CLI.BASES.filter(b => x && typeof x[b.k] === 'number').map(b => `${nomPrix(b.k)} ${CLI.format(x[b.k])} €`).join(', ');
    return { t: `Prix du jour ${d.avant ? 'corrigé' : 'saisi'} : ${CLI.jourFr(d.jour)}`, i: 'sliders', c: '', p: 'Grilles journalières · € HT par m³', l: [prix(d.apres), ...(d.avant ? [`Avant : ${prix(d.avant)}`] : [])] };
  }
  if (e.action === 'cli_logo_modifie') return { t: `Logo ${d.logo ? 'modifié' : 'retiré'} : ${d.nom}`, i: 'users', c: '', p: 'Grille client', l: [] };
  if (e.action === 'cli_grille_supprimee') return { t: `Grille client supprimée : ${d.nom}`, i: 'trash', c: 'err', p: 'Copie conservée dans l\'historique', l: [] };
  const l = [], a = d.avant, n = d.apres || {};
  if (!a) l.push(d.reprise ? 'Reprise de l\'ancien onglet SMDEA en grille par lots (12 lots, envoi suspendu)' : `Grille créée${d.apres && d.apres.config && d.apres.config.type === 'lots' ? ' (par lots)' : ''}`);
  else {
    if (!!(a.config && a.config.afficher_base) !== !!(n.config && n.config.afficher_base)) l.push(`Prix de base dans les documents : ${n.config && n.config.afficher_base ? 'affiché' : 'masqué'}`);
    if (CLI.frequence(a.config) !== CLI.frequence(n.config)) l.push(`Fréquence : ${CLI.FREQUENCES.find(f => f.k === CLI.frequence(a.config)).nom} → ${CLI.FREQUENCES.find(f => f.k === CLI.frequence(n.config)).nom}`);
    if (a.mode !== d.mode) l.push(`Envoi : ${(CLI.MODES.find(m => m.k === a.mode) || {}).nom} → ${(CLI.MODES.find(m => m.k === d.mode) || {}).nom}`);
    if (JSON.stringify(a.destinataires) !== JSON.stringify(n.destinataires)) l.push(`Destinataires : ${(n.destinataires || []).join(', ') || 'aucun'}`);
    if (JSON.stringify(a.copies) !== JSON.stringify(n.copies)) l.push(`Copies : ${(n.copies || []).join(', ') || 'aucune'}`);
    if (JSON.stringify((a.config && a.config.formats) || []) !== JSON.stringify((n.config && n.config.formats) || [])) l.push(`Fichiers joints : ${CLI.formats(n.config).map(k => CLI.FORMATS.find(f => f.k === k).nom).join(', ')}`);
    if (JSON.stringify((a.config && a.config.mail) || {}) !== JSON.stringify((n.config && n.config.mail) || {})) l.push(`Texte de l'e-mail ${n.config && n.config.mail && (n.config.mail.objet || n.config.mail.corps) ? 'modifié' : 'remis par défaut'}`);
    if (n.config && n.config.type === 'lots') {
      const dl = x => `${x.designation}${x.ville ? ' · ' + x.ville : ''} : ${CLI.signe(+x.ajust, 3)} €/l, ${x.qmin}-${x.qmax} L`;
      const av = new Map(((a.config && a.config.lots) || []).map(x => [x.lot, x]));
      (n.config.lots || []).forEach(x => { const y = av.get(x.lot); if (!y) l.push(`Lot ${x.lot} ajouté : ${dl(x)}`); else if (dl(y) !== dl(x) || y.produit !== x.produit) l.push(`Lot ${x.lot} : ${dl(x)}`); av.delete(x.lot); });
      av.forEach(x => l.push(`Lot ${x.lot} supprimé`));
    }
    (n.config && n.config.sections || []).forEach(s => {
      const av = ((a.config && a.config.sections) || []).find(x => x.id === s.id);
      const desc = x => x.lignes.map(li => `${li.palier} : ${x.colonnes.map(k => CLI.decrire(k, li.ajouts[k.id])).join(' / ')}`).join(' ; ');
      if (!av) l.push(`Section ajoutée : ${s.titre}`);
      else if (desc(av) !== desc(s) || av.titre !== s.titre) l.push(`${s.titre} : ${desc(s)}`);
    });
  }
  return { t: `Grille client ${a ? 'modifiée' : 'créée'} : ${d.nom}`, i: 'users', c: '', p: CLI.MODES.find(m => m.k === d.mode) ? `Envoi ${CLI.MODES.find(m => m.k === d.mode).nom.toLowerCase()}` : '', l };
}
