// Tests du moteur chantiers TP et SMDEA : node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const T = require('../js/tp-calcul.js');

// Barème du 12/10/2026 lu sur le bordereau SMDEA : 1,94025 € HT/l (gazole) et 1,70833 € HT/l (GNR), TVA 20 %
const B = { gazole_ttc: 2.3283, gnr_ttc: 2.05, fod_ttc: 1.5622 };

test('le barème HT est le TTC divisé par 1,2 (bordereau SMDEA)', () => {
  const b = T.bases(B, 20);
  assert.equal(b.PGOD.ht_l, 1.94025);
  assert.equal(b.PGNRD.ht_l, 1.70833);
  assert.equal(b.PGOD.ht_m3, 1940.25);
  assert.equal(b.PGNRD.ht_m3, 1708.33);
  assert.equal(b.PFODD.ht_m3, 1301.83);
});

test('SMDEA : les 12 lots du bordereau, au centime de centime près', () => {
  const s = T.calculerSmdea(T.SMDEA_DEFAUT, B, 20);
  const net = Object.fromEntries(s.map(l => [l.lot, l.net_ht_l]));
  assert.equal(s.length, 12);
  assert.deepEqual(net, { 1: 1.93025, 2: 1.66833, 3: 1.93025, 4: 1.66833, 5: 1.93025, 6: 1.93025, 7: 1.66833, 8: 1.95025, 9: 1.95025, 10: 1.95025, 11: 1.95025, 12: 1.93025 });
  assert.equal(s[0].designation, 'Fourniture de gazole supérieur livré dans la cuve située au centre de LE FOSSAT');
  assert.equal(s[1].bareme_ht_l, 1.70833);
  assert.deepEqual(T.verifierSmdea(T.SMDEA_DEFAUT), []);
});

test('chantiers : grille par défaut, NGE regroupés', () => {
  const g = T.calculerChantiers(T.CHANTIERS_DEFAUT, B, { l1: 1700, l2: 1695.5 }, 20);
  const parNom = Object.fromEntries(g.map(c => [c.nom, c.lignes]));
  assert.equal(g.length, 11);
  assert.equal(parNom['Tous'][0].ht_m3, 1700);
  assert.equal(parNom['Enrobés Sud'][0].ht_m3, 1695.5);
  assert.equal(parNom['Omni Travaux'][0].ht_m3, null);       // prix manuel pas encore saisi
  assert.equal(parNom['Eiffage Saint-Béat'][0].ht_m3, 1768.33); // PGNRD + 60
  assert.equal(parNom['Guintoli Tarbes'][0].ht_m3, 1708.33);
  assert.equal(parNom['Sablière Malet'][0].ht_m3, 1693.33);    // PGNRD - 15
  assert.equal(parNom['Lherm TP GO'][0].ht_m3, 1930.25);       // PGOD - 10
  assert.deepEqual(parNom['NGE 31-81-82'].map(l => l.ht_m3), [1768.33, 1708.33, 1693.33, 1688.33]);
  assert.deepEqual(parNom['NGE 11-09-65'].map(l => l.ht_m3), [1798.33, 1738.33, 1713.33, 1703.33]);
  assert.deepEqual(T.verifierChantiers(T.CHANTIERS_DEFAUT), []);
});

test('contrôles de la grille chantiers', () => {
  const c = JSON.parse(JSON.stringify(T.CHANTIERS_DEFAUT));
  c[1].nom = 'tous';
  c[9].lignes[1].palier = '< 500 L';
  c[3].lignes[0].ajout = 1.234;
  c[4].lignes[0].base = 'XX';
  const pbs = T.verifierChantiers(c);
  assert.equal(pbs.length, 4, pbs.join(' | '));
});

test('saisie du barème : €/l, c€/l et €/m³', () => {
  assert.equal(T.lireLitre('2,0193'), 2.0193);
  assert.equal(T.lireLitre('201,93'), 2.0193);
  assert.equal(T.lireLitre('2019,3'), 2.0193);
  assert.equal(T.lireLitre('2.05 €'), 2.05);
  assert.equal(T.lireLitre('abc'), null);
  assert.equal(T.lireLitre('0,1'), null);
  assert.equal(T.lireMontant('-0,010', 3), -0.01);
  assert.equal(T.lireMontant('−15'), -15);
  assert.equal(T.lireMontant('1,234'), null);
});

test('semaines ISO et lundis', () => {
  assert.deepEqual(T.semaineIso('2026-10-12'), { annee: 2026, semaine: 42 });
  assert.deepEqual(T.semaineIso('2026-11-30'), { annee: 2026, semaine: 49 });
  assert.deepEqual(T.semaineIso('2027-01-01'), { annee: 2026, semaine: 53 });
  assert.deepEqual(T.semaineIso('2027-01-04'), { annee: 2027, semaine: 1 });
  assert.equal(T.lundi('2026-12-04'), '2026-11-30');
  assert.equal(T.lundi('2026-11-30'), '2026-11-30');
  assert.equal(T.lundi('2026-12-06'), '2026-11-30');
});

test('produit de chaque ligne : choisi, sinon déduit de la base (prix saisi = GNR)', () => {
  assert.equal(T.produitDeLigne({ base: 'PGNRD' }), 'gnr');
  assert.equal(T.produitDeLigne({ base: 'PGOD' }), 'gazole');
  assert.equal(T.produitDeLigne({ base: 'PFODD' }), 'fod');
  assert.equal(T.produitDeLigne({ base: 'MANUEL' }), 'gnr');
  assert.equal(T.produitDeLigne({ base: 'MANUEL', produit: 'fod' }), 'fod');
  assert.equal(T.produitDeLigne({ base: 'PGNRD', produit: 'inconnu' }), 'gnr');
  assert.equal(T.produitDeLigne({ produit: 'GO' }), 'gazole');   // lot SMDEA
  assert.equal(T.produitDeLigne({ produit: 'GNR' }), 'gnr');
  const ch = [{ id: 'c', nom: 'Essai', lignes: [{ id: 'a', palier: null, base: 'PGNRD', produit: 'fod', ajout: 0 }] }];
  assert.deepEqual(T.verifierChantiers(ch), []);
  assert.equal(T.calculerChantiers(ch, { gazole_ttc: 2, gnr_ttc: 1.6, fod_ttc: 1.5 })[0].lignes[0].produit, 'fod');
  ch[0].lignes[0].produit = 'kerosene';
  assert.match(T.verifierChantiers(ch).join(' '), /produit GNR, FOD ou gazole/);
  assert.ok(T.CHANTIERS_DEFAUT.every(c => c.lignes.every(l => l.produit === (l.base === 'PGOD' ? 'gazole' : 'gnr'))));
});
