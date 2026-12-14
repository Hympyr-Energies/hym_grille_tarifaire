-- Grille tarifaire · Rappels par e-mail · 4/4 : passage tous les quarts d'heure + reprise des anciens rappels. Rejouable.
-- À exécuter APRÈS le déploiement de la fonction Edge gt-rappels.
-- Le passage appelle gt-rappels avec le jeton du coffre déjà utilisé par gt-clients-envoi et gt-spec-envoi.
-- Plage UTC 4 h-21 h : de 6 h à 20 h (heure de Paris), hiver comme été, + 2 heures de rattrapage.

create or replace function public.gt_rappels_declencher()
returns bigint language plpgsql security definer set search_path = public as $fn$
begin
  return net.http_post(
    url := 'https://cmvkijtlkzfwnzipgstc.supabase.co/functions/v1/gt-rappels',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-gt-cron', (select decrypted_secret from vault.decrypted_secrets where name = 'gt_direm_alerte_jeton')),
    timeout_milliseconds := 60000);
end $fn$;
revoke all on function public.gt_rappels_declencher() from public, anon, authenticated;

select cron.unschedule('gt-rappels') where exists (select 1 from cron.job where jobname = 'gt-rappels');
select cron.schedule('gt-rappels', '3-59/15 4-21 * * *', 'select public.gt_rappels_declencher()');

-- Reprise des rappels codés en dur (prix du jour des personnalisées, cotation du jour des spécifiques,
-- 30 minutes avant l'heure d'envoi, aux destinataires du Test) : ils deviennent un rappel modifiable.
-- Créé DÉSACTIVÉ : il regarde toutes les grilles journalières (et plus seulement celles en envoi automatique).
-- Activez-le dans l'écran Rappels après avoir choisi les grilles concernées.
insert into public.gt_rappels (nom, note, declencheur, recurrence, heure, destinataires, actif, cree_par_email, maj_par_email)
select 'Saisir le prix du jour',
  'Prix de base des grilles personnalisées journalières, ou cotation du jour des grilles spécifiques. Sans saisie, rien ne part.',
  'saisie_jour', 'ouvres',
  to_char(greatest(time '06:00', coalesce(nullif(r.heure_jour, '')::time, time '10:00') - interval '30 minutes'), 'HH24:MI'),
  coalesce(r.essai_a, array['quentin.d@hympyr.fr']), false, 'reprise SQL 55', 'reprise SQL 55'
from (select 1) x left join public.gt_cli_reglages r on r.id = 1
where not exists (select 1 from public.gt_rappels where declencheur = 'saisie_jour');

-- Exemple de la demande (14/12) : grilles journalières non envoyées à 10 h. Créé désactivé, à relire puis activer.
insert into public.gt_rappels (nom, note, declencheur, recurrence, heure, destinataires, actif, cree_par_email, maj_par_email)
select 'Envoyer les grilles journalières',
  'Bouton « Envoyer au client » de chaque grille journalière.',
  'jour_non_envoye', 'ouvres', '10:00', array['quentin.d@hympyr.fr'], false, 'reprise SQL 55', 'reprise SQL 55'
where not exists (select 1 from public.gt_rappels where declencheur = 'jour_non_envoye');

-- Vérification (lecture seule)
select jobname, schedule, active from cron.job where jobname like 'gt-%' order by jobname;
select id, nom, declencheur, heure, actif, destinataires from public.gt_rappels order by id;
