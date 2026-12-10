-- 48 · partie 1/4 · paliers de quantité : colonnes et copie dans chaque grille. Ré-exécutable.
-- ---------- 1. colonnes ----------
alter table public.gt_parametres add column if not exists paliers jsonb not null
  default '[{"min":0.5,"max":0.999},{"min":1,"max":1.999},{"min":2,"max":3},{"min":3.001,"max":4.999},{"min":5,"max":null}]'::jsonb;

alter table public.gt_grilles add column if not exists paliers jsonb;
update public.gt_grilles set paliers = '[{"min":0.5,"max":0.999},{"min":1,"max":1.999},{"min":2,"max":3},{"min":3.001,"max":4.999},{"min":5,"max":null}]'::jsonb
 where paliers is null;

-- une nouvelle grille copie les paliers en vigueur (gt_enregistrer_grille n'a pas besoin d'être réécrite)
create or replace function public.gt_grilles_paliers()
returns trigger language plpgsql security definer set search_path = public as $fn$
begin
  if new.paliers is null then
    new.paliers := (select paliers from gt_parametres where id = 1);
  end if;
  return new;
end $fn$;
revoke all on function public.gt_grilles_paliers() from public, anon, authenticated;
drop trigger if exists gt_grilles_paliers on public.gt_grilles;
create trigger gt_grilles_paliers before insert on public.gt_grilles
  for each row execute function public.gt_grilles_paliers();
alter table public.gt_grilles alter column paliers set not null;

