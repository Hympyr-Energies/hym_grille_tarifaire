-- 59 · Simulateur : génération de devis activable / désactivable (paramètres du simulateur), 15/12/2026. Rejouable.
-- Remplace gt_devis_creer (SQL 58c) : refuse un nouveau devis quand un administrateur a coupé les devis
-- (gt_simu_reglages.reglages -> devis_actif = false). Le bouton est aussi masqué dans l'outil.
-- p = { grille_id, produit, variante, litres, urgence, client {…}, mode, type, montants { base_ttc, majoration, total_ttc, … } }
create or replace function public.gt_devis_creer(p jsonb)
returns public.gt_devis language plpgsql security definer set search_path = public as $fn$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_reg jsonb; v_mode jsonb; v_type jsonb; v_maj numeric := 0; v_base numeric; v_ttc numeric; d gt_devis;
begin
  if not public.gt_peut_lire() then raise exception 'Réservé aux utilisateurs de la grille tarifaire.' using errcode = '42501'; end if;
  if coalesce(btrim(p #>> '{client,nom}'), '') = '' or coalesce(btrim(p #>> '{client,adresse}'), '') = ''
     or coalesce(p #>> '{client,cp}', '') !~ '^\d{5}$' or coalesce(btrim(p #>> '{client,ville}'), '') = '' then
    raise exception 'Nom, adresse, code postal et ville du client obligatoires.' using errcode = '22023';
  end if;
  select reglages into v_reg from gt_simu_reglages where id = 1;
  if coalesce(v_reg ->> 'devis_actif', 'true') = 'false' then
    raise exception 'Génération de devis désactivée par un administrateur.' using errcode = '42501';
  end if;
  if jsonb_typeof(v_reg -> 'paiements') = 'array' and jsonb_array_length(v_reg -> 'paiements') > 0 then
    select m into v_mode from jsonb_array_elements(v_reg -> 'paiements') m where m ->> 'nom' = p ->> 'mode';
    select t into v_type from jsonb_array_elements(v_mode -> 'types') t where t ->> 'nom' = p ->> 'type';
    if v_type is null then raise exception 'Mode ou type de paiement inconnu : rechargez la page.' using errcode = '22023'; end if;
    v_maj := coalesce((v_type ->> 'majoration')::numeric, 0);
  end if;
  v_base := (p #>> '{montants,base_ttc}')::numeric;
  v_ttc := (p #>> '{montants,total_ttc}')::numeric;
  if v_base is null or v_base <= 0 or abs(round(v_base * (1 + v_maj / 100), 2) - v_ttc) > 0.011 then
    raise exception 'Montants incohérents avec la majoration en vigueur : rechargez la page.' using errcode = '22023';
  end if;
  if nullif(v_mode ->> 'plafond_ttc', '') is not null and v_ttc > (v_mode ->> 'plafond_ttc')::numeric then
    raise exception '% : % € TTC au plus.', p ->> 'mode', v_mode ->> 'plafond_ttc' using errcode = '22023';
  end if;
  insert into gt_devis (numero, par, par_email, grille_id, produit, variante, litres, urgence, client, mode, type, montants)
  values ('DV' || to_char(now() at time zone 'Europe/Paris', 'YYYY') || '-' || lpad(nextval('gt_devis_seq')::text, 5, '0'),
    auth.uid(), v_email, nullif(p ->> 'grille_id', '')::bigint, p ->> 'produit', p ->> 'variante', (p ->> 'litres')::int,
    coalesce((p ->> 'urgence')::boolean, false), p -> 'client', p ->> 'mode', p ->> 'type', p -> 'montants')
  returning * into d;
  insert into gt_journal (par, par_email, action, detail) values (auth.uid(), v_email, 'devis_genere',
    jsonb_build_object('numero', d.numero, 'produit', d.variante, 'litres', d.litres, 'total_ttc', v_ttc));
  return d;
end $fn$;

revoke all on function public.gt_devis_creer(jsonb) from public, anon;
grant execute on function public.gt_devis_creer(jsonb) to authenticated;
