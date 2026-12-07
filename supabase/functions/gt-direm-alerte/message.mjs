// Composition de l'e-mail « nouveau barème DIREM » (module pur, testé par tests/alerte.test.mjs).
//
// Entrée : le barème lu par gt-direm (analyse.mjs) : { releve_le, lundi, ttc: { gazole, gnr, fod }, precedent }
//          et la liste des chantiers dont le prix est saisi à la main (base MANUEL).
// Sortie : { sujet, html, texte }. Mêmes règles que l'outil : HT = TTC ÷ 1,2 (5 décimales par litre),
//          base en € par m³ = HT par litre × 1 000 ; vert = hausse, rouge = baisse.

const OUTIL = "https://hympyr-energies.github.io/hym_grille_tarifaire/#tp";
const SOURCE = "https://www.ecologie.gouv.fr/politiques-publiques/prix-produits-petroliers";
// Ordre et couleurs de l'outil : GNR orange, FOD rouge, gazole routier jaune
const PRODUITS = [
  { k: "gnr", base: "PGNRD", nom: "GNR", long: "Gazole non routier", fond: "#E07A12", texte: "#1C1206" },
  { k: "fod", base: "PFODD", nom: "FOD", long: "Fioul domestique", fond: "#C62828", texte: "#FFFFFF" },
  { k: "gazole", base: "PGOD", nom: "Gazole", long: "Gazole routier", fond: "#E3B505", texte: "#1C1806" },
];

