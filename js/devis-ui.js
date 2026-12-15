/* =====================================================================
   Grille tarifaire Hympyr Energies · « Générer un devis » depuis le simulateur (demande de Quentin, 15/12/2026)
   Fenêtre sans défilement : client et adresse de livraison à gauche ; produit, mode et type de paiement,
   montants (majoration des paiements en plusieurs fois comprise) à droite. Le devis prend un numéro en base
   (gt_devis_creer, SQL 58), puis se télécharge en PDF (js/devis-pdf.js) ou part au client depuis contact@
   (fonction Edge gt-simu-envoi, PDF joint).
   Paramètres du simulateur (administrateurs) : modes de paiement, types associés, majorations, plafond TTC
   d'un mode, mentions de l'entreprise, conditions générales.
   Calculs dans js/devis.js. Montants jamais animés.
   ===================================================================== */
'use strict';
const DV = window.GT_DEVIS;
const DEV = { reglages: DV.normaliser(null), absent: false, charge: false, client: null, civilite: 'Madame',
  variante: 0, mode: null, type: null, dernier: null, cle: '' };
const devOv = $('#devisOverlay'), regOv = $('#simRegOverlay');

async function chargerReglagesDevis() {
  const { data, error } = await sb.from('gt_simu_reglages').select('reglages').eq('id', 1).maybeSingle();
  DEV.absent = !!error; DEV.charge = true;
  DEV.reglages = DV.normaliser(data && data.reglages && Object.keys(data.reglages).length ? data.reglages : null);
}

/* ---------- fenêtre du devis ---------- */
const CHAMPS = [['civilite'], ['nom', 'Nom', 'family-name'], ['prenom', 'Prénom', 'given-name'], ['adresse', 'Adresse de livraison', 'off'],
  ['complement', 'Complément (lieu-dit, accès)', 'off'], ['cp', 'Code postal', 'off'], ['ville', 'Ville', 'off'],
  ['email', 'E-mail', 'off'], ['tel', 'Téléphone', 'off'], ['code', 'Code client', 'off']];
const dvChamp = (k, lib, auto, cls = '') => `<label class="dv-f ${cls}"><span>${lib}${['nom', 'adresse', 'cp', 'ville'].includes(k) ? ' <i>*</i>' : ''}</span>
  <input class="in" id="dv_${k}" name="${k}" autocomplete="${auto}" placeholder="${lib.replace(/ \(.*/, "")}" ${k === 'cp' ? 'inputmode="numeric" maxlength="5"' : ''}${k === 'email' ? ' type="email"' : ''}${k === 'tel' ? ' type="tel"' : ''}></label>`;

