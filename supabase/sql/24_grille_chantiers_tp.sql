-- =====================================================================
-- Grille tarifaire · module « Chantiers TP » (grille chantiers + SMDEA), à exécuter après le 23.
--
-- À coller dans Supabase > SQL Editor, puis Run. Tout ou rien : en cas d'erreur, rien n'est appliqué.
-- Rejouable : relancer le script ne supprime ni les grilles chantiers ni l'historique.
--
-- Ce que fait le script :
--   1. gt_tp_parametres : configuration en vigueur (une seule ligne) : la liste des chantiers, leurs paliers
--      et leur mode de calcul, et les lots de l'accord-cadre SMDEA. Préremplie avec la grille du 04/12/2026.
--   2. gt_tp_grilles : une grille par semaine (lundi de publication du barème DIREM), avec le barème TTC
--      (gazole, GNR, fioul domestique, en € par litre), sa source (récupération automatique ou saisie),
--      les prix saisis à la main (« Par Andréa ») et une copie figée de la configuration et des prix calculés.
--   3. gt_tp_calculer : le calcul qui fait foi (même règle que js/tp-calcul.js) :
--        barème HT = TTC ÷ (1 + TVA), 5 décimales par litre ; base en € par m³ = barème HT/l × 1 000 ;
--        prix chantier HT en € par m³ = base + ajout ; prix SMDEA net HT/l = barème HT/l + majoration ou remise.
--   4. Écriture uniquement par les fonctions gt_tp_enregistrer_grille, gt_tp_modifier_grille,
--      gt_tp_supprimer_grille et gt_tp_enregistrer_parametres, réservées au rôle admin de l'outil
--      grille_tarifaire, et toutes consignées dans gt_journal.
--   Lecture : rôles lecteur et admin de l'outil grille_tarifaire (mêmes droits que la grille générale).
-- =====================================================================
begin;

-- ---------- 1. tables ----------
create table if not exists public.gt_tp_parametres (
  id int primary key default 1 check (id = 1),
  chantiers jsonb not null,
  smdea jsonb not null,
  maj_le timestamptz not null default now(),
  maj_par_email text
);
comment on table public.gt_tp_parametres is 'Grille chantiers TP : chantiers, paliers, mode de calcul et lots SMDEA en vigueur (une seule ligne). Modifié par gt_tp_enregistrer_parametres().';

create table if not exists public.gt_tp_grilles (
  id bigint generated always as identity primary key,
  lundi date not null unique check (extract(isodow from lundi) = 1),   -- lundi de publication du barème
  semaine int not null check (semaine between 1 and 53),
  annee int not null check (annee between 2020 and 2100),
  releve_le date,                                                     -- vendredi des prix relevés par le ministère
  gazole_ttc numeric(8,4) not null check (gazole_ttc > 0.3 and gazole_ttc < 5),
  gnr_ttc numeric(8,4) not null check (gnr_ttc > 0.3 and gnr_ttc < 5),
  fod_ttc numeric(8,4) not null check (fod_ttc > 0.3 and fod_ttc < 5),
  tva numeric(5,2) not null,
  source text not null check (source in ('auto', 'manuel')),
  source_detail jsonb not null default '{}'::jsonb,
  chantiers jsonb not null,          -- configuration figée au moment de l'enregistrement
  smdea jsonb not null,
  manuels jsonb not null default '{}'::jsonb,   -- id de ligne -> prix HT € / m³ saisi
  calcul jsonb not null,             -- { bases, lignes, smdea } calculé par gt_tp_calculer
  cree_le timestamptz not null default now(),
  cree_par uuid,
  cree_par_email text not null,
  modifie_le timestamptz,
  modifie_par_email text
);
comment on table public.gt_tp_grilles is 'Grille chantiers TP : une grille par semaine, barème DIREM TTC, prix calculés et configuration de ce jour-là.';
create index if not exists gt_tp_grilles_lundi on public.gt_tp_grilles (lundi desc);

