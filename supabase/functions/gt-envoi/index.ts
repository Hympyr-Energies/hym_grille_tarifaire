// Fonction Edge « gt-envoi » : envoie le PDF d'une grille tarifaire par e-mail aux équipes internes Hympyr.
//
// Appelée par la page après « Enregistrer la grille tarifaire » (case « Envoyer à l'équipe » cochée) ou par le
// bouton « Envoyer par e-mail » d'une grille. La page envoie le jeton de session du portail, l'identifiant de la
// grille, le PDF (généré par la page, identique au bouton « Télécharger le PDF »), le motif, la grille de comparaison
// (celle du PDF) et un commentaire facultatif de la direction. La fonction :
//   1. valide le jeton auprès de Supabase Auth ;
//   2. lit les destinataires avec la RPC gt_destinataires() appelée AVEC CE JETON : la base refuse un non-admin
//      (42501) et calcule elle-même la liste (collaborateurs actifs ayant accès à l'outil, @hympyr.fr uniquement).
//      La page ne choisit jamais les destinataires : la fonction ne peut pas servir à écrire à quelqu'un d'autre ;
//   3. compose le message : commentaire (texte simple, échappé) en encadré, puis les prix de référence avec leur
//      variation par rapport à la grille de comparaison, relue en base (la page ne transmet que son identifiant) ;
//      envoie le PDF par Microsoft 365 (Graph) depuis la boîte appro@hympyr.fr ;
//      destinataires en copie cachée (pas de « répondre à tous » à 12 personnes), destinataire visible = l'expéditeur ;
//   4. écrit le résultat dans gt_grilles (envoi_statut) et dans l'historique gt_journal.
//
// Pourquoi une API HTTP et pas SMTP : les fonctions Edge Supabase bloquent les ports SMTP sortants 25 et 587.
//
// Secrets (Supabase > Edge Functions > Secrets, jamais dans le code ni dans le dépôt) :
//   MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET (obligatoires)
//     -> application Entra SANS permission d'API, autorisée à envoyer depuis la seule boîte expéditrice par le
//        RBAC Exchange « Application Mail.Send » sur un périmètre limité à appro@ (voir README).
//   GT_EXPEDITEUR               facultatif, défaut appro@hympyr.fr
//   GT_ALLOWED_ORIGIN           facultatif, origines supplémentaires séparées par des virgules (tests)
// SUPABASE_URL, SUPABASE_ANON_KEY et SUPABASE_SERVICE_ROLE_KEY sont fournies par l'environnement.
//
// Contrat (POST JSON, en-tête Authorization: Bearer <jeton de session>) :
//   { grille_id: number, pdf: string (base64), nom_fichier: string, motif?: "nouvelle" | "modification" | "renvoi",
//     precedente_id?: number, commentaire?: string (1 000 caractères au plus) }
//   -> 200 { ok: true, statut: "envoye", nb: number }
//   -> 401 session absente ou expirée · 403 pas administrateur de l'outil · 400 requête invalide
//   -> 502 { ok: false, statut: "echec", message } l'e-mail n'est pas parti (la grille reste enregistrée)

const ORIGINE = "https://hympyr-energies.github.io";
const ORIGINES = new Set([ORIGINE, ...(Deno.env.get("GT_ALLOWED_ORIGIN") ?? "").split(",").map((o) => o.trim().replace(/\/$/, "")).filter(Boolean)]);
const PDF_MAX = 3 * 1024 * 1024; // Graph refuse au-delà de 3 Mo en envoi direct ; un PDF de grille pèse ~200 Ko
const COMMENTAIRE_MAX = 1000;
const DEST_MAX = 100; // garde-fou : au-delà, la liste est anormale (Hympyr : 12 personnes en décembre 2026)

const ENV = {
  url: (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/$/, ""),
  anon: Deno.env.get("SUPABASE_ANON_KEY") ?? "",
  serveur: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
  msTenant: Deno.env.get("MS_TENANT_ID") ?? "",
  msClient: Deno.env.get("MS_CLIENT_ID") ?? "",
  msSecret: Deno.env.get("MS_CLIENT_SECRET") ?? "",
  expediteur: (Deno.env.get("GT_EXPEDITEUR") ?? "appro@hympyr.fr").toLowerCase(),
};
const CONFIGURE = !!(ENV.msTenant && ENV.msClient && ENV.msSecret);

