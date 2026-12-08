// Grilles journalières (refonte, lot 4, 08/12/2026) : prix de base saisi chaque matin, envoi à l'heure des Réglages.
// node --test tests/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const C = require('../js/cli-calcul.js');
const MAIL = require('../js/cli-mail.js');
const XLSX = require('../js/cli-xlsx.js');
const PDF = require('../js/cli-pdf.js');

const malet = { ...C.MODELES.malet, config: { ...C.MODELES.malet.config, frequence: 'journaliere', formats: ['pdf', 'xlsx', 'csv'] } };
const bases = { PGNRD: 1333.58, PGOD: null, PFODD: null };

test('fréquence : hebdo par défaut, journalière sur demande', () => {
  assert.equal(C.frequence({}), 'hebdo');
  assert.equal(C.frequence({ frequence: 'mensuelle' }), 'hebdo');
  assert.equal(C.frequence(malet.config), 'journaliere');
  assert.ok(C.estJour(malet.config));
  assert.deepEqual(C.verifier({ nom: 'X', destinataires: [], copies: [], config: { ...malet.config, frequence: 'mensuelle' } }).filter(e => /réquence/.test(e)).length, 1);
});

test('calcul sur le prix de base du jour (au lieu du barème DIREM)', () => {
  const r = C.calculer(malet.config, null, 20, bases);
  assert.equal(r.bases.PGNRD, 1333.58);
  assert.equal(r.sections[0].lignes[0].prix.k1, 1393.58); // < 500 L : base + 60 €
  assert.equal(r.sections[1].lignes[4].prix.k1, 1253.58); // 10 000 à 15 000 L : base − 80 €
  // grille par lots : prix net HT par litre = prix de base / 1 000 + ajustement
  const lots = C.calculer({ type: 'lots', lots: [{ id: 'l1', lot: 1, produit: 'gnr', base: 'PGNRD', designation: 'x', qmin: 0, qmax: 1, ajust: -0.01 }] }, null, 20, bases);
  assert.equal(lots.lots[0].net_ht_l, 1.32358);
});

test('saisie du prix du jour : mêmes règles que la base (SQL 44)', () => {
  assert.deepEqual(C.verifierPrixJour({ PGNRD: 1333.58 }, ['PGNRD']), []);
  assert.equal(C.verifierPrixJour({ PGNRD: 1333.585 }).length, 1);
  assert.equal(C.verifierPrixJour({ PGNRD: 200 }).length, 1);
  assert.equal(C.verifierPrixJour({}).length, 1);
  assert.match(C.verifierPrixJour({ PGNRD: 1300 }, ['PGNRD', 'PGOD'])[0], /gazole/);
  assert.deepEqual(C.basesDeGrille(malet.config), ['PGNRD']);
});

test('garde-fou : plus de 8 % sur le prix de base GNR', () => {
  assert.equal(C.horsNormeBases({ PGNRD: 1300 }, { PGNRD: 1250 }), false);
  assert.equal(C.horsNormeBases({ PGNRD: 1400 }, { PGNRD: 1250 }), true);
  assert.equal(C.horsNormeBases({ PGNRD: 1400 }, null), false);
});

test('heure d\'envoi : quart d\'heure entre 8 h 30 et 18 h 30, heure de Paris', () => {
  assert.ok(C.heureValide('10:00')); assert.ok(C.heureValide('08:30')); assert.ok(C.heureValide('18:30'));
  assert.ok(!C.heureValide('08:15')); assert.ok(!C.heureValide('18:45')); assert.ok(!C.heureValide('10:10')); assert.ok(!C.heureValide('7:30'));
  assert.equal(C.heureFr('10:00'), '10 h'); assert.equal(C.heureFr('09:45'), '9 h 45');
  // 08/12/2026 9 h UTC = 10 h à Paris (hiver) ; 15/06/2026 8 h UTC = 10 h (été)
  assert.deepEqual(C.maintenantParis(new Date('2026-12-08T09:00:00Z')), { jour: '2026-12-08', hm: '10:00', min: 600 });
  assert.equal(C.maintenantParis(new Date('2026-06-15T08:00:00Z')).hm, '10:00');
  assert.equal(C.maintenantParis(new Date('2026-12-08T23:30:00Z')).jour, '2026-12-09');
  assert.ok(C.estOuvre('2026-12-11')); assert.ok(!C.estOuvre('2026-12-12')); assert.ok(!C.estOuvre('2026-12-13'));
  assert.equal(C.lundiDe('2026-12-10'), '2026-12-07'); assert.equal(C.jourFr('2026-12-08'), 'mardi 08/12/2026');
});

