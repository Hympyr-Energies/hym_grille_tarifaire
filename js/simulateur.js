/* =====================================================================
   Grille tarifaire Hympyr Energies · simulateur de prix (15/12/2026)
   Hub en 3 écrans qui s'enchaînent sans défilement : 1. produit -> 2. volume -> 3. prix
   (ordinaire et variante additivée : totaux TTC et HT en vedette, prix au litre et au m³), copie du tarif
   et envoi du devis au client par e-mail depuis contact@ (fonction Edge gt-simu-envoi).
   Le calcul est dans js/calcul.js (C.simuler) : il lit les prix de la grille en vigueur, il n'en calcule pas.
   Prix et montants jamais animés (charte) : seuls les décors bougent (gouttes, cuve, passage d'un écran à l'autre).
   ===================================================================== */
'use strict';
const SIM = { produit: store.get('gt-sim-produit', 'fioul'), saisie: '', urgence: false, dernier: null, max: 6000, etape: 1 };
const VOLUMES_RAPIDES = [500, 1000, 1500, 2000, 3000];
const couleurDe = k => (C.PRODUITS.find(p => p.k === k) || C.AUTRES.find(a => a.k === k) || {}).couleur || 'var(--muted)';
const litresFr = n => C.format(n, 0) + ' L';
const parLitre = n => C.format(n, 4) + ' €';
const ICS = {
  cible: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r=".8"/>',
  fleche: '<path d="M5 12h14M13 6l6 6-6 6"/>'
};
const ics = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICS[n]}</svg>`;
/* Goutte bicolore (ordinaire | additivé), posée dans un cercle blanc pour rester lisible sur le verre */
let nGoutte = 0;
function goutte(c1, c2) {
  const id = 'sg' + (++nGoutte);
  return `<span class="sim-rond"><svg class="sim-goutte" viewBox="0 0 40 48" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" x2="1" y1="0" y2="0">
    <stop offset=".5" stop-color="${c1}"/><stop offset=".5" stop-color="${c2}"/></linearGradient></defs>
    <path d="M20 2C20 2 5 19 5 30a15 15 0 0 0 30 0C35 19 20 2 20 2z" fill="url(#${id})"/>
    <path d="M13 29a7 7 0 0 0 5 8" fill="none" stroke="rgba(255,255,255,.6)" stroke-width="2.6" stroke-linecap="round"/></svg></span>`;
}
const goutteDe = k => { const p = C.SIMU_PRODUITS.find(x => x.k === k); return goutte(couleurDe(p.ordinaire), couleurDe(p.additive)); };

/* Carte d'appel mise en avant sur la grille interne (rendue par renderGrille dans app.js) */
function ctaSimulateur() {
  return `<button type="button" class="sim-cta glass" data-act="simuler" data-st>
    <span class="sim-cta-gouttes">${C.SIMU_PRODUITS.slice(0, 3).map(p => goutteDe(p.k)).join('')}</span>
    <span class="sim-cta-t"><b>Simulateur de prix</b></span>
    <span class="sim-cta-go">${ic('calc')}Simuler un prix<kbd class="kbd">S</kbd></span>
  </button>`;
}

/* Réglette : de 0 à la fin du dernier palier fermé + 1 000 L (6 000 L avec les paliers d'origine) */
function bornesReglette(paliers) {
  const fin = paliers.reduce((m, p) => Math.max(m, p.max === null || p.max === undefined ? p.min : p.max), 0);
  return Math.min(C.VOLUME_MAX_L, Math.max(3000, Math.ceil(fin) * 1000 + 1000));
}

function ouvrirSimulateur() {
  const g = courante();
  if (!g) { toast('Aucune grille en vigueur : enregistrez d\'abord une grille', 'alert'); return; }
  const paliers = C.paliersDe(g), max = bornesReglette(paliers);
  SIM.max = max; SIM.etape = 1;
  $('#simGrille').textContent = `Grille du ${C.dateFr(g.debut)} au ${C.dateFr(g.fin)}`;
  const urgPossible = C.palierDepannage(paliers) >= 0;
  if (!urgPossible) SIM.urgence = false;
  const marques = [...new Set(paliers.map(p => Math.round(p.min * 1000)).filter(l => l > 0 && l < max))];
  $('#simCorps').innerHTML = `
    <nav class="sim-pas" aria-label="Étapes">${['Produit', 'Volume', 'Prix'].map((t, i) => `
      <button type="button" class="sim-pas-b" data-sim-aller="${i + 1}"><span class="sim-n"><b>${i + 1}</b>${ic('check')}</span><span class="t">${t}</span><span class="v" id="simPasV${i + 1}"></span></button>`).join('<span class="sim-pas-l" aria-hidden="true"></span>')}</nav>
    <div class="sim-scene"><div class="sim-rail" id="simRail">
      <section class="sim-ecran" data-ecran="1" aria-label="Produit">
        <div class="sim-prods" role="radiogroup" aria-label="Produit">${C.SIMU_PRODUITS.map(p => `
          <button type="button" class="sim-prod tile" role="radio" data-sim-prod="${p.k}" aria-checked="${p.k === SIM.produit}">
            ${goutteDe(p.k)}<b>${esc(p.nom)}</b><small>${esc(p.sous)}</small></button>`).join('')}</div>
      </section>
      <section class="sim-ecran" data-ecran="2" aria-label="Volume">
        <div class="sim-vol">
          <div class="sim-cuve" aria-hidden="true"><div class="sim-liquide" id="simLiquide"></div>
            ${marques.map(l => `<span class="sim-grad" style="bottom:${(l / max * 100).toFixed(2)}%"></span>`).join('')}
            <span class="sim-cuve-l" id="simCuveL">0 L</span></div>
          <div class="sim-vol-c">
            <div class="money"><input class="in big" id="simVol" inputmode="decimal" autocomplete="off" placeholder="1 000" value="${esc(SIM.saisie)}" aria-label="Volume souhaité, en litres (ou en m³ avec l'unité)"><em>litres</em></div>
            <div class="sim-regle"><div class="sim-piste" aria-hidden="true"></div><input type="range" id="simRange" min="0" max="${max}" step="50" value="0" aria-label="Volume, réglette de 0 à ${C.format(max, 0)} litres">
              <div class="sim-regle-l" aria-hidden="true">${marques.map(l => `<span style="left:${(l / max * 100).toFixed(2)}%">${C.format(l % 100 === 1 ? l - 1 : l, 0)}</span>`).join('')}</div></div>
            <div class="sim-rapides" aria-label="Volumes courants">${VOLUMES_RAPIDES.map(v => `<button type="button" class="chip wait" data-sim-vol="${v}">${litresFr(v)}</button>`).join('')}</div>
            ${urgPossible ? `<label class="sim-urg"><input type="checkbox" id="simUrg" role="switch" ${SIM.urgence ? 'checked' : ''}><span class="sw" aria-hidden="true"><i>${ic('bolt')}</i></span><span class="t"><b>Urgence</b> · livraison dans la journée</span></label>` : ''}
            <button type="button" class="btn lg mag sim-voir" id="simVoir" disabled>Voir le prix${ics('fleche')}</button>
          </div>
        </div>
      </section>
      <section class="sim-ecran" data-ecran="3" aria-label="Prix"><div id="simRes" class="sim-res" aria-live="polite"></div></section>
    </div></div>`;
  ouvrir($('#simOverlay'));
  dessiner(); allerA(1, false);
}

/* ---------- navigation entre les écrans ---------- */
function allerA(n, anime = true) {
  const litres = C.lireVolume(SIM.saisie);
  if (n === 3 && litres === null) n = 2;
  SIM.etape = n;
  const rail = $('#simRail');
  rail.style.transition = anime && !RM ? '' : 'none';
  rail.style.transform = `translateX(${-(n - 1) * 100}%)`;
  if (!anime || RM) requestAnimationFrame(() => { rail.style.transition = ''; });
  $$('.sim-ecran').forEach(e => { const on = +e.dataset.ecran === n; e.inert = !on; e.classList.toggle('on', on); });
  $$('.sim-pas-b').forEach(b => {
    const k = +b.dataset.simAller;
    b.classList.toggle('on', k === n);
    b.classList.toggle('fait', k < n || (k === 3 && n === 3 && !!SIM.dernier));
    b.disabled = k === 3 && litres === null;
    b.setAttribute('aria-current', k === n ? 'step' : 'false');
  });
  setTimeout(() => {
    if (n === 1) { const b = $('.sim-prod[aria-checked="true"]'); if (b) b.focus({ preventScroll: true }); }
    if (n === 2) { const i = $('#simVol'); i.focus({ preventScroll: true }); i.select(); }
    if (n === 3) { const b = $('#simCopier'); if (b) b.focus({ preventScroll: true }); }
  }, anime && !RM ? 380 : 30);
}

/* ---------- rendu ---------- */
function segmentsReglette(g, max) {
  const sp = C.SIMU_PRODUITS.find(x => x.k === SIM.produit), paliers = C.paliersDe(g);
  const chiffre = i => (g.lignes || []).some(l => l.produit === sp.ordinaire && l.palier === i && l.mode !== 'decideur' && l.ttc !== null);
  const pc = l => (Math.min(l, max) / max * 100).toFixed(2) + '%';
  const segs = []; let pos = 0;
  paliers.forEach((p, i) => {
    const a = Math.round(p.min * 1000), b = p.max === null || p.max === undefined ? max : Math.round(p.max * 1000) + 1;
    if (a > pos) segs.push(`<span class="vide" style="left:${pc(pos)};width:calc(${pc(a)} - ${pc(pos)})"></span>`);
    segs.push(`<span class="${chiffre(i) ? 'ok' : 'dec'}" style="left:${pc(a)};width:calc(${pc(b)} - ${pc(a)})"></span>`); pos = b;
  });
  if (pos < max) segs.push(`<span class="vide" style="left:${pc(pos)};right:0"></span>`);
  return segs.join('');
}

function dessiner() {
  const g = courante(); if (!g) return;
  const sp = C.SIMU_PRODUITS.find(x => x.k === SIM.produit), max = SIM.max, corps = $('#simCorps');
  const litres = C.lireVolume(SIM.saisie), vide = !String(SIM.saisie).trim();
  corps.style.setProperty('--sim-c', couleurDe(sp.ordinaire));
  // écran 2 : saisie, cuve, réglette
  $('#simVol').classList.toggle('bad', !vide && litres === null);
  $('#simLiquide').style.transform = `scaleY(${litres ? Math.min(1, litres / max).toFixed(4) : 0})`;
  $('#simCuveL').textContent = litres ? litresFr(litres) : '0 L';
  const r = $('#simRange'); if (document.activeElement !== r) r.value = litres ? Math.min(litres, max) : 0;
  const piste = $('.sim-piste', corps);
  if (piste.dataset.p !== SIM.produit) { piste.innerHTML = segmentsReglette(g, max); piste.dataset.p = SIM.produit; }
  $('#simVoir').disabled = litres === null;
  // résumé dans les étapes
  $('#simPasV1').textContent = sp.nom;
  $('#simPasV2').textContent = litres ? litresFr(litres) + (SIM.urgence ? ' · urgence' : '') : '';
  // écran 3 : prix
  const box = $('#simRes');
  if (litres === null) { SIM.dernier = null; $('#simPasV3').textContent = ''; box.innerHTML = ''; return; }
  const s = C.simuler(g, SIM.produit, litres, { urgence: SIM.urgence }); SIM.dernier = s;
  $('#simPasV3').textContent = s.palier >= 0 ? (s.urgence ? 'Dépannage' : 'Palier ' + s.libelle) : '';
  const prix = s.variantes.some(v => v.mode === 'prix');
  const premier = C.paliersDe(g)[0];
  const motif = s.motif === 'sous_minimum' ? `<p class="sim-motif">${ic('alert')}<span>Moins de ${litresFr(Math.round(premier.min * 1000))} : pas de prix en grille.</span></p>`
    : s.motif === 'urgence_indispo' ? `<p class="sim-motif">${ic('alert')}<span>Pas de forfait dépannage dans la grille en vigueur.</span></p>` : '';
  const suiv = s.urgence ? null : C.palierSuivant(g, SIM.produit, litres);
  const astuce = suiv ? `<button type="button" class="sim-astuce" data-sim-vol="${suiv.litres}">${ics('cible')}<span class="t">+ ${litresFr(suiv.manque)} → <b>${parLitre(suiv.ttc_l)}</b> TTC le litre${suiv.gain_l ? ` (− ${C.format(suiv.gain_l, 4)} €)` : ''}</span><span class="go">Passer à ${litresFr(suiv.litres)}${ics('fleche')}</span></button>` : '';
  box.innerHTML = `${motif}<div class="sim-vars">${s.variantes.map(carteVariante).join('')}</div>${astuce}
    <div class="sim-actions" id="simActions">
      <button type="button" class="btn ghost mag" id="simCopier" ${prix ? '' : 'disabled'}>${ic('copy')}Copier le tarif</button>
      <button type="button" class="btn mag" id="simMail" ${prix ? '' : 'disabled'}>${ic('mail')}Envoyer par mail</button>
    </div>
    <form class="sim-envoi" id="simEnvoi" hidden novalidate>
      <div class="money"><input class="in" type="email" id="simEmail" autocomplete="off" placeholder="client@exemple.fr" aria-label="E-mail du client"><em>${ic('mail')}</em></div>
      <button type="button" class="btn ghost mag" id="simEnvoiAnnuler">Annuler</button>
      <button type="submit" class="btn mag" id="simEnvoiOk">${ic('send')}Envoyer</button>
    </form>`;
}

function carteVariante(v) {
  const tete = `<div class="sim-var-h"><span class="pastille" style="background:${couleurDe(v.produit)}"></span><b>${esc(v.nom)}</b>${v.additive ? '<span class="chip">Additivé</span>' : ''}</div>`;
  if (v.mode !== 'prix') return `<article class="sim-var tile dec" style="--c:${couleurDe(v.produit)}">${tete}<p class="sim-dec">Demande à décideur</p></article>`;
  return `<article class="sim-var tile" style="--c:${couleurDe(v.produit)}">${tete}
    <div class="sim-total"><span>Total TTC</span><b>${eur(v.total_ttc)}</b></div>
    <div class="sim-total ht"><span>Total HT</span><b>${eur(v.total_ht)}</b></div>
    <dl class="sim-det">
      <div><dt>Au litre</dt><dd>${parLitre(v.ttc_l)} TTC · ${parLitre(v.ht_l)} HT</dd></div>
      <div><dt>Au m³</dt><dd>${eur(v.ttc_m3)} TTC · ${eur(v.ht_m3)} HT</dd></div>
    </dl>
  </article>`;
}

/* ---------- copie et envoi ---------- */
async function copierSimulation() {
  const g = courante(); if (!SIM.dernier || !g) return;
  const texte = C.texteSimulation(SIM.dernier, { fin: g.fin });
  let ok = false;
  try { await navigator.clipboard.writeText(texte); ok = true; } catch (e) { ok = copieClassique(texte); }
  toast(ok ? 'Tarif copié' : 'Copie impossible : sélectionnez le texte à la main', ok ? 'check' : 'alert');
  const b = $('#simCopier');
  if (ok && b) { b.classList.add('ok'); b.innerHTML = `${ic('check')}Copié`; setTimeout(() => { if (b.isConnected) { b.classList.remove('ok'); b.innerHTML = `${ic('copy')}Copier le tarif`; } }, 1800); }
}
function copieClassique(texte) {
  const t = document.createElement('textarea'); t.value = texte; t.style.position = 'fixed'; t.style.opacity = '0';
  document.body.appendChild(t); t.select();
  let ok = false; try { ok = document.execCommand('copy'); } catch (x) { ok = false; }
  document.body.removeChild(t);
  return ok;
}
function basculerEnvoi(ouvert) {
  const f = $('#simEnvoi'), a = $('#simActions'); if (!f) return;
  const montre = ouvert ? f : a, cache = ouvert ? a : f;
  cache.hidden = true; montre.hidden = false;
  if (!RM) montre.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: EASE });
  if (ouvert) $('#simEmail').focus({ preventScroll: true });
}
const MAIL_CLIENT = /^[^@\s,;<>"']+@[^@\s,;<>"']+\.[a-z]{2,}$/i;
async function envoyerDevis() {
  const g = courante(), i = $('#simEmail'), b = $('#simEnvoiOk');
  const email = i.value.trim().toLowerCase();
  if (!MAIL_CLIENT.test(email)) { i.classList.add('bad'); toast('Adresse e-mail du client invalide', 'alert'); i.focus(); return; }
  i.classList.remove('bad');
  if (!g || !SIM.dernier) return;
  const html = b.innerHTML; b.disabled = true; b.innerHTML = '<span class="spin" style="width:16px;height:16px"></span>Envoi';
  let res = { ok: false };
  try {
    const { data: { session } } = await sb.auth.getSession();
    const r = await fetch(SB_URL + '/functions/v1/gt-simu-envoi', {
      method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SB_KEY, Authorization: 'Bearer ' + (session && session.access_token) },
      body: JSON.stringify({ grille_id: g.id, produit: SIM.produit, litres: SIM.dernier.litres, urgence: SIM.urgence, email })
    });
    res = await r.json().catch(() => ({ ok: false, message: r.status === 404 ? 'Envoi pas encore installé (fonction gt-simu-envoi absente).' : `Erreur ${r.status}.` }));
  } catch (e) { res = { ok: false, message: 'Envoi impossible : service d\'envoi injoignable. Réessayez dans un instant ou prévenez un administrateur.' }; }
  b.disabled = false; b.innerHTML = html;
  if (!res.ok) { toast(res.message || 'L\'e-mail n\'est pas parti', 'alert'); return; }
  toast(`Devis envoyé à ${res.a}${res.copie ? ' (copie dans votre boîte)' : ''}`, 'send');
  i.value = ''; basculerEnvoi(false);
  if (typeof chargerJournal === 'function') chargerJournal();
}

/* ---------- événements ---------- */
const simOv = $('#simOverlay');
simOv.addEventListener('click', e => {
  const p = e.target.closest('[data-sim-prod]');
  if (p) {
    SIM.produit = p.dataset.simProd; store.set('gt-sim-produit', SIM.produit);
    $$('[data-sim-prod]').forEach(x => x.setAttribute('aria-checked', x === p));
    if (!RM) $('.sim-rond', p).animate([{ transform: 'scale(.86)' }, { transform: 'scale(1.1)' }, { transform: 'none' }], { duration: 420, easing: EASE });
    dessiner();
    setTimeout(() => allerA(2), RM ? 0 : 220);   // le produit choisi, on passe seul au volume
    return;
  }
  const a = e.target.closest('[data-sim-aller]');
  if (a && !a.disabled) { allerA(+a.dataset.simAller); return; }
  const v = e.target.closest('[data-sim-vol]');
  if (v) { SIM.saisie = v.dataset.simVol; $('#simVol').value = C.format(+SIM.saisie, 0); dessiner(); allerA(3); return; }
  if (e.target.closest('#simVoir')) { allerA(3); return; }
  if (e.target.closest('#simCopier')) { copierSimulation(); return; }
  if (e.target.closest('#simMail')) { basculerEnvoi(true); return; }
  if (e.target.closest('#simEnvoiAnnuler')) { basculerEnvoi(false); return; }
});
simOv.addEventListener('submit', e => { if (e.target.id === 'simEnvoi') { e.preventDefault(); envoyerDevis(); } });
simOv.addEventListener('input', e => {
  if (e.target.id === 'simVol') { SIM.saisie = e.target.value; dessiner(); }
  if (e.target.id === 'simRange') { const l = +e.target.value; SIM.saisie = l ? String(l) : ''; $('#simVol').value = l ? C.format(l, 0) : ''; dessiner(); }
  if (e.target.id === 'simEmail') e.target.classList.remove('bad');
});
simOv.addEventListener('change', e => { if (e.target.id === 'simUrg') { SIM.urgence = e.target.checked; dessiner(); } });
simOv.addEventListener('keydown', e => {
  if (e.key === 'Enter' && SIM.etape === 2 && e.target.id === 'simVol') { e.preventDefault(); if (C.lireVolume(SIM.saisie) !== null) allerA(3); return; }
  const p = e.target.closest('[data-sim-prod]'); if (!p || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  const l = $$('[data-sim-prod]'), i = l.indexOf(p) + (e.key === 'ArrowRight' ? 1 : -1);
  l[(i + l.length) % l.length].focus(); e.preventDefault();
});
/* Touche S : ouvre le simulateur de partout (hors champ de saisie et hors autre fenêtre) */
addEventListener('keydown', e => {
  if (!S.user || e.metaKey || e.ctrlKey || e.altKey || e.key.toLowerCase() !== 's') return;
  if (e.target.closest('input,textarea,select,[contenteditable]') || $$('.overlay').some(o => !o.hidden)) return;
  e.preventDefault(); ouvrirSimulateur();
});
