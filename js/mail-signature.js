/* Grille tarifaire Hympyr — signature des e-mails envoyés aux clients depuis appro@hympyr.fr (demande de Quentin du 17/12/2026).
   Reprend la signature e-mail Hympyr Energies : nom (ici « L'équipe approvisionnement »), coordonnées, réseaux sociaux,
   « Des outils qui répondent à vos questions ! » et le bandeau de fin (logo, énergies, barre verte) à l'identique.

   Module partagé (UMD) : la page s'en sert pour l'aperçu (images servies par GitHub Pages, assets/mail/), les fonctions Edge
   gt-clients-envoi et gt-spec-envoi pour l'envoi (copies dans supabase/functions/<fonction>/partage/, vérifiées par les tests).
   À l'envoi, les images sont jointes « en ligne » (cid:) : Outlook les affiche sans « Télécharger les images ».

   html({ images })  -> bloc HTML à placer après le texte du message
       images : 'cid' (envoi) ou dossier/URL des PNG (aperçu, défaut 'assets/mail/')
   texte()           -> la même signature en texte brut
   sansNomFinal(corps) -> retire la dernière ligne « L'équipe approvisionnement » du texte (la signature la porte déjà)
   IMAGES            -> { cle: { fichier, cid, largeur, hauteur } } pour joindre les images à l'envoi */
(function (racine, fabrique) {
  const api = fabrique();
  if (typeof module === 'object' && module.exports) module.exports = api; else racine.GT_MAIL_SIGNATURE = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const NOM = "L'équipe approvisionnement";
  const SOCIETE = 'Hympyr Energies';
  const MAIL = 'appro@hympyr.fr';
  const TEL = '05 61 70 03 27';
  const SITE = { libelle: 'www.hympyr.fr', url: 'https://hympyr.fr/' };
  // « Donnez-nous votre avis ici » : ligne affichée seulement quand le lien est renseigné
  const AVIS = '';
  const RESEAUX = [
    { cle: 'linkedin', libelle: 'LinkedIn', url: 'https://www.linkedin.com/company/106211834' },
    { cle: 'instagram', libelle: 'Instagram', url: 'https://www.instagram.com/hympyr/' },
  ];
  const OUTILS = [
    { libelle: 'Est-ce que Hympyr dessert ma zone ?', url: 'https://hympyr.fr/#cpostal' },
    { libelle: "Quelles sont les évolutions des prix de l'énergie ?", url: 'https://hympyr.fr/#prix-carburant' },
    { libelle: 'Quand dois-je commander ?', url: 'https://hympyr.fr/#date-reappro' },
  ];
  const IMAGES = {
    banniere: { fichier: 'banniere.png', cid: 'hympyr-banniere', largeur: 640, hauteur: 66 },
    linkedin: { fichier: 'linkedin.png', cid: 'hympyr-linkedin', largeur: 16, hauteur: 16 },
    instagram: { fichier: 'instagram.png', cid: 'hympyr-instagram', largeur: 16, hauteur: 16 },
  };
  const ALT_BANNIERE = 'HYMPYR · GNR • GAZOLE • SANS PLOMB • ADBLUE • FIOUL • HVO • GRANULÉS DE BOIS • LUBRIFIANTS';

  // couleurs de la charte Hympyr Energies
  const VERT_FONCE = '#073D27', VERT_LIEN = '#1F704F', VERT_BARRE = '#47BB90', TEXTE = '#1D2226';
  const POLICE = 'Poppins,Arial,Helvetica,sans-serif';

  const echapper = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const lien = (url, txt, style = '') => `<a href="${echapper(url)}" style="color:${VERT_LIEN};text-decoration:underline;font-weight:700${style}">${echapper(txt)}</a>`;

  // titre de rubrique souligné d'une barre verte de la largeur du texte (table : Outlook ignore inline-block)
  const titre = (txt) => `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin:22px 0 12px">
<tr><td style="font-family:${POLICE};font-size:16px;font-weight:700;color:${TEXTE};padding:0 0 4px;border-bottom:5px solid ${VERT_BARRE}">${echapper(txt)}</td></tr></table>`;

  function html(opts) {
    const o = opts || {};
    const dossier = o.images === undefined ? 'assets/mail/' : o.images;
    const src = (cle) => (dossier === 'cid' ? `cid:${IMAGES[cle].cid}` : `${dossier}${IMAGES[cle].fichier}`);
    const img = (cle, alt, style) => `<img src="${src(cle)}" width="${IMAGES[cle].largeur}" height="${IMAGES[cle].hauteur}" alt="${echapper(alt)}" style="border:0;outline:none;${style}">`;
    const reseaux = RESEAUX.map((r) => `<td style="padding:0 28px 0 0;font-family:${POLICE};font-size:14px;white-space:nowrap">
<a href="${echapper(r.url)}" style="text-decoration:none">${img(r.cle, r.libelle, 'display:inline-block;vertical-align:-2px;margin-right:6px')}</a>${lien(r.url, r.libelle)}</td>`).join('');
    const outils = OUTILS.map((x) => `<tr><td style="font-family:${POLICE};font-size:14px;line-height:1.7;padding:0">👉&nbsp;${lien(x.url, x.libelle)}</td></tr>`).join('');
    return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin-top:18px;font-family:${POLICE};color:${TEXTE}">
<tr><td style="font-family:${POLICE};font-size:16px;font-weight:700;color:${TEXTE};line-height:1.3">${echapper(NOM)}</td></tr>
<tr><td style="font-family:${POLICE};font-size:12px;color:${TEXTE};line-height:1.4">${echapper(SOCIETE)}</td></tr>
<tr><td style="font-family:${POLICE};font-size:12px;font-weight:700;color:${TEXTE};line-height:1.5;padding-top:12px">
<a href="mailto:${MAIL}" style="color:${TEXTE};text-decoration:none">${MAIL}</a><br>${TEL}<br>${lien(SITE.url, SITE.libelle, ';font-size:12px')}</td></tr>
</table>
${AVIS ? `<p style="font-family:${POLICE};font-size:16px;font-weight:700;color:${TEXTE};margin:24px 0 0">Donnez-nous votre avis ${lien(AVIS, 'ici')}.</p>` : ''}
${titre('Suivez-nous sur nos réseaux sociaux')}
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse"><tr>${reseaux}</tr></table>
${titre('Des outils qui répondent à vos questions !')}
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse">${outils}</table>
<a href="${SITE.url}" style="text-decoration:none">${img('banniere', ALT_BANNIERE, 'display:block;width:100%;max-width:640px;height:auto;margin-top:28px')}</a>`;
  }

  function texte() {
    return [
      NOM, SOCIETE, '', MAIL, TEL, SITE.libelle,
      ...(AVIS ? ['', `Donnez-nous votre avis : ${AVIS}`] : []),
      '', 'Suivez-nous sur nos réseaux sociaux', ...RESEAUX.map((r) => `${r.libelle} : ${r.url}`),
      '', 'Des outils qui répondent à vos questions !', ...OUTILS.map((x) => `${x.libelle} ${x.url}`),
    ].join('\n');
  }

  // « Bien cordialement,\n**L'équipe approvisionnement** » : la signature porte déjà le nom, on ne le répète pas
  const FIN = /\n[ \t]*\*{0,2}[ \t]*l['’]équipe (d['’])?approvisionnement[ \t]*\*{0,2}[ \t]*$/i;
  const sansNomFinal = (corps) => String(corps).replace(/\s+$/, '').replace(FIN, '');

  return { NOM, MAIL, TEL, RESEAUX, OUTILS, IMAGES, AVIS, html, texte, sansNomFinal };
});
