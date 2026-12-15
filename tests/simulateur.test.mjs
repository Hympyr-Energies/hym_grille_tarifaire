// Simulateur de prix (js/calcul.js : lireVolume, palierDuVolume, simuler, texteSimulation)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const C = require('../js/calcul.js');

const E = { prfod: 1150, prgnr: 980.5, ticpe: 396, tva: 20 };
const G = { lignes: C.calculer(C.FORMULES_DEFAUT, E), tva: 20, fin: '2026-12-17' };

test('lecture du volume : litres par défaut, m³ accepté', () => {
  assert.equal(C.lireVolume('1500'), 1500);
  assert.equal(C.lireVolume('1 500 L'), 1500);
  assert.equal(C.lireVolume('1500 litres'), 1500);
  assert.equal(C.lireVolume('1,5 m3'), 1500);
  assert.equal(C.lireVolume('2 m³'), 2000);
  assert.equal(C.lireVolume('999,6'), 1000);
  for (const x of ['', 'abc', '0', '-10', '1,5,2', '200000']) assert.equal(C.lireVolume(x), null, x);
});

test('palier du volume, bornes incluses', () => {
  const P = C.PALIERS_DEFAUT;
  assert.equal(C.palierDuVolume(P, 0.499), -1);
  assert.equal(C.palierDuVolume(P, 0.5), 0);
  assert.equal(C.palierDuVolume(P, 0.999), 0);
  assert.equal(C.palierDuVolume(P, 1), 1);
  assert.equal(C.palierDuVolume(P, 3), 2);
  assert.equal(C.palierDuVolume(P, 3.001), 3);
  assert.equal(C.palierDuVolume(P, 12), 4);
});

test('fioul 1 500 L : ordinaire et additivé, HT et TTC, au litre et au total', () => {
  const s = C.simuler(G, 'fioul', 1500);
  assert.equal(s.palier, 1); assert.equal(s.motif, null); assert.equal(s.libelle, '1 à 2 m³');
  const [o, a] = s.variantes;
  assert.equal(o.produit, 'FOD_O'); assert.equal(a.produit, 'FOD_A'); assert.ok(a.additive);
  assert.equal(o.ttc_m3, 1150); assert.equal(o.ttc_l, 1.15); assert.equal(o.total_ttc, 1725); assert.equal(o.total_ht, 1437.5);
  assert.equal(a.ttc_m3, 1170); assert.equal(a.total_ttc, 1755);
});

test('GNR TP : TICPE comprise, prix au litre à 4 décimales', () => {
  const [o] = C.simuler(G, 'gnr_tp', 800).variantes;
  assert.equal(o.ttc_m3, 1416.5); assert.equal(o.ttc_l, 1.4165); assert.equal(o.total_ttc, 1133.2);
});

test('au-delà de 3 m³, gasoil, sous le minimum : demande à décideur', () => {
  assert.ok(C.simuler(G, 'fioul', 4000).variantes.every(v => v.mode === 'decideur'));
  assert.ok(C.simuler(G, 'gasoil', 1000).variantes.every(v => v.mode === 'decideur'));
  const s = C.simuler(G, 'fioul', 300);
  assert.equal(s.motif, 'sous_minimum'); assert.ok(s.variantes.every(v => v.mode === 'decideur'));
});

