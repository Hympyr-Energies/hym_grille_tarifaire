-- =====================================================================
-- 44 · Grilles PRO spécifiques : grille JOURNALIÈRE (refonte, lot 4) — 08/12/2026
--
-- À exécuter une fois dans le SQL Editor de Supabase. Rejouable sans risque.
--  1. Chaque grille spécifique a une fréquence d'envoi : config.frequence = 'hebdo' (défaut : Malet, NGE, SMDEA)
--     ou 'journaliere'. Même gabarit (classique ou par lots), mêmes destinataires, même mode Suspendu / Automatique.
--  2. Grille journalière : chaque matin, un administrateur saisit le prix de base du jour (€ HT par m³, par barème :
--     GNR, gazole, fioul) dans gt_cli_jour. Décision de Quentin du 08/12/2026 : sans saisie, rien ne part.
--     L'envoi automatique part les jours ouvrés (lundi au vendredi) à l'heure des Réglages, 10 h par défaut.
--     30 minutes avant, si rien n'est saisi, un rappel part aux destinataires du Test (Réglages).
--     Une saisie tardive part au passage suivant (15 minutes au plus).
--     Garde-fou : si le prix de base GNR varie de plus de 8 % depuis la saisie précédente, l'e-mail part à l'équipe
--     (copies) avec « [À VÉRIFIER] », comme pour l'hebdomadaire.
--  3. Réglages : heure d'envoi des grilles journalières (quart d'heure entre 8 h 30 et 18 h 30, heure de Paris).
--  4. Journal des envois : colonne frequence ; un seul envoi au client par client, par fréquence et par jour (ou relevé).
-- =====================================================================

begin;

-- ---------- 1. prix de base du jour ----------
create table if not exists public.gt_cli_jour (
  jour date primary key,                      -- jour des tarifs (heure de Paris)
  bases jsonb,                                -- { "PGNRD": 1333.58, "PGOD": 1520.00, "PFODD": null } en € HT par m³ ; null = pas encore saisi
  saisi_le timestamptz,
  saisi_par_email text,
  rappel_le timestamptz                       -- rappel « prix du jour à saisir » envoyé (fonction Edge)
);
comment on table public.gt_cli_jour is 'Prix de base saisis chaque matin pour les grilles clients journalières (€ HT par m³). Sans saisie, aucun envoi.';
alter table public.gt_cli_jour enable row level security;
revoke all on public.gt_cli_jour from anon, authenticated;
grant select on public.gt_cli_jour to authenticated;
drop policy if exists gt_cli_jour_lecture on public.gt_cli_jour;
create policy gt_cli_jour_lecture on public.gt_cli_jour for select to authenticated using (public.gt_peut_lire());

-- journal : nouvelle action
alter table public.gt_journal drop constraint if exists gt_journal_action_check;
alter table public.gt_journal add constraint gt_journal_action_check check (action in (
  'grille_enregistree', 'grille_modifiee', 'grille_supprimee', 'formules_modifiees', 'ordre_modifie',
  'acces_ajoute', 'acces_modifie', 'acces_retire', 'envoi_email',
  'tp_grille_enregistree', 'tp_grille_modifiee', 'tp_grille_supprimee', 'tp_parametres_modifies',
  'cli_grille_enregistree', 'cli_grille_supprimee', 'cli_logo_modifie', 'cli_reglages_modifies', 'cli_prix_jour_saisi'));

-- saisie du jour : administrateurs, jour = aujourd'hui (Paris), 300 à 5 000 € HT par m³, deux décimales
create or replace function public.gt_cli_jour_saisir(p_bases jsonb)
returns public.gt_cli_jour language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_jour date := (now() at time zone 'Europe/Paris')::date;
  v_b jsonb := '{}'; k text; v jsonb; avant gt_cli_jour; r gt_cli_jour;
