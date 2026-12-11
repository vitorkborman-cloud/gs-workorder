-- Bloqueia leitura e escrita anônimas (chave anon, sem login) nas tabelas do app.
--
-- Diagnóstico (11/12/2026): com só a NEXT_PUBLIC_SUPABASE_ANON_KEY — que vai no
-- JavaScript do navegador — a API REST devolvia, sem login, todas as linhas de
-- rdo_reports, soil_descriptions, water_samplings, activities, projects,
-- work_orders e push_subscriptions. Essas tabelas foram criadas pelo painel (fora
-- das migrações) e ficaram sem RLS ou com política aberta.
--
-- Quem é afetado: ninguém do app. Todas as telas exigem sessão (proxy.ts manda
-- para /login), então as consultas do navegador já vão como "authenticated"; as
-- Edge Functions (check-alarms, pipeline-watchdog, test-push) usam a
-- service_role, que ignora RLS; o pg_cron roda como postgres.
--
-- Padrão de acesso: o mesmo das migrações 0005/0013/0019/0023 — app interno
-- single-tenant, qualquer usuário logado lê e escreve tudo. Exceções por usuário:
-- push_subscriptions e notification_preferences (cada um só vê as suas).
--
-- IMPORTANTE: "authenticated" só é uma barreira se ninguém puder se cadastrar
-- sozinho. Desligue o cadastro aberto no painel do Supabase:
-- Authentication → Sign In / Providers → "Allow new users to sign up" = off.
-- (Hoje está ligado e com confirmação automática de e-mail.)

-- 1) Tira da role anon qualquer privilégio de tabela no schema public, inclusive
--    nas tabelas que forem criadas daqui pra frente. Sem GRANT, nem uma política
--    aberta por engano expõe dados a quem não está logado.
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;

-- 2) Liga RLS e troca políticas abertas por "authenticated_full_access".
do $$
declare
  t text;
  pol record;
  tabelas text[] := array[
    'projects', 'soil_descriptions', 'rdo_reports', 'work_orders', 'activities',
    'water_samplings', 'preventive_maintenances', 'project_documents'
  ];
begin
  foreach t in array tabelas loop
    if to_regclass('public.' || t) is null then
      continue;  -- tabela não existe neste banco
    end if;

    execute format('alter table public.%I enable row level security', t);

    -- remove políticas que liberam para anon ou public sem condição
    for pol in
      select policyname from pg_policies
      where schemaname = 'public' and tablename = t
        and (roles && array['anon', 'public']::name[])
        and coalesce(qual, 'true') = 'true'
    loop
      execute format('drop policy %I on public.%I', pol.policyname, t);
    end loop;

    execute format('drop policy if exists "authenticated_full_access" on public.%I', t);
    execute format(
      'create policy "authenticated_full_access" on public.%I for all to authenticated using (true) with check (true)',
      t);
  end loop;
end $$;

-- 3) push_subscriptions: cada usuário só vê e altera as próprias inscrições.
--    (As Edge Functions de alarme leem todas com a service_role.)
do $$
declare pol record;
begin
  if to_regclass('public.push_subscriptions') is null then return; end if;
  alter table public.push_subscriptions enable row level security;
  for pol in select policyname from pg_policies
             where schemaname = 'public' and tablename = 'push_subscriptions'
  loop
    execute format('drop policy %I on public.push_subscriptions', pol.policyname);
  end loop;
  create policy "usuario_gerencia_proprias_subscriptions"
    on public.push_subscriptions for all to authenticated
    using (user_id = auth.uid())
    with check (user_id = auth.uid());
end $$;

-- 4) notification_preferences: a política existente vale para "public" mas exige
--    auth.uid() = user_id, então anon não vê nada; só garante que RLS está ligado.
do $$
begin
  if to_regclass('public.notification_preferences') is not null then
    alter table public.notification_preferences enable row level security;
  end if;
end $$;
