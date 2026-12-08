// Fonction Edge « gt-clients-envoi » : envoie à chaque client (Sablières Malet, NGE…) sa grille, en PDF au gabarit
// Hympyr Energies.
//   - Grille hebdomadaire (config.frequence 'hebdo', défaut) : dès que le ministère publie un nouveau barème DIREM.
//   - Grille journalière ('journaliere', SQL 44) : les jours ouvrés, à l'heure des Réglages (10 h par défaut, heure de
//     Paris), avec le prix de base saisi le matin même (gt_cli_jour). Sans saisie, rien ne part (décision de Quentin du
//     08/12/2026) ; 30 minutes avant l'heure, un rappel part aux destinataires du Test. Une saisie tardive part au passage suivant.
//
// Deux façons de l'appeler :
//   A. Supabase Cron (script SQL 36), toutes les 15 minutes en journée, en-tête x-gt-cron (jeton du coffre, le même que
//      gt-direm-alerte). Pour chaque grille client active :
//        - mode « auto » : l'e-mail part au client (À) avec les copies internes en copie cachée (Cci, toujours), une fois par relevé ;
//          garde-fou : si le barème GNR (ou, en journalière, le GNR ou le gazole) varie de plus de 8 %, rien ne part chez le client, l'équipe
//          (copies) reçoit l'e-mail « [À VÉRIFIER] » et l'envoie ensuite depuis l'outil ;
//        - mode « arret » (Suspendu, par défaut) : rien.
//      Un client = un e-mail : jamais les adresses de deux clients dans le même envoi.
//   B. La page (onglet Grilles clients), avec le jeton de session d'un administrateur de l'outil :
//        { client_id, action: "client" } -> e-mail au client avec les copies, une seule fois par relevé ;
//        { client_id, action: "essai" }  -> le même e-mail, objet « [ESSAI] », seulement aux destinataires du Test (réglages, SQL 42).
//
// Barème utilisé : le dernier relevé du ministère signalé par l'alerte interne gt-direm-alerte (journal gt_tp_alertes,
// envois automatiques réussis). Les clients reçoivent donc exactement le barème annoncé à l'équipe, après elle
// (l'alerte passe à :00, :15…, cette fonction à :05, :20…). Semaine précédente (variation, garde-fou) : le relevé
// signalé d'avant, sinon la semaine enregistrée dans l'onglet Chantiers TP.
// Les prix sont recalculés ici (même code que la page : js/cli-calcul.js) et le PDF est dessiné par js/cli-pdf.js,
// identique au bouton « PDF » de l'outil.
// Secrets : MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET (ceux de gt-envoi) ; facultatif GT_EXPEDITEUR (appro@hympyr.fr).

import { jsPDF } from "npm:jspdf@2.5.1";
import "./partage/cli-calcul.js"; // copies de js/ (même contenu, vérifié par tests/clients.test.mjs)
import "./partage/cli-pdf.js";
import "./partage/cli-xlsx.js";
import { zipSync, strToU8 } from "npm:fflate@0.8.2";
import { composerMessageClient } from "./message.mjs";
import { LOGO } from "./logo.ts";

// deno-lint-ignore no-explicit-any
const G = globalThis as any;
const C = G.GT_CLI, PDF = G.GT_CLI_PDF, XLSX = G.GT_CLI_XLSX;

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
const TENTATIVES_MAX = 3;
const POLICES = "https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/poppins/";
const INTERNE = /^[^@\s,;]+@hympyr\.fr$/i;

type Bareme = { ok: boolean; raison?: string; releve_le: string; lundi: string; ttc: Record<string, number>; precedent: { releve_le: string; ttc: Record<string, number> } | null;
  // grille journalière : jour des tarifs, prix de base du jour et saisie précédente (€ HT par m³)
  jour?: string; bases?: Record<string, number | null>; basesPrec?: Record<string, number | null> | null };