test('documents journaliers : datés du jour, ni code interne, ni DIREM, ni ministère', () => {
  class FauxPdf {
    constructor() { this.textes = []; return new Proxy(this, { get: (o, k) => k in o ? o[k] : (k === 'getTextWidth' ? s => String(s).length : k === 'splitTextToSize' ? s => [String(s)] : () => o) }); }
    text(t) { this.textes.push([].concat(t).join(' ')); return this; }
  }
  const d = { client: malet, calcul: C.calculer(malet.config, null, 20, bases), bases_prec: C.nettoyerBases({ PGNRD: 1300 }), lundi: '2026-12-07', releve_le: '', jour: '2026-12-08', tva: 20, cible: 'client' };
  const m = MAIL.composer(C, d);
  const pdf = PDF.dessiner(FauxPdf, d, {});
  const xl = XLSX.construire({ strToU8: t => Buffer.from(t, 'utf8'), zipSync: x => x }, d);
  const sorties = { objet: m.sujet, html: m.html, texte: m.texte, csv: XLSX.construireCsv(d), excel: xl['xl/worksheets/sheet1.xml'].toString(), pdf: pdf.textes.join('\n') };
  for (const [k, v] of Object.entries(sorties)) {
    assert.doesNotMatch(v, /\b(PGNRD|PGOD|PFODD|PRGNR|PRFOD)\b/, `code interne dans ${k}`);
    assert.doesNotMatch(v, /DIREM|minist[eè]re|DGEC/i, `mention hebdomadaire dans ${k}`);
  }
  assert.match(m.sujet, /mardi 08\/12\/2026/);
  assert.match(sorties.pdf, /08\/12\/2026/);
  assert.equal(C.nomFichier(malet, '2026-12-07', '2026-12-08'), 'tarifs_malet_2026-12-08.pdf');
  assert.equal(XLSX.nomFichierXlsx(malet, '2026-12-07', '2026-12-08'), 'tarifs_malet_2026-12-08.xlsx');
  assert.equal(XLSX.nomFichierCsv(malet, '2026-12-07', '2026-12-08'), 'tarifs_malet_2026-12-08.csv');
  // garde-fou : bandeau équipe adapté
  const eq = MAIL.composer(C, { ...d, cible: 'equipe', variation: 0.1 });
  assert.match(eq.sujet, /À VÉRIFIER/); assert.match(eq.html, /prix de base GNR varie/);
});

test('modèle d\'e-mail : celui de la fréquence, tant qu\'il n\'est pas personnalisé', () => {
  assert.equal(MAIL.modeleDefaut({ frequence: 'journaliere' }), MAIL.MODELE_JOUR);
  assert.equal(MAIL.modeleDefaut({}), MAIL.MODELE);
  assert.equal(MAIL.modele(malet.config).objet, MAIL.MODELE_JOUR.objet);
  assert.deepEqual(MAIL.verifier({ objet: MAIL.MODELE_JOUR.objet, corps: MAIL.MODELE_JOUR.corps }), []);
});

test('journalière : GNR et gazole saisis chaque matin, garde-fou 8 % sur les deux', () => {
  assert.deepEqual(C.BASES_JOUR, ['PGNRD', 'PGOD']);
  assert.equal(C.horsNormeBases({ PGNRD: 1300, PGOD: 1700 }, { PGNRD: 1290, PGOD: 1500 }), true);
  assert.deepEqual(C.ecartsBases({ PGNRD: 1300, PGOD: 1700 }, { PGNRD: 1290, PGOD: 1500 }).map(x => x.k), ['PGOD']);
  assert.equal(C.horsNormeBases({ PGNRD: 1300, PGOD: 1510 }, { PGNRD: 1290, PGOD: 1500 }), false);
});

test('journalière : prix de base masqué dans les documents client, sauf case cochée ou grille par lots', () => {
  const M = require('../js/cli-mail.js'), Xl = require('../js/cli-xlsx.js');
  const cfg = { frequence: 'journaliere', type: 'classique', sections: [{ id: 's', titre: 'T', colonnes: [{ id: 'k1', libelle: 'GNR', base: 'PGNRD', produit: 'gnr' }], lignes: [{ id: 'l', palier: 'a', ajouts: { k1: 10 } }] }] };
  assert.equal(C.baseVisible(cfg, '2026-12-08'), false);
  assert.equal(C.baseVisible({ ...cfg, afficher_base: true }, '2026-12-08'), true);
  assert.equal(C.baseVisible({ ...cfg, type: 'lots' }, '2026-12-08'), true);
  assert.equal(C.baseVisible(cfg, null), true);
  const d = c => ({ client: { nom: 'X', slug: 'x', config: c }, calcul: C.calculer(c, null, 20, { PGNRD: 1333.58 }), bases_prec: null, lundi: '2026-12-07', jour: '2026-12-08' });
  const masque = M.composer(C, d(cfg)), vu = M.composer(C, d({ ...cfg, afficher_base: true }));
  assert.ok(!/1 333,58/.test(masque.html) && !/Prix de base/.test(masque.html) && !/1 333,58/.test(masque.texte));
  assert.ok(/1 343,58/.test(masque.html));
  assert.ok(/Prix de base GNR HT/.test(vu.html) && /1 333,58/.test(vu.html));
  const csv = Xl.construireCsv(d(cfg));
  assert.ok(!/Prix de base/.test(csv) && !/1333,58/.test(csv) && /1343,58/.test(csv));
  assert.ok(/1333,58/.test(Xl.construireCsv(d({ ...cfg, afficher_base: true }))));
});
