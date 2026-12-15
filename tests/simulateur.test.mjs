// Simulateur de prix (js/calcul.js : lireVolume, palierDuVolume, simuler, texteSimulation)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const C = require('../js/calcul.js');

const E = { prfod: 1150, prgnr: 980.5, ticpe: 396, tva: 20 };
const G = { lignes: C.calculer(C.FORMULES_DEFAUT, E), tva: 20, fin: '2026-12-17' };

test('lecture du volume : litres par défaut, m³ accepté', () => {
  assert.equal(C.lireVolume('1500'), 1500);
  assert.equal(C.lireVolume('1 500 L'), 1500);
  assert.equal(C.lireVolume('1500 litres'), 1500);
  assert.equal(C.lireVolume('1,5 m3'), 1500);
  assert.equal(C.lireVolume('2 m³'), 2000);
  assert.equal(C.lireVolume('999,6'), 1000);
  for (const x of ['', 'abc', '0', '-10', '1,5,2', '200000']) assert.equal(C.lireVolume(x), null, x);
});

test('palier du volume, bornes incluses', () => {
  const P = C.PALIERS_DEFAUT;
  assert.equal(C.palierDuVolume(P, 0.499), -1);
  assert.equal(C.palierDuVolume(P, 0.5), 0);
  assert.equal(C.palierDuVolume(P, 0.999), 0);
  assert.equal(C.palierDuVolume(P, 1), 1);
  assert.equal(C.palierDuVolume(P, 3), 2);
  assert.equal(C.palierDuVolume(P, 3.001), 3);
  assert.equal(C.palierDuVolume(P, 12), 4);
});

test('fioul 1 500 L : ordinaire et additivé, HT et TTC, au litre et au total', () => {
  const s = C.simuler(G, 'fioul', 1500);
  assert.equal(s.palier, 1); assert.equal(s.motif, null); assert.equal(s.libelle, '1 à 2 m³');
  const [o, a] = s.variantes;
  assert.equal(o.produit, 'FOD_O'); assert.equal(a.produit, 'FOD_A'); assert.ok(a.additive);
  assert.equal(o.ttc_m3, 1150); assert.equal(o.ttc_l, 1.15); assert.equal(o.total_ttc, 1725); assert.equal(o.total_ht, 1437.5);
  assert.equal(a.ttc_m3, 1170); assert.equal(a.total_ttc, 1755);
});

test('GNR TP : TICPE comprise, prix au litre à 4 décimales', () => {
  const [o] = C.simuler(G, 'gnr_tp', 800).variantes;
  assert.equal(o.ttc_m3, 1416.5); assert.equal(o.ttc_l, 1.4165); assert.equal(o.total_ttc, 1133.2);
});

test('au-delà de 3 m³, gasoil, sous le minimum : demande à décideur', () => {
  assert.ok(C.simuler(G, 'fioul', 4000).variantes.every(v => v.mode === 'decideur'));
  assert.ok(C.simuler(G, 'gasoil', 1000).variantes.every(v => v.mode === 'decideur'));
  const s = C.simuler(G, 'fioul', 300);
  assert.equal(s.motif, 'sous_minimum'); assert.ok(s.variantes.every(v => v.mode === 'decideur'));
});

test('urgence : forfait dépannage (palier 100-499 L) quel que soit le volume', () => {
  assert.equal(C.simuler(G, 'fioul', 1500, { urgence: true }).motif, 'urgence_indispo');
  const paliers = [{ min: 0.1, max: 0.499 }, ...C.PALIERS_DEFAUT];
  let r = C.ajouterPalier(C.FORMULES_DEFAUT, C.PALIERS_DEFAUT, { min: 0.1, max: 0.499 });
  r.formules = r.formules.map(f => f.palier === 0 && f.produit === 'FOD_O' ? { ...f, mode: 'calc', base: 'PRFOD', ajout: 150 } : f);
  const g = { lignes: C.calculer(r.formules, { ...E, paliers: r.paliers }), paliers: r.paliers, tva: 20 };
  assert.deepEqual(r.paliers, paliers);
  const s = C.simuler(g, 'fioul', 2500, { urgence: true });
  assert.equal(s.libelle, 'Forfait dépannage journée');
  assert.equal(s.variantes[0].ttc_m3, 1300); assert.equal(s.variantes[0].total_ttc, 3250);
  assert.equal(s.variantes[1].mode, 'decideur');
  assert.equal(C.simuler(g, 'fioul', 300).variantes[0].ttc_m3, 1300); // 300 L tombe dans le palier 100-499 L
});

