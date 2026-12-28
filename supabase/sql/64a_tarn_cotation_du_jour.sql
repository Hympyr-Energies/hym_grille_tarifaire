-- 64a · Grilles spécifiques · Tarn : une cotation par jour (Andréa Deldossi, 28/12/2026 : « cotation journalière, ce sont
-- juste des grilles classées par mois »). Jusqu'ici toutes les cotations d'un mois portaient le 1er du mois.
-- L'outil date désormais par la DATE DE REMISE ; ce script réaligne les cotations déjà enregistrées et leur journal d'envoi.
-- Rien n'est supprimé, le contenu des cotations et des fichiers ne change pas.

update public.gt_spec_cotations c
   set jour = (c.saisie ->> 'date_remise')::date
  from public.gt_spec s
 where s.id = c.spec_id and s.modele = 'tarn'
   and c.saisie ->> 'date_remise' ~ '^\d{4}-\d{2}-\d{2}$'
   and c.jour is distinct from (c.saisie ->> 'date_remise')::date;

-- journal des e-mails : la période d'un envoi manuel suit le jour de sa cotation
update public.gt_spec_envois e
   set periode = c.jour::text
  from public.gt_spec_cotations c join public.gt_spec s on s.id = c.spec_id
 where e.cotation_id = c.id and s.modele = 'tarn'
   and e.declencheur = 'admin' and e.periode is distinct from c.jour::text;

-- contrôle : une ligne par cotation, « jour » = « date_remise »
select c.id, c.jour, c.saisie ->> 'date_remise' as date_remise, c.saisie ->> 'mois' as grille_du_mois
  from public.gt_spec_cotations c join public.gt_spec s on s.id = c.spec_id
 where s.modele = 'tarn' order by c.jour, c.id;
