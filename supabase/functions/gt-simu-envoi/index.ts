// Fonction Edge « gt-simu-envoi » : envoie au client, depuis contact@hympyr.fr (Microsoft 365), le devis du simulateur
// de prix de la grille tarifaire. Demande de Quentin du 15/12/2026.
//
// Requête de la page : { grille_id, produit, litres, urgence, email }.
// - Réservé aux utilisateurs de l'outil grille_tarifaire (lecteur ou admin), vérifié par la base avec leur jeton (gt_role).
// - Les prix ne viennent JAMAIS de la page : la fonction relit la grille en base et refait la simulation avec le code
//   de la page (js/calcul.js et js/simu-mail.js), figé au commit indiqué et servi par jsDelivr. À remonter quand ils changent.
// - Un seul destinataire externe. Le commercial (adresse @hympyr.fr) est en copie cachée et reçoit les réponses (replyTo).
// - Garde-fou : 20 devis par heure et par personne (compté dans gt_journal).
// - Journal : gt_journal, action simu_envoi (SQL 57). Si le SQL 57 n'est pas encore passé, l'envoi part quand même.
// Secrets : MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET (ceux de gt-envoi) ; facultatif GT_SIMU_EXPEDITEUR (contact@hympyr.fr).
// contact@ doit être dans le périmètre RBAC Exchange de l'application (voir README, « Envoi du simulateur »).

import "https://cdn.jsdelivr.net/gh/Hympyr-Energies/hym_grille_tarifaire@b771bde7e395684664eea6bc0126c8bf107c8a42/js/calcul.js";
import "https://cdn.jsdelivr.net/gh/Hympyr-Energies/hym_grille_tarifaire@b771bde7e395684664eea6bc0126c8bf107c8a42/js/simu-mail.js";

// deno-lint-ignore no-explicit-any
const G = globalThis as any;
const C = G.GT_CALCUL, MAIL = G.GT_SIMU_MAIL;

const ORIGINE = "https://hympyr-energies.github.io";
const ORIGINES = new Set([ORIGINE, ...(Deno.env.get("GT_ALLOWED_ORIGIN") ?? "").split(",").map((o) => o.trim().replace(/\/$/, "")).filter(Boolean)]);
const ENV = {
  url: (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/$/, ""),
  anon: Deno.env.get("SUPABASE_ANON_KEY") ?? "",
  serveur: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
  msTenant: Deno.env.get("MS_TENANT_ID") ?? "",
  msClient: Deno.env.get("MS_CLIENT_ID") ?? "",
  msSecret: Deno.env.get("MS_CLIENT_SECRET") ?? "",
  expediteur: (Deno.env.get("GT_SIMU_EXPEDITEUR") ?? "contact@hympyr.fr").toLowerCase(),
};
const INTERNE = /^[^@\s,;]+@hympyr\.fr$/i;
const MAIL_OK = /^[^@\s,;<>"']+@[^@\s,;<>"']+\.[a-z]{2,}$/i;
const PAR_HEURE = 20;

const rest = (chemin: string, init: RequestInit = {}) =>
  fetch(`${ENV.url}/rest/v1${chemin}`, {
    ...init,
    headers: { apikey: ENV.serveur, Authorization: "Bearer " + ENV.serveur, "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
const rpcUtilisateur = (nom: string, jeton: string) =>
  fetch(`${ENV.url}/rest/v1/rpc/${nom}`, { method: "POST", headers: { apikey: ENV.anon, Authorization: "Bearer " + jeton, "Content-Type": "application/json" }, body: "{}" });

async function envoyerMail(sujet: string, html: string, a: string, cci: string[], repondreA: string): Promise<string> {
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
        toRecipients: [{ emailAddress: { address: a } }],
        bccRecipients: cci.map((address) => ({ emailAddress: { address } })),
        ...(repondreA ? { replyTo: [{ emailAddress: { address: repondreA } }] } : {}),
      },
      saveToSentItems: true,
    }),
  });
  if (r.status === 202) return "";
  if (r.status === 403 || r.status === 404) return `Microsoft 365 n'autorise pas encore l'envoi depuis ${ENV.expediteur} : un administrateur M365 doit ajouter cette boîte au périmètre de l'application (voir README).`;
  return `Microsoft 365 a refusé l'envoi (${r.status}) : ${(await r.text()).slice(0, 300)}`;
}

