/* =====================================================================
   Grille tarifaire · Grilles spécifiques (Département du Tarn, cadre de cotation 20MC0353AOO, Colas)
   Demande de Quentin du 10/12/2026 : éditer facilement, depuis l'outil, les tableaux imposés par ces clients,
   chacun avec son propre mode de calcul (js/spec-calcul.js), et produire le fichier Excel au format du client
   (js/spec-xlsx.js, le fichier déposé par l'administrateur sert de modèle).
   - Cotation : seules les valeurs du jour (ou du mois) se saisissent ; tout le reste se calcule.
   - Parité €/$ : taux de référence de la BCE, lu automatiquement chaque jour (SQL 49d-49e), modifiable.
   - TICPE GNR : TICPE GNR TP de la grille interne, en HT, modifiable.
   - Paramètres (administrateurs) : écarts, remises, frais, sites ; envoi : destinataires, copies cachées (Cci, @hympyr.fr),
     fichiers produits (PDF, Excel au format du client, CSV) (SQL 50a-50c). Archives : chaque cotation enregistrée.
   - CSV (js/spec-doc.js). PDF : impression du fichier Excel du client rempli, par Excel en ligne (Microsoft 365,
     fonctions Edge gt-spec-pdf et gt-spec-envoi) ; document contractuel, forme strictement celle du fichier du client.
   Chargé après clients.js (chargerFflate) et avant nav.js.
   ===================================================================== */
'use strict';
const SPC = window.GT_SPEC;
const SPX = window.GT_SPEC_XLSX;
const SPD = window.GT_SPEC_DOC;
const SPM = window.GT_SPEC_MAIL;
const SPE = window.GT_SPEC_ENVOI;
const SPP = window.GT_SPEC_PLATTS;
const SPPM = window.GT_SPEC_PLATTS_MAIL;
// PDF (11/12, Quentin) : document contractuel, rendu STRICTEMENT identique au fichier du client. Aucune mise en page
// refaite : l'Excel du client rempli par l'outil est imprimé par Excel en ligne (site SharePoint dédié, Sites.Selected).
const FORMATS_SPEC = [{ k: 'pdf', nom: 'PDF', ic: 'files' }, { k: 'xlsx', nom: 'Excel', ic: 'xls' }, { k: 'csv', nom: 'CSV', ic: 'csv' }];
const NOMS_PIECES = { pdf: 'PDF', xlsx: 'Excel du client', csv: 'CSV' };
const formatsSpec = s => { const f = Array.isArray(s && s.formats) ? FORMATS_SPEC.map(x => x.k).filter(k => s.formats.includes(k)) : []; return f.length ? f : ['xlsx']; };
I.upload = '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>';
I.euro = '<path d="M17 6.5A6.5 6.5 0 1 0 17 17.5"/><path d="M4 10h9M4 14h9"/>';

const SP = { liste: [], absent: false, sel: store.get('gt-spec-sel', null), cot: [], onglet: 'cotation', ttc: false,
  saisie: null, config: null, dirty: false, parites: [], reglage: null, charge: false, gabarits: {} };

/* ---------- données ---------- */
async function chargerSpec() {
  let r = await sb.from('gt_spec').select('id,nom,modele,config,gabarit_nom,destinataires,copies,formats,logo,ordre,maj_le,maj_par_email').order('ordre').order('id');
  // SQL 50a pas encore exécuté : colonnes d'envoi absentes, le reste fonctionne
  SP.sansEnvoi = !!r.error;
  if (r.error) r = await sb.from('gt_spec').select('id,nom,modele,config,gabarit_nom,destinataires,ordre,maj_le,maj_par_email').order('ordre').order('id');
  SP.absent = !!r.error; SP.liste = r.error ? [] : (r.data || []).map(x => ({ copies: [], formats: ['xlsx'], logo: null, ...x }));
  const p = await sb.from('gt_parite').select('jour,usd_eur,lu_le').order('jour', { ascending: false }).limit(120);
  SP.parites = p.error ? [] : p.data || [];
  const g = await sb.from('gt_parite_reglage').select('heure,lu_le,statut').eq('id', 1).maybeSingle();
  SP.reglage = g.error ? null : g.data;
  // heure d'envoi et destinataires du Test : Réglages communs avec les grilles personnalisées (gt_cli_reglages)
  const rg = await sb.from('gt_cli_reglages').select('heure_jour,essai_a').eq('id', 1).maybeSingle();
  SP.reglages = rg.error ? null : rg.data;
  await chargerPlattsMails();
  if (!SP.liste.some(s => s.id === SP.sel)) SP.sel = SP.liste.length ? SP.liste[0].id : null;
  SP.charge = true;
  await chargerCotations();
}
async function chargerCotations() {
  SP.cot = [];
  if (!SP.sel) return;
  const r = await sb.from('gt_spec_cotations').select('*').eq('spec_id', SP.sel).order('jour', { ascending: false }).order('id', { ascending: false }).limit(60);
  SP.cot = r.error ? [] : r.data || [];
  await chargerEnvois();
}
// journal des e-mails (SQL 51) ; absent tant que le script n'est pas passé : l'envoi l'indique
async function chargerEnvois() {
  SP.envois = []; SP.sansJournal = false;
  if (!SP.sel) return;
  let r = await sb.from('gt_spec_envois').select('id,cotation_id,cible,statut,destinataires,copies,message,par_email,cree_le,declencheur,periode,motif').eq('spec_id', SP.sel).order('cree_le', { ascending: false }).limit(200);
  // SQL 53 pas encore passé : pas d'envoi automatique (colonnes absentes), l'envoi à la main fonctionne
  SP.sansAuto = !!r.error;
  if (r.error) r = await sb.from('gt_spec_envois').select('id,cotation_id,cible,statut,destinataires,copies,message,par_email,cree_le').eq('spec_id', SP.sel).order('cree_le', { ascending: false }).limit(200);
  SP.sansJournal = !!r.error; SP.envois = r.error ? [] : r.data || [];
}
const envoisDe = id => SP.envois.filter(e => e.cotation_id === id);
const envoiClient = id => envoisDe(id).find(e => e.cible === 'client' && e.statut === 'envoye') || null;
const heureEnvoi = () => { const h = SP.reglages && SP.reglages.heure_jour; return typeof CLI === 'object' && CLI.heureValide(h) ? h : '10:00'; };
const heureEnvoiFr = () => (typeof CLI === 'object' ? CLI.heureFr(heureEnvoi()) : heureEnvoi());
const specSel = () => SP.liste.find(s => s.id === SP.sel) || null;
const jourParis = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date());
const tvaSpec = () => (typeof tvaTP === 'function' ? tvaTP() : 20);
// TICPE GNR TP de la grille interne en vigueur (saisie en TTC, convertie en HT)
const ticpeInterne = () => { const g = typeof courante === 'function' ? courante() : null; return g ? SPC.ticpeGnrHt(+g.ticpe_gnr, +g.tva || 20) : null; };
const pariteJour = j => SPC.pariteDu(SP.parites, j);

// copie de travail de la grille choisie : paramètres + saisie pré-remplie (dernière cotation, parité et TICPE du jour)
function preparer() {
  const s = specSel();
  if (!s) { SP.config = SP.saisie = null; return; }
  SP.config = clone(s.config); SP.dirty = false;
  const prev = SP.cot[0] ? SP.cot[0].saisie : s.config.saisie_initiale || null;
  const j = jourParis(), par = pariteJour(j);
  SP.saisie = SPC.nouvelleSaisie(s.modele, prev, { jour: j, parite: par ? par.valeur : null, ticpe_gnr: ticpeInterne() });
  if (s.modele !== 'tarn') { SP.saisie.parite_auto = !!par; SP.saisie.parite_jour = par ? par.jour : null; }
}

/* ---------- formats ---------- */
const nf = (x, d) => SPC.num(x) ? SPC.format(x, d, d) : '';
const inVal = x => SPC.num(x) ? String(x).replace('.', ',') : '';
const DEC = { tarn: 3, ccj: 4, colas: 2 };
const prixAff = (modele, x) => SPC.num(x) ? nf(SP.ttc ? SPC.ttc(x, tvaSpec()) : x, DEC[modele]) : '';
const htTtc = () => SP.ttc ? 'TTC' : 'HT';
const lib = s => String(s || '').replace(/\s*\r?\n\s*/g, ' ').trim();

/* ---------- chemins (data-s = saisie, data-c = paramètres) ---------- */
function lirePath(o, p) { return p.split('.').reduce((a, k) => a == null ? a : a[k], o); }
function ecrirePath(o, p, v) { const k = p.split('.'); let a = o; for (let i = 0; i < k.length - 1; i++) { if (a[k[i]] == null) a[k[i]] = {}; a = a[k[i]]; } a[k[k.length - 1]] = v; }

/* =====================================================================
   RENDU
   ===================================================================== */
function renderSpec() {
  const v = $('#v-spec');
  if (!SP.charge) { v.innerHTML = `<div class="panel glass" data-st><div class="spin" style="width:24px;height:24px;margin:24px auto"></div></div>`; chargerSpec().then(() => { preparer(); if (S.tab === 'spec') { renderSpec(); stagger(v); } }); return; }
  if (SP.absent) {
    v.innerHTML = `${enteteSpec()}<div class="panel glass empty" data-st><span class="ic">${ic('table')}</span><h3>Grilles spécifiques à installer</h3><p>Un administrateur exécute dans Supabase › SQL Editor les scripts <b>49a</b>, <b>49b</b>, <b>49c</b>, <b>49d</b> puis <b>49e</b> (un onglet par fichier), puis recharge la page.</p></div>`;
    return;
  }
  if (!SP.config && specSel()) preparer();
  v.innerHTML = `${enteteSpec()}
    <div class="cl-cartes sp-cartes" data-st>
      ${S.admin ? `<button type="button" class="cl-carte nouvelle mag" data-sp="importer"><span class="cl-carte-ic">${ic('upload')}</span><b>Ajouter une grille</b><small>Déposer le fichier Excel du client</small></button>` : ''}
      ${SP.liste.map(carteSpec).join('')}
      ${!SP.liste.length && !S.admin ? '<p class="muted">Aucune grille spécifique pour le moment.</p>' : ''}
    </div>
    <div id="spCorps">${corpsSpec()}</div>
    <input type="file" id="spFichier" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden>
    <input type="file" id="spPlattsFichier" accept=".csv,.txt,text/csv,text/plain" hidden>`;
  brancherSpec();
}
function enteteSpec() {
  const p = SP.parites[0], r = SP.reglage;
  return `<div class="head glass" data-st>
    <div class="txt"><span class="label">Grilles tarifaires</span><h1 style="margin-top:8px">Grilles spécifiques</h1>
      <p>Les tableaux imposés par certains clients, chacun avec son propre mode de calcul. Saisissez les valeurs du jour ou du mois : l'outil calcule tout le reste et produit le fichier Excel au format du client.</p></div>
    <div class="sp-parite glass">
      <span class="label">Parité USD / EURO · BCE</span>
      <b>${p ? nf(+p.usd_eur, 4) : '—'}</b>
      <span class="hint">${p ? `Taux de référence du ${SPC.dateFr(p.jour)} (USD pour 1 €)` : 'Aucun taux lu pour le moment'}${r ? ` · lecture automatique à ${esc(r.heure.replace(':', ' h '))}, jours ouvrés` : ''}</span>
      ${S.admin && r ? `<div class="sp-parite-a"><button class="btn ghost sm mag" data-sp="parite">${ic('refresh')}Actualiser</button>
        <label class="hint">Heure <input class="in xs" type="time" id="spHeure" value="${esc(r.heure)}"></label></div>` : ''}
    </div></div>`;
}
function carteSpec(s) {
  const M = SPC.MODELES[s.modele] || {};
  const der = s.id === SP.sel ? SP.cot[0] : null;
  return `<button type="button" class="cl-carte mag ${s.id === SP.sel ? 'on' : ''}" data-sp="choisir" data-id="${s.id}" aria-pressed="${s.id === SP.sel}">
    <span class="cl-carte-logo">${s.logo && s.logo.data ? `<img src="${esc(s.logo.data)}" alt="">` : `<span class="cl-carte-ini">${esc((s.nom || '?').trim().slice(0, 2).toUpperCase())}</span>`}</span>
    <b>${esc(s.nom)}</b><small>${esc(M.nom || s.modele)} · ${esc(SPE.FREQUENCES.find(f => f.k === SPE.frequence(s)).nom)}</small>
    <span class="cl-carte-chips">${SPE.mode(s) === 'auto' ? '<span class="chip">Envoi automatique</span>' : '<span class="chip wait">Envoi suspendu</span>'}${der ? `<span class="chip">Dernière : ${esc(libCotation(s.modele, der))}</span>` : s.id === SP.sel ? '<span class="chip wait">Aucune cotation</span>' : ''}</span>
  </button>`;
}
const libCotation = (modele, c) => modele === 'tarn' ? SPC.moisFr((c.saisie && c.saisie.mois) || c.jour.slice(0, 7)) : SPC.dateFr(c.jour);

