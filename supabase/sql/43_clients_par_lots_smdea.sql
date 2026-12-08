-- =====================================================================
-- 43 · Grilles PRO spécifiques : grilles « par lots » et reprise de l'accord-cadre SMDEA (refonte, lot 3) — 08/12/2026
--
-- À exécuter une fois dans le SQL Editor de Supabase. Rejouable sans risque.
--  1. Deux types de grille client : « classique » (sections × paliers, € HT par m³, comme Malet et NGE)
--     et « par lots » (un prix par lot, € HT par litre, comme le bordereau SMDEA).
--     config.type = 'lots', config.lots = [{ id, lot, produit, base, designation, ville, qmin, qmax, ajust, delai }]
--     Prix net HT/l = barème DIREM HT/l de la semaine + ajust (€ par litre, 3 décimales). Le type ne change plus après la création.
--  2. SMDEA devient une grille spécifique par lots, reprise à l'identique des 12 lots de l'ancien onglet
--     (gt_tp_parametres.smdea), avec la ville sortie du lieu de livraison pour l'afficher dans sa colonne.
--     Envoi SUSPENDU et aucun destinataire : rien ne part chez SMDEA tant qu'un admin ne l'a pas décidé.
--     Les semaines déjà enregistrées gardent leur tableau SMDEA (archives des grilles PRO générales).
-- =====================================================================

begin;

