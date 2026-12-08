-- RDO v3: atividades (fixas, pontuais, não previstas), pendências, leituras com HMI,
-- checklist de equipamentos e SHEQ — tudo em tabelas próprias (uma linha por leitura,
-- por item de checklist, por atividade), para alimentar relatórios e análises por período.
--
-- Aditiva: RDOs v1 e v2 continuam exatamente como estão. Só os RDOs criados como 'v3'
-- usam estas tabelas. Aplicar manualmente no SQL Editor do Supabase; depois rodar
-- scripts/rdo3_importar_planilha.sql.

-- ── Cadastro por projeto ────────────────────────────────────────────────────

-- Pontos de leitura (manômetros, vacuômetros, hidrômetros, rotâmetros, tanques, etc.).
--   instantanea -> valor direto
--   totalizador -> hidrômetro/contador: volume do dia = leitura − anterior
--   estoque     -> tanque/IBC: consumo = anterior − atual + reposto
-- tem_hmi: além da leitura de campo, o técnico anota o valor mostrado no HMI
--          (tag_telemetria), para comparar instrumento × telemetria. fator converte
--          a unidade da telemetria para a de campo (ex.: L -> m³ = 0,001).
-- somente_hmi: não há instrumento local; só existe a leitura do HMI.
create table if not exists rdo_pontos_leitura (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  origem_id text,
  grupo text not null default 'Geral',
  tag text not null default '',
  nome text not null,
  ponto text,
  linha text,
  unidade text not null default '',
  tipo text not null default 'instantanea'
    check (tipo in ('instantanea', 'totalizador', 'estoque')),
  instrucao text,
  tem_hmi boolean not null default false,
  tag_telemetria text,
  fator numeric not null default 1,
  somente_hmi boolean not null default false,
  obs text,
  ordem int not null default 0,
  ativo boolean not null default true,
  vigente_desde date not null default current_date,
  created_at timestamptz not null default now(),
  unique (project_id, origem_id)
);
create index if not exists idx_rdo_pontos_project on rdo_pontos_leitura (project_id, ordem);

-- Equipamentos e instrumentos do checklist (estado e funcionamento).
-- estados: até 3 rótulos, cada um respondido com Sim / Não / N/A.
create table if not exists rdo_equipamentos (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  origem_id text,
  tag text,
  nome text not null,
  tipo text,
  linha text,
  localizacao text,
  verificacoes text,
  estados text[] not null default '{}',
  sinal_telemetria text,
  medicao_hint text,
  ordem int not null default 0,
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  unique (project_id, origem_id)
);
create index if not exists idx_rdo_equipamentos_project on rdo_equipamentos (project_id, ordem);

-- Tarefas do projeto: atividades pontuais (programadas antes da visita) e pendências
-- para as próximas visitas. Ficam abertas até serem concluídas em algum RDO.
create table if not exists rdo_tarefas (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  tipo text not null check (tipo in ('pontual', 'pendencia')),
  titulo text not null,
  descricao text,
  data_prevista date,
  status text not null default 'aberta' check (status in ('aberta', 'concluida', 'cancelada')),
  responsavel text,
  origem_rdo_id uuid references rdo_reports(id) on delete set null,
  concluida_rdo_id uuid references rdo_reports(id) on delete set null,
  concluida_em date,
  obs_conclusao text,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_rdo_tarefas_project on rdo_tarefas (project_id, status, data_prevista);

-- ── Dados de cada RDO ───────────────────────────────────────────────────────

alter table rdo_reports drop constraint if exists rdo_reports_formato_check;
alter table rdo_reports
  add constraint rdo_reports_formato_check check (formato in ('v1', 'v2', 'v3'));

alter table rdo_reports
  -- tipo da visita: rotina, amostragem, corretiva, emergencia
  add column if not exists tipo_visita text,
  -- {acesso_liberado, vazamentos, equipamentos_quebrados: 'sim'|'nao'; wpi, lrma: 'feito'|'nao'|'na'; obs}
  add column if not exists sheq_v3 jsonb not null default '{}'::jsonb,
  -- {storagePath, legenda}: foto da unidade ao fim da visita (opcional)
  add column if not exists foto_unidade jsonb;
-- (chegada/saída usam as colunas já existentes `inicio` e `fim`; observações usam `comentarios`.)

create table if not exists rdo_atividades (
  id uuid primary key default gen_random_uuid(),
  rdo_id uuid not null references rdo_reports(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  data date,
  categoria text not null check (categoria in ('fixa', 'pontual', 'nao_prevista')),
  fixa_id uuid references rdo_atividades_fixas(id) on delete set null,
  tarefa_id uuid references rdo_tarefas(id) on delete set null,
  titulo text not null,
  realizado boolean,            -- null = ainda sem resposta
  obs text,
  responsaveis text[] not null default '{}',
  fotos jsonb not null default '[]'::jsonb check (jsonb_array_length(fotos) <= 3),
  ordem int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists idx_rdo_atividades_rdo on rdo_atividades (rdo_id, ordem);
create index if not exists idx_rdo_atividades_project on rdo_atividades (project_id, data);

create table if not exists rdo_leituras (
  id uuid primary key default gen_random_uuid(),
  rdo_id uuid not null references rdo_reports(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  data date,
  ponto_id uuid references rdo_pontos_leitura(id) on delete set null,
  -- snapshot do cadastro no momento do preenchimento
  grupo text,
  tag text,
  nome text not null,
  unidade text,
  tipo text,
  tem_hmi boolean not null default false,
  somente_hmi boolean not null default false,
  tag_telemetria text,
  fator numeric,
  valor numeric,                -- leitura no instrumento (null = não coletado)
  valor_hmi numeric,            -- leitura no HMI, quando houver
  nao_coletado boolean not null default false,
  reposto numeric,              -- volume reposto no tanque (só tipo estoque)
  obs text,
  ordem int not null default 0,
  unique (rdo_id, ponto_id)
);
create index if not exists idx_rdo_leituras_rdo on rdo_leituras (rdo_id, ordem);
create index if not exists idx_rdo_leituras_serie on rdo_leituras (project_id, ponto_id, data);

create table if not exists rdo_checklist (
  id uuid primary key default gen_random_uuid(),
  rdo_id uuid not null references rdo_reports(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  data date,
  equipamento_id uuid references rdo_equipamentos(id) on delete set null,
  tag text,
  nome text not null,
  tipo text,
  linha text,
  -- [{rotulo: 'Operando', valor: 'sim' | 'nao' | 'na' | null}]
  respostas jsonb not null default '[]'::jsonb,
  obs text,
  ordem int not null default 0,
  unique (rdo_id, equipamento_id)
);
create index if not exists idx_rdo_checklist_rdo on rdo_checklist (rdo_id, ordem);

-- ── Acesso (mesmo padrão do restante do app) ────────────────────────────────

alter table rdo_pontos_leitura enable row level security;
alter table rdo_equipamentos enable row level security;
alter table rdo_tarefas enable row level security;
alter table rdo_atividades enable row level security;
alter table rdo_leituras enable row level security;
alter table rdo_checklist enable row level security;

do $$
declare t text;
begin
  foreach t in array array['rdo_pontos_leitura', 'rdo_equipamentos', 'rdo_tarefas', 'rdo_atividades', 'rdo_leituras', 'rdo_checklist']
  loop
    execute format('drop policy if exists "authenticated_full_access" on %I', t);
    execute format('create policy "authenticated_full_access" on %I for all to authenticated using (true) with check (true)', t);
  end loop;
end $$;