async function traiter(req: Request, corps: Record<string, unknown>): Promise<[Record<string, unknown>, number]> {
  // 1. un utilisateur de l'outil, vérifié par la base avec son propre jeton
  const jeton = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!jeton) return [{ ok: false, message: "Connexion requise." }, 401];
  const u = await fetch(`${ENV.url}/auth/v1/user`, { headers: { apikey: ENV.anon, Authorization: "Bearer " + jeton } });
  if (!u.ok) return [{ ok: false, message: "Session expirée : reconnectez-vous au portail." }, 401];
  const user = await u.json();
  const uid = String(user.id ?? ""), moi = String(user.email ?? "").toLowerCase();
  const role = await rpcUtilisateur("gt_role", jeton);
  const r = role.ok ? await role.json() : null;
  if (r !== "lecteur" && r !== "admin") return [{ ok: false, message: "Réservé aux utilisateurs de la grille tarifaire." }, 403];

  // 2. requête
  const grilleId = Number(corps.grille_id), litres = Number(corps.litres), produit = String(corps.produit ?? "");
  const email = String(corps.email ?? "").trim().toLowerCase(), urgence = corps.urgence === true;
  if (!MAIL_OK.test(email)) return [{ ok: false, message: "Adresse e-mail du client invalide." }, 400];
  if (!Number.isInteger(grilleId) || grilleId <= 0 || !Number.isInteger(litres) || litres <= 0 || litres > C.VOLUME_MAX_L || !C.SIMU_PRODUITS.some((p: { k: string }) => p.k === produit)) return [{ ok: false, message: "Requête invalide." }, 400];

  // 3. garde-fou : nombre de devis envoyés dans l'heure par cette personne
  const depuis = new Date(Date.now() - 3600e3).toISOString();
  const n = await rest(`/gt_journal?select=id&action=eq.simu_envoi&par=eq.${uid}&le=gte.${encodeURIComponent(depuis)}`, { headers: { Prefer: "count=exact", Range: "0-0" } });
  const total = n.ok ? Number((n.headers.get("content-range") ?? "").split("/")[1] ?? 0) : 0;
  if (total >= PAR_HEURE) return [{ ok: false, message: `Limite de ${PAR_HEURE} devis par heure atteinte : réessayez plus tard.` }, 429];

  // 4. prix relus en base et simulation refaite ici
  const rg = await rest(`/gt_grilles?id=eq.${grilleId}&select=id,debut,fin,tva,lignes,paliers`);
  const g = rg.ok ? (await rg.json())[0] : null;
  if (!g) return [{ ok: false, message: "Grille introuvable : rechargez la page." }, 404];
  const sim = C.simuler(g, produit, litres, { urgence });
  if (!sim.variantes.some((v: { mode: string }) => v.mode === "prix")) return [{ ok: false, message: "Aucun prix en grille pour cette demande : le décideur fixe le tarif." }, 400];

  // 5. signature : nom du collaborateur au portail, sinon l'équipe
  let signataire = "";
  try { const m = await rpcUtilisateur("portail_moi", jeton); const d = m.ok ? await m.json() : null; signataire = String((Array.isArray(d) ? d[0] : d)?.nom ?? ""); } catch { /* signature générique */ }
  const { sujet, html } = MAIL.composer(sim, { produit, fin: g.fin, tva: g.tva, signataire });
  const interne = INTERNE.test(moi) ? moi : "";
  const err = await envoyerMail(sujet, html, email, interne ? [interne] : [], interne);
  if (err) return [{ ok: false, message: err }, 502];

  await rest("/gt_journal", { method: "POST", body: JSON.stringify({ par: uid, par_email: moi, action: "simu_envoi",
    detail: { a: email, grille_id: g.id, produit, litres, urgence, prix: sim.variantes.map((v: { nom: string; total_ttc?: number }) => ({ nom: v.nom, total_ttc: v.total_ttc ?? null })) } }) }).catch(() => null);
  return [{ ok: true, a: email, copie: interne }, 200];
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
  try { const [rep, statut] = await traiter(req, corps); return json(rep, statut); }
  catch (e) { return json({ ok: false, message: "Erreur interne : " + String((e as Error).message ?? e).slice(0, 200) }, 500); }
});
