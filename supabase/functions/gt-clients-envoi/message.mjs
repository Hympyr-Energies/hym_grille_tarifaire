// Composition de l'e-mail « vos tarifs de la semaine » envoyé à un client (module pur, testé par tests/clients.test.mjs).
//
// composerMessageClient(C, d) -> { sujet, html, texte, semaine, annee }
//   C : le moteur GT_CLI (js/cli-calcul.js), passé en paramètre pour rester utilisable par Deno et par node --test.
//   d : { client: { nom, config }, calcul, bases_prec, lundi, releve_le, cible: 'client' | 'test' | 'equipe',
//         variation (relative, ou null), destinataires (pour l'encadré de test) }
// Mêmes couleurs que l'outil et le PDF : GNR orange, FOD rouge, gazole jaune ; vert = hausse, rouge = baisse.
// Le message ne cite jamais un autre client : il ne contient que la grille de ce client.

const TEL = "05 61 70 03 27";
const MAIL = "appro@hympyr.fr";
const echapper = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const NOM_BASE = { PGNRD: "GNR", PGOD: "gazole routier", PFODD: "fioul domestique" };

export function composerMessageClient(C, d) {
  const { semaine, annee } = C.semaineIso(d.lundi);
  const nb = (x, dec = 2) => C.format(x, dec);
  const cible = d.cible || "client";
  const prefixe = cible === "test" ? "[TEST] " : cible === "equipe" ? "[À VÉRIFIER] " : "";
  const sujet = `${prefixe}Hympyr Energies · Vos tarifs semaine ${semaine} · ${d.client.nom}`;
  const dimanche = C.ajouterJours(d.lundi, 6);

  // barèmes utilisés par la grille, avec leur variation
  const utilisees = [...new Set(d.calcul.sections.flatMap((s) => s.colonnes.map((k) => k.base)))];
  const baremes = utilisees.map((b) => {
    const v = d.calcul.bases[b], avant = d.bases_prec ? d.bases_prec[b] : null;
    return { b, v, delta: v !== null && avant !== null && avant !== undefined ? C.arr(v - avant, 2) : null };
  });
  const varHtml = (x) => x === null ? "" : x === 0
    ? ` <span style="color:#5B636A">(inchangé)</span>`
    : ` <span style="color:${x > 0 ? "#13774A" : "#B42318"};font-weight:600">${x > 0 ? "▲" : "▼"} ${C.signe(x, 2)} €</span>`;

  const bandeau = cible === "test"
    ? `<p style="padding:10px 14px;background:#FFF4E0;border-radius:6px;color:#8A5A00;font-size:13px"><b>Envoi de test.</b> Ce message est celui que recevra ${echapper(d.client.nom)} (${(d.destinataires || []).map(echapper).join(", ") || "aucun destinataire client enregistré"}). Il n'est parti qu'à vous.</p>`
    : cible === "equipe"
      ? `<p style="padding:10px 14px;background:#FDECEC;border-radius:6px;color:#8A1C1C;font-size:13px"><b>Envoi au client bloqué, à vérifier.</b> Le barème GNR varie de ${nb(Math.abs((d.variation || 0) * 100), 1)} % en une semaine (seuil ${nb(C.VARIATION_MAX * 100, 0)} %). Si les prix ci-dessous sont justes, envoyez-les au client depuis l'outil (onglet Grilles clients, « Envoyer au client »).</p>`
      : "";

  const th = "padding:8px 12px;font-size:11px;letter-spacing:.06em;text-transform:uppercase;font-weight:600";
  const td = "padding:8px 12px;border-bottom:1px solid #E3E8E6";
  const tables = d.calcul.sections.map((s) => `
<div style="margin:20px 0 6px;font-weight:700;color:#073D27;font-size:15px">${echapper(s.titre)}${s.sous_titre ? ` <span style="font-weight:400;color:#5B636A;font-size:13px">· ${echapper(s.sous_titre)}</span>` : ""}</div>
<table style="border-collapse:collapse;width:100%;font-size:14px">
<tr style="background:#073D27;color:#fff"><th style="${th};text-align:left">Quantité livrée</th>${s.colonnes.map((k) => `<th style="${th};text-align:center">${echapper(k.libelle)}</th>`).join("")}</tr>
${s.lignes.map((l) => `<tr><td style="${td};font-weight:600;color:#073D27">${echapper(l.palier)}</td>${s.colonnes.map((k) => {
    const v = l.prix[k.id], c = C.COULEUR_PRODUIT[k.produit];
    return `<td style="${td};text-align:center">${v === null || v === undefined ? `<span style="color:#5B636A;font-size:12px">Sur demande</span>`
      : `<span style="display:inline-block;min-width:120px;padding:3px 12px;border-radius:100px;background:${c.fond};color:${c.texte};font-weight:700">${nb(v)} €</span>`}</td>`;
  }).join("")}</tr>`).join("\n")}
</table>`).join("\n");

  const mentions = (d.client.config.mentions || []).filter((m) => String(m).trim());
  const html = `<div style="font-family:Poppins,Arial,sans-serif;color:#1D2226;font-size:15px;line-height:1.6;max-width:680px">
${bandeau}
<p>Bonjour,</p>
<p>Voici vos tarifs de la <b>semaine ${semaine}</b> (du lundi ${C.dateFr(d.lundi)} au dimanche ${C.dateFr(dimanche)}), indexés sur le barème DIREM publié par le ministère le lundi ${C.dateFr(d.lundi)}.</p>
<p style="margin:0">${baremes.map((x) => `Barème DIREM ${NOM_BASE[x.b]} HT : <b>${x.v === null ? "—" : nb(x.v) + " € / m³"}</b>${varHtml(x.delta)}`).join("<br>")}</p>
<p style="color:#5B636A;font-size:13px;margin-top:4px">Prix en euros hors taxes par m³ (1 000 litres), livrés.</p>
${tables}
${mentions.length ? `<ul style="margin:18px 0;padding-left:18px;color:#1D2226;font-size:13.5px">${mentions.map((m) => `<li>${echapper(m)}</li>`).join("")}</ul>` : ""}
<p>Le détail est dans le PDF joint. Pour commander ou demander une cotation, répondez simplement à cet e-mail ou appelez le ${TEL}.</p>
<p>Bien cordialement,<br><b>L'équipe approvisionnement</b><br>Hympyr Energies · <a href="mailto:${MAIL}" style="color:#1F704F">${MAIL}</a> · ${TEL}</p>
<p style="color:#8A9096;font-size:11.5px;margin-top:22px">Vous recevez ce message chaque semaine en tant que contact de ${echapper(d.client.nom)} pour les tarifs Hympyr Energies. Pour ne plus le recevoir ou changer de destinataire, répondez à cet e-mail.
Source du barème : ministère de la Transition écologique (DGEC), prix moyens${d.releve_le ? ` du vendredi ${C.dateFr(d.releve_le)}` : ""}.</p>
</div>`;

  const texte = [
    `Vos tarifs semaine ${semaine} ${annee} (du ${C.dateFr(d.lundi)} au ${C.dateFr(dimanche)}) · ${d.client.nom}`,
    ...baremes.map((x) => `Barème DIREM ${NOM_BASE[x.b]} HT : ${x.v === null ? "—" : nb(x.v) + " €/m³"}`),
    ...d.calcul.sections.flatMap((s) => [s.titre, ...s.lignes.map((l) => `  ${l.palier} : ${s.colonnes.map((k) => `${k.libelle} ${l.prix[k.id] === null ? "sur demande" : nb(l.prix[k.id]) + " €"}`).join(" · ")}`)]),
    ...mentions,
    `${MAIL} · ${TEL}`,
  ].join("\n");
  return { sujet, html, texte, semaine, annee };
}
