-- Grille tarifaire · Grilles spécifiques · envoi par e-mail (demande de Quentin du 11/12/2026)
-- Supabase > SQL Editor : coller ce fichier seul dans un onglet, Run. Rejouable.
-- gt_spec_envois : journal des e-mails envoyés depuis appro@ par la fonction Edge gt-spec-envoi
-- (cible 'client' = destinataires du client + Cci internes ; 'essai' = destinataires du Test, objet [ESSAI]).
-- Écrit seulement par la fonction (clé serveur) ; lu par les utilisateurs de l'outil.

create table if not exists public.gt_spec_envois (
  id bigint generated always as identity primary key,
  spec_id bigint not null references public.gt_spec(id) on delete cascade,
  cotation_id bigint references public.gt_spec_cotations(id) on delete set null,
  jour date,
  cible text not null check (cible in ('client', 'essai')),
  statut text not null default 'en_cours' check (statut in ('en_cours', 'envoye', 'echec')),
  destinataires text[] not null default '{}',
  copies text[] not null default '{}',
  pieces text[] not null default '{}',
  sujet text,
  message text,
  par_email text,
  cree_le timestamptz not null default now(),
  traite_le timestamptz
);
create index if not exists gt_spec_envois_spec on public.gt_spec_envois (spec_id, cree_le desc);
create index if not exists gt_spec_envois_cot on public.gt_spec_envois (cotation_id);

alter table public.gt_spec_envois enable row level security;
revoke all on public.gt_spec_envois from anon, authenticated;
grant select on public.gt_spec_envois to authenticated;
drop policy if exists gt_spec_envois_lecture on public.gt_spec_envois;
create policy gt_spec_envois_lecture on public.gt_spec_envois for select to authenticated using (public.gt_peut_lire());

alter table public.gt_journal drop constraint if exists gt_journal_action_check;
alter table public.gt_journal add constraint gt_journal_action_check check (action in (
  'grille_enregistree', 'grille_modifiee', 'grille_supprimee', 'formules_modifiees', 'ordre_modifie',
  'acces_ajoute', 'acces_modifie', 'acces_retire', 'envoi_email',
  'tp_grille_enregistree', 'tp_grille_modifiee', 'tp_grille_supprimee', 'tp_parametres_modifies',
  'cli_grille_enregistree', 'cli_grille_supprimee', 'cli_logo_modifie', 'cli_reglages_modifies', 'cli_prix_jour_saisi',
  'spec_grille_enregistree', 'spec_grille_supprimee', 'spec_cotation_enregistree', 'spec_cotation_supprimee', 'spec_logo_modifie',
  'spec_envoi'));

select count(*) as envois from public.gt_spec_envois;
