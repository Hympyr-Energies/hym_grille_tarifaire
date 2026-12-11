// PDF d'une grille spécifique = impression du fichier Excel du client par Excel en ligne (Microsoft 365).
// Décision de Quentin du 11/12/2026 : le PDF est un document commun prévu au contrat, sa forme doit être STRICTEMENT
// celle du fichier du client (mise en page, logo, zones de couleur, zone d'impression, en-têtes et pieds de page).
// On ne redessine donc rien : Excel en ligne convertit le fichier rempli par l'outil.
// Utilisé par gt-spec-pdf (téléchargement depuis la page) et gt-spec-envoi (pièce jointe de l'e-mail).
//
// Déroulé : dépôt du .xlsx dans un dossier temporaire du site SharePoint dédié (permission « Sites.Selected »
// accordée par Justine sur ce seul site, rôle write), GET …/content?format=pdf, puis suppression DÉFINITIVE du fichier
// (permanentDelete : il ne reste pas dans la corbeille ; repli sur DELETE si refusé).
// Secrets : MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET (ceux de gt-envoi) ; MS_SITE facultatif (par défaut le site dédié
// Outilsgrille-Conversions), sous la forme « hympyr.sharepoint.com:/sites/Outilsgrille-Conversions » (ou l'adresse https complète, ou l'identifiant Graph).

const GRAPH = "https://graph.microsoft.com/v1.0";
const DOSSIER = "conversions-temporaires";
export const XLSX_MAX = 2 * 1024 * 1024;

export class ErreurPdf extends Error {
  statut: number;
  constructor(statut: number, message: string) { super(message); this.statut = statut; }
}

const ms = {
  tenant: Deno.env.get("MS_TENANT_ID") ?? "",
  client: Deno.env.get("MS_CLIENT_ID") ?? "",
  secret: Deno.env.get("MS_CLIENT_SECRET") ?? "",
};
// accepte « https://hympyr.sharepoint.com/sites/X », « hympyr.sharepoint.com/sites/X » ou « hympyr.sharepoint.com:/sites/X »
export function siteGraph(brut: string): string {
  const s = brut.trim().replace(/\/+$/, "");
  if (/^[^:/]+,[0-9a-f-]{36},[0-9a-f-]{36}$/i.test(s)) return s;
  const x = /^(?:https?:\/\/)?([^/:]+):?(\/sites\/[^/?#]+)/i.exec(s);
  return x ? `${x[1]}:${x[2]}` : "";
}
// site créé par Justine le 11/12/2026 ; l'adresse n'est pas secrète (seule l'application autorisée y accède)
const SITE = siteGraph(Deno.env.get("MS_SITE") || "https://hympyr.sharepoint.com/sites/Outilsgrille-Conversions");
export const pdfConfigure = () => !!(ms.tenant && ms.client && ms.secret && SITE);

export async function jetonMicrosoft(): Promise<string> {
  const t = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(ms.tenant)}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: ms.client, client_secret: ms.secret, scope: "https://graph.microsoft.com/.default", grant_type: "client_credentials" }),
  });
  if (!t.ok) throw new ErreurPdf(502, `Microsoft 365 refuse la connexion de l'application (${t.status}) : secret expiré ou identifiants faux.`);
  return (await t.json()).access_token;
}

// identifiant Graph du site dédié, mis en cache tant que la fonction vit
let siteId = "";
async function site(jeton: string): Promise<string> {
  if (siteId) return siteId;
  if (!SITE.includes(":")) return (siteId = SITE);
  const r = await fetch(`${GRAPH}/sites/${SITE}?$select=id`, { headers: { Authorization: "Bearer " + jeton } });
  if (r.status === 401 || r.status === 403) throw new ErreurPdf(502, "L'application n'a pas accès au site SharePoint de conversion (permission Sites.Selected à accorder sur ce site).");
  if (!r.ok) throw new ErreurPdf(502, `Site SharePoint de conversion introuvable (${r.status}) : vérifier le secret MS_SITE.`);
  return (siteId = (await r.json()).id);
}

/** Convertit un .xlsx (octets) en PDF par Excel en ligne. Lève ErreurPdf. */
export async function convertirPdf(octets: Uint8Array, jeton?: string): Promise<Uint8Array> {
  if (!pdfConfigure()) throw new ErreurPdf(503, "PDF pas encore configuré : le site SharePoint de conversion n'est pas branché (secret MS_SITE).");
  if (octets.length > XLSX_MAX) throw new ErreurPdf(400, "Fichier Excel trop lourd pour la conversion (2 Mo au plus).");
  if (octets[0] !== 0x50 || octets[1] !== 0x4b) throw new ErreurPdf(400, "Ce n'est pas un fichier Excel (.xlsx).");
  const j = jeton || await jetonMicrosoft();
  const sid = await site(j);
  const auth = { Authorization: "Bearer " + j };
  let itemId = "";
  try {
    // dépôt temporaire, nom aléatoire : deux conversions simultanées ne se gênent pas
    const up = await fetch(`${GRAPH}/sites/${sid}/drive/root:/${DOSSIER}/${crypto.randomUUID()}.xlsx:/content`, {
      method: "PUT",
      headers: { ...auth, "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
      body: octets,
    });
    if (up.status === 401 || up.status === 403) throw new ErreurPdf(502, "SharePoint refuse le dépôt du fichier : l'application doit avoir le rôle « write » sur le site de conversion.");
    if (!up.ok) throw new ErreurPdf(502, `Dépôt du fichier refusé par SharePoint (${up.status}) : ${(await up.text()).slice(0, 200)}`);
    itemId = (await up.json()).id;
    // conversion : Graph répond 302 vers une adresse pré-authentifiée de quelques minutes
    const cv = await fetch(`${GRAPH}/sites/${sid}/drive/items/${itemId}/content?format=pdf`, { headers: auth, redirect: "manual" });
    let pdf: Response;
    if (cv.status >= 300 && cv.status < 400) {
      const loc = cv.headers.get("location");
      if (!loc) throw new ErreurPdf(502, "Conversion PDF : adresse de téléchargement absente.");
      pdf = await fetch(loc);
    } else pdf = cv;
    if (!pdf.ok) throw new ErreurPdf(502, `Conversion PDF refusée par Microsoft 365 (${pdf.status}) : ${(await pdf.text()).slice(0, 200)}`);
    const sortie = new Uint8Array(await pdf.arrayBuffer());
    if (sortie.length < 5 || String.fromCharCode(...sortie.subarray(0, 5)) !== "%PDF-") throw new ErreurPdf(502, "Conversion PDF : Microsoft 365 n'a pas renvoyé un PDF.");
    return sortie;
  } catch (e) {
    if (e instanceof ErreurPdf) throw e;
    throw new ErreurPdf(502, "Conversion PDF impossible : Microsoft 365 ne répond pas.");
  } finally {
    // le fichier du client ne reste jamais sur SharePoint, pas même dans la corbeille
    if (itemId) {
      const p = await fetch(`${GRAPH}/sites/${sid}/drive/items/${itemId}/permanentDelete`, { method: "POST", headers: auth }).catch(() => null);
      if (!p || !p.ok) await fetch(`${GRAPH}/sites/${sid}/drive/items/${itemId}`, { method: "DELETE", headers: auth }).catch(() => {});
    }
  }
}
