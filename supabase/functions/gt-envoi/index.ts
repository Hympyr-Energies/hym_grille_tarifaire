// Fonction Edge « gt-envoi » : envoie par e-mail le PDF d'une grille tarifaire qui vient d'être enregistrée.
//
// Appelée par la page après « Enregistrer la grille tarifaire ». La page envoie le jeton de session du portail,
// l'identifiant de la grille et le PDF. La fonction :
//   1. valide le jeton auprès de Supabase Auth et vérifie le rôle « admin » sur l'outil (portail_role) ;
//   2. vérifie que la grille existe ;
//   3. envoie le PDF par l'API HTTP de Brevo. Expéditeur, destinataire et copie sont fixés ICI, jamais par la page :
//      la fonction ne peut pas servir à écrire à quelqu'un d'autre ;
//   4. écrit le résultat dans gt_grilles (envoi_statut) et dans l'historique gt_journal.
//
// Pourquoi une API HTTP et pas SMTP : les fonctions Edge Supabase bloquent les ports SMTP sortants 25 et 587.
//
// Secrets à créer dans Supabase > Edge Functions > Secrets (jamais dans le code ni dans le dépôt) :
//   BREVO_API_KEY            clé API Brevo (obligatoire)
//   GT_EXPEDITEUR            facultatif, défaut appro@hympyr.fr (adresse validée dans Brevo)
//   GT_DESTINATAIRE          facultatif, défaut contact@hympyr.fr
//   GT_COPIE                 facultatif, défaut andrea.d@hympyr.fr
// SUPABASE_URL, SUPABASE_ANON_KEY et SUPABASE_SERVICE_ROLE_KEY sont fournies par l'environnement.
//
// Contrat (POST JSON, en-tête Authorization: Bearer <jeton de session>) :
//   { grille_id: number, pdf: string (base64), nom_fichier: string }
//   -> 200 { ok: true, statut: "envoye" }
//   -> 401 session absente ou expirée · 403 pas administrateur de l'outil · 400 requête invalide
//   -> 502 { ok: false, statut: "echec", message } l'e-mail n'est pas parti (la grille reste enregistrée)

const ORIGINE = "https://hympyr-energies.github.io";
const ORIGINES = new Set([ORIGINE, ...(Deno.env.get("GT_ALLOWED_ORIGIN") ?? "").split(",").map((o) => o.trim().replace(/\/$/, "")).filter(Boolean)]);
const PDF_MAX = 3 * 1024 * 1024; // un PDF de grille pèse environ 150 Ko ; au-delà, la requête est suspecte

const ENV = {
  url: (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/$/, ""),
  anon: Deno.env.get("SUPABASE_ANON_KEY") ?? "",
  serveur: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
  brevo: Deno.env.get("BREVO_API_KEY") ?? "",
  expediteur: Deno.env.get("GT_EXPEDITEUR") ?? "appro@hympyr.fr",
  destinataire: Deno.env.get("GT_DESTINATAIRE") ?? "contact@hympyr.fr",
  copie: Deno.env.get("GT_COPIE") ?? "andrea.d@hympyr.fr",
};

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

