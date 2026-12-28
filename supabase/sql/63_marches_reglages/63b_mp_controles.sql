-- 63b · Marchés publics : contrôle des lignes de prix et des adresses (fonctions internes, utilisées par 63c).
create or replace function public.gt_mp_lignes(p_groupe text, p jsonb)
returns jsonb language plpgsql stable set search_path = public as $f$
declare l jsonb; n jsonb; k text; v jsonb := '[]';
begin
  if jsonb_typeof(p) is distinct from 'array' or jsonb_array_length(p) not between 1 and 40 then
    raise exception 'Entre 1 et 40 lignes de prix.' using errcode = '22023'; end if;
  for l in select * from jsonb_array_elements(p) loop
    if coalesce(l ->> 'id', '') !~ '^[a-z0-9-]{1,40}$' or coalesce(l ->> 'produit', '') not in ('gazole', 'gnr', 'sp95', 'fioul') then
      raise exception 'Ligne ou produit inconnu.' using errcode = '22023'; end if;
    if p_groupe = 'tisseo' and btrim(coalesce(l ->> 'site', '')) = '' then
      raise exception 'Chaque ligne doit avoir un nom de site.' using errcode = '22023'; end if;
    n := jsonb_build_object('id', l ->> 'id', 'produit', l ->> 'produit');
    foreach k in array array['site', 'adresse', 'volume'] loop
      if btrim(coalesce(l ->> k, '')) <> '' then n := n || jsonb_build_object(k, left(btrim(l ->> k), 160)); end if;
    end loop;
    foreach k in array array['remise_fixe', 'remise_sup', 'remise_exc'] loop
      if l ? k then
        if jsonb_typeof(l -> k) <> 'number' or (l ->> k)::numeric not between 0 and 1000 or round((l ->> k)::numeric, 2) <> (l ->> k)::numeric then
          raise exception 'Remise entre 0 et 1 000 € HT par m³, deux décimales au plus.' using errcode = '22023'; end if;
        n := n || jsonb_build_object(k, l -> k);
      end if;
    end loop;
    v := v || n;
  end loop;
  if (select count(distinct x ->> 'id') from jsonb_array_elements(v) x) <> jsonb_array_length(v) then
    raise exception 'Deux lignes portent le même identifiant.' using errcode = '22023'; end if;
  return v;
end $f$;

create or replace function public.gt_mp_adresses(p jsonb, p_motif text, p_erreur text)
returns text[] language plpgsql immutable set search_path = public as $f$
declare v text[];
begin
  select coalesce(array_agg(distinct lower(btrim(m)) order by lower(btrim(m))), '{}') into v from jsonb_array_elements_text(coalesce(p, '[]')) m;
  if cardinality(v) > 10 then raise exception '10 adresses au plus.' using errcode = '22023'; end if;
  if exists (select 1 from unnest(v) m where m !~ p_motif) then raise exception '%', p_erreur using errcode = '22023'; end if;
  return v;
end $f$;

-- ce qui engage le prix : une modification retire l'accord (le volume et l'adresse n'en font pas partie)
create or replace function public.gt_mp_prix_cle(p jsonb) returns jsonb language sql immutable set search_path = public as $f$
  select jsonb_agg(jsonb_build_array(l ->> 'id', l ->> 'produit', l ->> 'site', coalesce((l ->> 'remise_fixe')::numeric, 0),
    coalesce((l ->> 'remise_sup')::numeric, 0), coalesce((l ->> 'remise_exc')::numeric, 0)) order by l ->> 'id') from jsonb_array_elements(p) l
$f$;
revoke all on function public.gt_mp_lignes(text, jsonb), public.gt_mp_adresses(jsonb, text, text), public.gt_mp_prix_cle(jsonb) from public, anon, authenticated;
