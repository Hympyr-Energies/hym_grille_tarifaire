-- Grille tarifaire · Devis du simulateur · 2/3 : enregistrer les paramètres (administrateurs). Rejouable. Puis 58c.

create or replace function public.gt_simu_reglages_enregistrer(p jsonb)
returns public.gt_simu_reglages language plpgsql security definer set search_path = public as $fn$
declare v_email text := lower(coalesce(auth.jwt() ->> 'email', '')); avant gt_simu_reglages; r gt_simu_reglages;
begin
  if not public.gt_est_admin() then
    raise exception 'Seuls les administrateurs modifient les paramètres du simulateur.' using errcode = '42501';
  end if;
  if jsonb_typeof(p -> 'paiements') <> 'array' or jsonb_array_length(p -> 'paiements') not between 1 and 12 then
    raise exception 'Entre 1 et 12 modes de paiement.' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p -> 'paiements') m
      where jsonb_typeof(m -> 'types') <> 'array' or jsonb_array_length(m -> 'types') not between 1 and 10
         or exists (select 1 from jsonb_array_elements(m -> 'types') t
           where (t ->> 'majoration')::numeric not between 0 and 50 or (t ->> 'echeances')::int not between 1 and 36)) then
    raise exception 'Chaque mode a de 1 à 10 types, majoration de 0 à 50 %%, 1 à 36 échéances.' using errcode = '22023';
  end if;
  if length(p::text) > 20000 then raise exception 'Paramètres trop longs.' using errcode = '22023'; end if;
  select * into avant from gt_simu_reglages where id = 1;
  insert into gt_simu_reglages (id, reglages, maj_le, maj_par_email) values (1, p, now(), v_email)
    on conflict (id) do update set reglages = excluded.reglages, maj_le = now(), maj_par_email = v_email
    returning * into r;
  insert into gt_journal (par, par_email, action, detail) values (auth.uid(), v_email, 'simu_reglages_modifies',
    jsonb_build_object('avant', avant.reglages, 'apres', r.reglages));
  return r;
end $fn$;

revoke all on function public.gt_simu_reglages_enregistrer(jsonb) from public, anon;
grant execute on function public.gt_simu_reglages_enregistrer(jsonb) to authenticated;
