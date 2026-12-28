# Grille tarifaire · Hympyr Energies

Outil interne qui calcule, archive et diffuse la grille tarifaire fioul (FOD) et GNR à partir de deux prix de référence.
Adresse : https://hympyr-energies.github.io/hym_grille_tarifaire/ · accès par le portail Hympyr (connexion unique).

## Ce que fait l'outil

| Onglet | Contenu |
| --- | --- |
| Grille | Grille en vigueur par produit, filtrable par clientèle (particuliers, professionnels TP, professionnels agricoles), écart avec la grille précédente, export PDF, envoi par e-mail à l'équipe. Les administrateurs créent une nouvelle grille en saisissant PRFOD TTC et PRGNR TTC (virgule ou point, prix de la grille en vigueur rappelés sous les champs), le montant TICPE et la période, et peuvent modifier ou supprimer une grille. |
| Chantiers TP | Grille chantiers de la semaine (chantier, palier, prix HT, écart avec la semaine précédente) et tableau SMDEA (lots de l'accord-cadre), en € par m³ ou par litre, avec PDF au gabarit Hympyr Energies. Les trois barèmes DIREM (GNR, FOD, gazole) affichés en tête. « Nouvelle semaine » lit automatiquement le barème sur le site du ministère (saisie manuelle si la lecture échoue), puis l'administrateur complète les prix saisis à la main et enregistre. Les administrateurs ajoutent, renomment, suppriment ou réordonnent les chantiers et leurs paliers, choisissent la base (PGNRD, PGOD, PFODD ou prix saisi) et le montant ajouté, et modifient les lots SMDEA. Voir plus bas. |
| Données | Courbe en escalier des prix par produit, palier et HT/TTC, sur 1 semaine, 1 mois, 3 mois, 6 mois, 1 an ou tout l'historique. Lecture de la période par produit (variation, plus bas, plus haut, position du prix actuel). Variations du prix de référence (PRFOD ou PRGNR) d'une grille à l'autre, avec hausses, baisses, plus fortes variations et solde ; les administrateurs voient en plus les allers-retours inhabituels, signe probable d'une erreur de saisie. Si deux grilles commencent le même jour, la plus récemment enregistrée est retenue. |
| Archives | Recherche par date : la grille applicable un jour donné (celle dont la période commence le plus tard sans dépasser ce jour), avec ses prix de référence, sa fiche et son PDF ; si sa période était terminée ou si d'autres grilles couvrent aussi ce jour, l'outil le signale. Toutes les grilles enregistrées, avec PDF. Ordre de référence : 1 = grille en vigueur, 2 = grille précédente (base des variations). Automatique par défaut (période la plus récente) ; un administrateur peut les choisir par glisser-déposer ou dans une liste, pour tous les utilisateurs. Une nouvelle grille remet l'ordre en automatique. Les administrateurs peuvent aussi modifier ou supprimer une grille. |
| Mode de calcul | Pour chaque ligne : ligne de départ + montant ajouté (+ TICPE) ou « Demande à décideur ». Modifiable par les administrateurs, s'applique à la grille suivante. |
| Historique | Chaque grille enregistrée, modifiée (valeurs avant et après) ou supprimée (copie complète conservée), modification du mode de calcul et changement d'accès (dont les administrateurs temporaires), horodaté. |

## Règles de calcul

- Toute la grille découle de PRFOD TTC (fioul ordinaire, 1 à 2 m³) et PRGNR TTC (GNR agricole ordinaire, 1 à 2 m³).
- Les GNR TP (GNR O et GNR A) ajoutent le montant TICPE saisi en TTC (396 € TTC = 330 € HT par m³ en 2026).
- Prix HT = prix TTC ÷ 1,2. Prix en € par m³, arrondis au centime.
- Au-delà de 3 m³, ainsi que Gasoil (code 2) et Gasoil efficient (code 2E) : « Demande à décideur ».
- Une grille modifiée est recalculée avec le mode de calcul et la TVA de son propre enregistrement, jamais avec le mode de calcul actuel.
- Le calcul qui fait foi est celui de la base (`gt_calculer`), `js/calcul.js` sert à l'aperçu en direct. Les deux sont testés sur les mêmes valeurs.

**Paliers de quantité** (SQL 48) : réglés dans la fenêtre Mode de calcul (admin). Un palier ajouté crée une ligne par produit, en « Demande à décideur » ; on la passe ensuite en Calcul. Un palier qui porte PRFOD ou PRGNR, ou dont une autre ligne part, ne peut pas être supprimé. À la suppression, le palier voisin reprend ses quantités. Le dernier palier peut rester ouvert (« + 5,000 »). Chaque grille enregistrée garde la liste de ses paliers (`gt_grilles.paliers`) : les archives et leurs PDF ne changent pas. Le PDF resserre les lignes pour tenir sur une page (jusqu'à 10 paliers).

## Grille chantiers TP et SMDEA

Demandé par Quentin le 04/12/2026.

**Barème DIREM** : prix moyens hebdomadaires TTC du gazole, du GNR et du fioul domestique publiés chaque lundi (prix du vendredi précédent) par le ministère de la Transition écologique, fichier « Prix HTT et TTC depuis janvier 2020 » de https://www.ecologie.gouv.fr/politiques-publiques/prix-produits-petroliers (Licence Ouverte Etalab 2.0 : réutilisation libre avec mention de la source, faite dans l'outil et les PDF).

**Calcul** (base : `gt_tp_calculer`, aperçu : `js/tp-calcul.js`, testés sur les mêmes valeurs)
- Barème HT par litre = TTC ÷ 1,2, cinq décimales (2,3283 € TTC donne 1,94025 € HT, comme le bordereau SMDEA).
- PGNRD, PGOD, PFODD = barèmes GNR, gazole, fioul domestique HT en € par m³ (barème HT par litre × 1 000).
- Chantier : prix HT en € par m³ = base + montant ajouté (ex. Eiffage Saint-Béat = PGNRD + 60). « Prix saisi » : montant entré chaque semaine (pré-rempli avec la semaine précédente) ; vide = « Sur demande ».
- SMDEA : prix net HT par litre = barème HT par litre (gazole pour les lots GO, GNR pour les lots GNR) + majoration ou remise en euros par litre. Affichage au litre ou au m³.
- Une semaine enregistrée garde la liste de chantiers et les lots de son enregistrement ; à la modification, une case permet d'appliquer la liste actuelle.

**Récupération automatique** : fonction Edge `gt-direm` (lecture seule, aucun secret). Elle lit la page du ministère pour trouver le fichier, le télécharge, repère les colonnes TTC par leur libellé (`analyse.mjs`, testé sur plusieurs dispositions) et refuse de répondre en cas de doute. L'outil passe alors en saisie manuelle, avec le lien vers la source. Rien n'est enregistré sans validation d'un administrateur.

**Mise en service (une fois)**
1. Supabase > SQL Editor : exécuter `supabase/sql/24_grille_chantiers_tp.sql` (après le 23). La dernière requête doit afficher 11 chantiers, 17 lignes, 12 lots et 1.93025.
2. Supabase > Edge Functions : `gt-direm` avec `index.ts`, `bareme.ts` et `analyse.mjs` (vérification JWT désactivée : la fonction contrôle elle-même la session avec `gt_peut_lire`).
3. Test : Chantiers TP > Nouvelle semaine. Si la lecture échoue, le message donne la raison et le début du fichier reçu (diagnostic dans la réponse) : saisir les trois prix à la main.

**E-mail à la publication du barème** (demandé par Quentin le 07/12/2026) : fonction Edge `gt-direm-alerte`, appelée par Supabase Cron toutes les 15 minutes, tous les jours de 7 h à 19 h 45 (heure d'hiver). Dès qu'un relevé plus récent que le dernier signalé paraît, elle envoie depuis appro@hympyr.fr (mêmes secrets Microsoft 365 que `gt-envoi`) un e-mail avec les trois prix TTC, les bases HT en € par m³, l'écart avec la semaine précédente et les chantiers au prix saisi. Un seul envoi par relevé (index unique sur `gt_tp_alertes`), trois essais en cas d'échec. Seule la planification peut l'appeler (jeton du coffre Supabase). Destinataires : `gt_tp_alerte.destinataires` (@hympyr.fr uniquement, fixés en base).
- Mise en service : `supabase/sql/35_alerte_bareme_direm.sql` (active pg_cron et pg_net, crée les tables, le jeton et la planification). Fonction déployée avec `index.ts`, `message.mjs` et les fichiers de `../gt-direm/` (vérification JWT désactivée).
- Test : `select public.gt_tp_alerte_declencher(true);` puis `select * from public.gt_tp_alertes order by id desc;`
- Destinataires : `update public.gt_tp_alerte set destinataires = array['andrea.d@hympyr.fr'] where id = 1;` · suspendre : `set actif = false`.

## Grilles spécifiques (Département du Tarn, cadre de cotation 20MC0353AOO, Colas)

Demandé par Quentin le 10/12/2026 : éditer depuis l'outil les tableaux imposés par certains clients, chacun avec son propre mode de calcul, et produire le fichier Excel au format du client. Adresse : `#grilles/specifiques`.

| Modèle | Calcul (`js/spec-calcul.js`) | Saisie |
| --- | --- | --- |
| Grille par lots (Tarn) | Prix d'une tranche = prix de base du produit + écart de la tranche (€ HT/L). L'onglet « LOT » conditionne les lots : prix remisé = prix de la tranche − remise du lot. | Mois, dates, un prix de base par produit. Une cotation par jour (date de remise, SQL 64a) ; les archives sont classées par mois |
| Cotation journalière Platt's (CCJ) | D = A × B × C ; PP = D + E + F + G + H ; PN = arrondi(PP × R1 × R2, 4) ; PN ÷ 1 000 = €/L. Une case blanche vide reste vide (0 dans la somme). | Date, Platt's par produit, parité (BCE), TICPE GNR, R2 par colonne |
| Tarif journalier par site (Colas) | Site de référence = Platt's × densité ÷ parité + différentiel + TICPE ; autres sites = référence + écart du site ; GNR+ = GNR + supplément ; bord à engin = Platt's GNR € + TICPE GNR + différentiel + supplément. | Dates, Platt's gazole et GNR, parité (BCE), TICPE gazole et GNR |

- **Ajout d'une grille** : un administrateur dépose le fichier Excel du client ; l'outil reconnaît le tableau (`js/spec-xlsx.js`), reprend sa structure et ses paramètres, et garde le fichier comme modèle de l'export.
- **Envoi automatique** (SQL 53, `js/spec-envoi.js`, demande du 11/12) : mêmes réglages que les grilles personnalisées. Par grille (Paramètres) : Suspendu (défaut) ou Automatique, fréquence Journalière, Hebdomadaire ou Mensuelle (défaut : Tarn mensuelle, CCJ et Colas journalières). Chaque jour ouvré, à partir de l'heure des Réglages (10 h par défaut), la dernière cotation enregistrée de la période part au client, une seule fois par période (rien ne part si une cotation de la période est déjà partie, à la main ou non). Les prix étant saisis à la main, rien ne part sans cotation enregistrée (rappel possible dans l'écran Rappels). Garde-fou : variation de plus de 8 % d'un prix repère (Tarn : prix de base ; CCJ : prix nets ; Colas : site de référence) par rapport à la période précédente = e-mail « [À VÉRIFIER] » à l'équipe seulement. Les fichiers (Excel du client, PDF, CSV) sont fabriqués par la fonction avec le code de la page, figé à un commit servi par jsDelivr (à remonter quand `spec-calcul.js`, `spec-xlsx.js` ou `spec-doc.js` changent). Cron `gt-spec-envoi` toutes les 15 minutes (à :07, :22…).
- **Envoi par e-mail** (SQL 51, fonction Edge `gt-spec-envoi`) : bouton « Envoyer au client » sur la cotation enregistrée et dans Archives, « Essai » vers les destinataires du Test. Depuis appro@ par Microsoft 365, À = destinataires de la grille, Cci = collaborateurs, pièces jointes = les fichiers choisis (PDF, Excel du client, CSV). Objet et texte modifiables (Paramètres, balises {grille} {cotation} {date} {pieces}). Une cotation déjà envoyée ne repart qu'après confirmation. Journal `gt_spec_envois`.
- **Envoi et fichiers** (Paramètres, SQL 50a-50c) : destinataires chez le client, copies cachées (Cci, adresses @hympyr.fr uniquement), fichiers produits au choix (PDF, Excel au format du client, CSV).
- **PDF** (fonctions Edge `gt-spec-pdf` et `gt-spec-envoi`, module `partage/pdf-m365.ts`) : document contractuel, sa forme doit être strictement celle du fichier du client. Aucune mise en page refaite : l'Excel du client rempli est déposé dans un dossier temporaire d'un site SharePoint dédié (permission Sites.Selected limitée à ce site, rôle write), imprimé en PDF par Excel en ligne (Graph `?format=pdf`), puis supprimé définitivement. Adresse du site intégrée (`https://hympyr.sharepoint.com/sites/Outilsgrille-Conversions`), modifiable par le secret facultatif `MS_SITE`.
- **Export** : le modèle du client est rempli (cellules de saisie, valeurs des formules), ses formules et mises en forme sont gardées ; Excel recalcule à l'ouverture. Tarn : les onglets lots renvoient à l'onglet LOT (`=LOT!F12`). Colas : la colonne GNR utilise les cases Platt's GNR et densité GNR ; les lignes de sites suivent la liste de l'outil.
- **Parité USD / EURO** : taux de référence de la BCE (fichier public des 90 derniers jours), lu par la base chaque jour ouvré à l'heure réglée (16 h 30 par défaut, publication BCE vers 16 h) ; bouton « Actualiser ». La cotation prend le dernier taux publié au plus tard à sa date, modifiable à la main.
- **TICPE GNR** : TICPE GNR TP de la grille interne en vigueur, en HT (396 € TTC = 330 € HT par m³), modifiable dans chaque cotation.
- **HT / TTC** : calcul en HT ; l'affichage peut passer en TTC (× 1 + TVA). Le fichier Excel reste au format HT du client.
- **Archives** : chaque cotation enregistrée garde sa saisie, ses paramètres et son résultat ; « Reprendre » recharge ses valeurs, « Excel » régénère son fichier.
- **Mise en service** : Supabase › SQL Editor, `supabase/sql/49a` à `49e`, un fichier par onglet, dans l'ordre. Le 49e programme la lecture de la parité (pg_cron toutes les 5 minutes, pg_net) et fait une première lecture.

## Marchés publics (Ville de Castres, groupement Tisséo)

Demande de la direction des 23 et 24/12/2026. Ouvert depuis Grilles › Cotations. Chaque client a son écran (`#grilles/marches-publics/castres`, `…/tisseo`) avec ses marchés et ses barèmes, et la saisie a le sien (`…/nouveau-bareme`).

- **Règle** : rien ne part chez un client sans l'accord de la direction, enregistré marché par marché (Réglages). Bloqué dans l'écran, dans la fonction `gt-mp-envoi` et dans la base (déclencheur `gt_mp_verrou`). Changer une remise ou un destinataire retire l'accord et suspend l'envoi.
- **Barème public** : € HT par m³ avec une date d'application (TTC = HT × 1,2), pour Castres, Tisséo ou les deux. Il s'applique jusqu'au suivant. Une correction remplace l'ancien sans l'effacer ; « Retrouver un barème » donne celui d'un jour, avec son PDF à joindre aux factures.
- **Prix nets** : barème − remises du marché. Tisséo : remises fixe, supplémentaire et exceptionnelle affichées séparément comme dans le BPU ; la remise du BPU est un minimum, une remise en plus se saisit au cas par cas (non enregistrée).
- **Castres, prix du ministère (DGEC)** : on facture le moins cher entre notre net TTC et le dernier relevé publié à la date de livraison. Règle contrôlée sur les 149 livraisons des détails estimatifs. Interne : jamais dans un PDF ou un e-mail client. SP95 = prix du SP95-E10 ; s'il n'est pas trouvé dans le fichier du ministère, il se saisit à la main.
- **Envoi** (appro@, PDF joint) : le barème daté de la semaine part le lundi à l'heure du marché, ou dès sa saisie ; le 30 juin et le 31 décembre, seulement un barème daté de ce jour. Variation de plus de 8 % : e-mail « [À VÉRIFIER] » à l'équipe, rien au client.
- **Réglages (28/12/2026)** : contrat, sites, produits, remises, volume par commande, barème joint, contacts et fréquence (hebdomadaire, journalière, à la demande) se modifient dans l'onglet Réglages de chaque marché. Tisséo est « à la demande » : chaque lot part séparément, jamais automatiquement ; son barème se limite au gazole et au SP95. SQL `63a` à `63e` (`63a`, données du contrat, est dans les fichiers du projet).
- **Cotations** (`#grilles/cotations`, `js/cotations.js`) : seule entrée vers les grilles des clients. Toutes les familles y sont (grille TP, personnalisées, spécifiques, marchés publics), rangées en journalières, hebdomadaires et mensuelles selon la fréquence réglée dans leur fiche. Le menu ne garde que « Grille interne » et « Cotations » ; les écrans des clients s'ouvrent depuis les cartes et les anciennes adresses restent valables. On y trouve aussi le prix du jour, le nouveau barème public, l'ajout d'une grille et les réglages. « Organiser » masque un client (`gt_cotations_reglages`) et montre les grilles masquées ou inactives.
- **Mise en service** : SQL `62a` à `62g` dans l'ordre (`62c` et `62d`, qui contiennent les remises et les contacts, ne sont pas dans ce dépôt public : ils sont dans les fichiers du projet Hympyr), déployer `gt-direm` et `gt-mp-envoi` (`--no-verify-jwt`), puis `62h` (planification).
- **Répondre à une demande** (lots « À la demande », SQL 64c à 64e, 28/12/2026) : onglet Demandes du lot. Saisie de la demande reçue (numéro, site, quantité, livraison, heure limite), prix net HT du barème du jour avec remise en plus facultative, ou indisponibilité motivée. L'e-mail ne cite que le site demandé ; il est relu puis envoyé à la main, jamais tout seul, et seulement avec l'accord enregistré. Heure limite et durée du prix ferme par défaut : réglables par lot. Chaque réponse est gardée dans `gt_mp_demandes` (heure d'envoi, prix, gagnée ou perdue).

## Rappels par e-mail (administrateurs)

Demande de Quentin du 14/12/2026. Écran **Rappels** (rail, adresse `#rappels`) : un administrateur programme des rappels envoyés depuis appro@hympyr.fr (Microsoft 365, mêmes secrets que `gt-envoi`) vers des adresses @hympyr.fr.
- Pour chaque rappel : nature (nom + note reprise dans l'e-mail), déclencheur, grilles regardées (toutes par défaut), récurrence (jours ouvrés, tous les jours, jours choisis, chaque mois le N ou le jour ouvré suivant), heure (quart d'heure de 6 h à 20 h, heure de Paris), destinataires, actif ou désactivé. Bouton « M'envoyer un essai ».
- Liste fermée de déclencheurs, volontairement pas de moteur de règles : grilles journalières non envoyées aujourd'hui, prix du jour ou cotation du jour non saisi, grilles hebdomadaires non envoyées (dernier barème DIREM / semaine en cours), grille interne du jour absente, envoi en échec depuis le passage précédent, sans condition. Les grilles sans destinataire client sont ignorées.
- Passage tous les quarts d'heure (cron `gt-rappels`, fonction Edge `gt-rappels`) : un rappel est vérifié une seule fois par échéance, entre son heure et 2 heures après ; condition remplie = e-mail, sinon « rien à signaler » noté dans `gt_rappels_passages`. Règles communes page / fonction : `js/rappels-regles.js` (copie dans `gt-rappels/partage/`, `tests/rappels.test.mjs`).
- Remplace les rappels codés en dur « prix du jour » (`gt-clients-envoi`) et « cotation du jour » (`gt-spec-envoi`) : le SQL 55d les reprend en un rappel modifiable, créé désactivé.
- Mise en service : déployer `gt-rappels` (verify_jwt false), puis `supabase/sql/55_rappels/55a` à `55d`, un fichier par onglet.

## Simulateur de prix

Carte « Simulateur de prix » sur la grille interne, touche S partout dans l'outil, recherche Ctrl K et menu mobile ; ouvert à tous les rôles.
Fenêtre à 80vw, sans défilement : un hub en 3 écrans qui s'enchaînent seuls (1. produit -> 2. volume -> 3. prix), les étapes en haut permettent de revenir en arrière.
- Produit : fioul domestique, GNR TP, GNR agricole, gasoil routier (goutte bicolore dans un cercle blanc). Un clic passe au volume.
- Volume : litres (ou « 1,5 m3 »), réglette des paliers (vert = prix en grille, hachuré = décideur), cuve, volumes courants (un clic affiche le prix), interrupteur Urgence (forfait dépannage). Entrée ou « Voir le prix ».
- Prix : ordinaire et additivé, totaux TTC et HT en vedette, puis prix au litre (4 décimales) et au m³. HT du total = TTC du total ÷ (1 + TVA). Astuce « + X L -> prix au litre du palier suivant ».
- « Copier le tarif » (texte sans indice interne) et « Générer un devis ».

### Devis (demande de Quentin du 15/12/2026, SQL 58a-c)
« Générer un devis » ouvre une fenêtre sans défilement, au-dessus du simulateur :
- client et adresse de livraison (civilité, nom, prénom, adresse, complément, code postal, ville ; e-mail, téléphone et code client facultatifs) ;
- produit (ordinaire ou additivé), mode de paiement (carte, prélèvement, chèque, LCR, espèces) et type (comptant, 3, 5, 10 fois) ;
- montants : la majoration du type s'ajoute au total TTC, HT = TTC ÷ (1 + TVA), TVA = TTC − HT, échéancier au centime près (la dernière échéance prend l'arrondi). Un mode peut avoir un plafond TTC (espèces : 1 000 €).

Le devis prend un numéro en base (`gt_devis_creer` : DV2026-00001…, contrôle du mode, du type et de la majoration en vigueur), puis :
- « Télécharger le PDF » : A4 portrait à la charte (js/devis-pdf.js), avec toutes les informations du gabarit papier (identité légale, RIB, conditions générales, mentions du fioul détaxé), plus numéro, validité (fin de la grille), échéancier et zone « Bon pour accord » ;
- « Envoyer au client » : le PDF part en pièce jointe depuis contact@hympyr.fr par la fonction Edge `gt-simu-envoi` (verify_jwt false). Elle vérifie que le devis existe et appartient à la personne, recalcule le prix depuis la grille en base (js/calcul.js et js/devis.js importés par jsDelivr au commit indiqué) et refuse si le prix ne correspond plus ; collaborateur en Cci et en « répondre à » ; 20 envois par heure et par personne ; journal `simu_envoi`, date d'envoi dans `gt_devis`.

Paramètres (administrateurs, bouton réglages en haut du simulateur) : interrupteur « Génération de devis » (désactivé = bouton masqué et `gt_devis_creer` refuse, SQL 59), modes de paiement, types associés (nombre d'échéances, majoration en %), plafond TTC, mentions de l'entreprise, conditions générales et mentions particulières (`gt_simu_reglages_enregistrer`, journal `simu_reglages_modifies`). Sans réglage enregistré, les valeurs du gabarit (js/devis.js) s'appliquent.

Prix et montants jamais animés (charte) : seuls les décors bougent.

## Droits

Rôles de l'outil dans `portail_acces` : `admin` (édition) et `lecteur` (lecture seule). Ils se donnent dans le portail, Administration > Collaborateurs, avec une date de fin facultative pour un administrateur temporaire.
Masquer un bouton n'est pas une protection : la base refuse toute écriture hors des fonctions `gt_enregistrer_grille`, `gt_modifier_grille`, `gt_supprimer_grille` et `gt_enregistrer_formules`, réservées au rôle admin et toutes tracées dans `gt_journal`.

## Fichiers

| Fichier | Rôle |
| --- | --- |
| `index.html`, `styles.css` | Écrans et charte Hympyr Energies |
| `js/calcul.js` | Produits, paliers, dépôts, mode de calcul d'origine, moteur de calcul (aucune dépendance) |
| `js/pdf.js` | Export PDF « Grille Tarifaire - Hympyr Energies » (A4 paysage, produits en colonnes, variations fioul/GNR, dépôts, zone de prise de commande, mention document interne confidentiel), fichier `grille_tarifaire_JJMMAAAA.pdf` |
| `js/app.js` | Session du portail, données Supabase, onglets |
| `supabase/sql/12_grille_tarifaire.sql` | Installation : outil dans le portail, tables, calcul, droits, historique, accès de quentin.d@hympyr.fr |
| `supabase/sql/13_grille_modifier_supprimer.sql` | Modifier ou supprimer une grille, avec trace dans l'historique (à exécuter après le 12) |
| `supabase/sql/14_grille_ordre.sql` | Choix manuel de la grille en vigueur et de la grille précédente (à exécuter après le 13) |
| `supabase/sql/48a…48e_paliers_*.sql` | (à exécuter dans l'ordre, un fichier par onglet : l'éditeur Supabase tronque les longs scripts) Paliers de quantité modifiables (ajouter, modifier, supprimer) depuis le mode de calcul ; chaque grille garde ses paliers |
| `supabase/sql/23_grille_envoi_interne.sql` | Liste des destinataires de l'envoi par e-mail, calculée par la base (à exécuter après le 14) |
| `supabase/sql/25_grille_envoi_commentaire.sql` | Conserve le commentaire de la direction envoyé avec la grille (à exécuter après le 23) |
| `supabase/functions/gt-envoi` | Envoi du PDF par e-mail aux équipes, par Microsoft 365 depuis appro@hympyr.fr (voir plus bas) |
| `js/tp-calcul.js` | Chantiers TP et SMDEA : configuration d'origine, calcul, contrôles, semaines ISO (aucune dépendance) |
| `js/tp.js`, `js/tp-pdf.js` | Onglet Chantiers TP et ses deux PDF (grille chantiers interne, bordereau SMDEA) |
| `supabase/sql/24_grille_chantiers_tp.sql` | Chantiers TP : tables, calcul, droits, historique (à exécuter après le 23) |
| `supabase/functions/gt-direm` | Lecture automatique du barème DIREM sur le site du ministère |
| `js/spec-calcul.js`, `js/spec-xlsx.js`, `js/spec-doc.js`, `js/spec.js` | Grilles spécifiques : calcul, lecture et remplissage des Excel des clients, PDF et CSV, écran |
| `supabase/sql/49a…49e_*.sql` | Grilles spécifiques et parité BCE (à exécuter dans l'ordre, un fichier par onglet) |
| `supabase/sql/50a…50c_*.sql` | Grilles spécifiques : Cci, fichiers produits, logo du client |
| `supabase/sql/51_specifiques_envois.sql`, `supabase/functions/gt-spec-envoi/` | Grilles spécifiques : envoi par e-mail et son journal |
| `js/spec-mail.js` | Grilles spécifiques : texte de l'e-mail (copie dans `gt-spec-envoi/partage/`) |
| `js/rappels-regles.js`, `js/rappels.js`, `supabase/functions/gt-rappels/`, `supabase/sql/55_rappels/` | Rappels par e-mail : règles, écran, envoi planifié, tables |
| `js/mp-calcul.js`, `js/mp-mail.js`, `js/mp-pdf.js`, `js/mp.js`, `supabase/functions/gt-mp-envoi/`, `supabase/sql/62_marches_publics/` | Marchés publics : calcul, e-mail, PDF, écran, envoi, tables (copies des trois premiers dans `gt-mp-envoi/partage/`) |
| `tests/` | `node --test tests/*.mjs` |

Aucun build. Bibliothèques chargées depuis un CDN : supabase-js 2.45.4, Chart.js 4.4.1, jsPDF 2.5.1 (à la demande), police Poppins.

## Envoi de la grille par e-mail aux équipes

Demandé par la direction le 04/12/2026, envoi par Microsoft 365 choisi par Quentin.

**Fonctionnement**
- À l'enregistrement d'une nouvelle grille, la case « Envoyer la grille par e-mail à l'équipe » est cochée par défaut (décochable, par exemple pour une grille de test). À la modification d'une grille, la case « Envoyer un rectificatif » est décochée par défaut ; cochée, l'objet commence par « Rectificatif ».
- Bouton « Envoyer par e-mail » (icône avion) sur chaque grille pour un envoi ou un renvoi, avec confirmation qui liste les destinataires.
- Destinataires : les collaborateurs **actifs** du portail ayant un accès **en cours** à l'outil (lecteur ou admin), adresses @hympyr.fr uniquement. Calculés par la base (`gt_destinataires()`), jamais par la page. Donner ou retirer l'accès à l'outil dans le portail met la liste à jour : il n'y a pas de deuxième liste.
- Envoi depuis appro@hympyr.fr, destinataires en copie cachée, PDF joint (le même que « Télécharger le PDF »), lien vers l'outil. Une copie reste dans les éléments envoyés de appro@.
- Commentaire de la direction (04/12/2026) : champ facultatif (texte simple, 1 000 caractères) sous la case d'envoi et dans la fenêtre d'envoi. Il apparaît en encadré en haut de l'e-mail, avant les prix ; le reste du message (prix, période, PDF) n'est pas modifiable, pour qu'il ne puisse jamais contredire le PDF. Le dernier commentaire envoyé est gardé sur la grille (`envoi_commentaire`, SQL 25) et pré-remplit un renvoi ; chaque envoi garde le sien dans l'Historique.
- Variation automatique : à côté de PRFOD et PRGNR, l'e-mail affiche la hausse (vert) ou la baisse (rouge) en € / m³ par rapport à la grille de comparaison du PDF (grille précédente). La page ne transmet que son identifiant, les prix sont relus en base.
- Statut visible dans Archives (« Envoyée le… » / « Envoi échoué ») et dans l'Historique (filtre E-mails), avec la liste des destinataires. Si l'envoi échoue, la grille reste enregistrée et un bouton « Réessayer » s'affiche.
- Le PDF est fabriqué par le navigateur : l'administrateur doit rester sur la page quelques secondes après l'enregistrement.

**Mise en service (une fois)**
1. Supabase > SQL Editor : exécuter `supabase/sql/23_grille_envoi_interne.sql`.
2. Microsoft Entra (admin M365) > Applications > Inscriptions d'applications > Nouvelle inscription : « Hympyr - Envoi grille tarifaire », locataire unique. Noter l'ID d'application (client) et l'ID de l'annuaire (locataire). Dans Applications d'entreprise, noter l'ID d'objet de cette application.
3. Certificats et secrets > Nouveau secret client (24 mois). Copier la **valeur** tout de suite. Mettre un rappel avant l'expiration : un secret expiré = plus d'envoi (l'outil affiche « Microsoft 365 refuse la connexion de l'application »).
4. **Ne pas** ajouter la permission Graph Mail.Send dans Entra : elle permettrait d'écrire depuis n'importe quelle boîte du tenant. On limite l'application à la seule boîte appro@ par le RBAC Exchange (PowerShell Exchange Online, `Connect-ExchangeOnline`) :
   ```powershell
   New-ServicePrincipal -AppId <ID application> -ObjectId <ID objet application d'entreprise> -DisplayName "Hympyr - Envoi grille tarifaire"
   New-ManagementScope -Name "Grille tarifaire - boite appro" -RecipientRestrictionFilter "PrimarySmtpAddress -eq 'appro@hympyr.fr'"
   New-ManagementRoleAssignment -App <ID application> -Role "Application Mail.Send" -CustomResourceScope "Grille tarifaire - boite appro"
   Test-ServicePrincipalAuthorization -Identity <ID application> -Resource appro@hympyr.fr   # doit répondre InScope = True
   Test-ServicePrincipalAuthorization -Identity <ID application> -Resource quentin.d@hympyr.fr # doit répondre InScope = False
   ```
   Envoi du simulateur (15/12/2026) : la fonction `gt-simu-envoi` écrit depuis contact@hympyr.fr. Élargir le périmètre à cette boîte :
   ```powershell
   Set-ManagementScope -Identity "Grille tarifaire - boite appro" -RecipientRestrictionFilter "PrimarySmtpAddress -eq 'appro@hympyr.fr' -or PrimarySmtpAddress -eq 'contact@hympyr.fr'"
   Test-ServicePrincipalAuthorization -Identity <ID application> -Resource contact@hympyr.fr  # doit répondre InScope = True
   ```
   Documentation Microsoft : https://learn.microsoft.com/exchange/permissions-exo/application-rbac (la prise en compte peut prendre jusqu'à 2 h).
5. Supabase > Edge Functions > Secrets : `MS_TENANT_ID`, `MS_CLIENT_ID`, `MS_CLIENT_SECRET` (facultatif : `GT_EXPEDITEUR` si la boîte n'est pas appro@hympyr.fr).
6. Supabase > Edge Functions : créer `gt-envoi` avec le code de `supabase/functions/gt-envoi/index.ts` (vérification JWT laissée active).
7. Test : bouton « Envoyer par e-mail » sur la grille en vigueur, puis vérifier la réception et l'Historique.

Les fonctions Edge Supabase bloquent les ports SMTP 25 et 587 : l'envoi passe par l'API Microsoft Graph.
