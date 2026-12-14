// Rappels par e-mail (14/12/2026) : échéances, contrôles, libellés, e-mail, copie dans la fonction Edge.
// node --test tests/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const R = require('../js/rappels-regles.js');
const SPE = require('../js/spec-envoi.js');

const base = { nom: 'Envoyer les journalières', note: '', declencheur: 'jour_non_envoye', grilles: null, recurrence: 'ouvres', jours: [], jour_mois: 1, heure: '10:00', destinataires: ['quentin.d@hympyr.fr'], actif: true };
const t = (jour, hm) => ({ jour, hm, min: R.minutes(hm) });

test('copie de la fonction Edge identique au module de la page', () => {
  assert.equal(readFileSync(new URL('../supabase/functions/gt-rappels/partage/rappels-regles.js', import.meta.url), 'utf8'), readFileSync(new URL('../js/rappels-regles.js', import.meta.url), 'utf8'));
});

test('heures : quarts d\'heure de 6 h à 20 h', () => {
  assert.equal(R.HEURES[0], '06:00');
  assert.equal(R.HEURES.at(-1), '20:00');
  assert.equal(R.HEURES.length, 57);
  assert.ok(!R.heureValide('10:10'));
  assert.equal(R.heureFr('09:30'), '9 h 30');
  assert.equal(R.heureFr('10:00'), '10 h');
});

test('échéance : jours ouvrés, à partir de l\'heure et pendant 2 heures', () => {
  assert.equal(R.echeance(base, t('2026-12-14', '09:59')), null);          // lundi, trop tôt
  assert.equal(R.echeance(base, t('2026-12-14', '10:03')), '2026-12-14');
  assert.equal(R.echeance(base, t('2026-12-14', '11:59')), '2026-12-14');
  assert.equal(R.echeance(base, t('2026-12-14', '12:00')), null);          // fenêtre dépassée
  assert.equal(R.echeance(base, t('2026-12-19', '10:03')), null);          // samedi
  assert.equal(R.echeance({ ...base, actif: false }, t('2026-12-14', '10:03')), null);
});

test('échéance : tous les jours, jours choisis, mensuel', () => {
  assert.equal(R.echeance({ ...base, recurrence: 'tous' }, t('2026-12-20', '10:03')), '2026-12-20');
  const lm = { ...base, recurrence: 'jours', jours: [1, 3] };
  assert.equal(R.echeance(lm, t('2026-12-14', '10:03')), '2026-12-14');   // lundi
  assert.equal(R.echeance(lm, t('2026-12-15', '10:03')), null);           // mardi
  const m = { ...base, recurrence: 'mois', jour_mois: 5 };
  assert.equal(R.echeance(m, t('2026-12-04', '10:03')), null);            // avant le 5
  assert.equal(R.echeance(m, t('2026-12-05', '10:03')), null);            // samedi 5 : reporté
  assert.equal(R.echeance(m, t('2026-12-07', '10:03')), '2026-12');       // lundi 7 : premier jour ouvré
});

test('contrôles', () => {
  assert.deepEqual(R.verifier(base), []);
  assert.ok(R.verifier({ ...base, nom: ' ' }).some(e => /nom/.test(e)));
  assert.ok(R.verifier({ ...base, declencheur: 'regle_libre' }).some(e => /déclencheur/.test(e)));
  assert.ok(R.verifier({ ...base, recurrence: 'jours', jours: [] }).some(e => /jour/.test(e)));
  assert.ok(R.verifier({ ...base, recurrence: 'mois', jour_mois: 31 }).some(e => /28/.test(e)));
  assert.ok(R.verifier({ ...base, heure: '22:00' }).some(e => /Heure/.test(e)));
  assert.ok(R.verifier({ ...base, destinataires: ['client@exemple.fr'] }).some(e => /@hympyr\.fr/.test(e)));
  assert.ok(R.verifier({ ...base, destinataires: [] }).some(e => /destinataire/.test(e)));
});

test('libellés', () => {
  assert.equal(R.resume(base), 'Jours ouvrés à 10 h, si grilles journalières non envoyées');
  assert.equal(R.libelleRecurrence({ ...base, recurrence: 'jours', jours: [3, 1] }), 'Lundi, mercredi à 10 h');
  assert.equal(R.libelleRecurrence({ ...base, recurrence: 'mois', jour_mois: 1, heure: '08:30' }), 'Le 1er du mois (ou le jour ouvré suivant) à 8 h 30');
  assert.equal(R.resume({ ...base, declencheur: 'toujours' }), 'Jours ouvrés à 10 h, sans condition');
});

test('grilles regardées : même fréquence que l\'envoi', () => {
  const clients = [{ id: 1, nom: 'Malet', actif: true, config: { frequence: 'hebdo' } }, { id: 4, nom: 'Jour', actif: true, config: { frequence: 'journaliere' } }, { id: 5, nom: 'Off', actif: false, config: { frequence: 'journaliere' } }];
  const specs = [{ id: 1, nom: 'CCJ', modele: 'ccj', config: {} }, { id: 3, nom: 'Tarn', modele: 'tarn', config: { envoi: { frequence: 'journaliere' } } }, { id: 6, nom: 'Tarn M', modele: 'tarn', config: {} }];
  assert.deepEqual(R.grillesPossibles('jour_non_envoye', clients, specs).map(g => g.cle), ['cli:4', 'spec:1', 'spec:3']);
  assert.deepEqual(R.grillesPossibles('hebdo_non_envoye', clients, specs).map(g => g.cle), ['cli:1']);
  assert.deepEqual(R.grillesPossibles('toujours', clients, specs), []);
  for (const g of specs) assert.equal(R.frequenceSpec(g), SPE.frequence(g)); // même règle que l'envoi automatique
  assert.ok(R.concerne({ grilles: null }, 'cli:4'));
  assert.ok(!R.concerne({ grilles: ['spec:1'] }, 'cli:4'));
});

test('e-mail : nom, note, ce qui manque, lien ; essai signalé', () => {
  const m = R.composer({ ...base, note: 'Bouton Envoyer de chaque fiche.\n<b>x</b>' }, { jour: '2026-12-14', details: ['Colas (spécifique)'] });
  assert.equal(m.sujet, 'Rappel · Envoyer les journalières');
  assert.match(m.html, /Colas \(spécifique\)/);
  assert.match(m.html, /14\/12\/2026/);
  assert.match(m.html, /&lt;b&gt;x/);           // la note est échappée
  assert.match(m.html, /#grilles\/specifiques/);
  const e = R.composer(base, { jour: '2026-12-14', essai: true, condition: false, par: 'quentin.d@hympyr.fr' });
  assert.equal(e.sujet, '[ESSAI] Rappel · Envoyer les journalières');
  assert.match(e.html, /rien à signaler/);
});
