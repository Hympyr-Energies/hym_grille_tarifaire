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

const CL = { liste: [], envois: [], absent: false, sel: store.get('gt-cli-sel', null), edit: null, reglages: null };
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
  if (S.admin) {
    const e = await sb.from('gt_clients_envois').select('id,client_id,releve_le,lundi,cible,declencheur,statut,destinataires,copies,motif,sujet,message,par_email,cree_le,traite_le').order('id', { ascending: false }).limit(300);
    CL.envois = e.error ? [] : e.data || [];
    const r2 = await sb.from('gt_cli_reglages').select('essai_a,maj_le,maj_par_email').eq('id', 1).maybeSingle();
    CL.reglages = r2.error ? { absent: true } : r2.data || null;
  }
}
const clientSel = () => CL.liste.find(c => c.id === CL.sel) || CL.liste[0] || null;
const ttcDe = g => g ? { gnr: +g.gnr_ttc, gazole: +g.gazole_ttc, fod: +g.fod_ttc } : null;
const listeMails = l => (l || []).map(esc).join(', ');

/* ---------- consultation : une carte par client ; la fiche complète s'ouvre dans une fenêtre ---------- */
const TYPE_GRILLE = { hebdo: 'Grille hebdomadaire' };
function panneauClients() {
  if (CL.absent) return `<div class="panel glass empty"><span class="ic">${ic('users')}</span><h3>Grilles clients à installer</h3><p>Un administrateur exécute le script <b>36_grilles_clients.sql</b> dans Supabase, puis recharge la page.</p></div>`;
  if (!CL.liste.length && !S.admin) return `<div class="panel glass empty"><span class="ic">${ic('users')}</span><h3>Aucune grille spécifique</h3><p>Les grilles propres à un client apparaîtront ici.</p></div>`;
  return `
    <div class="cl-choix" data-st><p class="muted">${CL.liste.length ? `${CL.liste.length} grille${CL.liste.length > 1 ? 's' : ''} spécifique${CL.liste.length > 1 ? 's' : ''}, indexée${CL.liste.length > 1 ? 's' : ''} sur le barème DIREM de la semaine affichée. Cliquez sur un client pour ouvrir sa fiche.` : 'Aucune grille spécifique pour le moment.'}</p>
      ${S.admin ? `<button class="btn ghost sm mag" data-cl="reglages">${ic('gear')}Réglages</button>` : ''}</div>
    <div class="cl-cartes" data-st>
      ${S.admin ? `<button type="button" class="cl-carte nouvelle mag" data-cl="nouvelle"><span class="cl-carte-ic">${ic('plus')}</span><b>Nouvelle grille</b><small>Sections, paliers et prix sur le barème DIREM</small></button>` : ''}
      ${CL.liste.map(carteClient).join('')}
    </div>`;
}
function carteClient(c) {
  const [mc, ml] = MODE_CHIP[c.mode] || MODE_CHIP.arret;
  const type = TYPE_GRILLE[(c.config && c.config.frequence) || 'hebdo'] || TYPE_GRILLE.hebdo;
  return `<button type="button" class="cl-carte mag" data-cl="fiche" data-id="${c.id}" aria-label="Ouvrir la fiche ${esc(c.nom)}">
    <span class="cl-carte-logo">${c.logo && c.logo.data ? `<img src="${esc(c.logo.data)}" alt="">` : `<span class="cl-carte-ini">${esc((c.nom || '?').trim().slice(0, 2).toUpperCase())}</span>`}</span>
    <b>${esc(c.nom)}</b>
    <small>${type}</small>
    <span class="cl-carte-chips"><span class="chip ${mc}">${ml}</span>${c.actif ? '' : '<span class="chip wait">Inactive</span>'}</span>
  </button>`;
}
/* contenu de la fiche (fenêtre) : en-tête, boutons 2 × 2, prix, conditions, derniers envois */
function ficheClient(c, g, p) {
  const calc = g ? CLI.calculer(c.config, ttcDe(g), tvaTP()) : null;
  const avant = p ? CLI.calculer(c.config, ttcDe(p), tvaTP()) : null;
  const [mc, ml] = MODE_CHIP[c.mode] || MODE_CHIP.arret;
  const envois = CL.envois.filter(e => e.client_id === c.id).slice(0, 6);
  return `
    <div class="mhead cl-fiche-h"><div>${c.logo && c.logo.data ? `<img class="cl-logo" src="${esc(c.logo.data)}" alt="Logo ${esc(c.nom)}">` : ''}
        <span class="label">${TYPE_GRILLE[(c.config && c.config.frequence) || 'hebdo'] || TYPE_GRILLE.hebdo}</span>
        <h2 id="clFicheTitre" style="margin-top:6px">${esc(c.nom)} <span class="chip ${mc}" style="margin-left:8px;vertical-align:4px">${ml}</span>${c.actif ? '' : ' <span class="chip wait">Inactive</span>'}</h2>
        <p>${g ? `Prix HT en euros par m³, calculés sur le barème DIREM de la semaine ${g.semaine} (lundi ${TP.dateFr(g.lundi)})${p ? `, écart avec la semaine ${p.semaine}` : ''}.` : 'Aucun barème enregistré : les prix apparaîtront avec la première semaine.'}</p>
        ${S.admin ? `<p class="cl-dest">${ic('send')}<span><b>Client :</b> ${listeMails(c.destinataires) || '<span class="muted">aucun destinataire</span>'}${c.copies.length ? ` · <b>Cci :</b> ${listeMails(c.copies)}` : ''}</span></p>` : ''}</div>
      <button class="icon-btn" data-close aria-label="Fermer la fiche">${ic('x')}</button></div>
    <div class="cl-actions ${S.admin ? '' : 'seul'}">
      <button class="btn ghost mag" data-cl="fichiers" data-id="${c.id}" ${g ? '' : 'disabled'}>${ic('files')}Fichiers</button>
      ${S.admin ? `<button class="btn ghost mag" data-cl="essai" data-id="${c.id}" title="Le même e-mail, seulement à ${esc(essaiA().join(', '))}">${ic('flask')}Test</button>
        <button class="btn ghost mag" data-cl="client" data-id="${c.id}" ${c.destinataires.length ? '' : 'disabled'}>${ic('send')}Envoyer au client</button>
        <button class="btn mag" data-cl="modifier" data-id="${c.id}">${ic('sliders')}Modifier</button>` : ''}</div>
    <div class="cl-secs">${(calc ? calc.sections : c.config.sections.map(s => ({ ...s, lignes: s.lignes.map(l => ({ ...l, prix: {} })) }))).map((s, si) => tableSection(s, avant ? avant.sections[si] : null, c.config.sections[si])).join('')}</div>
    ${CLI.mentions(c.config).length ? `<ul class="cl-mentions">${CLI.mentions(c.config).map(m => `<li>${esc(m)}</li>`).join('')}</ul>` : ''}
    ${S.admin ? `<div class="cl-envois"><span class="label">Derniers envois</span>${envois.length ? `<div class="list">${envois.map(ligneEnvoi).join('')}</div>` : `<p class="muted">Aucun envoi pour le moment. ${c.mode === 'arret' ? 'Envoi automatique suspendu.' : 'Le prochain part dès la publication du barème DIREM.'}</p>`}</div>` : ''}`;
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
  const g = tpSel(); $('#clFichiersSous').textContent = g ? `Tarifs de la semaine ${g.semaine} (barème du lundi ${TP.dateFr(g.lundi)})` : '';
  ouvrir($('#clFichiersOverlay'));
}
/* réglages généraux des grilles spécifiques : destinataires du Test */
function ouvrirReglages() {
  const r = CL.reglages || {};
  $('#clRegEssai').value = essaiA().join(', ');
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
  const { data, error } = await sb.rpc('gt_cli_reglages_enregistrer', { p_essai_a: liste });
  b.disabled = false;
  if (error) { toast(msgErreur(error, 'Réglages non enregistrés. Vérifiez votre connexion puis réessayez.'), 'alert'); return; }
  CL.reglages = Array.isArray(data) ? data[0] : data;
  await fermer($('#clReglagesOverlay'));
  toast('Réglages enregistrés'); rafraichirFiche(); chargerJournal();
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
function ligneEnvoi(e) {
  const quand = dateHeure(e.traite_le || e.cree_le);
  const cible = e.cible === 'test' ? 'Test' : e.cible === 'equipe' ? 'À vérifier (bloqué)' : 'Client';
  const st = e.statut === 'envoye' ? ['', 'Envoyé'] : e.statut === 'echec' ? ['err', 'Échec'] : ['wait', 'En cours'];
  return `<div class="tile row cl-env"><div><b>${cible} · semaine du ${TP.dateFr(e.lundi)}</b>
    <small>${quand.j} à ${quand.h} · ${e.declencheur === 'auto' ? 'automatique' : 'depuis l\'outil' + (e.par_email ? ' par ' + esc(e.par_email) : '')} · à ${listeMails(e.destinataires)}${e.copies && e.copies.length ? ` (copie ${listeMails(e.copies)})` : ''}${e.message ? `<br><span style="color:var(--err)">${esc(e.message)}</span>` : ''}</small></div>
    <span class="chip ${st[0]}">${st[1]}</span></div>`;
}
/* ---------- PDF (navigateur) : mêmes polices et logo que les autres PDF ---------- */
async function pdfClient(c, g, p) {
  const O = GT_PDF.outils; await O.charger();
  const polices = await Promise.all(['Poppins-Regular.ttf', 'Poppins-SemiBold.ttf', 'Poppins-Bold.ttf'].map(O.police));
  const logo = await O.logo(new URL('assets/hympyr-energies-fonce.svg', location.href).href);
  const doc = GT_CLI_PDF.dessiner(window.jspdf.jsPDF, { client: c, calcul: CLI.calculer(c.config, ttcDe(g), tvaTP()), bases_prec: p ? CLI.bases(ttcDe(p), tvaTP()) : null, lundi: g.lundi, releve_le: g.releve_le, tva: tvaTP() }, { polices, logo });
  return { blob: doc.output('blob'), nom: CLI.nomFichier(c, g.lundi) };
}

/* fichier Excel : même contenu que la pièce jointe de l'e-mail (js/cli-xlsx.js), fflate chargé à la demande */
const FFLATE = 'https://cdn.jsdelivr.net/npm/fflate@0.8.2/umd/index.js';
const chargerFflate = () => new Promise((ok, ko) => { if (window.fflate) return ok(); const s = document.createElement('script'); s.src = FFLATE; s.onload = ok; s.onerror = () => ko(new Error('fflate')); document.head.appendChild(s); });
async function xlsxClient(c, g, p) {
  await chargerFflate();
  const octets = GT_CLI_XLSX.construire(window.fflate, { client: c, calcul: CLI.calculer(c.config, ttcDe(g), tvaTP()), bases_prec: p ? CLI.bases(ttcDe(p), tvaTP()) : null, lundi: g.lundi, releve_le: g.releve_le });
  return { blob: new Blob([octets], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), nom: GT_CLI_XLSX.nomFichierXlsx(c, g.lundi) };
}
/* fichier CSV : une ligne par prix (point-virgule, virgule décimale), même contenu que la pièce jointe */
function csvClient(c, g, p) {
  const t = GT_CLI_XLSX.construireCsv({ client: c, calcul: CLI.calculer(c.config, ttcDe(g), tvaTP()), bases_prec: p ? CLI.bases(ttcDe(p), tvaTP()) : null, lundi: g.lundi, releve_le: g.releve_le });
  return { blob: new Blob([t], { type: 'text/csv;charset=utf-8' }), nom: GT_CLI_XLSX.nomFichierCsv(c, g.lundi) };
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
  const g = tpCourante();
  $('#clEnvTexte').innerHTML = `Tarifs de la semaine en cours${g ? ` (barème du lundi ${TP.dateFr(g.lundi)})` : ''}, calculés sur le dernier barème DIREM signalé à l'équipe.<br><b>À :</b> ${listeMails(c.destinataires)}${c.copies.length ? `<br><b>Cci :</b> ${listeMails(c.copies)}` : ''}`;
  $('#clEnvTitre').textContent = `Envoyer ses tarifs à ${c.nom} ?`;
  $('#clEnvOk').dataset.id = c.id;
  ouvrir($('#clEnvoiOverlay'));
}

/* =====================================================================
   MODIFICATION D'UNE GRILLE CLIENT (mode de calcul par grille)
   ===================================================================== */
const montantTxt = v => v === null || v === undefined ? '' : CLI.format(v, 2).replace(/\s/g, '');
function ouvrirEditionClient(c) {
  if (!S.admin) return;
  const base = c || { id: null, nom: '', mode: 'arret', actif: true, destinataires: [], copies: [...CLI.COPIES_DEFAUT],
    config: { titre: '', mentions: [], sections: [{ id: 's1', titre: 'Chantiers', sous_titre: '', colonnes: [{ id: 'k1', libelle: 'GNR', base: 'PGNRD', produit: 'gnr' }], lignes: [{ id: 'l1', palier: '< 500 L', ajouts: { k1: 0 } }] }] } };
  CL.edit = {
    id: base.id, nom: base.nom, mode: base.mode, actif: base.actif, titre: base.config.titre || '',
    adblue_prix: base.config.adblue && base.config.adblue.prix !== null && base.config.adblue.prix !== undefined ? String(base.config.adblue.prix).replace('.', ',') : '',
    adblue_cond: (base.config.adblue && base.config.adblue.condition) || '',
    destinataires: base.destinataires.join(', '), copies: base.copies.join(', '), mentions: (base.config.mentions || []).join('\n'),
    sections: clone(base.config.sections).map(s => ({ ...s, lignes: s.lignes.map(l => ({ ...l, ajouts: Object.fromEntries(s.colonnes.map(k => [k.id, montantTxt(l.ajouts ? l.ajouts[k.id] : null)])) })) })),
    logo: base.logo && base.logo.data ? { data: base.logo.data, r: +base.logo.r } : null, logo_change: false,
    formats: CLI.formats(base.config),
    mail_objet: MAILCLI.modele(base.config).objet, mail_corps: MAILCLI.modele(base.config).corps,
    origine: ''
  };
  // référence pour « modifications non enregistrées » : même transformation que l'enregistrement
  if (c) CL.edit.origine = JSON.stringify(versClient(CL.edit));
  transitionTP();
}
/* forme envoyée à la base (et comparée pour savoir s'il y a des modifications) */
function versClient(ed) {
  const sections = ed.sections.map(s => ({ id: s.id, titre: s.titre.trim(), sous_titre: (s.sous_titre || '').trim(), colonnes: s.colonnes.map(k => ({ id: k.id, libelle: k.libelle.trim(), base: k.base, produit: k.produit })),
    lignes: s.lignes.map(l => ({ id: l.id, palier: l.palier.trim(), ajouts: Object.fromEntries(s.colonnes.map(k => { const t = String(l.ajouts[k.id] ?? '').trim(); return [k.id, t === '' ? null : (TP.lireMontant(t) ?? NaN)]; })) })) }));
  const ap = String(ed.adblue_prix || '').trim();
  const adblue = { prix: ap === '' ? null : (TP.lireMontant(ap, 3) ?? NaN), condition: String(ed.adblue_cond || '').trim() };
  return { nom: ed.nom.trim(), mode: ed.mode, actif: ed.actif, destinataires: CLI.nettoyerListe(ed.destinataires), copies: CLI.nettoyerListe(ed.copies),
    config: { titre: ed.titre.trim() || null, sections, mentions: ed.mentions.split('\n').map(m => m.trim()).filter(Boolean), adblue, formats: CLI.FORMATS.map(f => f.k).filter(k => ed.formats.includes(k)), mail: versMail(ed) } };
}
/* texte de l'e-mail : vide en base quand il est identique au modèle par défaut (il suit alors les évolutions du modèle) */
function versMail(ed) {
  const objet = String(ed.mail_objet || '').replace(/\s+/g, ' ').trim(), corps = String(ed.mail_corps || '').replace(/\r\n?/g, '\n').trim();
  return { objet: objet === MAILCLI.MODELE.objet ? '' : objet, corps: corps === MAILCLI.MODELE.corps ? '' : corps };
}
function problemes(x) {
  const pbs = [...CLI.verifier(x), ...MAILCLI.verifier(x.config.mail)];
  x.config.sections.forEach((s, i) => s.lignes.forEach(l => s.colonnes.forEach(k => { if (Number.isNaN(l.ajouts[k.id])) pbs.push(`Section ${i + 1}, ${l.palier || 'palier'} : montant illisible (ex. -15 ou 20,5).`); })));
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
        <p>Chaque case = base de sa colonne (barème DIREM GNR, gazole ou fioul, HT par m³) + le montant ajouté en euros par m³ (négatif pour une remise). Une case vide affiche « Sur demande ». Les prix se recalculent chaque semaine.</p></div>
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
        <div class="field"><span>Envoi automatique après chaque barème</span><div class="seg glass glide" id="clMode" aria-label="Mode d'envoi"></div><small class="hint" id="clModeAide"></small></div>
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
        <div class="cl-mail-apercu"><span class="label">Aperçu · semaine affichée</span><div class="cl-mail-objet" id="clMailObjet"></div><div class="cl-mail-html" id="clMailApercu"></div></div>
      </div>
    </div>
    <div class="tp-ed" id="clSecs">${ed.sections.map((s, si) => editeurSection(s, si)).join('')}
      <button class="btn ghost mag tp-ajout" data-cle="ajout-s" ${ed.sections.length >= CLI.LIMITES.sections ? 'disabled' : ''}>${ic('plus')}Ajouter une section</button></div>
    <div class="calc-bar glass" id="clEdBar"><span id="clEdTxt"></span>
      <div class="btn-row"><button class="btn ghost sm mag" data-cl="ed-annuler">Annuler</button><button class="btn sm mag" id="clEdSave">Enregistrer</button></div></div>`;
  seg($('#clMode'), CLI.MODES.map(m => [m.k, m.nom]), ed.mode, k => { ed.mode = k; majEditionClient(); });
  $('#clEdSave').onclick = enregistrerClient;
  majEditionClient();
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
  const ed = CL.edit, x = versClient(ed), g = tpCourante(), ttc = ttcDe(g);
  const m = CLI.MODES.find(z => z.k === ed.mode);
  $('#clModeAide').textContent = m.aide + (ed.mode === 'auto' ? ' Si les tarifs de la semaine en cours ne sont pas encore partis chez le client, ils partent au prochain passage (15 minutes au plus).' : '');
  const b = ttc ? CLI.bases(ttc, tvaTP()) : null;
  $$('.cl-card').forEach(card => {
    const s = x.config.sections[+card.dataset.s];
    $$('.cl-cell', card).forEach(cell => {
      const l = s.lignes[+cell.dataset.l], k = s.colonnes[+cell.dataset.k], a = l.ajouts[k.id], res = $('.res', cell);
      $('.aj', cell).classList.toggle('bad', Number.isNaN(a));
      res.textContent = a === null ? 'Sur demande' : !b || Number.isNaN(a) || b[k.base] === null ? '—' : `${CLI.format(CLI.arr(b[k.base] + a, 2))} € · S${g.semaine}`;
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
  if (MAILCLI.verifier(x.config.mail).length) { box.classList.add('pale'); return; }
  box.classList.remove('pale');
  const lundi = g ? g.lundi : (d => { d.setDate(d.getDate() - (d.getDay() + 6) % 7); return d.toISOString().slice(0, 10); })(new Date());
  const p = g ? tpPrec(g) : null;
  let m;
  try {
    m = MAILCLI.composer(CLI, { client: { nom: x.nom || 'Client', config: x.config }, calcul: CLI.calculer(x.config, ttcDe(g) || {}, tvaTP()),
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
  }
  const zone = $('#clSecs'); await animOut(zone, -4, 140); zone.getAnimations().forEach(a => a.cancel());
  zone.innerHTML = ed.sections.map((x, i) => editeurSection(x, i)).join('') + `<button class="btn ghost mag tp-ajout" data-cle="ajout-s" ${ed.sections.length >= CLI.LIMITES.sections ? 'disabled' : ''}>${ic('plus')}Ajouter une section</button>`;
  zone.animate([{ opacity: 0, transform: `translateY(${RM ? 0 : 6}px)` }, { opacity: 1, transform: 'none' }], { duration: RM ? 120 : 320, easing: EASE });
  majEditionClient();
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
  if (se && CL.edit && se.dataset.cle === 'balise') { insererBalise(se.dataset.balise); return; }
  if (se && CL.edit && se.dataset.cle === 'mail-defaut') {
    CL.edit.mail_objet = MAILCLI.MODELE.objet; CL.edit.mail_corps = MAILCLI.MODELE.corps;
    $('[data-cf="mail_objet"]').value = CL.edit.mail_objet; $('[data-cf="mail_corps"]').value = CL.edit.mail_corps;
    majEditionClient(); toast('Texte par défaut rétabli', 'undo'); return;
  }
  if (se && CL.edit) { structureClient(se.dataset.cle, se.closest('[data-s]'), se); return; }
  const b = e.target.closest('[data-cl]'); if (!b) return;
  const c = b.dataset.id ? CL.liste.find(x => x.id === +b.dataset.id) : clientSel();
  switch (b.dataset.cl) {
    case 'nouvelle': ouvrirEditionClient(null); break;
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
    case 'csv': {
      const g = tpSel(); if (!c || !g) break;
      GT_PDF.telecharger(csvClient(c, g, tpPrec(g))); fermerFichiers(b); break;
    }
    case 'xlsx': {
      const g = tpSel(); if (!c || !g) break;
      b.disabled = true;
      try { GT_PDF.telecharger(await xlsxClient(c, g, tpPrec(g))); fermerFichiers(b); }
      catch (err) { console.error(err); toast('Fichier Excel impossible à créer : vérifiez votre connexion internet puis réessayez', 'alert'); }
      b.disabled = false; break;
    }
    case 'pdf': {
      const g = tpSel(); if (!c || !g) break;
      b.disabled = true;
      try { GT_PDF.telecharger(await pdfClient(c, g, tpPrec(g))); fermerFichiers(b); }
      catch (err) { console.error(err); toast('PDF impossible à créer : vérifiez votre connexion internet puis réessayez', 'alert'); }
      b.disabled = false; break;
    }
  }
});

const fermerFichiers = b => { if (b.closest('#clFichiersOverlay')) fermer($('#clFichiersOverlay')); };

/* ---------- historique ---------- */
function decrireJournalCli(e) {
  const d = e.detail || {};
  if (e.action === 'cli_reglages_modifies') return { t: 'Réglages des grilles spécifiques modifiés', i: 'sliders', c: '', p: 'Grilles PRO spécifiques', l: [`Destinataires du Test : ${((d.apres && d.apres.essai_a) || []).join(', ')}`] };
  if (e.action === 'cli_logo_modifie') return { t: `Logo ${d.logo ? 'modifié' : 'retiré'} : ${d.nom}`, i: 'users', c: '', p: 'Grille client', l: [] };
  if (e.action === 'cli_grille_supprimee') return { t: `Grille client supprimée : ${d.nom}`, i: 'trash', c: 'err', p: 'Copie conservée dans l\'historique', l: [] };
  const l = [], a = d.avant, n = d.apres || {};
  if (!a) l.push('Grille créée');
  else {
    if (a.mode !== d.mode) l.push(`Envoi : ${(CLI.MODES.find(m => m.k === a.mode) || {}).nom} → ${(CLI.MODES.find(m => m.k === d.mode) || {}).nom}`);
    if (JSON.stringify(a.destinataires) !== JSON.stringify(n.destinataires)) l.push(`Destinataires : ${(n.destinataires || []).join(', ') || 'aucun'}`);
    if (JSON.stringify(a.copies) !== JSON.stringify(n.copies)) l.push(`Copies : ${(n.copies || []).join(', ') || 'aucune'}`);
    if (JSON.stringify((a.config && a.config.formats) || []) !== JSON.stringify((n.config && n.config.formats) || [])) l.push(`Fichiers joints : ${CLI.formats(n.config).map(k => CLI.FORMATS.find(f => f.k === k).nom).join(', ')}`);
    if (JSON.stringify((a.config && a.config.mail) || {}) !== JSON.stringify((n.config && n.config.mail) || {})) l.push(`Texte de l'e-mail ${n.config && n.config.mail && (n.config.mail.objet || n.config.mail.corps) ? 'modifié' : 'remis par défaut'}`);
    (n.config && n.config.sections || []).forEach(s => {
      const av = ((a.config && a.config.sections) || []).find(x => x.id === s.id);
      const desc = x => x.lignes.map(li => `${li.palier} : ${x.colonnes.map(k => CLI.decrire(k, li.ajouts[k.id])).join(' / ')}`).join(' ; ');
      if (!av) l.push(`Section ajoutée : ${s.titre}`);
      else if (desc(av) !== desc(s) || av.titre !== s.titre) l.push(`${s.titre} : ${desc(s)}`);
    });
  }
  return { t: `Grille client ${a ? 'modifiée' : 'créée'} : ${d.nom}`, i: 'users', c: '', p: CLI.MODES.find(m => m.k === d.mode) ? `Envoi ${CLI.MODES.find(m => m.k === d.mode).nom.toLowerCase()}` : '', l };
}
