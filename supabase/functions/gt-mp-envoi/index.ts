// Fonction Edge « gt-mp-envoi » : tarifs des marchés publics (Ville de Castres, groupement Tisséo), envoyés depuis
// appro@hympyr.fr par Microsoft 365. Demande de Justine Deldossi (direction) des 23 et 24/12/2026.
//
// RÈGLE : rien ne part chez un client tant que l'accord de la direction n'est pas enregistré pour ce marché
// (gt_mp_marches.valide_le). Vérifié ici, et refusé par la base elle-même (déclencheur gt_mp_verrou, SQL 62a) :
// la ligne du journal est écrite AVANT l'envoi, donc sans accord il n'y a ni ligne, ni e-mail.
//
//   A. Page, jeton d'un administrateur : { marche_id, action: "essai" }  -> objet « [ESSAI] », destinataires du Test seulement ;
//                                        { marche_id, action: "client", renvoi? } -> client en À, copies en Cci.
//                                        { marche_id, action: "demande", cible: "client" | "essai", demande } -> réponse à une demande de
//      cotation (SQL 64c) : le site demandé seulement, prix net HT ou indisponibilité. Toujours relue et envoyée à la main.
//   B. Supabase Cron (SQL 62h), en-tête x-gt-cron : marchés en mode « auto ». Le barème de la semaine part le lundi à
//      l'heure du marché (ou dès sa saisie), une fois par semaine ; le 30 juin et le 31 décembre, seulement un barème
//      daté de ce jour. Variation de plus de 8 % : l'équipe est prévenue, rien ne part chez le client.
// Déployer avec --no-verify-jwt. Secrets : MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET (ceux de gt-envoi).

import { jsPDF } from "npm:jspdf@2.5.1";
import "./partage/mail-signature.js"; // copies de js/ (même contenu, vérifié par tests/mp.test.mjs)
import "./partage/mp-calcul.js";
import "./partage/mp-mail.js";
import "./partage/mp-pdf.js";
import { piecesSignature } from "./partage/mail-images.ts";
import { LOGO } from "./logo.ts";

// deno-lint-ignore no-explicit-any
const G = globalThis as any;
const M = G.GT_MP, MAIL = G.GT_MP_MAIL, PDF = G.GT_MP_PDF;

const ORIGINE = "https://hympyr-energies.github.io";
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
const ESSAI_DEFAUT = ["quentin.d@hympyr.fr", "andrea.d@hympyr.fr"];
const TENTATIVES_MAX = 3;
const POLICES = "https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/poppins/";

type Bareme = { id: number; date_application: string; groupes: string[]; prix: Record<string, number>; annule_le: string | null };
type Marche = { id: number; slug: string; groupe: string; nom: string; reference: string; debut: string; fin: string | null; lignes: unknown[];
  config: Record<string, unknown>; destinataires: string[]; copies: string[]; mode: string; valide_le: string | null };
type Envoi = { cible: "client" | "essai" | "equipe"; declencheur: "admin" | "auto"; periode?: string; a: string[]; cci: string[]; par: string; uid?: string | null; ecarts?: unknown[]; gestes?: Record<string, number> };

const rest = (chemin: string, init: RequestInit = {}) =>
  fetch(`${ENV.url}/rest/v1${chemin}`, { ...init, headers: { apikey: ENV.serveur, Authorization: "Bearer " + ENV.serveur, "Content-Type": "application/json", ...(init.headers ?? {}) } });
async function lire<T>(chemin: string): Promise<T[]> {
  const r = await rest(chemin);
  if (!r.ok) throw new Error(`Lecture impossible (${r.status}) : ${(await r.text()).slice(0, 150)}`);
  return await r.json();
}
const enB64 = (o: Uint8Array) => { let s = ""; for (let i = 0; i < o.length; i += 0x8000) s += String.fromCharCode(...o.subarray(i, i + 0x8000)); return btoa(s); };

