-- Grille tarifaire · Grilles spécifiques (Département du Tarn, CCJ 20MC0353AOO, Colas) · 1/5 : tables
-- Supabase > SQL Editor : coller ce fichier seul dans un onglet, Run. Puis 49b, 49c, 49d, 49e dans l'ordre. Rejouable.
-- gt_spec : une grille par client (modèle de calcul, paramètres, modèle Excel du client, destinataires).
-- gt_spec_cotations : chaque cotation enregistrée (saisie du jour ou du mois + résultat), archive.

create table if not exists public.gt_spec (
  id bigint generated always as identity primary key,
  nom text not null check (length(btrim(nom)) between 1 and 80),
  modele text not null check (modele in ('tarn', 'ccj', 'colas')),
  config jsonb not null,
  gabarit text,
  gabarit_nom text,
  destinataires text[] not null default '{}',
  ordre int not null default 0,
  maj_le timestamptz not null default now(),
  maj_par_email text
);

create table if not exists public.gt_spec_cotations (
  id bigint generated always as identity primary key,
  spec_id bigint not null references public.gt_spec(id) on delete cascade,
  jour date not null,
  saisie jsonb not null,
  config jsonb not null,
  resultat jsonb not null,
  cree_le timestamptz not null default now(),
  cree_par_email text
);
create index if not exists gt_spec_cotations_spec on public.gt_spec_cotations (spec_id, jour desc, id desc);

alter table public.gt_spec enable row level security;
alter table public.gt_spec_cotations enable row level security;
revoke all on public.gt_spec, public.gt_spec_cotations from anon, authenticated;
grant select on public.gt_spec, public.gt_spec_cotations to authenticated;
drop policy if exists gt_spec_lecture on public.gt_spec;
create policy gt_spec_lecture on public.gt_spec for select to authenticated using (public.gt_peut_lire());
drop policy if exists gt_spec_cot_lecture on public.gt_spec_cotations;
create policy gt_spec_cot_lecture on public.gt_spec_cotations for select to authenticated using (public.gt_peut_lire());

alter table public.gt_journal drop constraint if exists gt_journal_action_check;
alter table public.gt_journal add constraint gt_journal_action_check check (action in (
  'grille_enregistree', 'grille_modifiee', 'grille_supprimee', 'formules_modifiees', 'ordre_modifie',
  'acces_ajoute', 'acces_modifie', 'acces_retire', 'envoi_email',
  'tp_grille_enregistree', 'tp_grille_modifiee', 'tp_grille_supprimee', 'tp_parametres_modifies',
  'cli_grille_enregistree', 'cli_grille_supprimee', 'cli_logo_modifie', 'cli_reglages_modifies', 'cli_prix_jour_saisi',
  'spec_grille_enregistree', 'spec_grille_supprimee', 'spec_cotation_enregistree', 'spec_cotation_supprimee'));
