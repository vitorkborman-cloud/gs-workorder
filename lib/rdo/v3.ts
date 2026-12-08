import { supabase } from "@/lib/supabase";
import { parseNumero, formatNumero, agruparPorGrupo } from "@/lib/rdo/v2";

export { parseNumero, formatNumero, agruparPorGrupo };

// RDO v3: atividades (fixas, pontuais, não previstas), pendências, leituras com HMI,
// checklist de equipamentos e SHEQ. Dados em tabelas próprias (migration 0023).

export type TipoPonto = "instantanea" | "totalizador" | "estoque";

export type PontoLeitura = {
  id: string;
  project_id: string;
  origem_id: string | null;
  grupo: string;
  tag: string;
  nome: string;
  ponto: string | null;
  linha: string | null;
  unidade: string;
  tipo: TipoPonto;
  instrucao: string | null;
  tem_hmi: boolean;
  tag_telemetria: string | null;
  fator: number;
  somente_hmi: boolean;
  obs: string | null;
  ordem: number;
  ativo: boolean;
  vigente_desde: string;
};

export type Equipamento = {
  id: string;
  project_id: string;
  origem_id: string | null;
  tag: string | null;
  nome: string;
  tipo: string | null;
  linha: string | null;
  localizacao: string | null;
  verificacoes: string | null;
  estados: string[];
  sinal_telemetria: string | null;
  medicao_hint: string | null;
  ordem: number;
  ativo: boolean;
};

export type Tarefa = {
  id: string;
  project_id: string;
  tipo: "pontual" | "pendencia";
  titulo: string;
  descricao: string | null;
  data_prevista: string | null;
  status: "aberta" | "concluida" | "cancelada";
  responsavel: string | null;
  origem_rdo_id: string | null;
  concluida_rdo_id: string | null;
  concluida_em: string | null;
  obs_conclusao: string | null;
  created_at: string;
};

export type FotoAtiv = { storagePath: string; legenda: string; previewUrl?: string; uploading?: boolean; id?: string };

export type AtividadeV3 = {
  id: string;
  categoria: "fixa" | "pontual" | "nao_prevista";
  fixa_id: string | null;
  tarefa_id: string | null;
  titulo: string;
  realizado: boolean | null;
  obs: string;
  responsaveis: string[];
  fotos: FotoAtiv[];
  ordem: number;
  /** pontual: já passou da data prevista (ou não tem data) — exige resposta nesta visita */
  devida?: boolean;
  data_prevista?: string | null;
};

export type LeituraV3 = {
  id: string;
  ponto_id: string | null;
  grupo: string;
  tag: string;
  nome: string;
  ponto: string;
  linha: string;
  unidade: string;
  tipo: TipoPonto;
  instrucao: string;
  tem_hmi: boolean;
  somente_hmi: boolean;
  tag_telemetria: string;
  fator: number;
  valor: string;
  valor_hmi: string;
  nao_coletado: boolean;
  reposto: string;
  obs: string;
  ordem: number;
};

export type RespostaCheck = { rotulo: string; valor: "sim" | "nao" | "na" | null };

export type ChecklistV3 = {
  id: string;
  equipamento_id: string | null;
  tag: string;
  nome: string;
  tipo: string;
  linha: string;
  verificacoes: string;
  respostas: RespostaCheck[];
  obs: string;
  ordem: number;
};

export type PendenciaV3 = {
  id: string;
  titulo: string;
  descricao: string;
  nova: boolean;               // criada neste RDO
  origem_rdo_id: string | null;
  data_origem: string | null;
  resolvida: boolean;          // marcada como resolvida nesta visita
  obs_conclusao: string;
};

export type SheqV3 = {
  acesso_liberado: "sim" | "nao" | null;
  vazamentos: "sim" | "nao" | null;
  equipamentos_quebrados: "sim" | "nao" | null;
  wpi: "feito" | "nao" | "na" | null;
  lrma: "feito" | "nao" | "na" | null;
  obs: string;
};