function corpsSpec() {
  const s = specSel();
  if (!s) return SP.liste.length ? '' : S.admin ? `<div class="panel glass empty" data-st><span class="ic">${ic('upload')}</span><h3>Déposez le premier fichier</h3><p>Ajoutez la grille du Département du Tarn, le cadre de cotation journalière ou le tarif Colas : l'outil reconnaît le tableau et reprend ses paramètres.</p></div>` : '';
  const M = SPC.MODELES[s.modele];
  const ongl = [['cotation', s.modele === 'tarn' ? 'Cotation du mois' : 'Cotation du jour'], ['parametres', 'Paramètres'], ['archives', `Archives (${SP.cot.length})`]];
  return `<div class="panel glass sp-panel" data-st>
    <div class="panel-h"><div><span class="label">${esc(M.nom)} · ${esc(M.frequence)}</span><h2 style="margin-top:4px">${esc(s.nom)}</h2>
        <p>${esc(M.long)}.${s.gabarit_nom ? ` Modèle Excel : ${esc(s.gabarit_nom)}.` : ''}</p></div>
      <div class="btn-row sp-tools"><div class="seg glass glide" id="spOnglets" aria-label="Vue"></div><div class="seg glass glide" id="spTaxe" aria-label="Prix HT ou TTC"></div></div></div>
    <div id="spOnglet">${ongletSpec(s)}</div></div>`;
}
function ongletSpec(s) {
  if (SP.onglet === 'parametres') return parametresSpec(s);
  if (SP.onglet === 'archives') return archivesSpec(s);
  return cotationSpec(s);
}

/* ---------- champs ---------- */
const champNum = (path, lib, unite, { hint = '', dec, cls = '', attrs = '', cible = 's' } = {}) => {
  const v = lirePath(cible === 's' ? SP.saisie : SP.config, path);
  return `<label class="field ${cls}">${lib}<div class="money"><input class="in" data-${cible}="${path}" data-t="n" inputmode="decimal" autocomplete="off" value="${esc(inVal(v))}" ${S.admin ? '' : 'readonly'} ${attrs}><em>${unite}</em></div>${hint ? `<span class="hint">${hint}</span>` : ''}</label>`;
};
const champDate = (path, lib, type = 'date') => `<label class="field">${lib}<input class="in" type="${type}" data-s="${path}" data-t="d" value="${esc(lirePath(SP.saisie, path) || '')}" ${S.admin ? '' : 'readonly'}></label>`;
const celNum = (path, v, { cls = '', cible = 'c', place = '' } = {}) => `<input class="in xs r ${cls}" data-${cible}="${path}" data-t="n" inputmode="decimal" autocomplete="off" value="${esc(inVal(v))}" placeholder="${place}" ${S.admin ? '' : 'readonly'}>`;
const celTxt = (path, v, { cls = '', max = 120 } = {}) => `<input class="in xs ${cls}" data-c="${path}" data-t="t" maxlength="${max}" value="${esc(v || '')}" ${S.admin ? '' : 'readonly'}>`;

/* =====================================================================
   COTATION
   ===================================================================== */
function cotationSpec(s) {
  const err = SPC.verifier(s.modele, SP.config, SP.saisie);
  const corps = { tarn: cotationTarn, ccj: cotationCcj, colas: cotationColas }[s.modele](s);
  return `${corps}
    <div class="sp-pied">
      <div class="sp-err" id="spErr">${listeErreurs(err)}</div>
      <div class="btn-row sp-btns">
        ${boutonsFichiers(s, null, '')}
        ${S.admin ? `<button class="btn ghost mag" data-sp="envoyer-cot" hidden>${ic('send')}Envoyer au client</button>
        <button class="btn mag" data-sp="enregistrer-cot" ${err.length ? 'disabled' : ''}>${ic('check')}Enregistrer la cotation</button>` : ''}
      </div></div>`;
}
// un bouton par fichier choisi dans Paramètres (PDF, Excel au format du client, CSV)
const boutonsFichiers = (s, id, taille) => formatsSpec(s).map(k => { const f = FORMATS_SPEC.find(x => x.k === k);
  const off = k === 'xlsx' && !s.gabarit_nom;
  return `<button class="btn ghost ${taille} mag" data-sp="fichier" data-f="${k}" ${id ? `data-id="${id}"` : ''} ${off ? 'disabled title="Aucun modèle Excel"' : ''}>${ic(f.ic)}${f.nom}</button>`; }).join('');
const listeErreurs = err => err.length ? `<p>${ic('alert')}<span>${err.map(esc).join(' ')}</span></p>` : '';

/* ---------- Tarn ---------- */
function cotationTarn(s) {
  const c = SP.config;
  return `<div class="fields sp-saisie">
      ${champDate('mois', 'Mois de la grille', 'month')}
      ${champDate('date_remise', 'Date de remise de la cotation')}
      ${champDate('date_livraison', 'Date de livraison')}
    </div>
    <h3 class="sp-h3">Prix de base · plus grosse tranche, € HT par litre</h3>
    <div class="fields sp-saisie sp-jaune">${c.produits.map(p => champNum('bases.' + p.id, `${esc(lib(p.libelle))} · ${esc(lib(p.tranches[p.base].libelle))}`, '€ HT / L')).join('')}</div>
    <h3 class="sp-h3">Onglet LOT · prix non remisés, € ${htTtc()} par litre</h3>
    <div class="sp-scroll"><table class="g sp-t"><thead><tr><th>Produit</th><th colspan="4">Tranches de volume (litres)</th></tr></thead><tbody>
      ${c.produits.map(p => `<tr><td class="pal">${esc(lib(p.libelle))}</td>${p.tranches.map((t, i) => `<td class="sp-tr ${i === p.base ? 'base' : ''}"><small>${esc(lib(t.libelle))}</small><b data-o="m:${p.id}:${i}"></b></td>`).join('')}${'<td></td>'.repeat(4 - p.tranches.length)}</tr>`).join('')}
    </tbody></table></div>
    <h3 class="sp-h3">Lots · prix remisés, € ${htTtc()} par litre</h3>
    <div class="sp-lots">${c.lots.map((l, li) => `<article class="sp-lot glass">
      <div class="sp-lot-h"><b>${esc(l.nom)}</b><span class="hint">${esc(l.reference)}</span></div>
      <div class="sp-scroll"><table class="g sp-t"><tbody>${l.produits.map(lp => { const p = c.produits.find(x => x.id === lp.id) || {}; return `<tr><td class="pal">${esc(lib(p.libelle))}</td>${lp.cols.map((_, i) => `<td class="sp-tr"><small>${esc(lib(lp.tranches[i] || ''))}</small><b data-o="l:${li}:${lp.id}:${i}"></b><span class="hint" data-o="lr:${li}:${lp.id}:${i}"></span></td>`).join('')}</tr>`; }).join('')}</tbody></table></div>
    </article>`).join('')}</div>`;
}
function sortiesTarn(res) {
  const o = {}, c = SP.config;
  for (const p of c.produits) res.maitre[p.id].forEach((v, i) => { o[`m:${p.id}:${i}`] = prixAff('tarn', v); });
  res.lots.forEach((l, li) => l.produits.forEach(lp => lp.prix.forEach((v, i) => {
    o[`l:${li}:${lp.id}:${i}`] = prixAff('tarn', lp.remise_prix[i]);
    o[`lr:${li}:${lp.id}:${i}`] = SPC.num(v) ? `${prixAff('tarn', v)} − ${nf(lp.remises[i], 3)} €` : '';
  })));
  return o;
}

