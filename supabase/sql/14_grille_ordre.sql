-- =====================================================================
-- Grille tarifaire · choisir la grille en vigueur et la grille précédente
--
-- À coller dans Supabase > SQL Editor, puis Run, après 13_grille_modifier_supprimer.sql. Tout ou rien. Rejouable.
--
-- Principe :
--   - Par défaut (automatique), la grille en vigueur est celle dont la période commence le plus tard ;
--     la grille précédente est la suivante dans cet ordre. Ce calcul est fait par l'outil.
--   - Un administrateur peut forcer la position 1 (grille en vigueur) et/ou la position 2 (grille précédente,
--     qui sert aux flèches de variation et au rappel des prix lors de la saisie). Le choix vaut pour tous.
--   - Le choix manuel s'efface tout seul quand une nouvelle grille est enregistrée (elle devient la plus récente)
--     et quand la grille choisie est supprimée.
--   - Chaque changement est consigné dans gt_journal (action ordre_modifie), avec l'avant et l'après.
-- =====================================================================
begin;

-- 1. choix manuel, porté par la ligne unique des paramètres
alter table public.gt_parametres add column if not exists grille_en_vigueur_id bigint;
alter table public.gt_parametres add column if not exists grille_precedente_id bigint;
alter table public.gt_parametres drop constraint if exists gt_parametres_en_vigueur_fk;
alter table public.gt_parametres add constraint gt_parametres_en_vigueur_fk
  foreign key (grille_en_vigueur_id) references public.gt_grilles(id) on delete set null;
alter table public.gt_parametres drop constraint if exists gt_parametres_precedente_fk;
alter table public.gt_parametres add constraint gt_parametres_precedente_fk
  foreign key (grille_precedente_id) references public.gt_grilles(id) on delete set null;
alter table public.gt_parametres drop constraint if exists gt_parametres_ordre_distinct;
alter table public.gt_parametres add constraint gt_parametres_ordre_distinct
  check (grille_en_vigueur_id is null or grille_precedente_id is null or grille_en_vigueur_id <> grille_precedente_id);
comment on column public.gt_parametres.grille_en_vigueur_id is 'Grille en vigueur choisie à la main (null = automatique : période la plus récente).';
comment on column public.gt_parametres.grille_precedente_id is 'Grille précédente choisie à la main, base des variations (null = automatique).';

-- 2. nouvelle action de l'historique
alter table public.gt_journal drop constraint if exists gt_journal_action_check;
alter table public.gt_journal add constraint gt_journal_action_check check (action in (
  'grille_enregistree', 'grille_modifiee', 'grille_supprimee', 'formules_modifiees', 'ordre_modifie',
  'acces_ajoute', 'acces_modifie', 'acces_retire', 'envoi_email'));

-- 3. résumé d'une grille pour l'historique
create or replace function public.gt_resume_grille(p_id bigint)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when p_id is null then null else
    (select jsonb_build_object('id', g.id, 'debut', g.debut, 'fin', g.fin, 'prfod_ttc', g.prfod_ttc, 'prgnr_ttc', g.prgnr_ttc)
       from gt_grilles g where g.id = p_id) end
$$;
revoke all on function public.gt_resume_grille(bigint) from public, anon, authenticated;

-- 4. définir l'ordre (null = automatique pour la position concernée)
create or replace function public.gt_definir_ordre(p_en_vigueur bigint, p_precedente bigint)
returns public.gt_parametres language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  p gt_parametres; n gt_parametres;
begin
  if not public.gt_est_admin() then
    raise exception 'Seuls les administrateurs de la grille tarifaire peuvent choisir la grille en vigueur.' using errcode = '42501';
  end if;
  if p_en_vigueur is not null and p_en_vigueur = p_precedente then
    raise exception 'La grille en vigueur et la grille précédente doivent être différentes.' using errcode = '22023';
  end if;
  if (p_en_vigueur is not null and not exists (select 1 from gt_grilles where id = p_en_vigueur))
     or (p_precedente is not null and not exists (select 1 from gt_grilles where id = p_precedente)) then
    raise exception 'Grille introuvable : elle a peut-être été supprimée entre-temps.' using errcode = 'P0002';
  end if;
  select * into p from gt_parametres where id = 1 for update;
  if not found then
    raise exception 'Paramètres de la grille introuvables : exécutez d''abord 12_grille_tarifaire.sql.' using errcode = 'P0002';
  end if;
  if p.grille_en_vigueur_id is not distinct from p_en_vigueur and p.grille_precedente_id is not distinct from p_precedente then
    return p;   -- rien n'a changé
  end if;
  update gt_parametres set grille_en_vigueur_id = p_en_vigueur, grille_precedente_id = p_precedente
   where id = 1 returning * into n;   -- maj_le reste la date du mode de calcul
  insert into gt_journal (par, par_email, action, detail)
  values (auth.uid(), v_email, 'ordre_modifie', jsonb_build_object(
    'raison', 'choix_manuel',
    'en_vigueur_avant', public.gt_resume_grille(p.grille_en_vigueur_id), 'en_vigueur', public.gt_resume_grille(p_en_vigueur),
    'precedente_avant', public.gt_resume_grille(p.grille_precedente_id), 'precedente', public.gt_resume_grille(p_precedente)));
  return n;
end $$;
revoke all on function public.gt_definir_ordre(bigint, bigint) from public, anon;
grant execute on function public.gt_definir_ordre(bigint, bigint) to authenticated;

-- 5. une nouvelle grille remet l'ordre en automatique (elle devient la plus récente)
create or replace function public.gt_ordre_reinitialiser()
returns trigger language plpgsql security definer set search_path = public as $$
declare p gt_parametres;
begin
  select * into p from gt_parametres where id = 1 for update;
  if found and (p.grille_en_vigueur_id is not null or p.grille_precedente_id is not null) then
    update gt_parametres set grille_en_vigueur_id = null, grille_precedente_id = null where id = 1;
    insert into gt_journal (par, par_email, action, detail)
    values (auth.uid(), lower(coalesce(auth.jwt() ->> 'email', '')), 'ordre_modifie', jsonb_build_object(
      'raison', 'nouvelle_grille', 'grille_id', new.id,
      'en_vigueur_avant', public.gt_resume_grille(p.grille_en_vigueur_id), 'en_vigueur', null,
      'precedente_avant', public.gt_resume_grille(p.grille_precedente_id), 'precedente', null));
  end if;
  return null;
end $$;
revoke all on function public.gt_ordre_reinitialiser() from public, anon, authenticated;
drop trigger if exists gt_ordre_nouvelle_grille on public.gt_grilles;
create trigger gt_ordre_nouvelle_grille after insert on public.gt_grilles
  for each row execute function public.gt_ordre_reinitialiser();

commit;

-- Vérification (lecture seule) : les deux colonnes doivent apparaître, vides (= automatique).
select grille_en_vigueur_id, grille_precedente_id from public.gt_parametres where id = 1;