export const SHEQ_VAZIO: SheqV3 = {
  acesso_liberado: null, vazamentos: null, equipamentos_quebrados: null, wpi: null, lrma: null, obs: "",
};

export const TIPOS_VISITA = [
  { v: "rotina", l: "Rotina" },
  { v: "amostragem", l: "Amostragem" },
  { v: "corretiva", l: "Corretiva" },
  { v: "emergencia", l: "Emergência" },
];

export function novoId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

// ── Leituras anteriores e cálculo do dia ────────────────────────────────────

export type AnteriorV3 = { valor: number; data: string };

export async function buscarAnterioresV3(projectId: string, data: string, excluirRdoId?: string): Promise<Record<string, AnteriorV3>> {
  const { data: rows } = await supabase
    .from("rdo_leituras")
    .select("rdo_id, ponto_id, valor, data")
    .eq("project_id", projectId)
    .lt("data", data)
    .not("valor", "is", null)
    .order("data", { ascending: false })
    .limit(3000);
  const out: Record<string, AnteriorV3> = {};
  for (const r of rows || []) {
    if (excluirRdoId && r.rdo_id === excluirRdoId) continue;
    if (r.ponto_id && !(r.ponto_id in out)) out[r.ponto_id] = { valor: Number(r.valor), data: r.data };
  }
  return out;
}

export type DiaV3 = { rotulo: string; valor: number; alerta?: string };

/** totalizador: leitura − anterior · estoque: anterior − atual + reposto (aumento sem reposto pede o reposto). */
export function calcularDiaV3(l: Pick<LeituraV3, "tipo" | "valor" | "reposto" | "nao_coletado">, anterior?: number | null): DiaV3 | null {
  const atual = parseNumero(l.valor);
  if (l.nao_coletado || atual === null || anterior === null || anterior === undefined) return null;
  if (l.tipo === "totalizador") {
    const v = atual - anterior;
    return v < 0
      ? { rotulo: "Volume do dia", valor: v, alerta: "Menor que a leitura anterior (mostrador virou ou foi trocado?)" }
      : { rotulo: "Volume do dia", valor: v };
  }
  if (l.tipo === "estoque") {
    const rep = parseNumero(l.reposto) ?? 0;
    const v = anterior - atual + rep;
    if (v < 0) return { rotulo: "Consumo", valor: v, alerta: "Nível subiu: informe o volume reposto, se houve reposição." };
    return { rotulo: "Consumo", valor: v };
  }
  return null;
}

// ── Carga ───────────────────────────────────────────────────────────────────

export type RdoV3Carga = {
  rdo: any;
  projectName: string;
  atividades: AtividadeV3[];
  leituras: LeituraV3[];
  checklist: ChecklistV3[];
  pendencias: PendenciaV3[];
  sheq: SheqV3;
  equipeCadastrada: string[];
  fixasCfg: { id: string; nome: string }[];
};

function s(v: any): string { return v === null || v === undefined ? "" : String(v); }
function numTxt(v: any): string { return v === null || v === undefined ? "" : String(v).replace(".", ","); }

