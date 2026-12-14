-- Grille tarifaire · Rappels par e-mail (14/12/2026) · 1/4 : tables
-- SQL Editor : coller ce fichier seul dans un onglet, Run. Rejouable. Puis 55b, 55c, 55d.
-- gt_rappels : rappels programmés par un administrateur (envoyés depuis appro@ vers des adresses @hympyr.fr).
-- gt_rappels_passages : une ligne par rappel et par échéance (jour, ou mois en mensuel) = rien envoyé deux fois.

create table if not exists public.gt_rappels (
  id bigint generated always as identity primary key,
  nom text not null check (length(btrim(nom)) between 1 and 80),
  note text not null default '' check (length(note) <= 500),
  declencheur text not null check (declencheur in ('jour_non_envoye', 'saisie_jour', 'hebdo_non_envoye',
    'interne_absente', 'envoi_echec', 'toujours')),
  grilles text[],                       -- null ou vide = toutes ; sinon 'cli:<id>' / 'spec:<id>'
  recurrence text not null default 'ouvres' check (recurrence in ('ouvres', 'tous', 'jours', 'mois')),
  jours smallint[] not null default '{}',
  jour_mois smallint not null default 1 check (jour_mois between 1 and 28),
  heure text not null check (heure ~ '^(0[6-9]|1[0-9]|20):(00|15|30|45)$' and heure <= '20:00'),
  destinataires text[] not null,
  actif boolean not null default true,
  cree_le timestamptz not null default now(),
  cree_par_email text,
  maj_le timestamptz not null default now(),
  maj_par_email text
);

create table if not exists public.gt_rappels_passages (
  id bigint generated always as identity primary key,
  rappel_id bigint not null references public.gt_rappels(id) on delete cascade,
  periode text not null,                -- '2026-12-14' ou '2026-12' ; 'essai-<horodatage>' pour un essai
  statut text not null default 'en_cours' check (statut in ('en_cours', 'envoye', 'rien', 'echec')),
  essai boolean not null default false,
  tentatives smallint not null default 1,
  details jsonb not null default '[]',
  destinataires text[] not null default '{}',
  sujet text,
  message text,
  par_email text,
  cree_le timestamptz not null default now(),
  traite_le timestamptz,
  unique (rappel_id, periode)
);
create index if not exists gt_rappels_passages_recent on public.gt_rappels_passages (cree_le desc);

-- lecture : administrateurs de l'outil ; écriture : fonctions 55b (admin) et fonction Edge (clé serveur)
alter table public.gt_rappels enable row level security;
alter table public.gt_rappels_passages enable row level security;
revoke all on public.gt_rappels, public.gt_rappels_passages from anon, authenticated;
grant select on public.gt_rappels, public.gt_rappels_passages to authenticated;
drop policy if exists gt_rappels_lecture on public.gt_rappels;
create policy gt_rappels_lecture on public.gt_rappels for select to authenticated using (public.gt_est_admin());
drop policy if exists gt_rappels_passages_lecture on public.gt_rappels_passages;
create policy gt_rappels_passages_lecture on public.gt_rappels_passages for select to authenticated using (public.gt_est_admin());

-- historique : deux nouvelles actions
alter table public.gt_journal drop constraint if exists gt_journal_action_check;
alter table public.gt_journal add constraint gt_journal_action_check check (action in (
  'grille_enregistree', 'grille_modifiee', 'grille_supprimee', 'formules_modifiees', 'ordre_modifie',
  'acces_ajoute', 'acces_modifie', 'acces_retire', 'envoi_email',
  'tp_grille_enregistree', 'tp_grille_modifiee', 'tp_grille_supprimee', 'tp_parametres_modifies',
  'cli_grille_enregistree', 'cli_grille_supprimee', 'cli_logo_modifie', 'cli_reglages_modifies', 'cli_prix_jour_saisi',
  'spec_grille_enregistree', 'spec_grille_supprimee', 'spec_cotation_enregistree', 'spec_cotation_supprimee', 'spec_logo_modifie',
  'spec_envoi', 'rappel_enregistre', 'rappel_supprime'));

select count(*) as rappels from public.gt_rappels;
