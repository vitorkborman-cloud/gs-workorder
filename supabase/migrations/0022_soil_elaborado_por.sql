-- Ficha descritiva de solo: "Elaborado por" passa a ser o nome de quem criou o
-- perfil (gravado na criação, pelo app). Perfis antigos ficam sem valor e a
-- ficha continua mostrando "GreenSoil do Brasil" para eles.
alter table soil_descriptions
  add column if not exists elaborado_por text;
