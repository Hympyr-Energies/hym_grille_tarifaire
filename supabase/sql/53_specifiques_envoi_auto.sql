-- Grille tarifaire · Grilles spécifiques · envoi automatique (demande de Quentin du 11/12/2026)
-- Supabase > SQL Editor : coller ce fichier seul dans un onglet, Run. Rejouable. Après le 51.
-- Mêmes réglages que les grilles personnalisées : Suspendu / Automatique et fréquence (gt_spec.config.envoi,
-- enregistrés avec les Paramètres), heure d'envoi et destinataires du Test des Réglages (gt_cli_reglages).
-- La fonction Edge gt-spec-envoi passe toutes les 15 minutes en journée (à :07, :22…).

-- journal : qui a déclenché (auto / admin), période couverte, e-mail à l'équipe (garde-fou) et rappels
alter table public.gt_spec_envois add column if not exists declencheur text not null default 'admin';
alter table public.gt_spec_envois add column if not exists periode text;
alter table public.gt_spec_envois add column if not exists motif text;
alter table public.gt_spec_envois drop constraint if exists gt_spec_envois_declencheur_check;
alter table public.gt_spec_envois add constraint gt_spec_envois_declencheur_check check (declencheur in ('admin', 'auto'));
alter table public.gt_spec_envois drop constraint if exists gt_spec_envois_cible_check;
alter table public.gt_spec_envois add constraint gt_spec_envois_cible_check check (cible in ('client', 'essai', 'equipe', 'rappel'));

-- un seul envoi automatique (ou rappel) par grille, période et cible, hors échecs : deux passages simultanés
-- ne peuvent pas envoyer deux fois
create unique index if not exists gt_spec_envois_auto_unique on public.gt_spec_envois (spec_id, periode, cible)
  where declencheur = 'auto' and statut in ('en_cours', 'envoye');
create index if not exists gt_spec_envois_periode on public.gt_spec_envois (spec_id, periode);

-- appel de la fonction Edge (planifié, ou à la main pour un test : select public.gt_spec_declencher();)
create or replace function public.gt_spec_declencher()
returns bigint language plpgsql security definer set search_path = public as $fn$
begin
  return net.http_post(
    url := 'https://cmvkijtlkzfwnzipgstc.supabase.co/functions/v1/gt-spec-envoi',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-gt-cron', (select decrypted_secret from vault.decrypted_secrets where name = 'gt_direm_alerte_jeton')),
    timeout_milliseconds := 120000);
end $fn$;
revoke all on function public.gt_spec_declencher() from public, anon, authenticated;

select cron.unschedule('gt-spec-envoi') where exists (select 1 from cron.job where jobname = 'gt-spec-envoi');
select cron.schedule('gt-spec-envoi', '7-59/15 6-18 * * *', 'select public.gt_spec_declencher()');

-- Vérification (lecture seule)
select jobname, schedule, active from cron.job where jobname in ('gt-clients-envoi', 'gt-spec-envoi');
select id, nom, coalesce(config -> 'envoi' ->> 'mode', 'arret') as mode, config -> 'envoi' ->> 'frequence' as frequence
  from public.gt_spec order by ordre, id;
