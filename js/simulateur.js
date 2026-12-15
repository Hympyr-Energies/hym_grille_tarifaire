/* =====================================================================
   Grille tarifaire Hympyr Energies · simulateur de prix (15/12/2026)
   Hub en fenêtre : 1. le produit, 2. le volume, 3. le prix de l'ordinaire et de sa variante additivée,
   au litre, au m³ et au total, en HT et en TTC, avec un texte prêt à coller pour le client.
   Le calcul est dans js/calcul.js (C.simuler) : il lit les prix de la grille en vigueur, il n'en calcule pas.
   Ouvert depuis la carte « Simulateur de prix » de la grille interne, la touche S, la recherche (Ctrl K) et le menu mobile.

   Côté ludique (sans jamais ralentir la lecture du prix, outil utilisé pendant un appel client) :
   gouttes de couleur des produits, cuve qui se remplit au volume, réglette des paliers, étapes cochées,
   et une incitation « plus que 200 L pour le palier suivant ». Les prix et montants ne sont JAMAIS animés
   (règle de la charte) : ils s'affichent tout de suite, seuls les décors bougent.
   ===================================================================== */
'use strict';
const SIM = { produit: store.get('gt-sim-produit', 'fioul'), saisie: '', urgence: false, dernier: null, max: 6000 };
const VOLUMES_RAPIDES = [500, 1000, 1500, 2000, 3000];
const couleurDe = k => (C.PRODUITS.find(p => p.k === k) || C.AUTRES.find(a => a.k === k) || {}).couleur || 'var(--muted)';
const litresFr = n => C.format(n, 0) + ' L';
const parLitre = n => C.format(n, 4) + ' €';
const ICS = {
  cible: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r=".8"/>',
  fleche: '<path d="M5 12h14M13 6l6 6-6 6"/>'
};
const ics = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICS[n]}</svg>`;
/* Goutte bicolore : moitié gauche = ordinaire, moitié droite = additivé */
let nGoutte = 0;
function goutte(c1, c2, cls = 'sim-goutte') {
  const id = 'sg' + (++nGoutte);
  return `<svg class="${cls}" viewBox="0 0 40 48" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" x2="1" y1="0" y2="0">
    <stop offset=".5" stop-color="${c1}"/><stop offset=".5" stop-color="${c2}"/></linearGradient></defs>
    <path d="M20 2C20 2 5 19 5 30a15 15 0 0 0 30 0C35 19 20 2 20 2z" fill="url(#${id})"/>
    <path d="M13 29a7 7 0 0 0 5 8" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="2.6" stroke-linecap="round"/></svg>`;
}

/* Carte d'appel mise en avant sur la grille interne (rendue par renderGrille dans app.js) */
function ctaSimulateur() {
  return `<button type="button" class="sim-cta glass" data-act="simuler" data-st>
    <span class="sim-cta-gouttes">${C.SIMU_PRODUITS.slice(0, 3).map(p => goutte(couleurDe(p.ordinaire), couleurDe(p.additive))).join('')}</span>
    <span class="sim-cta-t"><span class="label">Client au téléphone ?</span><b>Simulateur de prix</b><small>Le produit, le volume : le prix au litre et le total s'affichent, en HT et en TTC.</small></span>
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
  SIM.max = max;
  $('#simGrille').textContent = `Grille en vigueur · du ${C.dateFr(g.debut)} au ${C.dateFr(g.fin)}`;
  const urgPossible = C.palierDepannage(paliers) >= 0;
  if (!urgPossible) SIM.urgence = false;
  // graduations de la cuve et de la réglette : début de chaque palier
  const marques = [...new Set(paliers.map(p => Math.round(p.min * 1000)).filter(l => l > 0 && l < max))];
  $('#simCorps').innerHTML = `
    <div class="sim-etape" data-etape="1"><span class="sim-n"><b>1</b>${ic('check')}</span><h3>Produit</h3></div>
    <div class="sim-prods" role="radiogroup" aria-label="Produit">${C.SIMU_PRODUITS.map(p => `
      <button type="button" class="sim-prod tile" role="radio" data-sim-prod="${p.k}" aria-checked="${p.k === SIM.produit}">
        ${goutte(couleurDe(p.ordinaire), couleurDe(p.additive))}<span class="sim-prod-t"><b>${esc(p.nom)}</b><small>${esc(p.sous)}</small></span></button>`).join('')}</div>
    <div class="sim-etape" data-etape="2"><span class="sim-n"><b>2</b>${ic('check')}</span><h3>Volume souhaité</h3></div>
    <div class="sim-vol">
      <div class="sim-cuve" aria-hidden="true"><div class="sim-liquide" id="simLiquide"></div>
        ${marques.map(l => `<span class="sim-grad" style="bottom:${(l / max * 100).toFixed(2)}%"></span>`).join('')}
        <span class="sim-cuve-l" id="simCuveL">0 L</span></div>
      <div class="sim-vol-c">
        <div class="money"><input class="in big" id="simVol" inputmode="decimal" autocomplete="off" placeholder="1 000" value="${esc(SIM.saisie)}" aria-label="Volume souhaité, en litres" aria-describedby="simVolAide"><em>litres</em></div>
        <div class="sim-regle"><input type="range" id="simRange" min="0" max="${max}" step="50" value="0" aria-label="Volume, réglette de 0 à ${C.format(max, 0)} litres">
          <div class="sim-regle-l" aria-hidden="true">${marques.map(l => `<span style="left:${(l / max * 100).toFixed(2)}%">${C.format(l % 100 === 1 ? l - 1 : l, 0)}</span>`).join('')}</div></div>
        <div class="sim-rapides" aria-label="Volumes courants">${VOLUMES_RAPIDES.map(v => `<button type="button" class="chip wait" data-sim-vol="${v}">${litresFr(v)}</button>`).join('')}</div>
        <span class="hint" id="simVolAide">En litres, ou en m³ avec l'unité (« 1,5 m3 »). Réglette : vert = prix en grille, hachuré = demande à décideur.</span>
        ${urgPossible ? `<label class="sim-urg"><input type="checkbox" id="simUrg" role="switch" ${SIM.urgence ? 'checked' : ''}><span class="sw" aria-hidden="true"><i>${ic('bolt')}</i></span><span class="t"><b>Urgence, livraison dans la journée</b><small>Forfait dépannage : tarif du palier 100 à 499 litres, quel que soit le volume</small></span></label>` : ''}
      </div>
    </div>
    <div class="sim-etape" data-etape="3"><span class="sim-n"><b>3</b>${ic('check')}</span><h3>Prix</h3><span id="simPalier" class="sim-pal"></span></div>
    <div id="simRes" class="sim-res" aria-live="polite"></div>`;
  ouvrir($('#simOverlay'));
  rendreSimulation(false);
  setTimeout(() => { const i = $('#simVol'); if (i) { i.focus(); i.select(); } }, 80);
}

