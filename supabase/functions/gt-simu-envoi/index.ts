// Fonction Edge « gt-simu-envoi » : envoie au client, depuis contact@hympyr.fr (Microsoft 365), le devis PDF généré
// depuis le simulateur de prix de la grille tarifaire. Demandes de Quentin du 15/12/2026.
//
// Requête de la page : { devis_id, email, pdf } (pdf = le devis en base64, fabriqué par la page avec js/devis-pdf.js).
// - Réservé aux utilisateurs de l'outil grille_tarifaire (lecteur ou admin), vérifié par la base avec leur jeton (gt_role).
// - Le devis doit exister en base (gt_devis, SQL 58 : numéro, client, montants contrôlés à la création) et appartenir
//   à la personne (ou elle est admin). Les prix sont recalculés ici depuis la grille en base (js/calcul.js, figé au
//   commit indiqué et servi par jsDelivr) : si le prix du produit ne correspond plus au devis, rien ne part.
// - Corps de l'e-mail : js/devis.js (mail), sans prix au détail ; le PDF est joint.
// - Un seul destinataire externe. Le commercial (adresse @hympyr.fr) est en copie cachée et reçoit les réponses (replyTo).
// - Garde-fou : 20 envois par heure et par personne (compté dans gt_journal, action simu_envoi).
// Secrets : MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET (ceux de gt-envoi) ; facultatif GT_SIMU_EXPEDITEUR (contact@hympyr.fr).
// contact@ doit être dans le périmètre RBAC Exchange de l'application (voir README, « Envoi du simulateur »).

import "https://cdn.jsdelivr.net/gh/Hympyr-Energies/hym_grille_tarifaire@b771bde7e395684664eea6bc0126c8bf107c8a42/js/calcul.js";
import "https://cdn.jsdelivr.net/gh/Hympyr-Energies/hym_grille_tarifaire@c143808a77d32e17bddf5be61811bd30589ae360/js/devis.js";

// deno-lint-ignore no-explicit-any
const G = globalThis as any;
const C = G.GT_CALCUL, DV = G.GT_DEVIS;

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

async function envoyerMail(sujet: string, html: string, a: string, cci: string[], repondreA: string, pj: { nom: string; base64: string }): Promise<string> {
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
        attachments: [{ "@odata.type": "#microsoft.graph.fileAttachment", name: pj.nom, contentType: "application/pdf", contentBytes: pj.base64 }],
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
  const devisId = Number(corps.devis_id), email = String(corps.email ?? "").trim().toLowerCase(), pdf = String(corps.pdf ?? "");
  if (!MAIL_OK.test(email)) return [{ ok: false, message: "Adresse e-mail du client invalide." }, 400];
  if (!Number.isInteger(devisId) || devisId <= 0) return [{ ok: false, message: "Requête invalide." }, 400];
  if (!pdf.startsWith("JVBER") || pdf.length > 4_000_000 || !/^[A-Za-z0-9+/=]+$/.test(pdf)) return [{ ok: false, message: "PDF du devis invalide ou trop lourd." }, 400];

  // 3. garde-fou : nombre d'envois dans l'heure par cette personne
  const depuis = new Date(Date.now() - 3600e3).toISOString();
  const n = await rest(`/gt_journal?select=id&action=eq.simu_envoi&par=eq.${uid}&le=gte.${encodeURIComponent(depuis)}`, { headers: { Prefer: "count=exact", Range: "0-0" } });
  const total = n.ok ? Number((n.headers.get("content-range") ?? "").split("/")[1] ?? 0) : 0;
  if (total >= PAR_HEURE) return [{ ok: false, message: `Limite de ${PAR_HEURE} envois par heure atteinte : réessayez plus tard.` }, 429];

  // 4. le devis en base, à cette personne (ou admin)
  const rd = await rest(`/gt_devis?id=eq.${devisId}&select=*`);
  const d = rd.ok ? (await rd.json())[0] : null;
  if (!d) return [{ ok: false, message: "Devis introuvable : générez-le de nouveau (SQL 58 passé ?)." }, 404];
  if (d.par !== uid && r !== "admin") return [{ ok: false, message: "Ce devis a été établi par quelqu'un d'autre." }, 403];

  // 5. prix recalculés depuis la grille en base : le devis doit toujours correspondre
  const rg = await rest(`/gt_grilles?id=eq.${Number(d.grille_id)}&select=id,debut,fin,tva,lignes,paliers`);
  const g = rg.ok ? (await rg.json())[0] : null;
  if (!g) return [{ ok: false, message: "Grille du devis introuvable." }, 404];
  const sim = C.simuler(g, d.produit, d.litres, { urgence: d.urgence });
  const v = sim.variantes.find((x: { produit: string; mode: string }) => x.produit === d.variante && x.mode === "prix");
  if (!v || Math.abs(v.total_ttc - Number(d.montants?.base_ttc)) > 0.011) return [{ ok: false, message: "Le prix du devis ne correspond plus à la grille : générez un nouveau devis." }, 409];

  // 6. e-mail (js/devis.js) + PDF joint
  let signataire = "";
  try { const m = await rpcUtilisateur("portail_moi", jeton); const p = m.ok ? await m.json() : null; signataire = String((Array.isArray(p) ? p[0] : p)?.nom ?? ""); } catch { /* signature générique */ }
  const { sujet, html } = DV.mail({ numero: d.numero, client: d.client, montants: d.montants, fin: g.fin, litres: d.litres, produit_nom: v.nom }, { signataire, expediteur: ENV.expediteur });
  const interne = INTERNE.test(moi) ? moi : "";
  const err = await envoyerMail(sujet, html, email, interne ? [interne] : [], interne, { nom: DV.nomFichier(d.numero), base64: pdf });
  if (err) return [{ ok: false, message: err }, 502];

  await rest(`/gt_devis?id=eq.${d.id}`, { method: "PATCH", body: JSON.stringify({ envoye_le: new Date().toISOString(), envoye_a: email }) }).catch(() => null);
  await rest("/gt_journal", { method: "POST", body: JSON.stringify({ par: uid, par_email: moi, action: "simu_envoi",
    detail: { numero: d.numero, a: email, total_ttc: d.montants?.total_ttc ?? null } }) }).catch(() => null);
  return [{ ok: true, a: email, copie: interne, numero: d.numero }, 200];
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