/* ---------- CCJ ---------- */
const LIGNES_AFF = [
  ['A', 'Platt\'s en USD / tonne', 3, true], ['B', 'Densité (tonne / m³)', 3, true], ['C', 'Parité USD / EURO', 4, true], ['D', 'Platt\'s en € / m³ · D = A × B × C', 4],
  ['E', 'Taxes pétrolières réglementaires € / m³', 2], ['F', 'Transport routier € / m³', 2], ['G', 'Frais de structure € / m³', 2], ['H', 'Biocarburants € / m³', 2],
  ['PP', 'Prix public € / m³ · PP = D + E + F + G + H', 4], ['R1', 'Remise contractuelle', 4], ['R2', 'Remise conjoncturelle', 4, true],
  ['PN', 'Prix net € / m³ · PN = PP × R1 × R2', 4], ['L', 'Prix net € / litre', 4]
];
function enTetesCcj(c) {
  const groupes = []; for (const k of c.colonnes) { const g = groupes[groupes.length - 1]; if (g && g.nom === k.groupe) g.n++; else groupes.push({ nom: k.groupe, n: 1 }); }
  return `<tr><th class="sp-fix"></th>${groupes.map(g => `<th colspan="${g.n}" class="c">${esc(lib(g.nom))}</th>`).join('')}</tr>
    <tr><th class="sp-fix">Tranche</th>${c.colonnes.map(k => `<th class="r sp-tranche">${esc(lib(k.tranche))}</th>`).join('')}</tr>`;
}
function cotationCcj(s) {
  const c = SP.config, sa = SP.saisie, par = pariteJour(sa.jour), ti = ticpeInterne();
  const groupes = SPC.PLATTS_CCJ.filter(g => c.colonnes.some(k => k.platts === g.k));
  return `${blocPlatts(s)}<div class="fields sp-saisie">
      ${champDate('jour', 'Date de la cotation')}
      ${champNum('parite', 'Parité USD / EURO (ligne C)', 'USD / €', { hint: `<span id="spPariteHint">${hintParite(par)}</span>`, cls: 'sp-j' })}
      ${groupes.map(g => champNum('platts.' + g.k, `Platt's ${esc(g.nom)} (ligne A)`, 'USD / t', { cls: 'sp-j' })).join('')}
      ${c.colonnes.some(k => k.ticpe === 'gnr') ? champNum('ticpe_gnr', 'TICPE GNR TP (ligne E des colonnes GNR)', '€ HT / m³', { hint: ti !== null ? `TICPE GNR TP de la grille interne : ${nf(ti, 2)} € HT par m³` : '' }) : ''}
    </div>
    ${blocR2(c)}
    <p class="hint sp-note">Cellules jaunes : saisies chaque jour. La remise conjoncturelle se saisit par produit ci-dessus (toutes les tranches du produit, avec les prix nets en € ${htTtc()} par litre en direct) ou tranche par tranche dans le tableau. Les autres lignes se règlent dans Paramètres. Prix nets en € ${htTtc()}.</p>
    <div class="sp-scroll"><table class="g sp-t sp-ccj"><thead>${enTetesCcj(c)}</thead><tbody>
      ${LIGNES_AFF.map(([k, l, d, jaune]) => `<tr class="${jaune ? 'jaune' : ''} ${k === 'PN' || k === 'L' ? 'fort' : ''}"><td class="sp-fix"><b>${k}</b> ${esc(l)}</td>${c.colonnes.map(col => k === 'R2'
        ? `<td class="r">${celNum('r2.' + col.id, (sa.r2 || {})[col.id], { cible: 's' })}</td>`
        : `<td class="r" data-o="${k}:${col.id}"></td>`).join('')}</tr>`).join('')}
    </tbody></table></div>`;
}
// Remise conjoncturelle (Quentin, 17/12/2026) : bloc « une case par produit » sous les Platt's, qui recopie la remise
// dans chaque tranche du produit et met le tableau à jour en direct. Les cases du tableau restent modifiables une par une
// (exception sur une tranche) ; un produit aux tranches différentes affiche « valeurs différentes ». Excel et PDF : une case par colonne.
const libGroupeR2 = (c, g) => [...new Set(g.ids.map(id => lib((c.colonnes.find(k => k.id === id) || {}).groupe || id)))].join(' + ');
function etatR2(g) {
  const r2 = SP.saisie.r2 || {}, vals = g.ids.map(id => r2[id]), memes = vals.every(v => v === vals[0]);
  return { memes, v: memes ? vals[0] : null };
}
function blocR2(c) {
  return `<section class="sp-r2 glass"><h3 class="sp-h3">${ic('sliders')}Remise conjoncturelle (ligne R2)<span class="hint">une case par produit, prix nets en direct</span></h3><div class="fields sp-saisie">
    ${SPC.groupesR2(c.colonnes).map(g => { const e = etatR2(g);
      return `<label class="field sp-j">${esc(libGroupeR2(c, g))}<div class="money"><input class="in" data-s="r2g.${g.ids.join(',')}" data-t="n" inputmode="decimal" autocomplete="off" value="${esc(e.memes ? inVal(e.v) : '')}" placeholder="${e.memes ? '' : 'valeurs différentes'}" ${S.admin ? '' : 'readonly'}><em>${g.ids.length > 1 ? g.ids.length + ' tranches' : '1 tranche'}</em></div>${prixR2(c, g)}</label>`; }).join('')}
  </div></section>`;
}
// prix nets qui résultent de la remise, tranche par tranche, sous la case (demande du directeur, 17/12/2026) :
// remplis par majSorties comme le tableau (data-o), surlignés brièvement quand ils changent
const trancheCourte = t => lib(t).replace(/\s*\(inclus\)/gi, '').replace(/^de\s+/i, '').replace(/^au[- ]del[àa] de\s*/i, '> ');
function prixR2(c, g) {
  const cols = g.ids.map(id => c.colonnes.find(k => k.id === id)).filter(Boolean);
  const plusieurs = new Set(cols.map(k => k.groupe)).size > 1;
  return `<ul class="sp-r2p">${cols.map(k => `<li><span>${esc(plusieurs ? lib(k.groupe).replace(/^fioul\s+/i, '') + ' · ' : '')}${esc(trancheCourte(k.tranche))}</span><b data-o="L:${k.id}" data-flash></b></li>`).join('')}</ul>`;
}
// garde le bloc et le tableau d'accord après une saisie dans l'un ou l'autre
function synchroR2() {
  const r2 = SP.saisie.r2 || {};
  for (const el of document.querySelectorAll('input[data-s^="r2."]')) if (el !== document.activeElement) el.value = inVal(r2[el.dataset.s.slice(3)]);
  for (const el of document.querySelectorAll('input[data-s^="r2g."]')) {
    if (el === document.activeElement) continue;
    const e = etatR2({ ids: el.dataset.s.slice(4).split(',') });
    el.value = e.memes ? inVal(e.v) : ''; el.placeholder = e.memes ? '' : 'valeurs différentes';
  }
}
function hintParite(par) {
  const sa = SP.saisie;
  if (sa.parite_auto && par) return `Taux BCE du ${SPC.dateFr(par.jour)}`;
  return `Saisie à la main${par ? ` · <button type="button" class="lien" data-sp="bce">reprendre la BCE (${nf(par.valeur, 4)})</button>` : ''}`;
}
function sortiesCcj(res) {
  const o = {};
  for (const col of res.colonnes) for (const [k, , d] of LIGNES_AFF) {
    if (k === 'R2') continue;
    const v = col[k];
    o[`${k}:${col.id}`] = (k === 'PN' || k === 'L') ? (SPC.num(v) ? nf(SP.ttc ? SPC.ttc(v, tvaSpec()) : v, d) : '') : nf(v, d);
  }
  return o;
}

/* ---------- fichier Platt's reçu par e-mail sur cotation@ (demande de Quentin du 18/12/2026) ----------
   La fonction Edge gt-platts-mail relève la boîte toutes les 10 minutes en semaine et enregistre chaque e-mail du
   fournisseur (gt_platts_mails, SQL 61a). Le fichier du jour est proposé ici exactement comme un import à la main. */
async function chargerPlattsMails() {
  SP.plattsMails = [];
  if (!SPPM) return;
  const r = await sb.from('gt_platts_mails').select('id,recu_le,jour,expediteur,objet,piece_nom,valeurs,date_fichier,alertes,statut')
    .gte('jour', jourParis()).order('recu_le', { ascending: false }).limit(20);
  SP.plattsMails = r.error ? [] : r.data || []; // SQL 61a pas encore passé : l'import à la main reste disponible
}
// page restée ouverte : l'e-mail du matin apparaît seul (toutes les 5 minutes, sans gêner une saisie en cours)
setInterval(async () => {
  if (document.hidden || !SPPM || !SP.charge || SP.onglet !== 'cotation' || !S.admin) return;
  const avant = (SP.plattsMails || []).map(x => x.id).join();
  await chargerPlattsMails();
  if ((SP.plattsMails || []).map(x => x.id).join() === avant) return;
  const f = document.activeElement;
  if (f && /^(INPUT|SELECT|TEXTAREA)$/.test(f.tagName)) return; // redessiné au prochain changement d'écran
  redessinerOnglet(false);
}, 5 * 60 * 1000);
async function releverPlattsMail(btn) {
  const html = btn.innerHTML; btn.disabled = true; btn.textContent = 'Vérification…';
  let res = { ok: false, message: '' };
  try {
    const { data: { session } } = await sb.auth.getSession();
    const r = await fetch(SB_URL + '/functions/v1/gt-platts-mail', {
      method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SB_KEY, Authorization: 'Bearer ' + (session && session.access_token) },
      body: JSON.stringify({ action: 'relever' })
    });
    res = await r.json().catch(() => ({ ok: false, message: r.status === 404 ? 'Relève pas encore installée (fonction gt-platts-mail absente).' : `Erreur ${r.status}.` }));
  } catch (e) { res = { ok: false, message: msgErreur(e, res.message) }; }
  btn.disabled = false; btn.innerHTML = html;
  toast(res.message || (res.ok ? 'Boîte vérifiée' : 'Vérification impossible'), res.ok ? undefined : 'alert');
  await chargerPlattsMails(); redessinerOnglet(false);
}

/* ---------- fichier Platt's (demande de Quentin du 17/12/2026) ----------
   Un seul import par jour sert aux deux grilles Platt's (CCJ et Colas) : le dernier fichier lu est gardé dans le navigateur
   (gt-spec-platts) et proposé sur l'autre grille. Rien n'est rempli sans l'aperçu validé ; la cotation reste à enregistrer. */
const plattsManuel = () => { const p = store.get('gt-spec-platts', null); return p && p.lu_jour === jourParis() && p.valeurs ? p : null; };
// le plus récent du fichier importé à la main et du fichier reçu par e-mail (18/12)
const plattsDuJour = () => SPPM ? SPPM.aProposer(SP.plattsMails, plattsManuel(), jourParis()) : plattsManuel();
const heureFr = iso => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
function anomaliePlatts(p) {
  const a = SPPM && SPPM.anomalie(SP.plattsMails, jourParis());
  if (!a || (p && p.source !== 'mail' && String(p.lu_le) > String(a.recu_le))) return '';
  const al = (a.alertes || []).map(t => `<li>${esc(t)}</li>`).join('');
  return `<p class="sp-platts-al"><b>E-mail Platt's de ${heureFr(a.recu_le)} non repris</b> (${esc(a.expediteur)}, « ${esc(a.objet || '')} »)${p ? ' : le fichier proposé ci-dessous est plus ancien.' : '.'}</p>${al ? `<ul class="sp-platts-al">${al}</ul>` : ''}`;
}
function blocPlatts(s) {
  if (!S.admin || !SPP) return '';
  let p = SP.plattsApercu || plattsDuJour();
  // « Ignorer » : le fichier du jour n'est plus proposé sur cette grille (il le reste sur l'autre)
  if (p && !SP.plattsApercu && SP.plattsIgnore && SP.plattsIgnore[s.id] === p.lu_le) p = null;
  const corr = p ? SPP.correspondance(s.modele, SP.config, p) : [];
  const deja = p && corr.length && corr.every(c => lirePath(SP.saisie, c.chemin) === c.valeur);
  const bouton = `<span class="btn-row"><button type="button" class="btn ghost sm mag" data-sp="platts-mail" title="Relever maintenant la boîte cotation@ (sinon toutes les 10 minutes en semaine)">${ic('refresh')}Vérifier les e-mails</button><button type="button" class="btn ghost sm mag" data-sp="platts">${ic('upload')}Importer le fichier Platt's</button></span>`;
  const anomalie = SP.plattsApercu ? '' : anomaliePlatts(p);
  if (!p) return `<div class="sp-platts glass"><div class="sp-platts-h"><span>${ic('files')}<b>Fichier Platt's</b><span class="hint">CSV du jour (GO, FOD, MOGAS, €/$) : repris automatiquement de l'e-mail du fournisseur (boîte cotation@), ou importé à la main.</span></span>${bouton}</div>${anomalie}</div>`;
  const heure = p.lu_le ? heureFr(p.lu_le) : '';
  const mail = p.source === 'mail';
  const titre = `${esc(p.nom || 'Fichier Platt\'s')}${heure ? ` · ${mail ? 'reçu par e-mail' : 'lu'} à ${heure}` : ''}${mail && p.expediteur ? ` (${esc(p.expediteur)})` : ''}${mail && p.nb > 1 ? ` · ${p.nb} e-mails aujourd'hui, le dernier est proposé` : ''}${p.date ? ` · cotation du ${SPC.dateFr(p.date)}` : ''}`;
  if (deja && !SP.plattsApercu) return `<div class="sp-platts glass ok"><div class="sp-platts-h"><span>${ic('check')}<b>Valeurs du fichier Platt's reprises</b><span class="hint">${titre}</span></span>${bouton}</div>${anomalie}</div>`;
  const nu = SPP.nonUtilises(s.modele, SP.config, p);
  const ecart = (a, b) => SPC.num(a) && SPC.num(b) && b ? (a - b) / Math.abs(b) : null;
  const lignes = corr.map(c => {
    const avant = lirePath(SP.saisie, c.chemin), e = c.source === 'date' ? null : ecart(c.valeur, avant), fort = e !== null && Math.abs(e) > SPE.VARIATION_MAX;
    const aff = v => c.source === 'date' ? (v ? SPC.dateFr(v) : '—') : SPC.num(v) ? nf(v, c.source === 'parite' ? 4 : 2) : '—';
    return `<tr><td>${esc(c.libelle)}</td><td class="hint">${esc((SPP.PRODUITS.find(x => x.k === c.source) || { nom: 'DATE' }).nom)}</td><td class="r"><b>${aff(c.valeur)}</b></td><td class="r hint">${aff(avant)}</td>
      <td class="r ${fort ? 'sp-platts-fort' : 'hint'}">${e === null ? '' : `${e > 0 ? '+' : ''}${nf(e * 100, 1)} %`}</td></tr>`;
  }).join('');
  const alertes = (p.alertes || []).map(a => `<li>${esc(a)}</li>`).join('');
  return `<div class="sp-platts glass">
    <div class="sp-platts-h"><span>${ic('files')}<b>${SP.plattsApercu ? 'Aperçu du fichier Platt\'s' : mail ? 'Cotations Platt\'s du jour reçues' : 'Fichier Platt\'s lu aujourd\'hui'}</b><span class="hint">${titre}</span></span>${bouton}</div>
    ${corr.length ? `<div class="sp-scroll"><table class="g sp-t sp-platts-t"><thead><tr><th>Champ de la cotation</th><th>Fichier</th><th class="r">Nouvelle valeur</th><th class="r">Actuelle</th><th class="r">Écart</th></tr></thead><tbody>${lignes}</tbody></table></div>` : '<p class="hint">Aucune valeur du fichier ne sert à cette grille.</p>'}
    ${nu.length ? `<p class="hint">Non utilisé par cette grille : ${esc(nu.join(', '))}.</p>` : ''}
    ${!p.date && s.modele === 'colas' ? '<p class="hint">Le fichier ne donne pas la date : vérifiez la date de cotation ci-dessous.</p>' : ''}
    ${alertes ? `<ul class="sp-platts-al">${alertes}</ul>` : ''}
    ${anomalie}
    ${corr.length ? `<div class="btn-row"><button type="button" class="btn ghost sm mag" data-sp="platts-annuler">Ignorer</button><button type="button" class="btn sm mag" data-sp="platts-appliquer">${ic('check')}Remplir la cotation</button></div>` : ''}
  </div>`;
}
async function lirePlatts(f) {
  if (!f) return;
  if (f.size > 64 * 1024) return toast('Fichier trop lourd pour un fichier Platt\'s (64 Ko au plus)', 'alert');
  let p;
  try { p = SPP.lire(new Uint8Array(await f.arrayBuffer())); } catch (e) { console.error(e); return toast('Fichier illisible', 'alert'); }
  if (!Object.keys(p.valeurs).length) return toast(p.alertes[0] || 'Aucune valeur reconnue', 'alert');
  const x = { nom: f.name, lu_le: new Date().toISOString(), lu_jour: jourParis(), valeurs: p.valeurs, date: p.date, alertes: p.alertes };
  store.set('gt-spec-platts', x);
  SP.plattsApercu = x; redessinerOnglet(false);
}
function appliquerPlatts() {
  const s = specSel(), p = SP.plattsApercu || plattsDuJour(); if (!s || !p) return;
  SP.saisie = SPP.appliquer(s.modele, SP.config, SP.saisie, p);
  SP.plattsApercu = null; redessinerOnglet(false);
  toast('Cotation remplie avec le fichier Platt\'s : vérifiez puis enregistrez');
}

