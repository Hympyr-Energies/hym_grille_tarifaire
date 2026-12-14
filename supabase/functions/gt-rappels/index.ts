// Fonction Edge « gt-rappels » : rappels par e-mail programmés par les administrateurs de la grille tarifaire
// (demande de Quentin du 14/12/2026). Expéditeur appro@hympyr.fr (Microsoft 365 Graph, mêmes secrets que gt-envoi),
// destinataires @hympyr.fr seulement.
//
// Deux façons de l'appeler :
//   A. Supabase Cron (SQL 55d), tous les quarts d'heure, en-tête x-gt-cron (jeton du coffre, comme gt-clients-envoi).
//      Pour chaque rappel actif dont l'échéance est arrivée (js/rappels-regles.js : jour prévu, entre l'heure et
//      2 heures après) : une seule vérification par échéance (ligne unique dans gt_rappels_passages) ;
//      condition remplie -> e-mail, sinon « rien » est noté. Un échec est retenté 3 fois au plus.
//   B. La page (écran Rappels), jeton de session d'un administrateur :
//      { action: "essai", rappel: {...} } -> vérifie la condition maintenant et envoie le rappel, objet [ESSAI],
//      à l'administrateur seul (même si la condition n'est pas remplie : l'e-mail le dit).
//
// Déclencheurs (liste fermée, pas de moteur de règles) : voir DECLENCHEURS dans js/rappels-regles.js.
// Remplace les rappels codés en dur de gt-clients-envoi (prix du jour) et gt-spec-envoi (cotation du jour).
// Secrets : MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET ; facultatif GT_EXPEDITEUR (appro@hympyr.fr).

import "./partage/rappels-regles.js"; // copie de js/rappels-regles.js (vérifiée par tests/rappels.test.mjs)

// deno-lint-ignore no-explicit-any
const R = (globalThis as any).GT_RAPPELS;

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

type Rappel = { id?: number; nom: string; note: string; declencheur: string; grilles: string[] | null; recurrence: string; jours: number[];
  jour_mois: number; heure: string; destinataires: string[]; actif: boolean };
type Etat = { vrai: boolean; details: string[] };
type Instant = { jour: string; hm: string; min: number };

