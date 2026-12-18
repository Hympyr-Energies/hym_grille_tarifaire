/* =====================================================================
   Grilles spécifiques · fichier Platt's reçu par e-mail sur appro@ (demande de Quentin du 18/12/2026)
   Module pur (UMD), partagé entre la page et la fonction Edge gt-platts-mail (copie dans partage/,
   contenu identique vérifié par tests/spec.test.mjs).

   Le fournisseur envoie le CSV du jour (GO, FOD, MOGAS, €/$) du lundi au vendredi, entre 8 h 30 et 10 h, sur appro@ ;
   une règle Exchange en met une copie dans la boîte dédiée cotation@hympyr.fr, seule boîte que l'outil lit :
     expéditeur evelyne.bornes@northatlantic.fr (le plus souvent) ou eloise.caille@northatlantic.fr,
     objet « Information » ou « Information Deldossi ».
   La fonction relève cotation@, lit le CSV avec js/spec-platts.js et l'enregistre (gt_platts_mails, SQL 61a).
   Rien n'est écrit dans une cotation : la page propose le fichier, l'administrateur clique « Remplir la cotation »
   puis enregistre, comme pour un import à la main.
   ===================================================================== */
(function (racine, fabrique) {
  const api = fabrique();
  if (typeof module === 'object' && module.exports) module.exports = api; else racine.GT_SPEC_PLATTS_MAIL = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const EXPEDITEURS = ['evelyne.bornes@northatlantic.fr', 'eloise.caille@northatlantic.fr'];
  // 18/12 : la boîte lue est cotation@hympyr.fr. Si l'administrateur M365 fait un transfert (et non une copie ou une
  // redirection, qui gardent l'expéditeur d'origine), l'e-mail arrive « de » appro@ : accepté aussi, avec le même objet.
  const RELAIS = ['appro@hympyr.fr'];
  // objet : « Information », « Information Deldossi », « RE: Information »… ; sans casse ni accents
  const OBJET = /\binformation\b/;
  // les 4 valeurs que les grilles CCJ et Colas utilisent : sans l'une d'elles, le format a changé
  const REQUIS = ['go', 'fod', 'mogas', 'parite'];
  const EXT = /\.(csv|txt)$/i;
  const TAILLE_MAX = 64 * 1024;

  const sans = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  /** Le message est-il un envoi Platt's ? m = { expediteur, objet } ; expediteurs = liste autorisée (défaut EXPEDITEURS). */
  function estPlatts(m, expediteurs) {
    const liste = [...(expediteurs && expediteurs.length ? expediteurs : EXPEDITEURS), ...RELAIS].map((x) => String(x).trim().toLowerCase());
    return liste.includes(String((m && m.expediteur) || '').trim().toLowerCase()) && OBJET.test(sans(m && m.objet));
  }

  /** Pièce jointe à lire parmi celles du message : la première .csv/.txt de taille raisonnable, sinon null. */
  function choisirPiece(pieces) {
    return (pieces || []).find((p) => p && EXT.test(String(p.nom || '')) && !(p.taille > TAILLE_MAX)) || null;
  }

  /** Jour de Paris (AAAA-MM-JJ) d'un instant ISO : la cotation est datée par la réception du mail. */
  function jourParis(iso) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date(iso));
  }

  /**
   * Statut d'un message lu : { statut, alertes }
   *  - 'sans_fichier'   : aucune pièce .csv/.txt ;
   *  - 'format_inconnu' : une des 4 valeurs manque ou sort des bornes (le fournisseur a changé son fichier) ;
   *  - 'recu'           : prêt à être proposé dans l'onglet Cotation.
   * lu = résultat de GT_SPEC_PLATTS.lire(), ou null si pas de pièce.
   */
  function statut(lu) {
    if (!lu) return { statut: 'sans_fichier', alertes: ['Aucun fichier CSV joint à l\'e-mail.'] };
    const manque = REQUIS.filter((k) => !(lu.valeurs && k in lu.valeurs));
    const alertes = [...(lu.alertes || [])];
    if (manque.length) {
      alertes.unshift(`Format inattendu : ${manque.map((k) => ({ go: 'GO', fod: 'FOD', mogas: 'MOGAS', parite: '€/$' })[k]).join(', ')} introuvable. Rien n'est proposé : importez le fichier à la main après vérification.`);
      return { statut: 'format_inconnu', alertes };
    }
    return { statut: 'recu', alertes };
  }

  /**
   * Fichier à proposer dans l'onglet Cotation, ou null.
   * mails = lignes de gt_platts_mails du jour ; manuel = dernier import à la main (localStorage) du jour.
   * Le plus récent l'emporte ; un e-mail au format inconnu n'est jamais proposé (il est signalé à part).
   */
  function aProposer(mails, manuel, jour) {
    const m = (mails || []).filter((x) => x.jour === jour && x.statut === 'recu')
      .sort((a, b) => String(b.recu_le).localeCompare(String(a.recu_le)))[0];
    const dm = m ? {
      source: 'mail', nom: m.piece_nom || 'Fichier Platt\'s', lu_le: m.recu_le, lu_jour: m.jour, valeurs: m.valeurs,
      date: m.date_fichier || null, alertes: m.alertes || [], expediteur: m.expediteur,
      nb: (mails || []).filter((x) => x.jour === jour && x.statut === 'recu').length,
    } : null;
    if (!dm) return manuel || null;
    if (!manuel) return dm;
    return String(manuel.lu_le) > String(dm.lu_le) ? manuel : dm;
  }

  /** Dernier e-mail du jour au format inconnu (ou sans fichier), plus récent que tout fichier valable : à signaler. */
  function anomalie(mails, jour) {
    const l = (mails || []).filter((x) => x.jour === jour).sort((a, b) => String(b.recu_le).localeCompare(String(a.recu_le)));
    return l.length && l[0].statut !== 'recu' ? l[0] : null;
  }

  return { EXPEDITEURS, RELAIS, REQUIS, TAILLE_MAX, estPlatts, choisirPiece, jourParis, statut, aProposer, anomalie };
});
