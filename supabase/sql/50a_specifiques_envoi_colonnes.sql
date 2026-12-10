-- Grille tarifaire · Grilles spécifiques · envoi 1/3 : copies cachées (Cci) et fichiers joints
-- Supabase > SQL Editor : coller ce fichier seul dans un onglet, Run. Puis 50b et 50c. Rejouable.
-- copies : collaborateurs @hympyr.fr toujours en copie cachée (comme les grilles personnalisées).
-- formats : fichiers produits pour la grille, parmi pdf, xlsx (format du client) et csv. logo : logo du client { data PNG, r }.

alter table public.gt_spec add column if not exists copies text[] not null default '{}';
alter table public.gt_spec add column if not exists formats text[] not null default '{xlsx}';

alter table public.gt_spec add column if not exists logo jsonb;

alter table public.gt_spec drop constraint if exists gt_spec_formats_check;
alter table public.gt_spec add constraint gt_spec_formats_check
  check (cardinality(formats) between 1 and 3 and formats <@ array['pdf', 'xlsx', 'csv']);

alter table public.gt_spec drop constraint if exists gt_spec_copies_check;
alter table public.gt_spec add constraint gt_spec_copies_check
  check (cardinality(copies) <= 20);

-- grilles déjà créées : mêmes copies internes par défaut que les grilles personnalisées
update public.gt_spec
set copies = array['romain.b@hympyr.fr', 'marie.c@hympyr.fr', 'andrea.d@hympyr.fr']
where cardinality(copies) = 0;

select id, nom, destinataires, copies, formats, logo is not null as logo from public.gt_spec order by id;