/* ---------- Colas ---------- */
function cotationColas(s) {
  const c = SP.config, sa = SP.saisie, par = pariteJour(sa.date_cotation), ti = ticpeInterne();
  const plus = c.sites.length && SPC.num(c.differentiels.gazole_plus);
  return `${blocPlatts(s)}<div class="fields sp-saisie sp-3">
      ${champDate('date_cotation', 'Date de cotation')}
      ${champDate('jour', 'Date de livraison')}
      ${champNum('parite', 'Parité €/$', 'USD / €', { hint: `<span id="spPariteHint">${hintParite(par)}</span>`, cls: 'sp-j' })}
      ${champNum('platts_gazole', 'Platt\'s gazole', 'USD / t', { cls: 'sp-j' })}
      ${champNum('platts_gnr', 'Platt\'s gazole non routier', 'USD / t', { cls: 'sp-j' })}
      ${champNum('ticpe_go', 'TICPE gazole', '€ / m³')}
      ${champNum('ticpe_gnr', 'TICPE GNR TP', '€ HT / m³', { hint: ti !== null ? `Grille interne : ${nf(ti, 2)} € HT par m³` : '' })}
    </div>
    <p class="hint sp-note">${esc(c.formule || '')}</p>
    <div class="sp-chiffres"><span>Platt's gazole en € / m³ <b data-o="pgo"></b></span><span>Platt's GNR en € / m³ <b data-o="pgnr"></b></span>
      <span>Site de référence : gazole <b data-o="rgo"></b> · GNR <b data-o="rgnr"></b></span></div>
    <h3 class="sp-h3">Livraison cuve · € ${htTtc()} par m³</h3>
    <div class="sp-scroll"><table class="g sp-t"><thead><tr><th>ID</th><th>Site</th><th>Ville</th><th class="r">Gazole</th>${plus ? '<th class="r">Gazole +</th>' : ''}<th class="r">GNR</th><th class="r">GNR +</th></tr></thead><tbody>
      ${c.sites.map((x, i) => `<tr class="${x.ref ? 'sp-ref' : ''}"><td class="id">${esc(x.id)}</td><td>${esc(x.activite)}</td><td>${esc(x.ville)}</td><td class="r ttc" data-o="s:${i}:gazole"></td>${plus ? `<td class="r" data-o="s:${i}:gazole_plus"></td>` : ''}<td class="r ttc" data-o="s:${i}:gnr"></td><td class="r" data-o="s:${i}:gnr_plus"></td></tr>`).join('')}
    </tbody></table></div>
    ${c.bord ? `<h3 class="sp-h3">Bord à engin · GNR, € ${htTtc()} par m³</h3>
    <div class="sp-scroll"><table class="g sp-t"><thead><tr><th>Département</th><th>Nom</th><th>Zone Platt's</th><th class="r">GNR</th></tr></thead><tbody>
      ${c.bord.lignes.map(l => `<tr><td class="id">${esc(l.dep)}</td><td>${esc(l.nom)}</td><td>${esc(l.zone)}</td><td class="r ttc" data-o="bord"></td></tr>`).join('')}
    </tbody></table></div>` : ''}`;
}
function sortiesColas(res) {
  const o = { pgo: nf(res.part_gazole, 2), pgnr: nf(res.part_gnr, 2), rgo: prixAff('colas', res.ref_gazole), rgnr: prixAff('colas', res.ref_gnr), bord: prixAff('colas', res.bord) };
  res.sites.forEach((x, i) => { for (const k of ['gazole', 'gazole_plus', 'gnr', 'gnr_plus']) o[`s:${i}:${k}`] = prixAff('colas', x[k]); });
  return o;
}

/* mise à jour des cellules calculées, sans redessiner les champs (le curseur reste en place) */
function majSorties() {
  const s = specSel(); if (!s || SP.onglet !== 'cotation') return;
  const res = SPC.calculer(s.modele, SP.config, SP.saisie);
  const o = { tarn: sortiesTarn, ccj: sortiesCcj, colas: sortiesColas }[s.modele](res);
  $$('#spOnglet [data-o]').forEach(el => {
    const k = el.dataset.o, t = k in o ? o[k] : '';
    if (el.hasAttribute('data-flash') && el.textContent && t && el.textContent !== t) { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }
    el.textContent = t;
  });
  const bo = $$('[data-o="bord"]'); bo.forEach(el => { el.textContent = o.bord || ''; });
  const err = SPC.verifier(s.modele, SP.config, SP.saisie);
  const e = $('#spErr'); if (e) e.innerHTML = listeErreurs(err);
  const b = $('[data-sp="enregistrer-cot"]'); if (b) b.disabled = !!err.length;
  // « Envoyer au client » : seulement quand la saisie affichée est celle de la dernière cotation enregistrée
  const ev = $('[data-sp="envoyer-cot"]'); if (ev) { const c = coteeAffichee(); ev.hidden = !c; if (c) ev.dataset.id = c.id; }
}
// comparaison indépendante de l'ordre des clés (la base renvoie le JSON avec ses clés réordonnées)
const canon = o => Array.isArray(o) ? '[' + o.map(canon).join(',') + ']' : o && typeof o === 'object' ? '{' + Object.keys(o).sort().map(k => JSON.stringify(k) + ':' + canon(o[k])).join(',') + '}' : JSON.stringify(o ?? null);
const coteeAffichee = () => SP.cot[0] && canon(SP.cot[0].saisie) === canon(SP.saisie) ? SP.cot[0] : null;

/* =====================================================================
   PARAMÈTRES
   ===================================================================== */