test('texte à copier : prix seulement, aucun indice interne', () => {
  const t = C.texteSimulation(C.simuler(G, 'fioul', 1500), { fin: G.fin }).replace(/[\u00a0\u202f]/g, ' ');
  assert.match(t, /^Tarif Hympyr Energies pour 1 500 litres :/);
  assert.match(t, /Fioul domestique ordinaire : 1,1500 € TTC le litre \(0,9583 € HT\), soit 1 725,00 € TTC \(1 437,50 € HT\)/);
  assert.match(t, /ESSO Fioul 4 saisons plus/);
  assert.match(t, /jusqu'au 17\/12\/2026/);
  assert.doesNotMatch(t, /PRFOD|PRGNR|FOD\d|GNR\d/);
  assert.match(C.texteSimulation(C.simuler(G, 'gasoil', 1000)), /Gasoil : prix sur demande/);
});

test('palier suivant : seuil, litres manquants et gain au litre', () => {
  // grille par défaut, fioul : 0,5-0,999 = 1 200 ; 1-1,999 = 1 150 ; 2-3 = 1 130 ; au-delà décideur
  assert.deepEqual(C.palierSuivant(G, 'fioul', 800), { litres: 1000, manque: 200, ttc_l: 1.15, gain_l: 0.05, libelle: '1 à 2 m³' });
  assert.equal(C.palierSuivant(G, 'fioul', 1500).litres, 2000);
  assert.equal(C.palierSuivant(G, 'fioul', 2500), null);      // au-delà : demande à décideur, pas d'incitation
  assert.equal(C.palierSuivant(G, 'gasoil', 800), null);
  assert.deepEqual(C.palierSuivant(G, 'fioul', 300), { litres: 500, manque: 200, ttc_l: 1.2, gain_l: null, libelle: '0,5 à 1 m³' });
});

test('fonction Edge : code de la page importé et figé à un commit', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../supabase/functions/gt-simu-envoi/index.ts', import.meta.url), 'utf8');
  for (const f of ['calcul.js', 'devis.js']) assert.match(src, new RegExp('hym_grille_tarifaire@[0-9a-f]{40}/js/' + f.replace('.', '\\.')), f);
});

const DV = require('../js/devis.js');
const nb = s => s.replace(/[  ]/g, ' ');
test('devis : majoration ajoutée au TTC, HT et TVA recalculés, échéancier juste au centime', () => {
  const v = C.simuler(G, 'fioul', 1500).variantes[0];           // 1 725,00 € TTC, 1 437,50 € HT
  const c = DV.montants(v, { nom: 'Comptant', echeances: 1, majoration: 0 }, 20);
  assert.deepEqual([c.total_ttc, c.total_ht, c.tva, c.majoration_ttc, c.produit_ht], [1725, 1437.5, 287.5, 0, 1437.5]);
  const m = DV.montants(v, { nom: '3 fois', echeances: 3, majoration: 2.5 }, 20);
  assert.equal(m.majoration_ttc, 43.13); assert.equal(m.total_ttc, 1768.13);
  assert.equal(m.total_ht, 1473.44); assert.equal(m.tva, 294.69);
  assert.equal(DV.arr(m.produit_ht + m.majoration_ht), m.total_ht);      // les lignes HT tombent sur le total
  assert.equal(DV.arr(m.echeance * 2 + m.derniere), m.total_ttc);
  assert.equal(nb(DV.texteEcheancier(m)), '3 échéances : 2 × 589,37 € puis 589,39 €');
  assert.equal(nb(DV.texteEcheancier(c)), 'Paiement en une fois : 1 725,00 €');
});

