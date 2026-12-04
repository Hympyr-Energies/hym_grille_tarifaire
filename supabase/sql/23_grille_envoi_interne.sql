-- =====================================================================
-- Grille tarifaire · envoi de la grille par e-mail aux équipes internes
--
-- À coller dans Supabase > SQL Editor, puis Run, APRÈS les scripts 12 à 14. Tout ou rien ; rejouable.
--
-- Ce que fait le script :
--   1. gt_destinataires() : la liste des destinataires, calculée par la base et jamais par la page.
--      = les collaborateurs ACTIFS du portail qui ont un accès en cours (lecteur ou admin, non expiré)
--      à l'outil grille tarifaire, avec une adresse @hympyr.fr.
--      Donner ou retirer l'accès à l'outil dans le portail ajoute ou retire donc la personne de l'envoi :
--      aucune deuxième liste à tenir à jour.
--      Réservée aux administrateurs de l'outil (la page l'affiche avant envoi, la fonction Edge gt-envoi
--      l'appelle avec la session de l'administrateur qui envoie).
--   2. Rien d'autre à créer : les colonnes envoi_statut / envoi_le / envoi_detail de gt_grilles, l'action
--      « envoi_email » de gt_journal et les droits de service_role existent depuis le script 12.
-- =====================================================================
begin;

create or replace function public.gt_destinataires()
returns table (email text, nom text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.gt_est_admin() then
    raise exception 'Réservé aux administrateurs de la grille tarifaire.' using errcode = '42501';
  end if;
  return query
    select lower(c.email)::text,
           nullif(trim(coalesce(c.prenom, '') || ' ' || coalesce(c.nom, '')), '')::text
      from public.portail_collaborateurs c
      join public.portail_acces a on a.user_id = c.user_id and a.outil_slug = 'grille_tarifaire'
     where c.actif
       and a.role in ('lecteur', 'admin')
       and (a.expire_le is null or a.expire_le > now())
       and lower(c.email) like '%@hympyr.fr'   -- garde-fou : jamais d'adresse externe
     order by 1;
end $$;
comment on function public.gt_destinataires() is 'Grille tarifaire : destinataires de l''envoi interne (collaborateurs actifs avec accès à l''outil). Admin de l''outil uniquement.';

revoke all on function public.gt_destinataires() from public, anon;
grant execute on function public.gt_destinataires() to authenticated;

commit;

-- Vérification (facultatif) : nombre de personnes qui recevront la grille.
-- select count(*) from public.portail_collaborateurs c join public.portail_acces a on a.user_id = c.user_id
--  where a.outil_slug = 'grille_tarifaire' and c.actif and (a.expire_le is null or a.expire_le > now());
