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
  for (const l of ['SP95-E10', 'Super SP95 - E10', 'Eurosuper sp95-e10', 'Sans plomb 95-E10']) assert.equal(produitDe(l), 'sp95', l);
  for (const l of ['SP95', 'SP95-E5', 'Super SP98', 'E85']) assert.equal(produitDe(l), null, l);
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
  assert.equal(r.sp95_e10_ttc, 1.81);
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

// Disposition réelle du fichier du ministère (relevée le 04/12/2026) : trois feuilles, libellés « H.T.T. » / « T.T.C. »
// avec points, deux tranches de fioul domestique, puis des moyennes mensuelles datées du 1er du mois sous les relevés.
test('disposition réelle : moyennes mensuelles ignorées, tranche FOD 2 000 à 4 999 l', () => {
  const D = (j) => new Date(j + 'T00:00:00');
  const fin = (n) => [[], [], [], [`MOYENNES ${n}`, null], [D('2026-11-01'), 9, 9, 9, 9], [], ['MOYENNES ANNUELLES'], ['2025', 9, 9]];
  const feuilles = [
    { nom: 'Carburants routiers', lignes: [
      [null, 'PRIX DE VENTE H.T.T. (en euro par litre)', null, 'PRIX DE VENTE T.T.C. (en euro par litre)', null],
      ['Date', 'Gazole', 'Super SP98', 'Gazole', 'Super SP98'],
      [D('2026-11-20'), 1.1411, 1.0132, 2.0983, 2.0441],
      [D('2026-11-27'), 1.0752, 0.9839, 2.0193, 2.0089],
      ...fin('MENSUELLES')] },
    { nom: 'Carburants non routiers', lignes: [
      [null, 'PRIX DE VENTE H.T.T. (en euro par litre)', 'PRIX DE VENTE T.T.C. (en euro par litre)'],
      ['Date', 'Gazole non routier (livraisons inférieures à 5 000 litres)', 'Gazole non routier (livraisons inférieures à 5 000 litres)'],
      [D('2026-11-20'), 1.0286, 1.6758],
      [D('2026-11-27'), 0.9963, 1.637],
      ...fin('MENSUELLES')] },
    { nom: 'Combustibles', lignes: [
      [null, 'PRIX DE VENTE H.T.T.', null, null, 'PRIX DE VENTE T.T.C.', null, null, 'PRIX DE VENTE H.T.V.A.'],
      ['Date', 'Fioul domestique (livraisons de plus de 27 000 l.) en euro par litre', 'Fioul domestique (livraisons de 2 000 à 4 999 l.) en euro par litre', 'Fioul lourd (teneur en soufre <= 1%) en euro par tonne',
        'Fioul domestique (livraisons de plus de 27 000 l.) en euro par litre', 'Fioul domestique (livraisons de 2 000 à 4 999 l.) en euro par litre', 'Fioul lourd (teneur en soufre <= 1%) en euro par tonne', 'Fioul lourd'],
      [D('2026-11-20'), 1.1035, 1.1864, 500, 1.5241, 1.6236, 640, 600],
      [D('2026-11-27'), 1.0594, 1.1352, 500, 1.4712, 1.5622, 640, 600],
      ...fin('MENSUELLES')] },
  ];
  const r = analyser(feuilles);
  assert.equal(r.ok, true, r.raison);
  assert.equal(r.releve_le, '2026-11-27');
  assert.equal(r.lundi, '2026-11-30');
  assert.deepEqual(r.ttc, { gazole: 2.0193, gnr: 1.637, fod: 1.5622 });
  assert.deepEqual(r.htt, { gazole: 1.0752, gnr: 0.9963, fod: 1.1352 });
  assert.equal(r.precedent.releve_le, '2026-11-20');
  assert.match(r.colonnes.fod, /2 000 à 4 999/);
  assert.equal(r.sp95_e10_ttc, null); // colonne absente : la lecture aboutit quand même
  assert.equal(taxeDe('PRIX DE VENTE H.T.V.A.'), null);
});
