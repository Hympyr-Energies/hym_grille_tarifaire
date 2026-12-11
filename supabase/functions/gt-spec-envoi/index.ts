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

import "./partage/spec-mail.js"; // copies de js/ (même contenu, vérifié par tests/spec.test.mjs)
import "./partage/spec-envoi.js";
import { convertirPdf, ErreurPdf } from "./partage/pdf-m365.ts";
// Envoi automatique : les fichiers sont fabriqués ici avec le code de la page (calcul, Excel du client, CSV),
// figé au commit indiqué (servi par jsDelivr). À remonter quand js/spec-calcul.js, spec-xlsx.js ou spec-doc.js changent.
import "https://cdn.jsdelivr.net/gh/Hympyr-Energies/hym_grille_tarifaire@d82889504bb1852304640d39d9eebc5730196633/js/spec-calcul.js";
import "https://cdn.jsdelivr.net/gh/Hympyr-Energies/hym_grille_tarifaire@d82889504bb1852304640d39d9eebc5730196633/js/spec-xlsx.js";
import "https://cdn.jsdelivr.net/gh/Hympyr-Energies/hym_grille_tarifaire@d82889504bb1852304640d39d9eebc5730196633/js/spec-doc.js";
import { unzipSync, zipSync } from "npm:fflate@0.8.2";

// deno-lint-ignore no-explicit-any
const G = globalThis as any;
const MAILS = G.GT_SPEC_MAIL, PLAN = G.GT_SPEC_ENVOI;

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
  const periode = PLAN.periodeDe(g, cot);
  const res = await envoyer({ g, cot, cible: action as string, a, cci, pieces, formats, declencheur: "admin", periode, email, uid: user.id ?? null });
  if (res.erreur) return [{ ok: false, statut: "echec", message: res.erreur }, res.statut ?? 502];
  return [{ ok: true, statut: "envoye", a, cci: cci.length, sujet: res.sujet }, 200];
}

/* ---------- un envoi : réserver la ligne du journal, composer, envoyer, noter ---------- */
type Envoi = { g: Grille; cot: Cotation; cible: string; a: string[]; cci: string[]; pieces: Piece[]; formats: string[];
  declencheur: "admin" | "auto"; periode: string; email: string; uid: string | null; motif?: string; variation?: string };
type Grille = { id: number; nom: string; modele: string; config: Record<string, unknown>; destinataires: string[]; copies: string[]; formats: string[]; gabarit?: string };
type Cotation = { id: number; spec_id: number; jour: string; saisie: Record<string, unknown>; config?: Record<string, unknown>; resultat?: unknown };

async function envoyer(e: Envoi): Promise<{ erreur?: string; statut?: number; sujet?: string; doublon?: boolean }> {
  const m = MAILS.composer({ grille: e.g, cotation: e.cot, formats: e.formats, cible: e.cible, essai_a: e.a, variation: e.variation });
  const ligne0 = { spec_id: e.g.id, cotation_id: e.cot.id, jour: e.cot.jour, cible: e.cible, destinataires: e.a, copies: e.cci, pieces: e.pieces.map((p) => p.nom), sujet: m.sujet, par_email: e.email };
  let ins = await rest("/gt_spec_envois", { method: "POST", headers: { Prefer: "return=representation" },
    body: JSON.stringify({ ...ligne0, declencheur: e.declencheur, periode: e.periode, motif: e.motif ?? null }) });
  // index unique (SQL 53) : un autre passage a déjà pris cet envoi automatique
  if (ins.status === 409) return { doublon: true, erreur: "Envoi déjà en cours ou fait." , statut: 409 };
  // SQL 53 pas encore passé : journal sans les colonnes de l'envoi automatique (envoi à la main seulement)
  if (!ins.ok && e.declencheur === "admin") ins = await rest("/gt_spec_envois", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify(ligne0) });
  if (!ins.ok) return { erreur: "Journal des envois absent : exécuter les scripts SQL 51 et 53.", statut: 500 };
  const ligne = (await ins.json())[0];
  let erreur = "";
  try { erreur = await envoyerMail(m.sujet, m.html, e.a, e.cci, e.pieces); }
  catch (x) { erreur = "Microsoft 365 ne répond pas : " + String((x as Error).message ?? x).slice(0, 200); }
  await rest(`/gt_spec_envois?id=eq.${ligne.id}`, { method: "PATCH", body: JSON.stringify({ statut: erreur ? "echec" : "envoye", message: erreur || null, traite_le: new Date().toISOString() }) });
  if (!erreur && e.cible === "client") {
    await rest("/gt_journal", { method: "POST", body: JSON.stringify({ par: e.uid, par_email: e.email, action: "spec_envoi",
      detail: { spec_id: e.g.id, nom: e.g.nom, cotation_id: e.cot.id, jour: e.cot.jour, a: e.a, copies: e.cci.length, pieces: e.pieces.map((p) => p.nom), declencheur: e.declencheur } }) });
  }
  return erreur ? { erreur, statut: 502, sujet: m.sujet } : { sujet: m.sujet };
}