let polices: (string | null)[] | null = null;
async function fabriquerPdf(marche: Marche, bareme: Bareme, lignes: unknown[]): Promise<string> {
  polices ??= await Promise.all(["Poppins-Regular.ttf", "Poppins-SemiBold.ttf", "Poppins-Bold.ttf"].map(async (f) => {
    try { const r = await fetch(POLICES + f); return r.ok ? enB64(new Uint8Array(await r.arrayBuffer())) : null; } catch { return null; }
  }));
  const uri: string = PDF.dessiner(jsPDF, M, { marche, bareme, lignes }, { polices, logo: LOGO }).output("datauristring");
  return uri.slice(uri.indexOf(",") + 1);
}

async function envoyerMail(sujet: string, html: string, a: string[], cci: string[], pdf: { nom: string; base64: string } | null): Promise<string> {
  if (!ENV.msTenant || !ENV.msClient || !ENV.msSecret) return "Secrets Microsoft 365 absents (MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET).";
  const t = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(ENV.msTenant)}/oauth2/v2.0/token`, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: ENV.msClient, client_secret: ENV.msSecret, scope: "https://graph.microsoft.com/.default", grant_type: "client_credentials" }),
  });
  if (!t.ok) return `Microsoft 365 refuse la connexion de l'application (${t.status}) : secret expiré ou identifiants faux.`;
  const { access_token } = await t.json();
  const adresses = (l: string[]) => l.map((address) => ({ emailAddress: { address } }));
  const r = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(ENV.expediteur)}/sendMail`, {
    method: "POST", headers: { Authorization: "Bearer " + access_token, "Content-Type": "application/json" },
    body: JSON.stringify({
      message: { subject: sujet, body: { contentType: "HTML", content: html }, toRecipients: adresses(a), bccRecipients: adresses(cci),
        attachments: [...(pdf ? [{ "@odata.type": "#microsoft.graph.fileAttachment", name: pdf.nom, contentType: "application/pdf", contentBytes: pdf.base64 }] : []), ...piecesSignature()] },
      saveToSentItems: true,
    }),
  });
  return r.status === 202 ? "" : `Microsoft 365 a refusé l'envoi (${r.status}) : ${(await r.text()).slice(0, 300)}`;
}

