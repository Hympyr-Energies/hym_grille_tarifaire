// Fonction Edge « gt-spec-pdf » : PDF d'une grille spécifique, imprimé par Excel (Microsoft 365) à partir du
// fichier Excel du client rempli par l'outil. Décision de Quentin du 11/12/2026 : le PDF est un document commun
// prévu au contrat, sa forme doit être STRICTEMENT celle du fichier du client (mise en page, logo, zones jaunes,
// zone d'impression, en-têtes et pieds de page). On ne redessine donc rien : Excel en ligne convertit le fichier.
//
// Déroulé :
//   1. l'appelant doit avoir accès à l'outil grille tarifaire (RPC gt_peut_lire avec SON jeton) ;
//   2. jeton applicatif Microsoft 365 (mêmes secrets que gt-envoi) ;
//   3. dépôt du .xlsx dans un dossier temporaire du site SharePoint dédié (accès « Sites.Selected » limité à ce site) ;
//   4. GET …/content?format=pdf (Graph répond 302 vers une adresse pré-authentifiée de quelques minutes) ;
//   5. suppression du fichier temporaire, dans tous les cas ; renvoi du PDF à la page.
// Rien n'est conservé côté Microsoft (fichier supprimé) ni côté Supabase.
//
// Secrets : MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET (ceux de gt-envoi)
//           MS_SITE : site SharePoint dédié, sous la forme « hympyr.sharepoint.com:/sites/outils-grille »
//                     (ou l'identifiant Graph du site « hôte,guid,guid »)
//           GT_ALLOWED_ORIGIN facultatif (tests)
//
// Contrat : POST JSON { xlsx: base64 (2 Mo au plus), nom: "Grille.xlsx" }, en-tête Authorization: Bearer <session>
//   -> 200 application/pdf
//   -> 401 / 403 droits · 400 requête invalide · 503 { ok:false, message } conversion pas configurée · 502 refus Microsoft

const ORIGINE = "https://hympyr-energies.github.io";
const ORIGINES = new Set([ORIGINE, ...(Deno.env.get("GT_ALLOWED_ORIGIN") ?? "").split(",").map((o) => o.trim().replace(/\/$/, "")).filter(Boolean)]);
const XLSX_MAX = 2 * 1024 * 1024;
const DOSSIER = "conversions-temporaires";
const GRAPH = "https://graph.microsoft.com/v1.0";

const ENV = {
  url: (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/$/, ""),
  anon: Deno.env.get("SUPABASE_ANON_KEY") ?? "",
  msTenant: Deno.env.get("MS_TENANT_ID") ?? "",
  msClient: Deno.env.get("MS_CLIENT_ID") ?? "",
  msSecret: Deno.env.get("MS_CLIENT_SECRET") ?? "",
  site: (Deno.env.get("MS_SITE") ?? "").trim(),
};

const entetes = (req: Request, extra: Record<string, string> = {}) => {
  const o = req.headers.get("origin") ?? "";
  return {
    "Access-Control-Allow-Origin": ORIGINES.has(o) ? o : ORIGINE,
    "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Expose-Headers": "content-disposition",
    "Vary": "Origin",
    "Cache-Control": "no-store",
    ...extra,
  };
};

function depuisBase64(b: string): Uint8Array {
  const s = atob(b), u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return u;
}

class Erreur extends Error { statut: number; constructor(statut: number, message: string) { super(message); this.statut = statut; } }

async function jetonMicrosoft(): Promise<string> {
  const t = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(ENV.msTenant)}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: ENV.msClient, client_secret: ENV.msSecret, scope: "https://graph.microsoft.com/.default", grant_type: "client_credentials" }),
  });
  if (!t.ok) throw new Erreur(502, `Microsoft 365 refuse la connexion de l'application (${t.status}) : secret expiré ou identifiants faux.`);
  return (await t.json()).access_token;
}

// site dédié : « hôte:/sites/chemin » est résolu en identifiant Graph (mis en cache tant que la fonction vit)
let siteId = "";
async function site(jeton: string): Promise<string> {
  if (siteId) return siteId;
  if (/^[^:/]+,[0-9a-f-]{36},[0-9a-f-]{36}$/i.test(ENV.site)) return (siteId = ENV.site);
  const r = await fetch(`${GRAPH}/sites/${ENV.site}`, { headers: { Authorization: "Bearer " + jeton } });
  if (r.status === 403 || r.status === 401) throw new Erreur(502, "L'application n'a pas accès au site SharePoint dédié (permission Sites.Selected à accorder sur ce site).");
  if (!r.ok) throw new Erreur(502, `Site SharePoint introuvable (${r.status}) : vérifier le secret MS_SITE.`);
  return (siteId = (await r.json()).id);
}