begin
  if not public.gt_est_admin() then
    raise exception 'Seuls les administrateurs de la grille tarifaire peuvent saisir le prix du jour.' using errcode = '42501';
  end if;
  foreach k in array array['PGNRD', 'PGOD', 'PFODD'] loop
    v := p_bases -> k;
    if v is null or jsonb_typeof(v) = 'null' then v_b := v_b || jsonb_build_object(k, null); continue; end if;
    if jsonb_typeof(v) <> 'number' or round((v #>> '{}')::numeric, 2) <> (v #>> '{}')::numeric then
      raise exception 'Prix du jour : nombre à deux décimales au plus.' using errcode = '22023';
    end if;
    if (v #>> '{}')::numeric not between 300 and 5000 then
      raise exception 'Prix du jour : entre 300 et 5 000 € HT par m³.' using errcode = '22023';
    end if;
    v_b := v_b || jsonb_build_object(k, (v #>> '{}')::numeric);
  end loop;
  if not exists (select 1 from jsonb_each(v_b) where jsonb_typeof(value) = 'number') then
    raise exception 'Saisissez au moins un prix.' using errcode = '22023';
  end if;
  select * into avant from gt_cli_jour where jour = v_jour;
  insert into gt_cli_jour (jour, bases, saisi_le, saisi_par_email) values (v_jour, v_b, now(), v_email)
    on conflict (jour) do update set bases = excluded.bases, saisi_le = excluded.saisi_le, saisi_par_email = excluded.saisi_par_email
    returning * into r;
  insert into gt_journal (par, par_email, action, detail)
  values (auth.uid(), v_email, 'cli_prix_jour_saisi', jsonb_build_object('jour', v_jour, 'avant', avant.bases, 'apres', r.bases));
  return r;
end $$;
revoke all on function public.gt_cli_jour_saisir(jsonb) from public, anon;
grant execute on function public.gt_cli_jour_saisir(jsonb) to authenticated;

-- ---------- 2. contrôles : fréquence en plus (le reste est repris du SQL 43) ----------
create or replace function public.gt_cli_verifier(p_config jsonb)
returns void language plpgsql immutable as $$
declare s jsonb; k jsonb; l jsonb; a jsonb; n int := 0; v_type text := coalesce(p_config ->> 'type', 'classique');
begin
  if v_type not in ('classique', 'lots') then raise exception 'Type de grille inconnu.' using errcode = '22023'; end if;
  if coalesce(p_config ->> 'frequence', 'hebdo') not in ('hebdo', 'journaliere') then raise exception 'Fréquence d''envoi inconnue.' using errcode = '22023'; end if;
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


-- ---------- 3. enregistrement : la fréquence est gardée (le reste est repris du SQL 43) ----------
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


-- ---------- 4. grilles existantes : fréquence explicite (hebdomadaire) ----------
update public.gt_clients set config = config || '{"frequence": "hebdo"}' where not (config ? 'frequence');

-- ---------- 5. journal des envois : fréquence, un envoi par client, fréquence et jour (ou relevé) ----------
alter table public.gt_clients_envois add column if not exists frequence text not null default 'hebdo';
alter table public.gt_clients_envois drop constraint if exists gt_clients_envois_frequence_check;
alter table public.gt_clients_envois add constraint gt_clients_envois_frequence_check check (frequence in ('hebdo', 'journaliere'));
comment on column public.gt_clients_envois.releve_le is 'Hebdo : vendredi des prix moyens du ministère. Journalière : jour des tarifs.';
drop index if exists public.gt_clients_envois_un_client;
drop index if exists public.gt_clients_envois_un_auto;
create unique index gt_clients_envois_un_client on public.gt_clients_envois (client_id, frequence, releve_le)
  where cible = 'client' and statut in ('en_cours', 'envoye');
create unique index gt_clients_envois_un_auto on public.gt_clients_envois (client_id, frequence, releve_le)
  where declencheur = 'auto' and cible in ('test', 'equipe') and statut in ('en_cours', 'envoye');

-- ---------- 6. réglages : heure d'envoi des grilles journalières ----------
alter table public.gt_cli_reglages add column if not exists heure_jour text not null default '10:00';
alter table public.gt_cli_reglages drop constraint if exists gt_cli_reglages_heure_check;
alter table public.gt_cli_reglages add constraint gt_cli_reglages_heure_check
  check (heure_jour ~ '^(0[89]|1[0-8]):(00|15|30|45)$' and heure_jour between '08:30' and '18:30');

drop function if exists public.gt_cli_reglages_enregistrer(text[]);
create or replace function public.gt_cli_reglages_enregistrer(p_essai_a text[], p_heure_jour text default null)
returns public.gt_cli_reglages language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_liste text[]; v_heure text; avant gt_cli_reglages; r gt_cli_reglages;
begin
  if not public.gt_est_admin() then
    raise exception 'Seuls les administrateurs de la grille tarifaire peuvent modifier les réglages.' using errcode = '42501';
  end if;
  select array_agg(distinct m order by m) into v_liste
    from (select lower(btrim(x)) m from unnest(coalesce(p_essai_a, '{}')) x) t where m <> '';
  if coalesce(array_length(v_liste, 1), 0) = 0 then
    raise exception 'Indiquez au moins un destinataire pour le Test.' using errcode = '22023';
  end if;
  if array_length(v_liste, 1) > 10 then
    raise exception '10 destinataires au plus pour le Test.' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_liste) m where m !~ '^[^@\s,;<>"'']+@hympyr\.fr$') then
    raise exception 'Test : adresses @hympyr.fr uniquement.' using errcode = '22023';
  end if;
  select * into avant from gt_cli_reglages where id = 1;
  v_heure := coalesce(nullif(btrim(p_heure_jour), ''), avant.heure_jour, '10:00');
  if v_heure !~ '^(0[89]|1[0-8]):(00|15|30|45)$' or v_heure not between '08:30' and '18:30' then
    raise exception 'Heure d''envoi : un quart d''heure entre 8 h 30 et 18 h 30.' using errcode = '22023';
  end if;
  insert into gt_cli_reglages (id, essai_a, heure_jour, maj_le, maj_par_email) values (1, v_liste, v_heure, now(), v_email)
    on conflict (id) do update set essai_a = excluded.essai_a, heure_jour = excluded.heure_jour, maj_le = excluded.maj_le, maj_par_email = excluded.maj_par_email
    returning * into r;
  insert into gt_journal (par, par_email, action, detail)
  values (auth.uid(), v_email, 'cli_reglages_modifies', jsonb_build_object(
    'avant', jsonb_build_object('essai_a', avant.essai_a, 'heure_jour', avant.heure_jour),
    'apres', jsonb_build_object('essai_a', r.essai_a, 'heure_jour', r.heure_jour)));
  return r;
end $$;
revoke all on function public.gt_cli_reglages_enregistrer(text[], text) from public, anon;
grant execute on function public.gt_cli_reglages_enregistrer(text[], text) to authenticated;

commit;

-- ---------- contrôle : fréquences, heure d'envoi, table du prix du jour ----------
select c.nom, c.config ->> 'frequence' as frequence, c.mode, (select heure_jour from public.gt_cli_reglages where id = 1) as heure_envoi_journaliere,
       (select count(*) from public.gt_cli_jour) as prix_du_jour_saisis
from public.gt_clients c order by c.ordre, c.id;
