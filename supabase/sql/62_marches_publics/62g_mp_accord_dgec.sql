-- 62g · Marchés publics : accord de la direction et relevés DGEC. p_accord = qui a donné son accord et comment ; vide = accord retiré.
create or replace function public.gt_mp_valider(p_id bigint, p_accord text)
returns public.gt_mp_marches language plpgsql security definer set search_path = public as $f$
declare v_email text := lower(coalesce(auth.jwt() ->> 'email', '')); v text := nullif(btrim(p_accord), ''); r gt_mp_marches;
begin
  if not gt_est_admin() then raise exception 'Réservé aux administrateurs de la grille tarifaire.' using errcode = '42501'; end if;
  if length(v) > 200 then raise exception '200 caractères au plus.' using errcode = '22023'; end if;
  update gt_mp_marches set valide_le = case when v is null then null else now() end, valide_accord = v,
    valide_par_email = case when v is null then null else v_email end, mode = case when v is null then 'arret' else mode end
    where id = p_id returning * into r;
  if r.id is null then raise exception 'Marché introuvable.' using errcode = '22023'; end if;
  insert into gt_journal (par, par_email, action, detail) values (auth.uid(), v_email,
    case when v is null then 'mp_accord_retire' else 'mp_accord_enregistre' end, jsonb_build_object('nom', r.nom, 'accord', v));
  return r;
end $f$;
revoke all on function public.gt_mp_valider(bigint, text) from public, anon;
grant execute on function public.gt_mp_valider(bigint, text) to authenticated;

create or replace function public.gt_mp_dgec_enregistrer(p_releve date, p_prix jsonb)
returns void language plpgsql security definer set search_path = public as $f$
declare v jsonb := '{}'; k text;
begin
  if not gt_est_admin() then raise exception 'Réservé aux administrateurs de la grille tarifaire.' using errcode = '42501'; end if;
  if p_releve is null or p_releve > current_date + 1 then raise exception 'Date du relevé invalide.' using errcode = '22023'; end if;
  foreach k in array array['gazole', 'gnr', 'sp95', 'fod'] loop
    if jsonb_typeof(p_prix -> k) = 'number' then
      if (p_prix ->> k)::numeric not between 300 and 9000 then raise exception 'Prix DGEC % invraisemblable (€ TTC par m³).', k using errcode = '22023'; end if;
      v := v || jsonb_build_object(k, (p_prix ->> k)::numeric);
    end if;
  end loop;
  if v = '{}' then raise exception 'Aucun prix.' using errcode = '22023'; end if;
  insert into gt_mp_dgec (releve_le, prix, saisi_par_email) values (p_releve, v, lower(auth.jwt() ->> 'email'))
    on conflict (releve_le) do update set prix = gt_mp_dgec.prix || excluded.prix, saisi_le = now(), saisi_par_email = excluded.saisi_par_email;
end $f$;
revoke all on function public.gt_mp_dgec_enregistrer(date, jsonb) from public, anon;
grant execute on function public.gt_mp_dgec_enregistrer(date, jsonb) to authenticated;
