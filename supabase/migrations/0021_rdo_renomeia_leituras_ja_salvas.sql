-- Aplica a nomenclatura nova (migration 0020) também nos RDOs v2 JÁ SALVOS.
-- Cada RDO guarda um snapshot dos instrumentos em `leituras`; sem isto, os
-- finalizados continuariam (e sairiam no PDF) com os nomes antigos:
--   PT-xxx -> PI-xxx · "Fluxo de ar" -> RM
--   grupos: Pressão -> Manômetros · Fluxômetros -> Hidrômetros · Vazão de ar -> Rotâmetro
-- Só troca texto de rótulo; valores e ordem das leituras não mudam. Idempotente.

update rdo_reports r
set leituras = (
  select coalesce(jsonb_agg(
    e.elem || jsonb_build_object(
      'nome',
      case
        when e.elem->>'nome' like 'PT-%' then 'PI-' || substr(e.elem->>'nome', 4)
        when e.elem->>'nome' = 'Fluxo de ar' then 'RM'
        else e.elem->>'nome'
      end,
      'grupo',
      case e.elem->>'grupo'
        when 'Pressão' then 'Manômetros'
        when 'Fluxômetros' then 'Hidrômetros'
        when 'Vazão de ar' then 'Rotâmetro'
        else e.elem->>'grupo'
      end
    )
    order by e.ord
  ), '[]'::jsonb)
  from jsonb_array_elements(r.leituras) with ordinality as e(elem, ord)
)
where r.formato = 'v2'
  and r.leituras::text ~ '(PT-|Fluxo de ar|"Pressão"|"Fluxômetros"|"Vazão de ar")';

-- Conferência: deve retornar 0 linhas.
select id, data from rdo_reports
where formato = 'v2'
  and leituras::text ~ '(PT-|Fluxo de ar|"Pressão"|"Fluxômetros"|"Vazão de ar")';
