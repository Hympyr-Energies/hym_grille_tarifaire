-- Grille tarifaire · Rappels par e-mail · 2/4 : créer ou modifier un rappel (administrateurs). Rejouable.
-- p = { id (absent = nouveau), nom, note, declencheur, grilles, recurrence, jours, jour_mois, heure, destinataires, actif }

create or replace function public.gt_rappel_enregistrer(p jsonb)
returns public.gt_rappels language plpgsql security definer set search_path = public as $fn$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_id bigint := nullif(p ->> 'id', '')::bigint;
  v_dest text[]; v_jours smallint[]; v_grilles text[]; avant gt_rappels; r gt_rappels;
begin
  if not public.gt_est_admin() then
    raise exception 'Seuls les administrateurs de la grille tarifaire gèrent les rappels.' using errcode = '42501';
  end if;
  select array_agg(distinct m order by m) into v_dest
    from (select lower(btrim(x)) m from jsonb_array_elements_text(coalesce(p -> 'destinataires', '[]')) x) t where m <> '';
  if coalesce(array_length(v_dest, 1), 0) = 0 then raise exception 'Indiquez au moins un destinataire.' using errcode = '22023'; end if;
  if array_length(v_dest, 1) > 10 then raise exception '10 destinataires au plus.' using errcode = '22023'; end if;
  if exists (select 1 from unnest(v_dest) m where m !~ '^[^@\s,;<>"'']+@hympyr\.fr$') then
    raise exception 'Rappels : adresses @hympyr.fr uniquement.' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct x::smallint order by x::smallint), '{}') into v_jours
    from jsonb_array_elements_text(coalesce(p -> 'jours', '[]')) x where x ~ '^[1-7]$';
  if p ->> 'recurrence' = 'jours' and cardinality(v_jours) = 0 then
    raise exception 'Cochez au moins un jour.' using errcode = '22023';
  end if;
  select array_agg(distinct x order by x) into v_grilles
    from jsonb_array_elements_text(case when jsonb_typeof(p -> 'grilles') = 'array' then p -> 'grilles' else '[]' end) x
    where x ~ '^(cli|spec):[0-9]+$';

  if v_id is not null then
    select * into avant from gt_rappels where id = v_id;
    if not found then raise exception 'Rappel introuvable.' using errcode = 'P0002'; end if;
    update gt_rappels set nom = btrim(p ->> 'nom'), note = coalesce(btrim(p ->> 'note'), ''), declencheur = p ->> 'declencheur',
      grilles = v_grilles, recurrence = p ->> 'recurrence', jours = v_jours,
      jour_mois = coalesce(nullif(p ->> 'jour_mois', '')::smallint, 1), heure = p ->> 'heure', destinataires = v_dest,
      actif = coalesce((p ->> 'actif')::boolean, true), maj_le = now(), maj_par_email = v_email
    where id = v_id returning * into r;
  else
    insert into gt_rappels (nom, note, declencheur, grilles, recurrence, jours, jour_mois, heure, destinataires, actif,
      cree_par_email, maj_par_email)
    values (btrim(p ->> 'nom'), coalesce(btrim(p ->> 'note'), ''), p ->> 'declencheur', v_grilles, p ->> 'recurrence', v_jours,
      coalesce(nullif(p ->> 'jour_mois', '')::smallint, 1), p ->> 'heure', v_dest, coalesce((p ->> 'actif')::boolean, true),
      v_email, v_email)
    returning * into r;
  end if;
  insert into gt_journal (par, par_email, action, detail) values (auth.uid(), v_email, 'rappel_enregistre',
    jsonb_build_object('id', r.id, 'nouveau', v_id is null, 'avant', to_jsonb(avant), 'apres', to_jsonb(r)));
  return r;
end $fn$;

revoke all on function public.gt_rappel_enregistrer(jsonb) from public, anon;
grant execute on function public.gt_rappel_enregistrer(jsonb) to authenticated;