/* ---------- fichiers fabriqués ici (envoi automatique) : mêmes modules que la page ---------- */
const enB64 = (o: Uint8Array) => { let s = ""; for (let i = 0; i < o.length; i += 0x8000) s += String.fromCharCode(...o.subarray(i, i + 0x8000)); return btoa(s); };
const deB64 = (b: string) => { const s = atob(b), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };
async function fabriquerPieces(g: Grille, cot: Cotation, formats: string[]): Promise<Piece[]> {
  const config = cot.config ?? g.config, saisie = cot.saisie;
  const nom = G.GT_SPEC_XLSX.nomFichier(g.nom, g.modele, saisie);
  const pieces: Piece[] = [];
  let xlsx: Uint8Array | null = null;
  if (formats.includes("xlsx") || formats.includes("pdf")) {
    if (!g.gabarit) throw new ErreurPdf(400, "Aucun modèle Excel pour cette grille.");
    const res = G.GT_SPEC.calculer(g.modele, config, saisie);
    xlsx = zipSync(G.GT_SPEC_XLSX.exporter(unzipSync(deB64(g.gabarit)), g.modele, config, saisie, res));
  }
  if (formats.includes("pdf")) pieces.push({ format: "pdf", nom: nom.replace(/\.xlsx$/i, "") + ".pdf", base64: enB64(await convertirPdf(xlsx!)) });
  if (formats.includes("xlsx")) pieces.push({ format: "xlsx", nom, base64: enB64(xlsx!) });
  // CSV toujours en HT (prix du contrat)
  if (formats.includes("csv")) pieces.push({ format: "csv", nom: G.GT_SPEC_DOC.nomFichier(nom, "csv"), base64: enB64(new TextEncoder().encode(G.GT_SPEC_DOC.csv(G.GT_SPEC_DOC.contenu(g.modele, { nom: g.nom, config, saisie, ttc: false })))) });
  for (const p of pieces) p.nom = p.nom.replace(/[^\w.\- ]+/g, "_");
  return pieces;
}

/* ---------- A. passage planifié (Supabase Cron, SQL 53) ---------- */
async function reglages(): Promise<{ essai_a: string[]; heure: string }> {
  const rg = await rest("/gt_cli_reglages?id=eq.1&select=essai_a,heure_jour");
  const x = rg.ok ? (await rg.json())[0] ?? {} : {};
  const essai = propres(x.essai_a).filter((m) => INTERNE.test(m));
  const h = String(x.heure_jour ?? "");
  return { essai_a: essai.length ? essai : ESSAI_DEFAUT, heure: /^([01]\d|2[0-3]):[0-5]\d$/.test(h) ? h : "10:00" };
}

async function planifie(): Promise<Record<string, unknown>> {
  const t = PLAN.maintenantParis();
  if (!PLAN.estOuvre(t.jour)) return { ok: true, statut: "jour_non_ouvre", jour: t.jour };
  const r = await rest("/gt_spec?config->envoi->>mode=eq.auto&select=id,nom,modele,config,gabarit,destinataires,copies,formats&order=ordre,id");
  if (!r.ok) return { ok: false, message: "Grilles spécifiques illisibles." };
  const grilles = await r.json() as Grille[];
  if (!grilles.length) return { ok: true, statut: "aucune_grille" };
  // une réservation restée « en_cours » plus de 10 minutes (fonction interrompue) est rendue à l'essai suivant
  await rest(`/gt_spec_envois?statut=eq.en_cours&cree_le=lt.${new Date(Date.now() - 6e5).toISOString()}`, {
    method: "PATCH", body: JSON.stringify({ statut: "echec", message: "Interrompu avant la fin." }),
  });
  const rg = await reglages(), envoi = PLAN.minutes(rg.heure);
  const resultats: Record<string, unknown>[] = [], rappels: { g: Grille; periode: string }[] = [];
  for (const g of grilles) {
    try { resultats.push(await uneGrille(g, t, envoi, rappels)); }
    catch (x) { resultats.push({ grille: g.nom, statut: "erreur", message: String((x as Error).message ?? x).slice(0, 200) }); }
  }
  if (rappels.length) resultats.push(await envoyerRappel(rg, t.jour, rappels));
  return { ok: true, jour: t.jour, heure: rg.heure, resultats };
}

