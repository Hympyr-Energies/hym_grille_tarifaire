-- 45 · Grilles clients journalières : case « Afficher le prix de base » (08/12/2026, demande de Quentin)
-- Par défaut, le prix de base du jour n'apparaît plus dans les documents client d'une grille journalière (PDF, Excel,
-- CSV, e-mail) : seuls les prix finaux y figurent. La case, décochée par défaut, le réaffiche pour un contrat rédigé
-- en « prix de base ± X € ». Ce script fait garder la clé config.afficher_base à l'enregistrement d'une grille.
-- À exécuter une fois dans le SQL Editor de Supabase. Rejouable sans risque.

begin;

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
    'frequence', case when p_client #>> '{config,frequence}' = 'journaliere' then 'journaliere' else 'hebdo' end,
    'afficher_base', coalesce(p_client #> '{config,afficher_base}' = 'true'::jsonb, false),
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

update public.gt_clients set config = config || '{"afficher_base": false}' where not (config ? 'afficher_base');

commit;

-- ---------- contrôle ----------
select c.nom, c.config ->> 'frequence' as frequence, c.config ->> 'afficher_base' as afficher_base, c.mode
from public.gt_clients c order by c.ordre, c.id;