async function ouvrirDevis() {
  const g = courante(), s = SIM.dernier;
  if (!g || !s || !s.variantes.some(v => v.mode === 'prix')) return;
  if (!DEV.charge) await chargerReglagesDevis();
  if (!DEV.reglages.devis_actif) { toast('Génération de devis désactivée par un administrateur', 'alert'); return; }
  const prix = s.variantes.map((v, i) => ({ v, i })).filter(x => x.v.mode === 'prix');
  if (!prix.some(x => x.i === DEV.variante)) DEV.variante = prix[0].i;
  const R = DEV.reglages;
  if (!DV.trouverMode(R, DEV.mode)) DEV.mode = R.paiements[0].nom;
  if (!DV.trouverType(R, DEV.mode, DEV.type)) DEV.type = DV.trouverMode(R, DEV.mode).types[0].nom;
  const sp = C.SIMU_PRODUITS.find(x => x.k === SIM.produit);
  $('#devisSous').textContent = `${sp.nom} · ${litresFr(s.litres)}${s.urgence ? ' · livraison dans la journée' : ''} · grille du ${C.dateFr(g.debut)}`;
  $('#devisCorps').innerHTML = `
    <form class="dv-grille" id="devisForm" novalidate>
      <section class="dv-col tile" aria-label="Client">
        <span class="label">Client et livraison</span>
        <div class="dv-opts dv-civ" role="radiogroup" aria-label="Civilité">${['Madame', 'Monsieur', 'Société'].map(c => `<button type="button" role="radio" class="dv-opt" data-dv-civ="${c}"><b>${c}</b></button>`).join('')}</div>
        <div class="dv-l2">${dvChamp('nom', 'Nom', 'off')}${dvChamp('prenom', 'Prénom', 'off')}</div>
        ${dvChamp('adresse', 'Adresse de livraison', 'off')}
        ${dvChamp('complement', 'Complément (lieu-dit, accès)', 'off')}
        <div class="dv-l3">${dvChamp('cp', 'Code postal', 'off')}${dvChamp('ville', 'Ville', 'off')}</div>
        <div class="dv-l3b">${dvChamp('email', 'E-mail', 'off')}${dvChamp('tel', 'Téléphone', 'off')}${dvChamp('code', 'Code client', 'off', 'dv-code')}</div>
      </section>
      <section class="dv-col dv-droite" aria-label="Produit et paiement">
        <div class="dv-bloc"><span class="label">Produit</span>
          <div class="dv-opts" role="radiogroup" aria-label="Produit">${prix.map(({ v, i }) => `<button type="button" role="radio" class="dv-opt" data-dv-var="${i}" style="--c:${couleurDe(v.produit)}">
            <span class="pastille" style="background:${couleurDe(v.produit)}"></span><b>${v.additive ? 'Additivé' : 'Ordinaire'}</b><small>${eur(v.total_ttc)} TTC</small></button>`).join('')}</div></div>
        <div class="dv-bloc"><span class="label">Mode de paiement</span><div class="dv-opts" role="radiogroup" aria-label="Mode de paiement" id="dvModes"></div></div>
        <div class="dv-bloc"><span class="label">Type de paiement</span><div class="dv-opts" role="radiogroup" aria-label="Type de paiement" id="dvTypes"></div></div>
        <div class="dv-recap tile" id="dvRecap" aria-live="polite"></div>
      </section>
    </form>
    <div class="dv-actions">
      <span class="dv-note" id="dvNote"></span>
      <button type="button" class="btn ghost mag" data-dv-fermer>${ic('undo')}Retour</button>
      <button type="button" class="btn ghost mag" id="dvPdf">${ic('down')}Télécharger le PDF</button>
      <button type="button" class="btn mag" id="dvEnvoyer">${ic('send')}Envoyer au client</button>
    </div>`;
  const c = DEV.client || { civilite: 'Madame' };
  CHAMPS.slice(1).forEach(([k]) => { $('#dv_' + k).value = c[k] || ''; });
  DEV.civilite = c.civilite || 'Madame';
  dessinerDevis();
  ouvrir(devOv);
  setTimeout(() => $('#dv_nom').focus({ preventScroll: true }), 80);
}

function lireClient() {
  const o = { civilite: DEV.civilite };
  CHAMPS.slice(1).forEach(([k]) => { o[k] = $('#dv_' + k).value; });
  return DV.nettoyerClient(o);
}
function montantsCourants() {
  const s = SIM.dernier, v = s.variantes[DEV.variante], t = DV.trouverType(DEV.reglages, DEV.mode, DEV.type);
  return { v, t, m: DV.montants(v, t, +(courante().tva ?? 20)) };
}

