-- 63e · Écran « Cotations » : clients masqués de la liste (réglage commun à l'équipe, administrateurs).
create table if not exists public.gt_cotations_reglages (
  id smallint primary key default 1 check (id = 1),
  masques text[] not null default '{}',      -- 'cli:3', 'spec:1', 'mp:tisseo', 'tp'
  maj_le timestamptz not null default now(),
  maj_par_email text
);
insert into public.gt_cotations_reglages (id) values (1) on conflict do nothing;
alter table public.gt_cotations_reglages enable row level security;
revoke all on public.gt_cotations_reglages from anon, authenticated;
grant select on public.gt_cotations_reglages to authenticated;
drop policy if exists gt_cotations_reglages_lecture on public.gt_cotations_reglages;
create policy gt_cotations_reglages_lecture on public.gt_cotations_reglages for select to authenticated using (public.gt_peut_lire());

create or replace function public.gt_cotations_masquer(p_masques text[])
returns void language plpgsql security definer set search_path = public as $f$
begin
  if not gt_est_admin() then raise exception 'Réservé aux administrateurs de la grille tarifaire.' using errcode = '42501'; end if;
  if cardinality(coalesce(p_masques, '{}')) > 200 or exists (select 1 from unnest(p_masques) m where m !~ '^(tp|(cli|spec|mp):[a-z0-9-]{1,40})$') then
    raise exception 'Liste invalide.' using errcode = '22023'; end if;
  update gt_cotations_reglages set masques = coalesce(p_masques, '{}'), maj_le = now(), maj_par_email = lower(coalesce(auth.jwt() ->> 'email', '')) where id = 1;
end $f$;
revoke all on function public.gt_cotations_masquer(text[]) from public, anon;
grant execute on function public.gt_cotations_masquer(text[]) to authenticated;