/* Fond de la réglette : un segment par palier, plein si la grille a un prix pour l'ordinaire, hachuré sinon */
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

function cocher(n, fait) {
  const e = $(`.sim-etape[data-etape="${n}"]`); if (!e) return;
  if (e.classList.contains('fait') === fait) return;
  e.classList.toggle('fait', fait);
  if (fait && !RM) $('.sim-n', e).animate([{ transform: 'scale(.6)' }, { transform: 'scale(1.18)' }, { transform: 'none' }], { duration: 420, easing: EASE });
}

function rendreSimulation(anime = true) {
  const g = courante(), box = $('#simRes'); if (!g || !box) return;
  const litres = C.lireVolume(SIM.saisie), vide = !String(SIM.saisie).trim();
  $('#simVol').classList.toggle('bad', !vide && litres === null);
  // décor : couleur du produit, cuve, réglette (les seuls éléments qui bougent)
  const sp = C.SIMU_PRODUITS.find(x => x.k === SIM.produit), max = SIM.max;
  const corps = $('#simCorps');
  corps.style.setProperty('--sim-c', couleurDe(sp.ordinaire));
  corps.style.setProperty('--sim-c2', couleurDe(sp.additive));
  $('#simLiquide').style.transform = `scaleY(${litres ? Math.min(1, litres / max).toFixed(4) : 0})`;
  $('#simCuveL').textContent = litres ? litresFr(litres) : '0 L';
  const r = $('#simRange'); if (document.activeElement !== r) r.value = litres ? Math.min(litres, max) : 0;
  r.style.setProperty('--pos', ((litres ? Math.min(litres, max) : 0) / max * 100).toFixed(2) + '%');
  let piste = $('.sim-piste', corps);
  if (!piste) { piste = document.createElement('div'); piste.className = 'sim-piste'; piste.setAttribute('aria-hidden', 'true'); r.before(piste); }
  if (piste.dataset.p !== SIM.produit) { piste.innerHTML = segmentsReglette(g, max); piste.dataset.p = SIM.produit; }
  cocher(1, true); cocher(2, litres !== null);
  const pal = $('#simPalier');
  if (litres === null) {
    SIM.dernier = null; pal.innerHTML = ''; cocher(3, false);
    box.innerHTML = `<div class="sim-vide">${goutte(couleurDe(sp.ordinaire), couleurDe(sp.additive), 'sim-goutte attente')}<span>${vide ? 'Indiquez le volume souhaité par le client : le prix s\'affiche aussitôt.' : `Volume illisible. Exemples : « 1500 », « 1 500 L », « 1,5 m3 » (jusqu'à ${C.format(C.VOLUME_MAX_L, 0)} litres).`}</span></div>`;
    return;
  }
  const s = C.simuler(g, SIM.produit, litres, { urgence: SIM.urgence }); SIM.dernier = s;
  const prix = s.variantes.some(v => v.mode === 'prix');
  cocher(3, prix);
  // Le bouton de copie est en haut de l'étape 3 : visible sans faire défiler la fenêtre
  pal.innerHTML = (s.palier >= 0 ? `<span class="chip ${s.urgence ? 'warn' : ''}">${s.urgence ? ic('bolt') : ''}${esc(s.urgence ? s.libelle : 'Palier ' + s.libelle)}</span>` : '')
    + `<button type="button" class="btn sm mag" id="simCopier">${ic('copy')}Copier le tarif</button>`;
  const premier = C.paliersDe(g)[0];
  const motif = s.motif === 'sous_minimum' ? `<p class="sim-motif">${ic('alert')}<span>Moins de ${litresFr(Math.round(premier.min * 1000))} : pas de prix en grille. Demandez au décideur${C.palierDepannage(C.paliersDe(g)) >= 0 ? ', ou cochez l\'urgence si la livraison est pour aujourd\'hui' : ''}.</span></p>`
    : s.motif === 'urgence_indispo' ? `<p class="sim-motif">${ic('alert')}<span>La grille en vigueur n'a pas de palier 100 à 499 litres : pas de forfait dépannage.</span></p>` : '';
  const suiv = s.urgence ? null : C.palierSuivant(g, SIM.produit, litres);
  const astuce = suiv ? `<button type="button" class="sim-astuce" data-sim-vol="${suiv.litres}">${ics('cible')}<span class="t">Plus que <b>${litresFr(suiv.manque)}</b> pour le palier ${esc(suiv.libelle)} : <b>${parLitre(suiv.ttc_l)}</b> TTC le litre${suiv.gain_l ? `, soit ${C.format(suiv.gain_l, 4)} € de moins par litre` : ''}.</span><span class="go">Passer à ${litresFr(suiv.litres)}${ics('fleche')}</span></button>` : '';
  const [o] = s.variantes;
  box.innerHTML = motif + `<div class="sim-vars">${s.variantes.map(v => carteVariante(v, s, o)).join('')}</div>${astuce}
    <p class="sim-pied">${prix ? `Pour ${litresFr(s.litres)}, soit ${C.format(s.m3, 3)} m³. TVA ${C.format(g.tva, 0)} %, prix de la grille en vigueur.` : 'Aucun prix en grille pour cette demande : le décideur fixe le tarif.'}</p>`;
  // Seuls les en-têtes et l'astuce glissent ; les chiffres sont lisibles dès la première image.
  if (anime && !RM) $$('.sim-var-h, .sim-astuce', box).forEach((c, i) => c.animate([{ opacity: .4, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 280, delay: i * 40, easing: EASE }));
}

function carteVariante(v, s, o) {
  const tete = `<div class="sim-var-h"><span class="pastille" style="background:${couleurDe(v.produit)}"></span><b>${esc(v.nom)}</b>${v.additive ? '<span class="chip">Additivé</span>' : ''}</div>`;
  if (v.mode !== 'prix') return `<article class="sim-var tile dec">${tete}<p class="sim-dec">Demande à décideur</p></article>`;
  const ecart = v.additive && o.mode === 'prix' ? C.arrondi(v.ttc_m3 - o.ttc_m3) : null;
  return `<article class="sim-var tile" style="--c:${couleurDe(v.produit)}">${tete}
    <div class="sim-prix"><b>${parLitre(v.ttc_l)}</b><span>TTC le litre</span></div>
    <div class="sim-ht">${parLitre(v.ht_l)} HT le litre</div>
    <dl class="sim-det">
      <div class="tot"><dt>Total ${litresFr(s.litres)}</dt><dd><b>${eur(v.total_ttc)}</b> TTC<small>${eur(v.total_ht)} HT</small></dd></div>
      <div><dt>Au m³</dt><dd>${eur(v.ttc_m3)} TTC · ${eur(v.ht_m3)} HT</dd></div>
    </dl>
    ${ecart === null ? '' : `<p class="sim-ecart">${ecart === 0 ? 'Même prix que l\'ordinaire' : `${ecart > 0 ? '+' : '−'} ${C.format(Math.abs(ecart) / 1000, 4)} € TTC le litre par rapport à l'ordinaire`}</p>`}
  </article>`;
}

async function copierSimulation() {
  const g = courante(); if (!SIM.dernier || !g) return;
  const texte = C.texteSimulation(SIM.dernier, { fin: g.fin });
  let ok = false;
  try { await navigator.clipboard.writeText(texte); ok = true; } catch (e) { ok = copieClassique(texte); }
  toast(ok ? 'Tarif copié : collez-le dans votre e-mail ou votre SMS' : 'Copie impossible : sélectionnez le texte à la main', ok ? 'check' : 'alert');
  const b = $('#simCopier');
  if (ok && b) { b.classList.add('ok'); b.innerHTML = `${ic('check')}Copié`; setTimeout(() => { if (b.isConnected) { b.classList.remove('ok'); b.innerHTML = `${ic('copy')}Copier le tarif`; } }, 1800); }
}
/* Navigateur sans presse-papiers asynchrone : copie par une zone de texte temporaire */
function copieClassique(texte) {
  const t = document.createElement('textarea'); t.value = texte; t.style.position = 'fixed'; t.style.opacity = '0';
  document.body.appendChild(t); t.select();
  let ok = false; try { ok = document.execCommand('copy'); } catch (x) { ok = false; }
  document.body.removeChild(t);
  return ok;
}

/* ---------- événements de la fenêtre ---------- */
$('#simOverlay').addEventListener('click', e => {
  const p = e.target.closest('[data-sim-prod]');
  if (p) {
    if (p.dataset.simProd === SIM.produit) return;
    SIM.produit = p.dataset.simProd; store.set('gt-sim-produit', SIM.produit);
    $$('[data-sim-prod]').forEach(b => b.setAttribute('aria-checked', b === p));
    if (!RM) $('.sim-goutte', p).animate([{ transform: 'scale(.82) rotate(-8deg)' }, { transform: 'scale(1.12) rotate(4deg)' }, { transform: 'none' }], { duration: 460, easing: EASE });
    rendreSimulation(); return;
  }
  const v = e.target.closest('[data-sim-vol]');
  if (v) { SIM.saisie = v.dataset.simVol; $('#simVol').value = C.format(+SIM.saisie, 0); rendreSimulation(); return; }
  if (e.target.closest('#simCopier')) copierSimulation();
});
$('#simOverlay').addEventListener('input', e => {
  if (e.target.id === 'simVol') { SIM.saisie = e.target.value; rendreSimulation(false); }
  if (e.target.id === 'simRange') { const l = +e.target.value; SIM.saisie = l ? String(l) : ''; $('#simVol').value = l ? C.format(l, 0) : ''; rendreSimulation(false); }
});
$('#simOverlay').addEventListener('change', e => {
  if (e.target.id === 'simUrg') { SIM.urgence = e.target.checked; rendreSimulation(); }
});
/* Flèches gauche/droite entre les produits (groupe radio) */
$('#simOverlay').addEventListener('keydown', e => {
  const p = e.target.closest('[data-sim-prod]'); if (!p || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  const l = $$('[data-sim-prod]'), i = l.indexOf(p) + (e.key === 'ArrowRight' ? 1 : -1);
  const n = l[(i + l.length) % l.length]; n.focus(); n.click(); e.preventDefault();
});
/* Touche S : ouvre le simulateur de partout (hors champ de saisie et hors autre fenêtre) */
addEventListener('keydown', e => {
  if (!S.user || e.metaKey || e.ctrlKey || e.altKey || e.key.toLowerCase() !== 's') return;
  if (e.target.closest('input,textarea,select,[contenteditable]') || $$('.overlay').some(o => !o.hidden)) return;
  e.preventDefault(); ouvrirSimulateur();
});
