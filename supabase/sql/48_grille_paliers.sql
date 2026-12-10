-- =====================================================================
-- 48 · Grille interne (fioul / GNR) : paliers de quantité modifiables
-- À exécuter une fois dans Supabase > SQL Editor (après 12, 13 et 14). Ré-exécutable.
--
-- Avant : 5 paliers figés dans le code (0,500 – 0,999 … + 5,000).
-- Après : - gt_parametres.paliers = liste des paliers en vigueur [{ "min": 0.5, "max": 0.999 }, …, { "min": 5, "max": null }] ;
--         - gt_grilles.paliers   = copie des paliers au jour de l'enregistrement (les archives ne bougent pas) ;
--         - gt_enregistrer_formules(p_formules, p_tva, p_paliers) : enregistre paliers + mode de calcul ensemble,
--           avec contrôles (ordre, chevauchement, une ligne par produit et par palier, PRFOD / PRGNR conservés)
--           et trace dans l'historique (paliers avant / après, lignes ajoutées ou supprimées).
-- Le champ « palier » d'une ligne reste la position du palier dans la liste (0, 1, 2…) : gt_calculer ne change pas.
-- L'ancienne version à 2 paramètres reste en place (pages encore ouvertes) : elle refuse toujours d'ajouter des lignes.
-- =====================================================================

-- ---------- 1. colonnes ----------
alter table public.gt_parametres add column if not exists paliers jsonb not null
  default '[{"min":0.5,"max":0.999},{"min":1,"max":1.999},{"min":2,"max":3},{"min":3.001,"max":4.999},{"min":5,"max":null}]'::jsonb;

alter table public.gt_grilles add column if not exists paliers jsonb;
update public.gt_grilles set paliers = '[{"min":0.5,"max":0.999},{"min":1,"max":1.999},{"min":2,"max":3},{"min":3.001,"max":4.999},{"min":5,"max":null}]'::jsonb
 where paliers is null;

-- une nouvelle grille copie les paliers en vigueur (gt_enregistrer_grille n'a pas besoin d'être réécrite)
create or replace function public.gt_grilles_paliers()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.paliers is null then
    new.paliers := (select paliers from gt_parametres where id = 1);
  end if;
  return new;
end $$;
revoke all on function public.gt_grilles_paliers() from public, anon, authenticated;
drop trigger if exists gt_grilles_paliers on public.gt_grilles;
create trigger gt_grilles_paliers before insert on public.gt_grilles
  for each row execute function public.gt_grilles_paliers();
alter table public.gt_grilles alter column paliers set not null;

-- ---------- 2. contrôle d'une liste de paliers (renvoie la forme normalisée) ----------
create or replace function public.gt_verifier_paliers(p_paliers jsonb)
returns jsonb language plpgsql immutable set search_path = public as $$
declare
  n int; i int; p jsonb; v_min numeric; v_max numeric; v_fin_prec numeric; v_out jsonb := '[]'::jsonb;
begin
  if jsonb_typeof(p_paliers) is distinct from 'array' or jsonb_array_length(p_paliers) = 0 then
    raise exception 'Il faut au moins un palier de quantité.' using errcode = '22023';
  end if;
  n := jsonb_array_length(p_paliers);
  if n > 10 then raise exception '10 paliers au maximum.' using errcode = '22023'; end if;
  for i in 0 .. n - 1 loop
    p := p_paliers -> i;
    if jsonb_typeof(p -> 'min') is distinct from 'number' then
      raise exception 'Palier % : quantité de début manquante.', i + 1 using errcode = '22023';
    end if;
    v_min := (p ->> 'min')::numeric;
    v_max := case when jsonb_typeof(p -> 'max') = 'number' then (p ->> 'max')::numeric end;
    if jsonb_typeof(p -> 'max') not in ('number', 'null') and p ? 'max' then
      raise exception 'Palier % : quantité de fin invalide.', i + 1 using errcode = '22023';
    end if;
    if v_min < 0 or v_min <> round(v_min, 3) or (v_max is not null and v_max <> round(v_max, 3)) then
      raise exception 'Palier % : quantités positives, trois décimales au maximum.', i + 1 using errcode = '22023';
    end if;
    if v_max is null and i < n - 1 then
      raise exception 'Palier % : seul le dernier palier peut rester sans fin.', i + 1 using errcode = '22023';
    end if;
    if v_max is not null and v_max <= v_min then
      raise exception 'Palier % : la fin doit être supérieure au début.', i + 1 using errcode = '22023';
    end if;
    if i > 0 and v_min <= v_fin_prec then
      raise exception 'Palier % : il doit commencer après la fin du palier % (% m³).', i + 1, i, v_fin_prec using errcode = '22023';
    end if;
    v_fin_prec := v_max;
    v_out := v_out || jsonb_build_array(jsonb_build_object('min', v_min, 'max', v_max));
  end loop;
  return v_out;
