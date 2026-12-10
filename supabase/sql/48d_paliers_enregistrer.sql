-- 48 · partie 4/4 · enregistrer paliers + mode de calcul (historique compris). Ré-exécutable.
create or replace function public.gt_enregistrer_formules(p_formules jsonb, p_tva numeric, p_paliers jsonb)
returns public.gt_parametres language plpgsql security definer set search_path = public as $fn$
declare
 v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
 p gt_parametres; v_pal jsonb; v_norm jsonb; v_chg jsonb; v_ajout jsonb; v_suppr jsonb; n int;
 v_produits text[] := array['FOD_O', 'FOD_A', 'GNR_O', 'GNR_A', 'GNR_AGRI_O', 'GNR_AGRI_A'];
begin
 if not public.gt_est_admin() then
 raise exception 'Seuls les administrateurs de la grille tarifaire peuvent modifier le mode de calcul.' using errcode = '42501';
 end if;
 if p_tva is null or p_tva < 0 or p_tva >= 100 or p_tva <> round(p_tva, 2) then
 raise exception 'Taux de TVA invalide.' using errcode = '22023';
 end if;
 v_pal := public.gt_verifier_paliers(p_paliers);
 n := jsonb_array_length(v_pal);
 perform 1 from gt_parametres where id = 1 for update;
 p := (select t from gt_parametres t where id = 1);

 perform public.gt_verifier_formules(p_formules, n, p.formules);

 select jsonb_agg(jsonb_build_object(
 'id', f ->> 'id', 'produit', f ->> 'produit', 'palier', (f ->> 'palier')::int, 'mode', f ->> 'mode',
 'base', case when f ->> 'mode' = 'calc' then f ->> 'base' end,
 'ajout', case when f ->> 'mode' = 'calc' then (f ->> 'ajout')::numeric else 0 end,
 'ticpe', case when f ->> 'mode' = 'calc' then coalesce((f ->> 'ticpe')::boolean, false) else false end)
 order by array_position(v_produits, f ->> 'produit'), (f ->> 'palier')::int)
 into v_norm
 from jsonb_array_elements(p_formules) f;
 perform public.gt_calculer(v_norm, 1000, 1000, 0, p_tva);

 select coalesce(jsonb_agg(jsonb_build_object('id', nf ->> 'id',
 'avant', af - 'id' - 'produit' - 'palier', 'apres', nf - 'id' - 'produit' - 'palier') order by nf ->> 'id'), '[]'::jsonb)
 into v_chg
 from jsonb_array_elements(v_norm) nf join jsonb_array_elements(p.formules) af on af ->> 'id' = nf ->> 'id'
 where (nf - 'id' - 'produit' - 'palier') <> (af - 'id' - 'produit' - 'palier');
 select coalesce(jsonb_agg(nf ->> 'id'), '[]'::jsonb) into v_ajout
 from jsonb_array_elements(v_norm) nf
 where not exists (select 1 from jsonb_array_elements(p.formules) af where af ->> 'id' = nf ->> 'id');
 select coalesce(jsonb_agg(af ->> 'id'), '[]'::jsonb) into v_suppr
 from jsonb_array_elements(p.formules) af
 where not exists (select 1 from jsonb_array_elements(v_norm) nf where nf ->> 'id' = af ->> 'id');

 if v_norm = p.formules and v_pal = p.paliers and p_tva = p.tva then
 return p;
 end if;

 insert into gt_journal (par, par_email, action, detail)
 values (auth.uid(), v_email, 'formules_modifiees', jsonb_strip_nulls(jsonb_build_object(
 'lignes', v_chg,
 'lignes_ajoutees', case when jsonb_array_length(v_ajout) > 0 then v_ajout end,
 'lignes_supprimees', case when jsonb_array_length(v_suppr) > 0 then v_suppr end,
 'paliers_avant', case when v_pal <> p.paliers then p.paliers end,
 'paliers', case when v_pal <> p.paliers then v_pal end,
 'tva_avant', case when p_tva <> p.tva then p.tva end,
 'tva', case when p_tva <> p.tva then p_tva end)));

 update gt_parametres set formules = v_norm, paliers = v_pal, tva = p_tva, maj_le = now(), maj_par_email = v_email
 where id = 1
 returning * into p;
 return p;
end $fn$;
revoke all on function public.gt_enregistrer_formules(jsonb, numeric, jsonb) from public, anon;
grant execute on function public.gt_enregistrer_formules(jsonb, numeric, jsonb) to authenticated;

