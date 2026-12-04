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

import * as XLSX from "https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs";
import { analyser } from "./analyse.mjs";

const ORIGINE = "https://hympyr-energies.github.io";
const ORIGINES = new Set([ORIGINE, ...(Deno.env.get("GT_ALLOWED_ORIGIN") ?? "").split(",").map((o) => o.trim().replace(/\/$/, "")).filter(Boolean)]);
const PAGE = "https://www.ecologie.gouv.fr/politiques-publiques/prix-produits-petroliers";
const FICHIER_CONNU = "https://www.ecologie.gouv.fr/sites/default/files/documents/Prix%20HTT%20et%20TTC%20depuis%20janvier%202020_0.xlsx";
const TAILLE_MAX = 10 * 1024 * 1024; // le fichier pèse ~130 Ko en 2026
const CACHE_MS = 30 * 60 * 1000;     // le fichier change une fois par semaine : une lecture par demi-heure suffit
const UA = "Hympyr-GrilleTarifaire/1.0 (+https://hympyr-energies.github.io/hym_grille_tarifaire/)";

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

async function lire(url: string, ms = 15000): Promise<Response> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try { return await fetch(url, { headers: { "User-Agent": UA, "Accept-Language": "fr-FR" }, signal: ctl.signal, redirect: "follow" }); }
  finally { clearTimeout(t); }
}

/* Adresse du fichier : lue sur la page du ministère (le nom peut changer à chaque mise en ligne : _0, _1…), sinon adresse connue */
async function adresseFichier(): Promise<string> {
  const imposee = Deno.env.get("GT_DIREM_URL");
  if (imposee) return imposee;
  try {
    const r = await lire(PAGE);
    if (r.ok) {
      const html = await r.text();
      const liens = [...html.matchAll(/href="([^"]+\.xlsx)"/gi)].map((m) => new URL(m[1].replace(/&amp;/g, "&"), PAGE).href);
      const bon = liens.find((l) => /htt/i.test(decodeURIComponent(l)) && /ttc/i.test(decodeURIComponent(l))) ?? liens.find((l) => /prix/i.test(decodeURIComponent(l)));
      if (bon && new URL(bon).hostname.endsWith("ecologie.gouv.fr")) return bon;
    }
  } catch { /* page indisponible : adresse connue */ }
  return FICHIER_CONNU;
}

async function recupererBareme(): Promise<Record<string, unknown>> {
  const url = await adresseFichier();
  let r: Response;
  try { r = await lire(url); } catch { return { ok: false, raison: "Le site du ministère ne répond pas pour le moment." }; }
  if (!r.ok) return { ok: false, raison: `Le site du ministère a répondu ${r.status} pour le fichier des prix.`, fichier: url };
  const buf = new Uint8Array(await r.arrayBuffer());
  if (buf.byteLength > TAILLE_MAX) return { ok: false, raison: "Fichier des prix anormalement lourd : lecture refusée.", fichier: url };
  if (buf[0] !== 0x50 || buf[1] !== 0x4b) return { ok: false, raison: "Le ministère n'a pas renvoyé un classeur Excel (page d'erreur ou maintenance).", fichier: url };
  let feuilles: { nom: string; lignes: unknown[][] }[];
  try {
    const wb = XLSX.read(buf, { type: "array", cellDates: true, dense: true });
    feuilles = wb.SheetNames.map((nom: string) => ({ nom, lignes: XLSX.utils.sheet_to_json(wb.Sheets[nom], { header: 1, raw: true, defval: null, blankrows: true }) as unknown[][] }));
  } catch (e) {
    return { ok: false, raison: "Classeur illisible : " + String((e as Error).message ?? e).slice(0, 200), fichier: url };
  }
  const res = analyser(feuilles) as Record<string, unknown>;
  return { ...res, fichier: url, source: PAGE, lu_le: new Date().toISOString() };
}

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