-- ---------- 1. contrôles ----------
create or replace function public.gt_cli_verifier(p_config jsonb)
returns void language plpgsql immutable as $$
declare s jsonb; k jsonb; l jsonb; a jsonb; n int := 0; v_type text := coalesce(p_config ->> 'type', 'classique');
begin
  if v_type not in ('classique', 'lots') then raise exception 'Type de grille inconnu.' using errcode = '22023'; end if;
  if coalesce(jsonb_array_length(p_config -> 'mentions'), 0) > 8 then raise exception '8 mentions au plus.' using errcode = '22023'; end if;
  -- fichiers joints : sous-ensemble de pdf, xlsx, csv, au moins un (absent = PDF + Excel)
  if p_config ? 'formats' then
    if jsonb_typeof(p_config -> 'formats') <> 'array' or jsonb_array_length(p_config -> 'formats') = 0
       or exists (select 1 from jsonb_array_elements_text(p_config -> 'formats') f where f not in ('pdf', 'xlsx', 'csv')) then
      raise exception 'Fichiers joints : au moins un format parmi PDF, Excel et CSV.' using errcode = '22023';
    end if;
  end if;

  if v_type = 'lots' then
    if jsonb_typeof(p_config -> 'lots') <> 'array' or jsonb_array_length(p_config -> 'lots') not between 1 and 30 then
      raise exception 'De 1 à 30 lots.' using errcode = '22023';
    end if;
    for l in select * from jsonb_array_elements(p_config -> 'lots') loop
      n := n + 1;
      if jsonb_typeof(l -> 'lot') <> 'number' or (l ->> 'lot')::numeric <> trunc((l ->> 'lot')::numeric) or (l ->> 'lot')::numeric not between 1 and 999 then
        raise exception 'Lot % : numéro de lot entre 1 et 999.', n using errcode = '22023';
      end if;
      if coalesce(l ->> 'base', '') not in ('PGNRD', 'PGOD', 'PFODD') then raise exception 'Lot % : base de calcul inconnue.', l ->> 'lot' using errcode = '22023'; end if;
      if coalesce(l ->> 'produit', '') not in ('gnr', 'gnr_plus', 'fod', 'gazole') then raise exception 'Lot % : produit inconnu.', l ->> 'lot' using errcode = '22023'; end if;
      if coalesce(btrim(l ->> 'designation'), '') = '' or length(l ->> 'designation') > 200 then
        raise exception 'Lot % : désignation obligatoire (200 caractères au plus).', l ->> 'lot' using errcode = '22023';
      end if;
      if length(coalesce(l ->> 'ville', '')) > 60 or length(coalesce(l ->> 'delai', '')) > 40 then
        raise exception 'Lot % : ville (60 caractères) ou délai (40 caractères) trop long.', l ->> 'lot' using errcode = '22023';
      end if;
      if jsonb_typeof(l -> 'qmin') <> 'number' or jsonb_typeof(l -> 'qmax') <> 'number'
         or (l ->> 'qmin')::numeric < 0 or (l ->> 'qmax')::numeric < (l ->> 'qmin')::numeric
         or (l ->> 'qmin')::numeric <> trunc((l ->> 'qmin')::numeric) or (l ->> 'qmax')::numeric <> trunc((l ->> 'qmax')::numeric) then
        raise exception 'Lot % : quantités en litres, maximum au moins égal au minimum.', l ->> 'lot' using errcode = '22023';
      end if;
      if jsonb_typeof(l -> 'ajust') <> 'number' or abs((l ->> 'ajust')::numeric) >= 1 or round((l ->> 'ajust')::numeric, 3) <> (l ->> 'ajust')::numeric then
        raise exception 'Lot % : majoration ou remise en euros par litre, trois décimales au plus.', l ->> 'lot' using errcode = '22023';
      end if;
    end loop;
    if (select count(distinct (x ->> 'lot')::numeric) from jsonb_array_elements(p_config -> 'lots') x) <> jsonb_array_length(p_config -> 'lots') then
      raise exception 'Deux lots portent le même numéro.' using errcode = '22023';
    end if;
    return;
  end if;

  if jsonb_typeof(p_config -> 'sections') <> 'array' or jsonb_array_length(p_config -> 'sections') not between 1 and 6 then
    raise exception 'De 1 à 6 sections.' using errcode = '22023';
  end if;
  for s in select * from jsonb_array_elements(p_config -> 'sections') loop
    n := n + 1;
    if coalesce(btrim(s ->> 'titre'), '') = '' then raise exception 'Section % : titre obligatoire.', n using errcode = '22023'; end if;
    if jsonb_typeof(s -> 'colonnes') <> 'array' or jsonb_array_length(s -> 'colonnes') not between 1 and 4 then
      raise exception 'Section % : de 1 à 4 colonnes produit.', n using errcode = '22023';
    end if;
    if jsonb_typeof(s -> 'lignes') <> 'array' or jsonb_array_length(s -> 'lignes') not between 1 and 12 then
      raise exception 'Section % : de 1 à 12 paliers.', n using errcode = '22023';
    end if;
    for k in select * from jsonb_array_elements(s -> 'colonnes') loop
      if coalesce(k ->> 'base', '') not in ('PGNRD', 'PGOD', 'PFODD') then raise exception 'Section % : base de calcul inconnue.', n using errcode = '22023'; end if;
      if coalesce(k ->> 'produit', '') not in ('gnr', 'gnr_plus', 'fod', 'gazole') then raise exception 'Section % : produit inconnu.', n using errcode = '22023'; end if;
      if coalesce(btrim(k ->> 'libelle'), '') = '' or coalesce(k ->> 'id', '') = '' then raise exception 'Section % : chaque colonne a un libellé.', n using errcode = '22023'; end if;
    end loop;
    for l in select * from jsonb_array_elements(s -> 'lignes') loop
      if coalesce(btrim(l ->> 'palier'), '') = '' then raise exception 'Section % : chaque palier a un libellé.', n using errcode = '22023'; end if;
      for a in select value from jsonb_each(coalesce(l -> 'ajouts', '{}')) loop
        if jsonb_typeof(a) not in ('number', 'null') or (jsonb_typeof(a) = 'number' and abs(a::text::numeric) > 1000) then
          raise exception 'Section %, palier % : ajout invalide (entre −1 000 et +1 000 € par m³).', n, l ->> 'palier' using errcode = '22023';
        end if;
      end loop;
    end loop;
  end loop;
end $$;

