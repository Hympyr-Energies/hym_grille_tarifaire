// Tests du moteur de calcul : node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const C = require('../js/calcul.js');

const E = { prfod: 1150, prgnr: 980.5, ticpe: 396, tva: 20 };
const parId = l => Object.fromEntries(l.map(x => [x.id, x]));

test('grille du cahier des charges, ligne par ligne', () => {
  const g = parId(C.calculer(C.FORMULES_DEFAUT, E));
  assert.equal(g.PRFOD.ttc, 1150);
  assert.equal(g.FOD1.ttc, 1200);        // PRFOD + 50
  assert.equal(g.FOD2.ttc, 1130);        // PRFOD - 20
  assert.equal(g.FOD5.ttc, 1220);        // FOD1 + 20
  assert.equal(g.FOD6.ttc, 1170);        // PRFOD + 20
  assert.equal(g.FOD7.ttc, 1150);        // FOD2 + 20
  assert.equal(g.GNR11.ttc, 1020.5);     // PRGNR + 40
  assert.equal(g.GNR12.ttc, 960.5);      // PRGNR - 20
  assert.equal(g.GNR15.ttc, 1040.5);     // GNR11 + 20
  assert.equal(g.GNR16.ttc, 1000.5);     // PRGNR + 20
  assert.equal(g.GNR17.ttc, 980.5);      // GNR12 + 20
  assert.equal(g.GNR1.ttc, 1416.5);      // GNR11 + 396
  assert.equal(g.GNR2.ttc, 1376.5);      // PRGNR + 396
  assert.equal(g.GNR3.ttc, 1356.5);      // GNR12 + 396
  assert.equal(g.GNR6.ttc, 1436.5);      // GNR15 + 396
  assert.equal(g.GNR7.ttc, 1396.5);      // GNR16 + 396
  assert.equal(g.GNR8.ttc, 1376.5);      // GNR17 + 396
  for (const id of ['FOD3', 'FOD4', 'FOD8', 'FOD9', 'GNR4', 'GNR5', 'GNR9', 'GNR10', 'GNR13', 'GNR14', 'GNR18', 'GNR19'])
    assert.equal(g[id].ttc, null, id);
  assert.equal(g.PRFOD.ht, 958.33);       // 1150 / 1,2
  assert.equal(Object.keys(g).length, 30);
});

test('le montant TICPE ne touche que les GNR TP', () => {
  const a = parId(C.calculer(C.FORMULES_DEFAUT, E)), b = parId(C.calculer(C.FORMULES_DEFAUT, { ...E, ticpe: 400 }));
  for (const id of Object.keys(a)) {
    const tp = ['GNR1', 'GNR2', 'GNR3', 'GNR6', 'GNR7', 'GNR8'].includes(id);
    if (a[id].ttc === null) continue;
    assert.equal(b[id].ttc - a[id].ttc, tp ? 4 : 0, id);
  }
});

test('saisie : virgule et point valent séparateur des centimes', () => {
  assert.equal(C.lireMontant('1150,5'), 1150.5);
  assert.equal(C.lireMontant('1150.50'), 1150.5);
  assert.equal(C.lireMontant(' 1 150,25 € '), 1150.25);
  assert.equal(C.lireMontant('1 150,25'), 1150.25);
  assert.equal(C.lireMontant('1150'), 1150);
  assert.equal(C.lireMontant('1.150,25'), null);
  assert.equal(C.lireMontant('1150,255'), null);
  assert.equal(C.lireMontant('abc'), null);
  assert.equal(C.lireMontant(''), null);
  assert.equal(C.lireMontant('-20'), null);
  assert.equal(C.lireMontant('-20', { negatif: true }), -20);
  assert.equal(C.lireMontant('−20,5', { negatif: true }), -20.5);
});

test('boucle et base sur décideur refusées', () => {
  const f = structuredClone(C.FORMULES_DEFAUT);
  f.find(x => x.id === 'GNR11').base = 'GNR15';
  assert.match(C.verifierFormules(f).join(' '), /boucle/);
  const g = structuredClone(C.FORMULES_DEFAUT);
  g.find(x => x.id === 'FOD1').base = 'FOD3';
  assert.match(C.verifierFormules(g).join(' '), /décideur/);
  assert.deepEqual(C.verifierFormules(C.FORMULES_DEFAUT), []);
});

test('arrondis au centime', () => {
  const g = parId(C.calculer(C.FORMULES_DEFAUT, { ...E, prfod: 1000.01 }));
  assert.equal(g.PRFOD.ht, 833.34);
  assert.equal(C.arrondi(1.005), 1.01);
});

test('nom du fichier PDF', () => {
  assert.equal(C.nomFichierPdf('2026-11-26T15:00:00'), 'grille_tarifaire_26112026.pdf');
  assert.equal(C.dateFr('2026-12-01'), '01/12/2026');
});

test('forfait dépannage journée = prix du palier 100 à 499 litres, par produit', () => {
  const pal = [{ min: 0.1, max: 0.499 }, { min: 0.5, max: 0.999 }, { min: 1, max: null }];
  const lignes = [
    { id: 'FOD10', produit: 'FOD_O', palier: 0, mode: 'calc', ttc: 1580, ht: 1316.67 },
    { id: 'FOD1', produit: 'FOD_O', palier: 1, mode: 'calc', ttc: 1540, ht: 1283.33 },
    { id: 'GNR20', produit: 'GNR_O', palier: 0, mode: 'decideur', ttc: null, ht: null }
  ];
  assert.equal(C.palierDepannage(pal), 0);
  const d = Object.fromEntries(C.depannage(lignes, pal).map(x => [x.produit, x]));
  assert.equal(d.FOD_O.ttc, 1580);
  assert.equal(d.FOD_O.ht, 1316.67);
  assert.equal(d.GNR_O.mode, 'decideur');
  assert.equal(d.FOD_A.mode, 'decideur');          // pas de ligne : sur demande
  assert.equal(C.depannage(lignes, C.PALIERS_DEFAUT), null);   // anciennes grilles sans palier 100-499 L : pas de forfait
  assert.equal(C.palierDepannage([{ min: 0, max: 0.999 }]), 0); // un palier plus large qui couvre 100-499 L convient aussi
});