async function journal(par: string, email: string, detail: Record<string, unknown>) {
  await rest("/gt_journal", { method: "POST", body: JSON.stringify({ par, par_email: email, action: "envoi_email", detail }) }).catch(() => {});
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
  const r = await fetch(`${ENV.url}/rest/v1/rpc/portail_role`, {
    method: "POST",
    headers: { apikey: ENV.anon, Authorization: "Bearer " + jeton, "Content-Type": "application/json" },
    body: JSON.stringify({ p_outil: "grille_tarifaire" }),
  });
  if (!r.ok || (await r.json()) !== "admin") return json({ ok: false, message: "Réservé aux administrateurs de la grille tarifaire." }, 403);

  // 2. requête
  let corps: { grille_id?: unknown; pdf?: unknown; nom_fichier?: unknown };
  try { corps = await req.json(); } catch { return json({ ok: false, message: "Requête invalide." }, 400); }
  const id = Number(corps.grille_id);
  const pdf = typeof corps.pdf === "string" ? corps.pdf.replace(/^data:application\/pdf;[^,]*,/, "") : "";
  const nom = typeof corps.nom_fichier === "string" && /^grille_tarifaire_\d{8}\.pdf$/.test(corps.nom_fichier) ? corps.nom_fichier : "";
  if (!Number.isInteger(id) || id <= 0 || !pdf || !nom) return json({ ok: false, message: "Requête invalide." }, 400);
  if (pdf.length > PDF_MAX * 1.37 || !pdf.startsWith("JVBERi0")) return json({ ok: false, message: "Le fichier joint n'est pas un PDF valide." }, 400); // « %PDF- » en base64

  const g = await rest(`/gt_grilles?id=eq.${id}&select=id,debut,fin,prfod_ttc,prgnr_ttc,ticpe_gnr,ticpe_annee,cree_le`);
  const lignes = g.ok ? await g.json() : [];
  if (!Array.isArray(lignes) || lignes.length !== 1) return json({ ok: false, message: "Grille introuvable." }, 400);
  const grille = lignes[0];

  // 3. envoi
  const periode = `du ${dateFr(grille.debut)} au ${dateFr(grille.fin)}`;
  const html = `<div style="font-family:Poppins,Arial,sans-serif;color:#1D2226;font-size:15px;line-height:1.6">
<p>Bonjour,</p>
<p>Vous trouverez ci-joint la grille tarifaire Hympyr Energies applicable ${echapper(periode)}.</p>
<table style="border-collapse:collapse;margin:16px 0">
<tr><td style="padding:4px 16px 4px 0;color:#5B636A">Prix de référence fioul (PRFOD TTC)</td><td><b>${euros(grille.prfod_ttc)} € / m³</b></td></tr>
<tr><td style="padding:4px 16px 4px 0;color:#5B636A">Prix de référence GNR agricole (PRGNR TTC)</td><td><b>${euros(grille.prgnr_ttc)} € / m³</b></td></tr>
<tr><td style="padding:4px 16px 4px 0;color:#5B636A">Montant TICPE GNR ${echapper(String(grille.ticpe_annee))}</td><td><b>${euros(grille.ticpe_gnr)} € / m³</b></td></tr>
</table>
<p style="color:#5B636A;font-size:13px">Envoi automatique à l'enregistrement de la grille par ${echapper(user.email ?? "")}.</p>
</div>`;

  let statut: "envoye" | "echec" = "echec";
  let message = "";
  if (!ENV.brevo) {
    message = "Envoi non configuré : secret BREVO_API_KEY absent.";
  } else {
    try {
      const b = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: { "api-key": ENV.brevo, "Content-Type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          sender: { email: ENV.expediteur, name: "Hympyr Energies" },
          to: [{ email: ENV.destinataire }],
          cc: [{ email: ENV.copie }],
          subject: `Grille Tarifaire - Hympyr Energies · ${periode}`,
          htmlContent: html,
          attachment: [{ content: pdf, name: nom }],
        }),
      });
      if (b.ok) statut = "envoye";
      else message = `Brevo a refusé l'envoi (${b.status}) : ${(await b.text()).slice(0, 300)}`;
    } catch (e) {
      message = "Brevo injoignable : " + String(e).slice(0, 200);
    }
  }

  // 4. trace
  await rest(`/gt_grilles?id=eq.${id}`, {
    method: "PATCH",
    body: JSON.stringify({ envoi_statut: statut, envoi_le: new Date().toISOString(), envoi_detail: statut === "envoye" ? `À ${ENV.destinataire}, copie ${ENV.copie}` : message }),
  });
  await journal(user.id, (user.email ?? "").toLowerCase(), {
    grille_id: id, statut, de: ENV.expediteur, a: ENV.destinataire, copie: ENV.copie, fichier: nom, ...(message ? { erreur: message } : {}),
  });
  return statut === "envoye" ? json({ ok: true, statut }) : json({ ok: false, statut, message }, 502);
});