-- ---------- 2. enregistrement (repris du SQL 41, avec le type et les lots) ----------
create or replace function public.gt_cli_enregistrer(p_id bigint, p_client jsonb)
returns public.gt_clients language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_type text := coalesce(p_client #>> '{config,type}', 'classique');
  v_cfg jsonb; v_dest text[]; v_cop text[]; v_slug text; c gt_clients; avant gt_clients;
begin
  if not public.gt_est_admin() then
    raise exception 'Seuls les administrateurs de la grille tarifaire peuvent modifier les grilles clients.' using errcode = '42501';
  end if;
  perform public.gt_cli_verifier(p_client -> 'config');
  if coalesce(p_client ->> 'mode', 'arret') not in ('arret', 'auto') then raise exception 'Mode d''envoi inconnu.' using errcode = '22023'; end if;
  if jsonb_typeof(p_client #> '{config,adblue,prix}') not in ('number', 'null')
     or (jsonb_typeof(p_client #> '{config,adblue,prix}') = 'number' and (p_client #>> '{config,adblue,prix}')::numeric not between 0 and 5) then
    raise exception 'Prix AdBlue invalide (entre 0 et 5 € HT par litre).' using errcode = '22023';
  end if;
  if length(coalesce(p_client #>> '{config,mail,objet}', '')) > 200 or length(coalesce(p_client #>> '{config,mail,corps}', '')) > 4000 then
    raise exception 'Texte de l''e-mail trop long (objet 200, texte 4 000 caractères au plus).' using errcode = '22023';
  end if;
  if btrim(coalesce(p_client #>> '{config,mail,corps}', '')) <> ''
     and (select count(*) from regexp_matches(p_client #>> '{config,mail,corps}', '\{grille\}', 'g')) <> 1 then
    raise exception 'Le texte de l''e-mail doit contenir la balise {grille} une fois.' using errcode = '22023';
  end if;
  -- forme normalisée : seules les clés connues sont gardées
  select jsonb_build_object(
    'type', v_type,
    'titre', nullif(btrim(coalesce(p_client #>> '{config,titre}', '')), ''),
    'mentions', coalesce((select jsonb_agg(btrim(m)) from jsonb_array_elements_text(coalesce(p_client #> '{config,mentions}', '[]')) m where btrim(m) <> ''), '[]'),
    'adblue', jsonb_build_object(
      'prix', case when jsonb_typeof(p_client #> '{config,adblue,prix}') = 'number' then round((p_client #>> '{config,adblue,prix}')::numeric, 3) end,
      'condition', left(coalesce(btrim(p_client #>> '{config,adblue,condition}'), ''), 60)),
    'formats', coalesce((select jsonb_agg(x order by array_position(array['pdf','xlsx','csv'], x))
                         from (select distinct x from jsonb_array_elements_text(coalesce(p_client #> '{config,formats}', '[]')) x) y), '["pdf","xlsx"]'),
    'mail', jsonb_build_object(
      'objet', btrim(regexp_replace(coalesce(p_client #>> '{config,mail,objet}', ''), '\s+', ' ', 'g')),
      'corps', btrim(replace(coalesce(p_client #>> '{config,mail,corps}', ''), E'\r', ''))))
  into v_cfg;
  if v_type = 'lots' then
    v_cfg := v_cfg || jsonb_build_object('lots', (select jsonb_agg(jsonb_build_object(
        'id', coalesce(nullif(l ->> 'id', ''), 'l' || (l ->> 'lot')), 'lot', (l ->> 'lot')::int, 'produit', l ->> 'produit', 'base', l ->> 'base',
        'designation', btrim(l ->> 'designation'), 'ville', btrim(coalesce(l ->> 'ville', '')),
        'qmin', (l ->> 'qmin')::bigint, 'qmax', (l ->> 'qmax')::bigint, 'ajust', round((l ->> 'ajust')::numeric, 3),
        'delai', btrim(coalesce(l ->> 'delai', ''))) order by i)
      from jsonb_array_elements(p_client #> '{config,lots}') with ordinality x(l, i)));
  else
    v_cfg := v_cfg || jsonb_build_object('sections', (select jsonb_agg(jsonb_build_object(
        'id', s ->> 'id', 'titre', btrim(s ->> 'titre'), 'sous_titre', coalesce(btrim(s ->> 'sous_titre'), ''),
        'colonnes', (select jsonb_agg(jsonb_build_object('id', k ->> 'id', 'libelle', btrim(k ->> 'libelle'), 'base', k ->> 'base', 'produit', k ->> 'produit') order by j)
                       from jsonb_array_elements(s -> 'colonnes') with ordinality y(k, j)),
        'lignes', (select jsonb_agg(jsonb_build_object('id', l ->> 'id', 'palier', btrim(l ->> 'palier'),
                      'ajouts', (select coalesce(jsonb_object_agg(k ->> 'id', case when jsonb_typeof(l -> 'ajouts' -> (k ->> 'id')) = 'number' then l -> 'ajouts' -> (k ->> 'id') else 'null'::jsonb end), '{}')
                                   from jsonb_array_elements(s -> 'colonnes') k)) order by j)
                     from jsonb_array_elements(s -> 'lignes') with ordinality y(l, j))) order by i)
        from jsonb_array_elements(p_client #> '{config,sections}') with ordinality x(s, i)));
  end if;
  select coalesce(array_agg(distinct lower(btrim(m))) filter (where btrim(m) <> ''), '{}') into v_dest from jsonb_array_elements_text(coalesce(p_client -> 'destinataires', '[]')) m;
  select coalesce(array_agg(distinct lower(btrim(m))) filter (where btrim(m) <> ''), '{}') into v_cop from jsonb_array_elements_text(coalesce(p_client -> 'copies', '[]')) m;

  if p_id is null then
    v_slug := coalesce(nullif(p_client ->> 'slug', ''), trim(both '-' from regexp_replace(lower(translate(p_client ->> 'nom', 'àâäéèêëîïôöùûüç', 'aaaeeeeiioouuuc')), '[^a-z0-9]+', '-', 'g')));
    v_slug := left(coalesce(nullif(v_slug, ''), 'client'), 24);
    if length(v_slug) < 2 or exists (select 1 from gt_clients where slug = v_slug) then
      v_slug := v_slug || '-' || substr(md5(random()::text), 1, 5);
    end if;
    insert into gt_clients (slug, nom, actif, mode, config, destinataires, copies, test_a, ordre, maj_par_email)
    values (v_slug, btrim(p_client ->> 'nom'), coalesce((p_client ->> 'actif')::boolean, true), coalesce(p_client ->> 'mode', 'arret'),
            v_cfg, v_dest, v_cop, coalesce(nullif(lower(btrim(p_client ->> 'test_a')), ''), v_email), coalesce((select max(ordre) + 1 from gt_clients), 1), v_email)
    returning * into c;
  else
    select * into avant from gt_clients where id = p_id for update;
    if not found then raise exception 'Grille client introuvable.' using errcode = 'P0002'; end if;
    if coalesce(avant.config ->> 'type', 'classique') <> v_type then
      raise exception 'Le type de grille (classique ou par lots) ne change pas après la création : créez une nouvelle grille.' using errcode = '22023';
    end if;
    update gt_clients set nom = btrim(p_client ->> 'nom'), actif = coalesce((p_client ->> 'actif')::boolean, actif),
      mode = coalesce(p_client ->> 'mode', mode), config = v_cfg, destinataires = v_dest, copies = v_cop,
      test_a = coalesce(nullif(lower(btrim(p_client ->> 'test_a')), ''), test_a), maj_le = now(), maj_par_email = v_email
    where id = p_id returning * into c;
  end if;
  insert into gt_journal (par, par_email, action, detail)
  values (auth.uid(), v_email, 'cli_grille_enregistree', jsonb_build_object('client_id', c.id, 'nom', c.nom, 'mode', c.mode,
    'avant', case when avant.id is null then null else jsonb_build_object('mode', avant.mode, 'config', avant.config, 'destinataires', avant.destinataires, 'copies', avant.copies) end,
    'apres', jsonb_build_object('config', c.config, 'destinataires', c.destinataires, 'copies', c.copies)));
  return c;
end $$;
revoke all on function public.gt_cli_enregistrer(bigint, jsonb) from public, anon;
grant execute on function public.gt_cli_enregistrer(bigint, jsonb) to authenticated;

-- ---------- 3. grilles existantes : type explicite ----------
update public.gt_clients set config = config || '{"type": "classique"}' where not (config ? 'type');

-- ---------- 4. reprise de SMDEA (une seule fois) ----------
-- « dans la cuve située au centre de LE FOSSAT » -> désignation « Fourniture de gazole supérieur livré dans la cuve située au centre »,
-- ville « LE FOSSAT » (fin du lieu en capitales après de / du / des / d'). Même règle que lotDepuisSmdea (js/cli-calcul.js).
insert into public.gt_clients (slug, nom, actif, mode, config, destinataires, copies, test_a, ordre, maj_par_email)
select 'smdea', 'SMDEA', true, 'arret',
  jsonb_build_object(
    'type', 'lots', 'titre', 'Accord-cadre SMDEA',
    'lots', (select jsonb_agg(jsonb_build_object(
        'id', 'l' || (l ->> 'lot'), 'lot', (l ->> 'lot')::int,
        'produit', case when l ->> 'produit' = 'GNR' then 'gnr' else 'gazole' end,
        'base', case when l ->> 'produit' = 'GNR' then 'PGNRD' else 'PGOD' end,
        'designation', 'Fourniture de ' || case when l ->> 'produit' = 'GNR' then 'GNR supérieur' else 'gazole supérieur' end || ' livré '
                       || coalesce((regexp_match(btrim(l ->> 'lieu'), '^(.*?)\s+(?:de|du|des|d'')\s*([A-ZÀ-ÖØ-Þ][A-ZÀ-ÖØ-Þ'' -]*)$'))[1], btrim(l ->> 'lieu')),
        'ville', coalesce(btrim((regexp_match(btrim(l ->> 'lieu'), '^(.*?)\s+(?:de|du|des|d'')\s*([A-ZÀ-ÖØ-Þ][A-ZÀ-ÖØ-Þ'' -]*)$'))[2]), ''),
        'qmin', (l ->> 'qmin')::bigint, 'qmax', (l ->> 'qmax')::bigint, 'ajust', (l ->> 'ajust')::numeric,
        'delai', coalesce(nullif(btrim(l ->> 'delai'), ''), '24h à 48h')) order by (l ->> 'lot')::int)
      from jsonb_array_elements(p.smdea) l),
    'mentions', jsonb_build_array(
      'La majoration ou la remise est exprimée en euro et reste ferme pour toute la durée du marché, y compris les périodes de reconduction.',
      'Les quantités annuelles sont données à titre purement indicatif. Délai de livraison plafonné à 2 jours (article 1.4 du C.C.A.P.).'),
    'adblue', jsonb_build_object('prix', null, 'condition', ''),
    'formats', jsonb_build_array('pdf'),
    'mail', jsonb_build_object('objet', '', 'corps', '')),
  '{}', array['romain.b@hympyr.fr', 'marie.c@hympyr.fr', 'andrea.d@hympyr.fr'], 'quentin.d@hympyr.fr',
  coalesce((select max(ordre) + 1 from public.gt_clients), 1), 'reprise SMDEA (SQL 43)'
from public.gt_tp_parametres p
where p.id = 1 and jsonb_array_length(p.smdea) > 0
  and not exists (select 1 from public.gt_clients where slug = 'smdea');

insert into public.gt_journal (par, par_email, action, detail)
select null, 'reprise SMDEA (SQL 43)', 'cli_grille_enregistree',
  jsonb_build_object('client_id', c.id, 'nom', c.nom, 'mode', c.mode, 'avant', null, 'reprise', 'onglet SMDEA des chantiers TP',
                     'apres', jsonb_build_object('config', c.config, 'destinataires', c.destinataires, 'copies', c.copies))
from public.gt_clients c
where c.slug = 'smdea' and c.maj_par_email = 'reprise SMDEA (SQL 43)'
  and not exists (select 1 from public.gt_journal j where j.action = 'cli_grille_enregistree' and j.detail ->> 'reprise' is not null);

commit;

-- ---------- contrôle : 12 lots, chacun avec sa ville ; envoi suspendu, aucun destinataire ----------
select c.nom, c.mode, cardinality(c.destinataires) as destinataires, l ->> 'lot' as lot, l ->> 'ville' as ville, l ->> 'designation' as designation, l ->> 'ajust' as ajust
from public.gt_clients c, jsonb_array_elements(c.config -> 'lots') l
where c.slug = 'smdea'
order by (l ->> 'lot')::int;