type Jour = { jour: string; bases: Record<string, number | null> | null; rappel_le: string | null };
type Client = { id: number; slug: string; nom: string; actif: boolean; mode: string; config: Record<string, unknown>; destinataires: string[]; copies: string[]; test_a: string };
type Envoi = { a: string[]; cc: string[]; cible: "client" | "test" | "equipe"; declencheur: "auto" | "admin"; motif?: string; par?: string };

const rest = (chemin: string, init: RequestInit = {}) =>
  fetch(`${ENV.url}/rest/v1${chemin}`, {
    ...init,
    headers: { apikey: ENV.serveur, Authorization: "Bearer " + ENV.serveur, "Content-Type": "application/json", ...(init.headers ?? {}) },
  });

/* ---------- PDF ---------- */
let polices: (string | null)[] | null = null;
async function chargerPolices() {
  if (polices) return polices;
  const b64 = (buf: ArrayBuffer) => { let s = ""; const a = new Uint8Array(buf); for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode(...a.subarray(i, i + 0x8000)); return btoa(s); };
  polices = await Promise.all(["Poppins-Regular.ttf", "Poppins-SemiBold.ttf", "Poppins-Bold.ttf"].map(async (f) => {
    try { const r = await fetch(POLICES + f); return r.ok ? b64(await r.arrayBuffer()) : null; } catch { return null; } // sinon Helvetica
  }));
  return polices;
}
async function fabriquerPdf(cl: Client, b: Bareme, calcul: unknown, basesPrec: unknown): Promise<string> {
  const doc = PDF.dessiner(jsPDF, { client: cl, calcul, bases_prec: basesPrec, lundi: b.lundi, releve_le: b.releve_le, jour: b.jour, tva: 20 }, { polices: await chargerPolices(), logo: LOGO });
  const uri: string = doc.output("datauristring");
  return uri.slice(uri.indexOf(",") + 1);
}

const enBase64 = (o: Uint8Array) => { let s = ""; for (let i = 0; i < o.length; i += 32768) s += String.fromCharCode(...o.subarray(i, i + 32768)); return btoa(s); };

/* ---------- Microsoft 365 ---------- */
let jetonMs: { v: string; exp: number } | null = null;
type PieceJointe = { nom: string; type: string; base64: string };
async function envoyerMail(sujet: string, html: string, a: string[], cc: string[], pieces: PieceJointe[]): Promise<string> {
  if (!ENV.msTenant || !ENV.msClient || !ENV.msSecret) return "Secrets Microsoft 365 absents (MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET).";
  if (!jetonMs || jetonMs.exp < Date.now()) {
    const t = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(ENV.msTenant)}/oauth2/v2.0/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: ENV.msClient, client_secret: ENV.msSecret, scope: "https://graph.microsoft.com/.default", grant_type: "client_credentials" }),
    });
    if (!t.ok) return `Microsoft 365 refuse la connexion de l'application (${t.status}) : secret expiré ou identifiants faux.`;
    const j = await t.json();
    jetonMs = { v: j.access_token, exp: Date.now() + (Number(j.expires_in || 3600) - 120) * 1000 };
  }
  const r = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(ENV.expediteur)}/sendMail`, {
    method: "POST",
    headers: { Authorization: "Bearer " + jetonMs.v, "Content-Type": "application/json" },
    body: JSON.stringify({
      message: {
        subject: sujet,
        body: { contentType: "HTML", content: html },
        toRecipients: a.map((address) => ({ emailAddress: { address } })),
        // collaborateurs Hympyr toujours en copie cachée : le client ne voit jamais les adresses internes
        bccRecipients: cc.map((address) => ({ emailAddress: { address } })),
        attachments: pieces.map((p) => ({ "@odata.type": "#microsoft.graph.fileAttachment", name: p.nom, contentType: p.type, contentBytes: p.base64 })),
      },
      saveToSentItems: true,
    }),
  });
  if (r.status === 202) return "";
  return `Microsoft 365 a refusé l'envoi (${r.status}) : ${(await r.text()).slice(0, 300)}`;
}

