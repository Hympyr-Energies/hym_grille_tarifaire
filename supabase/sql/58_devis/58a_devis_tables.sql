-- Grille tarifaire · Devis du simulateur (15/12/2026) · 1/3 : tables. Rejouable. Puis 58b et 58c.
-- gt_simu_reglages : modes et types de paiement, majorations, mentions du devis (une seule ligne, id = 1).
--   Vide = valeurs par défaut de js/devis.js (gabarit papier).
-- gt_devis : un devis généré = un numéro (DV2026-00001…), le client, le contenu chiffré.

create table if not exists public.gt_simu_reglages (
  id smallint primary key default 1 check (id = 1),
  reglages jsonb not null default '{}',
  maj_le timestamptz not null default now(),
  maj_par_email text
);
insert into public.gt_simu_reglages (id) values (1) on conflict (id) do nothing;

create sequence if not exists public.gt_devis_seq;
create table if not exists public.gt_devis (
  id bigint generated always as identity primary key,
  numero text not null unique,
  cree_le timestamptz not null default now(),
  par uuid,
  par_email text,
  grille_id bigint references public.gt_grilles(id) on delete set null,
  produit text not null,
  variante text not null,
  litres integer not null check (litres > 0),
  urgence boolean not null default false,
  client jsonb not null,
  mode text not null,
  type text not null,
  montants jsonb not null,
  envoye_le timestamptz,
  envoye_a text
);
create index if not exists gt_devis_recent on public.gt_devis (cree_le desc);

-- lecture : réglages pour tous les utilisateurs de l'outil ; devis : son auteur et les administrateurs.
-- écriture : fonctions 58b uniquement (et fonction Edge gt-simu-envoi pour la date d'envoi).
alter table public.gt_simu_reglages enable row level security;
alter table public.gt_devis enable row level security;
revoke all on public.gt_simu_reglages, public.gt_devis from anon, authenticated;
grant select on public.gt_simu_reglages, public.gt_devis to authenticated;
drop policy if exists gt_simu_reglages_lecture on public.gt_simu_reglages;
create policy gt_simu_reglages_lecture on public.gt_simu_reglages for select to authenticated using (public.gt_peut_lire());
drop policy if exists gt_devis_lecture on public.gt_devis;
create policy gt_devis_lecture on public.gt_devis for select to authenticated
  using (public.gt_peut_lire() and (par = auth.uid() or public.gt_est_admin()));

-- historique : deux nouvelles actions
alter table public.gt_journal drop constraint if exists gt_journal_action_check;
alter table public.gt_journal add constraint gt_journal_action_check check (action in (
  'grille_enregistree', 'grille_modifiee', 'grille_supprimee', 'formules_modifiees', 'ordre_modifie',
  'acces_ajoute', 'acces_modifie', 'acces_retire', 'envoi_email',
  'tp_grille_enregistree', 'tp_grille_modifiee', 'tp_grille_supprimee', 'tp_parametres_modifies',
  'cli_grille_enregistree', 'cli_grille_supprimee', 'cli_logo_modifie', 'cli_reglages_modifies', 'cli_prix_jour_saisi',
  'spec_grille_enregistree', 'spec_grille_supprimee', 'spec_cotation_enregistree', 'spec_cotation_supprimee', 'spec_logo_modifie', 'spec_envoi',
  'rappel_enregistre', 'rappel_supprime', 'simu_envoi', 'simu_reglages_modifies', 'devis_genere'));

select count(*) as devis from public.gt_devis;
