-- 63d · Marchés publics : un barème demande les prix des produits vendus aux clients choisis, selon leurs réglages.
-- Exemple : Tisséo seul = gazole et SP95.
create or replace function public.gt_mp_bareme_enregistrer(p_date date, p_groupes text[], p_prix jsonb)
returns public.gt_mp_baremes language plpgsql security definer set search_path = public as $f$
declare v_email text := lower(coalesce(auth.jwt() ->> 'email', '')); v jsonb := '{}'; k text; x numeric; r gt_mp_baremes;
begin
  if not gt_est_admin() then raise exception 'Réservé aux administrateurs de la grille tarifaire.' using errcode = '42501'; end if;
  if p_date is null or coalesce(cardinality(p_groupes), 0) = 0 then raise exception 'Date d''application et groupe obligatoires.' using errcode = '22023'; end if;
  foreach k in array array['gazole', 'gnr', 'sp95', 'fioul'] loop
    if jsonb_typeof(p_prix -> k) = 'number' then
      x := (p_prix ->> k)::numeric;
      if x not between 300 and 9000 or round(x, 2) <> x then raise exception 'Prix % : entre 300 et 9 000 € HT par m³, deux décimales au plus.', k using errcode = '22023'; end if;
      v := v || jsonb_build_object(k, x);
    elsif exists (select 1 from gt_mp_marches m where m.groupe = any(p_groupes) and (
        coalesce(m.config -> 'produits', case when m.groupe = 'castres' then '["gazole", "gnr", "sp95", "fioul"]'::jsonb else '["gazole", "sp95"]'::jsonb end) ? k
        or m.lignes @> jsonb_build_array(jsonb_build_object('produit', k)))) then
      raise exception 'Prix % obligatoire.', k using errcode = '22023';
    end if;
  end loop;
  insert into gt_mp_baremes (date_application, groupes, prix, cree_par_email)
    values (p_date, (select array_agg(distinct g order by g) from unnest(p_groupes) g), v, v_email) returning * into r;
  insert into gt_journal (par, par_email, action, detail) values (auth.uid(), v_email, 'mp_bareme_enregistre',
    jsonb_build_object('id', r.id, 'date', r.date_application, 'groupes', r.groupes, 'prix', r.prix));
  return r;
end $f$;