/* ---------- un envoi : réserver la ligne du journal, composer, envoyer, noter ---------- */
async function traiter(cl: Client, b: Bareme, e: Envoi): Promise<Record<string, unknown>> {
  const ttcPrec = b.precedent?.ttc ?? null;
  const calcul = b.jour ? C.calculer(cl.config, null, 20, b.bases) : C.calculer(cl.config, b.ttc, 20);
  const basesPrec = b.jour ? (b.basesPrec ? C.nettoyerBases(b.basesPrec) : null) : ttcPrec ? C.bases(ttcPrec, 20) : null;
  // journalière : la variation affichée est celle du prix (GNR ou gazole) qui a déclenché le garde-fou, sinon celle du GNR
  const ecart = b.jour ? (C.ecartsBases(b.bases, b.basesPrec) as { k: string; v: number }[]).sort((x, y) => Math.abs(y.v) - Math.abs(x.v))[0] : undefined;
  const variation = b.jour ? (ecart ? ecart.v : C.variationBases(b.bases, b.basesPrec)) : C.variationGnr(b.ttc, ttcPrec);
  const variation_base = ecart ? ecart.k : "PGNRD";
  const res = await rest("/gt_clients_envois", {
    method: "POST", headers: { Prefer: "return=representation" },
    body: JSON.stringify({ client_id: cl.id, frequence: b.jour ? "journaliere" : "hebdo", releve_le: b.releve_le, lundi: b.lundi, cible: e.cible, declencheur: e.declencheur, statut: "en_cours",
      destinataires: e.a, copies: e.cc, ttc: b.ttc, prix: calcul, motif: e.motif ?? null, par_email: e.par ?? null }),
  });
  if (res.status === 409) return { client: cl.nom, statut: e.cible === "client" ? "deja_envoye" : "en_cours_ailleurs" };
  if (!res.ok) return { client: cl.nom, statut: "echec", message: "Journal illisible : " + (await res.text()).slice(0, 200) };
  const ligne = (await res.json())[0];
  let erreur = "", sujet = "";
  try {
    const m = composerMessageClient(C, { client: cl, calcul, bases_prec: basesPrec, lundi: b.lundi, releve_le: b.releve_le, jour: b.jour, cible: e.cible,
      variation, variation_base, essai_a: e.cible === "test" ? e.a : undefined, destinataires: cl.destinataires });
    sujet = m.sujet;
    // deux pièces jointes : le PDF (au gabarit Hympyr Energies) et le même tableau en Excel
    // fichiers joints selon la grille (config.formats : PDF, Excel, CSV ; PDF + Excel par défaut)
    const d = { client: cl, calcul, bases_prec: basesPrec, lundi: b.lundi, releve_le: b.releve_le, jour: b.jour };
    const j = b.jour ?? null;
    const pieces: PieceJointe[] = [];
    for (const f of C.formats(cl.config) as string[]) {
      if (f === "pdf") pieces.push({ nom: C.nomFichier(cl, b.lundi, j), type: "application/pdf", base64: await fabriquerPdf(cl, b, calcul, basesPrec) });
      if (f === "xlsx") pieces.push({ nom: XLSX.nomFichierXlsx(cl, b.lundi, j), type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", base64: enBase64(XLSX.construire({ zipSync, strToU8 }, d)) });
      if (f === "csv") pieces.push({ nom: XLSX.nomFichierCsv(cl, b.lundi, j), type: "text/csv", base64: enBase64(strToU8(XLSX.construireCsv(d))) });
    }
    erreur = await envoyerMail(m.sujet, m.html, e.a, e.cc, pieces);
  } catch (x) {
    erreur = "Erreur pendant la préparation : " + String((x as Error).message ?? x).slice(0, 200);
  }
  await rest(`/gt_clients_envois?id=eq.${ligne.id}`, {
    method: "PATCH",
    body: JSON.stringify({ statut: erreur ? "echec" : "envoye", message: erreur || null, sujet, traite_le: new Date().toISOString() }),
  });
  return { client: cl.nom, cible: e.cible, statut: erreur ? "echec" : "envoye", message: erreur || undefined, destinataires: e.a.length, copies: e.cc.length };
}

/* dernier barème signalé à l'équipe, et celui de la semaine précédente */
async function dernierBareme(): Promise<Bareme> {
  const r = await rest("/gt_tp_alertes?mode=eq.auto&statut=eq.envoye&select=releve_le,lundi,ttc&order=releve_le.desc&limit=2");
  const l = r.ok ? await r.json() as { releve_le: string; lundi: string; ttc: Record<string, number> }[] : [];
  if (!l.length) return { ok: false, raison: "Aucun barème DIREM signalé pour le moment (alerte gt-direm-alerte).", releve_le: "", lundi: "", ttc: {}, precedent: null };
  let precedent = l[1] ? { releve_le: l[1].releve_le, ttc: l[1].ttc } : null;
  if (!precedent) {
    const g = await rest(`/gt_tp_grilles?lundi=lt.${l[0].lundi}&select=releve_le,lundi,gnr_ttc,gazole_ttc,fod_ttc&order=lundi.desc&limit=1`);
    const x = g.ok ? (await g.json())[0] : null;
    if (x) precedent = { releve_le: x.releve_le ?? x.lundi, ttc: { gnr: +x.gnr_ttc, gazole: +x.gazole_ttc, fod: +x.fod_ttc } };
  }
  return { ok: true, releve_le: l[0].releve_le, lundi: l[0].lundi, ttc: l[0].ttc, precedent };
}

const propres = (l: string[] | null | undefined) => [...new Set((l ?? []).map((m) => String(m).trim().toLowerCase()).filter(Boolean))];

/* prix de base saisis : celui du jour (ou le dernier, pour un essai) et la saisie d'avant */
const aDesPrix = (x: Jour | null | undefined) => !!x?.bases && Object.values(x.bases).some((v) => typeof v === "number");
async function prixDuJour(jour: string, dernierSiAbsent = false): Promise<Bareme> {
  const r = await rest(`/gt_cli_jour?jour=lte.${jour}&bases=not.is.null&select=jour,bases,rappel_le&order=jour.desc&limit=3`);
  const l = (r.ok ? await r.json() as Jour[] : []).filter(aDesPrix);
  const x = l[0] && (l[0].jour === jour || dernierSiAbsent) ? l[0] : null;
  if (!x) return { ok: false, raison: `Aucun prix du jour saisi pour le ${C.jourFr(jour)} : rien ne part sans saisie.`, releve_le: "", lundi: "", ttc: {}, precedent: null };
  return { ok: true, releve_le: x.jour, lundi: C.lundiDe(x.jour), ttc: {}, precedent: null, jour: x.jour, bases: x.bases!, basesPrec: l[1]?.bases ?? null };
}
/* bases dont la grille a besoin et qui manquent dans la saisie du jour */
const basesManquantes = (cl: Client, b: Bareme) => (C.basesDeGrille(cl.config) as string[]).filter((k) => typeof b.bases?.[k] !== "number");

async function reglages(): Promise<{ essai_a: string[]; heure: string }> {
  const rg = await rest("/gt_cli_reglages?id=eq.1&select=*");
  const x = rg.ok ? (await rg.json())[0] ?? {} : {};
  const essai = propres(x.essai_a).filter((m) => INTERNE.test(m));
  return { essai_a: essai.length ? essai : C.ESSAI_A, heure: C.heureValide(x.heure_jour) ? x.heure_jour : C.HEURE_DEFAUT };
}

/* un client automatique, pour un relevé (hebdo) ou un jour (journalière) : déjà traité ? garde-fou ? envoi */
async function unClient(cl: Client, b: Bareme, horsNorme: boolean): Promise<Record<string, unknown>> {
  const freq = b.jour ? "journaliere" : "hebdo";
  // déjà traité pour ce relevé (ou un relevé plus récent) ? trop d'échecs ?
  const j = await rest(`/gt_clients_envois?client_id=eq.${cl.id}&frequence=eq.${freq}&declencheur=eq.auto&select=releve_le,statut,cible&releve_le=gte.${b.releve_le}`);
  const lignes = j.ok ? await j.json() as { releve_le: string; statut: string; cible: string }[] : [];
  const c2 = await rest(`/gt_clients_envois?client_id=eq.${cl.id}&frequence=eq.${freq}&cible=eq.client&statut=eq.envoye&releve_le=gte.${b.releve_le}&select=id`);
  if (c2.ok && (await c2.json()).length) return { client: cl.nom, statut: "deja_envoye" };
  if (lignes.some((l) => l.statut === "envoye" && l.cible !== "test")) return { client: cl.nom, statut: "deja_traite" };
  if (lignes.filter((l) => l.statut === "echec" && l.releve_le === b.releve_le).length >= TENTATIVES_MAX) return { client: cl.nom, statut: "abandon" };

  const copies = propres(cl.copies).filter((m) => INTERNE.test(m));
  if (horsNorme) {
    if (!copies.length) return { client: cl.nom, statut: "hors_norme_sans_copie" };
    return await traiter(cl, b, { a: copies, cc: [], cible: "equipe", declencheur: "auto", motif: "variation_hors_norme" });
  }
  const a = propres(cl.destinataires).filter((m) => C.estMail(m));
  if (!a.length) return { client: cl.nom, statut: "aucun_destinataire" };
  return await traiter(cl, b, { a, cc: copies.filter((m) => !a.includes(m)), cible: "client", declencheur: "auto" });
}

/* A. passage planifié */
async function planifie(): Promise<Record<string, unknown>> {
  const r = await rest("/gt_clients?actif=is.true&mode=eq.auto&select=*&order=ordre");
  if (!r.ok) return { ok: false, message: "Grilles clients illisibles : exécuter le script SQL 36." };
  const clients = await r.json() as Client[];
  if (!clients.length) return { ok: true, statut: "aucun_client" };
  // une réservation restée « en_cours » plus de 10 minutes (fonction interrompue) est rendue à l'essai suivant
  await rest(`/gt_clients_envois?statut=eq.en_cours&cree_le=lt.${new Date(Date.now() - 6e5).toISOString()}`, {
    method: "PATCH", body: JSON.stringify({ statut: "echec", message: "Interrompu avant la fin." }),
  });
  const hebdo = clients.filter((c) => !C.estJour(c.config)), jour = clients.filter((c) => C.estJour(c.config));
  return { ok: true, hebdo: hebdo.length ? await planifieHebdo(hebdo) : { statut: "aucun_client" }, journaliere: jour.length ? await planifieJour(jour) : { statut: "aucun_client" } };
}

async function planifieHebdo(clients: Client[]): Promise<Record<string, unknown>> {
  const b = await dernierBareme();
  if (!b.ok) return { ok: false, statut: "illisible", message: b.raison };
  const horsNorme = C.horsNorme(b.ttc, b.precedent?.ttc ?? null);
  const resultats = [];
  for (const cl of clients) resultats.push(await unClient(cl, b, horsNorme));
  return { ok: true, releve_le: b.releve_le, hors_norme: horsNorme, resultats };
}

async function planifieJour(clients: Client[]): Promise<Record<string, unknown>> {
  const t = C.maintenantParis();
  if (!C.estOuvre(t.jour)) return { statut: "jour_non_ouvre", jour: t.jour };
  const rg = await reglages(), envoi = C.minutes(rg.heure);
  const b = await prixDuJour(t.jour);
  if (!b.ok) {
    // pas de prix saisi : rappel unique, 30 minutes avant l'heure d'envoi (ou dès que possible si l'heure est passée)
    if (t.min < envoi - 30) return { statut: "attente", jour: t.jour, heure: rg.heure };
    const x = await rest(`/gt_cli_jour?jour=eq.${t.jour}&select=rappel_le`);
    const deja = x.ok ? ((await x.json())[0] ?? {}).rappel_le : null;
    if (deja) return { statut: "sans_saisie", jour: t.jour, rappel_le: deja };
    const erreur = await envoyerRappel(rg, t.jour, clients);
    if (!erreur) {
      await rest("/gt_cli_jour?on_conflict=jour", { method: "POST", headers: { Prefer: "resolution=merge-duplicates" }, body: JSON.stringify({ jour: t.jour, rappel_le: new Date().toISOString() }) });
    }
    return { statut: erreur ? "rappel_echec" : "rappel_envoye", jour: t.jour, message: erreur || undefined };
  }
  if (t.min < envoi) return { statut: "attente", jour: t.jour, heure: rg.heure };
  const horsNorme = C.horsNormeBases(b.bases, b.basesPrec);
  const resultats = [];
  for (const cl of clients) {
    const manque = basesManquantes(cl, b);
    if (manque.length) { resultats.push({ client: cl.nom, statut: "prix_incomplet", manque }); continue; }
    resultats.push(await unClient(cl, b, horsNorme));
  }
  return { ok: true, jour: t.jour, hors_norme: horsNorme, resultats };
}

/* rappel « prix du jour à saisir » aux destinataires du Test (adresses @hympyr.fr) */
const echapper = (x: unknown) => String(x ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
async function envoyerRappel(rg: { essai_a: string[]; heure: string }, jour: string, clients: Client[]): Promise<string> {
  const voulues = new Set([...(C.BASES_JOUR as string[]), ...clients.flatMap((c) => C.basesDeGrille(c.config) as string[])]);
  const bases = (C.BASES as { k: string; nom: string }[]).filter((x) => voulues.has(x.k)).map((x) => x.nom.replace("Barème ", ""));
  const lien = `${ORIGINE}/hym_grille_tarifaire/#grilles/pro-specifiques`;
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;color:#1D2226;font-size:14px;line-height:1.5">
<p><b>Prix du jour à saisir.</b> Les grilles journalières partent aujourd'hui (${echapper(C.jourFr(jour))}) à ${echapper(C.heureFr(rg.heure))}, mais aucun prix de base n'est encore saisi.</p>
<p>Clients concernés : ${clients.map((c) => echapper(c.nom)).join(", ")}.<br>Prix à saisir (€ HT par m³) : ${echapper(bases.join(", "))}.</p>
<p>Sans saisie, rien ne part. Une saisie après ${echapper(C.heureFr(rg.heure))} part dans le quart d'heure qui suit.</p>
<p><a href="${lien}" style="color:#073D27;font-weight:bold">Saisir le prix du jour</a> (Grilles PRO spécifiques).</p>
<p style="color:#8A9096;font-size:11.5px">Message automatique de l'outil Grille tarifaire, envoyé aux destinataires du Test (Réglages).</p></div>`;
  return await envoyerMail(`Grille tarifaire · Prix du jour à saisir avant ${C.heureFr(rg.heure)}`, html, rg.essai_a, [], []);
}

/* B. depuis l'outil (administrateur) */
async function depuisOutil(req: Request, corps: Record<string, unknown>): Promise<[Record<string, unknown>, number]> {
  const jeton = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!jeton || !ENV.anon) return [{ ok: false, message: "Connexion requise." }, 401];
  const u = await fetch(`${ENV.url}/auth/v1/user`, { headers: { apikey: ENV.anon, Authorization: "Bearer " + jeton } });
  if (!u.ok) return [{ ok: false, message: "Session expirée : reconnectez-vous au portail." }, 401];
  const email = String((await u.json()).email ?? "").toLowerCase();
  const adm = await fetch(`${ENV.url}/rest/v1/rpc/gt_est_admin`, { method: "POST", headers: { apikey: ENV.anon, Authorization: "Bearer " + jeton, "Content-Type": "application/json" }, body: "{}" });
  if (!adm.ok || (await adm.json()) !== true) return [{ ok: false, message: "Réservé aux administrateurs de la grille tarifaire." }, 403];

  const id = Number(corps.client_id), action = corps.action;
  if (!Number.isInteger(id) || id <= 0 || (action !== "client" && action !== "essai")) return [{ ok: false, message: "Requête invalide." }, 400];
  const r = await rest(`/gt_clients?id=eq.${id}&select=*`);
  const cl = r.ok ? (await r.json())[0] as Client : null;
  if (!cl) return [{ ok: false, message: "Grille client introuvable." }, 404];
  // grille journalière : prix saisi aujourd'hui (heure de Paris) ; un essai peut reprendre la dernière saisie
  const jour = C.estJour(cl.config);
  const b = jour ? await prixDuJour(C.maintenantParis().jour, action === "essai") : await dernierBareme();
  if (!b.ok) return [{ ok: false, message: b.raison ?? "Barème du ministère illisible." }, jour ? 409 : 502];
  if (jour && basesManquantes(cl, b).length) {
    return [{ ok: false, message: `Prix du jour incomplet pour ${cl.nom} : ${basesManquantes(cl, b).map((k) => C.BASE[k].nom.replace("Barème ", "prix ")).join(", ")} à saisir.` }, 409];
  }

  if (action === "essai") {
    // essai (bouton « Test ») : exactement le message du client, objet « [ESSAI] », seulement aux destinataires
    // des réglages (gt_cli_reglages, SQL 42, adresses @hympyr.fr) ; sans réglage lisible : C.ESSAI_A. Rejouable.
    const e: Envoi = { a: (await reglages()).essai_a, cc: [], cible: "test", declencheur: "admin", par: email };
    const res = await traiter(cl, b, e);
    if (res.statut !== "envoye") return [{ ok: false, ...res }, 502];
    return [{ ok: true, ...res, a: e.a, cc: [], lundi: b.lundi, releve_le: b.releve_le, jour: b.jour }, 200];
  }
  const a = propres(cl.destinataires).filter((m) => C.estMail(m));
  if (!a.length) return [{ ok: false, message: "Aucun destinataire client enregistré." }, 400];
  const cc = propres(cl.copies).filter((m) => INTERNE.test(m) && !a.includes(m));
  const e: Envoi = { a, cc, cible: "client", declencheur: "admin", par: email };
  const res = await traiter(cl, b, e);
  if (res.statut === "deja_envoye") return [{ ok: false, statut: "deja_envoye", message: b.jour ? `Les tarifs du ${C.jourFr(b.jour)} sont déjà partis chez ${cl.nom}.` : `Les tarifs de la semaine du ${C.dateFr(b.lundi)} sont déjà partis chez ${cl.nom}.` }, 409];
  if (res.statut !== "envoye") return [{ ok: false, ...res }, 502];
  return [{ ok: true, ...res, a: e.a, cc: e.cc, lundi: b.lundi, releve_le: b.releve_le, jour: b.jour }, 200];
}

Deno.serve(async (req) => {
  const o = req.headers.get("origin") ?? "";
  const cors = { "Access-Control-Allow-Origin": ORIGINES.has(o) ? o : ORIGINE, "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" };
  const json = (corps: unknown, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: { ...cors, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ ok: false, message: "Méthode non autorisée." }, 405);
  if (!ENV.url || !ENV.serveur) return json({ ok: false, message: "Fonction mal configurée." }, 500);
  let corps: Record<string, unknown> = {};
  try { corps = await req.json(); } catch { /* appel planifié : corps vide */ }

  const cron = req.headers.get("x-gt-cron");
  if (cron) {
    const v = await rest("/rpc/gt_tp_alerte_jeton_valide", { method: "POST", body: JSON.stringify({ p_jeton: cron }) });
    if (!v.ok || (await v.json()) !== true) return json({ ok: false, message: "Appel non autorisé." }, 401);
    return json(await planifie());
  }
  const [corpsRep, statut] = await depuisOutil(req, corps);
  return json(corpsRep, statut);
});
