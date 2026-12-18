// Fonction Edge « gt-platts-mail » : relève la boîte dédiée cotation@hympyr.fr et enregistre le fichier Platt's du jour
// (CSV GO, FOD, MOGAS, €/$) envoyé par le fournisseur. Demande de Quentin du 18/12/2026.
//
// Appels :
//   - planifié (pg_cron, SQL 61b) : en-tête x-gt-cron = jeton du coffre (le même que gt-spec-envoi) ;
//   - à la main par un administrateur de l'outil (bouton « Vérifier les e-mails » de l'onglet Cotation) : { action: "relever" }.
// Chaque passage lit les e-mails reçus depuis 3 jours (tous dossiers), garde ceux du fournisseur (js/spec-platts-mail.js :
// expéditeur + objet « Information… »), lit la pièce CSV avec le parseur de l'import à la main (js/spec-platts.js) et
// enregistre une ligne par e-mail dans gt_platts_mails (SQL 61a). Un e-mail déjà enregistré n'est jamais relu.
// Rien n'est écrit dans une cotation : la page propose le fichier et l'administrateur valide (« Remplir la cotation »).
// Format inconnu ou pas de CSV : ligne enregistrée avec ce statut, jamais proposée, et e-mail d'alerte aux destinataires
// du Test (Réglages, gt_cli_reglages.essai_a), une fois par e-mail.
//
// Boîte lue (18/12, demande de la direction) : cotation@hympyr.fr, boîte partagée dédiée qui ne reçoit que les e-mails du
// fournisseur (règle de flux Exchange : copie depuis appro@), pour qu'un secret volé ne donne jamais accès à appro@.
// Droits Microsoft 365 : Mail.Read LIMITÉ À cotation@ (RBAC for Applications d'Exchange Online, réglé par l'administrateur
// M365), en plus du Mail.Send déjà utilisé pour appro@ (alertes). Aucune écriture dans la boîte (rien n'est déplacé ni marqué lu).
// Secrets : MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET (ceux de gt-spec-envoi) ; facultatifs GT_PLATTS_BOITE (cotation@hympyr.fr),
// GT_EXPEDITEUR (appro@hympyr.fr, envoi des alertes), GT_PLATTS_EXPEDITEURS (adresses du fournisseur, séparées par des virgules).
// Déploiement : supabase functions deploy gt-platts-mail --no-verify-jwt --project-ref cmvkijtlkzfwnzipgstc

import "./partage/spec-platts.js"; // copies de js/ (même contenu, vérifié par tests/spec.test.mjs)
import "./partage/spec-platts-mail.js";

// deno-lint-ignore no-explicit-any
const G = globalThis as any;
const PLATTS = G.GT_SPEC_PLATTS, PM = G.GT_SPEC_PLATTS_MAIL;

const ORIGINE = "https://hympyr-energies.github.io";
const ORIGINES = new Set([ORIGINE, ...(Deno.env.get("GT_ALLOWED_ORIGIN") ?? "").split(",").map((o) => o.trim().replace(/\/$/, "")).filter(Boolean)]);
const ENV = {
  url: (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/$/, ""),
  anon: Deno.env.get("SUPABASE_ANON_KEY") ?? "",
  serveur: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
  msTenant: Deno.env.get("MS_TENANT_ID") ?? "",
  msClient: Deno.env.get("MS_CLIENT_ID") ?? "",
  msSecret: Deno.env.get("MS_CLIENT_SECRET") ?? "",
  boite: (Deno.env.get("GT_PLATTS_BOITE") ?? "cotation@hympyr.fr").toLowerCase(),
  envoi: (Deno.env.get("GT_EXPEDITEUR") ?? "appro@hympyr.fr").toLowerCase(),
  fournisseurs: (Deno.env.get("GT_PLATTS_EXPEDITEURS") ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean),
};
const INTERNE = /^[^@\s,;]+@hympyr\.fr$/i;
const ESSAI_DEFAUT = ["quentin.d@hympyr.fr", "andrea.d@hympyr.fr"];
const JOURS = 3;
const GRAPH = "https://graph.microsoft.com/v1.0";

const rest = (chemin: string, init: RequestInit = {}) =>
  fetch(`${ENV.url}/rest/v1${chemin}`, {
    ...init,
    headers: { apikey: ENV.serveur, Authorization: "Bearer " + ENV.serveur, "Content-Type": "application/json", ...(init.headers ?? {}) },
  });

