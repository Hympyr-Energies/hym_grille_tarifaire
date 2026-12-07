-- =====================================================================
-- Grille tarifaire · Chantiers TP : e-mail automatique à la publication du barème DIREM
--
-- À coller dans Supabase > SQL Editor, puis Run, APRÈS le script 24. Rejouable.
-- Prérequis : la fonction Edge gt-direm-alerte est déployée (c'est fait) et les secrets Microsoft 365 de gt-envoi
-- sont en place (c'est le cas depuis le 04/12/2026).
--
-- Ce que fait le script :
--   1. active pg_cron (planification) et pg_net (appel HTTP depuis la base) ;
--   2. crée gt_tp_alerte (configuration : active ou non, destinataires @hympyr.fr) et gt_tp_alertes (journal :
--      un envoi par relevé du ministère, jamais deux) ;
--   3. crée un jeton secret dans le coffre Supabase (Vault) : seule la planification peut déclencher l'envoi ;
--   4. planifie l'appel de gt-direm-alerte toutes les 15 minutes, tous les jours, de 7 h à 19 h 45 (heure d'hiver ;
--      Supabase Cron compte en UTC). La fonction n'envoie que lorsqu'un nouveau relevé est paru.
--
-- Destinataire au départ : quentin.d@hympyr.fr (pour la phase de test). Pour passer à Andréa :
--   update public.gt_tp_alerte set destinataires = array['andrea.d@hympyr.fr'] where id = 1;
-- Envoi de test immédiat (objet [TEST], ne compte pas comme envoi du relevé) :
--   select public.gt_tp_alerte_declencher(true);
-- Suspendre : update public.gt_tp_alerte set actif = false where id = 1;
-- =====================================================================

create extension if not exists pg_cron;
create extension if not exists pg_net;

begin;

-- ---------- 1. configuration ----------
create table if not exists public.gt_tp_alerte (
  id smallint primary key default 1 check (id = 1),
  actif boolean not null default true,
  destinataires text[] not null default array['quentin.d@hympyr.fr'],
  modifie_le timestamptz not null default now(),
  constraint gt_tp_alerte_destinataires_check check (
    cardinality(destinataires) between 1 and 10
    and array_to_string(destinataires, ',') ~* '^[^@\s,]+@hympyr\.fr(,[^@\s,]+@hympyr\.fr)*$')
);
comment on table public.gt_tp_alerte is 'E-mail automatique du barème DIREM (fonction Edge gt-direm-alerte) : active ou non, destinataires internes @hympyr.fr.';
insert into public.gt_tp_alerte (id) values (1) on conflict (id) do nothing;

-- ---------- 2. journal des envois ----------
create table if not exists public.gt_tp_alertes (
  id bigint generated always as identity primary key,
  releve_le date not null,                   -- vendredi des prix moyens
  lundi date not null,                       -- lundi de publication
  mode text not null check (mode in ('auto', 'test')),
  statut text not null check (statut in ('en_cours', 'envoye', 'echec')),
  destinataires text[] not null,
  ttc jsonb not null,                        -- { gazole, gnr, fod } en € TTC par litre
  sujet text,
  message text,                              -- erreur Microsoft 365 en cas d'échec
  cree_le timestamptz not null default now(),
  traite_le timestamptz
);
comment on table public.gt_tp_alertes is 'Journal des e-mails « nouveau barème DIREM ». Un seul envoi automatique réussi (ou en cours) par relevé.';
-- garde-fou contre les doublons : deux appels simultanés ne peuvent pas réserver le même relevé
create unique index if not exists gt_tp_alertes_un_envoi on public.gt_tp_alertes (releve_le)
  where mode = 'auto' and statut in ('en_cours', 'envoye');

alter table public.gt_tp_alerte enable row level security;
alter table public.gt_tp_alertes enable row level security;
revoke all on public.gt_tp_alerte, public.gt_tp_alertes from anon, authenticated;
grant select on public.gt_tp_alerte, public.gt_tp_alertes to authenticated;
drop policy if exists gt_tp_alerte_lecture on public.gt_tp_alerte;
create policy gt_tp_alerte_lecture on public.gt_tp_alerte for select to authenticated using (public.gt_est_admin());
drop policy if exists gt_tp_alertes_lecture on public.gt_tp_alertes;
create policy gt_tp_alertes_lecture on public.gt_tp_alertes for select to authenticated using (public.gt_est_admin());
-- écriture : seule la fonction Edge (rôle service, qui contourne la RLS)

-- ---------- 3. jeton de planification (coffre Supabase) ----------
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'gt_direm_alerte_jeton') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'gt_direm_alerte_jeton', 'Jeton de la planification gt-direm-alerte');
  end if;
end $$;

create or replace function public.gt_tp_alerte_jeton_valide(p_jeton text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(length(p_jeton) = 64 and p_jeton = (select decrypted_secret from vault.decrypted_secrets where name = 'gt_direm_alerte_jeton'), false)
$$;
revoke all on function public.gt_tp_alerte_jeton_valide(text) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.gt_tp_alerte_jeton_valide(text) to service_role;
  end if;
end $$;

-- appel de la fonction Edge (planifié, ou à la main pour un test depuis le SQL Editor)
create or replace function public.gt_tp_alerte_declencher(p_test boolean default false)
returns bigint language plpgsql security definer set search_path = public as $$
begin
  return net.http_post(
    url := 'https://cmvkijtlkzfwnzipgstc.supabase.co/functions/v1/gt-direm-alerte',
    body := jsonb_build_object('test', p_test),
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-gt-cron', (select decrypted_secret from vault.decrypted_secrets where name = 'gt_direm_alerte_jeton')),
    timeout_milliseconds := 60000);
end $$;
revoke all on function public.gt_tp_alerte_declencher(boolean) from public, anon, authenticated;

commit;

-- ---------- 4. planification : toutes les 15 minutes, tous les jours, 6 h à 18 h 45 UTC ----------
-- (même nom de tâche : rejouer le script remplace la planification existante)
select cron.schedule('gt-direm-alerte', '*/15 6-18 * * *', 'select public.gt_tp_alerte_declencher(false)');

-- Vérification (lecture seule) : configuration, planification
select actif, destinataires from public.gt_tp_alerte;
select jobname, schedule, active from cron.job where jobname = 'gt-direm-alerte';
-- Après un envoi (quelques secondes) : select releve_le, mode, statut, destinataires, sujet, message from public.gt_tp_alertes order by id desc;
