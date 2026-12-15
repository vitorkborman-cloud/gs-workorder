-- Perfil de ponto sub-slab (Vapor Pin sob laje), no mesmo cadastro de perfis descritivos.
--  tipo_registro: 'poco' (padrão, tudo que existe hoje) ou 'subslab'.
--  subslab: dados do ponto — furos (brocas) com diâmetro/profundidade, comprimento do
--           Vapor Pin, tampa, pré-filtro de areia, local e observações.
-- Nos registros sub-slab, as camadas (layers) e a profundidade_total ficam em CENTÍMETROS.
alter table soil_descriptions
  add column if not exists tipo_registro text not null default 'poco',
  add column if not exists subslab jsonb;
