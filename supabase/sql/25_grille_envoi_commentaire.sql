-- =====================================================================
-- Grille tarifaire · commentaire de la direction dans l'e-mail de la grille
--
-- À coller dans Supabase > SQL Editor, puis Run, APRÈS le script 23. Tout ou rien ; rejouable.
--
-- Ce que fait le script :
--   1. Ajoute gt_grilles.envoi_commentaire : le dernier commentaire envoyé avec la grille (texte simple,
--      1 000 caractères au plus). Il sert à pré-remplir un renvoi. Chaque envoi garde aussi son propre
--      commentaire dans gt_journal (action « envoi_email », detail.commentaire).
--   2. Autorise la fonction Edge gt-envoi (service_role) à écrire cette colonne, et seulement elle en plus
--      des colonnes envoi_* existantes. Lecture : mêmes règles que le reste de la grille.
-- La fonction gt-envoi fonctionne aussi sans ce script, mais le commentaire n'est alors pas conservé sur la grille.
-- =====================================================================
begin;

alter table public.gt_grilles add column if not exists envoi_commentaire text;
alter table public.gt_grilles drop constraint if exists gt_grilles_envoi_commentaire_check;
alter table public.gt_grilles add constraint gt_grilles_envoi_commentaire_check
  check (envoi_commentaire is null or char_length(envoi_commentaire) <= 1000);
comment on column public.gt_grilles.envoi_commentaire is 'Dernier commentaire de la direction envoyé avec la grille (écrit par la fonction Edge gt-envoi).';

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant update (envoi_commentaire) on public.gt_grilles to service_role;
  end if;
end $$;

commit;