export async function carregarRdoV3(projectId: string, rdoId: string): Promise<RdoV3Carga | null> {
  const { data: rdo } = await supabase.from("rdo_reports").select("*").eq("id", rdoId).single();
  if (!rdo) return null;
  const status = rdo.status || (rdo.draft ? "rascunho" : "finalizado");
  const congelado = status === "finalizado";
  const dataRdo: string = rdo.data || "";

  const [proj, pontos, equips, fixas, equipe, tarefas, ativs, leits, checks] = await Promise.all([
    supabase.from("projects").select("name").eq("id", projectId).single(),
    supabase.from("rdo_pontos_leitura").select("*").eq("project_id", projectId).order("ordem"),
    supabase.from("rdo_equipamentos").select("*").eq("project_id", projectId).order("ordem"),
    supabase.from("rdo_atividades_fixas").select("id, nome, ordem").eq("project_id", projectId).eq("ativo", true).order("ordem"),
    supabase.from("rdo_equipe").select("nome").eq("project_id", projectId).eq("ativo", true).order("nome"),
    supabase.from("rdo_tarefas").select("*").eq("project_id", projectId).order("created_at"),
    supabase.from("rdo_atividades").select("*").eq("rdo_id", rdoId).order("ordem"),
    supabase.from("rdo_leituras").select("*").eq("rdo_id", rdoId).order("ordem"),
    supabase.from("rdo_checklist").select("*").eq("rdo_id", rdoId).order("ordem"),
  ]);

  // ── Atividades ──
  const ativsDb: any[] = ativs.data || [];
  const porFixa = new Map(ativsDb.filter((a) => a.fixa_id).map((a) => [a.fixa_id, a]));
  const porTarefa = new Map(ativsDb.filter((a) => a.tarefa_id).map((a) => [a.tarefa_id, a]));
  const toAtiv = (a: any): AtividadeV3 => ({
    id: a.id, categoria: a.categoria, fixa_id: a.fixa_id, tarefa_id: a.tarefa_id, titulo: a.titulo,
    realizado: a.realizado, obs: s(a.obs), responsaveis: a.responsaveis || [], ordem: a.ordem || 0,
    fotos: (a.fotos || []).map((f: any, i: number) => ({
      id: `${f.storagePath}_${i}`, storagePath: f.storagePath, legenda: f.legenda || "",
      previewUrl: supabase.storage.from("rdo-photos").getPublicUrl(f.storagePath).data.publicUrl,
    })),
  });

  const atividades: AtividadeV3[] = [];
  let ord = 0;
  const fixasLista: any[] = fixas.data || [];
  for (const f of fixasLista) {
    const ex = porFixa.get(f.id);
    atividades.push(ex ? toAtiv(ex) : {
      id: novoId(), categoria: "fixa", fixa_id: f.id, tarefa_id: null, titulo: f.nome,
      realizado: null, obs: "", responsaveis: [], fotos: [], ordem: ++ord,
    });
  }
  // fixas que existem no RDO mas foram desativadas depois
  for (const a of ativsDb) if (a.categoria === "fixa" && !fixasLista.some((f) => f.id === a.fixa_id)) atividades.push(toAtiv(a));

  const tarefasDb: Tarefa[] = (tarefas.data || []) as Tarefa[];
  const pontuais = tarefasDb.filter((t) => t.tipo === "pontual" && (t.status === "aberta" || t.concluida_rdo_id === rdoId));
  for (const t of pontuais) {
    const ex = porTarefa.get(t.id);
    const devida = !t.data_prevista || t.data_prevista <= dataRdo;
    const base: AtividadeV3 = ex ? toAtiv(ex) : {
      id: novoId(), categoria: "pontual", fixa_id: null, tarefa_id: t.id, titulo: t.titulo,
      realizado: null, obs: "", responsaveis: [], fotos: [], ordem: ++ord,
    };
    atividades.push({ ...base, titulo: t.titulo, devida, data_prevista: t.data_prevista });
  }
  for (const a of ativsDb) if (a.categoria === "nao_prevista") atividades.push(toAtiv(a));

  // ── Leituras ──
  const leitDb: any[] = leits.data || [];
  const leitPorPonto = new Map(leitDb.filter((l) => l.ponto_id).map((l) => [l.ponto_id, l]));
  const toLeitura = (l: any, p?: PontoLeitura): LeituraV3 => ({
    id: l.id, ponto_id: l.ponto_id, grupo: l.grupo || p?.grupo || "Geral", tag: s(l.tag || p?.tag), nome: l.nome || p?.nome || "",
    ponto: s(p?.ponto), linha: s(p?.linha), unidade: s(l.unidade ?? p?.unidade), tipo: (l.tipo || p?.tipo || "instantanea") as TipoPonto,
    instrucao: s(p?.instrucao), tem_hmi: !!(l.tem_hmi ?? p?.tem_hmi), somente_hmi: !!(l.somente_hmi ?? p?.somente_hmi),
    tag_telemetria: s(l.tag_telemetria || p?.tag_telemetria), fator: Number(l.fator ?? p?.fator ?? 1),
    valor: numTxt(l.valor), valor_hmi: numTxt(l.valor_hmi), nao_coletado: !!l.nao_coletado, reposto: numTxt(l.reposto), obs: s(l.obs), ordem: l.ordem || 0,
  });
  const leituras: LeituraV3[] = [];
  const pontosDb: PontoLeitura[] = (pontos.data || []) as PontoLeitura[];
  const pontosPorId = new Map(pontosDb.map((p) => [p.id, p]));
  if (congelado) {
    for (const l of leitDb) leituras.push(toLeitura(l, l.ponto_id ? pontosPorId.get(l.ponto_id) : undefined));
  } else {
    for (const p of pontosDb) {
      const ativo = p.ativo && (!dataRdo || p.vigente_desde <= dataRdo);
      const ex = leitPorPonto.get(p.id);
      if (!ativo && !ex) continue;
      leituras.push(ex ? toLeitura(ex, p) : {
        id: novoId(), ponto_id: p.id, grupo: p.grupo, tag: p.tag, nome: p.nome, ponto: s(p.ponto), linha: s(p.linha), unidade: p.unidade,
        tipo: p.tipo, instrucao: s(p.instrucao), tem_hmi: p.tem_hmi, somente_hmi: p.somente_hmi, tag_telemetria: s(p.tag_telemetria),
        fator: Number(p.fator || 1), valor: "", valor_hmi: "", nao_coletado: false, reposto: "", obs: "", ordem: p.ordem,
      });
    }
    for (const l of leitDb) if (!l.ponto_id || !pontosPorId.has(l.ponto_id)) leituras.push(toLeitura(l));
  }

  // ── Checklist ──
  const chkDb: any[] = checks.data || [];
  const chkPorEq = new Map(chkDb.filter((c) => c.equipamento_id).map((c) => [c.equipamento_id, c]));
  const toCheck = (c: any, e?: Equipamento): ChecklistV3 => {
    const antigas: RespostaCheck[] = c?.respostas || [];
    const rotulos = e ? e.estados : antigas.map((r) => r.rotulo);
    return {
      id: c?.id || novoId(), equipamento_id: c?.equipamento_id ?? e?.id ?? null,
      tag: s(c?.tag ?? e?.tag), nome: c?.nome || e?.nome || "", tipo: s(c?.tipo ?? e?.tipo), linha: s(c?.linha ?? e?.linha),
      verificacoes: s(e?.verificacoes),
      respostas: rotulos.map((rot) => ({ rotulo: rot, valor: antigas.find((r) => r.rotulo === rot)?.valor ?? null })),
      obs: s(c?.obs), ordem: c?.ordem || e?.ordem || 0,
    };
  };
  const checklist: ChecklistV3[] = [];
  const equipsDb: Equipamento[] = (equips.data || []) as Equipamento[];
  const equipsPorId = new Map(equipsDb.map((e) => [e.id, e]));
  if (congelado) {
    for (const c of chkDb) checklist.push(toCheck(c, c.equipamento_id ? equipsPorId.get(c.equipamento_id) : undefined));
  } else {
    for (const e of equipsDb) {
      if (!e.ativo && !chkPorEq.has(e.id)) continue;
      checklist.push(toCheck(chkPorEq.get(e.id), e));
    }
    for (const c of chkDb) if (!c.equipamento_id || !equipsPorId.has(c.equipamento_id)) checklist.push(toCheck(c));
  }

  // ── Pendências ──
  const pendencias: PendenciaV3[] = tarefasDb
    .filter((t) => t.tipo === "pendencia" && (t.status === "aberta" || t.concluida_rdo_id === rdoId))
    .map((t) => ({
      id: t.id, titulo: t.titulo, descricao: s(t.descricao), nova: t.origem_rdo_id === rdoId, origem_rdo_id: t.origem_rdo_id,
      data_origem: t.created_at ? t.created_at.slice(0, 10) : null, resolvida: t.concluida_rdo_id === rdoId, obs_conclusao: s(t.obs_conclusao),
    }));

  const sheq: SheqV3 = { ...SHEQ_VAZIO, ...(rdo.sheq_v3 || {}) };
  sheq.obs = s(sheq.obs);

  return {
    rdo, projectName: proj.data?.name || "", atividades, leituras, checklist, pendencias, sheq,
    equipeCadastrada: (equipe.data || []).map((e: any) => e.nome),
    fixasCfg: fixasLista.map((f) => ({ id: f.id, nome: f.nome })),
  };
}

