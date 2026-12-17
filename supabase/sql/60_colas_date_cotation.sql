-- Grille tarifaire · Grilles spécifiques · Colas : une cotation est datée par sa DATE DE COTATION (demande de Quentin du 17/12/2026)
-- Jusqu'ici la colonne jour des cotations Colas portait la date de livraison. L'outil date désormais par la date de cotation
-- (archives, envoi automatique, e-mail, nom de fichier). Ce script réaligne les cotations déjà enregistrées.
-- Le fichier Excel du client n'est pas touché : DATE DE LIVRAISON et DATE DE COTATION restent dans leurs cases.

update public.gt_spec_cotations c
   set jour = (c.saisie ->> 'date_cotation')::date
  from public.gt_spec s
 where s.id = c.spec_id
   and s.modele = 'colas'
   and c.saisie ->> 'date_cotation' ~ '^\d{4}-\d{2}-\d{2}$'
   and c.jour is distinct from (c.saisie ->> 'date_cotation')::date;

-- contrôle : aucune ligne ne doit sortir
select c.id, c.jour, c.saisie ->> 'date_cotation' as date_cotation, c.saisie ->> 'jour' as date_livraison
  from public.gt_spec_cotations c join public.gt_spec s on s.id = c.spec_id
 where s.modele = 'colas' and c.jour::text <> coalesce(c.saisie ->> 'date_cotation', c.jour::text);
