// Composition de l'e-mail client : le code vit dans js/cli-mail.js (partagé avec l'aperçu de l'éditeur, copie dans partage/).
// Ce fichier garde l'ancien point d'entrée pour la fonction Edge (Deno : variable globale) et les tests (Node : module CommonJS).
import * as M from "./partage/cli-mail.js";

const mail = () => globalThis.GT_CLI_MAIL ?? M.default;
export function composerMessageClient(C, d) {
  return mail().composer(C, d);
}
