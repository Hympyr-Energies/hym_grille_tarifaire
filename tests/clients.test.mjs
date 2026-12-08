// Tests des grilles clients (Sablières Malet, NGE) : node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { composerMessageClient } from '../supabase/functions/gt-clients-envoi/message.mjs';
const require = createRequire(import.meta.url);
const C = require('../js/cli-calcul.js');
const T = require('../js/tp-calcul.js');

// Semaine 49 : GNR 1,6878 € TTC/l -> PRGNR (= PGNRD) 1 406,50 € HT/m³, comme les fichiers Malet et NGE du 30/11/2026
const S49 = { gnr: 1.6878, gazole: 2.0913, fod: 1.5622 };
const prix = (calc, si, k = 'k1') => calc.sections[si].lignes.map(l => l.prix[k]);

test('base : même règle que la grille chantiers (HT = TTC ÷ 1,2, en € par m³)', () => {
  const b = C.bases(S49), t = T.bases({ gnr_ttc: S49.gnr, gazole_ttc: S49.gazole, fod_ttc: S49.fod }, 20);
  assert.equal(b.PGNRD, 1406.5);
  assert.equal(b.PGOD, t.PGOD.ht_m3);
  assert.equal(b.PFODD, t.PFODD.ht_m3);
});

test('Sablières Malet : prix identiques à l\'offre semaine 49', () => {
  const m = C.MODELES.malet, c = C.calculer(m.config, S49);
  assert.deepEqual(prix(c, 0), [1466.5, 1406.5, 1391.5, 1386.5]);
  assert.deepEqual(prix(c, 1), [1391.5, 1386.5, 1381.5, 1356.5, 1326.5]);
  assert.deepEqual(C.verifier(m), []);
});

test('NGE : GNR et GNR additivé identiques au fichier semaine 49', () => {
  const c = C.calculer(C.MODELES.nge.config, S49);
  assert.deepEqual(prix(c, 0, 'k1'), [1466.5, 1406.5, 1391.5, 1386.5]);
  assert.deepEqual(prix(c, 0, 'k2'), [1486.5, 1426.5, 1411.5, 1406.5]);
  assert.deepEqual(prix(c, 1, 'k1'), [1486.5, 1426.5, 1411.5, 1406.5]);
  assert.deepEqual(prix(c, 1, 'k2'), [1506.5, 1446.5, 1431.5, 1426.5]);
});

test('case vide = sur demande ; base absente = pas de prix', () => {
  const cfg = JSON.parse(JSON.stringify(C.MODELES.nge.config));
  cfg.sections[0].lignes[0].ajouts.k2 = null;
  cfg.sections[0].colonnes[1].base = 'PGOD';
  const c = C.calculer(cfg, { gnr: 1.6878 });
  assert.equal(c.sections[0].lignes[0].prix.k2, null);
  assert.equal(c.sections[0].lignes[1].prix.k2, null); // pas de barème gazole
  assert.equal(c.sections[0].lignes[1].prix.k1, 1406.5);
});

test('contrôles : copies internes seulement, mode automatique avec destinataire, montants bornés', () => {
  const g = JSON.parse(JSON.stringify(C.MODELES.malet));
  assert.ok(C.verifier({ ...g, copies: ['x@gmail.com'] }).some(e => /@hympyr\.fr/.test(e)));
  assert.ok(C.verifier({ ...g, mode: 'auto', destinataires: [] }).some(e => /automatique/.test(e)));
  assert.ok(C.verifier({ ...g, destinataires: ['pas-une-adresse'] }).some(e => /invalide/.test(e)));
  g.config.sections[0].lignes[0].ajouts.k1 = 5000;
  assert.ok(C.verifier(g).some(e => /ajout invalide/.test(e)));
});

test('garde-fou : variation du GNR au-delà de 8 % en une semaine', () => {
  assert.equal(C.horsNorme({ gnr: 1.6003 }, { gnr: 1.6878 }), false); // −5,2 %
  assert.equal(C.horsNorme({ gnr: 1.50 }, { gnr: 1.6878 }), true);    // −11 %
  assert.equal(C.horsNorme({ gnr: 1.6 }, null), false);
});

