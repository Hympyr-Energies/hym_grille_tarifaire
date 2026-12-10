-- Grille tarifaire · Grilles spécifiques · 3/5 : supprimer une grille, enregistrer ou supprimer une cotation
-- Une cotation garde sa saisie, les paramètres du jour et le résultat : l'archive ne change pas si la grille change ensuite.

create or replace function public.gt_spec_supprimer(p_id bigint)
returns void language plpgsql security definer set search_path = public as $fn$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_copie jsonb;
begin
  if not public.gt_est_admin() then
    raise exception 'Seuls les administrateurs peuvent supprimer une grille spécifique.' using errcode = '42501';
  end if;
  v_copie := (select jsonb_build_object('nom', nom, 'modele', modele, 'config', config, 'destinataires', destinataires) from gt_spec where id = p_id);
  if v_copie is null then raise exception 'Grille introuvable.' using errcode = 'P0002'; end if;
  delete from gt_spec where id = p_id;
  insert into gt_journal (par, par_email, action, detail)
  values (auth.uid(), v_email, 'spec_grille_supprimee', v_copie || jsonb_build_object('spec_id', p_id));
end $fn$;
revoke all on function public.gt_spec_supprimer(bigint) from public, anon;
grant execute on function public.gt_spec_supprimer(bigint) to authenticated;

create or replace function public.gt_spec_coter(p_spec_id bigint, p_jour date, p_saisie jsonb, p_config jsonb, p_resultat jsonb)
returns bigint language plpgsql security definer set search_path = public as $fn$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_id bigint;
  v_nom text;
begin
  if not public.gt_est_admin() then
    raise exception 'Seuls les administrateurs peuvent enregistrer une cotation.' using errcode = '42501';
  end if;
  v_nom := (select nom from gt_spec where id = p_spec_id);
  if v_nom is null then raise exception 'Grille introuvable.' using errcode = 'P0002'; end if;
  if p_jour is null or p_jour < date '2020-01-01' or p_jour > current_date + 400 then
    raise exception 'Date de cotation invalide.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_saisie) <> 'object' or jsonb_typeof(p_resultat) <> 'object' or jsonb_typeof(p_config) <> 'object' then
    raise exception 'Cotation invalide.' using errcode = '22023';
  end if;
  insert into gt_spec_cotations (spec_id, jour, saisie, config, resultat, cree_par_email)
  values (p_spec_id, p_jour, p_saisie, p_config, p_resultat, v_email) returning id into v_id;
  insert into gt_journal (par, par_email, action, detail)
  values (auth.uid(), v_email, 'spec_cotation_enregistree', jsonb_build_object('spec_id', p_spec_id, 'nom', v_nom, 'cotation_id', v_id, 'jour', p_jour, 'saisie', p_saisie));
  return v_id;
end $fn$;
revoke all on function public.gt_spec_coter(bigint, date, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.gt_spec_coter(bigint, date, jsonb, jsonb, jsonb) to authenticated;

create or replace function public.gt_spec_cotation_supprimer(p_id bigint)
returns void language plpgsql security definer set search_path = public as $fn$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_copie jsonb;
begin
  if not public.gt_est_admin() then
    raise exception 'Seuls les administrateurs peuvent supprimer une cotation.' using errcode = '42501';
  end if;
  v_copie := (select to_jsonb(c) from gt_spec_cotations c where id = p_id);
  if v_copie is null then raise exception 'Cotation introuvable.' using errcode = 'P0002'; end if;
  delete from gt_spec_cotations where id = p_id;
  insert into gt_journal (par, par_email, action, detail)
  values (auth.uid(), v_email, 'spec_cotation_supprimee', v_copie);
end $fn$;
revoke all on function public.gt_spec_cotation_supprimer(bigint) from public, anon;
grant execute on function public.gt_spec_cotation_supprimer(bigint) to authenticated;
