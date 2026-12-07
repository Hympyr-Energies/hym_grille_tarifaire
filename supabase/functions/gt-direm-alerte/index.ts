// Fonction Edge « gt-direm-alerte » : envoie un e-mail dès que le ministère publie un nouveau barème DIREM.
//
// Appelée par Supabase Cron (script SQL 35) toutes les 15 minutes, tous les jours en journée : le ministère met
// son fichier à jour le lundi, parfois plus tard. À chaque appel :
//   1. vérifie le jeton de planification (secret « gt_direm_alerte_jeton » du coffre Supabase, contrôlé par la RPC
//      gt_tp_alerte_jeton_valide, réservée au rôle service) : personne d'autre ne peut déclencher un envoi ;
//   2. lit la configuration gt_tp_alerte (active ou non, destinataires @hympyr.fr fixés en base, jamais par l'appelant) ;
//   3. lit le barème sur le site du ministère (même code que gt-direm) ;
//   4. si ce relevé n'a pas encore été signalé, le réserve dans gt_tp_alertes (index unique : jamais deux envois
//      pour le même relevé, même si deux appels se croisent), envoie l'e-mail depuis appro@hympyr.fr par
//      Microsoft 365 (mêmes secrets et même autorisation que gt-envoi), puis note le résultat.
//      En cas d'échec, la ligne passe en « echec » et l'appel suivant réessaie (3 tentatives par relevé).
// Mode test ({ "test": true }, lancé par « select public.gt_tp_alerte_declencher(true) ») : envoie le dernier barème,
// objet préfixé [TEST], sans compter comme envoi du relevé.
//
// Secrets : MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET (déjà posés pour gt-envoi). Facultatif : GT_EXPEDITEUR
// (défaut appro@hympyr.fr). SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont fournies par l'environnement.

import { recupererBareme } from "../gt-direm/bareme.ts";
import { composerMessage } from "./message.mjs";

const ENV = {
  url: (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/$/, ""),
  serveur: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
  msTenant: Deno.env.get("MS_TENANT_ID") ?? "",
  msClient: Deno.env.get("MS_CLIENT_ID") ?? "",
  msSecret: Deno.env.get("MS_CLIENT_SECRET") ?? "",
  expediteur: (Deno.env.get("GT_EXPEDITEUR") ?? "appro@hympyr.fr").toLowerCase(),
};
const TENTATIVES_MAX = 3;

const json = (corps: unknown, statut = 200) =>
  new Response(JSON.stringify(corps), { status: statut, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });

const rest = (chemin: string, init: RequestInit = {}) =>
  fetch(`${ENV.url}/rest/v1${chemin}`, {
    ...init,
    headers: { apikey: ENV.serveur, Authorization: "Bearer " + ENV.serveur, "Content-Type": "application/json", ...(init.headers ?? {}) },
  });

