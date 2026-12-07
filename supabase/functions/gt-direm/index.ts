// Fonction Edge « gt-direm » : récupère le dernier barème DIREM (prix moyens hebdomadaires TTC du gazole,
// du GNR et du fioul domestique) publié par le ministère de la Transition écologique.
//
// Pourquoi une fonction Edge : le site du ministère n'autorise pas la lecture directe depuis une autre page web
// (CORS), et le fichier est un classeur Excel. La fonction le télécharge, le lit et renvoie trois prix.
// Elle n'écrit rien : la page pré-remplit le formulaire « Nouvelle semaine », l'administrateur vérifie et enregistre.
// Si la lecture échoue (site indisponible, disposition du fichier changée), la page passe en saisie manuelle.
//
// Source : https://www.ecologie.gouv.fr/politiques-publiques/prix-produits-petroliers
//   fichier « Prix HTT et TTC depuis janvier 2020 » (xlsx), mis à jour chaque lundi avec les prix du vendredi.
//   Licence Ouverte Etalab 2.0 : réutilisation libre, mention de la source (faite dans l'outil et le PDF).
//
// Contrat (GET ou POST, en-tête Authorization: Bearer <jeton de session du portail>) :
//   -> 200 { ok: true, releve_le, lundi, ttc: { gazole, gnr, fod } (€/l), htt | null, precedent, colonnes, fichier, lu_le }
//   -> 200 { ok: false, raison, diagnostic? }   lecture impossible : saisie manuelle
//   -> 401 session absente ou expirée · 403 pas d'accès à l'outil grille tarifaire
// Secrets : aucun. SUPABASE_URL et SUPABASE_ANON_KEY sont fournies par l'environnement.
// Facultatif : GT_DIREM_URL (adresse du fichier si le ministère la change et que la page ne la donne plus),
//              GT_ALLOWED_ORIGIN (origines supplémentaires, tests).

import { recupererBareme } from "./bareme.ts";

const ORIGINE = "https://hympyr-energies.github.io";
const ORIGINES = new Set([ORIGINE, ...(Deno.env.get("GT_ALLOWED_ORIGIN") ?? "").split(",").map((o) => o.trim().replace(/\/$/, "")).filter(Boolean)]);
const CACHE_MS = 30 * 60 * 1000;     // le fichier change une fois par semaine : une lecture par demi-heure suffit

const ENV = { url: (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/$/, ""), anon: Deno.env.get("SUPABASE_ANON_KEY") ?? "" };
let cache: { le: number; reponse: Record<string, unknown> } | null = null;

const entetes = (req: Request) => {
  const o = req.headers.get("origin") ?? "";
  return {
    "Access-Control-Allow-Origin": ORIGINES.has(o) ? o : ORIGINE,
    "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Vary": "Origin",
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
  };
};

Deno.serve(async (req) => {
  const h = entetes(req);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
  if (req.method !== "GET" && req.method !== "POST") return new Response(JSON.stringify({ ok: false, raison: "Méthode non autorisée." }), { status: 405, headers: h });

  // Droits : la base répond avec le jeton de l'utilisateur (lecteur ou admin de l'outil grille tarifaire)
  const jeton = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jeton) return new Response(JSON.stringify({ ok: false, raison: "Session absente : reconnectez-vous au portail." }), { status: 401, headers: h });
  const d = await fetch(`${ENV.url}/rest/v1/rpc/gt_peut_lire`, {
    method: "POST", headers: { apikey: ENV.anon, Authorization: "Bearer " + jeton, "Content-Type": "application/json" }, body: "{}",
  });
  if (d.status === 401) return new Response(JSON.stringify({ ok: false, raison: "Session expirée : rechargez la page." }), { status: 401, headers: h });
  if (!d.ok || (await d.json()) !== true) return new Response(JSON.stringify({ ok: false, raison: "Accès à la grille tarifaire requis." }), { status: 403, headers: h });

  const forcer = new URL(req.url).searchParams.get("rafraichir") === "1";
  if (!forcer && cache && Date.now() - cache.le < CACHE_MS) return new Response(JSON.stringify(cache.reponse), { headers: h });
  const rep = await recupererBareme();
  if (rep.ok) cache = { le: Date.now(), reponse: rep };
  return new Response(JSON.stringify(rep), { headers: h });
});
