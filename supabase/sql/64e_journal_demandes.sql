-- 64e · Historique des actions : réponse à une demande de cotation. Après 64d.
alter table public.gt_journal drop constraint if exists gt_journal_action_check;
alter table public.gt_journal add constraint gt_journal_action_check check (action in (
  'grille_enregistree', 'grille_modifiee', 'grille_supprimee', 'formules_modifiees', 'ordre_modifie',
  'acces_ajoute', 'acces_modifie', 'acces_retire', 'envoi_email',
  'tp_grille_enregistree', 'tp_grille_modifiee', 'tp_grille_supprimee', 'tp_parametres_modifies',
  'cli_grille_enregistree', 'cli_grille_supprimee', 'cli_logo_modifie', 'cli_reglages_modifies', 'cli_prix_jour_saisi',
  'spec_grille_enregistree', 'spec_grille_supprimee', 'spec_cotation_enregistree', 'spec_cotation_supprimee', 'spec_logo_modifie', 'spec_envoi',
  'rappel_enregistre', 'rappel_supprime', 'simu_envoi', 'simu_reglages_modifies', 'devis_genere',
  'mp_bareme_enregistre', 'mp_bareme_annule', 'mp_marche_modifie', 'mp_accord_enregistre', 'mp_accord_retire', 'mp_envoi',
  'mp_demande_reponse'));

select count(*) as actions_journal from public.gt_journal;
