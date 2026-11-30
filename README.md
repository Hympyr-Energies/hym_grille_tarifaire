# Grille tarifaire · Hympyr Energies

Outil interne qui calcule, archive et diffuse la grille tarifaire fioul (FOD) et GNR à partir de deux prix de référence.
Adresse : https://hympyr-energies.github.io/hym_grille_tarifaire/ · accès par le portail Hympyr (connexion unique).

## Ce que fait l'outil

| Onglet | Contenu |
| --- | --- |
| Grille | Grille en vigueur par produit, filtrable par clientèle (particuliers, professionnels TP, professionnels agricoles), écart avec la grille précédente, export PDF. Les administrateurs créent une nouvelle grille en saisissant PRFOD TTC et PRGNR TTC (virgule ou point, prix de la grille en vigueur rappelés sous les champs), le montant TICPE et la période, et peuvent modifier ou supprimer une grille. |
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
| `supabase/functions/gt-envoi` | Envoi automatique du PDF par e-mail. **Reporté, non déployé** (voir plus bas) |
| `tests/` | `node --test tests/calcul.test.mjs` |

Aucun build. Bibliothèques chargées depuis un CDN : supabase-js 2.45.4, Chart.js 4.4.1, jsPDF 2.5.1 (à la demande), police Poppins.

## Envoi automatique par e-mail (reporté)

Prévu par le cahier des charges, mis de côté le 26/11/2026. Pour l'activer plus tard :
1. Créer un compte d'envoi transactionnel (Brevo, hébergé en UE) et valider le domaine hympyr.fr.
2. Dans Supabase > Edge Functions, créer `gt-envoi` avec le code de `supabase/functions/gt-envoi/index.ts`, puis le secret `BREVO_API_KEY`.
3. Rappeler `envoyer()` après l'enregistrement dans `js/app.js`.
Les fonctions Edge Supabase bloquent les ports SMTP 25 et 587 : l'envoi passe par une API HTTP. Expéditeur, destinataire et copie sont fixés côté serveur.