async function uneGrille(g: Grille, t: { jour: string; min: number }, envoi: number, rappels: { g: Grille; periode: string }[]): Promise<Record<string, unknown>> {
  const freq = PLAN.frequence(g), courante = PLAN.periodeDuJour(freq, t.jour);
  // période visée : la période en cours ; en mensuelle, aussi le mois suivant (grille du mois coté à l'avance)
  const visees = freq === "mensuelle" ? [courante, PLAN.moisSuivant(courante)] : [courante];
  // dernière cotation enregistrée de la période (la plus récente saisie si elle a été corrigée)
  const rc = await rest(`/gt_spec_cotations?spec_id=eq.${g.id}&select=id,spec_id,jour,saisie,config,resultat&order=id.desc&limit=60`);
  const cots = rc.ok ? await rc.json() as Cotation[] : [];
  const cot = cots.find((c) => visees.includes(PLAN.periodeDe(g, c)));
  const periode = cot ? PLAN.periodeDe(g, cot) as string : courante;
  const duJour = cots.filter((c) => PLAN.periodeDe(g, c) === periode);
  if (!cot) {
    if (freq === "journaliere" && t.min >= envoi - PLAN.RAPPEL_AVANT) {
      const x = await rest(`/gt_spec_envois?spec_id=eq.${g.id}&periode=eq.${periode}&cible=eq.rappel&statut=eq.envoye&select=id`);
      if (!(x.ok && (await x.json()).length)) rappels.push({ g, periode });
    }
    return { grille: g.nom, statut: "sans_cotation", periode };
  }
  if (t.min < envoi) return { grille: g.nom, statut: "attente", periode };
  // déjà partie (à la main ou automatiquement), garde-fou déjà déclenché, trop d'échecs ?
  const ids = duJour.map((c) => c.id).join(",");
  const j = await rest(`/gt_spec_envois?spec_id=eq.${g.id}&or=(periode.eq.${periode},cotation_id.in.(${ids}))&select=cible,statut,declencheur`);
  const l = j.ok ? await j.json() as { cible: string; statut: string; declencheur: string }[] : [];
  if (l.some((x) => x.cible === "client" && x.statut === "envoye")) return { grille: g.nom, statut: "deja_envoye", periode };
  if (l.some((x) => x.cible === "equipe" && x.statut !== "echec")) return { grille: g.nom, statut: "a_verifier", periode };
  if (l.filter((x) => x.declencheur === "auto" && x.statut === "echec").length >= PLAN.TENTATIVES_MAX) return { grille: g.nom, statut: "abandon", periode };

  const formats = (Array.isArray(g.formats) && g.formats.length ? g.formats : ["xlsx"]).filter((f) => f in TYPES);
  const copies = propres(g.copies).filter((m) => INTERNE.test(m));
  // garde-fou : variation par rapport à la dernière cotation de la période précédente
  const prec = cots.find((c) => PLAN.periodeDe(g, c) < periode);
  const calc = (c: Cotation) => c.resultat ?? G.GT_SPEC.calculer(g.modele, c.config ?? g.config, c.saisie);
  const v = prec ? PLAN.variation(PLAN.reperes(g.modele, calc(cot)), PLAN.reperes(g.modele, calc(prec))) : null;
  let pieces: Piece[];
  try { pieces = await fabriquerPieces(g, cot, formats); }
  catch (x) {
    const message = String((x as Error).message ?? x).slice(0, 300);
    await rest("/gt_spec_envois", { method: "POST", body: JSON.stringify({ spec_id: g.id, cotation_id: cot.id, jour: cot.jour, cible: "client", statut: "echec", declencheur: "auto", periode: null, message, par_email: "envoi automatique" }) });
    return { grille: g.nom, statut: "echec", message };
  }
  const base = { g, cot, pieces, formats, declencheur: "auto" as const, periode, email: "envoi automatique", uid: null };
  if (PLAN.horsNorme(v)) {
    if (!copies.length) return { grille: g.nom, statut: "hors_norme_sans_copie", periode };
    const pc = (v! * 100).toFixed(1).replace(".", ",");
    const res = await envoyer({ ...base, cible: "equipe", a: copies, cci: [], motif: "variation_hors_norme", variation: `${v! > 0 ? "+" : ""}${pc} %` });
    return { grille: g.nom, statut: res.erreur ? "echec" : "a_verifier", periode, variation: v, message: res.erreur };
  }
  const a = propres(g.destinataires).filter((m) => MAIL_OK.test(m));
  if (!a.length) return { grille: g.nom, statut: "aucun_destinataire", periode };
  const res = await envoyer({ ...base, cible: "client", a, cci: copies.filter((m) => !a.includes(m)) });
  return { grille: g.nom, statut: res.doublon ? "en_cours_ailleurs" : res.erreur ? "echec" : "envoye", periode, message: res.erreur };
}

