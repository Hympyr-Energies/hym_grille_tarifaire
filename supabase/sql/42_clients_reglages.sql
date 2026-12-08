-- =====================================================================
-- 42 · Grilles PRO spécifiques : réglages généraux (refonte, lot 2)
-- Destinataires du bouton « Test » (essai de l'e-mail client) modifiables par un administrateur.
-- Avant : liste fixe dans le code (quentin.d@ et andrea.d@hympyr.fr). Adresses @hympyr.fr uniquement.
-- La fonction Edge gt-clients-envoi lit cette liste (service role) ; sans ligne, elle garde la liste par défaut.
-- À exécuter une fois dans le SQL Editor de Supabase. Rejouable sans risque.
-- =====================================================================

create table if not exists public.gt_cli_reglages (
  id smallint primary key default 1 check (id = 1),
  essai_a text[] not null default array['quentin.d@hympyr.fr', 'andrea.d@hympyr.fr'],
  maj_le timestamptz not null default now(),
  maj_par_email text
);
insert into public.gt_cli_reglages (id) values (1) on conflict (id) do nothing;

alter table public.gt_cli_reglages enable row level security;
drop policy if exists gt_cli_reglages_lecture on public.gt_cli_reglages;
create policy gt_cli_reglages_lecture on public.gt_cli_reglages for select to authenticated using (public.gt_est_admin());
revoke insert, update, delete on public.gt_cli_reglages from anon, authenticated;

-- journal : nouvelle action
alter table public.gt_journal drop constraint if exists gt_journal_action_check;
alter table public.gt_journal add constraint gt_journal_action_check check (action in (
  'grille_enregistree', 'grille_modifiee', 'grille_supprimee', 'formules_modifiees', 'ordre_modifie',
  'acces_ajoute', 'acces_modifie', 'acces_retire', 'envoi_email',
  'tp_grille_enregistree', 'tp_grille_modifiee', 'tp_grille_supprimee', 'tp_parametres_modifies',
  'cli_grille_enregistree', 'cli_grille_supprimee', 'cli_logo_modifie', 'cli_reglages_modifies'));

create or replace function public.gt_cli_reglages_enregistrer(p_essai_a text[])
returns public.gt_cli_reglages language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_liste text[]; avant gt_cli_reglages; r gt_cli_reglages;
begin
  if not public.gt_est_admin() then
    raise exception 'Seuls les administrateurs de la grille tarifaire peuvent modifier les réglages.' using errcode = '42501';
  end if;
  select array_agg(distinct m order by m) into v_liste
    from (select lower(btrim(x)) m from unnest(coalesce(p_essai_a, '{}')) x) t where m <> '';
  if coalesce(array_length(v_liste, 1), 0) = 0 then
    raise exception 'Indiquez au moins un destinataire pour le Test.' using errcode = '22023';
  end if;
  if array_length(v_liste, 1) > 10 then
    raise exception '10 destinataires au plus pour le Test.' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_liste) m where m !~ '^[^@\s,;<>"'']+@hympyr\.fr$') then
    raise exception 'Test : adresses @hympyr.fr uniquement.' using errcode = '22023';
  end if;
  select * into avant from gt_cli_reglages where id = 1;
  insert into gt_cli_reglages (id, essai_a, maj_le, maj_par_email) values (1, v_liste, now(), v_email)
    on conflict (id) do update set essai_a = excluded.essai_a, maj_le = excluded.maj_le, maj_par_email = excluded.maj_par_email
    returning * into r;
  insert into gt_journal (par, par_email, action, detail)
  values (auth.uid(), v_email, 'cli_reglages_modifies', jsonb_build_object('avant', jsonb_build_object('essai_a', avant.essai_a), 'apres', jsonb_build_object('essai_a', r.essai_a)));
  return r;
end $$;
revoke all on function public.gt_cli_reglages_enregistrer(text[]) from public, anon;
grant execute on function public.gt_cli_reglages_enregistrer(text[]) to authenticated;

-- ---------- contrôle ----------
select essai_a as destinataires_test, maj_le from public.gt_cli_reglages;