-- Configuration d'origine (message de Quentin du 04/12/2026, bordereau SMDEA du 16/10/2026).
-- Ne remplace pas une configuration déjà modifiée.
insert into public.gt_tp_parametres (id, chantiers, smdea, maj_par_email)
values (1, '[{"id":"c1","nom":"Tous","lignes":[{"id":"l1","palier":null,"base":"MANUEL","ajout":0}]},{"id":"c2","nom":"Enrobés Sud","lignes":[{"id":"l2","palier":null,"base":"MANUEL","ajout":0}]},{"id":"c3","nom":"Eiffage Saint-Béat","lignes":[{"id":"l3","palier":null,"base":"PGNRD","ajout":60}]},{"id":"c4","nom":"Guintoli Tarbes","lignes":[{"id":"l4","palier":null,"base":"PGNRD","ajout":0}]},{"id":"c5","nom":"Omni Travaux","lignes":[{"id":"l5","palier":null,"base":"MANUEL","ajout":0}]},{"id":"c6","nom":"Razel-Bec tous","lignes":[{"id":"l6","palier":null,"base":"PGNRD","ajout":30}]},{"id":"c7","nom":"Sablière Malet","lignes":[{"id":"l7","palier":null,"base":"PGNRD","ajout":-15}]},{"id":"c8","nom":"Lherm TP GNR","lignes":[{"id":"l8","palier":null,"base":"PGNRD","ajout":-10}]},{"id":"c9","nom":"Lherm TP GO","lignes":[{"id":"l9","palier":null,"base":"PGOD","ajout":-10}]},{"id":"c10","nom":"NGE 31-81-82","lignes":[{"id":"l10","palier":"< 500 L","base":"PGNRD","ajout":60},{"id":"l11","palier":"500 L – 1 500 L","base":"PGNRD","ajout":0},{"id":"l12","palier":"1 501 L – 5 000 L","base":"PGNRD","ajout":-15},{"id":"l13","palier":"+ 5 000 L","base":"PGNRD","ajout":-20}]},{"id":"c11","nom":"NGE 11-09-65","lignes":[{"id":"l14","palier":"< 500 L","base":"PGNRD","ajout":90},{"id":"l15","palier":"500 L – 1 500 L","base":"PGNRD","ajout":30},{"id":"l16","palier":"1 501 L – 5 000 L","base":"PGNRD","ajout":5},{"id":"l17","palier":"+ 5 000 L","base":"PGNRD","ajout":-5}]}]'::jsonb, '[{"lot":1,"produit":"GO","lieu":"dans la cuve située au centre de LE FOSSAT","qmin":20000,"qmax":50000,"ajust":-0.01,"delai":"24h à 48h"},{"lot":2,"produit":"GNR","lieu":"dans la cuve située au centre de LE FOSSAT","qmin":1000,"qmax":5000,"ajust":-0.04,"delai":"24h à 48h"},{"lot":3,"produit":"GO","lieu":"dans la cuve située au centre de ST PAUL DE JARRAT","qmin":40000,"qmax":110000,"ajust":-0.01,"delai":"24h à 48h"},{"lot":4,"produit":"GNR","lieu":"dans la cuve située au centre de ST PAUL DE JARRAT","qmin":2000,"qmax":8000,"ajust":-0.04,"delai":"24h à 48h"},{"lot":5,"produit":"GO","lieu":"dans la cuve pour le centre de VILLENEUVE D''OLMES","qmin":12000,"qmax":30000,"ajust":-0.01,"delai":"24h à 48h"},{"lot":6,"produit":"GO","lieu":"dans la cuve pour l''usine de compostage de VILLENEUVE D''OLMES","qmin":15000,"qmax":32000,"ajust":-0.01,"delai":"24h à 48h"},{"lot":7,"produit":"GNR","lieu":"dans la cuve pour l''usine de compostage de VILLENEUVE D''OLMES","qmin":10000,"qmax":30000,"ajust":-0.04,"delai":"24h à 48h"},{"lot":8,"produit":"GO","lieu":"dans la cuve pour le centre de LUZENAC","qmin":5000,"qmax":30000,"ajust":0.01,"delai":"24h à 48h"},{"lot":9,"produit":"GO","lieu":"dans la cuve pour le centre de LATOUR DU CRIEU","qmin":5000,"qmax":30000,"ajust":0.01,"delai":"24h à 48h"},{"lot":10,"produit":"GO","lieu":"dans la cuve pour le centre de FOIX","qmin":5000,"qmax":30000,"ajust":0.01,"delai":"24h à 48h"},{"lot":11,"produit":"GO","lieu":"dans la cuve pour la station d''épuration du PAYS DE FOIX","qmin":15000,"qmax":60000,"ajust":0.01,"delai":"24h à 48h"},{"lot":12,"produit":"GO","lieu":"dans la cuve pour la station d''épuration de PAMIERS","qmin":15000,"qmax":60000,"ajust":-0.01,"delai":"24h à 48h"}]'::jsonb, 'installation')
on conflict (id) do nothing;

