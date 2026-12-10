-- Grille tarifaire · Grilles spécifiques · 5/5 : lecture automatique de la parité, réglage de l'heure, vérification
-- La planification passe toutes les 5 minutes : à partir de l'heure réglée (16:30 par défaut, heure de Paris), du lundi
-- au vendredi, elle lit le fichier de la BCE une fois par jour ; en cas d'échec, elle réessaie au passage suivant.

create or replace function public.gt_parite_actualiser()
returns text language plpgsql security definer set search_path = public as $fn$
begin
  if not public.gt_est_admin() then
    raise exception 'Réservé aux administrateurs.' using errcode = '42501';
  end if;
  return public.gt_parite_tick(true);
end $fn$;
revoke all on function public.gt_parite_actualiser() from public, anon;
grant execute on function public.gt_parite_actualiser() to authenticated;

create or replace function public.gt_parite_suivre()
returns text language plpgsql security definer set search_path = public as $fn$
begin
  if not public.gt_peut_lire() then
    raise exception 'Accès refusé.' using errcode = '42501';
  end if;
  if (select demande_id from gt_parite_reglage where id = 1) is null then
    return 'rien';
  end if;
  return public.gt_parite_tick(false);
end $fn$;
revoke all on function public.gt_parite_suivre() from public, anon;
grant execute on function public.gt_parite_suivre() to authenticated;

create or replace function public.gt_parite_regler(p_heure text)
returns void language plpgsql security definer set search_path = public as $fn$
begin
  if not public.gt_est_admin() then
    raise exception 'Réservé aux administrateurs.' using errcode = '42501';
  end if;
  if p_heure !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
    raise exception 'Heure invalide (HH:MM).' using errcode = '22023';
  end if;
  update gt_parite_reglage set heure = p_heure, lu_le = null, maj_par_email = lower(coalesce(auth.jwt() ->> 'email', '')) where id = 1;
end $fn$;
revoke all on function public.gt_parite_regler(text) from public, anon;
grant execute on function public.gt_parite_regler(text) to authenticated;

select cron.unschedule('gt-parite') where exists (select 1 from cron.job where jobname = 'gt-parite');
select cron.schedule('gt-parite', '*/5 * * * *', 'select public.gt_parite_tick(false)');

select public.gt_parite_tick(true) as premiere_lecture;

select (select count(*) from public.gt_spec) as grilles_specifiques,
       (select count(*) from cron.job where jobname = 'gt-parite') as planification,
       (select heure from public.gt_parite_reglage where id = 1) as heure_lecture;
