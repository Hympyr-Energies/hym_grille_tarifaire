-- 64d · Marchés publics : heure limite de réponse et durée du prix ferme, réglables lot par lot. Après 64c.
-- Reprend 63c et ajoute heure_limite et validite (HH:MM) ; ils n'engagent pas le prix, donc ne retirent pas l'accord.
create or replace function public.gt_mp_marche_enregistrer(p_id bigint, p jsonb)
returns public.gt_mp_marches language plpgsql security definer set search_path = public as $f$
declare v_email text := lower(coalesce(auth.jwt() ->> 'email', '')); a gt_mp_marches; r gt_mp_marches; c jsonb := p -> 'config';
  v_l jsonb; v_d text[]; v_c text[]; v_mode text; v_freq text := c ->> 'frequence'; v_prod jsonb; touche boolean;
  v_debut date; v_fin date;
  v_lim text; v_val text;
begin
  if not gt_est_admin() then raise exception 'Réservé aux administrateurs de la grille tarifaire.' using errcode = '42501'; end if;
  select * into a from gt_mp_marches where id = p_id for update;
  if a.id is null then raise exception 'Marché introuvable.' using errcode = '22023'; end if;
  v_l := gt_mp_lignes(a.groupe, p -> 'lignes');
  v_d := gt_mp_adresses(p -> 'destinataires', '^[^@\s,;<>"'']+@[^@\s,;<>"'']+\.[a-z]{2,}$', 'Adresse client invalide.');
  v_c := gt_mp_adresses(p -> 'copies', '^[^@\s,;<>"'']+@hympyr\.fr$', 'Copies : adresses @hympyr.fr uniquement.');
  if v_freq is not null and v_freq not in ('hebdo', 'journaliere', 'demande') then raise exception 'Fréquence inconnue.' using errcode = '22023'; end if;
  if coalesce(c ->> 'heure', '') !~ '^(0[7-9]|1[01]):(00|15|30|45)$|^12:00$' then raise exception 'Heure d''envoi entre 7 h et 12 h.' using errcode = '22023'; end if;
  v_lim := coalesce(c ->> 'heure_limite', a.config ->> 'heure_limite', '11:00');
  v_val := coalesce(c ->> 'validite', a.config ->> 'validite', '12:00');
  if v_lim !~ '^([01]\d|2[0-3]):[0-5]\d$' or v_val !~ '^([01]\d|2[0-3]):[0-5]\d$' or v_val < v_lim then
    raise exception 'Le prix doit rester ferme au moins jusqu''à l''heure limite.' using errcode = '22023'; end if;
  if jsonb_typeof(c -> 'produits') = 'array' then
    select coalesce(jsonb_agg(x), '[]') into v_prod from jsonb_array_elements(c -> 'produits') x where x #>> '{}' in ('gazole', 'gnr', 'sp95', 'fioul');
  else v_prod := a.config -> 'produits'; end if;
  v_debut := coalesce(nullif(p ->> 'debut', '')::date, a.debut);
  v_fin := case when p ? 'fin' then nullif(p ->> 'fin', '')::date else a.fin end;
  if v_fin < v_debut then raise exception 'La fin du contrat est avant son début.' using errcode = '22023'; end if;
  touche := gt_mp_prix_cle(v_l) is distinct from gt_mp_prix_cle(a.lignes) or not (v_d @> a.destinataires and v_d <@ a.destinataires);
  v_mode := case when touche then 'arret' else coalesce(p ->> 'mode', a.mode) end;
  if v_mode = 'auto' and (a.valide_le is null or cardinality(v_d) = 0 or coalesce(v_freq, 'demande') = 'demande') then
    raise exception 'Envoi automatique : il faut l''accord enregistré, un destinataire et une fréquence.' using errcode = '22023'; end if;
  update gt_mp_marches set lignes = v_l, destinataires = v_d, copies = v_c, mode = v_mode, debut = v_debut, fin = v_fin,
    nom = left(coalesce(nullif(btrim(p ->> 'nom'), ''), a.nom), 80), reference = left(coalesce(nullif(btrim(p ->> 'reference'), ''), a.reference), 80),
    config = jsonb_strip_nulls(jsonb_build_object('frequence', v_freq, 'heure', c ->> 'heure', 'produits', v_prod,
      'heure_limite', v_lim, 'validite', v_val,
      'jours_fixes', coalesce((c ->> 'jours_fixes')::boolean, false))),
    valide_le = case when touche then null else valide_le end, valide_accord = case when touche then null else valide_accord end,
    valide_par_email = case when touche then null else valide_par_email end, maj_le = now(), maj_par_email = v_email
    where id = p_id returning * into r;
  insert into gt_journal (par, par_email, action, detail) values (auth.uid(), v_email, 'mp_marche_modifie',
    jsonb_build_object('nom', r.nom, 'accord_retire', touche and a.valide_le is not null, 'avant', to_jsonb(a), 'apres', to_jsonb(r)));
  return r;
end $f$;
