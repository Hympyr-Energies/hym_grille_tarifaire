-- =====================================================================
-- Grille tarifaire · modifier ou supprimer une grille (en vigueur ou ancienne)
--
-- À coller dans Supabase > SQL Editor, puis Run, après 12_grille_tarifaire.sql. Tout ou rien. Rejouable.
--
-- Principe :
--   - Modifier : un administrateur de l'outil corrige les prix de référence, la TICPE ou la période d'une grille.
--     Les prix sont recalculés par la base avec le mode de calcul ET la TVA de cette grille (ceux du jour de son
--     enregistrement), jamais avec le mode de calcul actuel : une ancienne grille reste cohérente avec son époque.
--   - Supprimer : la grille disparaît des écrans, mais l'historique garde une copie complète (prix, période,
--     lignes calculées). Rien n'est perdu pour la traçabilité.
--   - Chaque modification ou suppression est consignée dans gt_journal, avec les valeurs avant et après.
-- =====================================================================
begin;

-- 1. nouvelles actions de l'historique
alter table public.gt_journal drop constraint if exists gt_journal_action_check;
alter table public.gt_journal add constraint gt_journal_action_check check (action in (
  'grille_enregistree', 'grille_modifiee', 'grille_supprimee', 'formules_modifiees',
  'acces_ajoute', 'acces_modifie', 'acces_retire', 'envoi_email'));

-- 2. trace de la dernière modification sur la grille elle-même
alter table public.gt_grilles add column if not exists modifie_le timestamptz;
alter table public.gt_grilles add column if not exists modifie_par_email text;
comment on table public.gt_grilles is 'Grille tarifaire : une ligne par grille, avec le mode de calcul et les prix calculés. Modifiée ou supprimée uniquement par gt_modifier_grille / gt_supprimer_grille, chaque fois tracées dans gt_journal.';

-- 3. contrôle commun des saisies
create or replace function public.gt_valider_saisie(p_prfod numeric, p_prgnr numeric, p_ticpe numeric, p_annee int, p_debut date, p_fin date)
returns void language plpgsql immutable set search_path = public as $$
begin
  if p_prfod is null or p_prfod <= 0 or p_prgnr is null or p_prgnr <= 0 then
    raise exception 'Les deux prix de référence doivent être supérieurs à zéro.' using errcode = '22023';
  end if;
  if p_ticpe is null or p_ticpe < 0 then
    raise exception 'Le montant TICPE doit être positif ou nul.' using errcode = '22023';
  end if;
  if p_prfod <> round(p_prfod, 2) or p_prgnr <> round(p_prgnr, 2) or p_ticpe <> round(p_ticpe, 2) then
    raise exception 'Deux décimales au maximum (euros et centimes).' using errcode = '22023';
  end if;
  if p_annee is null or p_annee not between 2020 and 2100 then
    raise exception 'Année de la TICPE invalide.' using errcode = '22023';
  end if;
  if p_debut is null or p_fin is null or p_fin < p_debut then
    raise exception 'La période d''effectivité doit finir après son début.' using errcode = '22023';
  end if;
end $$;
revoke all on function public.gt_valider_saisie(numeric, numeric, numeric, int, date, date) from public, anon;
grant execute on function public.gt_valider_saisie(numeric, numeric, numeric, int, date, date) to authenticated;

-- 4. modifier une grille
create or replace function public.gt_modifier_grille(
  p_id bigint, p_prfod numeric, p_prgnr numeric, p_ticpe numeric, p_annee int, p_debut date, p_fin date)
returns public.gt_grilles language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  g gt_grilles; n gt_grilles;
begin
  if not public.gt_est_admin() then
    raise exception 'Seuls les administrateurs de la grille tarifaire peuvent modifier une grille.' using errcode = '42501';
  end if;
  perform public.gt_valider_saisie(p_prfod, p_prgnr, p_ticpe, p_annee, p_debut, p_fin);
  select * into g from gt_grilles where id = p_id for update;
  if not found then
    raise exception 'Grille introuvable : elle a peut-être été supprimée entre-temps.' using errcode = 'P0002';
  end if;
  if (g.prfod_ttc, g.prgnr_ttc, g.ticpe_gnr, g.ticpe_annee, g.debut, g.fin)
     = (p_prfod, p_prgnr, p_ticpe, p_annee, p_debut, p_fin) then
    return g;   -- rien n'a changé : pas de ligne d'historique
  end if;

  update gt_grilles
     set prfod_ttc = p_prfod, prgnr_ttc = p_prgnr, ticpe_gnr = p_ticpe, ticpe_annee = p_annee,
         debut = p_debut, fin = p_fin,
         lignes = public.gt_calculer(g.formules, p_prfod, p_prgnr, p_ticpe, g.tva),
         modifie_le = now(), modifie_par_email = v_email
   where id = p_id
  returning * into n;

  insert into gt_journal (par, par_email, action, detail)
  values (auth.uid(), v_email, 'grille_modifiee', jsonb_build_object(
    'grille_id', g.id, 'cree_le', g.cree_le,
    'avant', jsonb_build_object('prfod_ttc', g.prfod_ttc, 'prgnr_ttc', g.prgnr_ttc, 'ticpe_gnr', g.ticpe_gnr,
                                'ticpe_annee', g.ticpe_annee, 'debut', g.debut, 'fin', g.fin),
    'apres', jsonb_build_object('prfod_ttc', n.prfod_ttc, 'prgnr_ttc', n.prgnr_ttc, 'ticpe_gnr', n.ticpe_gnr,
                                'ticpe_annee', n.ticpe_annee, 'debut', n.debut, 'fin', n.fin)));
  return n;
end $$;
revoke all on function public.gt_modifier_grille(bigint, numeric, numeric, numeric, int, date, date) from public, anon;
grant execute on function public.gt_modifier_grille(bigint, numeric, numeric, numeric, int, date, date) to authenticated;

-- 5. supprimer une grille (copie complète conservée dans l'historique)
create or replace function public.gt_supprimer_grille(p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  g gt_grilles;
begin
  if not public.gt_est_admin() then
    raise exception 'Seuls les administrateurs de la grille tarifaire peuvent supprimer une grille.' using errcode = '42501';
  end if;
  delete from gt_grilles where id = p_id returning * into g;
  if not found then
    raise exception 'Grille introuvable : elle a peut-être déjà été supprimée.' using errcode = 'P0002';
  end if;
  insert into gt_journal (par, par_email, action, detail)
  values (auth.uid(), v_email, 'grille_supprimee', jsonb_build_object(
    'grille_id', g.id, 'copie', to_jsonb(g) - 'formules'));
end $$;
revoke all on function public.gt_supprimer_grille(bigint) from public, anon;
grant execute on function public.gt_supprimer_grille(bigint) to authenticated;

commit;

-- Vérification (lecture seule) : les deux fonctions doivent apparaître.
select proname from pg_proc where pronamespace = 'public'::regnamespace
   and proname in ('gt_modifier_grille', 'gt_supprimer_grille') order by 1;
