-- Grille tarifaire · Grilles spécifiques · envoi 3/3 : logo du client (PDF). Après 50a et 50b.
-- p_logo = { data: PNG en data URI, r: largeur / hauteur } ou null pour retirer le logo.

alter table public.gt_journal drop constraint if exists gt_journal_action_check;
alter table public.gt_journal add constraint gt_journal_action_check check (action in (
  'grille_enregistree', 'grille_modifiee', 'grille_supprimee', 'formules_modifiees', 'ordre_modifie',
  'acces_ajoute', 'acces_modifie', 'acces_retire', 'envoi_email',
  'tp_grille_enregistree', 'tp_grille_modifiee', 'tp_grille_supprimee', 'tp_parametres_modifies',
  'cli_grille_enregistree', 'cli_grille_supprimee', 'cli_logo_modifie', 'cli_reglages_modifies', 'cli_prix_jour_saisi',
  'spec_grille_enregistree', 'spec_grille_supprimee', 'spec_cotation_enregistree', 'spec_cotation_supprimee', 'spec_logo_modifie'));

create or replace function public.gt_spec_logo(p_id bigint, p_logo jsonb)
returns void language plpgsql security definer set search_path = public as $fn$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_logo jsonb := nullif(p_logo, 'null'::jsonb);
begin
  if not public.gt_est_admin() then
    raise exception 'Seuls les administrateurs peuvent modifier les grilles spécifiques.' using errcode = '42501';
  end if;
  if v_logo is not null and (coalesce(v_logo ->> 'data', '') !~ '^data:image/png;base64,' or length(v_logo ->> 'data') > 300000
      or jsonb_typeof(v_logo -> 'r') <> 'number' or (v_logo ->> 'r')::numeric <= 0) then
    raise exception 'Logo invalide (PNG de 300 Ko au plus).' using errcode = '22023';
  end if;
  update gt_spec set logo = v_logo, maj_le = now(), maj_par_email = v_email where id = p_id;
  if not found then raise exception 'Grille introuvable.' using errcode = 'P0002'; end if;
  insert into gt_journal (par, par_email, action, detail)
  select auth.uid(), v_email, 'spec_logo_modifie', jsonb_build_object('spec_id', p_id, 'nom', nom, 'logo', v_logo is not null)
  from gt_spec where id = p_id;
end $fn$;
revoke all on function public.gt_spec_logo(bigint, jsonb) from public, anon;
grant execute on function public.gt_spec_logo(bigint, jsonb) to authenticated;
