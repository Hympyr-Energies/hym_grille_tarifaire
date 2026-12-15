-- 57 · Simulateur de prix : journal des devis envoyés par e-mail (fonction Edge gt-simu-envoi), 15/12/2026.
-- Ajoute l'action « simu_envoi » à l'historique de la grille tarifaire. Sans ce script, l'envoi fonctionne
-- mais n'est ni journalisé ni limité à 20 devis par heure.
alter table public.gt_journal drop constraint if exists gt_journal_action_check;
alter table public.gt_journal add constraint gt_journal_action_check check (action in (
  'grille_enregistree', 'grille_modifiee', 'grille_supprimee', 'formules_modifiees', 'ordre_modifie',
  'acces_ajoute', 'acces_modifie', 'acces_retire', 'envoi_email',
  'tp_grille_enregistree', 'tp_grille_modifiee', 'tp_grille_supprimee', 'tp_parametres_modifies',
  'cli_grille_enregistree', 'cli_grille_supprimee', 'cli_logo_modifie', 'cli_reglages_modifies', 'cli_prix_jour_saisi',
  'spec_grille_enregistree', 'spec_grille_supprimee', 'spec_cotation_enregistree', 'spec_cotation_supprimee', 'spec_logo_modifie', 'spec_envoi',
  'rappel_enregistre', 'rappel_supprime', 'simu_envoi'));
create index if not exists gt_journal_simu on public.gt_journal (par, le desc) where action = 'simu_envoi';
