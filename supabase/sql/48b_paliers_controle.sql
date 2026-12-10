-- 48 · partie 2/4 · contrôle d'une liste de paliers. Ré-exécutable.
-- ---------- 2. contrôle d'une liste de paliers (renvoie la forme normalisée) ----------
create or replace function public.gt_verifier_paliers(p_paliers jsonb)
returns jsonb language plpgsql immutable set search_path = public as $fn$
declare
  n int; i int; p jsonb; v_min numeric; v_max numeric; v_fin_prec numeric; v_out jsonb := '[]'::jsonb;
begin
  if jsonb_typeof(p_paliers) is distinct from 'array' or jsonb_array_length(p_paliers) = 0 then
    raise exception 'Il faut au moins un palier de quantité.' using errcode = '22023';
  end if;
  n := jsonb_array_length(p_paliers);
  if n > 10 then raise exception '10 paliers au maximum.' using errcode = '22023'; end if;
  for i in 0 .. n - 1 loop
    p := p_paliers -> i;
    if jsonb_typeof(p -> 'min') is distinct from 'number' then
      raise exception 'Palier % : quantité de début manquante.', i + 1 using errcode = '22023';
    end if;
    v_min := (p ->> 'min')::numeric;
    v_max := case when jsonb_typeof(p -> 'max') = 'number' then (p ->> 'max')::numeric end;
    if jsonb_typeof(p -> 'max') not in ('number', 'null') and p ? 'max' then
      raise exception 'Palier % : quantité de fin invalide.', i + 1 using errcode = '22023';
    end if;
    if v_min < 0 or v_min <> round(v_min, 3) or (v_max is not null and v_max <> round(v_max, 3)) then
      raise exception 'Palier % : quantités positives, trois décimales au maximum.', i + 1 using errcode = '22023';
    end if;
    if v_max is null and i < n - 1 then
      raise exception 'Palier % : seul le dernier palier peut rester sans fin.', i + 1 using errcode = '22023';
    end if;
    if v_max is not null and v_max <= v_min then
      raise exception 'Palier % : la fin doit être supérieure au début.', i + 1 using errcode = '22023';
    end if;
    if i > 0 and v_min <= v_fin_prec then
      raise exception 'Palier % : il doit commencer après la fin du palier % (% m³).', i + 1, i, v_fin_prec using errcode = '22023';
    end if;
    v_fin_prec := v_max;
    v_out := v_out || jsonb_build_array(jsonb_build_object('min', v_min, 'max', v_max));
  end loop;
  return v_out;
end $fn$;
revoke all on function public.gt_verifier_paliers(jsonb) from public, anon;
grant execute on function public.gt_verifier_paliers(jsonb) to authenticated;