class ErreurM365 extends Error {}

async function jetonGraph(): Promise<string> {
  if (!ENV.msTenant || !ENV.msClient || !ENV.msSecret) throw new ErreurM365("Secrets Microsoft 365 absents (MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET).");
  const t = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(ENV.msTenant)}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: ENV.msClient, client_secret: ENV.msSecret, scope: "https://graph.microsoft.com/.default", grant_type: "client_credentials" }),
  });
  if (!t.ok) throw new ErreurM365(`Microsoft 365 refuse la connexion de l'application (${t.status}) : secret expiré ou identifiants faux.`);
  return (await t.json()).access_token;
}

async function graph(jeton: string, chemin: string) {
  const r = await fetch(GRAPH + chemin, { headers: { Authorization: "Bearer " + jeton, Prefer: 'outlook.body-content-type="text"' } });
  if (r.status === 403 || r.status === 401) throw new ErreurM365(`Lecture de la boîte ${ENV.boite} refusée (${r.status}) : le droit Mail.Read sur cette boîte n'est pas (encore) accordé à l'application.`);
  if (!r.ok) throw new ErreurM365(`Microsoft 365 : erreur ${r.status} en lisant la boîte (${(await r.text()).slice(0, 200)}).`);
  return r.json();
}

async function alerter(jeton: string, ligne: Record<string, unknown>) {
  const rg = await rest("/gt_cli_reglages?id=eq.1&select=essai_a");
  const x = rg.ok ? (await rg.json())[0] ?? {} : {};
  let a = [...new Set((Array.isArray(x.essai_a) ? x.essai_a : []).map((m: unknown) => String(m).trim().toLowerCase()))].filter((m) => INTERNE.test(m));
  if (!a.length) a = ESSAI_DEFAUT;
  const esc = (t: unknown) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
  const heure = new Date(String(ligne.recu_le)).toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" });
  const html = `<p>Bonjour,</p><p>L'e-mail Platt's reçu à ${heure} sur ${esc(ENV.boite)} (de ${esc(ligne.expediteur)}, objet « ${esc(ligne.objet)} ») n'a pas pu être lu automatiquement :</p>
<ul>${((ligne.alertes as string[]) ?? []).map((t) => `<li>${esc(t)}</li>`).join("")}</ul>
<p>Aucune valeur n'a été proposée dans l'outil. Importez le fichier à la main dans Grilles spécifiques › Cotation (bouton « Importer le fichier Platt's ») après l'avoir vérifié.</p>
<p>Message automatique de l'outil Grille tarifaire.</p>`;
  await fetch(`${GRAPH}/users/${encodeURIComponent(ENV.envoi)}/sendMail`, {
    method: "POST",
    headers: { Authorization: "Bearer " + jeton, "Content-Type": "application/json" },
    body: JSON.stringify({ message: { subject: "[Platt's] Fichier du jour non reconnu", body: { contentType: "HTML", content: html }, toRecipients: a.map((address) => ({ emailAddress: { address } })) }, saveToSentItems: false }),
  }).catch((e) => console.error("alerte non envoyée", e));
}

type Bilan = { ok: boolean; message: string; lus: number; nouveaux: number; statuts: Record<string, number> };