function dessinerDevis() {
  const R = DEV.reglages, mode = DV.trouverMode(R, DEV.mode);
  $$('[data-dv-civ]').forEach(b => b.setAttribute('aria-checked', b.dataset.dvCiv === DEV.civilite));
  $('#dv_prenom').closest('.dv-f').classList.toggle('off', DEV.civilite === 'Société');
  $$('[data-dv-var]').forEach(b => b.setAttribute('aria-checked', +b.dataset.dvVar === DEV.variante));
  $('#dvModes').innerHTML = R.paiements.map(m => `<button type="button" role="radio" class="dv-opt" data-dv-mode="${esc(m.nom)}" aria-checked="${m.nom === DEV.mode}"><b>${esc(m.nom)}</b></button>`).join('');
  $('#dvTypes').innerHTML = mode.types.map(t => `<button type="button" role="radio" class="dv-opt" data-dv-type="${esc(t.nom)}" aria-checked="${t.nom === DEV.type}"><b>${esc(t.nom)}</b>${t.majoration ? `<small>+ ${C.format(t.majoration, 2)} %</small>` : ''}</button>`).join('');
  const { m } = montantsCourants();
  const plafond = DV.horsPlafond(mode, m.total_ttc);
  $('#dvRecap').innerHTML = `
    <dl class="dv-lignes">
      <div><dt>Total HT</dt><dd>${eur(m.total_ht)}</dd></div>
      <div><dt>TVA ${C.format(m.taux_tva, 0)} %</dt><dd>${eur(m.tva)}</dd></div>
      ${m.majoration ? `<div class="maj"><dt>Majoration ${C.format(m.majoration, 2)} % (incluse)</dt><dd>${eur(m.majoration_ttc)} TTC</dd></div>` : ''}
    </dl>
    <div class="dv-ttc"><span>Total TTC</span><b>${eur(m.total_ttc)}</b></div>
    <p class="dv-ech">${plafond ? `<span class="dv-err">${ic('alert')}${esc(mode.nom)} : ${eur(mode.plafond_ttc)} TTC au plus</span>` : esc(DV.texteEcheancier(m))}</p>`;
  $('#dvPdf').disabled = $('#dvEnvoyer').disabled = plafond;
  $('#dvNote').textContent = DEV.absent ? 'Numérotation des devis pas encore installée (SQL 58).' : '';
}

/* Contrôle des champs : marque les erreurs, renvoie le client propre ou null */
function clientValide() {
  const c = lireClient(), err = DV.verifierClient(c);
  CHAMPS.slice(1).forEach(([k]) => $('#dv_' + k).classList.toggle('bad', !!err[k]));
  const k = Object.keys(err)[0];
  if (k) { toast(err[k], 'alert'); $('#dv_' + k).focus(); return null; }
  DEV.client = c;
  return c;
}

/* Enregistre le devis (numéro) ; le même devis resservi tant que rien n'a changé */
async function devisEnregistre(c) {
  const g = courante(), s = SIM.dernier, { v, m } = montantsCourants();
  const p = { grille_id: g.id, produit: SIM.produit, variante: v.produit, litres: s.litres, urgence: s.urgence, client: c, mode: DEV.mode, type: DEV.type, montants: m };
  const cle = JSON.stringify(p);
  if (DEV.dernier && DEV.cle === cle) return DEV.dernier;
  const { data, error } = await sb.rpc('gt_devis_creer', { p });
  if (error) { toast(/gt_devis_creer|function/i.test(error.message) ? 'Devis indisponibles : le SQL 58 n\'est pas encore passé' : error.message, 'alert'); return null; }
  const row = Array.isArray(data) ? data[0] : data;
  DEV.dernier = { id: row.id, numero: row.numero, date: String(row.cree_le).slice(0, 10), fin: g.fin, client: c, produit_nom: v.nom, additive: v.additive,
    litres: s.litres, urgence: s.urgence, ht_l: v.ht_l, ttc_l: v.ttc_l, montants: m, mode: DEV.mode, type: DEV.type, reglages: DEV.reglages, auteur: S.nom || S.email };
  DEV.cle = cle;
  return DEV.dernier;
}

async function pdfDevis(d) {
  const O = GT_PDF.outils; await O.charger();
  const polices = await Promise.all(['Poppins-Regular.ttf', 'Poppins-SemiBold.ttf', 'Poppins-Bold.ttf'].map(O.police));
  const logo = await O.logo(new URL('assets/hympyr-energies-fonce.svg', location.href).href);
  const doc = GT_DEVIS_PDF.dessiner(window.jspdf.jsPDF, d, { polices, logo });
  const uri = doc.output('datauristring');
  return { blob: doc.output('blob'), base64: uri.slice(uri.indexOf(',') + 1), nom: DV.nomFichier(d.numero) };
}

