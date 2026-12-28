// Grilles spécifiques (Tarn, cadre de cotation journalière, Colas) : calcul, lecture et remplissage des fichiers Excel.
// Valeurs fictives : les fichiers réels des clients ne sont pas dans le dépôt (public).
// node --test tests/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const SPEC = require('../js/spec-calcul.js');
const X = require('../js/spec-xlsx.js');
const TE = new TextEncoder(), TD = new TextDecoder();

/* ---------- mini classeur : { feuille: { A1: valeur | { f, v } } } -> fichiers OOXML ---------- */
function classeur(feuilles, { table } = {}) {
  const noms = Object.keys(feuilles), ss = [];
  const sIdx = s => { let i = ss.indexOf(s); if (i < 0) { ss.push(s); i = ss.length - 1; } return i; };
  const out = {};
  noms.forEach((n, i) => {
    const lignes = {};
    for (const [ref, x] of Object.entries(feuilles[n])) { const r = +ref.match(/\d+/)[0]; (lignes[r] = lignes[r] || []).push([ref, x]); }
    const rows = Object.keys(lignes).map(Number).sort((a, b) => a - b).map(r => `<row r="${r}">${lignes[r].sort((a, b) => X.colNum(a[0].match(/[A-Z]+/)[0]) - X.colNum(b[0].match(/[A-Z]+/)[0])).map(([ref, x]) => {
      if (x && typeof x === 'object') return `<c r="${ref}" s="1"><f>${x.f}</f><v>${x.v}</v></c>`;
      if (typeof x === 'number') return `<c r="${ref}" s="2"><v>${x}</v></c>`;
      return `<c r="${ref}" t="s"><v>${sIdx(x)}</v></c>`;
    }).join('')}</row>`).join('');
    out[`xl/worksheets/sheet${i + 1}.xml`] = TE.encode(`<?xml version="1.0"?><worksheet><sheetData>${rows}</sheetData></worksheet>`);
  });
  out['xl/workbook.xml'] = TE.encode(`<workbook><sheets>${noms.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><calcPr calcId="191029"/></workbook>`);
  out['xl/_rels/workbook.xml.rels'] = TE.encode(`<Relationships>${noms.map((n, i) => `<Relationship Id="rId${i + 1}" Type="ws" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId99" Type="calc" Target="calcChain.xml"/></Relationships>`);
  out['xl/sharedStrings.xml'] = TE.encode(`<sst>${ss.map(s => `<si><t>${s.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</t></si>`).join('')}</sst>`);
  out['xl/calcChain.xml'] = TE.encode('<calcChain/>');
  out['[Content_Types].xml'] = TE.encode('<Types><Override PartName="/xl/calcChain.xml" ContentType="calc"/></Types>');
  if (table) out['xl/tables/table1.xml'] = TE.encode(`<table id="1" name="T" ref="${table}"><autoFilter ref="${table}"/></table>`);
  return out;
}
const cellule = (fichiers, feuille, ref) => X.lire(fichiers).feuilles.find(f => f.nom === feuille).cellules[ref] || null;

/* ================================================================ Tarn */
const tarnXlsx = () => classeur({
  LOT: { A1: 'Grille tarifaire du mois aout 2026\nPrix HT non remisé en € par litres', C5: 'Date de remise de la cotation', D5: 46283, C6: 'Date de livraison', D6: 46284,
    B10: 'GAZOLE', D10: 'GNR', A11: 'Tranche de volume', B11: '100 à 1499', C11: 'Au delà de 1500', D11: '100 à 1499', E11: 'Au delà de 1500',
    A12: 'Prix ht/l non remise', B12: { f: 'C12+0.02', v: 2.02 }, C12: 2, D12: { f: 'E12+0.03', v: 1.53 }, E12: 1.5 },
  'LOT 1': { A1: 'Grille tarifaire du mois de JUIN 2026\nPrix HT remisé\nLot 1 n°X-1', D3: { f: 'LOT!D5', v: 46283 }, D4: { f: 'LOT!D6', v: 46284 },
    C8: 'GNR', B9: 'Tranche', C9: '100 à 1499', D9: 'Au delà de 1500', B10: 'Prix HT/L', C10: { f: 'D10+0.126', v: 1.626 }, D10: { f: 'LOT!E12', v: 1.5 },
    B11: 'Remise', C11: 0.1, D11: 0.1, B12: 'Prix remisé HT/ L', C12: { f: 'C10-C11', v: 1.526 }, D12: { f: 'D10-D11', v: 1.4 } }
});
test('Tarn : lecture du fichier, l\'onglet LOT conditionne les lots', () => {
  const imp = X.importer(tarnXlsx());
  assert.equal(imp.modele, 'tarn');
  assert.deepEqual(imp.saisie.bases, { gazole: 2, gnr: 1.5 });
  assert.deepEqual(imp.config.produits.map(p => p.tranches.map(t => t.ecart)), [[0.02, 0], [0.03, 0]]);
  assert.equal(imp.config.lots[0].reference, 'Lot 1 n°X-1');
  const r = SPEC.calculer('tarn', imp.config, imp.saisie);
  // la petite tranche du lot reprend l'écart de l'onglet LOT (+0,03), pas le +0,126 en cascade de l'onglet lot
  assert.deepEqual(r.lots[0].produits[0].prix, [1.53, 1.5]);
  assert.deepEqual(r.lots[0].produits[0].remise_prix, [1.43, 1.4]);
});
test('Tarn : export, formules vers l\'onglet LOT, mois et recalcul à l\'ouverture', () => {
  const f = tarnXlsx(), imp = X.importer(f);
  const saisie = { ...imp.saisie, mois: '2026-12', date_remise: '2026-12-10', date_livraison: '2026-12-12', bases: { gazole: 2.1, gnr: 1.6 } };
  const out = X.exporter(f, 'tarn', imp.config, saisie, SPEC.calculer('tarn', imp.config, saisie));
  assert.deepEqual(cellule(out, 'LOT', 'E12'), { v: 1.6, f: null });
  assert.equal(cellule(out, 'LOT', 'D12').f, 'E12+0.03');
  assert.deepEqual(cellule(out, 'LOT 1', 'C10'), { v: 1.63, f: 'LOT!D12' });
  assert.equal(cellule(out, 'LOT 1', 'C12').v, 1.53);
  assert.match(cellule(out, 'LOT 1', 'A1').v, /^Grille tarifaire du mois de DÉCEMBRE 2026\nPrix HT remisé\nLot 1/);
  assert.equal(cellule(out, 'LOT', 'D6').v, X.versSerie('2026-12-12'));
  assert.match(TD.decode(out['xl/workbook.xml']), /fullCalcOnLoad="1"/);
  assert.equal(out['xl/calcChain.xml'], undefined);
});

/* ================================================================ CCJ */
const lignesCcj = { A: 13, B: 14, C: 15, D: 16, E: 17, F: 18, G: 19, H: 20, PP: 21, R1: 22, R2: 23, PN: 24 };
function ccjXlsx() {
  const c = { A1: 'MARCHE TEST - FOURNITURES DE CARBURANTS', B6: 'ENTREPRISE : ', C6: 'HYMPYR', B7: 'DATE DE LA COTATION :', C7: 46283,
    C10: 'ULSD', C11: 'GAZOLE', D11: 'GNR', C12: '100 à 1500', D12: '100 à 1500', B21: 'PRIX PUBLIC', B24: 'PRIX NET', B25: 'Pour information' };
  for (const [k, r] of Object.entries(lignesCcj)) c['A' + r] = k === 'PP' || k === 'PN' || k === 'D' ? k : `${k} (1)`;
  Object.assign(c, { C13: 1000, D13: 1000, C14: 0.8, D14: 0.8, C15: 1.1, D15: 1.1, C17: 600, D17: 300, C18: 100, D18: 100, C19: 50, D19: ' ', C20: 80, D20: 80,
    C22: 0.9, D22: 0.95, C23: 0.9, D23: 0.8 });
  for (const col of ['C', 'D']) {
    c[col + 16] = { f: `${col}13*${col}14*${col}15`, v: 0 }; c[col + 21] = { f: `SUM(${col}16:${col}20)`, v: 0 };
    c[col + 24] = { f: `ROUND((${col}21*${col}22*${col}23),4)`, v: 0 }; c[col + 25] = { f: `${col}24/1000`, v: 0 };
  }
  return classeur({ BP: c });
}
test('CCJ : lecture du cadre, formule D = A × B × C et PN arrondi à 4 décimales', () => {
  const imp = X.importer(ccjXlsx());
  assert.equal(imp.modele, 'ccj');
  assert.equal(imp.nom, 'MARCHE TEST');
  assert.deepEqual(imp.config.colonnes.map(c => [c.id, c.platts, c.ticpe, c.G]), [['C', 'ulsd', null, 50], ['D', 'ulsd', 'gnr', null]]);
  assert.equal(imp.saisie.ticpe_gnr, 300);
  const r = SPEC.calculer('ccj', imp.config, { ...imp.saisie, ticpe_gnr: 330 });
  const [g, n] = r.colonnes;
  assert.equal(SPEC.arr(g.D, 6), 880);                 // 1000 × 0,8 × 1,1
  assert.equal(SPEC.arr(g.PP, 6), 1710);               // 880 + 600 + 100 + 50 + 80
  assert.equal(g.PN, 1385.1);                          // 1710 × 0,9 × 0,9
  assert.equal(SPEC.arr(n.PP, 6), 1390);               // case G vide = 0 ; TICPE GNR de la cotation (330)
  assert.equal(n.PN, 1056.4);
  assert.deepEqual(SPEC.verifier('ccj', imp.config, imp.saisie), []);
  assert.ok(SPEC.verifier('ccj', imp.config, { ...imp.saisie, r2: {} }).length);
});
test('CCJ : export, lignes jaunes remplies, formules du cadre gardées', () => {
  const f = ccjXlsx(), imp = X.importer(f);
  const saisie = { ...imp.saisie, jour: '2026-12-10', parite: 1.09, ticpe_gnr: 330 };
  const res = SPEC.calculer('ccj', imp.config, saisie);
  const out = X.exporter(f, 'ccj', imp.config, saisie, res);
  assert.equal(cellule(out, 'BP', 'C15').v, 1.09);
  assert.equal(cellule(out, 'BP', 'D17').v, 330);
  assert.equal(cellule(out, 'BP', 'D19').v, null);
  assert.deepEqual(cellule(out, 'BP', 'C24'), { v: res.colonnes[0].PN, f: 'ROUND((C21*C22*C23),4)' });
  assert.equal(cellule(out, 'BP', 'C7').v, X.versSerie('2026-12-10'));
});

/* ================================================================ Colas */
function colasXlsx() {
  const v = { B1: 'PRIX = PLATTS x DENSITE / PARITE + TICPE + DIFFERENTIEL', B4: 'Décalage PLATTS', E4: 2, B5: "Platt's GAZOLE", E5: 1000, B6: "Platt's GAZOLE NON ROUTIER", E6: 1000,
    B7: 'PARITE €/$', E7: 1.25, B9: 'TICPE GO', E9: 600, B10: 'TICPE GNR', E10: 300, B11: 'DATE DE LIVRAISON', E11: 46284, B12: 'DATE DE COTATION', E12: 46283,
    B14: 'Densité GAZOLE (à 15°C)', E14: 0.8, B15: 'Densité GNR (à 15°C)', E15: 0.8, B16: 'Densité FIOUL DOMESTIQUE (à 15°C)', E16: 0.8,
    A24: 'ID', D24: 'ACTIVITE', G24: 'VILLE ', L24: 'STOCKAGE GNR', M24: 'STOCKAGE GAZOLE', N24: 'STOCKAGE FIOUL', O24: 'TOTAL STOCKAGE', P24: 'CONSO GNR', Q24: 'CONSO GAZOLE', R24: 'CONSO FIOUL', S24: 'TOTAL CONSO',
    T24: 'GAZOLE', U24: 'GAZOLE +', V24: 'GNR ', W24: 'GNR +',
    A25: 1, D25: 'SITE A', G25: 'Ville A', T25: { f: 'E5*E14/E7+200+E9', v: 1440 }, V25: { f: 'E5*E14/E7+100+E10', v: 1040 }, W25: { f: 'V25+15', v: 1055 },
    A26: 2, D26: 'SITE B', G26: 'Ville B', V26: { f: 'V25-10', v: 1030 }, W26: { f: 'V26+15', v: 1045 } };
  const b = { C6: 'N°Département', C7: 31, D7: 'HAUTE GARONNE', E7: 'NWE', F7: { f: '245+VRAC!$E$10+(VRAC!$E$5*VRAC!$E$14/VRAC!$E$7)+50', v: 1235 } };
  return classeur({ VRAC: v, 'Bord à Engin ': b }, { table: 'A24:W26' });
}
test('Colas : lecture, différentiels et écarts par site', () => {
  const imp = X.importer(colasXlsx());
  assert.equal(imp.modele, 'colas');
  assert.deepEqual(imp.config.differentiels, { gazole: 200, gnr: 100, gazole_plus: null, gnr_plus: 15 });
  assert.deepEqual(imp.config.sites.map(s => [s.id, s.ecarts.gazole, s.ecarts.gnr, s.ref]), [[1, 0, 0, true], [2, null, -10, false]]);
  assert.deepEqual([imp.config.bord.diff, imp.config.bord.plus], [245, 50]);
  const r = SPEC.calculer('colas', imp.config, imp.saisie);
  assert.equal(r.part_gazole, 640);                    // 1000 × 0,8 ÷ 1,25
  assert.deepEqual(r.sites.map(s => [s.gazole, s.gnr, s.gnr_plus]), [[1440, 1040, 1055], [null, 1030, 1045]]);
  assert.equal(r.bord, 1235);                          // 640 + 300 + 245 + 50
});
test('Colas : export, sites réécrits (ajout), tableau Excel agrandi, colonne GNR sur les cases GNR', () => {
  const f = colasXlsx(), imp = X.importer(f);
  imp.config.sites.push({ id: 3, ref: false, activite: 'SITE C', ville: 'Ville C', ecarts: { gazole: 5, gnr: 2 } });
  const saisie = { ...imp.saisie, platts_gnr: 1100 };
  const res = SPEC.calculer('colas', imp.config, saisie);
  const out = X.exporter(f, 'colas', imp.config, saisie, res);
  assert.equal(cellule(out, 'VRAC', 'V25').f, '$E$6*$E$15/$E$7+100+$E$10');
  assert.deepEqual(cellule(out, 'VRAC', 'T27'), { v: res.sites[2].gazole, f: 'T25+5' });
  assert.deepEqual(cellule(out, 'VRAC', 'W27'), { v: res.sites[2].gnr_plus, f: 'V27+15' });
  assert.equal(cellule(out, 'VRAC', 'D27').v, 'SITE C');
  assert.equal(cellule(out, 'VRAC', 'T26').v, null);
  assert.match(TD.decode(out['xl/tables/table1.xml']), /ref="A24:W27"/);
  assert.equal(cellule(out, 'Bord à Engin ', 'F7').v, res.bord);
});

/* ================================================================ outils */
test('parité du jour : dernier taux BCE publié au plus tard ce jour-là', () => {
  const l = [{ jour: '2026-12-08', usd_eur: '1.0846' }, { jour: '2026-12-09', usd_eur: '1.088' }];
  assert.deepEqual(SPEC.pariteDu(l, '2026-12-10'), { jour: '2026-12-09', valeur: 1.088 });
  assert.deepEqual(SPEC.pariteDu(l, '2026-12-08'), { jour: '2026-12-08', valeur: 1.0846 });
  assert.equal(SPEC.pariteDu(l, '2026-12-01'), null);
});
test('TICPE GNR TP de la grille interne : 396 € TTC = 330 € HT par m³', () => {
  assert.equal(SPEC.ticpeGnrHt(396, 20), 330);
});
test('saisie : virgule acceptée, texte refusé', () => {
  assert.equal(SPEC.lireNombre('1 583,5'), 1583.5);
  assert.equal(SPEC.lireNombre('-0,15'), -0.15);
  assert.equal(SPEC.lireNombre('abc'), null);
});
test('fichier non reconnu : message clair', () => {
  assert.throws(() => X.importer(classeur({ Feuil1: { A1: 'rien' } })), /non reconnu/);
});

/* ---------- PDF et CSV à la mise en page du fichier de base (js/spec-doc.js) ---------- */
const DOC = require('../js/spec-doc.js');
const CODES_INTERNES = /\b(PRGNR|PRFOD|PGNRD|PGOD|PFODD)\b/;
test('CCJ : CSV au format du cadre (lignes A à L, une colonne par tranche, virgule décimale)', () => {
  const imp = X.importer(ccjXlsx());
  const d = DOC.contenu('ccj', { nom: imp.nom, config: imp.config, saisie: { ...imp.saisie, ticpe_gnr: 330 } });
  assert.deepEqual(d.tableaux[0].lignes.map(l => l.cel[0].split(' ')[0]), ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'PP', 'R1', 'R2', 'PN', 'L']);
  assert.deepEqual(d.tableaux[0].lignes.filter(l => l.jaune).map(l => l.cel[0][0] + (l.cel[0][1] === '2' ? '2' : '')), ['A', 'B', 'C', 'R2']);
  const csv = DOC.csv(d);
  assert.ok(csv.startsWith('﻿'));
  assert.match(csv, /;1385,1000;1056,4000\r\n/);       // ligne PN
  assert.doesNotMatch(csv, CODES_INTERNES);
});
test('Colas : TTC sur demande, case vide = produit non livré', () => {
  const imp = X.importer(colasXlsx());
  const ht = DOC.contenu('colas', { nom: 'Colas', config: imp.config, saisie: imp.saisie });
  const ttc = DOC.contenu('colas', { nom: 'Colas', config: imp.config, saisie: imp.saisie, ttc: true, tva: 20 });
  const gazole = d => d.tableaux[0].lignes.map(l => l.cel[7].n);
  assert.deepEqual(gazole(ht), [1440, null]);
  assert.deepEqual(gazole(ttc), [1728, null]);
  assert.match(ttc.tableaux[0].titre, /TTC/);
  assert.match(DOC.csv(ht), /;;1030,00;1045,00\r\n/);
});
test('Tarn : lots au format du fichier (prix non remisé, remise, prix remisé)', () => {
  const imp = X.importer(tarnXlsx());
  const d = DOC.contenu('tarn', { nom: 'Département', config: imp.config, saisie: imp.saisie });
  assert.equal(d.tableaux.length, 1 + imp.config.lots.length);
  assert.deepEqual(d.tableaux[1].lignes.map(l => l.cel[0]), ['Prix HT non remisé en € par litre', 'Remise en € par litre', 'Prix HT remisé en € par litre']);
  assert.match(d.titre, /^Grille tarifaire du mois de /);
  assert.equal(DOC.nomFichier('Tarn_122026.xlsx', 'pdf'), 'Tarn_122026.pdf');
});

/* ---------- e-mail au client (js/spec-mail.js, fonction Edge gt-spec-envoi) ---------- */
const SM = require('../js/spec-mail.js');
import { readFileSync } from 'node:fs';
test('e-mail : copie partagée avec la fonction Edge identique à js/spec-mail.js', () => {
  assert.equal(readFileSync(new URL('../supabase/functions/gt-spec-envoi/partage/spec-mail.js', import.meta.url), 'utf8'), readFileSync(new URL('../js/spec-mail.js', import.meta.url), 'utf8'));
});
test('e-mail : texte par défaut, balises, essai, aucun prix ni code interne', () => {
  const g = { nom: 'Colas', modele: 'colas', config: {} };
  const m = SM.composer({ grille: g, cotation: { jour: '2026-12-10', saisie: {} }, formats: ['xlsx', 'csv'], cible: 'client' });
  assert.equal(m.sujet, 'Hympyr Energies · Cotation du jeudi 10/12/2026 · Colas');
  assert.match(m.html, /en pièces jointes, au format Excel et en fichier CSV/);
  assert.doesNotMatch(m.html + m.sujet, CODES_INTERNES);
  const t = SM.composer({ grille: { nom: 'Tarn', modele: 'tarn', config: { mail: { objet: 'Grille {cotation}', corps: 'Bonjour <b>\n\n**Date** : {date}' } } },
    cotation: { jour: '2026-12-01', saisie: { mois: '2026-12', date_remise: '2026-11-28' } }, formats: ['xlsx'], cible: 'essai', essai_a: ['quentin.d@hympyr.fr'] });
  assert.equal(t.sujet, '[ESSAI] Grille du mois de décembre 2026');
  assert.match(t.html, /<b>Date<\/b> : 28\/11\/2026/);
  assert.match(t.html, /Bonjour &lt;b&gt;/);                 // texte libre échappé
  assert.match(t.html, /Envoi d'essai/);
});
test('e-mail : phrase des pièces jointes selon les fichiers choisis (PDF compris)', () => {
  assert.equal(SM.phrasePieces(['pdf']), 'en pièce jointe, au format PDF');
  assert.equal(SM.phrasePieces(['xlsx', 'pdf']), 'en pièces jointes, aux formats PDF et Excel');
  assert.equal(SM.phrasePieces(['pdf', 'csv']), 'en pièces jointes, au format PDF et en fichier CSV');
  assert.equal(SM.phrasePieces(['pdf', 'xlsx', 'csv']), 'en pièces jointes, aux formats PDF et Excel, et en fichier CSV');
  assert.equal(SM.phrasePieces([]), 'en pièce jointe, au format Excel');
});
test('PDF : adresse du site SharePoint de conversion acceptée sous toutes ses formes', () => {
  const src = readFileSync(new URL('../supabase/functions/gt-spec-envoi/partage/pdf-m365.ts', import.meta.url), 'utf8');
  const corps = /export function siteGraph\(brut: string\): string \{([\s\S]*?)\n\}/.exec(src)[1];
  const siteGraph = new Function('brut', corps);
  for (const a of ['https://hympyr.sharepoint.com/sites/Outilsgrille-Conversions', 'https://hympyr.sharepoint.com/sites/Outilsgrille-Conversions/', 'hympyr.sharepoint.com:/sites/Outilsgrille-Conversions', 'https://hympyr.sharepoint.com/sites/Outilsgrille-Conversions/Shared%20Documents/Forms/AllItems.aspx'])
    assert.equal(siteGraph(a), 'hympyr.sharepoint.com:/sites/Outilsgrille-Conversions');
  assert.equal(siteGraph(''), '');
});
test('e-mail : balise inconnue et longueur refusées', () => {
  assert.deepEqual(SM.verifier({ objet: '', corps: '' }), []);
  assert.ok(SM.verifier({ objet: '{prix}', corps: '' }).length);
  assert.ok(SM.verifier({ objet: 'x'.repeat(201), corps: '' }).length);
});

/* ---------- envoi automatique (js/spec-envoi.js, passage planifié de gt-spec-envoi) ---------- */
const SE = require('../js/spec-envoi.js');
test('envoi auto : copie partagée avec la fonction Edge identique à js/spec-envoi.js', () => {
  assert.equal(readFileSync(new URL('../supabase/functions/gt-spec-envoi/partage/spec-envoi.js', import.meta.url), 'utf8'), readFileSync(new URL('../js/spec-envoi.js', import.meta.url), 'utf8'));
});
test('envoi auto : Suspendu par défaut, fréquence naturelle de chaque modèle', () => {
  assert.equal(SE.mode({ modele: 'colas', config: {} }), 'arret');
  assert.equal(SE.mode({ config: { envoi: { mode: 'auto' } } }), 'auto');
  assert.equal(SE.frequence({ modele: 'tarn', config: {} }), 'mensuelle');
  assert.equal(SE.frequence({ modele: 'ccj', config: {} }), 'journaliere');
  assert.equal(SE.frequence({ modele: 'colas', config: { envoi: { frequence: 'hebdo' } } }), 'hebdo');
});
test('envoi auto : périodes (jour, semaine du lundi, mois ; Tarn = mois coté)', () => {
  assert.equal(SE.periodeDuJour('journaliere', '2026-12-11'), '2026-12-11');
  assert.equal(SE.periodeDuJour('hebdo', '2026-12-13'), '2026-12-07');
  assert.equal(SE.periodeDuJour('mensuelle', '2026-12-11'), '2026-12');
  assert.equal(SE.moisSuivant('2026-12'), '2027-01');
  const tarn = { modele: 'tarn', config: {} };
  assert.equal(SE.periodeDe(tarn, { jour: '2026-12-28', saisie: { mois: '2027-01' } }), '2027-01');
  assert.equal(SE.estOuvre('2026-12-12'), false);
  assert.equal(SE.estOuvre('2026-12-11'), true);
});
test('envoi auto : garde-fou à 8 % sur les prix repères', () => {
  const a = SE.reperes('colas', { ref_gazole: 1080, ref_gnr: 1000 }), b = SE.reperes('colas', { ref_gazole: 1000, ref_gnr: 1000 });
  assert.ok(Math.abs(SE.variation(a, b) - 0.08) < 1e-9);
  assert.equal(SE.horsNorme(SE.variation(a, b)), false);
  assert.equal(SE.horsNorme(SE.variation({ ref_gazole: 1081 }, b)), true);
  assert.equal(SE.variation(a, null), null);
  assert.deepEqual(SE.reperes('ccj', { colonnes: [{ id: 'go1', PN: 950 }, { id: 'x', PN: null }] }), { go1: 950 });
  assert.deepEqual(SE.reperes('tarn', { maitre: { gazole: [1.2, 1.18], gnr: [null] } }), { gazole: 1.2 });
});
test('e-mail : garde-fou « [À VÉRIFIER] » vers l\'équipe', () => {
  const m = SM.composer({ grille: { nom: 'Colas', modele: 'colas', config: {} }, cotation: { jour: '2026-12-11', saisie: {} }, formats: ['pdf'], cible: 'equipe', variation: '+9,2 %' });
  assert.match(m.sujet, /^\[À VÉRIFIER\] /);
  assert.match(m.html, /\+9,2 %/);
});
test('Dates : format 14 (langue de la machine) remplacé par jj/mm/aaaa explicite', () => {
  const st = '<styleSheet><numFmts count="1"><numFmt numFmtId="164" formatCode="0.000"/></numFmts><cellXfs count="3"><xf numFmtId="0" xfId="0"/><xf numFmtId="14" xfId="0" applyNumberFormat="1"/><xf numFmtId="14" xfId="0"/></cellXfs></styleSheet>';
  const n = X.datesFr(st);
  assert.ok(!/numFmtId="14"/.test(n));
  assert.match(n, /<numFmts count="2">.*<numFmt numFmtId="165" formatCode="dd\/mm\/yyyy"\/><\/numFmts>/);
  assert.equal((n.match(/numFmtId="165" applyNumberFormat="1"/g) || []).length, 2);
  assert.ok([...n.matchAll(/<xf\b[^>]*>/g)].every(m => (m[0].match(/applyNumberFormat/g) || []).length <= 1));
  assert.match(X.datesFr('<styleSheet><cellXfs><xf numFmtId="14"/></cellXfs></styleSheet>'), /^<styleSheet><numFmts count="1"><numFmt numFmtId="164" formatCode="dd\/mm\/yyyy"\/><\/numFmts>/);
  assert.equal(X.datesFr(st.replace(/numFmtId="14"/g, 'numFmtId="0"')), st.replace(/numFmtId="14"/g, 'numFmtId="0"'));
});
const P = require('../js/spec-platts.js');
const cp1252 = t => Uint8Array.from([...t].map(c => c === '€' ? 0x80 : c.charCodeAt(0)));
test('Platt\'s : fichier du jour (Windows-1252, virgule, sans en-tête)', () => {
  const p = P.lire(cp1252('GO,981\r\nFOD,974\r\nMOGAS,859\r\n,\r\n €/$,1.0764\r\n'));
  assert.equal(p.encodage, 'Windows-1252');
  assert.deepEqual(p.valeurs, { go: 981, fod: 974, mogas: 859, parite: 1.0764 });
  assert.deepEqual(p.alertes, []);
  assert.equal(p.date, null);
});
test('Platt\'s : point-virgule, décimale virgule, UTF-8, date, bornes, libellé inconnu', () => {
  const p = P.lire(TE.encode('\uFEFFDate;16/12/2026\nGazole ; 1 044,75\nfioul;1038,5\nSP95;9\nEUR/USD;1,0765\nKERO;700\n'));
  assert.equal(p.date, '2026-12-16');
  assert.deepEqual(p.valeurs, { go: 1044.75, fod: 1038.5, parite: 1.0765 });
  assert.equal(p.alertes.length, 2);           // SP95 hors bornes, KERO inconnu
  assert.equal(P.lire(TE.encode('GO,981,5')).valeurs.go, 981.5);
  assert.match(P.lire(TE.encode('rien,du,tout')).alertes[0], /Aucune valeur/);
});
test('Platt\'s : correspondance CCJ / Colas et remplissage de la cotation', () => {
  const p = { valeurs: { go: 981, fod: 974, mogas: 859, parite: 1.0764 }, date: '2026-12-16' };
  const ccj = { colonnes: [{ platts: 'ulsd' }, { platts: 'fioul' }, { platts: 'sp95' }] };
  const s1 = P.appliquer('ccj', ccj, { jour: '2026-12-17', platts: { ulsd: 1 }, parite: 1.08, parite_auto: true, r2: { C: 0.9 } }, p);
  assert.deepEqual(s1.platts, { ulsd: 981, fioul: 974, sp95: 859 });
  assert.equal(s1.parite, 1.0764); assert.equal(s1.parite_auto, false); assert.equal(s1.r2.C, 0.9); assert.equal(s1.jour, '2026-12-17');
  assert.deepEqual(P.nonUtilises('ccj', { colonnes: [{ platts: 'ulsd' }] }, p), ['FOD', 'MOGAS']);
  const s2 = P.appliquer('colas', {}, { jour: '2026-12-17', date_cotation: '2026-12-17', platts_gazole: 1, platts_gnr: 1, ticpe_go: 607.5 }, p);
  assert.deepEqual([s2.platts_gazole, s2.platts_gnr, s2.parite, s2.date_cotation, s2.ticpe_go], [981, 981, 1.0764, '2026-12-16', 607.5]);
  assert.deepEqual(P.nonUtilises('colas', {}, p), ['FOD', 'MOGAS']);
  assert.deepEqual(P.correspondance('tarn', {}, p), []);
});
test('Colas : la cotation est datée par sa date de cotation ; livraison par défaut = jour ouvré suivant', () => {
  assert.equal(SPEC.jourCotation('colas', { jour: '2026-12-18', date_cotation: '2026-12-17' }), '2026-12-17');
  assert.equal(SPEC.jourCotation('ccj', { jour: '2026-12-17' }), '2026-12-17');
  // Tarn : une cotation par jour, datée par sa remise ; le mois ne sert qu'au classement (28/12/2026)
  assert.equal(SPEC.jourCotation('tarn', { mois: '2026-12', date_remise: '2026-12-28' }), '2026-12-28');
  assert.equal(SPEC.jourCotation('tarn', { mois: '2026-12' }), null);
  const s = SPEC.nouvelleSaisie('colas', { parite: 1.07 }, { jour: '2026-12-18' });   // vendredi
  assert.deepEqual([s.date_cotation, s.jour], ['2026-12-18', '2026-12-21']);
  assert.equal(X.nomFichier('Grille Colas', 'colas', { jour: '2026-12-18', date_cotation: '2026-12-17' }), 'Grille_Colas_17122026.xlsx');
  const ok = { jour: '2026-12-18', date_cotation: '2026-12-17', platts_gazole: 981, platts_gnr: 981, parite: 1.07, ticpe_go: 607.5, ticpe_gnr: 330 };
  assert.deepEqual(SPEC.verifier('colas', {}, ok).filter(e => /inversées/.test(e)), []);
  assert.equal(SPEC.verifier('colas', {}, { ...ok, jour: '2026-12-17', date_cotation: '2026-12-18' }).filter(e => /inversées/.test(e)).length, 1);
});
test('E-mail Colas : {cotation} = date de cotation, {date} = date de livraison', () => {
  const M = require('../js/spec-mail.js');
  const m = M.composer({ grille: { nom: 'Colas', modele: 'colas', config: { mail: { objet: 'Cotation {cotation} livrée le {date}', corps: 'x' } } },
    cotation: { jour: '2026-12-17', saisie: { date_cotation: '2026-12-17', jour: '2026-12-18' } }, formats: ['xlsx'], cible: 'client' });
  assert.equal(m.sujet, 'Cotation du jeudi 17/12/2026 livrée le 18/12/2026');
});

test('CCJ : remise conjoncturelle saisie une fois par produit (Jurvielle + Antichan ensemble)', () => {
  const g = (id, groupe) => ({ id, groupe });
  const cols = [g('C', 'GAZOLE'), g('D', 'GAZOLE'), g('E', 'GAZOLE'), g('F', 'GAZOLE'), g('G', 'GNR'), g('H', 'GNR'), g('I', 'GNR'), g('J', 'GNR'),
    g('K', 'FIOUL'), g('L', 'FIOUL'), g('M', 'FIOUL'), g('N', 'FIOUL'), g('O', 'FIOUL Aulus les bains'), g('P', 'FIOUL Aulus les bains'),
    g('Q', 'FIOUL Jurvielle'), g('R', 'FIOUL Antichan'), g('S', 'SP95'), g('T', 'SP95'), g('U', 'SP95')];
  assert.deepEqual(SPEC.groupesR2(cols).map(x => x.ids.join('')), ['CDEF', 'GHIJ', 'KLMN', 'OP', 'QR', 'STU']);
});

/* ---------- fichier Platt's reçu par e-mail sur appro@ (18/12/2026) ---------- */
const PM = require('../js/spec-platts-mail.js');

test('platts-mail : copies de la fonction Edge identiques à js/', () => {
  for (const f of ['spec-platts.js', 'spec-platts-mail.js'])
    assert.equal(readFileSync(new URL(`../supabase/functions/gt-platts-mail/partage/${f}`, import.meta.url), 'utf8'), readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8'));
});

test('platts-mail : seuls les e-mails du fournisseur avec un objet « Information… » sont retenus', () => {
  assert.ok(PM.estPlatts({ expediteur: 'Evelyne.Bornes@northatlantic.fr', objet: 'Information' }));
  assert.ok(PM.estPlatts({ expediteur: 'eloise.caille@northatlantic.fr', objet: 'Information Deldossi' }));
  assert.ok(PM.estPlatts({ expediteur: 'evelyne.bornes@northatlantic.fr', objet: 'TR: INFORMATION' }));
  assert.ok(!PM.estPlatts({ expediteur: 'evelyne.bornes@northatlantic.fr', objet: 'Facture décembre' }));
  assert.ok(!PM.estPlatts({ expediteur: 'pirate@northatlantic.fr.evil.com', objet: 'Information' }));
  assert.ok(!PM.estPlatts({ expediteur: 'x@hympyr.fr', objet: 'Information' }));
  assert.ok(PM.estPlatts({ expediteur: 'appro@hympyr.fr', objet: 'TR: Information Deldossi' }), 'transfert depuis appro@ vers cotation@');
  assert.ok(!PM.estPlatts({ expediteur: 'appro@hympyr.fr', objet: 'Commande' }));
  assert.ok(!PM.estPlatts({ expediteur: 'evelyne.bornes@northatlantic.fr', objet: 'Informations' }), 'mot entier');
  assert.ok(PM.estPlatts({ expediteur: 'nouveau@northatlantic.fr', objet: 'Information' }, ['nouveau@northatlantic.fr']));
});

test('platts-mail : pièce jointe, statut et format inconnu', () => {
  assert.equal(PM.choisirPiece([{ nom: 'logo.png' }, { nom: 'PLATTS.CSV', taille: 60 }]).nom, 'PLATTS.CSV');
  assert.equal(PM.choisirPiece([{ nom: 'gros.csv', taille: 10 ** 6 }]), null);
  assert.equal(PM.statut(null).statut, 'sans_fichier');
  const ok = P.lire(new Uint8Array([...Buffer.from('GO,981\r\nFOD,974\r\nMOGAS,859\r\n'), 0x80, ...Buffer.from('/$,1.0764\r\n')]));
  assert.deepEqual(PM.statut(ok), { statut: 'recu', alertes: [] });
  const ko = P.lire(Buffer.from('GASOIL;981\nFIOUL;974\nPARITE;1,07\n'));
  const st = PM.statut(ko);
  assert.equal(st.statut, 'format_inconnu');
  assert.match(st.alertes[0], /MOGAS introuvable/);
  assert.equal(PM.jourParis('2026-12-17T23:30:00Z'), '2026-12-18', 'jour de Paris, pas UTC');
});

test('platts-mail : fichier proposé = le plus récent, jamais un format inconnu', () => {
  const v = { go: 981, fod: 974, mogas: 859, parite: 1.0764 };
  const mails = [
    { id: 1, jour: '2026-12-18', recu_le: '2026-12-18T08:40:00Z', statut: 'recu', valeurs: v, expediteur: 'a', piece_nom: 'a.csv' },
    { id: 2, jour: '2026-12-18', recu_le: '2026-12-18T09:10:00Z', statut: 'format_inconnu', valeurs: {}, expediteur: 'a' },
    { id: 3, jour: '2026-12-17', recu_le: '2026-12-17T09:10:00Z', statut: 'recu', valeurs: v, expediteur: 'a' },
  ];
  const p = PM.aProposer(mails, null, '2026-12-18');
  assert.equal(p.source, 'mail'); assert.equal(p.lu_le, '2026-12-18T08:40:00Z'); assert.equal(p.nb, 1);
  assert.equal(PM.anomalie(mails, '2026-12-18').id, 2);
  const manuel = { lu_le: '2026-12-18T09:30:00.000Z', valeurs: v };
  assert.equal(PM.aProposer(mails, manuel, '2026-12-18'), manuel, 'import à la main plus récent');
  assert.equal(PM.aProposer(mails, null, '2026-12-19'), null, 'rien du jour');
  assert.equal(PM.anomalie(mails.slice(0, 1), '2026-12-18'), null);
});