const arr = (x, d) => { const p = 10 ** d; return Math.round((x + Math.sign(x) * Number.EPSILON * p) * p) / p; };
export const baseM3 = (ttc, tva = 20) => arr(arr(ttc / (1 + tva / 100), 5) * 1000, 2);
const nb = (x, d) => Number(x).toLocaleString("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d }).replace(/ | /g, " ");
const dateFr = (iso) => { const [a, m, j] = String(iso).slice(0, 10).split("-"); return `${j}/${m}/${a}`; };
const echapper = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function semaineIso(iso) {
  const d = new Date(String(iso).slice(0, 10) + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + 3 - ((d.getUTCDay() + 6) % 7)); // jeudi de la semaine
  const annee = d.getUTCFullYear(), j1 = new Date(Date.UTC(annee, 0, 4));
  return { annee, semaine: 1 + Math.round(((d - j1) / 864e5 - 3 + ((j1.getUTCDay() + 6) % 7)) / 7) };
}

/* écart signé, ou null sans référence */
const ecart = (apres, avant, d) => (avant === null || avant === undefined || !Number.isFinite(+avant) ? null : arr(+apres - +avant, d));
const signe = (x, d) => (x > 0 ? "+" : x < 0 ? "−" : "") + nb(Math.abs(x), d);
const varHtml = (x, d, u) => x === null ? "" : x === 0
  ? `<span style="color:#5B636A">= inchangé</span>`
  : `<span style="color:${x > 0 ? "#13774A" : "#B42318"};font-weight:600">${x > 0 ? "▲" : "▼"} ${signe(x, d)} ${u}</span>`;

export function composerMessage(b, manuels = [], { test = false, tva = 20 } = {}) {
  const { semaine, annee } = semaineIso(b.lundi);
  const prec = b.precedent && b.precedent.ttc ? b.precedent : null;
  const lignes = PRODUITS.map((p) => {
    const ttc = +b.ttc[p.k], avant = prec ? +prec.ttc[p.k] : null;
    const m3 = baseM3(ttc, tva), m3Avant = avant === null ? null : baseM3(avant, tva);
    return { ...p, ttc, m3, dTtc: ecart(ttc, avant, 4), dM3: ecart(m3, m3Avant, 2) };
  });
  const gnr = lignes[0];
  const sujet = `${test ? "[TEST] " : ""}Barème DIREM semaine ${semaine} : GNR ${nb(gnr.ttc, 4)} € TTC/l${gnr.dTtc === null ? "" : ` (${gnr.dTtc === 0 ? "inchangé" : signe(gnr.dTtc, 4)})`}`;

  const td = "padding:10px 14px;border-bottom:1px solid #E3E8E6";
  const html = `<div style="font-family:Poppins,Arial,sans-serif;color:#1D2226;font-size:15px;line-height:1.6;max-width:680px">
${test ? `<p style="padding:10px 14px;background:#FFF4E0;border-radius:6px;color:#8A5A00;font-size:13px"><b>Envoi de test.</b> Ce message montre le prochain e-mail automatique ; il n'a pas été envoyé aux destinataires habituels.</p>` : ""}
<p>Bonjour,</p>
<p>Le ministère a publié le barème DIREM de la <b>semaine ${semaine}</b> (lundi ${dateFr(b.lundi)}, prix moyens du vendredi ${dateFr(b.releve_le)}).</p>
<table style="border-collapse:collapse;margin:18px 0;width:100%;font-size:14px">
<tr style="background:#0F3D2E;color:#fff;font-size:11.5px;letter-spacing:.06em;text-transform:uppercase">
<th style="padding:9px 14px;text-align:left">Produit</th><th style="padding:9px 14px;text-align:right">Prix TTC / litre</th><th style="padding:9px 14px;text-align:right">Base HT / m³</th><th style="padding:9px 14px;text-align:right">${prec ? `Écart vs ${dateFr(prec.releve_le)}` : "Écart"}</th></tr>
${lignes.map((l) => `<tr>
<td style="${td}"><span style="display:inline-block;padding:2px 10px;border-radius:100px;background:${l.fond};color:${l.texte};font-weight:700;font-size:12px">${l.nom}</span> <span style="color:#5B636A;font-size:13px">${l.long} · ${l.base}</span></td>
<td style="${td};text-align:right">${nb(l.ttc, 4)} €</td>
<td style="${td};text-align:right"><b>${nb(l.m3, 2)} €</b></td>
<td style="${td};text-align:right;white-space:nowrap">${varHtml(l.dM3, 2, "€ / m³")}</td></tr>`).join("\n")}
</table>
${manuels.length ? `<div style="margin:18px 0;padding:14px 18px;border-left:4px solid #E07A12;background:#FFF6EC;border-radius:6px">
<div style="font-size:12px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:#B85F0A;margin-bottom:6px">Prix à fixer cette semaine</div>
${manuels.map((m) => echapper(m)).join(" · ")}</div>` : ""}
<p><a href="${OUTIL}" style="display:inline-block;padding:10px 20px;background:#1F7350;color:#fff;border-radius:100px;text-decoration:none;font-weight:600">Ouvrir la grille chantiers</a></p>
<p style="color:#5B636A;font-size:13px">Base HT = prix TTC ÷ ${nb(1 + tva / 100, 1)}, en euros par m³ : c'est la base des prix chantiers (PGNRD, PFODD, PGOD). La semaine se crée dans l'outil avec « Nouvelle semaine ».<br>
Source : <a href="${SOURCE}" style="color:#0F6E78">ministère de la Transition écologique, prix des produits pétroliers</a> (Licence Ouverte). E-mail automatique envoyé par l'outil grille tarifaire dès la publication du barème.</p>
</div>`;

  const texte = [
    `Barème DIREM semaine ${semaine} ${annee} (lundi ${dateFr(b.lundi)}, prix du ${dateFr(b.releve_le)})`,
    ...lignes.map((l) => `${l.nom} : ${nb(l.ttc, 4)} € TTC/l, base ${nb(l.m3, 2)} € HT/m³${l.dM3 === null ? "" : ` (${l.dM3 === 0 ? "inchangé" : signe(l.dM3, 2)})`}`),
    manuels.length ? `Prix à fixer : ${manuels.join(", ")}` : "",
    OUTIL,
  ].filter(Boolean).join("\n");
  return { sujet, html, texte, semaine, annee };
}
