-- 62h · Marchés publics : passage planifié. À exécuter APRÈS le déploiement de la fonction gt-mp-envoi.
-- Tous les jours (30 juin et 31 décembre peuvent tomber un week-end) ; un marché suspendu ou sans accord n'envoie rien.
create or replace function public.gt_mp_declencher()
returns bigint language plpgsql security definer set search_path = public as $f$
begin
  return net.http_post(
    url := 'https://cmvkijtlkzfwnzipgstc.supabase.co/functions/v1/gt-mp-envoi',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-gt-cron', (select decrypted_secret from vault.decrypted_secrets where name = 'gt_direm_alerte_jeton')),
    timeout_milliseconds := 60000);
end $f$;
revoke all on function public.gt_mp_declencher() from public, anon, authenticated;
select cron.unschedule('gt-mp-envoi') where exists (select 1 from cron.job where jobname = 'gt-mp-envoi');
select cron.schedule('gt-mp-envoi', '1-59/15 5-16 * * *', 'select public.gt_mp_declencher()');
select jobname, schedule, active from cron.job where jobname = 'gt-mp-envoi';