test('urgence : forfait dépannage (palier 100-499 L) quel que soit le volume', () => {
  assert.equal(C.simuler(G, 'fioul', 1500, { urgence: true }).motif, 'urgence_indispo');
  const paliers = [{ min: 0.1, max: 0.499 }, ...C.PALIERS_DEFAUT];
  let r = C.ajouterPalier(C.FORMULES_DEFAUT, C.PALIERS_DEFAUT, { min: 0.1, max: 0.499 });
  r.formules = r.formules.map(f => f.palier === 0 && f.produit === 'FOD_O' ? { ...f, mode: 'calc', base: 'PRFOD', ajout: 150 } : f);
  const g = { lignes: C.calculer(r.formules, { ...E, paliers: r.paliers }), paliers: r.paliers, tva: 20 };
  assert.deepEqual(r.paliers, paliers);
  const s = C.simuler(g, 'fioul', 2500, { urgence: true });
  assert.equal(s.libelle, 'Forfait dépannage journée');
  assert.equal(s.variantes[0].ttc_m3, 1300); assert.equal(s.variantes[0].total_ttc, 3250);
  assert.equal(s.variantes[1].mode, 'decideur');
  assert.equal(C.simuler(g, 'fioul', 300).variantes[0].ttc_m3, 1300); // 300 L tombe dans le palier 100-499 L
});

test('texte à copier : prix seulement, aucun indice interne', () => {
  const t = C.texteSimulation(C.simuler(G, 'fioul', 1500), { fin: G.fin }).replace(/[\u00a0\u202f]/g, ' ');
  assert.match(t, /^Tarif Hympyr Energies pour 1 500 litres :/);
  assert.match(t, /Fioul domestique ordinaire : 1,1500 € TTC le litre \(0,9583 € HT\), soit 1 725,00 € TTC \(1 437,50 € HT\)/);
  assert.match(t, /ESSO Fioul 4 saisons plus/);
  assert.match(t, /jusqu'au 17\/12\/2026/);
  assert.doesNotMatch(t, /PRFOD|PRGNR|FOD\d|GNR\d/);
  assert.match(C.texteSimulation(C.simuler(G, 'gasoil', 1000)), /Gasoil : prix sur demande/);
});

test('palier suivant : seuil, litres manquants et gain au litre', () => {
  // grille par défaut, fioul : 0,5-0,999 = 1 200 ; 1-1,999 = 1 150 ; 2-3 = 1 130 ; au-delà décideur
  assert.deepEqual(C.palierSuivant(G, 'fioul', 800), { litres: 1000, manque: 200, ttc_l: 1.15, gain_l: 0.05, libelle: '1 à 2 m³' });
  assert.equal(C.palierSuivant(G, 'fioul', 1500).litres, 2000);
  assert.equal(C.palierSuivant(G, 'fioul', 2500), null);      // au-delà : demande à décideur, pas d'incitation
  assert.equal(C.palierSuivant(G, 'gasoil', 800), null);
  assert.deepEqual(C.palierSuivant(G, 'fioul', 300), { litres: 500, manque: 200, ttc_l: 1.2, gain_l: null, libelle: '0,5 à 1 m³' });
});

test('e-mail devis : code de la page importé par la fonction Edge, contenu client sans indice interne', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../supabase/functions/gt-simu-envoi/index.ts', import.meta.url), 'utf8');
  for (const f of ['calcul.js', 'simu-mail.js']) assert.match(src, new RegExp('hym_grille_tarifaire@[0-9a-f]{40}/js/' + f.replace('.', '\.')), f);
  const M = require('../js/simu-mail.js');
  const m = M.composer(C.simuler(G, 'fioul', 1500), { produit: 'fioul', fin: '2026-12-17', tva: 20, signataire: 'Jean <Test>' });
  assert.equal(m.sujet, 'Votre tarif Hympyr Energies : 1 500 litres de fioul domestique');
  assert.match(m.html, /1 725,00 €/); assert.match(m.html, /1 437,50 € HT/); assert.match(m.html, /ESSO Fioul 4 saisons plus/);
  assert.match(m.html, /jusqu'au 17\/12\/2026/); assert.match(m.html, /Jean &lt;Test&gt;/);
  assert.doesNotMatch(m.html + m.texte, /PRFOD|PRGNR|FOD\d|GNR\d|palier/i);
  const u = M.composer(C.simuler(G, 'gasoil', 1000), { produit: 'gasoil' });
  assert.match(u.html, /Nous consulter/);
});