/* un envoi : réserver la ligne du journal (la base refuse sans accord), composer, envoyer, noter */
async function envoyer(m: Marche, b: Bareme, e: Envoi): Promise<{ statut: string; message?: string; sujet?: string }> {
  if (e.cible === "client" && !m.valide_le) return { statut: "refuse", message: "Accord de la direction non enregistré pour ce marché." };
  const lignes = M.calculer(m, b, e.gestes ?? {});
  // deno-lint-ignore no-explicit-any
  if (lignes.some((l: any) => l.net_ht === null)) return { statut: "refuse", message: "Il manque un prix dans le barème pour ce marché." };
  const ins = await rest("/gt_mp_envois", { method: "POST", headers: { Prefer: "return=representation" },
    body: JSON.stringify({ marche_id: m.id, bareme_id: b.id, cible: e.cible, declencheur: e.declencheur, periode: e.periode ?? null, destinataires: e.a, copies: e.cci, prix: lignes, par_email: e.par }) });
  if (ins.status === 409) return { statut: "deja_envoye", message: "Envoi déjà en cours ou fait." };
  if (!ins.ok) return { statut: "refuse", message: "Envoi refusé par la base : " + (await ins.text()).slice(0, 200) };
  const id = (await ins.json())[0].id;
  let erreur = "", sujet = "";
  try {
    const mail = MAIL.composer(M, { marche: m, bareme: b, lignes, cible: e.cible, ecarts: e.ecarts, images: "cid" });
    sujet = mail.sujet;
    erreur = await envoyerMail(sujet, mail.html, e.a, e.cci, { nom: M.nomFichier(m, b), base64: await fabriquerPdf(m, b, lignes) });
  } catch (x) { erreur = "Erreur pendant l'envoi : " + String((x as Error).message ?? x).slice(0, 200); }
  await rest(`/gt_mp_envois?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ statut: erreur ? "echec" : "envoye", message: erreur || null, sujet, traite_le: new Date().toISOString() }) });
  if (!erreur && e.cible === "client") {
    await rest("/gt_journal", { method: "POST", body: JSON.stringify({ par: e.uid ?? null, par_email: e.par, action: "mp_envoi", detail: { nom: m.nom, date: b.date_application, a: e.a, declencheur: e.declencheur } }) });
  }
  return erreur ? { statut: "echec", message: erreur } : { statut: "envoye", sujet };
}

const baremes = () => lire<Bareme>("/gt_mp_baremes?annule_le=is.null&select=*&order=date_application.desc,id.desc&limit=60");
async function essaiA(): Promise<string[]> {
  const x = await lire<{ essai_a: string[] }>("/gt_cli_reglages?id=eq.1&select=essai_a").catch(() => []);
  const l = (x[0]?.essai_a ?? []).map((m) => String(m).trim().toLowerCase()).filter((m) => INTERNE.test(m));
  return l.length ? l : ESSAI_DEFAUT;
}

/* ---------- B. passage planifié ---------- */
async function planifie(): Promise<Record<string, unknown>> {
  const t = M.maintenantParis();
  const marches = await lire<Marche>("/gt_mp_marches?mode=eq.auto&valide_le=not.is.null&select=*&order=ordre");
  if (!marches.length) return { ok: true, statut: "aucun_marche" };
  await rest(`/gt_mp_envois?statut=eq.en_cours&cree_le=lt.${new Date(Date.now() - 6e5).toISOString()}`, { method: "PATCH", body: JSON.stringify({ statut: "echec", message: "Interrompu avant la fin." }) });
  const l = await baremes(), resultats: Record<string, unknown>[] = [];
  for (const m of marches) {
    try { resultats.push({ marche: m.nom, ...(await unMarche(m, l, t)) }); }
    catch (x) { resultats.push({ marche: m.nom, statut: "erreur", message: String((x as Error).message ?? x).slice(0, 200) }); }
  }
  return { ok: true, jour: t.jour, resultats };
}
async function unMarche(m: Marche, l: Bareme[], t: { jour: string; min: number }) {
  const { bareme: b, motif, periode } = M.aEnvoyer(m, l, t);
  if (!b) return { statut: motif };
  const faits = await lire<{ cible: string; statut: string; declencheur: string; bareme_id: number; periode: string | null }>(
    `/gt_mp_envois?marche_id=eq.${m.id}&or=(bareme_id.eq.${b.id},periode.eq.${encodeURIComponent(periode)})&select=cible,statut,declencheur,bareme_id,periode`);
  if (faits.some((x) => x.cible === "client" && x.statut !== "echec")) return { statut: "deja_envoye" };
  if (faits.some((x) => x.cible === "equipe" && x.statut !== "echec" && x.bareme_id === b.id)) return { statut: "a_verifier" };
  if (faits.filter((x) => x.declencheur === "auto" && x.statut === "echec").length >= TENTATIVES_MAX) return { statut: "abandon" };
  const prec = M.baremeAvant(l, m.groupe, b);
  // deno-lint-ignore no-explicit-any
  const ecarts = M.ecarts(b.prix, prec?.prix).filter((x: any) => (m.lignes as any[]).some((y) => y.produit === x.k));
  const base = { declencheur: "auto" as const, periode, par: "envoi automatique" };
  if (ecarts.length) return await envoyer(m, b, { ...base, cible: "equipe", a: m.copies.length ? m.copies : await essaiA(), cci: [], ecarts });
  return await envoyer(m, b, { ...base, cible: "client", a: m.destinataires, cci: m.copies });
}

/* ---------- réponse à une demande de cotation ---------- */
async function repondre(m: Marche, b: Bareme | null, corps: Record<string, unknown>, par: string, uid: string | null): Promise<[Record<string, unknown>, number]> {
  const recu = (corps.demande ?? {}) as Record<string, unknown>, cible = corps.cible, t = M.maintenantParis();
  if (cible !== "client" && cible !== "essai") return [{ ok: false, message: "Requête invalide." }, 400];
  const texte = (x: unknown) => typeof x === "string" ? x.trim() : "";
  const offre = recu.type === "offre";
  const d = { type: recu.type, numero: texte(recu.numero), ligne: recu.ligne, quantite: recu.quantite, livraison: recu.livraison, limite: recu.limite, validite: offre ? recu.validite : null,
    geste: offre ? recu.geste ?? 0 : 0, motif: offre ? "" : texte(recu.motif), message: texte(recu.message) };
  const erreurs = M.verifierDemande(m, b, d, t);
  if (erreurs.length) return [{ ok: false, message: erreurs[0] }, 400];
  // le prix relu par la personne est celui qui part : barème ou remises changés entre-temps, la page est périmée
  const ligne = M.ligneDemande(m, b, d);
  if (offre && ligne.net_ht !== corps.net_ht) return [{ ok: false, message: "Le prix a changé : rechargez la page." }, 409];
  if (cible === "client") {
    if (!m.valide_le) return [{ ok: false, message: "Accord de la direction non enregistré : aucun envoi au client." }, 403];
    if (!m.destinataires.length) return [{ ok: false, message: "Aucun destinataire enregistré pour ce lot." }, 400];
    if (M.tropTard(d, t) && corps.tard !== true) return [{ ok: false, statut: "tard", message: "L'heure limite est passée." }, 409];
    const deja = await lire<{ ligne: { id: string } }>(`/gt_mp_demandes?marche_id=eq.${m.id}&numero=eq.${encodeURIComponent(d.numero)}&cible=eq.client&statut=neq.echec&select=ligne`);
    if (deja.some((x) => x.ligne.id === d.ligne) && corps.renvoi !== true) return [{ ok: false, statut: "deja_envoye", message: "Une réponse est déjà partie pour cette demande et ce site." }, 409];
  }
  const a = cible === "essai" ? await essaiA() : m.destinataires, cci = cible === "client" ? m.copies : [];
  const ins = await rest("/gt_mp_demandes", { method: "POST", headers: { Prefer: "return=representation" },
    body: JSON.stringify({ marche_id: m.id, bareme_id: offre ? b!.id : null, cible, type: d.type, numero: d.numero, ligne: offre ? ligne : m.lignes.find((x) => (x as { id: string }).id === d.ligne),
      quantite: d.quantite, livraison: d.livraison, limite: d.limite, validite: d.validite, motif: d.motif || null, message: d.message || null, destinataires: a, copies: cci, par_email: par }) });
  if (!ins.ok) return [{ ok: false, message: ins.status === 404 ? "Réponses pas encore installées (SQL 64c)." : "Envoi refusé par la base : " + (await ins.text()).slice(0, 200) }, 502];
  const id = (await ins.json())[0].id;
  let erreur = "", sujet = "";
  try {
    const mail = MAIL.composerReponse(M, { marche: m, demande: d, ligne, cible, images: "cid" });
    sujet = mail.sujet;
    erreur = await envoyerMail(sujet, mail.html, a, cci, null);
  } catch (x) { erreur = "Erreur pendant l'envoi : " + String((x as Error).message ?? x).slice(0, 200); }
  await rest(`/gt_mp_demandes?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ statut: erreur ? "echec" : "envoye", erreur: erreur || null, sujet, traite_le: new Date().toISOString() }) });
  if (!erreur && cible === "client") {
    await rest("/gt_journal", { method: "POST", body: JSON.stringify({ par: uid, par_email: par, action: "mp_demande_reponse", detail: { nom: m.nom, numero: d.numero, type: d.type, site: ligne.site ?? null, produit: ligne.produit, net_ht: offre ? ligne.net_ht : null, a } }) });
  }
  return [{ ok: !erreur, statut: erreur ? "echec" : "envoye", message: erreur || undefined, a }, erreur ? 502 : 200];
}

