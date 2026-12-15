/* =====================================================================
   Grille tarifaire Hympyr Energies · devis client du simulateur (demande de Quentin du 15/12/2026)
   Fichier pur, partagé par la page (fenêtre « Générer un devis », PDF) et la fonction Edge gt-simu-envoi
   (e-mail qui accompagne le PDF, importé par jsDelivr au commit indiqué dans la fonction).
   - Réglages (table gt_simu_reglages, SQL 58) : génération de devis activée ou non (SQL 59), modes de paiement, types associés (comptant, 3 fois…),
     majoration en % des paiements en plusieurs fois, plafond TTC d'un mode (espèces), mentions de l'entreprise.
   - Montants : la majoration s'ajoute au total TTC de la simulation ; HT = TTC / (1 + TVA) ; TVA = TTC − HT.
   - Document client : aucun indice interne (PRFOD, PRGNR…).
   ===================================================================== */
(function (racine, fabrique) {
  const api = fabrique();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else racine.GT_DEVIS = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const arr = (n, d = 2) => { const f = 10 ** d; return Math.round((+n + Number.EPSILON) * f) / f; };
  const fr = (n, d = 2) => (+n).toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d }).replace(/[\u00a0\u202f]/g, ' ');
  const eur = n => fr(n, 2) + ' €';
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const dateFr = iso => { if (!iso) return ''; const [a, m, j] = String(iso).slice(0, 10).split('-'); return `${j}/${m}/${a}`; };

  const TYPES_ECHELONNES = [{ nom: 'Comptant', echeances: 1, majoration: 0 }, { nom: '3 fois', echeances: 3, majoration: 0 },
    { nom: '5 fois', echeances: 5, majoration: 0 }, { nom: '10 fois', echeances: 10, majoration: 0 }];
  const comptant = () => [{ nom: 'Comptant', echeances: 1, majoration: 0 }];
  /* Valeurs de départ : reprises du gabarit papier (15/12/2026). Modifiables par un administrateur. */
  const DEFAUTS = {
    paiements: [
      { nom: 'Carte bancaire', plafond_ttc: null, types: TYPES_ECHELONNES.map(t => ({ ...t })) },
      { nom: 'Prélèvement', plafond_ttc: null, types: TYPES_ECHELONNES.map(t => ({ ...t })) },
      { nom: 'Chèque', plafond_ttc: null, types: TYPES_ECHELONNES.slice(0, 2).map(t => ({ ...t })) },
      { nom: 'LCR', plafond_ttc: null, types: comptant() },
      { nom: 'Espèces', plafond_ttc: 1000, types: comptant() }
    ],
    entreprise: {
      nom: 'Hympyr Energies',
      forme: 'SAS au capital de 383 877,32 €',
      adresse: '11 allée des Tailladettes', cp_ville: '31620 Labastide-Saint-Sernin',
      tel: '05 61 70 03 27', email: 'contact@hympyr.fr', site: 'hympyr.fr',
      rcs: 'RCS 404 734 535', siret: '404 734 535 00036', tva: 'FR06 404 734 535', ape: '4671Z',
      banque: 'Crédit Mutuel Balma', rib: '11899 00119 00020045945 27',
      iban: 'FR76 1189 9001 1900 0200 4594 527', bic: 'CMCIFR2A'
    },
    cgv: 'Conditions générales de vente : nos factures sont réputées payables au comptant net sans escompte. Tout retard de paiement entraînera des pénalités de retard calculées sur la base d\'une fois et demie le taux d\'intérêt légal. Tout recouvrement contentieux donnera lieu à une majoration de 10 % que le débiteur s\'oblige à payer à titre de clause pénale. Réserve de propriété : nous nous réservons la propriété des marchandises jusqu\'au complet paiement du prix par l\'acheteur. Notre droit de revendication porte aussi bien sur les marchandises que sur leur prix si elles ont déjà été revendues (loi du 12 mai 1980).',
    mentions: 'Mentions particulières : fioul oil détaxé aux usages réglementés (arrêté interministériel du 24.04.1970). Interdit notamment comme carburant dans les moteurs de véhicules routiers. La facture concernant la présente livraison doit être conservée pendant un délai de trois ans à la disposition des administrations compétentes.'
  };

  const txt = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
  const nombre = (v, min, max, def) => { const n = typeof v === 'string' ? Number(v.replace(',', '.')) : Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def; };
  /* Réglages lus en base -> réglages complets et propres (valeurs par défaut pour ce qui manque) */
  function normaliser(r) {
    const src = r || {};
    const paiements = (Array.isArray(src.paiements) && src.paiements.length ? src.paiements : DEFAUTS.paiements).map(m => ({
      nom: txt(m.nom, 40),
      plafond_ttc: m.plafond_ttc === null || m.plafond_ttc === undefined || m.plafond_ttc === '' ? null : nombre(m.plafond_ttc, 0, 1e7, null),
      types: (Array.isArray(m.types) && m.types.length ? m.types : comptant()).map(t => ({
        nom: txt(t.nom, 30), echeances: Math.round(nombre(t.echeances, 1, 36, 1)), majoration: arr(nombre(t.majoration, 0, 50, 0), 2)
      })).filter(t => t.nom)
    })).filter(m => m.nom && m.types.length);
    const e = { ...DEFAUTS.entreprise };
    Object.keys(e).forEach(k => { if (src.entreprise && typeof src.entreprise[k] === 'string') e[k] = txt(src.entreprise[k], 120); });
    return {
      devis_actif: src.devis_actif !== false,
      paiements,
      entreprise: e,
      cgv: typeof src.cgv === 'string' ? src.cgv.trim().slice(0, 2000) : DEFAUTS.cgv,
      mentions: typeof src.mentions === 'string' ? src.mentions.trim().slice(0, 1200) : DEFAUTS.mentions
    };
  }
  /* Problèmes bloquants des réglages saisis par un administrateur (liste vide = enregistrable) */
  function verifierReglages(r) {
    const e = [];
    if (!r.paiements.length) e.push('Gardez au moins un mode de paiement.');
    const noms = r.paiements.map(m => m.nom.toLowerCase());
    if (new Set(noms).size !== noms.length) e.push('Deux modes de paiement portent le même nom.');
    r.paiements.forEach(m => {
      const t = m.types.map(x => x.nom.toLowerCase());
      if (new Set(t).size !== t.length) e.push(`${m.nom} : deux types portent le même nom.`);
    });
    return e;
  }
  const trouverMode = (r, mode) => r.paiements.find(m => m.nom === mode) || null;
  const trouverType = (r, mode, type) => { const m = trouverMode(r, mode); return m ? m.types.find(t => t.nom === type) || null : null; };

  /* Montants du devis. v = variante chiffrée de simuler() ; t = type de paiement ; tva en %.
     Lignes HT : produit = total HT de la simulation, majoration = le reste, pour que la somme tombe juste. */
  function montants(v, t, tva = 20) {
    const base = arr(v.total_ttc), maj = t ? arr(t.majoration) : 0;
    const majTtc = arr(base * maj / 100), ttc = arr(base + majTtc);
    const ht = arr(ttc / (1 + tva / 100)), produitHt = arr(v.total_ht), majHt = arr(ht - produitHt);
    const n = t ? t.echeances : 1, part = arr(Math.floor(ttc / n * 100) / 100), derniere = arr(ttc - part * (n - 1));
    return { base_ttc: base, majoration: maj, majoration_ttc: majTtc, majoration_ht: maj ? majHt : 0, produit_ht: maj ? produitHt : ht,
      total_ht: ht, tva: arr(ttc - ht), taux_tva: tva, total_ttc: ttc, echeances: n, echeance: part, derniere };
  }
  /* « 3 échéances : 2 × 500,00 € puis 500,01 € » */
  function texteEcheancier(m) {
    if (m.echeances <= 1) return 'Paiement en une fois : ' + eur(m.total_ttc);
    if (m.derniere === m.echeance) return `${m.echeances} échéances de ${eur(m.echeance)}`;
    return `${m.echeances} échéances : ${m.echeances - 1} × ${eur(m.echeance)} puis ${eur(m.derniere)}`;
  }
  /* Le mode refuse-t-il ce montant ? (espèces : 1 000 € TTC au plus entre un professionnel et un particulier) */
  const horsPlafond = (mode, ttc) => !!(mode && mode.plafond_ttc !== null && ttc > mode.plafond_ttc);

  const CLIENT_CHAMPS = ['civilite', 'nom', 'prenom', 'adresse', 'complement', 'cp', 'ville', 'email', 'tel', 'code'];
  const MAIL_OK = /^[^@\s,;<>"']+@[^@\s,;<>"']+\.[a-z]{2,}$/i;
  function nettoyerClient(c) {
    const o = {}; CLIENT_CHAMPS.forEach(k => { o[k] = txt(c && c[k], k === 'adresse' || k === 'complement' ? 90 : 60); });
    o.email = o.email.toLowerCase(); o.nom = o.nom.toUpperCase();
    return o;
  }
  /* Champs manquants ou faux : { champ: message } */
  function verifierClient(c) {
    const e = {};
    if (!c.nom) e.nom = 'Nom obligatoire';
    if (c.civilite !== 'Société' && !c.prenom) e.prenom = 'Prénom obligatoire';
    if (!c.adresse) e.adresse = 'Adresse de livraison obligatoire';
    if (!/^\d{5}$/.test(c.cp)) e.cp = 'Code postal à 5 chiffres';
    if (!c.ville) e.ville = 'Ville obligatoire';
    if (c.email && !MAIL_OK.test(c.email)) e.email = 'E-mail invalide';
    return e;
  }
  const nomClient = c => [c.civilite && c.civilite !== 'Société' ? c.civilite : '', c.prenom, c.nom].filter(Boolean).join(' ');

  /* E-mail qui accompagne le PDF (pas de prix au détail : ils sont dans le devis joint) */
  function mail(d, { signataire = '', expediteur = 'contact@hympyr.fr' } = {}) {
    const c = d.client, m = d.montants;
    const sujet = `Votre devis Hympyr Energies n° ${d.numero}`;
    const politesse = c.civilite === 'Société' || !c.civilite ? 'Bonjour,' : `Bonjour ${c.civilite} ${c.nom},`;
    const validite = d.fin ? ` Il est valable jusqu'au ${dateFr(d.fin)}, sous réserve de disponibilité.` : '';
    const vert = '#073D27', gris = '#5B6670';
    const html = `<!doctype html><html lang="fr"><body style="margin:0;background:#F5F4F0;font-family:Poppins,Segoe UI,Arial,sans-serif;color:#1D2226">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F5F4F0;padding:24px 0"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#fff;border-radius:14px;overflow:hidden">
<tr><td style="background:${vert};padding:22px 28px;color:#fff;font-size:20px;font-weight:700">Hympyr Energies</td></tr>
<tr><td style="padding:28px;font-size:15px;line-height:1.6">
<p style="margin:0 0 14px">${esc(politesse)}</p>
<p style="margin:0 0 14px">Veuillez trouver ci-joint notre devis n° <b>${esc(d.numero)}</b> pour la livraison de <b>${fr(d.litres, 0)} litres de ${esc(d.produit_nom)}</b>, d'un montant de <b>${eur(m.total_ttc)} TTC</b>.${esc(validite)}</p>
<p style="margin:0 0 14px">Pour l'accepter, retournez-le signé avec la mention « Bon pour accord », ou répondez simplement à cet e-mail.</p>
<p style="margin:22px 0 0">Bien cordialement,<br><b>${esc(signataire || 'L\'équipe Hympyr Energies')}</b><br><span style="color:${gris}">Hympyr Energies · ${esc(expediteur)}</span></p>
</td></tr></table></td></tr></table></body></html>`;
    return { sujet, html };
  }
  const nomFichier = numero => `Devis-Hympyr-${String(numero).replace(/[^\w-]/g, '')}.pdf`;

  return { DEFAUTS, normaliser, verifierReglages, trouverMode, trouverType, montants, texteEcheancier, horsPlafond,
    nettoyerClient, verifierClient, nomClient, mail, nomFichier, arr, fr, eur, dateFr };
});
