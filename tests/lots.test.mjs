// Grilles par lots (refonte du 08/12/2026) : reprise de l'accord-cadre SMDEA dans les grilles spécifiques.
// node --test tests/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const C = require('../js/cli-calcul.js');
const T = require('../js/tp-calcul.js');
const MAIL = require('../js/cli-mail.js');
const XLSX = require('../js/cli-xlsx.js');

const lots = T.SMDEA_DEFAUT.map(C.lotDepuisSmdea);
const config = { type: 'lots', titre: 'Accord-cadre SMDEA', lots, mentions: C.MENTIONS_SMDEA, formats: ['pdf'] };
// barème du bordereau SMDEA (12/10/2026) : 2,3283 € TTC gazole, 2,05 € TTC GNR
const ttc = { gazole: 2.3283, gnr: 2.05, fod: 1.3 };

test('la ville sort du lieu, la désignation garde le reste', () => {
  assert.equal(lots[0].ville, 'LE FOSSAT');
  assert.equal(lots[0].designation, 'Fourniture de gazole supérieur livré dans la cuve située au centre');
  assert.equal(lots[2].ville, 'ST PAUL DE JARRAT');
  assert.equal(lots[5].ville, "VILLENEUVE D'OLMES");
  assert.equal(lots[5].designation, "Fourniture de gazole supérieur livré dans la cuve pour l'usine de compostage");
  assert.equal(lots[8].ville, 'LATOUR DU CRIEU');
  assert.equal(lots[10].ville, 'PAYS DE FOIX');
  assert.equal(lots[10].designation, "Fourniture de gazole supérieur livré dans la cuve pour la station d'épuration");
  assert.equal(lots[1].produit, 'gnr'); assert.equal(lots[1].base, 'PGNRD');
  assert.equal(lots[0].produit, 'gazole'); assert.equal(lots[0].base, 'PGOD');
  assert.ok(lots.every(l => l.ville), 'chaque lot a sa ville');
});

test('mêmes prix nets que l\'ancien onglet SMDEA, au centime de centime près', () => {
  const ancien = T.calculerSmdea(T.SMDEA_DEFAUT, { gazole_ttc: ttc.gazole, gnr_ttc: ttc.gnr, fod_ttc: ttc.fod }, 20);
  const nouveau = C.calculer(config, ttc, 20);
  assert.equal(nouveau.type, 'lots');
  assert.equal(nouveau.lots.length, 12);
  nouveau.lots.forEach((l, i) => {
    assert.equal(l.bareme_ht_l, ancien[i].bareme_ht_l, `barème lot ${l.lot}`);
    assert.equal(l.net_ht_l, ancien[i].net_ht_l, `net lot ${l.lot}`);
  });
  assert.equal(nouveau.lots[0].bareme_ht_l, 1.94025);
});

test('contrôles des lots', () => {
  assert.deepEqual(C.verifier({ nom: 'SMDEA', config }), []);
  const doublon = { nom: 'X', config: { ...config, lots: [lots[0], { ...lots[1], lot: 1 }] } };
  assert.ok(C.verifier(doublon).some(m => /déjà utilisé/.test(m)));
  assert.ok(C.verifier({ nom: 'X', config: { ...config, lots: [] } }).some(m => /au moins un lot/.test(m)));
  assert.ok(C.verifier({ nom: 'X', config: { ...config, lots: [{ ...lots[0], ajust: 0.0105 }] } }).some(m => /trois décimales/.test(m)));
  assert.ok(C.verifier({ nom: 'X', config: { ...config, lots: [{ ...lots[0], qmax: 10 }] } }).some(m => /maximum au moins égal/.test(m)));
  assert.ok(C.verifier({ nom: 'X', config: { ...config, type: 'autre' } }).some(m => /Type de grille inconnu/.test(m)));
});

test('e-mail, Excel et CSV d\'une grille par lots', () => {
  const calc = C.calculer(config, ttc, 20);
  const d = { client: { nom: 'SMDEA', slug: 'smdea', config }, calcul: calc, bases_prec: C.bases({ gazole: 2.3, gnr: 2.0, fod: 1.3 }, 20), lundi: '2026-12-07', releve_le: '2026-12-04', cible: 'client' };
  const m = MAIL.composer(C, d);
  assert.match(m.html, /LE FOSSAT/);
  assert.match(m.html, /1,93025/);       // lot 1 : 1,94025 − 0,010
  assert.match(m.texte, /Lot 1/);
  assert.doesNotMatch(m.html, /par m³ \(1 000 litres\)/);
  const csv = XLSX.construireCsv(d);
  assert.match(csv, /SMDEA;S50 2026;07\/12\/2026;11\/12\/2026;1;/);
  assert.match(csv, /1,93025/);
  assert.equal(csv.trim().split('\r\n').length, 1 + 12 + C.MENTIONS_SMDEA.length);
  // fflate simulé : on lit les fichiers du classeur sans les zipper
  const f = XLSX.construire({ strToU8: t => Buffer.from(t, 'utf8'), zipSync: x => x }, d);
  const feuille = f['xl/worksheets/sheet1.xml'].toString();
  assert.match(feuille, /LE FOSSAT/);
  assert.match(feuille, /<v>1.93025<\/v>/);
});

// Demande de Quentin (08/12) : aucun code interne (PGNRD, PGOD, PFODD, PRGNR, PRFOD…) dans ce que reçoit le client.
test('aucun code interne dans les documents client (PDF, Excel, CSV, e-mail)', () => {
  const PDF = require('../js/cli-pdf.js');
  const CODES = /\b(PGNRD|PGOD|PFODD|PRGNR|PRFOD|PRGOD)\b/;
  // jsPDF simulé : on garde seulement les textes écrits sur la page
  class FauxPdf {
    constructor() { this.textes = []; return new Proxy(this, { get: (o, k) => k in o ? o[k] : (k === 'getTextWidth' ? s => String(s).length : k === 'splitTextToSize' ? s => [String(s)] : () => o) }); }
    text(t) { this.textes.push([].concat(t).join(' ')); return this; }
  }
  const clients = [
    { nom: 'SMDEA', slug: 'smdea', config },
    { ...C.MODELES.malet, config: { ...C.MODELES.malet.config, formats: ['pdf', 'xlsx', 'csv'] } },
    C.MODELES.nge,
  ];
  for (const cl of clients) {
    const d = { client: cl, calcul: C.calculer(cl.config, ttc, 20), bases_prec: C.bases({ gazole: 2.3, gnr: 2.0, fod: 1.3 }, 20), lundi: '2026-12-07', releve_le: '2026-12-04', tva: 20, cible: 'client' };
    const m = MAIL.composer(C, d);
    const pdf = PDF.dessiner(FauxPdf, d, {});
    const xl = XLSX.construire({ strToU8: t => Buffer.from(t, 'utf8'), zipSync: x => x }, d);
    const sorties = { objet: m.sujet, html: m.html, texte: m.texte, csv: XLSX.construireCsv(d), excel: xl['xl/worksheets/sheet1.xml'].toString(), pdf: pdf.textes.join('\n') };
    assert.ok(pdf.textes.length > 20, `${cl.nom} : PDF simulé vide`);
    for (const [k, v] of Object.entries(sorties)) assert.doesNotMatch(v, CODES, `${cl.nom}, ${k}`);
  }
});