/* rappel « cotation du jour à enregistrer » aux destinataires du Test (une fois par grille et par jour) */
async function envoyerRappel(rg: { essai_a: string[]; heure: string }, jour: string, l: { g: Grille; periode: string }[]): Promise<Record<string, unknown>> {
  const esc = (x: unknown) => String(x ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
  const h = rg.heure.replace(/^0/, "").replace(":00", " h").replace(":", " h ");
  const d = jour.split("-").reverse().join("/");
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;color:#1D2226;font-size:14px;line-height:1.5">
<p><b>Cotation du jour à enregistrer.</b> Ces grilles partent automatiquement aujourd'hui (${esc(d)}) à ${esc(h)}, mais aucune cotation n'est encore enregistrée :</p>
<ul>${l.map((x) => `<li>${esc(x.g.nom)}</li>`).join("")}</ul>
<p>Sans cotation enregistrée, rien ne part. Une cotation enregistrée après ${esc(h)} part dans le quart d'heure qui suit.</p>
<p><a href="${ORIGINE}/hym_grille_tarifaire/#grilles/specifiques" style="color:#073D27;font-weight:bold">Saisir les cotations</a> (Grilles spécifiques).</p>
<p style="color:#8A9096;font-size:11.5px">Message automatique de l'outil Grille tarifaire, envoyé aux destinataires du Test (Réglages).</p></div>`;
  const lignes = [];
  for (const x of l) {
    const r = await rest("/gt_spec_envois", { method: "POST", headers: { Prefer: "return=representation" },
      body: JSON.stringify({ spec_id: x.g.id, cible: "rappel", statut: "en_cours", declencheur: "auto", periode: x.periode, destinataires: rg.essai_a, sujet: "Rappel cotation du jour", par_email: "envoi automatique" }) });
    if (r.ok) lignes.push({ x, id: (await r.json())[0].id });
  }
  if (!lignes.length) return { rappel: "deja_fait" };
  let erreur = "";
  try { erreur = await envoyerMail(`Grille tarifaire · Cotation du jour à enregistrer avant ${h}`, html, rg.essai_a, [], []); }
  catch (x) { erreur = String((x as Error).message ?? x).slice(0, 200); }
  for (const y of lignes) await rest(`/gt_spec_envois?id=eq.${y.id}`, { method: "PATCH", body: JSON.stringify({ statut: erreur ? "echec" : "envoye", message: erreur || null, traite_le: new Date().toISOString() }) });
  return { rappel: erreur ? "echec" : "envoye", grilles: lignes.map((y) => y.x.g.nom), message: erreur || undefined };
}

Deno.serve(async (req) => {
  const o = req.headers.get("origin") ?? "";
  const cors = { "Access-Control-Allow-Origin": ORIGINES.has(o) ? o : ORIGINE, "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" };
  const json = (corps: unknown, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: { ...cors, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ ok: false, message: "Méthode non autorisée." }, 405);
  if (!ENV.url || !ENV.serveur || !ENV.anon) return json({ ok: false, message: "Fonction mal configurée." }, 500);
  let corps: Record<string, unknown> = {};
  try { corps = await req.json(); } catch { /* appel planifié : corps vide */ }
  // B. passage planifié : jeton du coffre (le même que gt-clients-envoi et gt-direm-alerte)
  const cron = req.headers.get("x-gt-cron");
  if (cron) {
    const v = await rest("/rpc/gt_tp_alerte_jeton_valide", { method: "POST", body: JSON.stringify({ p_jeton: cron }) });
    if (!v.ok || (await v.json()) !== true) return json({ ok: false, message: "Appel non autorisé." }, 401);
    return json(await planifie());
  }
  const [rep, statut] = await traiter(req, corps);
  return json(rep, statut);
});