async function avecAttente(b, libelle, fn) {
  const html = b.innerHTML; b.disabled = true; b.innerHTML = `<span class="spin" style="width:16px;height:16px"></span>${libelle}`;
  try { return await fn(); } finally { b.disabled = false; b.innerHTML = html; }
}
async function telechargerDevis() {
  const c = clientValide(); if (!c) return;
  await avecAttente($('#dvPdf'), 'Préparation', async () => {
    const d = await devisEnregistre(c); if (!d) return;
    try { GT_PDF.telecharger(await pdfDevis(d)); toast(`Devis ${d.numero} téléchargé`, 'down'); }
    catch (e) { toast('PDF impossible : vérifiez la connexion puis réessayez', 'alert'); }
  });
}
async function envoyerDevisClient() {
  const c = clientValide(); if (!c) return;
  if (!c.email) { $('#dv_email').classList.add('bad'); $('#dv_email').focus(); toast('Indiquez l\'e-mail du client pour envoyer le devis', 'alert'); return; }
  await avecAttente($('#dvEnvoyer'), 'Envoi', async () => {
    const d = await devisEnregistre(c); if (!d) return;
    let res;
    try {
      const pdf = await pdfDevis(d);
      const { data: { session } } = await sb.auth.getSession();
      const r = await fetch(SB_URL + '/functions/v1/gt-simu-envoi', {
        method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SB_KEY, Authorization: 'Bearer ' + (session && session.access_token) },
        body: JSON.stringify({ devis_id: d.id, email: c.email, pdf: pdf.base64 })
      });
      res = await r.json().catch(() => ({ ok: false, message: r.status === 404 ? 'Envoi pas encore installé (fonction gt-simu-envoi absente).' : `Erreur ${r.status}.` }));
    } catch (e) { res = { ok: false, message: 'Envoi impossible : service d\'envoi injoignable. Réessayez dans un instant ou prévenez un administrateur.' }; }
    if (!res.ok) { toast(res.message || 'Le devis n\'est pas parti', 'alert'); return; }
    toast(`Devis ${d.numero} envoyé à ${res.a}${res.copie ? ' (copie dans votre boîte)' : ''}`, 'send');
    if (typeof chargerJournal === 'function') chargerJournal();
  });
}

devOv.addEventListener('click', e => {
  const civ = e.target.closest('[data-dv-civ]'); if (civ) { DEV.civilite = civ.dataset.dvCiv; dessinerDevis(); return; }
  const va = e.target.closest('[data-dv-var]'); if (va) { DEV.variante = +va.dataset.dvVar; dessinerDevis(); return; }
  const mo = e.target.closest('[data-dv-mode]');
  if (mo) { DEV.mode = mo.dataset.dvMode; const m = DV.trouverMode(DEV.reglages, DEV.mode); if (!DV.trouverType(DEV.reglages, DEV.mode, DEV.type)) DEV.type = m.types[0].nom; dessinerDevis(); return; }
  const ty = e.target.closest('[data-dv-type]'); if (ty) { DEV.type = ty.dataset.dvType; dessinerDevis(); return; }
  if (e.target.closest('[data-dv-fermer]')) { fermer(devOv); return; }
  if (e.target.closest('#dvPdf')) { telechargerDevis(); return; }
  if (e.target.closest('#dvEnvoyer')) { envoyerDevisClient(); }
});
devOv.addEventListener('input', e => { if (e.target.matches('.in')) e.target.classList.remove('bad'); });
devOv.addEventListener('submit', e => e.preventDefault());

