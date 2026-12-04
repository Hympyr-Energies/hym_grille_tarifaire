-- =====================================================================
-- Grille tarifaire · Chantiers TP : produit de chaque ligne (couleur du prix)
--
-- À coller dans Supabase > SQL Editor, puis Run, APRÈS le script 24. Tout ou rien ; rejouable.
--
-- Demande de Quentin du 04/12/2026 : chaque ligne de la grille chantiers porte un produit (GNR, FOD ou gazole
-- routier), modifiable par un administrateur, qui donne la couleur de fond du prix (orange, rouge, jaune).
--   1. gt_tp_verifier accepte la clé « produit » (gnr, fod, gazole) sur chaque ligne.
--   2. gt_tp_calculer et gt_tp_enregistrer_parametres la conservent. Sans produit, il est déduit de la base :
--      PGNRD -> GNR, PGOD -> gazole, PFODD -> FOD, prix saisi -> GNR (les prix saisis sont toujours du GNR).
--   3. La configuration en vigueur reçoit le produit de chaque ligne. Les semaines déjà enregistrées ne sont pas
--      modifiées : l'outil applique la même règle par défaut pour les afficher.
-- Le calcul des prix ne change pas.
-- =====================================================================
begin;

-- ---------- 1. contrôles ----------
create or replace function public.gt_tp_verifier(p_chantiers jsonb, p_smdea jsonb)
returns void language plpgsql immutable set search_path = public as $$
declare c jsonb; l jsonb; v_noms text[] := '{}'; v_ids text[] := '{}'; v_pal text[]; v_nom text; v_lots int[] := '{}'; v_nb int;
begin
  if jsonb_typeof(p_chantiers) is distinct from 'array' or jsonb_array_length(p_chantiers) = 0 then
    raise exception 'La grille doit compter au moins un chantier.' using errcode = '22023';
  end if;
  for c in select value from jsonb_array_elements(p_chantiers) loop
    v_nom := btrim(coalesce(c ->> 'nom', ''));
    if v_nom = '' or length(v_nom) > 80 then raise exception 'Chaque chantier a un nom (80 caractères au plus).' using errcode = '22023'; end if;
    if lower(v_nom) = any (v_noms) then raise exception '% : ce nom est déjà utilisé.', v_nom using errcode = '22023'; end if;
    v_noms := v_noms || lower(v_nom);
    if coalesce(c ->> 'id', '') = '' or (c ->> 'id') = any (v_ids) then raise exception '% : identifiant de chantier manquant ou en double.', v_nom using errcode = '22023'; end if;
    v_ids := v_ids || (c ->> 'id');
    if jsonb_typeof(c -> 'lignes') is distinct from 'array' or jsonb_array_length(c -> 'lignes') = 0 then
      raise exception '% : au moins une ligne.', v_nom using errcode = '22023';
    end if;
    v_nb := jsonb_array_length(c -> 'lignes'); v_pal := '{}';
    for l in select value from jsonb_array_elements(c -> 'lignes') loop
      if coalesce(l ->> 'id', '') = '' or (l ->> 'id') = any (v_ids) then raise exception '% : identifiant de ligne manquant ou en double.', v_nom using errcode = '22023'; end if;
      v_ids := v_ids || (l ->> 'id');
      if coalesce(l ->> 'base', '') not in ('PGNRD', 'PGOD', 'PFODD', 'MANUEL') then raise exception '% : base de calcul inconnue.', v_nom using errcode = '22023'; end if;
      -- produit (facultatif, sinon déduit de la base) : décide de la couleur du prix
      if coalesce(l ->> 'produit', '') not in ('', 'gnr', 'fod', 'gazole') then raise exception '% : produit GNR, FOD ou gazole.', v_nom using errcode = '22023'; end if;
      if jsonb_typeof(l -> 'ajout') is distinct from 'number' or (l ->> 'ajout')::numeric <> round((l ->> 'ajout')::numeric, 2)
         or abs((l ->> 'ajout')::numeric) >= 10000 then
        raise exception '% : montant ajouté en euros par m³, deux décimales au maximum.', v_nom using errcode = '22023';
      end if;
      if v_nb > 1 and btrim(coalesce(l ->> 'palier', '')) = '' then raise exception '% : chaque palier a un libellé quand le chantier en a plusieurs.', v_nom using errcode = '22023'; end if;
      if btrim(coalesce(l ->> 'palier', '')) <> '' and lower(btrim(l ->> 'palier')) = any (v_pal) then raise exception '% : palier en double.', v_nom using errcode = '22023'; end if;
      v_pal := v_pal || lower(btrim(coalesce(l ->> 'palier', '')));
    end loop;
  end loop;

  if jsonb_typeof(p_smdea) is distinct from 'array' or jsonb_array_length(p_smdea) = 0 then
    raise exception 'SMDEA : au moins un lot.' using errcode = '22023';
  end if;
  for l in select value from jsonb_array_elements(p_smdea) loop
    if jsonb_typeof(l -> 'lot') is distinct from 'number' or (l ->> 'lot')::numeric <> trunc((l ->> 'lot')::numeric) or (l ->> 'lot')::int < 1
       or (l ->> 'lot')::int = any (v_lots) then
      raise exception 'SMDEA : numéro de lot manquant ou en double.' using errcode = '22023';
    end if;
    v_lots := v_lots || (l ->> 'lot')::int;
    if coalesce(l ->> 'produit', '') not in ('GO', 'GNR') then raise exception 'SMDEA lot % : produit GO ou GNR.', l ->> 'lot' using errcode = '22023'; end if;
    if btrim(coalesce(l ->> 'lieu', '')) = '' then raise exception 'SMDEA lot % : lieu de livraison manquant.', l ->> 'lot' using errcode = '22023'; end if;
    if jsonb_typeof(l -> 'qmin') is distinct from 'number' or jsonb_typeof(l -> 'qmax') is distinct from 'number'
       or (l ->> 'qmin')::numeric < 0 or (l ->> 'qmax')::numeric < (l ->> 'qmin')::numeric then
      raise exception 'SMDEA lot % : quantités minimum et maximum en litres.', l ->> 'lot' using errcode = '22023';
    end if;
    if jsonb_typeof(l -> 'ajust') is distinct from 'number' or (l ->> 'ajust')::numeric <> round((l ->> 'ajust')::numeric, 3)
       or abs((l ->> 'ajust')::numeric) >= 1 then
      raise exception 'SMDEA lot % : majoration ou remise en euros par litre, trois décimales au maximum.', l ->> 'lot' using errcode = '22023';
    end if;
  end loop;
