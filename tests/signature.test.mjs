// Signature Hympyr Energies des e-mails clients (17/12/2026) : contenu, images en ligne, copies Edge à jour.
// node --test tests/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const SIG = require('../js/mail-signature.js');
const SPM = require('../js/spec-mail.js');
const lire = (c) => fs.readFileSync(new URL('../' + c, import.meta.url));

test('signature : équipe approvisionnement, liens fournis par Quentin, bandeau', () => {
  const h = SIG.html();
  assert.match(h, /L&#39;équipe approvisionnement/);
  assert.doesNotMatch(h, /Quentin|DEBRIE|quentin\.d@/i);
  for (const u of ['https://www.instagram.com/hympyr/', 'https://www.linkedin.com/company/106211834', 'https://hympyr.fr/#cpostal', 'https://hympyr.fr/#prix-carburant', 'https://hympyr.fr/#date-reappro', 'mailto:appro@hympyr.fr'])
    assert.ok(h.includes(u), u);
  assert.match(h, /src="assets\/mail\/banniere\.png"/);
  const c = SIG.html({ images: 'cid' });
  for (const i of Object.values(SIG.IMAGES)) assert.ok(c.includes(`src="cid:${i.cid}"`), i.cid);
  assert.doesNotMatch(c, /assets\/mail/);
  assert.match(SIG.texte(), /appro@hympyr\.fr\n05 61 70 03 27/);
});

test('le nom final du message n\'est pas répété (la signature le porte)', () => {
  assert.equal(SIG.sansNomFinal("Bien cordialement,\n**L'équipe approvisionnement**"), 'Bien cordialement,');
  assert.equal(SIG.sansNomFinal("Bien cordialement,\nL’équipe d’approvisionnement\n"), 'Bien cordialement,');
  assert.equal(SIG.sansNomFinal('Merci,\nRomain'), 'Merci,\nRomain');
  const m = SPM.composer({ grille: { nom: 'Colas', modele: 'colas', config: {} }, cotation: { jour: '2026-12-17' }, formats: ['xlsx'], cible: 'client', images: 'cid' });
  assert.equal((m.html.match(/équipe approvisionnement/g) || []).length, 1);
  assert.match(m.html, /Bien cordialement,<\/p>/);
  assert.match(m.html, /cid:hympyr-banniere/);
});

test('copies Edge et images en ligne à jour (sinon : node scripts/mail-images.mjs)', () => {
  for (const f of ['gt-clients-envoi', 'gt-spec-envoi', 'gt-mp-envoi']) {
    assert.equal(lire(`supabase/functions/${f}/partage/mail-signature.js`).toString(), lire('js/mail-signature.js').toString());
    const ts = lire(`supabase/functions/${f}/partage/mail-images.ts`).toString();
    for (const i of Object.values(SIG.IMAGES)) assert.ok(ts.includes(lire('assets/mail/' + i.fichier).toString('base64')), `${f} : ${i.fichier}`);
  }
});
