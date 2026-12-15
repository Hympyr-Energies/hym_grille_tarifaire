/* =====================================================================
   Grille tarifaire Hympyr Energies · simulateur de prix (15/12/2026)
   Hub en fenêtre : 1. le produit, 2. le volume, 3. le prix de l'ordinaire et de sa variante additivée,
   au litre, au m³ et au total, en HT et en TTC, avec un texte prêt à coller pour le client.
   Le calcul est dans js/calcul.js (C.simuler) : il lit les prix de la grille en vigueur, il n'en calcule pas.
   Ouvert depuis le bouton « Simuler un prix » de la grille interne, la recherche (Ctrl K) et le menu mobile.
   ===================================================================== */
'use strict';
const SIM = { produit: store.get('gt-sim-produit', 'fioul'), saisie: '', urgence: false, dernier: null };
const VOLUMES_RAPIDES = [500, 1000, 1500, 2000, 3000];
const couleurDe = k => (C.PRODUITS.find(p => p.k === k) || C.AUTRES.find(a => a.k === k) || {}).couleur || 'var(--muted)';
const litresFr = n => C.format(n, 0) + ' L';
const parLitre = n => C.format(n, 4) + ' €';

function ouvrirSimulateur() {
  const g = courante();
  if (!g) { toast('Aucune grille en vigueur : enregistrez d\'abord une grille', 'alert'); return; }
  $('#simGrille').textContent = `Grille en vigueur · du ${C.dateFr(g.debut)} au ${C.dateFr(g.fin)}`;
  const urgPossible = C.palierDepannage(C.paliersDe(g)) >= 0;
  if (!urgPossible) SIM.urgence = false;
  $('#simCorps').innerHTML = `
    <div class="sim-etape"><span class="sim-n">1</span><h3>Produit</h3></div>
    <div class="sim-prods" role="radiogroup" aria-label="Produit">${C.SIMU_PRODUITS.map(p => `
      <button type="button" class="sim-prod tile" role="radio" data-sim-prod="${p.k}" aria-checked="${p.k === SIM.produit}">
        <b><span class="sim-dots"><span style="background:${couleurDe(p.ordinaire)}"></span><span style="background:${couleurDe(p.additive)}"></span></span>${esc(p.nom)}</b><small>${esc(p.sous)}</small></button>`).join('')}</div>
    <div class="sim-etape"><span class="sim-n">2</span><h3>Volume souhaité</h3></div>
    <div class="sim-vol">
      <div class="sim-vol-l"><div class="money"><input class="in big" id="simVol" inputmode="decimal" autocomplete="off" placeholder="1 000" value="${esc(SIM.saisie)}" aria-label="Volume souhaité, en litres" aria-describedby="simVolAide"><em>litres</em></div>
      <div class="sim-rapides" aria-label="Volumes courants">${VOLUMES_RAPIDES.map(v => `<button type="button" class="chip wait" data-sim-vol="${v}">${litresFr(v)}</button>`).join('')}</div></div>
      <span class="hint" id="simVolAide">En litres, ou en m³ avec l'unité (« 1,5 m3 »).</span>
      ${urgPossible ? `<label class="envoi-case sim-urg"><input type="checkbox" id="simUrg" ${SIM.urgence ? 'checked' : ''}><span><b>Urgence, livraison dans la journée</b> <span>Forfait dépannage : tarif du palier 100 à 499 litres, quel que soit le volume</span></span></label>` : ''}
    </div>
    <div class="sim-etape"><span class="sim-n">3</span><h3>Prix</h3><span id="simPalier"></span></div>
    <div id="simRes" class="sim-res" aria-live="polite"></div>`;
  ouvrir($('#simOverlay'));
  rendreSimulation(false);
  setTimeout(() => { const i = $('#simVol'); if (i) { i.focus(); i.select(); } }, 80);
}

function rendreSimulation(anime = true) {
  const g = courante(), box = $('#simRes'); if (!g || !box) return;
  const litres = C.lireVolume(SIM.saisie), vide = !String(SIM.saisie).trim();
  $('#simVol').classList.toggle('bad', !vide && litres === null);
  const pal = $('#simPalier');
  if (litres === null) {
    SIM.dernier = null; pal.innerHTML = '';
    box.innerHTML = `<div class="sim-vide">${vide ? 'Indiquez le volume souhaité par le client : le prix s\'affiche aussitôt.' : `Volume illisible. Exemples : « 1500 », « 1 500 L », « 1,5 m3 » (jusqu'à ${C.format(C.VOLUME_MAX_L, 0)} litres).`}</div>`;
    return;
  }
  const s = C.simuler(g, SIM.produit, litres, { urgence: SIM.urgence }); SIM.dernier = s;
  pal.innerHTML = s.palier >= 0 ? `<span class="chip ${s.urgence ? 'warn' : ''}">${s.urgence ? ic('bolt') : ''}${esc(s.urgence ? s.libelle : 'Palier ' + s.libelle)}</span>` : '';
  const premier = C.paliersDe(g)[0];
  const motif = s.motif === 'sous_minimum' ? `<p class="sim-motif">${ic('alert')}<span>Moins de ${litresFr(Math.round(premier.min * 1000))} : pas de prix en grille. Demandez au décideur${C.palierDepannage(C.paliersDe(g)) >= 0 ? ', ou cochez l\'urgence si la livraison est pour aujourd\'hui' : ''}.</span></p>`
    : s.motif === 'urgence_indispo' ? `<p class="sim-motif">${ic('alert')}<span>La grille en vigueur n'a pas de palier 100 à 499 litres : pas de forfait dépannage.</span></p>` : '';
  const [o] = s.variantes, prix = s.variantes.some(v => v.mode === 'prix');
  box.innerHTML = motif + `<div class="sim-vars">${s.variantes.map(v => carteVariante(v, s, o)).join('')}</div>
    <div class="sim-pied"><p>${prix ? `Pour ${litresFr(s.litres)}, soit ${C.format(s.m3, 3)} m³. TVA ${C.format(g.tva, 0)} %, prix de la grille en vigueur.` : 'Aucun prix en grille pour cette demande : le décideur fixe le tarif.'}</p>
      <button type="button" class="btn mag" id="simCopier">${ic('copy')}Copier le tarif</button></div>`;
  if (anime && !RM) $$('.sim-var', box).forEach((c, i) => c.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 360, delay: i * 60, easing: EASE, fill: 'backwards' }));
}

function carteVariante(v, s, o) {
  const tete = `<div class="sim-var-h"><span class="pastille" style="background:${couleurDe(v.produit)}"></span><b>${esc(v.nom)}</b>${v.additive ? '<span class="chip">Additivé</span>' : ''}</div>`;
  if (v.mode !== 'prix') return `<article class="sim-var tile dec">${tete}<p class="sim-dec">Demande à décideur</p></article>`;
  const ecart = v.additive && o.mode === 'prix' ? C.arrondi(v.ttc_m3 - o.ttc_m3) : null;
  return `<article class="sim-var tile">${tete}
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
    rendreSimulation(); return;
  }
  const v = e.target.closest('[data-sim-vol]');
  if (v) { SIM.saisie = v.dataset.simVol; $('#simVol').value = C.format(+SIM.saisie, 0); rendreSimulation(); return; }
  if (e.target.closest('#simCopier')) copierSimulation();
});
$('#simOverlay').addEventListener('input', e => {
  if (e.target.id === 'simVol') { SIM.saisie = e.target.value; rendreSimulation(false); }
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
