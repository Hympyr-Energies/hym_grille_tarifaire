-- Grille tarifaire · Grilles spécifiques · 2/5 : créer, modifier, supprimer une grille (administrateurs, tracé)
-- p_spec = { nom, modele, config, destinataires[], gabarit (Excel en base64, facultatif), gabarit_nom }
-- Un gabarit absent de p_spec garde le gabarit déjà enregistré.

create or replace function public.gt_spec_enregistrer(p_id bigint, p_spec jsonb)
returns bigint language plpgsql security definer set search_path = public as $fn$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_dest text[];
  v_id bigint;
  v_avant jsonb;
begin
  if not public.gt_est_admin() then
    raise exception 'Seuls les administrateurs peuvent modifier les grilles spécifiques.' using errcode = '42501';
  end if;
  if coalesce(btrim(p_spec ->> 'nom'), '') = '' or length(p_spec ->> 'nom') > 80 then
    raise exception 'Nom obligatoire (80 caractères au plus).' using errcode = '22023';
  end if;
  if coalesce(p_spec ->> 'modele', '') not in ('tarn', 'ccj', 'colas') then
    raise exception 'Modèle de calcul inconnu.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_spec -> 'config') <> 'object' or length((p_spec -> 'config')::text) > 200000 then
    raise exception 'Paramètres invalides.' using errcode = '22023';
  end if;
  if length(coalesce(p_spec ->> 'gabarit', '')) > 3000000 then
    raise exception 'Modèle Excel trop lourd (2 Mo au plus).' using errcode = '22023';
  end if;
  v_dest := array(select distinct lower(btrim(m)) from jsonb_array_elements_text(coalesce(p_spec -> 'destinataires', '[]')) m where btrim(m) <> '');
  if exists (select 1 from unnest(v_dest) m where m !~* '^[^@\s,;]+@[^@\s,;]+\.[a-z]{2,}$') then
    raise exception 'Adresse e-mail de destinataire invalide.' using errcode = '22023';
  end if;
  if p_id is null then
    insert into gt_spec (nom, modele, config, gabarit, gabarit_nom, destinataires, ordre, maj_par_email)
    values (btrim(p_spec ->> 'nom'), p_spec ->> 'modele', p_spec -> 'config', p_spec ->> 'gabarit', p_spec ->> 'gabarit_nom',
            v_dest, coalesce((select max(ordre) + 1 from gt_spec), 1), v_email)
    returning id into v_id;
  else
    v_avant := (select jsonb_build_object('nom', nom, 'config', config, 'destinataires', destinataires) from gt_spec where id = p_id);
    if v_avant is null then raise exception 'Grille introuvable.' using errcode = 'P0002'; end if;
    update gt_spec set nom = btrim(p_spec ->> 'nom'), config = p_spec -> 'config', destinataires = v_dest,
      gabarit = case when p_spec ? 'gabarit' then p_spec ->> 'gabarit' else gabarit end,
      gabarit_nom = case when p_spec ? 'gabarit' then p_spec ->> 'gabarit_nom' else gabarit_nom end,
      maj_le = now(), maj_par_email = v_email
    where id = p_id;
    v_id := p_id;
  end if;
  insert into gt_journal (par, par_email, action, detail)
  values (auth.uid(), v_email, 'spec_grille_enregistree', jsonb_build_object('spec_id', v_id, 'nom', btrim(p_spec ->> 'nom'),
    'modele', p_spec ->> 'modele', 'avant', v_avant, 'apres', jsonb_build_object('config', p_spec -> 'config', 'destinataires', to_jsonb(v_dest))));
  return v_id;
end $fn$;
revoke all on function public.gt_spec_enregistrer(bigint, jsonb) from public, anon;
grant execute on function public.gt_spec_enregistrer(bigint, jsonb) to authenticated;
