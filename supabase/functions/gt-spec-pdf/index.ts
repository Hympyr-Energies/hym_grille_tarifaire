// Fonction Edge « gt-spec-pdf » : PDF d'une grille spécifique pour le bouton « PDF » de la page, imprimé par Excel
// en ligne à partir du fichier Excel du client rempli par l'outil (voir ../gt-spec-envoi/partage/pdf-m365.ts).
// Décision de Quentin du 11/12/2026 : document contractuel, forme STRICTEMENT identique au fichier du client.
// Contrat : POST JSON { xlsx: base64 (2 Mo au plus), nom: "Grille.xlsx" }, en-tête Authorization: Bearer <session>
//   -> 200 application/pdf · 401 / 403 droits · 400 requête invalide · 503 pas configuré · 502 refus Microsoft
// Secrets : MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET, MS_SITE ; GT_ALLOWED_ORIGIN facultatif (tests).

import { convertirPdf, ErreurPdf } from "../gt-spec-envoi/partage/pdf-m365.ts";

const ORIGINE = "https://hympyr-energies.github.io";
const ORIGINES = new Set([ORIGINE, ...(Deno.env.get("GT_ALLOWED_ORIGIN") ?? "").split(",").map((o) => o.trim().replace(/\/$/, "")).filter(Boolean)]);
const URL_SB = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/$/, "");
const ANON = Deno.env.get("SUPABASE_ANON_KEY") ?? "";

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

Deno.serve(async (req) => {
  const json = (corps: unknown, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: entetes(req, { "Content-Type": "application/json; charset=utf-8" }) });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: entetes(req) });
  if (req.method !== "POST") return json({ ok: false, message: "Méthode non autorisée." }, 405);

  // droits de l'appelant, vérifiés par la base avec son propre jeton
  const jeton = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!jeton) return json({ ok: false, message: "Connexion requise." }, 401);
  const d = await fetch(`${URL_SB}/rest/v1/rpc/gt_peut_lire`, {
    method: "POST", headers: { apikey: ANON, Authorization: "Bearer " + jeton, "Content-Type": "application/json" }, body: "{}",
  });
  if (d.status === 401) return json({ ok: false, message: "Session expirée : rechargez la page." }, 401);
  if (!d.ok || (await d.json()) !== true) return json({ ok: false, message: "Accès à la grille tarifaire requis." }, 403);

  let corps: { xlsx?: string; nom?: string };
  try { corps = await req.json(); } catch { return json({ ok: false, message: "Requête invalide." }, 400); }
  if (typeof corps.xlsx !== "string" || !corps.xlsx) return json({ ok: false, message: "Fichier Excel manquant." }, 400);
  let octets: Uint8Array;
  try { octets = depuisBase64(corps.xlsx); } catch { return json({ ok: false, message: "Fichier Excel illisible." }, 400); }
  const nomPdf = String(corps.nom ?? "grille.xlsx").replace(/[^\w.\- ]+/g, "_").replace(/\.xlsx$/i, "").slice(0, 120) + ".pdf";
  try {
    const pdf = await convertirPdf(octets);
    return new Response(pdf, { status: 200, headers: entetes(req, { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${nomPdf}"` }) });
  } catch (e) {
    const err = e instanceof ErreurPdf ? e : new ErreurPdf(502, "Conversion PDF impossible.");
    return json({ ok: false, message: err.message }, err.statut);
  }
});
