// Marchés publics (Castres, Tisséo) : calcul, calendrier des envois, documents client. node --test tests/*.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const M = require('../js/mp-calcul.js'), MAIL = require('../js/mp-mail.js');
const lire = c => fs.readFileSync(new URL('../' + c, import.meta.url), 'utf8');
const PRIX = { gazole: 1645, gnr: 1269, sp95: 1643, fioul: 1250 };
const B = (id, date_application, groupes = ['castres', 'tisseo'], prix = PRIX, annule_le = null) => ({ id, date_application, groupes, prix, annule_le });
const LOT2 = { slug: 'castres-lot-2', groupe: 'castres', nom: 'Castres · lot 2 carburants', reference: 'Contrat n° 2604002', debut: '2027-01-01', mode: 'auto', valide_le: '2026-12-28',
  config: { frequence: 'hebdo', heure: '08:30', jours_fixes: true }, lignes: [{ id: 'gazole', produit: 'gazole', remise_fixe: 2 }, { id: 'gnr', produit: 'gnr', remise_fixe: 3 }, { id: 'sp95', produit: 'sp95', remise_fixe: 4 }] };

// valeurs inventées : le dépôt est public, aucune remise ni adresse de client ne doit y figurer
test('Castres : net TTC et prix retenu, le moins cher face au ministère', () => {
  for (const [produit, tarif, remise, netTtc, dgec, retenu, source] of [
    ['sp95', 1500, 4, 1795.2, 1790, 1790, 'dgec'], ['gnr', 912.97, 3, 1091.96, 1191.1, 1091.96, 'hympyr'],
    ['gazole', 1400, 2, 1677.6, 1677.6, 1677.6, 'hympyr'], ['fioul', 840, 1, 1006.8, 1152.3, 1006.8, 'hympyr']]) {
    const l = M.calculer({ lignes: [{ id: 'x', produit, remise_fixe: remise }] }, { prix: { [produit]: tarif } })[0];
    assert.equal(l.net_ttc, netTtc);
    const c = M.comparer(l, { prix: { [M.PRODUIT[produit].dgec]: dgec } });
    assert.equal(c.retenu, retenu); assert.equal(c.source, source);
  }
});
test('prix DGEC manquant : aucun prix retenu, jamais deviné', () => {
  const l = M.calculer(LOT2, B(1, '2027-01-04'))[2];
  assert.equal(M.comparer(l, { prix: { gazole: 1900 } }).retenu, null);
  assert.equal(M.comparer(l, null).retenu, null);
});
test('Tisséo : remises cumulées, remise ajoutée au cas par cas, jamais en dessous du minimum', () => {
  const m = { lignes: [{ id: 'atlanta', produit: 'gazole', site: 'Atlanta', remise_fixe: 7, remise_sup: 2, remise_exc: 1 }] }, b = { prix: { gazole: 1880 } };
  assert.equal(M.calculer(m, b)[0].net_ht, 1870);
  assert.equal(M.calculer(m, b, { atlanta: 12.5 })[0].net_ht, 1857.5);
  assert.equal(M.calculer(m, b, { atlanta: -30 })[0].net_ht, 1870);
});
test('barème d\'un jour donné : dernier applicable, correction, annulation, groupes séparés', () => {
  const l = [B(1, '2027-01-04'), B(2, '2027-01-06', ['tisseo']), B(3, '2027-01-11'), B(4, '2027-01-11'), B(5, '2027-01-18', undefined, PRIX, 'x')];
  assert.equal(M.baremeAu(l, 'castres', '2027-01-03'), null);
  assert.equal(M.baremeAu(l, 'castres', '2027-01-08').id, 1);
  assert.equal(M.baremeAu(l, 'tisseo', '2027-01-08').id, 2);
  assert.equal(M.baremeAu(l, 'castres', '2027-01-20').id, 4);
  assert.equal(M.remplace(l, l[2]), true); assert.equal(M.remplace(l, l[3]), false); assert.equal(M.remplace(l, l[1]), false);
});
test('saisie contrôlée', () => {
  assert.deepEqual(M.verifierBareme(B(1, '2027-01-04')), []);
  assert.deepEqual(M.verifierBareme(B(1, '2027-01-06', ['tisseo'], { gazole: 1645, sp95: 1643 })), []);
  assert.match(M.verifierBareme(B(1, '2027-01-04', ['castres'], { gazole: 1645, sp95: 1643 })).join(), /GNR.*Fioul/);
  assert.match(M.verifierBareme(B(1, '2027-02-30')).join(), /Date/);
  assert.match(M.verifierBareme(B(1, '2027-01-04', ['castres'], { ...PRIX, gnr: 1.269 })).join(), /GNR/);
  assert.equal(M.ecarts({ gazole: 1800 }, { gazole: 1645 }).length, 1);
  assert.equal(M.ecarts({ gazole: 1700 }, { gazole: 1645 }).length, 0);
});
test('envoi : jamais sans accord, sans barème de la semaine, ni avant le début du contrat', () => {
  const t = (jour, min = 540) => ({ jour, min }), l = [B(1, '2027-01-04')];
  assert.equal(M.aEnvoyer({ ...LOT2, valide_le: null }, l, t('2027-01-04')).motif, 'non_valide');
  assert.equal(M.aEnvoyer({ ...LOT2, mode: 'arret' }, l, t('2027-01-04')).motif, 'suspendu');
  assert.equal(M.aEnvoyer(LOT2, l, t('2027-01-04', 500)).motif, 'attente');
  assert.equal(M.aEnvoyer(LOT2, l, t('2027-01-04')).periode, 'semaine-2027-01-04');
  assert.equal(M.aEnvoyer(LOT2, l, t('2027-01-05')).periode, 'semaine-2027-01-04');
  assert.equal(M.aEnvoyer(LOT2, l, t('2027-01-11')).motif, 'bareme_absent');
  assert.equal(M.aEnvoyer(LOT2, [B(1, '2026-12-28')], t('2026-12-28')).motif, 'hors_contrat');
});
test('30 juin et 31 décembre : seulement le tarif de ce jour précis, même un week-end', () => {
  const t = jour => ({ jour, min: 540 });
  assert.equal(M.aEnvoyer(LOT2, [B(1, '2027-06-28'), B(2, '2027-06-30')], t('2027-06-30')).periode, 'jour-2027-06-30');
  assert.equal(M.aEnvoyer(LOT2, [B(1, '2027-06-28')], t('2027-06-30')).periode, 'semaine-2027-06-28'); // déjà partie le lundi
  assert.equal(M.aEnvoyer(LOT2, [B(1, '2029-06-30')], t('2029-06-30')).periode, 'jour-2029-06-30'); // samedi
  assert.equal(M.aEnvoyer(LOT2, [B(1, '2029-06-25')], t('2029-06-30')).bareme, null);
});
test('e-mail client : barème, remise, net et grille publique ; ni ministère, ni mention interne', () => {
  const b = B(1, '2027-01-04'), m = MAIL.composer(M, { marche: LOT2, bareme: b, lignes: M.calculer(LOT2, b), cible: 'client', images: 'cid' });
  for (const x of ['1 645,00 €', '1 643,00 €', '1 971,60 €', '1 974,00 €', '− 4,00 €', '1 250,00 €', '1 500,00 €']) assert.ok(m.html.includes(x), x);
  assert.doesNotMatch(m.html + m.sujet, /DGEC|DIREM|minist|interne|ESSAI|VÉRIFIER/i);
  assert.match(m.sujet, /lundi 04\/01\/2027/);
  assert.match(MAIL.composer(M, { marche: LOT2, bareme: b, lignes: [], cible: 'essai' }).sujet, /^\[ESSAI\]/);
});
test('Tisséo : trois remises affichées séparément, remise en plus seulement si elle est donnée ; Castres : une seule', () => {
  const m = { ...LOT2, lignes: [{ id: 'a', produit: 'gazole', site: 'Atlanta', remise_fixe: 7, remise_sup: 2, remise_exc: 1 }] }, b = B(1, '2027-01-04');
  const h = g => MAIL.composer(M, { marche: m, bareme: b, lignes: M.calculer(m, b, g), cible: 'client' }).html;
  assert.equal(M.colonnesRemise(M.calculer(m, b)).length, 3);
  for (const x of ['Remise<br>fixe HT', 'supplémentaire HT', 'exceptionnelle HT', '− 7,00 €', '− 2,00 €', '− 1,00 €', '1 635,00 €']) assert.ok(h({}).includes(x), x);
  assert.doesNotMatch(h({}), /en plus HT/); assert.match(h({ a: 5 }), /en plus HT/); assert.ok(h({ a: 5 }).includes('1 630,00 €'));
  assert.equal(M.colonnesRemise(M.calculer(LOT2, b)).length, 1);
});
test('Tisséo : barème limité aux produits vendus, volume par commande ; un produit ajouté à un site suit partout', () => {
  const t = { groupe: 'tisseo', slug: 'x', nom: 'Lot', reference: 'R', config: {}, lignes: [{ id: 'a', produit: 'gazole', site: 'Atlanta', volume: '36 m³', remise_fixe: 7 }] }, b = B(1, '2027-01-04');
  assert.deepEqual(M.produitsMarche(t), ['gazole', 'sp95']);
  assert.deepEqual(M.produitsRequis(['tisseo'], [t]), ['gazole', 'sp95']);
  assert.deepEqual(Object.keys(M.baremePour(b, ['gazole', 'sp95']).prix), ['gazole', 'sp95']);
  const h = MAIL.composer(M, { marche: t, bareme: b, lignes: M.calculer(t, b), cible: 'client' }).html;
  assert.doesNotMatch(h.split('Le détail est joint')[0], /GNR|Fioul/); assert.match(h, /SP95/); assert.match(h, /Volume par<br>commande/); assert.ok(h.includes('36 m³'));
  const g = { ...t, config: { produits: ['gazole'] }, lignes: [...t.lignes, { id: 'b', produit: 'gnr', site: 'B', remise_fixe: 1 }] };
  assert.deepEqual(M.produitsMarche(g), ['gazole', 'gnr']);
  assert.match(M.verifierBareme(B(1, '2027-01-06', ['tisseo'], { gazole: 1645, sp95: 1643 }), [g]).join(), /GNR/);
});
test('fréquence : à la demande jamais automatique, journalière seulement avec le barème du jour', () => {
  const t = { jour: '2027-01-06', min: 540 }, m = f => ({ ...LOT2, config: { ...LOT2.config, frequence: f } }), l = [B(1, '2027-01-04')];
  assert.equal(M.aEnvoyer(m('demande'), l, t).motif, 'a_la_demande');
  assert.equal(M.aEnvoyer({ ...LOT2, groupe: 'tisseo', config: {} }, l, t).motif, 'a_la_demande');
  assert.equal(M.aEnvoyer(m('journaliere'), l, t).motif, 'bareme_absent');
  assert.equal(M.aEnvoyer(m('journaliere'), [B(2, '2027-01-06')], t).periode, 'jour-2027-01-06');
});
test('réglages des lignes contrôlés', () => {
  const l = { id: 'a', produit: 'gazole', site: 'A', remise_fixe: 1 };
  assert.deepEqual(M.verifierLignes([l]), []);
  assert.match(M.verifierLignes([]).join(), /au moins une ligne/);
  assert.match(M.verifierLignes([l, { ...l, id: 'b', site: '' }]).join(), /nom de site/);
  assert.match(M.verifierLignes([{ ...l, remise_fixe: NaN }]).join(), /remise entre/);
});
test('réponse à une demande : contrôle, un seul site, prix net, prix ferme, indisponibilité motivée', () => {
  const m = { slug: 'x', groupe: 'tisseo', nom: 'Lot', reference: 'R', config: {}, lignes: [{ id: 'a', produit: 'gazole', site: 'Atlanta', volume: '36 m³', remise_fixe: 7, remise_sup: 2, remise_exc: 1 }, { id: 'b', produit: 'gazole', site: 'Colomiers', remise_fixe: 7 }] };
  const b = B(1, '2027-01-04'), t = { jour: '2027-01-04', min: 600 };
  const d = { type: 'offre', numero: '2027-01', ligne: 'a', quantite: 36, livraison: '2027-01-06', limite: '2027-01-04T11:00', validite: M.validite(m), geste: 5, motif: '', message: '' };
  assert.equal(M.heureLimite(m), '11:00'); assert.equal(M.heureLimite({ config: { heure_limite: '09:30' } }), '09:30');
  assert.deepEqual(M.verifierDemande(m, b, d, t), []);
  assert.equal(M.ligneDemande(m, b, d).net_ht, 1630);
  for (const [x, re] of [[{ numero: ' ' }, /Numéro/], [{ ligne: 'z' }, /site/], [{ quantite: NaN }, /Quantité/], [{ livraison: '2027-01-03' }, /passée/], [{ limite: '2027-01-04T' }, /limite/], [{ limite: '2027-01-04T16:00' }, /ferme/], [{ geste: -1 }, /Remise/], [{ type: 'indisponible' }, /Motif/]]) assert.match(M.verifierDemande(m, b, { ...d, ...x }, t).join(), re);
  assert.match(M.verifierDemande(m, null, d, t).join(), /barème/);
  assert.deepEqual(M.verifierDemande(m, null, { ...d, type: 'indisponible', motif: 'Rupture au dépôt' }, t), []);
  assert.equal(M.tropTard(d, t), false); assert.equal(M.tropTard(d, { ...t, min: 660 }), true);
  assert.equal(M.volumeUnique('3,5 m³'), 3.5); assert.equal(M.volumeUnique('13 à 16 m³'), null);
  const o = MAIL.composerReponse(M, { marche: m, demande: d, ligne: M.ligneDemande(m, b, d), cible: 'client' });
  for (const x of ['2027-01', 'Atlanta', '36 m³', 'mercredi 06/01/2027', '1 630,00 €', "ferme jusqu'à 12 h le 04/01/2027"]) assert.ok(o.html.replace(/&#39;/g, "'").includes(x), x);
  assert.doesNotMatch(o.html + o.sujet, /Colomiers|DGEC|ESSAI/);
  const n = MAIL.composerReponse(M, { marche: m, demande: { ...d, type: 'indisponible', motif: 'Rupture <b>' }, ligne: M.ligneDemande(m, b, d), cible: 'essai' });
  assert.match(n.sujet, /^\[ESSAI\].*indisponibilité/); assert.ok(n.html.includes('Rupture &lt;b&gt;')); assert.doesNotMatch(n.html, /1 630|ferme/);
});
test('dépôt public : ni adresse de client, ni remise des marchés', () => {
  for (const x of ['62_marches_publics', '63_marches_reglages']) for (const d of [new URL(`../supabase/sql/${x}/`, import.meta.url)]) for (const f of fs.readdirSync(d)) assert.doesNotMatch(fs.readFileSync(new URL(f, d), 'utf8'), /@(?!hympyr\.fr)[\w-]+\.fr|"remise_fixe":\d/, f);
  const d = new URL('../supabase/sql/', import.meta.url);
  for (const f of fs.readdirSync(d).filter(x => /^64/.test(x))) assert.doesNotMatch(fs.readFileSync(new URL(f, d), 'utf8'), /@(?!hympyr\.fr)[\w-]+\.fr|"?remise_fixe"?:\s*\d/, f);
});
test('copies Edge à jour', () => {
  for (const f of ['mp-calcul.js', 'mp-mail.js', 'mp-pdf.js']) assert.equal(lire('supabase/functions/gt-mp-envoi/partage/' + f), lire('js/' + f), f);
});