/* ---------- paramètres du simulateur (administrateurs) ---------- */
let REG = null;
const ENTREPRISE = [['nom', 'Raison sociale'], ['forme', 'Forme et capital'], ['adresse', 'Adresse'], ['cp_ville', 'Code postal et ville'],
  ['tel', 'Téléphone'], ['email', 'E-mail'], ['site', 'Site'], ['rcs', 'RCS'], ['siret', 'SIRET'], ['tva', 'N° TVA intracommunautaire'],
  ['ape', 'Code APE'], ['banque', 'Banque'], ['rib', 'RIB'], ['iban', 'IBAN'], ['bic', 'BIC']];

async function ouvrirReglagesSimu() {
  if (!S.admin) return;
  await chargerReglagesDevis();
  REG = clone(DEV.reglages);
  dessinerReglages();
  ouvrir(regOv);
}
const etatDevis = on => on ? 'Activée : le bouton « Générer un devis » apparaît dans le simulateur.' : 'Désactivée : le simulateur donne les prix, sans devis.';
function dessinerReglages() {
  $('#regCorps').innerHTML = `${DEV.absent ? `<p class="sim-motif">${ic('alert')}<span>Le SQL 58 n'est pas encore passé : paramètres en lecture seule (valeurs du gabarit).</span></p>` : ''}
    <label class="sim-urg reg-actif tile"><input type="checkbox" id="regDevisActif" role="switch" ${REG.devis_actif ? 'checked' : ''}><span class="sw" aria-hidden="true"><i>${ic('doc')}</i></span>
      <span class="t"><b>Génération de devis</b><small id="regDevisEtat">${etatDevis(REG.devis_actif)}</small></span></label>
    <h3 class="reg-t">Modes et types de paiement</h3>
    <p class="reg-aide">La majoration s'ajoute au total TTC du devis. Plafond : montant TTC au-delà duquel le mode est refusé (espèces : 1 000 €).</p>
    <div class="reg-modes">${REG.paiements.map((m, i) => `
      <div class="tile reg-mode" data-reg-mode="${i}">
        <div class="reg-mode-h">
          <label class="dv-f"><span>Mode</span><input class="in" data-reg="nom" value="${esc(m.nom)}" maxlength="40"></label>
          <label class="dv-f reg-plaf"><span>Plafond TTC (€)</span><input class="in" data-reg="plafond_ttc" inputmode="decimal" value="${m.plafond_ttc === null ? '' : esc(C.format(m.plafond_ttc, 0))}" placeholder="Aucun"></label>
          <button type="button" class="icon-btn" data-reg-suppr-mode="${i}" aria-label="Supprimer le mode ${esc(m.nom)}">${ic('trash')}</button>
        </div>
        <div class="reg-types">${m.types.map((t, j) => `
          <div class="reg-type" data-reg-type="${j}">
            <input class="in" data-reg="t_nom" value="${esc(t.nom)}" maxlength="30" aria-label="Type">
            <label class="reg-mini"><input class="in" data-reg="t_echeances" inputmode="numeric" value="${t.echeances}" aria-label="Nombre d'échéances"><span>échéance${t.echeances > 1 ? 's' : ''}</span></label>
            <label class="reg-mini"><input class="in" data-reg="t_majoration" inputmode="decimal" value="${esc(C.format(t.majoration, 2))}" aria-label="Majoration en %"><span>%</span></label>
            <button type="button" class="icon-btn" data-reg-suppr-type="${j}" aria-label="Supprimer le type ${esc(t.nom)}" ${m.types.length < 2 ? 'disabled' : ''}>${ic('x')}</button>
          </div>`).join('')}
          <button type="button" class="btn ghost sm mag" data-reg-ajout-type>${ic('plus')}Ajouter un type</button>
        </div>
      </div>`).join('')}</div>
    <button type="button" class="btn ghost sm mag" data-reg-ajout-mode>${ic('plus')}Ajouter un mode de paiement</button>
    <h3 class="reg-t">Mentions du devis</h3>
    <div class="reg-ent">${ENTREPRISE.map(([k, lib]) => `<label class="dv-f"><span>${lib}</span><input class="in" data-reg-ent="${k}" value="${esc(REG.entreprise[k])}" maxlength="120"></label>`).join('')}</div>
    <label class="dv-f"><span>Conditions générales de vente</span><textarea class="in" data-reg-txt="cgv" rows="5" maxlength="2000">${esc(REG.cgv)}</textarea></label>
    <label class="dv-f"><span>Mentions particulières</span><textarea class="in" data-reg-txt="mentions" rows="4" maxlength="1200">${esc(REG.mentions)}</textarea></label>`;
  $('#regEnregistrer').disabled = DEV.absent;
}
/* Relit la saisie dans REG (avant d'ajouter/supprimer une ligne, et avant d'enregistrer) */
function lireReglages() {
  $$('[data-reg-mode]', regOv).forEach(el => {
    const m = REG.paiements[+el.dataset.regMode];
    m.nom = $('[data-reg="nom"]', el).value;
    const pl = $('[data-reg="plafond_ttc"]', el).value.replace(/\s/g, '');
    m.plafond_ttc = pl === '' ? null : pl;
    $$('[data-reg-type]', el).forEach(te => {
      const t = m.types[+te.dataset.regType];
      t.nom = $('[data-reg="t_nom"]', te).value; t.echeances = $('[data-reg="t_echeances"]', te).value; t.majoration = $('[data-reg="t_majoration"]', te).value;
    });
  });
  REG.devis_actif = $('#regDevisActif').checked;
  $$('[data-reg-ent]', regOv).forEach(i => { REG.entreprise[i.dataset.regEnt] = i.value; });
  $$('[data-reg-txt]', regOv).forEach(i => { REG[i.dataset.regTxt] = i.value; });
}
async function enregistrerReglagesSimu() {
  lireReglages();
  const propre = DV.normaliser(REG), err = DV.verifierReglages(propre);
  if (err.length) { toast(err[0], 'alert'); return; }
  await avecAttente($('#regEnregistrer'), 'Enregistrement', async () => {
    const { error } = await sb.rpc('gt_simu_reglages_enregistrer', { p: propre });
    if (error) { toast(error.message, 'alert'); return; }
    DEV.reglages = propre; DEV.dernier = null; DEV.cle = '';
    toast(`Paramètres enregistrés · devis ${propre.devis_actif ? 'activés' : 'désactivés'}`);
    fermer(regOv);
    if (!simOv.hidden) dessiner();
    if (typeof chargerJournal === 'function') chargerJournal();
  });
}
regOv.addEventListener('change', e => { if (e.target.id === 'regDevisActif') $('#regDevisEtat').textContent = etatDevis(e.target.checked); });
regOv.addEventListener('click', e => {
  const mEl = e.target.closest('[data-reg-mode]'), mi = mEl ? +mEl.dataset.regMode : -1;
  if (e.target.closest('[data-reg-ajout-mode]')) { lireReglages(); REG.paiements.push({ nom: 'Nouveau mode', plafond_ttc: null, types: [{ nom: 'Comptant', echeances: 1, majoration: 0 }] }); dessinerReglages(); return; }
  const sm = e.target.closest('[data-reg-suppr-mode]');
  if (sm) { lireReglages(); if (REG.paiements.length < 2) { toast('Gardez au moins un mode de paiement', 'alert'); return; } REG.paiements.splice(mi, 1); dessinerReglages(); return; }
  if (e.target.closest('[data-reg-ajout-type]')) { lireReglages(); REG.paiements[mi].types.push({ nom: 'Nouveau type', echeances: 3, majoration: 0 }); dessinerReglages(); return; }
  const st = e.target.closest('[data-reg-suppr-type]');
  if (st) { lireReglages(); REG.paiements[mi].types.splice(+st.dataset.regSupprType, 1); dessinerReglages(); return; }
  if (e.target.closest('#regEnregistrer')) enregistrerReglagesSimu();
});
