// Récupération du barème DIREM sur le site du ministère : partagée par les fonctions Edge gt-direm (lecture à la
// demande, page « Nouvelle semaine ») et gt-direm-alerte (vérification planifiée et e-mail).
// Lecture seule. La disposition du fichier est analysée par analyse.mjs (module pur, testé par tests/direm.test.mjs).

import * as XLSX from "npm:@e965/xlsx@0.20.3";
import { analyser } from "./analyse.mjs";

export const PAGE = "https://www.ecologie.gouv.fr/politiques-publiques/prix-produits-petroliers";
const FICHIER_CONNU = "https://www.ecologie.gouv.fr/sites/default/files/documents/Prix%20HTT%20et%20TTC%20depuis%20janvier%202020_0.xlsx";
const TAILLE_MAX = 10 * 1024 * 1024; // le fichier pèse ~130 Ko en 2026
const UA = "Hympyr-GrilleTarifaire/1.0 (+https://hympyr-energies.github.io/hym_grille_tarifaire/)";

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

/* -> { ok: true, releve_le, lundi, ttc, htt, precedent, colonnes, fichier, source, lu_le } ou { ok: false, raison, … } */
export async function recupererBareme(): Promise<Record<string, unknown>> {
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
