-- 48 · vérification (lecture seule) : 6 paliers ou 5, lignes de calcul = 6 × paliers, 0 grille sans paliers.
select jsonb_array_length(paliers) as paliers_en_vigueur, jsonb_array_length(formules) as lignes_de_calcul,
       (select count(*) from public.gt_grilles where paliers is null) as grilles_sans_paliers
  from public.gt_parametres where id = 1;