// ── Gravação ────────────────────────────────────────────────────────────────

export type RdoV3Estado = {
  rdoId: string;
  projectId: string;
  data: string;
  cabecalho: Record<string, any>;     // colunas de rdo_reports
  atividades: AtividadeV3[];
  leituras: LeituraV3[];
  checklist: ChecklistV3[];
  pendencias: PendenciaV3[];
  usuario: string;
};

async function apagarRestantes(tabela: string, rdoId: string, manter: string[]) {
  let q = supabase.from(tabela).delete().eq("rdo_id", rdoId);
  if (manter.length > 0) q = q.not("id", "in", `(${manter.join(",")})`);
  const { error } = await q;
  if (error) throw error;
}

export async function salvarRdoV3(e: RdoV3Estado): Promise<void> {
  const { rdoId, projectId, data } = e;

  const up = await supabase.from("rdo_reports").update(e.cabecalho).eq("id", rdoId);
  if (up.error) throw up.error;

  // ── pendências (tarefas do projeto) ──
  // novas deste RDO: cria/atualiza; removidas: apaga; resolvidas: marca concluída nesta visita
  const novas = e.pendencias.filter((p) => p.nova && p.titulo.trim());
  if (novas.length) {
    const r = await supabase.from("rdo_tarefas").upsert(
      novas.map((p) => ({
        id: p.id, project_id: projectId, tipo: "pendencia", titulo: p.titulo.trim(), descricao: p.descricao.trim() || null,
        origem_rdo_id: rdoId, created_by: e.usuario,
        status: p.resolvida ? "concluida" : "aberta",
        concluida_rdo_id: p.resolvida ? rdoId : null, concluida_em: p.resolvida ? data : null,
        obs_conclusao: p.resolvida ? p.obs_conclusao.trim() || null : null, updated_at: new Date().toISOString(),
      })),
      { onConflict: "id" }
    );
    if (r.error) throw r.error;
  }
  const idsNovas = novas.map((p) => p.id);
  {
    let q = supabase.from("rdo_tarefas").delete().eq("project_id", projectId).eq("tipo", "pendencia").eq("origem_rdo_id", rdoId).eq("status", "aberta");
    if (idsNovas.length) q = q.not("id", "in", `(${idsNovas.join(",")})`);
    const r = await q;
    if (r.error) throw r.error;
  }
  for (const p of e.pendencias.filter((x) => !x.nova)) {
    const r = await supabase.from("rdo_tarefas").update(
      p.resolvida
        ? { status: "concluida", concluida_rdo_id: rdoId, concluida_em: data, obs_conclusao: p.obs_conclusao.trim() || null, updated_at: new Date().toISOString() }
        : { status: "aberta", concluida_rdo_id: null, concluida_em: null, obs_conclusao: null, updated_at: new Date().toISOString() }
    ).eq("id", p.id);
    if (r.error) throw r.error;
  }

  // ── atividades ──
  const ativsSalvar = e.atividades.filter((a) => {
    if (a.categoria === "nao_prevista") return a.titulo.trim().length > 0;
    return a.realizado !== null || a.obs.trim() || a.fotos.length > 0 || a.responsaveis.length > 0;
  });
  if (ativsSalvar.length) {
    const r = await supabase.from("rdo_atividades").upsert(
      ativsSalvar.map((a, i) => ({
        id: a.id, rdo_id: rdoId, project_id: projectId, data, categoria: a.categoria, fixa_id: a.fixa_id, tarefa_id: a.tarefa_id,
        titulo: a.titulo.trim(), realizado: a.realizado, obs: a.obs.trim() || null, responsaveis: a.responsaveis,
        fotos: a.fotos.filter((f) => f.storagePath).slice(0, 3).map((f) => ({ storagePath: f.storagePath, legenda: f.legenda })), ordem: i + 1,
      })),
      { onConflict: "id" }
    );
    if (r.error) throw r.error;
  }
  await apagarRestantes("rdo_atividades", rdoId, ativsSalvar.map((a) => a.id));

  // pontual feita aqui -> tarefa concluída; desmarcada -> volta a aberta (se fui eu que concluí)
  for (const a of e.atividades.filter((x) => x.categoria === "pontual" && x.tarefa_id)) {
    const r = await supabase.from("rdo_tarefas").update(
      a.realizado === true
        ? { status: "concluida", concluida_rdo_id: rdoId, concluida_em: data, obs_conclusao: a.obs.trim() || null, updated_at: new Date().toISOString() }
        : { status: "aberta", concluida_rdo_id: null, concluida_em: null, obs_conclusao: null, updated_at: new Date().toISOString() }
    ).eq("id", a.tarefa_id!).or(`concluida_rdo_id.is.null,concluida_rdo_id.eq.${rdoId}`);
    if (r.error) throw r.error;
  }

  // ── leituras ──
  const temDado = (l: LeituraV3) => l.valor.trim() || l.valor_hmi.trim() || l.nao_coletado || l.reposto.trim() || l.obs.trim();
  const leitSalvar = e.leituras.filter(temDado);
  if (leitSalvar.length) {
    const r = await supabase.from("rdo_leituras").upsert(
      leitSalvar.map((l, i) => ({
        id: l.id, rdo_id: rdoId, project_id: projectId, data, ponto_id: l.ponto_id, grupo: l.grupo, tag: l.tag, nome: l.nome,
        unidade: l.unidade, tipo: l.tipo, tem_hmi: l.tem_hmi, somente_hmi: l.somente_hmi, tag_telemetria: l.tag_telemetria || null, fator: l.fator,
        valor: l.nao_coletado ? null : parseNumero(l.valor), valor_hmi: parseNumero(l.valor_hmi), nao_coletado: l.nao_coletado,
        reposto: parseNumero(l.reposto), obs: l.obs.trim() || null, ordem: i + 1,
      })),
      { onConflict: "id" }
    );
    if (r.error) throw r.error;
  }
  await apagarRestantes("rdo_leituras", rdoId, leitSalvar.map((l) => l.id));

  // ── checklist ──
  const chkSalvar = e.checklist.filter((c) => c.respostas.some((r) => r.valor !== null) || c.obs.trim());
  if (chkSalvar.length) {
    const r = await supabase.from("rdo_checklist").upsert(
      chkSalvar.map((c, i) => ({
        id: c.id, rdo_id: rdoId, project_id: projectId, data, equipamento_id: c.equipamento_id, tag: c.tag || null, nome: c.nome,
        tipo: c.tipo || null, linha: c.linha || null, respostas: c.respostas, obs: c.obs.trim() || null, ordem: i + 1,
      })),
      { onConflict: "id" }
    );
    if (r.error) throw r.error;
  }
  await apagarRestantes("rdo_checklist", rdoId, chkSalvar.map((c) => c.id));
}

// ── Pendências para finalizar ───────────────────────────────────────────────

export function respostaCompleta(c: ChecklistV3): boolean {
  return c.respostas.length === 0 || c.respostas.every((r) => r.valor !== null);
}

export function sheqCompleto(s: SheqV3): boolean {
  return s.acesso_liberado !== null && s.vazamentos !== null && s.equipamentos_quebrados !== null && s.wpi !== null && s.lrma !== null;
}
