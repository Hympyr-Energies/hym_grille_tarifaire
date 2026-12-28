-- 64b · Marchés publics · Tisséo Voyageurs, Langlade gazole : 36 m³ par commande (Andréa Deldossi, 28/12/2026).
-- Le volume est modifiable ensuite dans l'outil (Réglages du lot). Il ne touche ni les remises, ni l'accord.

update public.gt_mp_marches m
   set lignes = (select jsonb_agg(case when l ->> 'id' = 'langlade' then l || '{"volume": "36 m³"}' else l end order by n)
                   from jsonb_array_elements(m.lignes) with ordinality t(l, n)),
       maj_le = now()
 where m.slug = 'tisseo-voyageurs';

-- contrôle : Langlade gazole à 36 m³
select l ->> 'site' as site, l ->> 'produit' as produit, l ->> 'volume' as volume
  from public.gt_mp_marches m, jsonb_array_elements(m.lignes) l where m.slug = 'tisseo-voyageurs';
