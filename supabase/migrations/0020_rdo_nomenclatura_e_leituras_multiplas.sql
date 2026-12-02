-- Nomenclatura do RDO v2 e instrumentos com várias leituras.
--
-- 1) Renomeia PT-xxx -> PI-xxx e os grupos:
--      Pressão -> Manômetros · Fluxômetros -> Hidrômetros · Vazão de ar -> Rotâmetro
--    e o instrumento "Fluxo de ar" (40153) -> "RM".
-- 2) Novo campo `multiplo`: instrumento que aceita várias leituras no mesmo
--    RDO, cada uma com identificação própria (ex.: Pressão das Bombas —
--    "Bomba 1", "Bomba 2"...).
--
-- Aplicar manualmente no SQL Editor do Supabase. RDOs v2 já finalizados
-- guardam o nome antigo no snapshot das leituras (rascunhos se atualizam
-- sozinhos ao abrir).

alter table rdo_instrumentos
  add column if not exists multiplo boolean not null default false;

update rdo_instrumentos
set nome = 'PI-' || substr(nome, 4)
where nome like 'PT-%';

update rdo_instrumentos set grupo = 'Manômetros' where grupo = 'Pressão';
update rdo_instrumentos set grupo = 'Hidrômetros' where grupo = 'Fluxômetros';
update rdo_instrumentos set grupo = 'Rotâmetro' where grupo = 'Vazão de ar';

update rdo_instrumentos set nome = 'RM' where nome = 'Fluxo de ar';

-- Pressão das bombas: várias bombas por projeto.
update rdo_instrumentos
set multiplo = true
where nome ilike 'Pressão%Bomba%';

-- Conferência
select p.name, i.grupo, i.nome, i.multiplo
from rdo_instrumentos i
join projects p on p.id = i.project_id
where i.multiplo or i.nome in ('RM')
order by p.name, i.nome;