function parametresSpec(s) {
  const corps = { tarn: paramsTarn, ccj: paramsCcj, colas: paramsColas }[s.modele]();
  return `${S.admin ? '' : '<p class="hint sp-note">Lecture seule : seuls les administrateurs modifient les paramètres.</p>'}
    <div class="fields sp-saisie">
      <label class="field">Nom de la grille<input class="in" data-c="__nom" data-t="t" maxlength="80" value="${esc(s.nom)}" ${S.admin ? '' : 'readonly'}></label>
    </div>
    ${envoiSpec(s)}
    ${corps}
    ${S.admin ? `<div class="sp-pied"><div class="btn-row sp-btns">
      <button class="btn ghost mag" data-sp="remplacer">${ic('upload')}Remplacer le modèle Excel</button>
      <button class="btn ghost mag danger-t" data-sp="supprimer">${ic('trash')}Supprimer la grille</button>
      <button class="btn mag" data-sp="enregistrer-par" disabled>${ic('check')}Enregistrer les paramètres</button></div></div>` : ''}`;
}
/* envoi : destinataires, copies cachées, fichiers produits, logo du client */
function envoiSpec(s) {
  if (SP.sansEnvoi) return `<p class="hint sp-note">${ic('alert')} Pour régler les copies cachées, les fichiers et le logo, un administrateur exécute les scripts SQL <b>50a</b>, <b>50b</b> puis <b>50c</b>.</p>`;
  const ro = S.admin ? '' : 'readonly', fm = SP._fmt || formatsSpec(s);
  return `<h3 class="sp-h3">Envoi et fichiers</h3>
    ${envoiAutoSpec(s)}
    <div class="fields sp-saisie sp-envoi">
      <label class="field wide"><span>Destinataires chez le client <em class="opt">séparés par des virgules</em></span><input class="in" data-c="__dest" data-t="t" value="${esc(SP._dest ?? (s.destinataires || []).join(', '))}" placeholder="adresse@client.fr" inputmode="email" ${ro}></label>
      <label class="field wide"><span>Copies cachées (Cci) <em class="opt">@hympyr.fr, invisibles pour le client</em></span><input class="in" data-c="__cop" data-t="t" value="${esc(SP._cop ?? (s.copies || []).join(', '))}" placeholder="prenom.n@hympyr.fr" inputmode="email" ${ro}></label>
      <div class="field"><span>Fichiers produits</span>
        <div class="cl-formats" role="group" aria-label="Fichiers produits">${FORMATS_SPEC.map(f => `<button type="button" class="cl-format" data-sp="format" data-f="${f.k}" aria-pressed="${fm.includes(f.k)}" ${S.admin ? '' : 'disabled'}>${ic('check')}${f.nom}${f.k === 'xlsx' ? ' (format du client)' : f.k === 'pdf' ? ' (impression du fichier du client)' : ''}</button>`).join('')}</div>
        <span class="hint">L'Excel est le fichier du client, à l'identique (logo compris). Le PDF en est l'impression par Excel, sans aucune mise en page refaite.</span></div>
    </div>
    ${texteMailSpec(s)}
    <input type="file" id="spLogoFichier" accept="image/png,image/jpeg,image/svg+xml,image/webp" hidden>`;
}
/* envoi automatique (config.envoi) : mêmes réglages que les grilles personnalisées */
function envoiAutoSpec(s) {
  const g = { modele: s.modele, config: SP.config }, m = SPE.mode(g), f = SPE.frequence(g), dis = S.admin && !SP.sansAuto ? '' : 'disabled';
  const choix = (k, l, v) => l.map(x => `<button type="button" class="cl-format" data-sp="${k}" data-v="${x.k}" aria-pressed="${x.k === v}" ${dis}>${ic('check')}${x.nom}</button>`).join('');
  const aide = m === 'auto'
    ? `${SPE.FREQUENCES.find(x => x.k === f).aide} Départ chaque jour ouvré à partir de ${heureEnvoiFr()} (heure des Réglages), une seule fois par période, sans rien renvoyer si la cotation est déjà partie. Sans cotation enregistrée, rien ne part${f === 'journaliere' ? ` (rappel possible dans l'écran Rappels)` : ''}. Si un prix varie de plus de 8 %, l'e-mail part seulement à l'équipe, avec « [À VÉRIFIER] ».`
    : SPE.MODES[0].aide;
  return `<div class="fields sp-saisie sp-auto">
      <div class="field"><span>Envoi au client</span><div class="cl-formats" role="group" aria-label="Envoi au client">${choix('envoi-mode', SPE.MODES, m)}</div></div>
      <div class="field"><span>Fréquence</span><div class="cl-formats" role="group" aria-label="Fréquence">${choix('envoi-freq', SPE.FREQUENCES, f)}</div></div>
      <p class="hint wide" id="spAutoAide">${SP.sansAuto ? `${ic('alert')} Envoi automatique pas encore installé : exécuter le script SQL <b>53_specifiques_envoi_auto.sql</b>.` : esc(aide)}</p>
    </div>`;
}
/* e-mail au client (config.mail) : même fenêtre que les grilles personnalisées (objet, balises, texte, aperçu en direct).
   Les champs montrent le texte réellement envoyé ; le texte par défaut est enregistré vide (il suit alors les évolutions du modèle). */
function texteMailSpec(s) {
  const m = SPM.modele(SP.config), ro = S.admin ? '' : 'readonly', off = S.admin ? '' : 'disabled';
  return `<div class="sp-mailbox">
    <div class="panel-h sp-mail-h"><div><h3 class="sp-h3">E-mail au client</h3><p class="hint">Les balises se remplacent à chaque envoi. Le document qui fait foi est le fichier du client en pièce jointe : l'e-mail ne recopie aucun prix. Ligne vide = nouveau paragraphe, **texte** = gras.</p></div>
      ${S.admin ? `<div class="btn-row"><button type="button" class="btn ghost sm mag" data-sp="mail-defaut">${ic('undo')}Texte par défaut</button></div>` : ''}</div>
    <div class="cl-mail">
      <div class="cl-mail-ed">
        <label class="field"><span>Objet</span><input class="in" data-c="mail.objet" data-t="t" maxlength="${SPM.LIMITES.objet}" value="${esc(m.objet)}" ${ro}></label>
        <div class="cl-balises" aria-label="Insérer une balise">${SPM.BALISES.map(b => `<button type="button" class="chip cl-balise" data-sp="balise" data-balise="${b.k}" title="${esc(b.aide)}" ${off}>{${b.k}}</button>`).join('')}</div>
        <label class="field"><span>Texte</span><textarea class="in cl-mail-corps" data-c="mail.corps" data-t="t" rows="14" maxlength="${SPM.LIMITES.corps}" ${ro}>${esc(m.corps)}</textarea></label>
        <small class="hint" id="spMailPb" style="color:var(--err)"></small></div>
      <div class="cl-mail-apercu"><span class="label" id="spMailLib">Aperçu</span><div class="cl-mail-objet" id="spMailObjet"></div><div class="cl-mail-html" id="spMailApercu"></div><small class="hint" id="spMailPj"></small></div>
    </div></div>`;
}
/* aperçu : le même code que l'envoi (js/spec-mail.js), sur la dernière cotation enregistrée, sinon sur la saisie en cours */
function majApercuMailSpec() {
  const box = $('#spMailApercu'), s = specSel(); if (!box || !s) return;
  const pbs = SPM.verifier(SP.config.mail || {});
  $('#spMailPb').textContent = pbs[0] || '';
  box.classList.toggle('pale', !!pbs.length);
  if (pbs.length) return;
  const c = SP.cot[0], cot = c ? { jour: c.jour, saisie: c.saisie } : { jour: SPC.jourCotation(s.modele, SP.saisie) || jourParis(), saisie: SP.saisie || {} };
  $('#spMailLib').textContent = c ? `Aperçu · dernière cotation (${libCotation(s.modele, c)})` : 'Aperçu · cotation en cours';
  const fm = SP._fmt || formatsSpec(s);
  let m;
  try { m = SPM.composer({ grille: { nom: SP._nom ?? s.nom, modele: s.modele, config: SP.config }, cotation: cot, formats: fm, cible: 'client' }); }
  catch (err) { console.error(err); return; }
  $('#spMailObjet').textContent = m.sujet;
  box.innerHTML = m.html;
  $('#spMailPj').textContent = 'Pièces jointes : ' + fm.map(k => NOMS_PIECES[k]).join(', ');
}
let champMailSpec = 'mail.corps';
function insererBaliseSpec(k) {
  const t = $(`[data-c="${champMailSpec}"]`); if (!t || t.readOnly) return;
  const txt = `{${k}}`, a = t.selectionStart ?? t.value.length, b = t.selectionEnd ?? a;
  t.focus(); t.setRangeText(txt, a, b, 'end');
  t.dispatchEvent(new Event('input', { bubbles: true }));
}
function paramsTarn() {
  const c = SP.config;
  return `<h3 class="sp-h3">Onglet LOT · écart de chaque tranche par rapport au prix de base, € par litre</h3>
    <div class="sp-scroll"><table class="g sp-t"><tbody>${c.produits.map((p, pi) => `<tr><td class="pal">${esc(lib(p.libelle))}</td>${p.tranches.map((t, i) => `<td class="sp-tr"><small>${esc(lib(t.libelle))}</small>${i === p.base ? '<span class="chip">Prix de base</span>' : celNum(`produits.${pi}.tranches.${i}.ecart`, t.ecart)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
    <h3 class="sp-h3">Remise de chaque lot, € par litre</h3>
    <div class="sp-lots">${c.lots.map((l, li) => `<article class="sp-lot glass"><div class="sp-lot-h"><b>${esc(l.nom)}</b><span class="hint">${esc(l.reference)}</span></div>
      <div class="sp-scroll"><table class="g sp-t"><tbody>${l.produits.map((lp, pi) => { const p = c.produits.find(x => x.id === lp.id) || {}; return `<tr><td class="pal">${esc(lib(p.libelle))}</td>${lp.remises.map((r, i) => `<td class="sp-tr"><small>${esc(lib(lp.tranches[i] || ''))}</small>${celNum(`lots.${li}.produits.${pi}.remises.${i}`, r)}</td>`).join('')}</tr>`; }).join('')}</tbody></table></div></article>`).join('')}</div>`;
}
function paramsCcj() {
  const c = SP.config;
  const L = [['B', 'Densité (tonne / m³)', 'Ligne jaune, change rarement'], ['E', 'Taxes pétrolières € / m³', 'Colonnes GNR : TICPE de la cotation du jour'], ['F', 'Transport € / m³', 'Révisé chaque trimestre'], ['G', 'Frais de structure € / m³', 'Fixe (bordereau de prix)'], ['H', 'Biocarburants € / m³', 'Révisable sur justificatif'], ['R1', 'Remise contractuelle', 'Fixe (bordereau de prix)']];
  return `<p class="hint sp-note">Une case vide reste vide (elle compte 0 dans le prix public, comme dans le fichier du client).</p>
    <div class="fields sp-saisie"><label class="field">Entreprise<input class="in" data-c="entreprise" data-t="t" maxlength="60" value="${esc(c.entreprise || '')}" ${S.admin ? '' : 'readonly'}></label></div>
    <div class="sp-scroll"><table class="g sp-t sp-ccj"><thead>${enTetesCcj(c)}</thead><tbody>
      ${L.map(([k, l, h]) => `<tr class="${k === 'B' ? 'jaune' : ''}"><td class="sp-fix"><b>${k}</b> ${esc(l)}<small class="hint">${esc(h)}</small></td>${c.colonnes.map((col, i) => `<td class="r">${k === 'E' && col.ticpe === 'gnr' ? '<span class="hint">TICPE GNR</span>' : celNum(`colonnes.${i}.${k}`, col[k])}</td>`).join('')}</tr>`).join('')}
    </tbody></table></div>`;
}
function paramsColas() {
  const c = SP.config;
  return `<h3 class="sp-h3">Différentiels du site de référence et densités</h3>
    <div class="fields sp-saisie sp-3">
      ${champNum('differentiels.gazole', 'Différentiel gazole', '€ / m³', { cible: 'c' })}
      ${champNum('differentiels.gnr', 'Différentiel GNR', '€ / m³', { cible: 'c' })}
      ${champNum('differentiels.gnr_plus', 'Supplément GNR +', '€ / m³', { cible: 'c' })}
      ${champNum('differentiels.gazole_plus', 'Supplément gazole + (vide = pas de prix)', '€ / m³', { cible: 'c' })}
      ${champNum('densites.gazole', 'Densité gazole (à 15 °C)', 't / m³', { cible: 'c' })}
      ${champNum('densites.gnr', 'Densité GNR (à 15 °C)', 't / m³', { cible: 'c' })}
      ${c.bord ? champNum('bord.diff', 'Bord à engin : différentiel', '€ / m³', { cible: 'c' }) + champNum('bord.plus', 'Bord à engin : supplément', '€ / m³', { cible: 'c' }) : ''}
    </div>
    <h3 class="sp-h3">Sites · écart avec le site de référence, € par m³ (vide = produit non livré)</h3>
    <div class="sp-scroll"><table class="g sp-t sp-sites"><thead><tr><th>Réf.</th><th>ID</th><th>Site</th><th>Ville</th><th>CP</th><th class="r">Écart gazole</th><th class="r">Écart GNR</th><th></th></tr></thead><tbody>
      ${c.sites.map((x, i) => `<tr class="${x.ref ? 'sp-ref' : ''}">
        <td><input type="radio" name="spRef" data-sp="ref" data-i="${i}" ${x.ref ? 'checked' : ''} ${S.admin ? '' : 'disabled'} aria-label="Site de référence"></td>
        <td>${celNum(`sites.${i}.id`, x.id, { cls: 'sp-id' })}</td><td>${celTxt(`sites.${i}.activite`, x.activite, { cls: 'wide' })}</td>
        <td>${celTxt(`sites.${i}.ville`, x.ville)}</td><td>${celNum(`sites.${i}.cp`, x.cp, { cls: 'sp-cp' })}</td>
        <td class="r">${x.ref ? '<span class="chip">Référence</span>' : celNum(`sites.${i}.ecarts.gazole`, x.ecarts.gazole, { place: '—' })}</td>
        <td class="r">${x.ref ? '<span class="chip">Référence</span>' : celNum(`sites.${i}.ecarts.gnr`, x.ecarts.gnr, { place: '—' })}</td>
        <td>${S.admin && !x.ref ? `<button class="icon-btn sm mag" data-sp="suppr-site" data-i="${i}" aria-label="Retirer le site ${esc(x.activite)}" title="Retirer le site">${ic('x')}</button>` : ''}</td></tr>`).join('')}
    </tbody></table></div>
    ${S.admin ? `<div style="padding-top:12px"><button type="button" class="lien" data-sp="ajout-site">${ic('plus')}Ajouter un site</button></div>` : ''}`;
}

/* =====================================================================
   ARCHIVES
   ===================================================================== */
function archivesSpec(s) {
  if (!SP.cot.length) return `<div class="empty"><span class="ic">${ic('archive')}</span><h3>Aucune cotation enregistrée</h3><p>Chaque cotation enregistrée est conservée ici avec ses valeurs et ses paramètres du moment.</p></div>`;
  return `<div class="list">${SP.cot.map(c => {
    const d = dateHeure(c.cree_le);
    return `<div class="row sp-arch"><div class="row-t"><b>${esc(libCotation(s.modele, c))} ${puceEnvoi(c)}</b><span class="hint">Enregistrée le ${d.j} à ${d.h}${c.cree_par_email ? ' par ' + esc(c.cree_par_email) : ''} · ${esc(resumeCotation(s.modele, c))}</span>${ligneEnvois(c)}</div>
      <div class="btn-row"><button class="btn ghost sm mag" data-sp="reprendre" data-id="${c.id}">${ic('undo')}Reprendre</button>
        ${boutonsFichiers(s, c.id, 'sm')}
        ${S.admin ? `<button class="btn ghost sm mag" data-sp="essai" data-id="${c.id}" title="Le même e-mail, seulement aux destinataires du Test">${ic('mail')}Essai</button>
        <button class="btn ghost sm mag" data-sp="envoyer" data-id="${c.id}">${ic('send')}Envoyer au client</button>` : ''}
        ${S.admin ? `<button class="icon-btn sm mag" data-sp="suppr-cot" data-id="${c.id}" aria-label="Supprimer la cotation" title="Supprimer">${ic('trash')}</button>` : ''}</div></div>`;
  }).join('')}</div>`;
}
const puceEnvoi = c => { const e = envoiClient(c.id);
  if (!e && envoisDe(c.id).some(x => x.cible === 'equipe' && x.statut === 'envoye')) return '<span class="chip err">À vérifier (variation > 8 %)</span>';
  return e ? `<span class="chip">Envoyée${e.declencheur === 'auto' ? ' (auto)' : ''}</span>` : envoisDe(c.id).some(x => x.cible === 'client' && x.statut === 'echec') ? '<span class="chip err">Échec d\'envoi</span>' : ''; };
function ligneEnvois(c) {
  const l = envoisDe(c.id).filter(e => e.statut !== 'en_cours').slice(0, 3);
  if (!l.length) return '';
  return l.map(e => { const d = dateHeure(e.cree_le);
    return `<span class="hint sp-envoi-l">${ic(e.statut === 'envoye' ? 'send' : 'alert')}${{ essai: 'Essai', equipe: 'Équipe (à vérifier)', rappel: 'Rappel' }[e.cible] || 'Client'}${e.declencheur === 'auto' ? ' · auto' : ''} · ${d.j} à ${d.h} · ${e.statut === 'envoye' ? 'à ' + esc((e.destinataires || []).join(', ')) + (e.copies && e.copies.length ? ` (+ ${e.copies.length} en Cci)` : '') : '<span style="color:var(--err)">' + esc(e.message || 'échec') + '</span>'}${e.par_email ? ' · par ' + esc(e.par_email) : ''}</span>`; }).join('');
}
function resumeCotation(modele, c) {
  const s = c.saisie || {};
  if (modele === 'tarn') return Object.entries(s.bases || {}).map(([k, v]) => `${k.replace('_sup', ' sup.').toUpperCase()} ${nf(v, 3)}`).join(' · ');
  if (modele === 'ccj') return `Parité ${nf(s.parite, 4)} · Platt's ${Object.values(s.platts || {}).map(v => nf(v, 2)).join(' / ')}`;
  return `Parité ${nf(s.parite, 4)} · Platt's gazole ${nf(s.platts_gazole, 2)} · GNR ${nf(s.platts_gnr, 2)}`;
}

/* =====================================================================
   ÉVÉNEMENTS
   ===================================================================== */
function brancherSpec() {
  const s = specSel();
  if (s) {
    seg($('#spOnglets'), [['cotation', s.modele === 'tarn' ? 'Cotation du mois' : 'Cotation du jour'], ['parametres', 'Paramètres'], ['archives', `Archives (${SP.cot.length})`]], SP.onglet, k => changerOnglet(k));
    seg($('#spTaxe'), [['ht', 'HT'], ['ttc', 'TTC']], SP.ttc ? 'ttc' : 'ht', k => { SP.ttc = k === 'ttc'; redessinerOnglet(false); });
    majSorties();
  }
  const v = $('#v-spec');
  v.oninput = surSaisie; v.onchange = surChangement; v.onclick = surClic;
  v.onfocusin = e => { const k = e.target.dataset && e.target.dataset.c; if (k === 'mail.objet' || k === 'mail.corps') champMailSpec = k; };
  majApercuMailSpec();
}
async function changerOnglet(k) {
  if (SP.onglet === 'parametres' && SP.dirty && k !== 'parametres') {
    if (!confirm('Les paramètres modifiés ne sont pas enregistrés. Les abandonner ?')) { redessinerCorps(); return; }
    SP.config = clone(specSel().config); SP.dirty = false; oublierEnvoi();
  }
  SP.onglet = k; await redessinerOnglet(true);
}
function redessinerCorps() { const box = $('#spCorps'); if (!box) return; box.innerHTML = corpsSpec(); brancherSpec(); }
async function redessinerOnglet(anime) {
  const box = $('#spOnglet'), s = specSel(); if (!box || !s) return;
  if (anime) await animOut(box, -4, 140);
  box.innerHTML = ongletSpec(s);
  box.getAnimations().forEach(a => a.cancel());
  if (anime) box.animate([{ opacity: 0, transform: `translateY(${RM ? 0 : 8}px)` }, { opacity: 1, transform: 'none' }], { duration: RM ? 150 : 360, easing: EASE });
  majSorties(); majApercuMailSpec();
  const b = $('[data-sp="enregistrer-par"]'); if (b) b.disabled = !SP.dirty;
}
async function choisirSpec(id) {
  if (SP.dirty && !confirm('Les paramètres modifiés ne sont pas enregistrés. Les abandonner ?')) return;
  SP.sel = id; store.set('gt-spec-sel', id); SP.onglet = 'cotation'; SP.plattsApercu = null;
  const box = $('#spCorps'); await animOut(box, -6, 160);
  await chargerCotations(); preparer();
  $$('.sp-cartes [data-sp="choisir"]').forEach(b => { const on = +b.dataset.id === id; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  box.innerHTML = corpsSpec(); box.getAnimations().forEach(a => a.cancel());
  brancherSpec(); stagger(box);
}

function surSaisie(e) {
  const el = e.target; if (!el.matches('input[data-s],input[data-c],textarea[data-c]')) return;
  const t = el.dataset.t;
  const v = t === 'n' ? (el.value.trim() === '' ? null : SPC.lireNombre(el.value)) : el.value;
  el.classList.toggle('bad', t === 'n' && el.value.trim() !== '' && v === null);
  if (t === 'n' && el.value.trim() !== '' && v === null) return;
  if (el.dataset.s && el.dataset.s.startsWith('r2g.')) {
    const r2 = SP.saisie.r2 || (SP.saisie.r2 = {});
    for (const id of el.dataset.s.slice(4).split(',')) r2[id] = v;
    synchroR2(); majSorties();
  } else if (el.dataset.s) {
    ecrirePath(SP.saisie, el.dataset.s, v);
    if (el.dataset.s.startsWith('r2.')) synchroR2();
    if (el.dataset.s === 'parite') { SP.saisie.parite_auto = false; const h = $('#spPariteHint'); if (h) h.innerHTML = hintParite(pariteJour(dateParite())); }
    majSorties();
  } else {
    const p = el.dataset.c;
    if (p === '__nom' || p === '__dest' || p === '__cop') SP['_' + p.slice(2)] = v; else ecrirePath(SP.config, p, v);
    SP.dirty = true; const b = $('[data-sp="enregistrer-par"]'); if (b) b.disabled = false;
    if (p === '__nom' || p.startsWith('mail.')) majApercuMailSpec();
  }
}
const dateParite = () => specSel().modele === 'colas' ? SP.saisie.date_cotation : SP.saisie.jour;
function surChangement(e) {
  const el = e.target;
  if (el.id === 'spHeure') return reglerHeure(el.value);
  if (el.matches('input[data-sp="ref"]')) return changerReference(+el.dataset.i);
  if (!el.matches('input[data-s][data-t="d"]')) return;
  ecrirePath(SP.saisie, el.dataset.s, el.value);
  if (el.dataset.s === 'mois' && el.value && !SP.saisie.date_remise) SP.saisie.date_remise = el.value + '-01';
  // la parité suit la date tant qu'elle n'a pas été saisie à la main
  const s = specSel();
  if (s.modele !== 'tarn' && (el.dataset.s === 'jour' || el.dataset.s === 'date_cotation')) {
    const par = pariteJour(dateParite());
    if (SP.saisie.parite_auto && par) { SP.saisie.parite = par.valeur; SP.saisie.parite_jour = par.jour; const i = $('input[data-s="parite"]'); if (i) i.value = inVal(par.valeur); }
    const h = $('#spPariteHint'); if (h) h.innerHTML = hintParite(par);
  }
  majSorties();
}
// nouveau site de référence : les écarts et les différentiels sont recalés pour que les prix ne bougent pas
function changerReference(i) {
  const c = SP.config, n = c.sites[i], df = c.differentiels;
  for (const k of ['gazole', 'gnr']) {
    const e0 = SPC.num(n.ecarts[k]) ? n.ecarts[k] : 0;
    if (SPC.num(df[k])) df[k] = SPC.arr(df[k] + e0, 4);
    for (const x of c.sites) if (SPC.num(x.ecarts[k])) x.ecarts[k] = SPC.arr(x.ecarts[k] - e0, 4);
  }
  c.sites.forEach((x, j) => { x.ref = j === i; });
  SP.dirty = true; redessinerOnglet(false);
}
async function surClic(e) {
  const b = e.target.closest('[data-sp]'); if (!b || b.matches('input')) return;
  const a = b.dataset.sp, id = +b.dataset.id;
  if (a === 'choisir') return choisirSpec(id);
  if (a === 'importer') { SP.remplacer = false; $('#spFichier').value = ''; $('#spFichier').onchange = importerFichier; return $('#spFichier').click(); }
  if (a === 'remplacer') { SP.remplacer = true; $('#spFichier').value = ''; $('#spFichier').onchange = importerFichier; return $('#spFichier').click(); }
  if (a === 'parite') return actualiserParite(b);
  if (a === 'platts') { const i = $('#spPlattsFichier'); i.value = ''; i.onchange = () => lirePlatts(i.files[0]); return i.click(); }
  if (a === 'platts-appliquer') return appliquerPlatts();
  if (a === 'platts-mail') return releverPlattsMail(b);
  if (a === 'platts-annuler') { const p = SP.plattsApercu || plattsDuJour(); SP.plattsApercu = null; if (p) (SP.plattsIgnore = SP.plattsIgnore || {})[SP.sel] = p.lu_le; return redessinerOnglet(false); }
  if (a === 'bce') { const par = pariteJour(dateParite()); if (!par) return; SP.saisie.parite = par.valeur; SP.saisie.parite_jour = par.jour; SP.saisie.parite_auto = true; const i = $('input[data-s="parite"]'); if (i) { i.value = inVal(par.valeur); i.classList.remove('bad'); } $('#spPariteHint').innerHTML = hintParite(par); return majSorties(); }
  if (a === 'essai' || a === 'envoyer' || a === 'envoyer-cot') { const c = SP.cot.find(x => x.id === id); return c && envoyerCotation(b, c, a === 'essai' ? 'essai' : 'client'); }
  if (a === 'fichier') { const c = id ? SP.cot.find(x => x.id === id) : null; if (id && !c) return; return exporterFichier(b, b.dataset.f, specSel(), c ? c.config : SP.config, c ? c.saisie : SP.saisie); }
  if (a === 'envoi-mode' || a === 'envoi-freq') {
    const s = specSel(), e = { ...(SP.config.envoi || {}) };
    if (a === 'envoi-mode') e.mode = b.dataset.v; else e.frequence = b.dataset.v;
    if (!e.frequence) e.frequence = SPE.frequence({ modele: s.modele, config: SP.config });
    SP.config.envoi = e; SP.dirty = true;
    const z = $('.sp-auto'); if (z) z.outerHTML = envoiAutoSpec(s);
    const x = $('[data-sp="enregistrer-par"]'); if (x) x.disabled = false; return; }
  if (a === 'balise') return insererBaliseSpec(b.dataset.balise);
  if (a === 'mail-defaut') {
    SP.config.mail = { objet: '', corps: '' };
    $('[data-c="mail.objet"]').value = SPM.MODELE.objet; $('[data-c="mail.corps"]').value = SPM.MODELE.corps;
    SP.dirty = true; const x = $('[data-sp="enregistrer-par"]'); if (x) x.disabled = false;
    majApercuMailSpec(); return toast('Texte par défaut rétabli', 'undo'); }
  if (a === 'format') { const f = b.dataset.f, l = SP._fmt || formatsSpec(specSel()), on = l.includes(f);
    if (on && l.length === 1) return toast('Gardez au moins un fichier', 'alert');
    SP._fmt = FORMATS_SPEC.map(x => x.k).filter(k => k === f ? !on : l.includes(k)); b.setAttribute('aria-pressed', !on);
    SP.dirty = true; const e = $('[data-sp="enregistrer-par"]'); if (e) e.disabled = false; return majApercuMailSpec(); }
  if (a === 'logo') { const i = $('#spLogoFichier'); i.value = ''; i.onchange = () => changerLogo(i.files[0]); return i.click(); }
  if (a === 'logo-retirer') { if (!confirm('Retirer le logo du client ?')) return; return enregistrerLogo(b, null); }
  if (a === 'reprendre') { const c = SP.cot.find(x => x.id === id); if (!c) return; SP.saisie = clone(c.saisie); SP.onglet = 'cotation'; redessinerCorps(); return toast(`Valeurs reprises (${libCotation(specSel().modele, c)}) : vérifiez la date avant d'enregistrer`); }
  if (a === 'enregistrer-cot') return enregistrerCotation(b);
  if (a === 'suppr-cot') return supprimerCotation(b, id);
  if (a === 'enregistrer-par') return enregistrerParametres(b);
  if (a === 'supprimer') return supprimerSpec(b);
  if (a === 'ajout-site') { const r = SP.config.sites.find(x => x.ref) || {}; SP.config.sites.push({ id: null, ref: false, filiale: r.filiale || '', site: r.site || '', activite: '', adresse: '', cp: null, ville: '', zone: r.zone || '', type_cuve: '', acces_gp: '', gp_pp: '', stock_gnr: null, stock_gazole: null, stock_fioul: null, conso_gnr: null, conso_gazole: null, conso_fioul: null, ecarts: { gazole: null, gnr: 0 } }); SP.dirty = true; await redessinerOnglet(false); const l = $$('.sp-sites tbody tr'); const tr = l[l.length - 1]; if (tr) { const i = $('input[data-c$=".activite"]', tr); if (i) i.focus(); } return; }
  if (a === 'suppr-site') { SP.config.sites.splice(+b.dataset.i, 1); SP.dirty = true; return redessinerOnglet(false); }
}

/* ---------- import du fichier Excel du client ---------- */
const enBase64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
const depuisBase64 = b => { const s = atob(b), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };
async function importerFichier() {
  const f = $('#spFichier').files[0]; if (!f) return;
  if (f.size > 2e6) return toast('Fichier trop lourd (2 Mo au plus)', 'alert');
  try {
    await chargerFflate();
    const u8 = new Uint8Array(await f.arrayBuffer());
    const imp = SPX.importer(fflate.unzipSync(u8));
    const s = SP.remplacer ? specSel() : null;
    if (s && s.modele !== imp.modele) return toast(`Ce fichier est un autre type de grille (${SPC.MODELES[imp.modele].nom}) : ajoutez-le comme nouvelle grille`, 'alert');
    if (s && !confirm(`Remplacer le modèle Excel de « ${s.nom} » par « ${f.name} » ? La structure et les paramètres sont repris du nouveau fichier ; les archives ne changent pas.`)) return;
    imp.config.saisie_initiale = imp.saisie;
    const corps = { nom: s ? s.nom : imp.nom, modele: imp.modele, config: imp.config, destinataires: s ? s.destinataires : [], gabarit: enBase64(u8), gabarit_nom: f.name };
    // nouvelle grille : mêmes copies cachées par défaut que les grilles personnalisées, fichier Excel du client
    if (!s && !SP.sansEnvoi) { corps.copies = [...CLI.COPIES_DEFAUT]; corps.formats = ['xlsx']; }
    const r = await sb.rpc('gt_spec_enregistrer', { p_id: s ? s.id : null, p_spec: corps });
    if (r.error) throw r.error;
    SP.sel = r.data; store.set('gt-spec-sel', r.data); SP.onglet = s ? 'parametres' : 'cotation'; delete SP.gabarits[r.data];
    await chargerSpec(); preparer(); renderSpec(); stagger($('#v-spec'));
    toast(s ? 'Modèle Excel remplacé' : `Grille « ${corps.nom} » ajoutée : valeurs reprises du fichier, à vérifier`);
  } catch (e) { toast(msgErreur(e, 'Lecture du fichier impossible'), 'alert'); }
}

/* ---------- fichiers : PDF et CSV à la mise en page du fichier de base, Excel au format du client ---------- */
function contenuDoc(s, config, saisie) {
  return SPD.contenu(s.modele, { nom: s.nom, config, saisie, resultat: SPC.calculer(s.modele, config, saisie), ttc: SP.ttc, tva: tvaSpec() });
}
async function exporterFichier(btn, f, s, config, saisie) {
  if (!s) return;
  if (f === 'xlsx') return exporterExcel(btn, s, config, saisie);
  const nom = SPD.nomFichier(SPX.nomFichier(s.nom, s.modele, saisie), f);
  if (f === 'csv') { GT_PDF.telecharger({ blob: new Blob([SPD.csv(contenuDoc(s, config, saisie))], { type: 'text/csv;charset=utf-8' }), nom }); return toast('Fichier CSV prêt'); }
  if (f === 'pdf') return exporterPdf(btn, s, config, saisie, nom);
}
/* PDF = impression du fichier du client par Excel en ligne (fonction Edge gt-spec-pdf) : forme strictement identique */
async function exporterPdf(btn, s, config, saisie, nom) {
  btn.disabled = true; const html = btn.innerHTML; btn.innerHTML = `${ic('files')}Impression…`;
  try {
    const octets = await construireXlsx(s, config, saisie);
    const { data: { session } } = await sb.auth.getSession();
    const r = await fetch(SB_URL + '/functions/v1/gt-spec-pdf', {
      method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SB_KEY, Authorization: 'Bearer ' + (session && session.access_token) },
      body: JSON.stringify({ xlsx: enBase64(octets), nom: SPX.nomFichier(s.nom, s.modele, saisie) })
    });
    if (!r.ok) {
      const e = await r.json().catch(() => ({}));
      throw new Error(e.message || (r.status === 404 ? 'PDF pas encore installé (fonction gt-spec-pdf absente).' : `Erreur ${r.status}.`));
    }
    GT_PDF.telecharger({ blob: await r.blob(), nom });
    toast('PDF prêt');
  } catch (e) { toast(msgErreur(e, 'PDF impossible'), 'alert'); }
  finally { btn.disabled = false; btn.innerHTML = html; }
}

/* ---------- logo du client (enregistré tout de suite) ---------- */
async function changerLogo(f) {
  if (!f) return;
  try { await enregistrerLogo($('[data-sp="logo"]'), await lireLogo(f)); }
  catch (e) { toast(e.message || 'Image illisible', 'alert'); }
}
async function enregistrerLogo(btn, logo) {
  const s = specSel(); if (btn) btn.disabled = true;
  const r = await sb.rpc('gt_spec_logo', { p_id: s.id, p_logo: logo });
  if (btn) btn.disabled = false;
  if (r.error) return toast(msgErreur(r.error, 'Logo non enregistré'), 'alert');
  s.logo = logo;
  const a = $('#spLogoApercu');
  if (a) { await animOut(a, 0, 140); a.innerHTML = logo ? `<img src="${esc(logo.data)}" alt="Logo ${esc(s.nom)}">` : '<span class="muted">Aucun logo</span>'; a.getAnimations().forEach(x => x.cancel()); a.animate([{ opacity: 0 }, { opacity: 1 }], { duration: RM ? 120 : 260, easing: EASE }); }
  const rt = $('[data-sp="logo-retirer"]'); if (rt) rt.disabled = !logo;
  $$('.sp-cartes [data-sp="choisir"]').forEach(b => { if (+b.dataset.id === s.id) b.outerHTML = carteSpec(s); });
  toast(logo ? 'Logo enregistré' : 'Logo retiré');
}

/* ---------- export Excel au format du client ---------- */
// fichier Excel du client rempli avec une cotation (téléchargement et pièce jointe de l'e-mail)
async function construireXlsx(s, config, saisie) {
  await chargerFflate();
  if (!SP.gabarits[s.id]) {
    const r = await sb.from('gt_spec').select('gabarit').eq('id', s.id).single();
    if (r.error || !r.data.gabarit) throw r.error || new Error('Aucun modèle Excel pour cette grille.');
    SP.gabarits[s.id] = r.data.gabarit;
  }
  const fichiers = fflate.unzipSync(depuisBase64(SP.gabarits[s.id]));
  return fflate.zipSync(SPX.exporter(fichiers, s.modele, config, saisie, SPC.calculer(s.modele, config, saisie)));
}

/* ---------- envoi par e-mail (fonction Edge gt-spec-envoi, depuis appro@) ---------- */
async function envoyerCotation(btn, c, action, renvoi = false) {
  const s = specSel(); if (!s) return;
  if (SP.sansJournal) return toast('Envoi pas encore installé : exécuter le script SQL 51', 'alert');
  const formats = formatsSpec(s);
  if (action === 'client') {
    if (!(s.destinataires || []).length) return toast('Aucun destinataire : renseignez-les dans Paramètres › Envoi et fichiers', 'alert');
    if (!renvoi && !confirm(`Envoyer la cotation ${libCotation(s.modele, c)} au client ?\n\nÀ : ${s.destinataires.join(', ')}\nCci : ${(s.copies || []).length ? s.copies.join(', ') : 'personne'}\nPièces jointes : ${formats.map(f => NOMS_PIECES[f]).join(', ')}`)) return;
  }
  btn.disabled = true; const html = btn.innerHTML; btn.innerHTML = `${ic('send')}Envoi…`;
  let res = { ok: false, message: 'Envoi impossible. Vérifiez votre connexion puis réessayez.' }, statut = 0;
  try {
    const nom = SPX.nomFichier(s.nom, s.modele, c.saisie), pieces = [];
    // l'Excel du client rempli : pièce jointe, et source du PDF (imprimé par Excel en ligne côté serveur)
    const xlsx = formats.some(f => f === 'xlsx' || f === 'pdf') ? enBase64(await construireXlsx(s, c.config, c.saisie)) : '';
    for (const f of formats) {
      if (f === 'xlsx') pieces.push({ format: 'xlsx', nom, base64: xlsx });
      // CSV toujours en HT (prix du contrat), quel que soit l'affichage HT/TTC de l'écran
      if (f === 'csv') pieces.push({ format: 'csv', nom: SPD.nomFichier(nom, 'csv'), base64: enBase64(new TextEncoder().encode(SPD.csv(SPD.contenu(s.modele, { nom: s.nom, config: c.config, saisie: c.saisie, ttc: false })))) });
    }
    const { data: { session } } = await sb.auth.getSession();
    const r = await fetch(SB_URL + '/functions/v1/gt-spec-envoi', {
      method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SB_KEY, Authorization: 'Bearer ' + (session && session.access_token) },
      body: JSON.stringify({ cotation_id: c.id, action, renvoi, pieces, ...(formats.includes('pdf') ? { pdf_source: xlsx, pdf_nom: nom } : {}) })
    });
    statut = r.status;
    res = await r.json().catch(() => ({ ok: false, message: r.status === 404 ? 'Envoi pas encore installé (fonction gt-spec-envoi absente).' : `Erreur ${r.status}.` }));
  } catch (e) { res = { ok: false, message: msgErreur(e, res.message) }; }
  btn.disabled = false; btn.innerHTML = html;
  if (!res.ok && res.statut === 'deja_envoye' && statut === 409) {
    const d = res.le ? dateHeure(res.le) : null;
    if (confirm(`Cette cotation est déjà partie chez le client${d ? ` (le ${d.j} à ${d.h})` : ''}. La renvoyer ?`)) return envoyerCotation(btn, c, action, true);
    return;
  }
  if (res.ok) toast(action === 'essai' ? `Essai envoyé à ${res.a.join(', ')}` : `Cotation envoyée à ${res.a.join(', ')}${res.cci ? ` (+ ${res.cci} en Cci)` : ''}`, 'send');
  else toast(res.message || 'L\'e-mail n\'est pas parti', 'alert');
  await chargerEnvois();
  if (SP.onglet === 'archives') redessinerOnglet(false);
}
async function exporterExcel(btn, s, config, saisie) {
  if (!s) return;
  btn.disabled = true;
  try {
    const blob = new Blob([await construireXlsx(s, config, saisie)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = SPX.nomFichier(s.nom, s.modele, saisie);
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
    toast('Fichier Excel prêt');
  } catch (e) { toast(msgErreur(e, 'Export Excel impossible'), 'alert'); }
  finally { btn.disabled = false; }
}

/* ---------- enregistrements ---------- */
async function enregistrerCotation(btn) {
  const s = specSel(), err = SPC.verifier(s.modele, SP.config, SP.saisie);
  if (err.length) return toast(err[0], 'alert');
  const jour = SPC.jourCotation(s.modele, SP.saisie);
  const deja = SP.cot.find(c => c.jour === jour);
  if (deja && !confirm(`Une cotation existe déjà pour ${libCotation(s.modele, deja)}. En enregistrer une nouvelle ? (l'ancienne reste dans les archives)`)) return;
  btn.disabled = true;
  const res = SPC.calculer(s.modele, SP.config, SP.saisie);
  const r = await sb.rpc('gt_spec_coter', { p_spec_id: s.id, p_jour: jour, p_saisie: SP.saisie, p_config: SP.config, p_resultat: res });
  if (r.error) { btn.disabled = false; return toast(msgErreur(r.error, 'Enregistrement impossible'), 'alert'); }
  await chargerCotations();
  toast('Cotation enregistrée');
  redessinerCorps();
  $$('.sp-cartes [data-sp="choisir"]').forEach(b => { if (+b.dataset.id === s.id) b.outerHTML = carteSpec(s); });
}
async function supprimerCotation(btn, id) {
  const s = specSel(), c = SP.cot.find(x => x.id === id); if (!c) return;
  if (!confirm(`Supprimer la cotation de ${libCotation(s.modele, c)} ? Une copie reste dans l'historique.`)) return;
  btn.disabled = true;
  const r = await sb.rpc('gt_spec_cotation_supprimer', { p_id: id });
  if (r.error) { btn.disabled = false; return toast(msgErreur(r.error, 'Suppression impossible'), 'alert'); }
  await chargerCotations(); SP.onglet = 'archives';
  redessinerCorps(); toast('Cotation supprimée');
}
async function enregistrerParametres(btn) {
  const s = specSel();
  const nom = (SP._nom ?? s.nom).trim();
  const liste = t => [...new Set(t.split(/[,;\s]+/).map(x => x.trim().toLowerCase()).filter(Boolean))];
  const dest = liste(SP._dest ?? s.destinataires.join(', '));
  const cop = liste(SP._cop ?? (s.copies || []).join(', '));
  if (!nom) return toast('Le nom est obligatoire', 'alert');
  // texte identique au modèle = enregistré vide (il suivra les évolutions du texte par défaut)
  if (SP.config.mail) { const mm = SP.config.mail, net = t => String(t || '').replace(/\r\n?/g, '\n').trim();
    SP.config.mail = { objet: net(mm.objet) === SPM.MODELE.objet ? '' : mm.objet || '', corps: net(mm.corps) === SPM.MODELE.corps ? '' : mm.corps || '' }; }
  const pbMail = SPM.verifier(SP.config.mail || {});
  if (pbMail.length) return toast(pbMail[0], 'alert');
  const mauvais = dest.find(m => !CLI.estMail(m));
  if (mauvais) return toast(`Adresse invalide : ${mauvais}`, 'alert');
  const externe = cop.find(m => !CLI.estInterne(m));
  if (externe) return toast(`Copie cachée : adresses @hympyr.fr uniquement (${externe})`, 'alert');
  if (s.modele === 'colas' && !SP.config.sites.some(x => x.ref)) return toast('Choisissez le site de référence', 'alert');
  if (SPE.mode({ config: SP.config }) === 'auto' && !dest.length) return toast('Envoi automatique : renseignez au moins un destinataire chez le client', 'alert');
  if (SPE.mode({ config: SP.config }) === 'auto' && SPE.mode(s) !== 'auto' && !confirm(`Passer « ${nom} » en envoi automatique ?\n\nLa cotation enregistrée partira chez le client (${dest.join(', ')}) à partir de ${heureEnvoiFr()}, une fois par période.`)) return;
  btn.disabled = true;
  const corps = { nom, modele: s.modele, config: SP.config, destinataires: dest };
  if (!SP.sansEnvoi) { corps.copies = cop; corps.formats = SP._fmt || formatsSpec(s); }
  const r = await sb.rpc('gt_spec_enregistrer', { p_id: s.id, p_spec: corps });
  if (r.error) { btn.disabled = false; return toast(msgErreur(r.error, 'Enregistrement impossible'), 'alert'); }
  SP.dirty = false; oublierEnvoi();
  const saisie = SP.saisie;
  await chargerSpec(); preparer(); SP.saisie = saisie; renderSpec();
  toast('Paramètres enregistrés');
}
const oublierEnvoi = () => { delete SP._nom; delete SP._dest; delete SP._cop; delete SP._fmt; };
async function supprimerSpec(btn) {
  const s = specSel();
  if (!confirm(`Supprimer la grille « ${s.nom} » et ses ${SP.cot.length} cotation(s) ? Une copie des paramètres reste dans l'historique.`)) return;
  btn.disabled = true;
  const r = await sb.rpc('gt_spec_supprimer', { p_id: s.id });
  if (r.error) { btn.disabled = false; return toast(msgErreur(r.error, 'Suppression impossible'), 'alert'); }
  SP.sel = null; SP.dirty = false; SP.onglet = 'cotation'; SP.config = null;
  await chargerSpec(); preparer(); renderSpec(); toast('Grille supprimée');
}

/* ---------- parité ---------- */
async function actualiserParite(btn) {
  btn.disabled = true;
  const r = await sb.rpc('gt_parite_actualiser');
  if (r.error) { btn.disabled = false; return toast(msgErreur(r.error, 'Lecture de la BCE impossible'), 'alert'); }
  let etat = r.data;
  for (let i = 0; i < 8 && etat !== 'lu' && etat !== 'erreur'; i++) {
    await new Promise(ok => setTimeout(ok, 1500));
    const s = await sb.rpc('gt_parite_suivre'); etat = s.error ? 'erreur' : s.data;
    if (etat === 'rien') break;
  }
  await chargerSpec();
  if (SP.saisie && SP.saisie.parite_auto) { const par = pariteJour(dateParite()); if (par) { SP.saisie.parite = par.valeur; SP.saisie.parite_jour = par.jour; } }
  renderSpec();
  toast(etat === 'erreur' ? 'La BCE n\'a pas répondu : nouvel essai automatique dans 5 minutes' : `Parité BCE à jour : ${nf(+SP.parites[0].usd_eur, 4)}`, etat === 'erreur' ? 'alert' : 'check');
}
async function reglerHeure(h) {
  const r = await sb.rpc('gt_parite_regler', { p_heure: h });
  if (r.error) return toast(msgErreur(r.error, 'Heure non enregistrée'), 'alert');
  SP.reglage.heure = h; toast(`Lecture automatique de la parité à ${h.replace(':', ' h ')}`);
}

/* ---------- historique (appelé par decrireJournalTP) ---------- */
function decrireJournalSpec(e) {
  const d = e.detail || {};
  if (e.action === 'spec_grille_enregistree') {
    const a = d.apres || {}, l = [];
    if (a.destinataires && a.destinataires.length) l.push(`Destinataires : ${a.destinataires.join(', ')}`);
    if (a.copies && a.copies.length) l.push(`Cci : ${a.copies.join(', ')}`);
    if (a.formats && a.formats.length) l.push(`Fichiers : ${a.formats.map(k => (FORMATS_SPEC.find(f => f.k === k) || { nom: k }).nom).join(', ')}`);
    if (a.config) { const g = { modele: d.modele, config: a.config }, av = d.avant && d.avant.config ? { modele: d.modele, config: d.avant.config } : null;
      const t = x => `${SPE.MODES.find(m => m.k === SPE.mode(x)).nom} · ${SPE.FREQUENCES.find(f => f.k === SPE.frequence(x)).nom}`;
      if (!av || t(av) !== t(g)) l.push(`Envoi : ${av ? t(av) + ' → ' : ''}${t(g)}`); }
    return { t: `Grille spécifique ${d.avant ? 'modifiée' : 'ajoutée'} : ${d.nom}`, i: 'table', c: '', p: SPC.MODELES[d.modele] ? SPC.MODELES[d.modele].nom : '', l };
  }
  if (e.action === 'spec_envoi') return { t: `Cotation envoyée au client${d.declencheur === 'auto' ? ' (automatique)' : ''} : ${d.nom}`, i: 'send', c: '', p: SPC.dateFr(d.jour), l: [`À : ${(d.a || []).join(', ')}`, ...(d.copies ? [`${d.copies} collaborateur(s) en Cci`] : []), ...(d.pieces && d.pieces.length ? [`Pièces jointes : ${d.pieces.join(', ')}`] : [])] };
  if (e.action === 'spec_logo_modifie') return { t: `Logo ${d.logo ? 'modifié' : 'retiré'} : ${d.nom}`, i: 'users', c: '', p: 'Grille spécifique', l: [] };
  if (e.action === 'spec_grille_supprimee') return { t: `Grille spécifique supprimée : ${d.nom}`, i: 'trash', c: 'err', p: 'Copie conservée dans l\'historique', l: [] };
  if (e.action === 'spec_cotation_enregistree') return { t: `Cotation enregistrée : ${d.nom}`, i: 'check', c: '', p: SPC.dateFr(d.jour), l: [] };
  if (e.action === 'spec_cotation_supprimee') return { t: 'Cotation spécifique supprimée', i: 'trash', c: 'err', p: SPC.dateFr(d.jour), l: [] };
  return null;
}