Deno.serve(async (req) => {
  const json = (corps: unknown, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: entetes(req, { "Content-Type": "application/json" }) });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: entetes(req) });
  if (req.method !== "POST") return json({ ok: false, message: "Méthode non autorisée." }, 405);

  // 1. droits de l'appelant, vérifiés par la base avec son propre jeton
  const jeton = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!jeton) return json({ ok: false, message: "Connexion requise." }, 401);
  const d = await fetch(`${ENV.url}/rest/v1/rpc/gt_peut_lire`, {
    method: "POST", headers: { apikey: ENV.anon, Authorization: "Bearer " + jeton, "Content-Type": "application/json" }, body: "{}",
  });
  if (d.status === 401) return json({ ok: false, message: "Session expirée : rechargez la page." }, 401);
  if (!d.ok || (await d.json()) !== true) return json({ ok: false, message: "Accès à la grille tarifaire requis." }, 403);

  if (!ENV.msTenant || !ENV.msClient || !ENV.msSecret || !ENV.site) {
    return json({ ok: false, message: "PDF pas encore configuré : le site SharePoint de conversion n'est pas branché (secret MS_SITE)." }, 503);
  }

  // 2. fichier reçu
  let corps: { xlsx?: string; nom?: string };
  try { corps = await req.json(); } catch { return json({ ok: false, message: "Requête invalide." }, 400); }
  if (typeof corps.xlsx !== "string" || !corps.xlsx) return json({ ok: false, message: "Fichier Excel manquant." }, 400);
  let octets: Uint8Array;
  try { octets = depuisBase64(corps.xlsx); } catch { return json({ ok: false, message: "Fichier Excel illisible." }, 400); }
  if (octets.length > XLSX_MAX) return json({ ok: false, message: "Fichier Excel trop lourd (2 Mo au plus)." }, 400);
  // un .xlsx est un zip : signature PK
  if (octets[0] !== 0x50 || octets[1] !== 0x4b) return json({ ok: false, message: "Ce n'est pas un fichier Excel (.xlsx)." }, 400);
  const nomPdf = String(corps.nom ?? "grille.xlsx").replace(/[^\w.\- ]+/g, "_").replace(/\.xlsx$/i, "") + ".pdf";

  let itemId = "", ms = "", sid = "";
  try {
    ms = await jetonMicrosoft();
    sid = await site(ms);
    // 3. dépôt temporaire (nom aléatoire : deux conversions simultanées ne se gênent pas)
    const up = await fetch(`${GRAPH}/sites/${sid}/drive/root:/${DOSSIER}/${crypto.randomUUID()}.xlsx:/content`, {
      method: "PUT",
      headers: { Authorization: "Bearer " + ms, "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
      body: octets,
    });
    if (!up.ok) throw new Erreur(502, `Dépôt du fichier refusé par SharePoint (${up.status}) : ${(await up.text()).slice(0, 200)}`);
    itemId = (await up.json()).id;

    // 4. conversion par Excel en ligne : 302 vers une adresse pré-authentifiée
    const cv = await fetch(`${GRAPH}/sites/${sid}/drive/items/${itemId}/content?format=pdf`, { headers: { Authorization: "Bearer " + ms }, redirect: "manual" });
    let pdf: Response;
    if (cv.status === 302 || cv.status === 301) {
      const loc = cv.headers.get("location");
      if (!loc) throw new Erreur(502, "Conversion PDF : adresse de téléchargement absente.");
      pdf = await fetch(loc);
    } else pdf = cv;
    if (!pdf.ok) throw new Erreur(502, `Conversion PDF refusée par Microsoft 365 (${pdf.status}) : ${(await pdf.text()).slice(0, 200)}`);
    const sortie = new Uint8Array(await pdf.arrayBuffer());
    return new Response(sortie, { status: 200, headers: entetes(req, { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${nomPdf}"` }) });
  } catch (e) {
    const err = e instanceof Erreur ? e : new Erreur(502, "Conversion PDF impossible : Microsoft 365 ne répond pas.");
    return json({ ok: false, message: err.message }, err.statut);
  } finally {
    // 5. le fichier du client ne reste jamais sur SharePoint
    if (itemId) await fetch(`${GRAPH}/sites/${sid}/drive/items/${itemId}`, { method: "DELETE", headers: { Authorization: "Bearer " + ms } }).catch(() => {});
  }
});