test('devis : réglages par défaut (gabarit), nettoyage et contrôles', () => {
  const r = DV.normaliser(null);
  assert.deepEqual(r.paiements.map(m => m.nom), ['Carte bancaire', 'Prélèvement', 'Chèque', 'LCR', 'Espèces']);
  assert.deepEqual(r.paiements[0].types.map(t => t.nom), ['Comptant', '3 fois', '5 fois', '10 fois']);
  assert.equal(r.entreprise.iban, 'FR76 1189 9001 1900 0200 4594 527');
  assert.match(r.cgv, /loi du 12 mai 1980/); assert.match(r.mentions, /24\.04\.1970/);
  const esp = DV.trouverMode(r, 'Espèces');
  assert.equal(DV.horsPlafond(esp, 1000), false); assert.equal(DV.horsPlafond(esp, 1000.01), true);
  const n = DV.normaliser({ paiements: [{ nom: ' Virement ', plafond_ttc: '', types: [{ nom: '2 fois', echeances: '2', majoration: '1,5' }, { nom: '', echeances: 1 }] }] });
  assert.deepEqual(n.paiements, [{ nom: 'Virement', plafond_ttc: null, types: [{ nom: '2 fois', echeances: 2, majoration: 1.5 }] }]);
  assert.equal(DV.normaliser({ paiements: [{ nom: 'X', types: [{ nom: 'Y', echeances: 99, majoration: 80 }] }] }).paiements[0].types[0].majoration, 50);
  assert.deepEqual(DV.verifierReglages(DV.normaliser({ paiements: [{ nom: 'A', types: [{ nom: 'C' }] }, { nom: 'a', types: [{ nom: 'C' }] }] })), ['Deux modes de paiement portent le même nom.']);
  const cl = DV.nettoyerClient({ civilite: 'Madame', nom: ' delord ', prenom: 'Maryse', adresse: '750 route', cp: '8150', ville: 'Fiac', email: 'X@' });
  assert.equal(cl.nom, 'DELORD');
  assert.deepEqual(Object.keys(DV.verifierClient(cl)), ['cp', 'email']);
  assert.deepEqual(Object.keys(DV.verifierClient(DV.nettoyerClient({ civilite: 'Société', nom: 'SARL Test', adresse: 'a', cp: '31000', ville: 'Toulouse' }))), []);
  assert.equal(DV.nomClient(cl), 'Madame Maryse DELORD');
});

test('devis : e-mail au client sans indice interne, texte échappé', () => {
  const v = C.simuler(G, 'fioul', 1500).variantes[0];
  const m = DV.mail({ numero: 'DV2026-00012', client: DV.nettoyerClient({ civilite: 'Madame', nom: 'Delord <b>' }), montants: DV.montants(v, null, 20), fin: '2026-12-17', litres: 1500, produit_nom: v.nom }, { signataire: 'Jean' });
  assert.equal(m.sujet, 'Votre devis Hympyr Energies n° DV2026-00012');
  assert.match(nb(m.html), /1 725,00 € TTC/); assert.match(m.html, /17\/12\/2026/); assert.match(m.html, /Bonjour Madame DELORD &lt;B&gt;,/);
  assert.doesNotMatch(m.html, /PRFOD|PRGNR|FOD\d|GNR\d|palier/i);
  assert.equal(DV.nomFichier('DV2026-00012'), 'Devis-Hympyr-DV2026-00012.pdf');
});

test('devis : PDF A4 d\'une page avec les mentions du gabarit', async () => {
  let jsPDF; try { ({ jsPDF } = require('/tmp/dv/node_modules/jspdf')); } catch (e) { return; }   // jsPDF absent : test sauté
  const P = require('../js/devis-pdf.js'), v = C.simuler(G, 'fioul', 1500).variantes[1];
  const d = { numero: 'DV2026-00012', date: '2026-12-15', fin: '2026-12-17', client: DV.nettoyerClient({ civilite: 'Monsieur', nom: 'Test', prenom: 'Jean', adresse: '1 rue', cp: '31000', ville: 'Toulouse' }),
    produit_nom: v.nom, litres: 1500, urgence: true, ht_l: v.ht_l, ttc_l: v.ttc_l, montants: DV.montants(v, { nom: '10 fois', echeances: 10, majoration: 3 }, 20), mode: 'Prélèvement', type: '10 fois', reglages: DV.normaliser(null) };
  const textes = [];
  function Espion(o) { const doc = new jsPDF(o), t = doc.text.bind(doc); doc.text = (x, ...r) => { textes.push([].concat(x).join(' ')); return t(x, ...r); }; return doc; }
  const doc = P.dessiner(Espion, d, {});
  assert.equal(doc.getNumberOfPages(), 1);
  const tout = textes.join('\n');
  for (const t of ['Devis', 'DV2026-00012', 'BON POUR ACCORD', 'CMCIFR2A', 'Majoration paiement en 10 fois', 'APE 4671Z', 'forfait dépannage', 'loi du 12 mai 1980', 'NET À PAYER', '10 échéances'])
    assert.ok(tout.includes(t), t);
});
