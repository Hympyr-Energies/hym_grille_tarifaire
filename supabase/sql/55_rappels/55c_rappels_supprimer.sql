-- Grille tarifaire · Rappels par e-mail · 3/4 : supprimer un rappel (administrateurs). Rejouable.
-- Une copie complète du rappel reste dans l'historique (gt_journal).

create or replace function public.gt_rappel_supprimer(p_id bigint)
returns void language plpgsql security definer set search_path = public as $fn$
declare v_email text := lower(coalesce(auth.jwt() ->> 'email', '')); avant gt_rappels;
begin
  if not public.gt_est_admin() then
    raise exception 'Seuls les administrateurs de la grille tarifaire gèrent les rappels.' using errcode = '42501';
  end if;
  delete from gt_rappels where id = p_id returning * into avant;
  if avant.id is null then raise exception 'Rappel introuvable.' using errcode = 'P0002'; end if;
  insert into gt_journal (par, par_email, action, detail)
  values (auth.uid(), v_email, 'rappel_supprime', jsonb_build_object('id', avant.id, 'avant', to_jsonb(avant)));
end $fn$;

revoke all on function public.gt_rappel_supprimer(bigint) from public, anon;
grant execute on function public.gt_rappel_supprimer(bigint) to authenticated;
