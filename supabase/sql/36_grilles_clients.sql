-- =====================================================================
-- Grille tarifaire · Grilles clients (Sablières Malet, NGE) et envoi automatique de leurs tarifs
--
-- À coller dans Supabase > SQL Editor, puis Run, APRÈS le script 35. Rejouable.
-- Prérequis : la fonction Edge gt-clients-envoi est déployée (c'est fait par Claude) ; les secrets Microsoft 365
-- de gt-envoi sont en place ; le jeton de planification du script 35 existe (coffre Supabase).
--
-- Ce que fait le script :
--   1. gt_clients : une grille par client (sections, colonnes produit, paliers, ajouts en € HT par m³ sur le barème
--      DIREM), ses destinataires, ses copies internes, son mode d'envoi (suspendu, test, automatique) ;
--   2. gt_clients_envois : journal des e-mails (un seul envoi au client par relevé du ministère, jamais deux) ;
--   3. fonctions d'enregistrement réservées aux administrateurs de l'outil, contrôles identiques à la page ;
--   4. crée les grilles Sablières Malet et NGE (message de Quentin du 07/12/2026), en mode TEST :
--      l'e-mail part seulement à quentin.d@hympyr.fr jusqu'à ce qu'un administrateur passe le client en automatique ;
--   5. retire NGE (deux chantiers) de la grille chantiers TP interne ; Sablières Malet y reste ;
--   6. planifie gt-clients-envoi toutes les 15 minutes, 5 minutes après l'alerte barème (même plage horaire).
--
-- Garde-fous de l'envoi automatique (fonction Edge) :
--   - un e-mail par client, jamais deux clients dans le même envoi ; copies internes @hympyr.fr seulement ;
--   - si le barème GNR varie de plus de 8 % d'une semaine à l'autre, rien ne part chez le client : l'équipe (copies)
--     reçoit l'e-mail « à vérifier » et l'envoie ensuite depuis l'outil (bouton « Envoyer au client ») ;
--   - un seul envoi au client par relevé, même si deux appels se croisent (index unique).
-- =====================================================================

begin;

-- ---------- 1. grilles clients ----------
create table if not exists public.gt_clients (
  id bigint generated always as identity primary key,
  slug text not null unique check (slug ~ '^[a-z0-9-]{2,30}$'),
  nom text not null check (length(btrim(nom)) between 1 and 80),
  actif boolean not null default true,
  mode text not null default 'test' check (mode in ('arret', 'test', 'auto')),
  config jsonb not null,                      -- { titre, sections: [...], mentions: [...] } (voir js/cli-calcul.js)
  destinataires text[] not null default '{}', -- adresses du client (externes)
  copies text[] not null default '{}',        -- copies internes, @hympyr.fr uniquement
  test_a text not null default 'quentin.d@hympyr.fr' check (test_a ~* '^[^@\s,;]+@hympyr\.fr$'),
  ordre int not null default 0,
  maj_le timestamptz not null default now(),
  maj_par_email text,
  constraint gt_clients_copies_check check (cardinality(copies) <= 10
    and (cardinality(copies) = 0 or array_to_string(copies, ',') ~* '^[^@\s,]+@hympyr\.fr(,[^@\s,]+@hympyr\.fr)*$')),
  constraint gt_clients_destinataires_check check (cardinality(destinataires) <= 10
    and (cardinality(destinataires) = 0 or array_to_string(destinataires, ',') ~* '^[^@\s,;<>]+@[^@\s,;<>]+\.[a-z]{2,}(,[^@\s,;<>]+@[^@\s,;<>]+\.[a-z]{2,})*$')),
  constraint gt_clients_auto_check check (mode <> 'auto' or cardinality(destinataires) >= 1)
);
comment on table public.gt_clients is 'Grilles tarifaires propres à un client (Malet, NGE…), indexées sur le barème DIREM ; envoi hebdomadaire par gt-clients-envoi.';

-- ---------- 2. journal des envois ----------
create table if not exists public.gt_clients_envois (
  id bigint generated always as identity primary key,
  client_id bigint not null references public.gt_clients(id) on delete cascade,
  releve_le date not null,                    -- vendredi des prix moyens du ministère
  lundi date not null,                        -- lundi de publication (semaine des tarifs)
  cible text not null check (cible in ('client', 'test', 'equipe')), -- equipe = bloqué par le garde-fou, envoyé aux copies
  declencheur text not null check (declencheur in ('auto', 'admin')),
  statut text not null check (statut in ('en_cours', 'envoye', 'echec')),
  destinataires text[] not null,
  copies text[] not null default '{}',
  ttc jsonb not null,                         -- { gazole, gnr, fod } en € TTC par litre
  prix jsonb,                                 -- grille calculée envoyée (instantané)
  motif text,                                 -- ex. variation du barème hors norme
  sujet text,
  message text,                               -- erreur Microsoft 365 en cas d'échec
  par_email text,                             -- administrateur, pour un envoi depuis l'outil
  cree_le timestamptz not null default now(),
  traite_le timestamptz
);
comment on table public.gt_clients_envois is 'Journal des e-mails de tarifs clients. Un seul envoi au client (et un seul envoi automatique de test ou de vérification) par relevé.';
create unique index if not exists gt_clients_envois_un_client on public.gt_clients_envois (client_id, releve_le)
  where cible = 'client' and statut in ('en_cours', 'envoye');
create unique index if not exists gt_clients_envois_un_auto on public.gt_clients_envois (client_id, releve_le)
  where declencheur = 'auto' and cible in ('test', 'equipe') and statut in ('en_cours', 'envoye');
create index if not exists gt_clients_envois_recents on public.gt_clients_envois (client_id, cree_le desc);

-- ---------- 3. historique : nouvelles actions ----------
alter table public.gt_journal drop constraint if exists gt_journal_action_check;
alter table public.gt_journal add constraint gt_journal_action_check check (action in (
  'grille_enregistree', 'grille_modifiee', 'grille_supprimee', 'formules_modifiees', 'ordre_modifie',
  'acces_ajoute', 'acces_modifie', 'acces_retire', 'envoi_email',
  'tp_grille_enregistree', 'tp_grille_modifiee', 'tp_grille_supprimee', 'tp_parametres_modifies',
  'cli_grille_enregistree', 'cli_grille_supprimee'));

-- ---------- 4. contrôle d'une configuration (mêmes règles que GT_CLI.verifier dans la page) ----------
create or replace function public.gt_cli_verifier(p_config jsonb)
returns void language plpgsql immutable as $$
declare s jsonb; k jsonb; l jsonb; a jsonb; n int := 0;
begin
  if jsonb_typeof(p_config -> 'sections') <> 'array' or jsonb_array_length(p_config -> 'sections') not between 1 and 6 then
    raise exception 'De 1 à 6 sections.' using errcode = '22023';
  end if;
  if coalesce(jsonb_array_length(p_config -> 'mentions'), 0) > 8 then raise exception '8 mentions au plus.' using errcode = '22023'; end if;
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
      if coalesce(k ->> 'produit', '') not in ('gnr', 'fod', 'gazole') then raise exception 'Section % : produit inconnu.', n using errcode = '22023'; end if;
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

-- ---------- 5. enregistrer une grille client (création si p_id est nul) ----------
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
    'mentions', coalesce((select jsonb_agg(btrim(m)) from jsonb_array_elements_text(coalesce(p_client #> '{config,mentions}', '[]')) m where btrim(m) <> ''), '[]'))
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
    values (v_slug, btrim(p_client ->> 'nom'), coalesce((p_client ->> 'actif')::boolean, true), coalesce(p_client ->> 'mode', 'test'),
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

create or replace function public.gt_cli_supprimer(p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare v_email text := lower(coalesce(auth.jwt() ->> 'email', '')); c gt_clients;
begin
  if not public.gt_est_admin() then raise exception 'Seuls les administrateurs peuvent supprimer une grille client.' using errcode = '42501'; end if;
  delete from gt_clients where id = p_id returning * into c;
  if not found then raise exception 'Grille client introuvable.' using errcode = 'P0002'; end if;
  insert into gt_journal (par, par_email, action, detail)
  values (auth.uid(), v_email, 'cli_grille_supprimee', jsonb_build_object('client_id', c.id, 'nom', c.nom, 'config', c.config, 'destinataires', c.destinataires));
end $$;
revoke all on function public.gt_cli_supprimer(bigint) from public, anon;
grant execute on function public.gt_cli_supprimer(bigint) to authenticated;

-- ---------- 6. droits : lecture pour les lecteurs et admins de l'outil, journal des envois pour les admins ----------
alter table public.gt_clients enable row level security;
alter table public.gt_clients_envois enable row level security;
revoke all on public.gt_clients, public.gt_clients_envois from anon, authenticated;
grant select on public.gt_clients, public.gt_clients_envois to authenticated;
drop policy if exists gt_clients_lecture on public.gt_clients;
create policy gt_clients_lecture on public.gt_clients for select to authenticated using (public.gt_peut_lire());
drop policy if exists gt_clients_envois_lecture on public.gt_clients_envois;
create policy gt_clients_envois_lecture on public.gt_clients_envois for select to authenticated using (public.gt_est_admin());
-- écriture : fonctions ci-dessus (admins) et fonction Edge (rôle service) pour le journal

-- ---------- 7. grilles de départ : Sablières Malet et NGE (mode test) ----------
insert into public.gt_clients (slug, nom, mode, config, destinataires, copies, test_a, ordre, maj_par_email) values
('malet', 'Sablières Malet', 'test', '{
  "titre": "Offre Sablières Malet",
  "sections": [
    {"id": "s1", "titre": "Chantiers BAB", "sous_titre": "Livraison bord à bord · chantiers 31, 81, 82, 65, 09",
     "colonnes": [{"id": "k1", "libelle": "GNR", "base": "PGNRD", "produit": "gnr"}],
     "lignes": [{"id": "l1", "palier": "< 500 L", "ajouts": {"k1": 60}}, {"id": "l2", "palier": "500 à 1 499 L", "ajouts": {"k1": 0}},
                {"id": "l3", "palier": "1 500 à 4 999 L", "ajouts": {"k1": -15}}, {"id": "l4", "palier": "5 000 L et plus", "ajouts": {"k1": -20}}]},
    {"id": "s2", "titre": "Dépotage cuve", "sous_titre": "Livraison en cuve",
     "colonnes": [{"id": "k1", "libelle": "GNR", "base": "PGNRD", "produit": "gnr"}],
     "lignes": [{"id": "l1", "palier": "< 1 500 L", "ajouts": {"k1": -15}}, {"id": "l2", "palier": "1 500 à 2 499 L", "ajouts": {"k1": -20}},
                {"id": "l3", "palier": "2 500 à 4 999 L", "ajouts": {"k1": -25}}, {"id": "l4", "palier": "5 000 à 9 999 L", "ajouts": {"k1": -50}},
                {"id": "l5", "palier": "10 000 à 15 000 L", "ajouts": {"k1": -80}}]}
  ],
  "mentions": ["Frais de déplacement : 50 € HT pour toute livraison inférieure à 200 litres.",
               "Au-delà de 15 000 litres : cotation spot sur demande (appro@hympyr.fr, 05 61 70 03 27).",
               "AdBlue vrac à partir de 600 litres : 0,495 € HT / litre."]
}'::jsonb, array['franck.seguela@carrieres-malet.fr'], array['romain.b@hympyr.fr', 'marie.c@hympyr.fr', 'quentin.d@hympyr.fr'], 'quentin.d@hympyr.fr', 1, 'installation'),
('nge', 'NGE', 'test', '{
  "titre": "Tarifs hebdomadaires NGE",
  "sections": [
    {"id": "s1", "titre": "Chantiers BAB NGE 31 · 81 · 82", "sous_titre": "Livraison bord à bord",
     "colonnes": [{"id": "k1", "libelle": "GNR", "base": "PGNRD", "produit": "gnr"}, {"id": "k2", "libelle": "GNR additivé", "base": "PGNRD", "produit": "gnr"}],
     "lignes": [{"id": "l1", "palier": "< 500 L", "ajouts": {"k1": 60, "k2": 80}}, {"id": "l2", "palier": "500 à 1 499 L", "ajouts": {"k1": 0, "k2": 20}},
                {"id": "l3", "palier": "1 500 à 4 999 L", "ajouts": {"k1": -15, "k2": 5}}, {"id": "l4", "palier": "5 000 L et plus", "ajouts": {"k1": -20, "k2": 0}}]},
    {"id": "s2", "titre": "Chantiers BAB NGE 11 · 09 · 65", "sous_titre": "Livraison bord à bord",
     "colonnes": [{"id": "k1", "libelle": "GNR", "base": "PGNRD", "produit": "gnr"}, {"id": "k2", "libelle": "GNR additivé", "base": "PGNRD", "produit": "gnr"}],
     "lignes": [{"id": "l1", "palier": "< 500 L", "ajouts": {"k1": 80, "k2": 100}}, {"id": "l2", "palier": "500 à 1 499 L", "ajouts": {"k1": 20, "k2": 40}},
                {"id": "l3", "palier": "1 500 à 4 999 L", "ajouts": {"k1": 5, "k2": 25}}, {"id": "l4", "palier": "5 000 L et plus", "ajouts": {"k1": 0, "k2": 20}}]}
  ],
  "mentions": ["Frais de déplacement : 50 € HT pour toute livraison inférieure à 200 litres.",
               "Livraisons en cuve : cotation spot sur demande (appro@hympyr.fr, 05 61 70 03 27).",
               "AdBlue vrac : 0,470 € HT / litre."]
}'::jsonb, array['pamartinod@nge.fr', 'lrotsaert@nge.fr'], array['romain.b@hympyr.fr', 'marie.c@hympyr.fr', 'quentin.d@hympyr.fr'], 'quentin.d@hympyr.fr', 2, 'installation')
on conflict (slug) do nothing;
select public.gt_cli_verifier(config) from public.gt_clients;

-- ---------- 8. NGE sort de la grille chantiers TP interne (désormais grille client) ----------
do $$
declare v_avant jsonb; v_apres jsonb;
begin
  select chantiers into v_avant from gt_tp_parametres where id = 1 for update;
  select coalesce(jsonb_agg(c order by i), '[]') into v_apres
    from jsonb_array_elements(v_avant) with ordinality x(c, i) where c ->> 'nom' !~* '^NGE';
  if v_apres <> v_avant then
    update gt_tp_parametres set chantiers = v_apres, maj_le = now(), maj_par_email = 'installation' where id = 1;
    insert into gt_journal (par, par_email, action, detail)
    values (null, 'installation', 'tp_parametres_modifies', jsonb_build_object('ajoutes', '[]'::jsonb,
      'supprimes', (select jsonb_agg(c ->> 'nom') from jsonb_array_elements(v_avant) c where c ->> 'nom' ~* '^NGE'),
      'modifies', '[]'::jsonb, 'lots', '[]'::jsonb, 'motif', 'NGE passe en grille client (script 36)'));
  end if;
end $$;

-- ---------- 9. appel de la fonction Edge (planifié, ou à la main pour un test) ----------
create or replace function public.gt_cli_declencher()
returns bigint language plpgsql security definer set search_path = public as $$
begin
  return net.http_post(
    url := 'https://cmvkijtlkzfwnzipgstc.supabase.co/functions/v1/gt-clients-envoi',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-gt-cron', (select decrypted_secret from vault.decrypted_secrets where name = 'gt_direm_alerte_jeton')),
    timeout_milliseconds := 120000);
end $$;
revoke all on function public.gt_cli_declencher() from public, anon, authenticated;

commit;

-- ---------- 10. planification : toutes les 15 minutes (à 5, 20, 35, 50), 6 h à 18 h 50 UTC ----------
select cron.schedule('gt-clients-envoi', '5-59/15 6-18 * * *', 'select public.gt_cli_declencher()');

-- Vérification (lecture seule)
select id, nom, mode, destinataires, copies, test_a from public.gt_clients order by ordre;
select jobname, schedule, active from cron.job order by jobname;
-- Envoi de test immédiat d'un client : bouton « Envoyer un test » de l'onglet Grilles clients.
-- Journal : select c.nom, e.releve_le, e.cible, e.declencheur, e.statut, e.destinataires, e.sujet, e.message
--           from public.gt_clients_envois e join public.gt_clients c on c.id = e.client_id order by e.id desc;
