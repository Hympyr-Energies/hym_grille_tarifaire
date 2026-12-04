// Tests de la lecture du fichier du ministère (barème DIREM) : node --test tests/
// Le fichier réel n'est pas documenté : on vérifie la lecture sur les dispositions plausibles,
// et surtout qu'elle refuse de répondre quand elle ne trouve pas sans ambiguïté les trois prix TTC.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyser, produitDe, taxeDe, dateDe, lundiApres, enLitre } from '../supabase/functions/gt-direm/analyse.mjs';

const d = s => new Date(s + 'T00:00:00'); // comme SheetJS : minuit heure locale

test('libellés', () => {
  assert.equal(produitDe('Gazole'), 'gazole');
  assert.equal(produitDe('Gazole non routier'), 'gnr');
  assert.equal(produitDe('GNR'), 'gnr');
  assert.equal(produitDe('Fioul domestique'), 'fod');
  assert.equal(produitDe('Fioul lourd'), null);
  assert.equal(produitDe('SP95-E10'), null);
  assert.equal(taxeDe('Prix hors toutes taxes (HTT)'), 'htt');
  assert.equal(taxeDe('Prix toutes taxes comprises'), 'ttc');
  assert.equal(taxeDe('TTC en c€/l'), 'ttc');
  assert.equal(dateDe(46353), '2026-11-27');
  assert.equal(dateDe('27/11/2026'), '2026-11-27');
  assert.equal(dateDe(d('2026-11-27')), '2026-11-27');
  assert.equal(lundiApres('2026-11-27'), '2026-11-30');
  assert.equal(lundiApres('2026-11-30'), '2026-11-30');
  assert.equal(enLitre(201.93), 2.0193);
  assert.equal(enLitre(2019.3), 2.0193);
});

// Valeurs de la note hebdomadaire du 27/11/2026 (c€/l) : gazole 107,52 HTT / 201,93 TTC ; FOD 113,52 / 156,22 ; GNR 99,63 / 163,70
test('une feuille, groupes HTT et TTC fusionnés, une colonne par produit, c€/l', () => {
  const lignes = [
    ['Prix de vente moyens nationaux hebdomadaires (c€/l)'],
    [null, 'Prix HTT', null, null, null, 'Prix TTC', null, null, null],
    ['Date', 'Gazole', 'SP95-E10', 'Gazole non routier', 'Fioul domestique', 'Gazole', 'SP95-E10', 'Gazole non routier', 'Fioul domestique'],
    [d('2026-11-20'), 106.1, 99, 98.9, 112.0, 200.21, 180, 162.8, 154.6],
    [d('2026-11-27'), 107.52, 99, 99.63, 113.52, 201.93, 181, 163.70, 156.22],
    [null, null], ['Source : DGEC']
  ];
  const r = analyser([{ nom: 'Prix', lignes }]);
  assert.equal(r.ok, true, r.raison);
  assert.deepEqual(r.ttc, { gazole: 2.0193, gnr: 1.637, fod: 1.5622 });
  assert.deepEqual(r.htt, { gazole: 1.0752, gnr: 0.9963, fod: 1.1352 });
  assert.equal(r.releve_le, '2026-11-27');
  assert.equal(r.lundi, '2026-11-30');
  assert.equal(r.precedent.ttc.gazole, 2.0021);
});

test('une feuille par taxe, dates en numéros de série, €/m³', () => {
  const t = (v) => [['Semaine', 'Gazole', 'Gazole non routier', 'Fioul domestique'], [46346, ...v.map(x => x - 10)], [46353, ...v]];
  const r = analyser([{ nom: 'HTT', lignes: t([1075.2, 996.3, 1135.2]) }, { nom: 'TTC', lignes: t([2019.3, 1637, 1562.2]) }]);
  assert.equal(r.ok, true, r.raison);
  assert.deepEqual(r.ttc, { gazole: 2.0193, gnr: 1.637, fod: 1.5622 });
  assert.equal(r.releve_le, '2026-11-27');
});

test('une ligne par produit et par date', () => {
  const lignes = [['Date', 'Produit', 'Prix HTT (€/l)', 'Prix TTC (€/l)']];
  [['2026-11-20', 0], ['2026-11-27', 1]].forEach(([j, k]) => {
    lignes.push([j.split('-').reverse().join('/'), 'Gazole', 1.07 + k * .0052, 2.0 + k * .0193]);
    lignes.push([j.split('-').reverse().join('/'), 'Gazole non routier', 0.99, 1.637]);
    lignes.push([j.split('-').reverse().join('/'), 'Fioul domestique', 1.13, 1.5622]);
    lignes.push([j.split('-').reverse().join('/'), 'Sans plomb 95-E10', 0.9, 1.8]);
  });
  const r = analyser([{ nom: 'Feuil1', lignes }]);
  assert.equal(r.ok, true, r.raison);
  assert.deepEqual(r.ttc, { gazole: 2.0193, gnr: 1.637, fod: 1.5622 });
});

test('refuse de deviner : taxe inconnue, produit manquant, colonnes inversées', () => {
  const sansTaxe = [['Date', 'Gazole', 'Gazole non routier', 'Fioul domestique'], [d('2026-11-20'), 2, 1.6, 1.5], [d('2026-11-27'), 2, 1.6, 1.5]];
  assert.equal(analyser([{ nom: 'Feuil1', lignes: sansTaxe }]).ok, false);
  const sansGnr = [['Date', 'Gazole TTC', 'Fioul domestique TTC'], [d('2026-11-20'), 2, 1.5], [d('2026-11-27'), 2, 1.5]];
  const r = analyser([{ nom: 'Feuil1', lignes: sansGnr }]);
  assert.equal(r.ok, false); assert.match(r.raison, /gnr/);
  const inverse = [['Date', 'Gazole TTC', 'GNR TTC', 'FOD TTC', 'Gazole HTT', 'GNR HTT', 'FOD HTT'], [d('2026-11-20'), 1, 1, 1, 2, 2, 2], [d('2026-11-27'), 1, 1, 1, 2, 2, 2]];
  assert.equal(analyser([{ nom: 'X', lignes: inverse }]).ok, false);
});
