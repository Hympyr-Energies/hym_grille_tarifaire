// Fonction Edge « gt-spec-envoi » : envoie à un client sa cotation de grille spécifique (Département du Tarn,
// cadre 20MC0353AOO, Colas…), depuis appro@hympyr.fr par Microsoft 365. Demande de Quentin du 11/12/2026.
//
// Envoi toujours déclenché à la main par un administrateur de l'outil (les prix sont saisis à la main) :
//   { cotation_id, action: "client" } -> À = destinataires de la grille, Cci = copies internes (@hympyr.fr), jamais visibles ;
//   { cotation_id, action: "essai" }  -> le même e-mail, objet « [ESSAI] », seulement aux destinataires du Test
//                                       (Réglages, gt_cli_reglages.essai_a ; défaut quentin.d@ et andrea.d@).
//   Une cotation déjà envoyée au client ne repart que si la page envoie renvoi: true (confirmation de l'administrateur).
// Pièces jointes : fabriquées par la page (le fichier Excel du client rempli, js/spec-xlsx.js, et le CSV), au choix
// de la grille (gt_spec.formats). PDF (11/12, Quentin) : impression de ce même Excel par Excel en ligne, faite ICI
// (partage/pdf-m365.ts) : la page envoie l'Excel rempli dans pdf_source, jamais un PDF.
// Le document contractuel est l'Excel du client : l'e-mail ne recopie aucun prix.
// Les destinataires, les copies et le texte sont relus ICI en base : la page ne choisit jamais à qui écrire.
// Journal : gt_spec_envois (SQL 51) + historique gt_journal (action spec_envoi).
// Secrets : MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET (ceux de gt-envoi), MS_SITE (site SharePoint de conversion PDF) ;
// facultatif GT_EXPEDITEUR (appro@hympyr.fr).

import "./partage/spec-mail.js"; // copie de js/spec-mail.js (même contenu, vérifié par tests/spec.test.mjs)
import { convertirPdf, ErreurPdf } from "./partage/pdf-m365.ts";

// deno-lint-ignore no-explicit-any
const MAILS = (globalThis as any).GT_SPEC_MAIL;

const ORIGINE = "https://hympyr-energies.github.io";
const ORIGINES = new Set([ORIGINE, ...(Deno.env.get("GT_ALLOWED_ORIGIN") ?? "").split(",").map((o) => o.trim().replace(/\/$/, "")).filter(Boolean)]);
const ENV = {
  url: (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/$/, ""),
  anon: Deno.env.get("SUPABASE_ANON_KEY") ?? "",
  serveur: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
  msTenant: Deno.env.get("MS_TENANT_ID") ?? "",
  msClient: Deno.env.get("MS_CLIENT_ID") ?? "",
  msSecret: Deno.env.get("MS_CLIENT_SECRET") ?? "",
  expediteur: (Deno.env.get("GT_EXPEDITEUR") ?? "appro@hympyr.fr").toLowerCase(),
};
const INTERNE = /^[^@\s,;]+@hympyr\.fr$/i;
const MAIL_OK = /^[^@\s,;<>"']+@[^@\s,;<>"']+\.[a-z]{2,}$/i;
const ESSAI_DEFAUT = ["quentin.d@hympyr.fr", "andrea.d@hympyr.fr"];
const PIECES_MAX = 3 * 1024 * 1024; // Graph : 3 Mo de pièces jointes au plus en envoi direct
const TYPES: Record<string, { ext: string; type: string }> = {
  pdf: { ext: ".pdf", type: "application/pdf" },
  xlsx: { ext: ".xlsx", type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
  csv: { ext: ".csv", type: "text/csv" },
};

type Piece = { format: string; nom: string; base64: string };

const rest = (chemin: string, init: RequestInit = {}) =>
  fetch(`${ENV.url}/rest/v1${chemin}`, {
    ...init,
    headers: { apikey: ENV.serveur, Authorization: "Bearer " + ENV.serveur, "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
const propres = (l: unknown) => [...new Set((Array.isArray(l) ? l : []).map((m) => String(m).trim().toLowerCase()).filter(Boolean))];

async function envoyerMail(sujet: string, html: string, a: string[], cci: string[], pieces: Piece[]): Promise<string> {
  if (!ENV.msTenant || !ENV.msClient || !ENV.msSecret) return "Secrets Microsoft 365 absents (MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET).";
  const t = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(ENV.msTenant)}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: ENV.msClient, client_secret: ENV.msSecret, scope: "https://graph.microsoft.com/.default", grant_type: "client_credentials" }),
  });
  if (!t.ok) return `Microsoft 365 refuse la connexion de l'application (${t.status}) : secret expiré ou identifiants faux.`;
  const { access_token } = await t.json();
  const r = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(ENV.expediteur)}/sendMail`, {
    method: "POST",
    headers: { Authorization: "Bearer " + access_token, "Content-Type": "application/json" },
    body: JSON.stringify({
      message: {
        subject: sujet,
        body: { contentType: "HTML", content: html },
        toRecipients: a.map((address) => ({ emailAddress: { address } })),
        // collaborateurs Hympyr toujours en copie cachée : le client ne voit jamais les adresses internes
        bccRecipients: cci.map((address) => ({ emailAddress: { address } })),
        attachments: pieces.map((p) => ({ "@odata.type": "#microsoft.graph.fileAttachment", name: p.nom, contentType: TYPES[p.format].type, contentBytes: p.base64 })),
      },
      saveToSentItems: true,
    }),
  });
  if (r.status === 202) return "";
  return `Microsoft 365 a refusé l'envoi (${r.status}) : ${(await r.text()).slice(0, 300)}`;
}

