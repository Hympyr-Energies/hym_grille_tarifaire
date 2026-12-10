// Paliers de quantité de la grille interne (ajout, modification, suppression) : node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const C = require('../js/calcul.js');
const E = { prfod: 1150, prgnr: 980.5, ticpe: 396, tva: 20 };

test('libellés historiques conservés', () => {
  assert.deepEqual(C.PALIERS, ['0,500 – 0,999', '1,000 – 1,999', '2,000 – 3,000', '3,001 – 4,999', '+ 5,000']);
  assert.deepEqual(C.paliersDe({}), C.PALIERS_DEFAUT);
  assert.deepEqual(C.verifierFormules(C.FORMULES_DEFAUT, C.PALIERS_DEFAUT), []);
});

test('ajout après un dernier palier ouvert : 5 – 9,999 puis + 10', () => {
  const r = C.ajouterPalier(C.FORMULES_DEFAUT, C.PALIERS_DEFAUT);
  assert.deepEqual(r.paliers.slice(-2), [{ min: 5, max: 9.999 }, { min: 10, max: null }]);
  const nv = r.formules.filter(f => f.palier === 5);
  assert.equal(nv.length, 6);
  assert.ok(nv.every(f => f.mode === 'decideur'));
  assert.deepEqual(nv.map(f => f.id), ['FOD10', 'FOD11', 'GNR20', 'GNR21', 'GNR22', 'GNR23']);
  assert.deepEqual(C.verifierFormules(r.formules, r.paliers), []);
  C.calculer(r.formules, { ...E, paliers: r.paliers });   // ne lève pas
});

test('un palier inséré au milieu est rangé et les lignes renumérotées', () => {
  const ps = C.PALIERS_DEFAUT.map(p => ({ ...p }));
  ps[3] = { min: 3.001, max: 3.999 };
  ps[4] = { min: 5, max: null };
  const r = C.ajouterPalier(C.FORMULES_DEFAUT, ps, { min: 4, max: 4.999 });
  assert.deepEqual(r.paliers.map(p => p.min), [0.5, 1, 2, 3.001, 4, 5]);
  assert.ok(r.formules.filter(f => f.palier === 4).every(f => /^(FOD1[01]|GNR2[0-3])$/.test(f.id)));
  assert.equal(r.formules.find(f => f.id === 'FOD4').palier, 5);   // + 5 descend d'un rang
  assert.deepEqual(C.verifierFormules(r.formules, r.paliers), []);
});

test('suppression : le voisin reprend les quantités', () => {
  const r = C.ajouterPalier(C.FORMULES_DEFAUT, C.PALIERS_DEFAUT);
  const s = C.supprimerPalier(r.formules, r.paliers, 5);
  assert.deepEqual(s.paliers, C.PALIERS_DEFAUT);   // retour exact à l'état de départ
  const s0 = C.supprimerPalier(C.FORMULES_DEFAUT, C.PALIERS_DEFAUT, 0);
  assert.deepEqual(s0.paliers[0], { min: 0.5, max: 1.999 });
  assert.equal(s0.formules.find(f => f.id === 'PRFOD').palier, 0);
  assert.deepEqual(C.verifierFormules(s0.formules, s0.paliers), []);
});

test('suppression refusée : prix de référence, ligne de départ utilisée ailleurs, dernier palier', () => {
  assert.match(C.blocageSuppression(C.FORMULES_DEFAUT, C.PALIERS_DEFAUT, 1), /référence PRFOD/);
  const fs = C.FORMULES_DEFAUT.map(f => f.id === 'FOD3' ? { ...f, mode: 'calc', base: 'FOD1', ajout: -40 } : { ...f });
  assert.match(C.blocageSuppression(fs, C.PALIERS_DEFAUT, 0), /FOD3 ← FOD1/);
  assert.throws(() => C.supprimerPalier(fs, C.PALIERS_DEFAUT, 0));
  assert.match(C.blocageSuppression([], [{ min: 1, max: null }], 0), /au moins un palier/);
});

test('contrôle des bornes', () => {
  assert.deepEqual(C.verifierPaliers([{ min: 0.5, max: 1 }, { min: 1.001, max: null }]), []);
  assert.match(C.verifierPaliers([{ min: 0.5, max: 1 }, { min: 1, max: null }])[0], /commencer après/);
  assert.match(C.verifierPaliers([{ min: 2, max: 1 }])[0], /supérieure au début/);
  assert.match(C.verifierPaliers([{ min: 1, max: null }, { min: 2, max: 3 }])[0], /dernier palier/);
  assert.match(C.verifierPaliers([{ min: 1.0005, max: null }])[0], /invalide/);
  assert.equal(C.lireQuantite('1,5'), 1.5);
  assert.equal(C.lireQuantite('2.000 m³'), 2);
  assert.equal(C.lireQuantite('1,2345'), null);
  assert.equal(C.lireQuantite('-1'), null);
});

test('une ligne par produit et par palier exigée', () => {
  const fs = C.FORMULES_DEFAUT.filter(f => f.id !== 'FOD4');
  assert.match(C.verifierFormules(fs, C.PALIERS_DEFAUT).join(), /FOD O : une ligne par palier/);
});
