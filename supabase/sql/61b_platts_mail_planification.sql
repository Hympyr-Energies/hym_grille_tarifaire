-- Grille tarifaire · Grilles spécifiques · fichier Platt's reçu par e-mail · 2/2 : relève planifiée
-- Supabase > SQL Editor : coller ce fichier seul dans un onglet, Run. Rejouable. Après le 61a.
-- La fonction Edge gt-platts-mail relève la boîte appro@ toutes les 10 minutes, du lundi au vendredi,
-- de 7 h à 17 h (heure de Paris, été comme hiver : la planification est en UTC, 6 h-15 h 59 UTC).
-- Le fournisseur envoie entre 8 h 30 et 10 h : les passages suivants rattrapent un envoi en retard.

create or replace function public.gt_platts_declencher()
returns bigint language plpgsql security definer set search_path = public as $fn$
begin
  return net.http_post(
    url := 'https://cmvkijtlkzfwnzipgstc.supabase.co/functions/v1/gt-platts-mail',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-gt-cron', (select decrypted_secret from vault.decrypted_secrets where name = 'gt_direm_alerte_jeton')),
    timeout_milliseconds := 60000);
end $fn$;
revoke all on function public.gt_platts_declencher() from public, anon, authenticated;

select cron.unschedule('gt-platts-mail') where exists (select 1 from cron.job where jobname = 'gt-platts-mail');
select cron.schedule('gt-platts-mail', '*/10 6-15 * * 1-5', 'select public.gt_platts_declencher()');

-- Vérification (lecture seule)
select jobname, schedule, active from cron.job where jobname = 'gt-platts-mail';