end $$;
revoke all on function public.gt_verifier_paliers(jsonb) from public, anon;
grant execute on function public.gt_verifier_paliers(jsonb) to authenticated;

-- ---------- 3. enregistrer paliers + mode de calcul ----------
create or replace function public.gt_enregistrer_formules(p_formules jsonb, p_tva numeric, p_paliers jsonb)
returns public.gt_parametres language plpgsql security definer set search_path = public as $$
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
  select * into p from gt_parametres where id = 1 for update;

  if jsonb_typeof(p_formules) is distinct from 'array' then
    raise exception 'Mode de calcul vide.' using errcode = '22023';
  end if;
  -- identifiants courts et uniques, produits connus, palier existant
  if exists (select 1 from jsonb_array_elements(p_formules) f
             -- (pas de signe dollar dans cette expression : l editeur SQL de Supabase coupe le bloc a cet endroit)
             where length(coalesce(f ->> 'id', '')) not between 1 and 12
                or f ->> 'id' !~ '^[A-Z]' or f ->> 'id' ~ '[^A-Z0-9_]'
                or not (f ->> 'produit' = any (v_produits))
                or jsonb_typeof(f -> 'palier') is distinct from 'number'
                or (f ->> 'palier')::numeric not in (select generate_series(0, n - 1))) then
    raise exception 'Ligne de calcul invalide (identifiant, produit ou palier).' using errcode = '22023';
  end if;
  if (select count(distinct f ->> 'id') from jsonb_array_elements(p_formules) f) <> jsonb_array_length(p_formules) then
    raise exception 'Deux lignes portent le même identifiant.' using errcode = '22023';
  end if;
  -- exactement une ligne par produit et par palier
  if jsonb_array_length(p_formules) <> 6 * n
     or exists (select 1 from jsonb_array_elements(p_formules) f group by f ->> 'produit', f ->> 'palier' having count(*) > 1) then
    raise exception 'Chaque produit doit avoir exactement une ligne par palier.' using errcode = '22023';
  end if;
  -- une ligne déjà existante garde son produit ; PRFOD et PRGNR restent les seuls prix de référence, sur leur produit
  if exists (select 1 from jsonb_array_elements(p_formules) nf join jsonb_array_elements(p.formules) af on af ->> 'id' = nf ->> 'id'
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

  -- forme normalisée, rangée par produit puis par palier (ordre d'affichage)
  select jsonb_agg(jsonb_build_object(
           'id', f ->> 'id', 'produit', f ->> 'produit', 'palier', (f ->> 'palier')::int, 'mode', f ->> 'mode',
           'base', case when f ->> 'mode' = 'calc' then f ->> 'base' end,
           'ajout', case when f ->> 'mode' = 'calc' then (f ->> 'ajout')::numeric else 0 end,
           'ticpe', case when f ->> 'mode' = 'calc' then coalesce((f ->> 'ticpe')::boolean, false) else false end)
         order by array_position(v_produits, f ->> 'produit'), (f ->> 'palier')::int)
    into v_norm
    from jsonb_array_elements(p_formules) f;
  perform public.gt_calculer(v_norm, 1000, 1000, 0, p_tva);   -- refuse mode inconnu, base inexistante, base « décideur », boucle

  -- historique : lignes modifiées, ajoutées, supprimées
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
    return p;   -- rien n'a changé : pas de ligne d'historique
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
end $$;
revoke all on function public.gt_enregistrer_formules(jsonb, numeric, jsonb) from public, anon;
grant execute on function public.gt_enregistrer_formules(jsonb, numeric, jsonb) to authenticated;

-- ---------- 4. vérification ----------
select jsonb_array_length(paliers) as paliers_en_vigueur, jsonb_array_length(formules) as lignes_de_calcul,
       (select count(*) from public.gt_grilles where paliers is null) as grilles_sans_paliers
  from public.gt_parametres where id = 1;