type Motif = "nouvelle" | "modification" | "renvoi";
type Envoi = { sujet: string; html: string; bcc: string[]; pdf: string; nom: string };

const entetes = (req: Request, extra: Record<string, string> = {}) => {
  const o = req.headers.get("origin") ?? "";
  return {
    "Access-Control-Allow-Origin": ORIGINES.has(o) ? o : ORIGINE,
    "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
    "Cache-Control": "no-store",
    ...extra,
  };
};

const rest = (chemin: string, init: RequestInit = {}) =>
  fetch(`${ENV.url}/rest/v1${chemin}`, {
    ...init,
    headers: { apikey: ENV.serveur, Authorization: "Bearer " + ENV.serveur, "Content-Type": "application/json", ...(init.headers ?? {}) },
  });

const dateFr = (iso: string) => { const [a, m, j] = iso.slice(0, 10).split("-"); return `${j}/${m}/${a}`; };
const echapper = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const euros = (n: number) => Number(n).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// Variation en € / m³ : vert = hausse, rouge = baisse (même code couleur que l'outil et le PDF).
const variation = (apres: number, avant: number | null) => {
  if (avant === null || !Number.isFinite(avant)) return "";
  const d = Math.round((Number(apres) - Number(avant)) * 100) / 100;
  if (d === 0) return `<span style="color:#5B636A">= inchangé</span>`;
  return d > 0
    ? `<span style="color:#13774A;font-weight:600">▲ +${euros(d)} €</span>`
    : `<span style="color:#B42318;font-weight:600">▼ −${euros(-d)} €</span>`;
};

/* ---------- envoi : renvoie "" si l'e-mail est parti, sinon le message d'erreur ---------- */

// Microsoft 365 : jeton applicatif (client credentials), puis sendMail au nom de la boîte expéditrice.
// La copie part dans « Éléments envoyés » de appro@ : trace consultable par l'équipe sans passer par l'outil.
async function envoyerMicrosoft(e: Envoi): Promise<string> {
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
        subject: e.sujet,
        body: { contentType: "HTML", content: e.html },
        toRecipients: [{ emailAddress: { address: ENV.expediteur } }],
        bccRecipients: e.bcc.map((address) => ({ emailAddress: { address } })),
        attachments: [{ "@odata.type": "#microsoft.graph.fileAttachment", name: e.nom, contentType: "application/pdf", contentBytes: e.pdf }],
      },
      saveToSentItems: true,
    }),
  });
  if (r.status === 202) return "";
  const txt = (await r.text()).slice(0, 300);
  if (r.status === 403) return `Microsoft 365 refuse l'envoi depuis ${ENV.expediteur} (403) : permission Mail.Send ou stratégie d'accès à vérifier. ${txt}`;
  return `Microsoft 365 a refusé l'envoi (${r.status}) : ${txt}`;
}

