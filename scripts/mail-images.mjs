// Régénère supabase/functions/<fonction>/partage/mail-images.ts à partir de assets/mail/*.png (images de la signature,
// jointes « en ligne » aux e-mails clients). À relancer si un PNG change : node scripts/mail-images.mjs
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const SIG = require('../js/mail-signature.js');
const racine = new URL('../', import.meta.url);
const lignes = Object.entries(SIG.IMAGES).map(([cle, i]) =>
  `  ${cle}: { cid: ${JSON.stringify(i.cid)}, nom: ${JSON.stringify(i.fichier)}, base64: "${fs.readFileSync(new URL('assets/mail/' + i.fichier, racine)).toString('base64')}" },`);
const ts = `// Généré par scripts/mail-images.mjs depuis assets/mail/ (ne pas modifier à la main ; vérifié par tests/signature.test.mjs).
// Images de la signature des e-mails clients, jointes « en ligne » (cid:) pour qu'Outlook les affiche sans clic.
export const IMAGES_SIGNATURE: Record<string, { cid: string; nom: string; base64: string }> = {
${lignes.join('\n')}
};

/** Pièces jointes Graph « en ligne » à ajouter à message.attachments */
export const piecesSignature = () => Object.values(IMAGES_SIGNATURE).map((i) => ({
  "@odata.type": "#microsoft.graph.fileAttachment", name: i.nom, contentType: "image/png", contentBytes: i.base64, isInline: true, contentId: i.cid,
}));
`;
for (const f of ['gt-clients-envoi', 'gt-spec-envoi', 'gt-mp-envoi']) {
  fs.writeFileSync(new URL(`supabase/functions/${f}/partage/mail-images.ts`, racine), ts);
  fs.copyFileSync(new URL('js/mail-signature.js', racine), new URL(`supabase/functions/${f}/partage/mail-signature.js`, racine));
}
console.log('ok');
