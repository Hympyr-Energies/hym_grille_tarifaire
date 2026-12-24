-- 62a · Marchés publics (Castres, Tisséo) : tables. Un fichier par onglet, dans l'ordre a à h. Rejouable.
-- Aucun e-mail ne peut partir chez un client sans accord enregistré : verrou en base (déclencheur ci-dessous).
create table if not exists public.gt_mp_baremes (
  id bigint generated always as identity primary key,
  date_application date not null,
  groupes text[] not null check (groupes <@ array['castres', 'tisseo'] and cardinality(groupes) > 0),
  prix jsonb not null,                      -- € HT par m³ : { gazole, gnr, sp95, fioul }
  cree_le timestamptz not null default now(),
  cree_par_email text,
  annule_le timestamptz,
  annule_par_email text
);
create index if not exists gt_mp_baremes_date on public.gt_mp_baremes (date_application desc, id desc);

create table if not exists public.gt_mp_marches (
  id bigint generated always as identity primary key,
  slug text not null unique,
  groupe text not null check (groupe in ('castres', 'tisseo')),
  nom text not null,
  reference text not null,
  debut date not null,
  fin date,
  lignes jsonb not null,                    -- [{ id, produit, site, adresse, remise_fixe, remise_sup, remise_exc }]
  config jsonb not null default '{}',       -- { frequence: 'hebdo' | null, heure, jours_fixes }
  destinataires text[] not null default '{}',
  copies text[] not null default '{}',
  mode text not null default 'arret' check (mode in ('arret', 'auto')),
  valide_le timestamptz,
  valide_accord text,
  valide_par_email text,
  ordre int not null default 0,
  maj_le timestamptz not null default now(),
  maj_par_email text,
  check (mode = 'arret' or valide_le is not null)
);

create table if not exists public.gt_mp_envois (
  id bigint generated always as identity primary key,
  marche_id bigint not null references public.gt_mp_marches(id),
  bareme_id bigint not null references public.gt_mp_baremes(id),
  cible text not null check (cible in ('client', 'essai', 'equipe')),
  declencheur text not null default 'admin' check (declencheur in ('admin', 'auto')),
  periode text,
  statut text not null default 'en_cours' check (statut in ('en_cours', 'envoye', 'echec')),
  destinataires text[] not null default '{}',
  copies text[] not null default '{}',
  prix jsonb,                               -- prix envoyés, tels quels
  sujet text,
  message text,
  par_email text,
  cree_le timestamptz not null default now(),
  traite_le timestamptz
);
create unique index if not exists gt_mp_envois_auto on public.gt_mp_envois (marche_id, periode, cible)
  where declencheur = 'auto' and statut in ('en_cours', 'envoye');

-- relevés du ministère (DGEC), € TTC par m³ : comparaison interne
create table if not exists public.gt_mp_dgec (
  releve_le date primary key,
  prix jsonb not null,                      -- { gazole, gnr, sp95, fod }
  saisi_le timestamptz not null default now(),
  saisi_par_email text
);

create or replace function public.gt_mp_verrou() returns trigger
language plpgsql security definer set search_path = public as $f$
begin
  if new.cible = 'client' and not exists (select 1 from gt_mp_marches where id = new.marche_id and valide_le is not null) then
    raise exception 'Envoi refusé : accord de la direction non enregistré pour ce marché.' using errcode = '42501';
  end if;
  return new;
end $f$;
drop trigger if exists gt_mp_verrou on public.gt_mp_envois;
create trigger gt_mp_verrou before insert on public.gt_mp_envois for each row execute function public.gt_mp_verrou();
