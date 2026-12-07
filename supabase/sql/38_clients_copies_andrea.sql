-- =====================================================================
-- 38 · Grilles clients : liste des collaborateurs en copie (demande de Quentin du 07/12/2026)
--   - retire quentin.d@hympyr.fr et ajoute andrea.d@hympyr.fr dans les copies des grilles Sablières Malet et NGE ;
--   - ces copies partent désormais toujours en copie cachée (Cci) : fonction Edge gt-clients-envoi v4.
-- Rejouable. À exécuter dans le SQL Editor de Supabase.
-- =====================================================================
update public.gt_clients
set copies = (select coalesce(array_agg(distinct m order by m), '{}')
              from unnest(array_remove(copies, 'quentin.d@hympyr.fr') || array['andrea.d@hympyr.fr']) m),
    maj_le = now()
where slug in ('malet', 'nge') and not (copies = (select coalesce(array_agg(distinct m order by m), '{}')
                     from unnest(array_remove(copies, 'quentin.d@hympyr.fr') || array['andrea.d@hympyr.fr']) m));

-- contrôle
select nom, mode, copies from public.gt_clients order by ordre;
