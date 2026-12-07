// E-mail « nouveau barème DIREM » (supabase/functions/gt-direm-alerte/message.mjs)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { composerMessage, baseM3, semaineIso } from '../supabase/functions/gt-direm-alerte/message.mjs';

// Relevé réel du 27/11/2026 (fichier du ministère) et semaine précédente
const B = { releve_le: '2026-11-27', lundi: '2026-11-30', ttc: { gazole: 2.0193, gnr: 1.637, fod: 1.5622 },
  precedent: { releve_le: '2026-11-20', ttc: { gazole: 2.0983, gnr: 1.6758, fod: 1.6236 } } };

test('bases HT par m³ identiques à l\'outil', () => {
  assert.equal(baseM3(1.637), 1364.17);
  assert.equal(baseM3(2.0193), 1682.75);
  assert.equal(baseM3(1.5622), 1301.83);
  assert.deepEqual(semaineIso('2026-11-30'), { annee: 2026, semaine: 49 });
});

test('sujet, tableau, écarts et prix à fixer', () => {
  const m = composerMessage(B, ['Tous', 'Enrobés Sud', 'Omni Travaux']);
  assert.equal(m.sujet, 'Barème DIREM semaine 49 : GNR 1,6370 € TTC/l (−0,0388)');
  assert.match(m.html, /1 364,17 €/);
  assert.match(m.html, /▼ −32,33 € \/ m³/);            // GNR : 1364,17 - 1396,50
  assert.match(m.html, /Prix à fixer cette semaine/);
  assert.match(m.html, /Enrobés Sud/);
  assert.doesNotMatch(m.html, /Envoi de test/);
  assert.match(m.texte, /GNR : 1,6370 € TTC\/l, base 1 364,17 € HT\/m³ \(−32,33\)/);
});

test('mode test, sans semaine précédente, noms échappés', () => {
  const m = composerMessage({ ...B, precedent: null }, ['<b>X</b>'], { test: true });
  assert.ok(m.sujet.startsWith('[TEST] Barème DIREM semaine 49 : GNR 1,6370 € TTC/l'));
  assert.ok(!m.sujet.includes('('));
  assert.match(m.html, /Envoi de test/);
  assert.match(m.html, /&lt;b&gt;X&lt;\/b&gt;/);
});