end $$;
revoke all on function public.gt_tp_verifier(jsonb, jsonb) from public, anon;
grant execute on function public.gt_tp_verifier(jsonb, jsonb) to authenticated;

-- ---------- 2. calcul ----------
create or replace function public.gt_tp_calculer(p_chantiers jsonb, p_smdea jsonb, p_gazole numeric, p_gnr numeric, p_fod numeric,
                                                 p_tva numeric, p_manuels jsonb)
returns jsonb language plpgsql immutable set search_path = public as $$
declare
  k numeric := 1 + p_tva / 100;
  go_l numeric := round(p_gazole / k, 5); gnr_l numeric := round(p_gnr / k, 5); fod_l numeric := round(p_fod / k, 5);
  v_bases jsonb; c jsonb; l jsonb; v_lignes jsonb; v_out jsonb := '[]'::jsonb; v_smdea jsonb := '[]'::jsonb; v_ht numeric; v_base numeric;
begin
  v_bases := jsonb_build_object(
    'PGNRD', jsonb_build_object('ttc_l', p_gnr, 'ht_l', gnr_l, 'ht_m3', round(gnr_l * 1000, 2)),
    'PGOD', jsonb_build_object('ttc_l', p_gazole, 'ht_l', go_l, 'ht_m3', round(go_l * 1000, 2)),
    'PFODD', jsonb_build_object('ttc_l', p_fod, 'ht_l', fod_l, 'ht_m3', round(fod_l * 1000, 2)));
  for c in select value from jsonb_array_elements(p_chantiers) loop
    v_lignes := '[]'::jsonb;
    for l in select value from jsonb_array_elements(c -> 'lignes') loop
      if l ->> 'base' = 'MANUEL' then
        v_ht := case when jsonb_typeof(p_manuels -> (l ->> 'id')) = 'number' then round((p_manuels ->> (l ->> 'id'))::numeric, 2) end;
      else
        v_base := (v_bases -> (l ->> 'base') ->> 'ht_m3')::numeric;
        v_ht := round(v_base + (l ->> 'ajout')::numeric, 2);
      end if;
      v_lignes := v_lignes || jsonb_build_array(jsonb_build_object('id', l ->> 'id', 'palier', l -> 'palier', 'base', l ->> 'base', 'produit', coalesce(nullif(l ->> 'produit', ''), (case l ->> 'base' when 'PGOD' then 'gazole' when 'PFODD' then 'fod' else 'gnr' end)),
        'ajout', case when l ->> 'base' = 'MANUEL' then 0 else (l ->> 'ajout')::numeric end, 'ht_m3', v_ht));
    end loop;
    v_out := v_out || jsonb_build_array(jsonb_build_object('id', c ->> 'id', 'nom', c ->> 'nom', 'lignes', v_lignes));
  end loop;
  for l in select value from jsonb_array_elements(p_smdea) loop
    v_base := case when l ->> 'produit' = 'GNR' then gnr_l else go_l end;
    v_smdea := v_smdea || jsonb_build_array(jsonb_build_object('lot', (l ->> 'lot')::int, 'produit', l ->> 'produit',
      'bareme_ht_l', v_base, 'ajust', (l ->> 'ajust')::numeric, 'net_ht_l', round(v_base + (l ->> 'ajust')::numeric, 5)));
  end loop;
  return jsonb_build_object('bases', v_bases, 'lignes', v_out, 'smdea', v_smdea);