async function traiter(req: Request, corps: Record<string, unknown>): Promise<[Record<string, unknown>, number]> {
  // 1. un administrateur de l'outil, vérifié par la base avec son propre jeton
  const jeton = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!jeton) return [{ ok: false, message: "Connexion requise." }, 401];
  const u = await fetch(`${ENV.url}/auth/v1/user`, { headers: { apikey: ENV.anon, Authorization: "Bearer " + jeton } });
  if (!u.ok) return [{ ok: false, message: "Session expirée : reconnectez-vous au portail." }, 401];
  const user = await u.json();
  const email = String(user.email ?? "").toLowerCase();
  const adm = await fetch(`${ENV.url}/rest/v1/rpc/gt_est_admin`, { method: "POST", headers: { apikey: ENV.anon, Authorization: "Bearer " + jeton, "Content-Type": "application/json" }, body: "{}" });
  if (!adm.ok || (await adm.json()) !== true) return [{ ok: false, message: "Réservé aux administrateurs de la grille tarifaire." }, 403];

  // 2. requête
  const id = Number(corps.cotation_id), action = corps.action;
  if (!Number.isInteger(id) || id <= 0 || (action !== "client" && action !== "essai")) return [{ ok: false, message: "Requête invalide." }, 400];
  const rc = await rest(`/gt_spec_cotations?id=eq.${id}&select=id,spec_id,jour,saisie`);
  const cot = rc.ok ? (await rc.json())[0] : null;
  if (!cot) return [{ ok: false, message: "Cotation introuvable : enregistrez-la avant de l'envoyer." }, 404];
  const rs = await rest(`/gt_spec?id=eq.${cot.spec_id}&select=id,nom,modele,config,destinataires,copies,formats`);
  const g = rs.ok ? (await rs.json())[0] : null;
  if (!g) return [{ ok: false, message: "Grille introuvable." }, 404];
  const formats = (Array.isArray(g.formats) ? g.formats : ["xlsx"]).filter((f: string) => f in TYPES);

  // pièces jointes : exactement les formats choisis pour la grille, fichiers valides
  const pieces = (Array.isArray(corps.pieces) ? corps.pieces : []) as Piece[];
  const vus = new Set<string>();
  let total = 0;
  for (const p of pieces) {
    if (!p || !(p.format in TYPES) || p.format === "pdf" || !formats.includes(p.format) || vus.has(p.format) || typeof p.base64 !== "string" || typeof p.nom !== "string") return [{ ok: false, message: "Pièce jointe invalide." }, 400];
    vus.add(p.format);
    p.nom = p.nom.replace(/[^\w.\- ]+/g, "_").replace(/\.(xlsx|csv)$/i, "").slice(0, 120) + TYPES[p.format].ext;
    let debut = "";
    try { debut = atob(p.base64.slice(0, 8)); } catch { return [{ ok: false, message: "Pièce jointe illisible." }, 400]; }
    if (p.format === "xlsx" && !debut.startsWith("PK")) return [{ ok: false, message: "Le fichier Excel joint est invalide." }, 400];
    total += Math.floor(p.base64.length * 3 / 4);
  }
  // PDF : impression de l'Excel du client rempli (pdf_source), par Excel en ligne
  if (formats.includes("pdf")) {
    const src = typeof corps.pdf_source === "string" ? corps.pdf_source : "";
    if (!src) return [{ ok: false, message: "Il manque le fichier Excel à imprimer en PDF." }, 400];
    let octets: Uint8Array;
    try { const b = atob(src); octets = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) octets[i] = b.charCodeAt(i); }
    catch { return [{ ok: false, message: "Fichier Excel illisible." }, 400]; }
    let pdf: Uint8Array;
    try { pdf = await convertirPdf(octets); }
    catch (e) { const x = e instanceof ErreurPdf ? e : new ErreurPdf(502, "Conversion PDF impossible."); return [{ ok: false, message: x.message + " L'e-mail n'est pas parti." }, x.statut]; }
    let b64 = "";
    for (let i = 0; i < pdf.length; i += 0x8000) b64 += String.fromCharCode(...pdf.subarray(i, i + 0x8000));
    const base = (pieces.find((p) => p.format === "xlsx")?.nom ?? String(corps.pdf_nom ?? g.nom)).replace(/[^\w.\- ]+/g, "_").replace(/\.(xlsx|csv|pdf)$/i, "").slice(0, 120);
    pieces.unshift({ format: "pdf", nom: base + ".pdf", base64: btoa(b64) });
    vus.add("pdf");
    total += pdf.length;
  }
  if (formats.some((f: string) => !vus.has(f))) return [{ ok: false, message: "Il manque une pièce jointe (formats choisis pour la grille)." }, 400];
  if (total > PIECES_MAX) return [{ ok: false, message: "Pièces jointes trop lourdes (3 Mo au plus)." }, 400];

  // 3. destinataires relus en base
  let a: string[], cci: string[] = [];
  if (action === "essai") {
    const rg = await rest("/gt_cli_reglages?id=eq.1&select=essai_a");
    const x = rg.ok ? (await rg.json())[0] ?? {} : {};
    a = propres(x.essai_a).filter((m) => INTERNE.test(m));
    if (!a.length) a = ESSAI_DEFAUT;
  } else {
    a = propres(g.destinataires).filter((m) => MAIL_OK.test(m));
    if (!a.length) return [{ ok: false, message: "Aucun destinataire enregistré pour cette grille (Paramètres › Envoi et fichiers)." }, 400];
    cci = propres(g.copies).filter((m) => INTERNE.test(m) && !a.includes(m));
    if (corps.renvoi !== true) {
      const deja = await rest(`/gt_spec_envois?cotation_id=eq.${id}&cible=eq.client&statut=eq.envoye&select=id,cree_le&limit=1`);
      const l = deja.ok ? await deja.json() : [];
      if (l.length) return [{ ok: false, statut: "deja_envoye", message: "Cette cotation est déjà partie chez le client.", le: l[0].cree_le }, 409];
    }
  }

  // 4. journal, e-mail, résultat
  const m = MAILS.composer({ grille: g, cotation: cot, formats, cible: action, essai_a: a });
  const ins = await rest("/gt_spec_envois", {
    method: "POST", headers: { Prefer: "return=representation" },
    body: JSON.stringify({ spec_id: g.id, cotation_id: id, jour: cot.jour, cible: action, destinataires: a, copies: cci, pieces: pieces.map((p) => p.nom), sujet: m.sujet, par_email: email }),
  });
  if (!ins.ok) return [{ ok: false, message: "Journal des envois absent : exécuter le script SQL 51." }, 500];
  const ligne = (await ins.json())[0];
  let erreur = "";
  try { erreur = await envoyerMail(m.sujet, m.html, a, cci, pieces); }
  catch (x) { erreur = "Microsoft 365 ne répond pas : " + String((x as Error).message ?? x).slice(0, 200); }
  await rest(`/gt_spec_envois?id=eq.${ligne.id}`, { method: "PATCH", body: JSON.stringify({ statut: erreur ? "echec" : "envoye", message: erreur || null, traite_le: new Date().toISOString() }) });
  if (!erreur && action === "client") {
    await rest("/gt_journal", { method: "POST", body: JSON.stringify({ par: user.id ?? null, par_email: email, action: "spec_envoi",
      detail: { spec_id: g.id, nom: g.nom, cotation_id: id, jour: cot.jour, a, copies: cci.length, pieces: pieces.map((p) => p.nom) } }) });
  }
  if (erreur) return [{ ok: false, statut: "echec", message: erreur }, 502];
  return [{ ok: true, statut: "envoye", a, cci: cci.length, sujet: m.sujet }, 200];
}

Deno.serve(async (req) => {
  const o = req.headers.get("origin") ?? "";
  const cors = { "Access-Control-Allow-Origin": ORIGINES.has(o) ? o : ORIGINE, "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" };
  const json = (corps: unknown, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: { ...cors, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ ok: false, message: "Méthode non autorisée." }, 405);
  if (!ENV.url || !ENV.serveur || !ENV.anon) return json({ ok: false, message: "Fonction mal configurée." }, 500);
  let corps: Record<string, unknown> = {};
  try { corps = await req.json(); } catch { return json({ ok: false, message: "Requête invalide." }, 400); }
  const [rep, statut] = await traiter(req, corps);
  return json(rep, statut);
});
