-- Grille tarifaire · Grilles spécifiques · 4/5 : parité euro-dollar officielle (Banque centrale européenne)
-- Source : taux de référence de la BCE (USD pour 1 EUR), fichier public des 90 derniers jours. Publiés vers 16 h, jours ouvrés.
-- gt_parite : un taux par jour. gt_parite_reglage : heure de lecture (heure de Paris), réglable dans l'outil.

create table if not exists public.gt_parite (
  jour date primary key,
  usd_eur numeric(10, 5) not null check (usd_eur > 0.5 and usd_eur < 2.5),
  lu_le timestamptz not null default now()
);
create table if not exists public.gt_parite_reglage (
  id int primary key check (id = 1),
  heure text not null default '16:30' check (heure ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  demande_id bigint,
  demande_le timestamptz,
  lu_le timestamptz,
  statut text,
  maj_par_email text
);
insert into public.gt_parite_reglage (id) values (1) on conflict (id) do nothing;

alter table public.gt_parite enable row level security;
alter table public.gt_parite_reglage enable row level security;
revoke all on public.gt_parite, public.gt_parite_reglage from anon, authenticated;
grant select on public.gt_parite, public.gt_parite_reglage to authenticated;
drop policy if exists gt_parite_lecture on public.gt_parite;
create policy gt_parite_lecture on public.gt_parite for select to authenticated using (public.gt_peut_lire());
drop policy if exists gt_parite_reglage_lecture on public.gt_parite_reglage;
create policy gt_parite_reglage_lecture on public.gt_parite_reglage for select to authenticated using (public.gt_peut_lire());

create or replace function public.gt_parite_tick(p_forcer boolean default false)
returns text language plpgsql security definer set search_path = public as $fn$
declare
  r gt_parite_reglage;
  v_code int;
  v_contenu text;
  v_n int := 0;
  v_paris timestamp := now() at time zone 'Europe/Paris';
begin
  perform 1 from gt_parite_reglage where id = 1 for update;
  r := (select x from gt_parite_reglage x where id = 1);
  if r.demande_id is not null then
    if exists (select 1 from net._http_response where id = r.demande_id) then
      v_code := (select status_code from net._http_response where id = r.demande_id);
      v_contenu := (select content from net._http_response where id = r.demande_id);
      if v_code = 200 then
        insert into gt_parite (jour, usd_eur)
        select m[1]::date, m[2]::numeric from regexp_matches(v_contenu, '<Cube time=.(\d{4}-\d{2}-\d{2}).>\s*<Cube currency=.USD. rate=.([0-9.]+).', 'g') m
        on conflict (jour) do update set usd_eur = excluded.usd_eur, lu_le = now();
        get diagnostics v_n = row_count;
      end if;
      update gt_parite_reglage set demande_id = null, lu_le = case when v_n > 0 then now() else lu_le end,
        statut = case when v_n > 0 then 'ok' else 'erreur ' || coalesce(v_code::text, '') end where id = 1;
      return case when v_n > 0 then 'lu' else 'erreur' end;
    elsif r.demande_le < now() - interval '10 minutes' then
      update gt_parite_reglage set demande_id = null, statut = 'sans réponse' where id = 1;
    end if;
    return 'en attente';
  end if;
  if p_forcer or (extract(isodow from v_paris) < 6 and to_char(v_paris, 'HH24:MI') >= r.heure
      and (r.lu_le is null or (r.lu_le at time zone 'Europe/Paris')::date < v_paris::date)) then
    update gt_parite_reglage set demande_id = net.http_get('https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist-90d.xml'),
      demande_le = now() where id = 1;
    return 'demandé';
  end if;
  return 'rien';
end $fn$;
revoke all on function public.gt_parite_tick(boolean) from public, anon, authenticated;