test('e-mail : un seul client, ses prix, le bon objet selon la cible', () => {
  const m = C.MODELES.nge, calc = C.calculer(m.config, { gnr: 1.6003 });
  const d = { client: m, calcul: calc, bases_prec: C.bases(S49), lundi: '2026-12-07', releve_le: '2026-12-04', destinataires: m.destinataires };
  const e = composerMessageClient(C, { ...d, cible: 'client' });
  assert.equal(e.sujet, 'Hympyr Energies · Vos tarifs semaine 50 · NGE');
  assert.match(e.html, /1 393,58 €/);
  assert.match(e.html, /−72,92 €/);
  assert.doesNotMatch(e.html, /Malet|malet/);
  assert.doesNotMatch(e.html, /Envoi de test/);
  assert.match(e.html, /du lundi 07\/12\/2026 au vendredi 11\/12\/2026/);
  assert.match(e.texte, /du lundi 07\/12\/2026 au vendredi 11\/12\/2026/);
  assert.deepEqual(C.periode('2026-12-07'), { debut: '2026-12-07', fin: '2026-12-11' });
  assert.match(e.html, /AdBlue vrac : 0,470 € HT \/ litre\./);
  const v = composerMessageClient(C, { ...d, cible: 'equipe', variation: -0.11 });
  assert.match(v.sujet, /^\[À VÉRIFIER\] /);
  assert.match(v.html, /11,0 %/);
});

test('AdBlue : prix au litre modifiable, ligne générée dans les conditions', () => {
  assert.deepEqual(C.mentions(C.MODELES.malet.config).slice(-1), ['AdBlue vrac à partir de 600 litres : 0,495 € HT / litre.']);
  assert.deepEqual(C.mentions({ mentions: ['A'], adblue: { prix: null } }), ['A']);
  const g = { nom: 'NGE', mode: 'arret', destinataires: [], copies: [], config: { ...C.MODELES.nge.config, adblue: { prix: 0.52 } } };
  assert.deepEqual(C.verifier(g), []);
  assert.equal(C.mentions(g.config).slice(-1)[0], 'AdBlue vrac : 0,520 € HT / litre.');
  assert.match(C.verifier({ ...g, config: { ...g.config, adblue: { prix: 9 } } }).join(), /AdBlue/);
  assert.match(C.verifier({ ...g, config: { ...g.config, adblue: { prix: NaN } } }).join(), /AdBlue/);
});

