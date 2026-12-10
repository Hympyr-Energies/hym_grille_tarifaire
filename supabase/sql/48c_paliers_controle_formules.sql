-- 48 · partie 3/4 · contrôles du mode de calcul (une ligne par produit et par palier, PRFOD et PRGNR conservés). Ré-exécutable.
create or replace function public.gt_verifier_formules(p_formules jsonb, p_n int, p_avant jsonb)
returns void language plpgsql immutable set search_path = public as $fn$
declare
 v_produits text[] := array['FOD_O', 'FOD_A', 'GNR_O', 'GNR_A', 'GNR_AGRI_O', 'GNR_AGRI_A'];
begin
 if jsonb_typeof(p_formules) is distinct from 'array' then
 raise exception 'Mode de calcul vide.' using errcode = '22023';
 end if;
 if exists (select 1 from jsonb_array_elements(p_formules) f
 where length(coalesce(f ->> 'id', '')) not between 1 and 12
 or f ->> 'id' !~ '^[A-Z]' or f ->> 'id' ~ '[^A-Z0-9_]'
 or not (f ->> 'produit' = any (v_produits))
 or jsonb_typeof(f -> 'palier') is distinct from 'number'
 or (f ->> 'palier')::numeric not in (select generate_series(0, p_n - 1))) then
 raise exception 'Ligne de calcul invalide (identifiant, produit ou palier).' using errcode = '22023';
 end if;
 if (select count(distinct f ->> 'id') from jsonb_array_elements(p_formules) f) <> jsonb_array_length(p_formules) then
 raise exception 'Deux lignes portent le même identifiant.' using errcode = '22023';
 end if;
 if jsonb_array_length(p_formules) <> 6 * p_n
 or exists (select 1 from jsonb_array_elements(p_formules) f group by f ->> 'produit', f ->> 'palier' having count(*) > 1) then
 raise exception 'Chaque produit doit avoir exactement une ligne par palier.' using errcode = '22023';
 end if;
 if exists (select 1 from jsonb_array_elements(p_formules) nf join jsonb_array_elements(p_avant) af on af ->> 'id' = nf ->> 'id'
 where nf ->> 'produit' is distinct from af ->> 'produit')
 or (select count(*) from jsonb_array_elements(p_formules) f where f ->> 'mode' = 'ref') <> 2
 or not exists (select 1 from jsonb_array_elements(p_formules) f where f ->> 'id' = 'PRFOD' and f ->> 'mode' = 'ref' and f ->> 'produit' = 'FOD_O')
 or not exists (select 1 from jsonb_array_elements(p_formules) f where f ->> 'id' = 'PRGNR' and f ->> 'mode' = 'ref' and f ->> 'produit' = 'GNR_AGRI_O') then
 raise exception 'PRFOD et PRGNR restent les prix de référence, et une ligne garde son produit.' using errcode = '22023';
 end if;
 if exists (select 1 from jsonb_array_elements(p_formules) f
 where f ->> 'mode' = 'calc' and (jsonb_typeof(f -> 'ajout') is distinct from 'number'
 or (f ->> 'ajout')::numeric <> round((f ->> 'ajout')::numeric, 2)
 or jsonb_typeof(f -> 'base') is distinct from 'string')) then
 raise exception 'Chaque ligne calculée a une base et un ajout en euros, deux décimales au maximum.' using errcode = '22023';
 end if;
end $fn$;
revoke all on function public.gt_verifier_formules(jsonb, int, jsonb) from public, anon;
grant execute on function public.gt_verifier_formules(jsonb, int, jsonb) to authenticated;