end $$;
revoke all on function public.gt_tp_calculer(jsonb, jsonb, numeric, numeric, numeric, numeric, jsonb) from public, anon;
grant execute on function public.gt_tp_calculer(jsonb, jsonb, numeric, numeric, numeric, numeric, jsonb) to authenticated;

-- ---------- 3. enregistrement de la configuration ----------
create or replace function public.gt_tp_enregistrer_parametres(p_chantiers jsonb, p_smdea jsonb)
returns public.gt_tp_parametres language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  p gt_tp_parametres; v_ch jsonb; v_sm jsonb; v_aj jsonb; v_su jsonb; v_mo jsonb; v_lots jsonb;
begin
  if not public.gt_est_admin() then
    raise exception 'Seuls les administrateurs de la grille tarifaire peuvent modifier les chantiers.' using errcode = '42501';
  end if;
  perform public.gt_tp_verifier(p_chantiers, p_smdea);
  -- forme normalisée : seules les clés connues sont gardées
  select jsonb_agg(jsonb_build_object('id', c ->> 'id', 'nom', btrim(c ->> 'nom'), 'lignes',
           (select jsonb_agg(jsonb_build_object('id', l ->> 'id', 'palier', nullif(btrim(coalesce(l ->> 'palier', '')), ''), 'base', l ->> 'base',
                    'produit', coalesce(nullif(l ->> 'produit', ''), (case l ->> 'base' when 'PGOD' then 'gazole' when 'PFODD' then 'fod' else 'gnr' end)),
                    'ajout', case when l ->> 'base' = 'MANUEL' then 0 else (l ->> 'ajout')::numeric end) order by j)
              from jsonb_array_elements(c -> 'lignes') with ordinality y(l, j))) order by i)
    into v_ch from jsonb_array_elements(p_chantiers) with ordinality x(c, i);
  select jsonb_agg(jsonb_build_object('lot', (l ->> 'lot')::int, 'produit', l ->> 'produit', 'lieu', btrim(l ->> 'lieu'),
           'qmin', (l ->> 'qmin')::numeric, 'qmax', (l ->> 'qmax')::numeric, 'ajust', (l ->> 'ajust')::numeric,
           'delai', coalesce(nullif(btrim(l ->> 'delai'), ''), '24h à 48h')) order by (l ->> 'lot')::int)
    into v_sm from jsonb_array_elements(p_smdea) l;

  select * into p from gt_tp_parametres where id = 1 for update;
  if p.chantiers = v_ch and p.smdea = v_sm then return p; end if;   -- rien n'a changé

  -- détail pour l'historique : chantiers ajoutés, supprimés, modifiés ; lots modifiés
  select coalesce(jsonb_agg(n.c ->> 'nom'), '[]') into v_aj from jsonb_array_elements(v_ch) n(c)
   where not exists (select 1 from jsonb_array_elements(p.chantiers) a(c) where a.c ->> 'id' = n.c ->> 'id');
  select coalesce(jsonb_agg(a.c ->> 'nom'), '[]') into v_su from jsonb_array_elements(p.chantiers) a(c)
   where not exists (select 1 from jsonb_array_elements(v_ch) n(c) where n.c ->> 'id' = a.c ->> 'id');
  select coalesce(jsonb_agg(jsonb_build_object('avant', a.c, 'apres', n.c)), '[]') into v_mo
    from jsonb_array_elements(v_ch) n(c) join jsonb_array_elements(p.chantiers) a(c) on a.c ->> 'id' = n.c ->> 'id'
   where a.c <> n.c;
  select coalesce(jsonb_agg(jsonb_build_object('avant', a.l, 'apres', n.l)), '[]') into v_lots
    from jsonb_array_elements(v_sm) n(l) full join jsonb_array_elements(p.smdea) a(l) on (a.l ->> 'lot') = (n.l ->> 'lot')
   where a.l is distinct from n.l;

  update gt_tp_parametres set chantiers = v_ch, smdea = v_sm, maj_le = now(), maj_par_email = v_email where id = 1
  returning * into p;
  insert into gt_journal (par, par_email, action, detail)
  values (auth.uid(), v_email, 'tp_parametres_modifies', jsonb_build_object('ajoutes', v_aj, 'supprimes', v_su, 'modifies', v_mo, 'lots', v_lots));
  return p;