test('plus de mode test : Suspendu et Automatique seulement', () => {
  assert.deepEqual(C.MODES.map(m => m.k), ['arret', 'auto']);
  assert.match(C.verifier({ ...C.MODELES.nge, mode: 'test', copies: [] }).join(), /Mode d'envoi inconnu/);
});

test('Excel : une feuille avec les prix en nombres, la période et le logo du client', async () => {
  const { createRequire } = await import('node:module');
  const X = createRequire(import.meta.url)('../js/cli-xlsx.js');
  // fflate simulé : on lit les fichiers du classeur sans les zipper
  const faux = { strToU8: t => Buffer.from(t, 'utf8'), zipSync: f => f };
  const g = { ...C.MODELES.nge, logo: { data: 'data:image/png;base64,iVBORw0KGgo=', r: 3.1 } };
  const f = X.construire(faux, { client: g, calcul: C.calculer(g.config, { gnr: 1.6003 }), bases_prec: C.bases(S49), lundi: '2026-12-07', releve_le: '2026-12-04' });
  const feuille = f['xl/worksheets/sheet1.xml'].toString();
  assert.match(feuille, /<v>1393\.58<\/v>/);
  assert.match(feuille, /du lundi 07\/12\/2026 au vendredi 11\/12\/2026/);
  assert.match(feuille, /AdBlue vrac : 0,470/);
  assert.doesNotMatch(feuille, /Malet/);
  assert.ok(f['xl/media/logo.png'] && f['xl/drawings/drawing1.xml']);
  assert.equal(X.nomFichierXlsx({ slug: 'nge' }, '2026-12-07'), 'tarifs_nge_S50_2026.xlsx');
  const sans = X.construire(faux, { client: C.MODELES.malet, calcul: C.calculer(C.MODELES.malet.config, { gnr: 1.6003 }), lundi: '2026-12-07' });
  assert.equal(sans['xl/media/logo.png'], undefined);
});

test('nom du fichier PDF', () => {
  assert.equal(C.nomFichier({ slug: 'malet' }, '2026-12-14'), 'tarifs_malet_S51_2026.pdf');
});

test('la fonction Edge embarque les mêmes modules que la page', async () => {
  const fs = await import('node:fs');
  for (const f of ['cli-calcul.js', 'cli-pdf.js', 'cli-xlsx.js', 'cli-mail.js']) {
    assert.equal(fs.readFileSync(new URL('../supabase/functions/gt-clients-envoi/partage/' + f, import.meta.url), 'utf8'),
      fs.readFileSync(new URL('../js/' + f, import.meta.url), 'utf8'), `copie de ${f} à refaire (cp js/${f} supabase/functions/gt-clients-envoi/partage/)`);
  }
});

test('e-mail modifiable : balises de date, {grille} obligatoire, envoi d\'essai', () => {
  const M = createRequire(import.meta.url)('../js/cli-mail.js');
  const m = C.MODELES.malet, calc = C.calculer(m.config, { gnr: 1.6003 });
  const client = { ...m, config: { ...m.config, mail: { objet: 'Tarifs S{semaine} {annee} – {client}', corps: 'Bonjour **Franck**,\nprix valables {periode}.\n\n{grille}\n\nRelevé du {releve}. À bientôt' } } };
  const d = { client, calcul: calc, bases_prec: null, lundi: '2026-12-14', releve_le: '2026-12-11' };
  const e = composerMessageClient(C, { ...d, cible: 'client' });
  assert.equal(e.sujet, 'Tarifs S51 2026 – Sablières Malet');
  assert.match(e.html, /<p>Bonjour <b>Franck<\/b>,<br>prix valables du lundi 14\/12\/2026 au vendredi 18\/12\/2026\.<\/p>/);
  assert.match(e.html, /Relevé du 11\/12\/2026\. À bientôt/);
  assert.match(e.html, /Chantiers BAB/);
  assert.ok(e.html.indexOf('Bonjour') < e.html.indexOf('Chantiers BAB') && e.html.indexOf('Chantiers BAB') < e.html.indexOf('Relevé du'));
  assert.match(e.texte, /Bonjour Franck,/);
  const t = composerMessageClient(C, { ...d, cible: 'test', essai_a: C.ESSAI_A });
  assert.match(t.sujet, /^\[ESSAI\] Tarifs S51/);
  assert.match(t.html, /quentin\.d@hympyr\.fr, andrea\.d@hympyr\.fr/);
  // texte vide = modèle par défaut
  assert.equal(M.modele({ mail: { objet: ' ', corps: '' } }).objet, M.MODELE.objet);
  assert.deepEqual(M.verifier(M.MODELE), []);
  assert.deepEqual(M.verifier({}), []);
  assert.match(M.verifier({ corps: 'Bonjour {semaine}' }).join(), /\{grille\}/);
  assert.match(M.verifier({ corps: '{grille} {date}' }).join(), /Balise inconnue : \{date\}/);
  assert.match(M.verifier({ objet: '{grille}' }).join(), /objet/);
  // pas d'injection HTML par le texte libre
  const x = composerMessageClient(C, { ...d, client: { ...client, config: { ...client.config, mail: { corps: '<script>x</script>\n\n{grille}' } } } });
  assert.doesNotMatch(x.html, /<script>/);
});

test('GNR TP Esso Motor Plus en marron, fichiers joints au choix (PDF, Excel, CSV)', () => {
  assert.equal(C.COULEUR_PRODUIT.gnr.fond, '#E07A12');
  assert.equal(C.COULEUR_PRODUIT.gnr_plus.fond, '#5C3A1E');
  assert.ok(C.PRODUIT.gnr_plus);
  assert.deepEqual(C.formats({}), ['pdf', 'xlsx']);
  assert.deepEqual(C.formats({ formats: ['csv', 'pdf'] }), ['pdf', 'csv']);
  assert.equal(C.phrasePieces({ formats: ['pdf'] }), 'en pièce jointe, en PDF');
  assert.equal(C.phrasePieces({}), 'en pièces jointes, en PDF et en fichier Excel');
  assert.equal(C.phrasePieces({ formats: ['pdf', 'xlsx', 'csv'] }), 'en pièces jointes, en PDF, en fichier Excel et en fichier CSV');
  const g = { nom: 'NGE', mode: 'arret', destinataires: [], copies: [], config: { ...C.MODELES.nge.config, formats: [] } };
  assert.match(C.verifier(g).join(), /au moins un format/);
  assert.deepEqual(C.verifier({ ...g, config: { ...g.config, formats: ['csv'] } }), []);
  const X = createRequire(import.meta.url)('../js/cli-xlsx.js');
  const m = { ...C.MODELES.malet, config: { ...C.MODELES.malet.config, sections: C.MODELES.malet.config.sections.map(s => ({ ...s, colonnes: s.colonnes.map(k => ({ ...k, produit: 'gnr_plus' })) })) } };
  const csv = X.construireCsv({ client: m, calcul: C.calculer(m.config, { gnr: 1.6003 }), lundi: '2026-12-07', releve_le: '2026-12-04' });
  assert.ok(csv.startsWith('﻿Client;Semaine;Du;Au;'));
  assert.match(csv, /Sablières Malet;S50 2026;07\/12\/2026;11\/12\/2026;Chantiers BAB;.*;< 500 L;GNR;Barème DIREM GNR;1333,58;1393,58;/);
  assert.equal(X.nomFichierCsv(m, '2026-12-07'), 'tarifs_malet_S50_2026.csv');
  const e = composerMessageClient(C, { client: { ...m, config: { ...m.config, formats: ['pdf', 'csv'] } }, calcul: C.calculer(m.config, { gnr: 1.6003 }), lundi: '2026-12-07', cible: 'client' });
  assert.match(e.html, /Vous trouverez la grille en pièces jointes, en PDF et en fichier CSV\./);
  assert.match(e.html, /background:#5C3A1E/);
});