/* ---------- A. depuis la page ---------- */
async function page(req: Request, corps: Record<string, unknown>): Promise<[Record<string, unknown>, number]> {
  const jeton = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!jeton) return [{ ok: false, message: "Connexion requise." }, 401];
  const h = { apikey: ENV.anon, Authorization: "Bearer " + jeton, "Content-Type": "application/json" };
  const u = await fetch(`${ENV.url}/auth/v1/user`, { headers: h });
  if (!u.ok) return [{ ok: false, message: "Session expirée : reconnectez-vous au portail." }, 401];
  const user = await u.json();
  const adm = await fetch(`${ENV.url}/rest/v1/rpc/gt_est_admin`, { method: "POST", headers: h, body: "{}" });
  if (!adm.ok || (await adm.json()) !== true) return [{ ok: false, message: "Réservé aux administrateurs de la grille tarifaire." }, 403];
  const id = Number(corps.marche_id), action = corps.action;
  if (!Number.isInteger(id) || id <= 0 || (action !== "client" && action !== "essai" && action !== "demande")) return [{ ok: false, message: "Requête invalide." }, 400];
  const m = (await lire<Marche>(`/gt_mp_marches?id=eq.${id}&select=*`))[0];
  if (!m) return [{ ok: false, message: "Marché introuvable." }, 404];
  const b = M.baremeAu(await baremes(), m.groupe, M.maintenantParis().jour) as Bareme | null;
  if (action === "demande") return await repondre(m, b, corps, String(user.email ?? "").toLowerCase(), user.id ?? null);
  // le barème affiché par la page est celui qui part : sinon la page est périmée
  if (!b || b.id !== Number(corps.bareme_id)) return [{ ok: false, message: b ? "Le barème a changé : rechargez la page." : "Aucun barème applicable aujourd'hui." }, 409];
  const par = String(user.email ?? "").toLowerCase();
  if (action === "client") {
    if (!m.valide_le) return [{ ok: false, message: "Accord de la direction non enregistré : aucun envoi au client." }, 403];
    if (!m.destinataires.length) return [{ ok: false, message: "Aucun destinataire enregistré pour ce marché." }, 400];
    const deja = await lire(`/gt_mp_envois?marche_id=eq.${m.id}&bareme_id=eq.${b.id}&cible=eq.client&statut=neq.echec&select=id&limit=1`);
    if (deja.length && corps.renvoi !== true) return [{ ok: false, statut: "deja_envoye", message: "Ce barème est déjà parti chez ce client." }, 409];
  }
  // remises ajoutées au cas par cas dans la page (Tisséo) : lignes du marché seulement, bornées comme les autres remises
  const recus = (corps.gestes ?? {}) as Record<string, unknown>, gestes: Record<string, number> = {};
  for (const l of m.lignes as { id: string }[]) {
    const v = recus[l.id];
    if (v === undefined || v === null || v === 0) continue;
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > M.REMISE_MAX) return [{ ok: false, message: "Remise en plus invalide." }, 400];
    gestes[l.id] = M.arr(v);
  }
  const a = action === "essai" ? await essaiA() : m.destinataires;
  const r = await envoyer(m, b, { cible: action, declencheur: "admin", a, cci: action === "client" ? m.copies : [], par, uid: user.id ?? null, gestes });
  return [{ ok: r.statut === "envoye", ...r, a }, r.statut === "envoye" ? 200 : 502];
}

Deno.serve(async (req) => {
  const cors = { "Access-Control-Allow-Origin": ORIGINE, "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" };
  const json = (corps: unknown, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: { ...cors, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ ok: false, message: "Méthode non autorisée." }, 405);
  let corps: Record<string, unknown> = {};
  try { corps = await req.json(); } catch { /* corps vide */ }
  try {
    const cron = req.headers.get("x-gt-cron");
    if (cron) {
      const v = await rest("/rpc/gt_tp_alerte_jeton_valide", { method: "POST", body: JSON.stringify({ p_jeton: cron }) });
      if (!v.ok || (await v.json()) !== true) return json({ ok: false, message: "Appel non autorisé." }, 401);
      return json(await planifie());
    }
    const [rep, statut] = await page(req, corps);
    return json(rep, statut);
  } catch (x) { return json({ ok: false, message: String((x as Error).message ?? x).slice(0, 200) }, 500); }
});