-- ---------- 2. historique : nouvelles actions ----------
alter table public.gt_journal drop constraint if exists gt_journal_action_check;
alter table public.gt_journal add constraint gt_journal_action_check check (action in (
  'grille_enregistree', 'grille_modifiee', 'grille_supprimee', 'formules_modifiees', 'ordre_modifie',
  'acces_ajoute', 'acces_modifie', 'acces_retire', 'envoi_email',
  'tp_grille_enregistree', 'tp_grille_modifiee', 'tp_grille_supprimee', 'tp_parametres_modifies'));

-- ---------- 3. contrôles de la configuration ----------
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

-- ---------- 4. calcul (même règle que js/tp-calcul.js) ----------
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
      v_lignes := v_lignes || jsonb_build_array(jsonb_build_object('id', l ->> 'id', 'palier', l -> 'palier', 'base', l ->> 'base',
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

-- Contrôles communs à l'enregistrement et à la modification. Renvoie les prix manuels nettoyés
-- (seulement les lignes « MANUEL » de la configuration, montants positifs, deux décimales).
create or replace function public.gt_tp_controler(p_chantiers jsonb, p_gazole numeric, p_gnr numeric, p_fod numeric, p_source text, p_manuels jsonb)
returns jsonb language plpgsql immutable set search_path = public as $$
declare v_ids text[]; v_out jsonb := '{}'::jsonb; r record;
begin
  if p_gazole is null or p_gnr is null or p_fod is null
     or least(p_gazole, p_gnr, p_fod) <= 0.3 or greatest(p_gazole, p_gnr, p_fod) >= 5 then
    raise exception 'Les trois prix du barème sont en euros par litre TTC (entre 0,30 et 5 €).' using errcode = '22023';
  end if;
  if p_gazole <> round(p_gazole, 4) or p_gnr <> round(p_gnr, 4) or p_fod <> round(p_fod, 4) then
    raise exception 'Barème : quatre décimales au maximum (le ministère publie des centimes d''euro par litre à deux décimales).' using errcode = '22023';
  end if;
  if coalesce(p_source, '') not in ('auto', 'manuel') then raise exception 'Source du barème inconnue.' using errcode = '22023'; end if;
  select array_agg(l ->> 'id') into v_ids
    from jsonb_array_elements(p_chantiers) c, jsonb_array_elements(c -> 'lignes') l where l ->> 'base' = 'MANUEL';
  if p_manuels is not null and jsonb_typeof(p_manuels) = 'object' then
    for r in select key, value from jsonb_each(p_manuels) loop
      continue when not (r.key = any (coalesce(v_ids, '{}'))) or jsonb_typeof(r.value) = 'null';
      if jsonb_typeof(r.value) <> 'number' or (r.value #>> '{}')::numeric <= 0 or (r.value #>> '{}')::numeric >= 10000
         or (r.value #>> '{}')::numeric <> round((r.value #>> '{}')::numeric, 2) then
        raise exception 'Prix saisis : montants HT en euros par m³, deux décimales au maximum.' using errcode = '22023';
      end if;
      v_out := v_out || jsonb_build_object(r.key, r.value);
    end loop;
  end if;
  return v_out;
end $$;
revoke all on function public.gt_tp_controler(jsonb, numeric, numeric, numeric, text, jsonb) from public, anon, authenticated;

create or replace function public.gt_tp_resume(g public.gt_tp_grilles)
returns jsonb language sql immutable set search_path = public as $$
  select jsonb_build_object('grille_id', g.id, 'lundi', g.lundi, 'semaine', g.semaine, 'annee', g.annee, 'releve_le', g.releve_le,
    'gazole_ttc', g.gazole_ttc, 'gnr_ttc', g.gnr_ttc, 'fod_ttc', g.fod_ttc, 'source', g.source, 'manuels', g.manuels)
$$;
revoke all on function public.gt_tp_resume(public.gt_tp_grilles) from public, anon, authenticated;

-- ---------- 5. enregistrer la grille d'une semaine ----------
create or replace function public.gt_tp_enregistrer_grille(
  p_lundi date, p_releve date, p_gazole numeric, p_gnr numeric, p_fod numeric, p_source text, p_source_detail jsonb, p_manuels jsonb)
returns public.gt_tp_grilles language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  p gt_tp_parametres; v_tva numeric; v_man jsonb; g gt_tp_grilles;
begin
  if not public.gt_est_admin() then
    raise exception 'Seuls les administrateurs de la grille tarifaire peuvent enregistrer la grille chantiers.' using errcode = '42501';
  end if;
  if p_lundi is null or extract(isodow from p_lundi) <> 1 then
    raise exception 'La semaine est désignée par son lundi.' using errcode = '22023';
  end if;
  if exists (select 1 from gt_tp_grilles where lundi = p_lundi) then
    raise exception 'La grille de la semaine % existe déjà : modifiez-la.', extract(week from p_lundi) using errcode = '23505';
  end if;
  select * into p from gt_tp_parametres where id = 1;
  select tva into v_tva from gt_parametres where id = 1;
  v_tva := coalesce(v_tva, 20);
  v_man := public.gt_tp_controler(p.chantiers, p_gazole, p_gnr, p_fod, p_source, p_manuels);

  insert into gt_tp_grilles (lundi, semaine, annee, releve_le, gazole_ttc, gnr_ttc, fod_ttc, tva, source, source_detail,
                             chantiers, smdea, manuels, calcul, cree_par, cree_par_email)
  values (p_lundi, extract(week from p_lundi)::int, extract(isoyear from p_lundi)::int, p_releve, p_gazole, p_gnr, p_fod, v_tva,
          p_source, coalesce(p_source_detail, '{}'::jsonb), p.chantiers, p.smdea, v_man,
          public.gt_tp_calculer(p.chantiers, p.smdea, p_gazole, p_gnr, p_fod, v_tva, v_man), auth.uid(), v_email)
  returning * into g;

  insert into gt_journal (par, par_email, action, detail)
  values (auth.uid(), v_email, 'tp_grille_enregistree', public.gt_tp_resume(g));
  return g;
end $$;
revoke all on function public.gt_tp_enregistrer_grille(date, date, numeric, numeric, numeric, text, jsonb, jsonb) from public, anon;
grant execute on function public.gt_tp_enregistrer_grille(date, date, numeric, numeric, numeric, text, jsonb, jsonb) to authenticated;

-- ---------- 6. modifier : recalcul avec la configuration de la grille, ou avec la configuration actuelle si demandé ----------
create or replace function public.gt_tp_modifier_grille(
  p_id bigint, p_releve date, p_gazole numeric, p_gnr numeric, p_fod numeric, p_source text, p_source_detail jsonb, p_manuels jsonb,
  p_config_actuelle boolean default false)
returns public.gt_tp_grilles language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  avant gt_tp_grilles; g gt_tp_grilles; p gt_tp_parametres; v_ch jsonb; v_sm jsonb; v_man jsonb;
begin
  if not public.gt_est_admin() then
    raise exception 'Seuls les administrateurs de la grille tarifaire peuvent modifier la grille chantiers.' using errcode = '42501';
  end if;
  select * into avant from gt_tp_grilles where id = p_id for update;
  if avant.id is null then raise exception 'Grille chantiers introuvable : elle a peut-être été supprimée.' using errcode = 'P0002'; end if;
  if coalesce(p_config_actuelle, false) then
    select * into p from gt_tp_parametres where id = 1;
    v_ch := p.chantiers; v_sm := p.smdea;
  else
    v_ch := avant.chantiers; v_sm := avant.smdea;
  end if;
  v_man := public.gt_tp_controler(v_ch, p_gazole, p_gnr, p_fod, p_source, p_manuels);

  update gt_tp_grilles set releve_le = p_releve, gazole_ttc = p_gazole, gnr_ttc = p_gnr, fod_ttc = p_fod, source = p_source,
         source_detail = coalesce(p_source_detail, '{}'::jsonb), chantiers = v_ch, smdea = v_sm, manuels = v_man,
         calcul = public.gt_tp_calculer(v_ch, v_sm, p_gazole, p_gnr, p_fod, avant.tva, v_man),
         modifie_le = now(), modifie_par_email = v_email
   where id = p_id
  returning * into g;

  insert into gt_journal (par, par_email, action, detail)
  values (auth.uid(), v_email, 'tp_grille_modifiee', jsonb_build_object('grille_id', g.id,
    'avant', public.gt_tp_resume(avant), 'apres', public.gt_tp_resume(g),
    'config_actuelle', coalesce(p_config_actuelle, false)));
  return g;
end $$;
revoke all on function public.gt_tp_modifier_grille(bigint, date, numeric, numeric, numeric, text, jsonb, jsonb, boolean) from public, anon;
grant execute on function public.gt_tp_modifier_grille(bigint, date, numeric, numeric, numeric, text, jsonb, jsonb, boolean) to authenticated;

-- ---------- 7. supprimer (copie complète dans l'historique) ----------
create or replace function public.gt_tp_supprimer_grille(p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare v_email text := lower(coalesce(auth.jwt() ->> 'email', '')); g gt_tp_grilles;
begin
  if not public.gt_est_admin() then
    raise exception 'Seuls les administrateurs de la grille tarifaire peuvent supprimer une grille chantiers.' using errcode = '42501';
  end if;
  delete from gt_tp_grilles where id = p_id returning * into g;
  if g.id is null then raise exception 'Grille chantiers introuvable : elle a peut-être déjà été supprimée.' using errcode = 'P0002'; end if;
  insert into gt_journal (par, par_email, action, detail)
  values (auth.uid(), v_email, 'tp_grille_supprimee', jsonb_build_object('resume', public.gt_tp_resume(g), 'copie', to_jsonb(g)));
end $$;
revoke all on function public.gt_tp_supprimer_grille(bigint) from public, anon;
grant execute on function public.gt_tp_supprimer_grille(bigint) to authenticated;

-- ---------- 8. modifier les chantiers et les lots SMDEA ----------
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

-- ---------- 9. RLS : lecture pour les rôles lecteur et admin, aucune écriture directe ----------
alter table public.gt_tp_parametres enable row level security;
alter table public.gt_tp_grilles enable row level security;
revoke all on public.gt_tp_parametres, public.gt_tp_grilles from anon, authenticated;
grant select on public.gt_tp_parametres, public.gt_tp_grilles to authenticated;
drop policy if exists gt_tp_parametres_lecture on public.gt_tp_parametres;
create policy gt_tp_parametres_lecture on public.gt_tp_parametres for select to authenticated using (public.gt_peut_lire());
drop policy if exists gt_tp_grilles_lecture on public.gt_tp_grilles;
create policy gt_tp_grilles_lecture on public.gt_tp_grilles for select to authenticated using (public.gt_peut_lire());

-- contrôle de la configuration d'origine (refuse le script si elle était incohérente)
select public.gt_tp_verifier(chantiers, smdea) from public.gt_tp_parametres where id = 1;

commit;

-- Vérification (lecture seule) : 11 chantiers, 17 lignes de prix, 12 lots SMDEA, et l'exemple du bordereau SMDEA
-- (barème du 12/10/2026 : 2,3283 € TTC gazole -> 1,94025 € HT/l ; lot 1 -> 1,93025 € HT/l).
select jsonb_array_length(chantiers) as chantiers,
       (select count(*) from jsonb_array_elements(chantiers) c, jsonb_array_elements(c -> 'lignes')) as lignes,
       jsonb_array_length(smdea) as lots_smdea,
       public.gt_tp_calculer(chantiers, smdea, 2.3283, 2.05, 1.5622, 20, '{}'::jsonb) #>> '{smdea,0,net_ht_l}' as lot1_net_ht_l
  from public.gt_tp_parametres where id = 1;