async function envoyer(sujet: string, html: string, a: string[]): Promise<string> {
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
      message: { subject: sujet, body: { contentType: "HTML", content: html }, toRecipients: a.map((address) => ({ emailAddress: { address } })) },
      saveToSentItems: true,
    }),
  });
  if (r.status === 202) return "";
  return `Microsoft 365 a refusé l'envoi (${r.status}) : ${(await r.text()).slice(0, 300)}`;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ ok: false, message: "Méthode non autorisée." }, 405);
  if (!ENV.url || !ENV.serveur) return json({ ok: false, message: "Fonction mal configurée." }, 500);

  // 1. jeton de planification
  const jeton = req.headers.get("x-gt-cron") ?? "";
  const v = await rest("/rpc/gt_tp_alerte_jeton_valide", { method: "POST", body: JSON.stringify({ p_jeton: jeton }) });
  if (!jeton || !v.ok || (await v.json()) !== true) return json({ ok: false, message: "Appel non autorisé." }, 401);
  let corps: { test?: unknown } = {};
  try { corps = await req.json(); } catch { /* corps vide : appel planifié */ }
  const test = corps.test === true;

  // 2. configuration
  const c = await rest("/gt_tp_alerte?id=eq.1&select=actif,destinataires");
  const conf = c.ok ? (await c.json())[0] : null;
  if (!conf) return json({ ok: false, message: "Configuration absente : exécuter le script SQL 35." }, 500);
  const a = [...new Set((conf.destinataires as string[]).map((m) => String(m).toLowerCase()))].filter((m) => /^[^@\s]+@hympyr\.fr$/.test(m));
  if (!test && !conf.actif) return json({ ok: true, statut: "inactif" });
  if (!a.length) return json({ ok: false, message: "Aucun destinataire configuré." }, 400);

  // 3. barème
  const b = await recupererBareme() as { ok: boolean; raison?: string; releve_le: string; lundi: string; ttc: Record<string, number>; precedent: unknown };
  if (!b.ok) return json({ ok: false, statut: "illisible", message: b.raison });

  // 4. déjà signalé ? (seul un relevé plus récent que le dernier envoyé déclenche un envoi)
  if (!test) {
    const d = await rest("/gt_tp_alertes?mode=eq.auto&statut=eq.envoye&select=releve_le&order=releve_le.desc&limit=1");
    const dernier = d.ok ? (await d.json())[0] : null;
    if (dernier && dernier.releve_le >= b.releve_le) return json({ ok: true, statut: "deja_signale", releve_le: b.releve_le });
    const e = await rest(`/gt_tp_alertes?mode=eq.auto&statut=eq.echec&releve_le=eq.${b.releve_le}&select=id`);
    if (e.ok && (await e.json()).length >= TENTATIVES_MAX) return json({ ok: false, statut: "abandon", releve_le: b.releve_le });
  }
  // une réservation restée « en_cours » plus de 10 minutes (fonction interrompue) est rendue à l'essai suivant
  await rest(`/gt_tp_alertes?statut=eq.en_cours&cree_le=lt.${new Date(Date.now() - 6e5).toISOString()}`, {
    method: "PATCH", body: JSON.stringify({ statut: "echec", message: "Interrompu avant la fin." }),
  });
  const res = await rest("/gt_tp_alertes", {
    method: "POST", headers: { Prefer: "return=representation" },
    body: JSON.stringify({ releve_le: b.releve_le, lundi: b.lundi, mode: test ? "test" : "auto", statut: "en_cours", destinataires: a, ttc: b.ttc }),
  });
  if (res.status === 409) return json({ ok: true, statut: "en_cours_ailleurs" }); // un autre appel s'en occupe
  if (!res.ok) return json({ ok: false, message: "Journal des alertes illisible : " + (await res.text()).slice(0, 200) }, 500);
  const ligne = (await res.json())[0];

  // chantiers dont le prix est saisi chaque semaine
  const p = await rest("/gt_tp_parametres?id=eq.1&select=chantiers");
  const chantiers = p.ok ? ((await p.json())[0]?.chantiers ?? []) : [];
  const manuels = (chantiers as { nom: string; lignes: { base: string; palier: string | null }[] }[])
    .flatMap((ch) => ch.lignes.filter((l) => l.base === "MANUEL").map((l) => ch.nom + (l.palier ? ` (${l.palier})` : "")));

  const m = composerMessage(b, manuels, { test });
  const erreur = await envoyer(m.sujet, m.html, a);
  await rest(`/gt_tp_alertes?id=eq.${ligne.id}`, {
    method: "PATCH",
    body: JSON.stringify({ statut: erreur ? "echec" : "envoye", message: erreur || null, sujet: m.sujet, traite_le: new Date().toISOString() }),
  });
  return erreur ? json({ ok: false, statut: "echec", message: erreur }, 502) : json({ ok: true, statut: "envoye", releve_le: b.releve_le, destinataires: a.length, test });
});
