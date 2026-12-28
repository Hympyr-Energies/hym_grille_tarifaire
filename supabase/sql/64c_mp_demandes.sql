-- 64c · Marchés publics : réponses aux demandes de cotation (remise en concurrence à chaque commande, Tisséo). Rejouable.
-- Une ligne par réponse, écrite AVANT l'envoi. Même verrou que les barèmes : rien ne part chez un client sans accord.
create table if not exists public.gt_mp_demandes (
  id bigint generated always as identity primary key,
  marche_id bigint not null references public.gt_mp_marches(id),
  bareme_id bigint references public.gt_mp_baremes(id),
  cible text not null check (cible in ('client', 'essai')),
  type text not null check (type in ('offre', 'indisponible')),
  numero text not null check (length(numero) between 1 and 60),
  ligne jsonb not null,                     -- site, produit, remises et prix net envoyés, tels quels
  quantite numeric(8, 3) not null check (quantite > 0),
  livraison date not null,
  limite timestamp not null,                -- heure de Paris
  validite text,                            -- prix ferme jusqu'à (HH:MM, jour de la limite)
  motif text,
  message text,
  statut text not null default 'en_cours' check (statut in ('en_cours', 'envoye', 'echec')),
  erreur text,
  resultat text check (resultat in ('gagnee', 'perdue')),
  resultat_le timestamptz,
  resultat_par_email text,
  destinataires text[] not null default '{}',
  copies text[] not null default '{}',
  sujet text,
  par_email text,
  cree_le timestamptz not null default now(),
  traite_le timestamptz,
  check (type = 'indisponible' or (bareme_id is not null and validite is not null)),
  check (type = 'offre' or length(btrim(motif)) >= 5)
);
create index if not exists gt_mp_demandes_marche on public.gt_mp_demandes (marche_id, id desc);

drop trigger if exists gt_mp_verrou on public.gt_mp_demandes;
create trigger gt_mp_verrou before insert on public.gt_mp_demandes for each row execute function public.gt_mp_verrou();

alter table public.gt_mp_demandes enable row level security;
revoke all on public.gt_mp_demandes from anon, authenticated;
grant select on public.gt_mp_demandes to authenticated;
drop policy if exists gt_mp_demandes_lecture on public.gt_mp_demandes;
create policy gt_mp_demandes_lecture on public.gt_mp_demandes for select to authenticated using (public.gt_peut_lire());

-- résultat de la mise en concurrence : gagnée, perdue, ou null pour effacer
create or replace function public.gt_mp_demande_resultat(p_id bigint, p_resultat text)
returns void language plpgsql security definer set search_path = public as $f$
declare v_email text := lower(coalesce(auth.jwt() ->> 'email', '')); r gt_mp_demandes;
begin
  if not gt_est_admin() then raise exception 'Réservé aux administrateurs de la grille tarifaire.' using errcode = '42501'; end if;
  update gt_mp_demandes set resultat = p_resultat, resultat_le = case when p_resultat is null then null else now() end,
    resultat_par_email = case when p_resultat is null then null else v_email end
    where id = p_id and cible = 'client' and type = 'offre' and statut = 'envoye' returning * into r;
  if r.id is null then raise exception 'Réponse introuvable.' using errcode = '22023'; end if;
end $f$;
revoke all on function public.gt_mp_demande_resultat(bigint, text) from public, anon;
grant execute on function public.gt_mp_demande_resultat(bigint, text) to authenticated;

select count(*) as reponses, (select count(*) from pg_trigger where tgrelid = 'public.gt_mp_demandes'::regclass and tgname = 'gt_mp_verrou') as verrou
  from public.gt_mp_demandes;