async function relever(): Promise<Bilan> {
  const jeton = await jetonGraph();
  const depuis = new Date(Date.now() - JOURS * 86400000).toISOString();
  const q = new URLSearchParams({
    $filter: `receivedDateTime ge ${depuis}`,
    $orderby: "receivedDateTime desc",
    $select: "id,internetMessageId,subject,from,receivedDateTime,hasAttachments",
    $top: "100",
  });
  const liste = await graph(jeton, `/users/${encodeURIComponent(ENV.boite)}/messages?${q}`);
  const candidats = (liste.value ?? []).filter((m: Record<string, any>) =>
    PM.estPlatts({ expediteur: m.from?.emailAddress?.address, objet: m.subject }, ENV.fournisseurs));
  const bilan: Bilan = { ok: true, message: "", lus: candidats.length, nouveaux: 0, statuts: {} };
  if (!candidats.length) { bilan.message = "Aucun e-mail Platt's reçu ces 3 derniers jours."; return bilan; }

  // e-mails déjà enregistrés (identifiant Internet du message, stable même si le message change de dossier)
  const deja = await rest(`/gt_platts_mails?recu_le=gte.${encodeURIComponent(depuis)}&select=message_id`);
  if (!deja.ok) throw new Error("Table gt_platts_mails absente : passez le SQL 61a.");
  const connus = new Set(((await deja.json()) as { message_id: string }[]).map((x) => x.message_id));

  for (const m of candidats.reverse()) { // du plus ancien au plus récent
    const mid = String(m.internetMessageId || m.id);
    if (connus.has(mid)) continue;
    const pj = m.hasAttachments ? await graph(jeton, `/users/${encodeURIComponent(ENV.boite)}/messages/${encodeURIComponent(m.id)}/attachments`) : { value: [] };
    const pieces = (pj.value ?? []).filter((p: Record<string, any>) => p["@odata.type"] === "#microsoft.graph.fileAttachment")
      .map((p: Record<string, any>) => ({ nom: p.name, taille: p.size, contenu: p.contentBytes }));
    const piece = PM.choisirPiece(pieces);
    let lu = null;
    if (piece?.contenu) {
      try { lu = PLATTS.lire(Uint8Array.from(atob(piece.contenu), (c) => c.charCodeAt(0))); }
      catch (e) { console.error(e); lu = { valeurs: {}, alertes: ["Fichier illisible."] }; }
    }
    const st = PM.statut(lu);
    const ligne = {
      message_id: mid, recu_le: m.receivedDateTime, jour: PM.jourParis(m.receivedDateTime),
      expediteur: String(m.from?.emailAddress?.address ?? "").toLowerCase(), objet: String(m.subject ?? "").slice(0, 300),
      piece_nom: piece?.nom ?? null, valeurs: lu?.valeurs ?? {}, date_fichier: lu?.date ?? null,
      alertes: st.alertes, statut: st.statut,
    };
    const ins = await rest("/gt_platts_mails?on_conflict=message_id", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=representation" }, body: JSON.stringify(ligne) });
    if (!ins.ok) throw new Error(`Enregistrement refusé par la base (${ins.status}) : ${(await ins.text()).slice(0, 200)}`);
    const cree = (await ins.json()) as unknown[];
    if (!cree.length) continue; // un autre passage l'a enregistré entre-temps
    bilan.nouveaux++;
    bilan.statuts[st.statut] = (bilan.statuts[st.statut] ?? 0) + 1;
    if (st.statut !== "recu") await alerter(jeton, ligne);
  }
  bilan.message = bilan.nouveaux ? `${bilan.nouveaux} nouvel(s) e-mail(s) Platt's enregistré(s).` : "Rien de nouveau : les e-mails Platt's reçus sont déjà enregistrés.";
  return bilan;
}

async function estAdmin(req: Request): Promise<string> {
  const jeton = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!jeton) return "Connexion requise.";
  const u = await fetch(`${ENV.url}/auth/v1/user`, { headers: { apikey: ENV.anon, Authorization: "Bearer " + jeton } });
  if (!u.ok) return "Session expirée : reconnectez-vous au portail.";
  const adm = await fetch(`${ENV.url}/rest/v1/rpc/gt_est_admin`, { method: "POST", headers: { apikey: ENV.anon, Authorization: "Bearer " + jeton, "Content-Type": "application/json" }, body: "{}" });
  return adm.ok && (await adm.json()) === true ? "" : "Réservé aux administrateurs de la grille tarifaire.";
}

Deno.serve(async (req) => {
  const o = req.headers.get("origin") ?? "";
  const cors = { "Access-Control-Allow-Origin": ORIGINES.has(o) ? o : ORIGINE, "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" };
  const json = (corps: unknown, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: { ...cors, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ ok: false, message: "Méthode non autorisée." }, 405);
  if (!ENV.url || !ENV.serveur || !ENV.anon) return json({ ok: false, message: "Fonction mal configurée." }, 500);

  const cron = req.headers.get("x-gt-cron");
  if (cron) {
    const v = await rest("/rpc/gt_tp_alerte_jeton_valide", { method: "POST", body: JSON.stringify({ p_jeton: cron }) });
    if (!v.ok || (await v.json()) !== true) return json({ ok: false, message: "Appel non autorisé." }, 401);
  } else {
    const refus = await estAdmin(req);
    if (refus) return json({ ok: false, message: refus }, refus.startsWith("Réservé") ? 403 : 401);
  }
  try {
    return json(await relever());
  } catch (e) {
    console.error(e);
    return json({ ok: false, message: e instanceof Error ? e.message : String(e) }, e instanceof ErreurM365 ? 502 : 500);
  }
});