end $$;
revoke all on function public.gt_tp_enregistrer_parametres(jsonb, jsonb) from public, anon;
grant execute on function public.gt_tp_enregistrer_parametres(jsonb, jsonb) to authenticated;

-- ---------- 4. produit sur chaque ligne de la configuration en vigueur ----------
update public.gt_tp_parametres p
   set chantiers = (
     select jsonb_agg(jsonb_set(c, '{lignes}', (
              select jsonb_agg(l || jsonb_build_object('produit', coalesce(nullif(l ->> 'produit', ''), (case l ->> 'base' when 'PGOD' then 'gazole' when 'PFODD' then 'fod' else 'gnr' end))) order by j)
                from jsonb_array_elements(c -> 'lignes') with ordinality y(l, j))) order by i)
       from jsonb_array_elements(p.chantiers) with ordinality x(c, i))
 where p.id = 1;

commit;

-- Vérification (lecture seule) : nombre de lignes par produit dans la configuration en vigueur
-- (attendu avec la grille d'origine : 16 gnr, 1 gazole).
select l ->> 'produit' as produit, count(*) as lignes
  from public.gt_tp_parametres p, jsonb_array_elements(p.chantiers) c, jsonb_array_elements(c -> 'lignes') l
 where p.id = 1 group by 1 order by 1;
