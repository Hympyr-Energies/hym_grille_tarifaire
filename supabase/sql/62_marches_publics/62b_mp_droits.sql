-- 62b · Marchés publics : lecture pour les utilisateurs de l'outil, aucune écriture directe ; actions de l'historique.
do $d$
declare t text;
begin
  foreach t in array array['gt_mp_baremes', 'gt_mp_marches', 'gt_mp_envois', 'gt_mp_dgec'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_lecture', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.gt_peut_lire())', t || '_lecture', t);
  end loop;
end $d$;
revoke all on function public.gt_mp_verrou() from public, anon, authenticated;

alter table public.gt_journal drop constraint if exists gt_journal_action_check;
alter table public.gt_journal add constraint gt_journal_action_check check (action in (
  'grille_enregistree', 'grille_modifiee', 'grille_supprimee', 'formules_modifiees', 'ordre_modifie',
  'acces_ajoute', 'acces_modifie', 'acces_retire', 'envoi_email',
  'tp_grille_enregistree', 'tp_grille_modifiee', 'tp_grille_supprimee', 'tp_parametres_modifies',
  'cli_grille_enregistree', 'cli_grille_supprimee', 'cli_logo_modifie', 'cli_reglages_modifies', 'cli_prix_jour_saisi',
  'spec_grille_enregistree', 'spec_grille_supprimee', 'spec_cotation_enregistree', 'spec_cotation_supprimee', 'spec_logo_modifie', 'spec_envoi',
  'rappel_enregistre', 'rappel_supprime', 'simu_envoi', 'simu_reglages_modifies', 'devis_genere',
  'mp_bareme_enregistre', 'mp_bareme_annule', 'mp_marche_modifie', 'mp_accord_enregistre', 'mp_accord_retire', 'mp_envoi'));

select tablename, policyname from pg_policies where tablename like 'gt_mp_%' order by 1;