Deno.serve(async (req) => {
  const json = (corps: unknown, statut = 200) =>
    new Response(JSON.stringify(corps), { status: statut, headers: entetes(req, { "Content-Type": "application/json" }) });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: entetes(req) });
  if (req.method !== "POST") return json({ ok: false, message: "Méthode non autorisée." }, 405);
  if (!ENV.url || !ENV.anon || !ENV.serveur) return json({ ok: false, message: "Fonction mal configurée." }, 500);

  // 1. qui appelle ?
  const jeton = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!jeton) return json({ ok: false, message: "Connexion requise." }, 401);
  const u = await fetch(`${ENV.url}/auth/v1/user`, { headers: { apikey: ENV.anon, Authorization: "Bearer " + jeton } });
  if (!u.ok) return json({ ok: false, message: "Session expirée : reconnectez-vous au portail." }, 401);
  const user = await u.json();

  // 2. destinataires, calculés par la base avec les droits de l'appelant (refus si pas admin)
  const d = await fetch(`${ENV.url}/rest/v1/rpc/gt_destinataires`, {
    method: "POST",
    headers: { apikey: ENV.anon, Authorization: "Bearer " + jeton, "Content-Type": "application/json" },
    body: "{}",
  });
  if (!d.ok) {
    const err = await d.json().catch(() => ({}));
    if (err?.code === "42501") return json({ ok: false, message: "Réservé aux administrateurs de la grille tarifaire." }, 403);
    if (err?.code === "PGRST202") return json({ ok: false, message: "Envoi pas encore installé : exécuter le script SQL 23." }, 500);
    return json({ ok: false, message: "Liste des destinataires illisible." }, 500);
  }
  const bcc = [...new Set((await d.json() as { email: string }[]).map((x) => String(x.email).toLowerCase()))]
    .filter((m) => /^[^@\s]+@hympyr\.fr$/.test(m)); // double garde-fou après celui de la base
  if (!bcc.length) return json({ ok: false, message: "Aucun destinataire : personne n'a accès à l'outil." }, 400);
  if (bcc.length > DEST_MAX) return json({ ok: false, message: `Liste anormale (${bcc.length} destinataires) : envoi bloqué.` }, 400);

  // 3. requête
  let corps: { grille_id?: unknown; pdf?: unknown; nom_fichier?: unknown; motif?: unknown; precedente_id?: unknown; commentaire?: unknown };
  try { corps = await req.json(); } catch { return json({ ok: false, message: "Requête invalide." }, 400); }
  const id = Number(corps.grille_id);
  const pdf = typeof corps.pdf === "string" ? corps.pdf.replace(/^data:application\/pdf;[^,]*,/, "") : "";
  const nom = typeof corps.nom_fichier === "string" && /^grille_tarifaire_\d{8}\.pdf$/.test(corps.nom_fichier) ? corps.nom_fichier : "";
  const motif: Motif = corps.motif === "modification" || corps.motif === "renvoi" ? corps.motif : "nouvelle";
  if (!Number.isInteger(id) || id <= 0 || !pdf || !nom) return json({ ok: false, message: "Requête invalide." }, 400);
  // Texte simple : retours à la ligne normalisés, caractères de contrôle retirés, échappé plus bas.
  const commentaire = typeof corps.commentaire === "string"
    ? corps.commentaire.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "").replace(/\n{3,}/g, "\n\n").trim()
    : "";
  if (commentaire.length > COMMENTAIRE_MAX) return json({ ok: false, message: `Commentaire trop long (${COMMENTAIRE_MAX} caractères au plus).` }, 400);
  const precId = Number(corps.precedente_id);
  if (pdf.length > PDF_MAX * 1.37 || !pdf.startsWith("JVBERi0")) return json({ ok: false, message: "Le fichier joint n'est pas un PDF valide." }, 400); // « %PDF- » en base64

  const g = await rest(`/gt_grilles?id=eq.${id}&select=id,debut,fin,prfod_ttc,prgnr_ttc,ticpe_gnr,ticpe_annee`);
  const lignes = g.ok ? await g.json() : [];
  if (!Array.isArray(lignes) || lignes.length !== 1) return json({ ok: false, message: "Grille introuvable." }, 400);
  const grille = lignes[0];
  let prec: { debut: string; fin: string; prfod_ttc: number; prgnr_ttc: number } | null = null;
  if (Number.isInteger(precId) && precId > 0 && precId !== id) {
    const p = await rest(`/gt_grilles?id=eq.${precId}&select=debut,fin,prfod_ttc,prgnr_ttc`);
    const pl = p.ok ? await p.json() : [];
    if (Array.isArray(pl) && pl.length === 1) prec = pl[0];
  }

  // 4. message
  const periode = `du ${dateFr(grille.debut)} au ${dateFr(grille.fin)}`;
  const prefixe = motif === "modification" ? "Rectificatif · " : "";
  const intro = motif === "modification"
    ? `La grille tarifaire Hympyr Energies applicable ${echapper(periode)} a été <b>corrigée</b>. Elle remplace la version reçue précédemment.`
    : `Vous trouverez ci-joint la grille tarifaire Hympyr Energies applicable ${echapper(periode)}.`;
  const html = `<div style="font-family:Poppins,Arial,sans-serif;color:#1D2226;font-size:15px;line-height:1.6">
<p>Bonjour,</p>
<p>${intro}</p>
${commentaire ? `<div style="margin:18px 0;padding:14px 18px;border-left:4px solid #0F6E78;background:#EEF6F6;border-radius:6px">
<div style="font-size:12px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:#0F6E78;margin-bottom:6px">Commentaire de la direction</div>
<div style="white-space:normal">${echapper(commentaire).replace(/\n/g, "<br>")}</div></div>` : ""}
<table style="border-collapse:collapse;margin:16px 0">
<tr><td style="padding:4px 16px 4px 0;color:#5B636A">Prix de référence fioul (PRFOD TTC)</td><td style="padding:4px 16px 4px 0"><b>${euros(grille.prfod_ttc)} € / m³</b></td><td>${variation(grille.prfod_ttc, prec ? prec.prfod_ttc : null)}</td></tr>
<tr><td style="padding:4px 16px 4px 0;color:#5B636A">Prix de référence GNR agricole (PRGNR TTC)</td><td style="padding:4px 16px 4px 0"><b>${euros(grille.prgnr_ttc)} € / m³</b></td><td>${variation(grille.prgnr_ttc, prec ? prec.prgnr_ttc : null)}</td></tr>
<tr><td style="padding:4px 16px 4px 0;color:#5B636A">Montant TICPE GNR ${echapper(String(grille.ticpe_annee))}</td><td style="padding:4px 16px 4px 0"><b>${euros(grille.ticpe_gnr)} € / m³</b></td><td></td></tr>
</table>
${prec ? `<p style="color:#5B636A;font-size:13px;margin-top:-6px">Variations par rapport à la grille ${echapper(`du ${dateFr(prec.debut)} au ${dateFr(prec.fin)}`)}.</p>` : ""}
<p>La grille est aussi consultable dans l'outil : <a href="https://hympyr-energies.github.io/hym_grille_tarifaire/" style="color:#0F6E78">Grille tarifaire</a> (portail Hympyr).</p>
<p style="color:#5B636A;font-size:13px">Document interne et confidentiel, à ne pas transmettre aux clients. Envoi automatique par l'outil grille tarifaire, à l'initiative de ${echapper(user.email ?? "")}.</p>
</div>`;
  const envoi: Envoi = { sujet: `${prefixe}Grille tarifaire Hympyr Energies · ${periode}`, html, bcc, pdf, nom };

  let message = "";
  if (!CONFIGURE) message = "Envoi non configuré : secrets Microsoft 365 (MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET) absents.";
  else {
    try { message = await envoyerMicrosoft(envoi); }
    catch (e) { message = "Microsoft 365 injoignable : " + String(e).slice(0, 200); }
  }
  const statut: "envoye" | "echec" = message ? "echec" : "envoye";

  // 5. trace
  const trace = { envoi_statut: statut, envoi_le: new Date().toISOString(), envoi_detail: statut === "envoye" ? `À ${bcc.length} personne${bcc.length > 1 ? "s" : ""} depuis ${ENV.expediteur}` : message };
  // Le commentaire n'est conservé sur la grille que s'il est parti (SQL 25). Sans la colonne, on garde au moins le statut.
  const p1 = await rest(`/gt_grilles?id=eq.${id}`, { method: "PATCH", body: JSON.stringify(statut === "envoye" ? { ...trace, envoi_commentaire: commentaire || null } : trace) });
  if (!p1.ok) await rest(`/gt_grilles?id=eq.${id}`, { method: "PATCH", body: JSON.stringify(trace) });
  await rest("/gt_journal", {
    method: "POST",
    body: JSON.stringify({
      par: user.id, par_email: (user.email ?? "").toLowerCase(), action: "envoi_email",
      detail: { grille_id: id, statut, motif, de: ENV.expediteur, nb: bcc.length, destinataires: bcc, fichier: nom, ...(commentaire ? { commentaire } : {}), ...(prec ? { comparee_a: precId } : {}), ...(message ? { erreur: message } : {}) },
    }),
  }).catch(() => {});
  return statut === "envoye" ? json({ ok: true, statut, nb: bcc.length }) : json({ ok: false, statut, message }, 502);
});
