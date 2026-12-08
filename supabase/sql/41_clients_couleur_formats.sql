-- 41 · Grilles clients : couleur « GNR TP Esso Motor Plus » (marron foncé) et choix des fichiers joints (PDF, Excel, CSV) — 08/12/2026
--
-- À exécuter dans le SQL Editor de Supabase (projet de la grille tarifaire). Rejouable.
--  1. nouveau produit gnr_plus (GNR TP Esso Motor Plus, marron foncé) ; GNR TP reste orange ;
--  2. config.formats = ['pdf', 'xlsx', 'csv'] (au moins un ; absent = PDF + Excel) ;
--  3. Sablières Malet : colonnes « … ESSO MOTOR PLUS » passées en marron, et la phrase des pièces jointes de son e-mail
--     remplacée par la balise {pieces} (elle suit désormais les formats choisis).

-- ---------- 1 et 2. contrôles et enregistrement ----------
create or replace function public.gt_cli_verifier(p_config jsonb)
returns void language plpgsql immutable as $$
declare s jsonb; k jsonb; l jsonb; a jsonb; n int := 0;
begin
  if jsonb_typeof(p_config -> 'sections') <> 'array' or jsonb_array_length(p_config -> 'sections') not between 1 and 6 then
    raise exception 'De 1 à 6 sections.' using errcode = '22023';
  end if;
  if coalesce(jsonb_array_length(p_config -> 'mentions'), 0) > 8 then raise exception '8 mentions au plus.' using errcode = '22023'; end if;
  -- fichiers joints : sous-ensemble de pdf, xlsx, csv, au moins un (absent = PDF + Excel)
  if p_config ? 'formats' then
    if jsonb_typeof(p_config -> 'formats') <> 'array' or jsonb_array_length(p_config -> 'formats') = 0
       or exists (select 1 from jsonb_array_elements_text(p_config -> 'formats') f where f not in ('pdf', 'xlsx', 'csv')) then
      raise exception 'Fichiers joints : au moins un format parmi PDF, Excel et CSV.' using errcode = '22023';
    end if;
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

create or replace function public.gt_cli_enregistrer(p_id bigint, p_client jsonb)
returns public.gt_clients language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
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
  -- texte de l'e-mail (facultatif : vide = modèle par défaut de js/cli-mail.js)
  if length(coalesce(p_client #>> '{config,mail,objet}', '')) > 200 or length(coalesce(p_client #>> '{config,mail,corps}', '')) > 4000 then
    raise exception 'Texte de l''e-mail trop long (objet 200, texte 4 000 caractères au plus).' using errcode = '22023';
  end if;
  if btrim(coalesce(p_client #>> '{config,mail,corps}', '')) <> ''
     and (select count(*) from regexp_matches(p_client #>> '{config,mail,corps}', '\{grille\}', 'g')) <> 1 then
    raise exception 'Le texte de l''e-mail doit contenir la balise {grille} une fois.' using errcode = '22023';
  end if;
  -- forme normalisée : seules les clés connues sont gardées
  select jsonb_build_object(
    'titre', nullif(btrim(coalesce(p_client #>> '{config,titre}', '')), ''),
    'sections', (select jsonb_agg(jsonb_build_object(
        'id', s ->> 'id', 'titre', btrim(s ->> 'titre'), 'sous_titre', coalesce(btrim(s ->> 'sous_titre'), ''),
        'colonnes', (select jsonb_agg(jsonb_build_object('id', k ->> 'id', 'libelle', btrim(k ->> 'libelle'), 'base', k ->> 'base', 'produit', k ->> 'produit') order by j)
                       from jsonb_array_elements(s -> 'colonnes') with ordinality y(k, j)),
        'lignes', (select jsonb_agg(jsonb_build_object('id', l ->> 'id', 'palier', btrim(l ->> 'palier'),
                      'ajouts', (select coalesce(jsonb_object_agg(k ->> 'id', case when jsonb_typeof(l -> 'ajouts' -> (k ->> 'id')) = 'number' then l -> 'ajouts' -> (k ->> 'id') else 'null'::jsonb end), '{}')
                                   from jsonb_array_elements(s -> 'colonnes') k)) order by j)
                     from jsonb_array_elements(s -> 'lignes') with ordinality y(l, j))) order by i)
        from jsonb_array_elements(p_client #> '{config,sections}') with ordinality x(s, i)),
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

-- ---------- 3. données ----------
update public.gt_clients c
set config = jsonb_set(c.config, '{sections}', (
  select jsonb_agg(jsonb_set(s, '{colonnes}', (
    select jsonb_agg(case when k ->> 'libelle' ilike '%motor plus%' then jsonb_set(k, '{produit}', '"gnr_plus"') else k end order by j)
    from jsonb_array_elements(s -> 'colonnes') with ordinality y(k, j))) order by i)
  from jsonb_array_elements(c.config -> 'sections') with ordinality x(s, i)))
where exists (select 1 from jsonb_array_elements(c.config -> 'sections') s, jsonb_array_elements(s -> 'colonnes') k
              where k ->> 'libelle' ilike '%motor plus%' and k ->> 'produit' = 'gnr');

update public.gt_clients
set config = jsonb_set(config, '{mail,corps}', to_jsonb(replace(config #>> '{mail,corps}', 'en pièces jointes, en PDF et en fichier Excel', '{pieces}')))
where config #>> '{mail,corps}' like '%en pièces jointes, en PDF et en fichier Excel%';

-- ---------- contrôle ----------
select slug, (select string_agg(k ->> 'libelle' || ' = ' || (k ->> 'produit'), ', ') from jsonb_array_elements(config -> 'sections') s, jsonb_array_elements(s -> 'colonnes') k) as colonnes,
       coalesce(config -> 'formats', '["pdf","xlsx"]') as formats, position('{pieces}' in coalesce(config #>> '{mail,corps}', '')) > 0 as pieces
from public.gt_clients order by ordre;
