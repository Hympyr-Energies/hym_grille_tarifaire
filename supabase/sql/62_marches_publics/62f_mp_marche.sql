-- 62f · Marchés publics : remises, destinataires, mode d'envoi, accord de la direction (admin).
-- Changer une remise ou un destinataire retire l'accord et suspend l'envoi.
create or replace function public.gt_mp_marche_enregistrer(p_id bigint, p jsonb)
returns public.gt_mp_marches language plpgsql security definer set search_path = public as $f$
declare v_email text := lower(coalesce(auth.jwt() ->> 'email', '')); a gt_mp_marches; r gt_mp_marches; l jsonb; n jsonb; k text;
  v_l jsonb := '[]'; v_d text[]; v_c text[]; v_mode text; v_freq text; v_h text; touche boolean;
begin
  if not gt_est_admin() then raise exception 'Réservé aux administrateurs de la grille tarifaire.' using errcode = '42501'; end if;
  select * into a from gt_mp_marches where id = p_id for update;
  if a.id is null then raise exception 'Marché introuvable.' using errcode = '22023'; end if;
  for l in select * from jsonb_array_elements(a.lignes) loop
    select x into n from jsonb_array_elements(p -> 'lignes') x where x ->> 'id' = l ->> 'id';
    foreach k in array array['remise_fixe', 'remise_sup', 'remise_exc'] loop
      if n ? k and (l ? k or n -> k <> '0') then
        if jsonb_typeof(n -> k) <> 'number' or (n ->> k)::numeric not between 0 and 1000 or round((n ->> k)::numeric, 2) <> (n ->> k)::numeric then
          raise exception 'Remise entre 0 et 1 000 € HT par m³, deux décimales au plus.' using errcode = '22023'; end if;
        l := jsonb_set(l, array[k], n -> k);
      end if;
    end loop;
    v_l := v_l || l;
  end loop;
  select coalesce(array_agg(distinct lower(btrim(m)) order by lower(btrim(m))), '{}') into v_d from jsonb_array_elements_text(p -> 'destinataires') m;
  select coalesce(array_agg(distinct lower(btrim(m)) order by lower(btrim(m))), '{}') into v_c from jsonb_array_elements_text(p -> 'copies') m;
  if cardinality(v_d) > 10 or cardinality(v_c) > 10 then raise exception '10 adresses au plus.' using errcode = '22023'; end if;
  if exists (select 1 from unnest(v_d) m where m !~ '^[^@\s,;<>"'']+@[^@\s,;<>"'']+\.[a-z]{2,}$') then raise exception 'Adresse client invalide.' using errcode = '22023'; end if;
  if exists (select 1 from unnest(v_c) m where m !~ '^[^@\s,;<>"'']+@hympyr\.fr$') then raise exception 'Copies : adresses @hympyr.fr uniquement.' using errcode = '22023'; end if;
  v_freq := p -> 'config' ->> 'frequence'; v_h := p -> 'config' ->> 'heure';
  if v_freq is not null and v_freq <> 'hebdo' then raise exception 'Fréquence inconnue.' using errcode = '22023'; end if;
  if coalesce(v_h, '') !~ '^(0[7-9]|1[01]):(00|15|30|45)$|^12:00$' then raise exception 'Heure d''envoi entre 7 h et 12 h.' using errcode = '22023'; end if;
  touche := v_l <> a.lignes or not (v_d @> a.destinataires and v_d <@ a.destinataires);
  v_mode := case when touche then 'arret' else coalesce(p ->> 'mode', a.mode) end;
  if v_mode = 'auto' and (a.valide_le is null or cardinality(v_d) = 0 or v_freq is null) then
    raise exception 'Envoi automatique : il faut l''accord enregistré, un destinataire et une fréquence.' using errcode = '22023'; end if;
  update gt_mp_marches set lignes = v_l, destinataires = v_d, copies = v_c, mode = v_mode,
    config = jsonb_build_object('frequence', v_freq, 'heure', v_h, 'jours_fixes', coalesce((p -> 'config' ->> 'jours_fixes')::boolean, false)),
    valide_le = case when touche then null else valide_le end, valide_accord = case when touche then null else valide_accord end,
    valide_par_email = case when touche then null else valide_par_email end, maj_le = now(), maj_par_email = v_email
    where id = p_id returning * into r;
  insert into gt_journal (par, par_email, action, detail) values (auth.uid(), v_email, 'mp_marche_modifie',
    jsonb_build_object('nom', a.nom, 'accord_retire', touche and a.valide_le is not null, 'avant', to_jsonb(a), 'apres', to_jsonb(r)));
  return r;
end $f$;
revoke all on function public.gt_mp_marche_enregistrer(bigint, jsonb) from public, anon;
grant execute on function public.gt_mp_marche_enregistrer(bigint, jsonb) to authenticated;
