-- Grille tarifaire · Grilles spécifiques · fichier Platt's reçu par e-mail (demande de Quentin du 18/12/2026) · 1/2
-- Supabase > SQL Editor : coller ce fichier seul dans un onglet, Run. Rejouable. Puis 61b.
-- Une ligne par e-mail Platt's relevé sur appro@ par la fonction Edge gt-platts-mail (écriture : clé serveur seulement).
-- La page lit le fichier du jour et le propose dans l'onglet Cotation ; rien n'est écrit dans une cotation sans clic.

create table if not exists public.gt_platts_mails (
  id bigint generated always as identity primary key,
  message_id text not null unique,          -- identifiant Internet de l'e-mail : jamais relu deux fois
  recu_le timestamptz not null,
  jour date not null,                       -- jour de réception (Paris) = jour de la cotation
  expediteur text not null,
  objet text,
  piece_nom text,
  valeurs jsonb not null default '{}'::jsonb,   -- { go, fod, mogas, parite }
  date_fichier date,                        -- ligne DATE du fichier, si le fournisseur l'ajoute un jour
  alertes jsonb not null default '[]'::jsonb,
  statut text not null check (statut in ('recu', 'format_inconnu', 'sans_fichier')),
  cree_le timestamptz not null default now()
);
create index if not exists gt_platts_mails_jour on public.gt_platts_mails (jour desc, recu_le desc);

alter table public.gt_platts_mails enable row level security;
revoke all on public.gt_platts_mails from anon, authenticated;
grant select on public.gt_platts_mails to authenticated;
drop policy if exists gt_platts_mails_lecture on public.gt_platts_mails;
create policy gt_platts_mails_lecture on public.gt_platts_mails for select to authenticated using (public.gt_peut_lire());

-- Vérification (lecture seule)
select count(*) as lignes from public.gt_platts_mails;