const rest = (chemin: string, init: RequestInit = {}) =>
  fetch(`${ENV.url}/rest/v1${chemin}`, {
    ...init,
    headers: { apikey: ENV.serveur, Authorization: "Bearer " + ENV.serveur, "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
async function lire<T>(chemin: string): Promise<T[]> {
  const r = await rest(chemin);
  if (!r.ok) throw new Error(`Lecture impossible (${chemin.split("?")[0]}) : ${(await r.text()).slice(0, 160)}`);
  return await r.json() as T[];
}

/* minuit (heure de Paris) du jour donné, en ISO UTC : 23 h ou 22 h UTC la veille selon l'heure d'été */
function minuitParis(jour: string): string {
  for (const h of [1, 2]) {
    const d = new Date(Date.parse(jour + "T00:00:00Z") - h * 3600e3);
    const p = R.maintenantParis(d);
    if (p.jour === jour && p.hm === "00:00") return d.toISOString();
  }
  return jour + "T00:00:00Z";
}
const q = (iso: string) => encodeURIComponent(iso); // horodatage dans une adresse (« + » du fuseau)

/* ---------- Microsoft 365 ---------- */
let jetonMs: { v: string; exp: number } | null = null;
async function envoyerMail(sujet: string, html: string, a: string[]): Promise<string> {
  if (!ENV.msTenant || !ENV.msClient || !ENV.msSecret) return "Secrets Microsoft 365 absents (MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET).";
  try {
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
      body: JSON.stringify({ message: { subject: sujet, body: { contentType: "HTML", content: html }, toRecipients: a.map((address) => ({ emailAddress: { address } })) }, saveToSentItems: true }),
    });
    if (r.status === 202) return "";
    return `Microsoft 365 a refusé l'envoi (${r.status}) : ${(await r.text()).slice(0, 300)}`;
  } catch (x) {
    return "Microsoft 365 injoignable : " + String((x as Error).message ?? x).slice(0, 200);
  }
}

/* ---------- grilles regardées par un déclencheur (fréquence + choix du rappel + au moins un destinataire) ---------- */
type Cli = { id: number; nom: string; actif: boolean; config: Record<string, unknown>; destinataires: string[] };
type Spec = { id: number; nom: string; modele: string; config: Record<string, unknown>; destinataires: string[] };
async function grilles(r: Rappel) {
  const [clients, specs] = await Promise.all([
    lire<Cli>("/gt_clients?actif=is.true&select=id,nom,actif,config,destinataires&order=ordre"),
    lire<Spec>("/gt_spec?select=id,nom,modele,config,destinataires&order=ordre,id"),
  ]);
  const avecDest = (l: string[] | null) => (l ?? []).some((m) => String(m).includes("@"));
  const cles = new Set((R.grillesPossibles(r.declencheur, clients, specs) as { cle: string }[]).map((g) => g.cle).filter((c) => R.concerne(r, c)));
  return {
    cli: clients.filter((c) => cles.has("cli:" + c.id) && avecDest(c.destinataires)),
    spec: specs.filter((g) => cles.has("spec:" + g.id) && avecDest(g.destinataires)),
  };
}
const ids = (l: { id: number }[]) => l.map((x) => x.id).join(",");
const fr = (n: string, f: "cli" | "spec") => `${n} (${f === "cli" ? "grille personnalisée" : "grille spécifique"})`;

/* ---------- les six déclencheurs ---------- */
async function evaluer(r: Rappel, t: Instant): Promise<Etat> {
  const minuit = minuitParis(t.jour);
  switch (r.declencheur) {
    case "toujours":
      return { vrai: true, details: [] };

    case "jour_non_envoye": { // rien de parti chez le client aujourd'hui (bouton « Envoyer au client » ou envoi auto)
      const g = await grilles(r), d: string[] = [];
      if (g.cli.length) {
        const ok = new Set((await lire<{ client_id: number }>(`/gt_clients_envois?client_id=in.(${ids(g.cli)})&cible=eq.client&statut=eq.envoye&cree_le=gte.${q(minuit)}&select=client_id`)).map((x) => x.client_id));
        g.cli.filter((c) => !ok.has(c.id)).forEach((c) => d.push(fr(c.nom, "cli")));
      }
      if (g.spec.length) {
        const ok = new Set((await lire<{ spec_id: number }>(`/gt_spec_envois?spec_id=in.(${ids(g.spec)})&cible=eq.client&statut=eq.envoye&cree_le=gte.${q(minuit)}&select=spec_id`)).map((x) => x.spec_id));
        g.spec.filter((s) => !ok.has(s.id)).forEach((s) => d.push(fr(s.nom, "spec")));
      }
      return { vrai: d.length > 0, details: d };
    }

    case "saisie_jour": { // prix de base du jour (personnalisées) ou cotation du jour (spécifiques) absents
      const g = await grilles(r), d: string[] = [];
      if (g.cli.length) {
        const j = (await lire<{ bases: Record<string, unknown> | null }>(`/gt_cli_jour?jour=eq.${t.jour}&select=bases`))[0];
        const saisi = !!j?.bases && Object.values(j.bases).some((v) => typeof v === "number");
        if (!saisi) g.cli.forEach((c) => d.push(`${fr(c.nom, "cli")} : prix du jour à saisir`));
      }
      if (g.spec.length) {
        const ok = new Set((await lire<{ spec_id: number }>(`/gt_spec_cotations?spec_id=in.(${ids(g.spec)})&jour=eq.${t.jour}&select=spec_id`)).map((x) => x.spec_id));
        g.spec.filter((s) => !ok.has(s.id)).forEach((s) => d.push(`${fr(s.nom, "spec")} : cotation du jour à enregistrer`));
      }
      return { vrai: d.length > 0, details: d };
    }

    case "hebdo_non_envoye": { // personnalisées : dernier barème DIREM signalé ; spécifiques : semaine en cours
      const g = await grilles(r), d: string[] = [];
      if (g.cli.length) {
        const b = (await lire<{ releve_le: string }>("/gt_tp_alertes?mode=eq.auto&statut=eq.envoye&select=releve_le&order=releve_le.desc&limit=1"))[0];
        if (b) {
          const ok = new Set((await lire<{ client_id: number }>(`/gt_clients_envois?client_id=in.(${ids(g.cli)})&frequence=eq.hebdo&cible=eq.client&statut=eq.envoye&releve_le=gte.${b.releve_le}&select=client_id`)).map((x) => x.client_id));
          g.cli.filter((c) => !ok.has(c.id)).forEach((c) => d.push(`${fr(c.nom, "cli")} : barème du ${R.dateFr(b.releve_le)} pas encore envoyé`));
        }
      }
      if (g.spec.length) {
        const lundi = R.lundiDe(t.jour);
        const ok = new Set((await lire<{ spec_id: number }>(`/gt_spec_envois?spec_id=in.(${ids(g.spec)})&cible=eq.client&statut=eq.envoye&cree_le=gte.${q(minuitParis(lundi))}&select=spec_id`)).map((x) => x.spec_id));
        g.spec.filter((s) => !ok.has(s.id)).forEach((s) => d.push(`${fr(s.nom, "spec")} : semaine du ${R.dateFr(lundi)} pas encore envoyée`));
      }
      return { vrai: d.length > 0, details: d };
    }

    case "interne_absente": { // aucune grille interne pour aujourd'hui (période qui commence aujourd'hui ou après, ou créée aujourd'hui)
      const l = await lire<{ id: number }>(`/gt_grilles?or=(debut.gte.${t.jour},cree_le.gte.${q(`"${minuit}"`)})&select=id&limit=1`);
      return { vrai: !l.length, details: l.length ? [] : [`Aucune grille interne enregistrée pour le ${R.dateFr(t.jour)}`] };
    }

    case "envoi_echec": { // e-mails en échec depuis le passage précédent de ce rappel (24 heures au plus)
      let depuis = new Date(Date.now() - 864e5).toISOString();
      if (r.id) {
        const p = (await lire<{ traite_le: string }>(`/gt_rappels_passages?rappel_id=eq.${r.id}&essai=is.false&traite_le=not.is.null&select=traite_le&order=traite_le.desc&limit=1`))[0];
        if (p && p.traite_le > depuis) depuis = p.traite_le;
      }
      const [cli, spec, gi, noms, nomsS] = await Promise.all([
        lire<{ client_id: number; cible: string; message: string | null }>(`/gt_clients_envois?statut=eq.echec&cree_le=gte.${q(depuis)}&select=client_id,cible,message&order=cree_le`),
        lire<{ spec_id: number; cible: string; message: string | null }>(`/gt_spec_envois?statut=eq.echec&cree_le=gte.${q(depuis)}&select=spec_id,cible,message&order=cree_le`),
        lire<{ debut: string; envoi_detail: string | null }>(`/gt_grilles?envoi_statut=eq.echec&envoi_le=gte.${q(depuis)}&select=debut,envoi_detail`),
        lire<{ id: number; nom: string }>("/gt_clients?select=id,nom"),
        lire<{ id: number; nom: string }>("/gt_spec?select=id,nom"),
      ]);
      const nom = (l: { id: number; nom: string }[], id: number) => l.find((x) => x.id === id)?.nom ?? `n° ${id}`;
      const msg = (m: string | null) => m ? ` : ${m.slice(0, 160)}` : "";
      const d = [
        ...gi.map((x) => `Grille interne du ${R.dateFr(x.debut)}${msg(x.envoi_detail)}`),
        ...cli.map((x) => `${fr(nom(noms, x.client_id), "cli")}, envoi ${x.cible}${msg(x.message)}`),
        ...spec.map((x) => `${fr(nom(nomsS, x.spec_id), "spec")}, envoi ${x.cible}${msg(x.message)}`),
      ];
      return { vrai: d.length > 0, details: d };
    }
  }
  throw new Error("Déclencheur inconnu : " + r.declencheur);
}

/* ---------- A. passage planifié ---------- */
async function planifie(): Promise<Record<string, unknown>> {
  const t: Instant = R.maintenantParis();
  // une réservation restée « en_cours » plus de 10 minutes (fonction interrompue) redevient un échec, donc retentée
  await rest(`/gt_rappels_passages?statut=eq.en_cours&cree_le=lt.${q(new Date(Date.now() - 6e5).toISOString())}`, {
    method: "PATCH", body: JSON.stringify({ statut: "echec", message: "Interrompu avant la fin." }),
  });
  const rappels = await lire<Rappel>("/gt_rappels?actif=is.true&select=*&order=id");
  const resultats: Record<string, unknown>[] = [];
  for (const r of rappels) {
    const periode: string | null = R.echeance(r, t);
    if (!periode) continue;
    try { resultats.push({ rappel: r.nom, periode, ...(await unRappel(r, t, periode)) }); }
    catch (x) { resultats.push({ rappel: r.nom, statut: "erreur", message: String((x as Error).message ?? x).slice(0, 200) }); }
  }
  return { ok: true, jour: t.jour, heure: t.hm, rappels: rappels.length, resultats };
}

async function unRappel(r: Rappel, t: Instant, periode: string): Promise<Record<string, unknown>> {
  const dest = (r.destinataires ?? []).map((m) => m.toLowerCase()).filter((m) => R.INTERNE.test(m));
  // réservation : une seule ligne par rappel et par échéance (contrainte unique) ; un échec est retenté
  const res = await rest("/gt_rappels_passages", { method: "POST", headers: { Prefer: "return=representation" },
    body: JSON.stringify({ rappel_id: r.id, periode, statut: "en_cours", destinataires: dest, par_email: "envoi automatique" }) });
  let ligne: { id: number; tentatives: number };
  if (res.status === 409) {
    const x = (await lire<{ id: number; statut: string; tentatives: number }>(`/gt_rappels_passages?rappel_id=eq.${r.id}&periode=eq.${q(periode)}&select=id,statut,tentatives`))[0];
    if (!x || x.statut !== "echec" || x.tentatives >= TENTATIVES_MAX) return { statut: x ? "deja_traite" : "inconnu" };
    const p = await rest(`/gt_rappels_passages?id=eq.${x.id}&statut=eq.echec`, { method: "PATCH", headers: { Prefer: "return=representation" },
      body: JSON.stringify({ statut: "en_cours", tentatives: x.tentatives + 1, cree_le: new Date().toISOString() }) });
    const l = p.ok ? await p.json() : [];
    if (!l.length) return { statut: "en_cours_ailleurs" };
    ligne = l[0];
  } else if (!res.ok) {
    return { statut: "echec", message: "Journal des rappels illisible : " + (await res.text()).slice(0, 200) };
  } else ligne = (await res.json())[0];

  let statut = "rien", sujet: string | null = null, message: string | null = null, details: string[] = [];
  try {
    const e = await evaluer(r, t);
    details = e.details;
    if (e.vrai) {
      const m = R.composer(r, { jour: t.jour, details });
      sujet = m.sujet;
      message = dest.length ? await envoyerMail(m.sujet, m.html, dest) : "Aucun destinataire @hympyr.fr.";
      statut = message ? "echec" : "envoye";
    }
  } catch (x) {
    statut = "echec"; message = String((x as Error).message ?? x).slice(0, 300);
  }
  await rest(`/gt_rappels_passages?id=eq.${ligne.id}`, { method: "PATCH",
    body: JSON.stringify({ statut, details, sujet, message: message || null, traite_le: new Date().toISOString() }) });
  return { statut, details: details.length, message: message || undefined };
}

/* ---------- B. essai depuis l'outil (administrateur) ---------- */
async function depuisOutil(req: Request, corps: Record<string, unknown>): Promise<[Record<string, unknown>, number]> {
  const jeton = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!jeton || !ENV.anon) return [{ ok: false, message: "Connexion requise." }, 401];
  const u = await fetch(`${ENV.url}/auth/v1/user`, { headers: { apikey: ENV.anon, Authorization: "Bearer " + jeton } });
  if (!u.ok) return [{ ok: false, message: "Session expirée : reconnectez-vous au portail." }, 401];
  const email = String((await u.json()).email ?? "").toLowerCase();
  const adm = await fetch(`${ENV.url}/rest/v1/rpc/gt_est_admin`, { method: "POST", headers: { apikey: ENV.anon, Authorization: "Bearer " + jeton, "Content-Type": "application/json" }, body: "{}" });
  if (!adm.ok || (await adm.json()) !== true) return [{ ok: false, message: "Réservé aux administrateurs de la grille tarifaire." }, 403];
  if (corps.action !== "essai" || !corps.rappel || typeof corps.rappel !== "object") return [{ ok: false, message: "Requête invalide." }, 400];
  if (!R.INTERNE.test(email)) return [{ ok: false, message: "L'essai part à votre adresse : elle doit être en @hympyr.fr." }, 400];

  const r = corps.rappel as Rappel;
  const pbs: string[] = R.verifier(r);
  if (pbs.length) return [{ ok: false, message: pbs[0] }, 400];
  const t: Instant = R.maintenantParis();
  let e: Etat;
  try { e = await evaluer({ ...r, id: Number.isInteger(r.id) ? r.id : undefined }, t); }
  catch (x) { return [{ ok: false, message: String((x as Error).message ?? x).slice(0, 300) }, 502]; }
  const m = R.composer(r, { jour: t.jour, details: e.details, essai: true, condition: e.vrai, par: email });
  const erreur = await envoyerMail(m.sujet, m.html, [email]);
  if (Number.isInteger(r.id)) {
    await rest("/gt_rappels_passages", { method: "POST", body: JSON.stringify({ rappel_id: r.id, periode: "essai-" + new Date().toISOString(), essai: true,
      statut: erreur ? "echec" : e.vrai ? "envoye" : "rien", details: e.details, destinataires: [email], sujet: m.sujet, message: erreur || null, par_email: email, traite_le: new Date().toISOString() }) });
  }
  if (erreur) return [{ ok: false, message: erreur }, 502];
  return [{ ok: true, a: email, condition: e.vrai, details: e.details }, 200];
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
    try { return json(await planifie()); }
    catch (x) { return json({ ok: false, message: String((x as Error).message ?? x).slice(0, 300) }, 500); }
  }
  const [corpsRep, statut] = await depuisOutil(req, corps);
  return json(corpsRep, statut);
});
