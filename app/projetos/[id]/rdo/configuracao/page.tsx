"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import AdminShell from "@/components/layout/AdminShell";
import type { AtividadeFixaCfg, MembroEquipe } from "@/lib/rdo/v2";
import type { Equipamento, PontoLeitura, TipoPonto } from "@/lib/rdo/v3";

// Configuração do RDO por projeto: pontos de leitura (com HMI), equipamentos do
// checklist, atividades fixas e equipe. Cada alteração é gravada na hora
// (campos de texto, ao sair do campo).

const inp = "w-full text-sm border border-[#e2dde0] p-2 rounded-lg outline-none focus:ring-1 focus:ring-[#80b02d] bg-white";
const TIPO_LABEL: Record<TipoPonto, string> = { instantanea: "Instantânea", totalizador: "Totalizador", estoque: "Estoque (tanque)" };

function hojeLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default function RdoConfiguracaoPage() {
  const params = useParams();
  const router = useRouter();
  const projectId = params.id as string;

  const [projectName, setProjectName] = useState("");
  const [pontos, setPontos] = useState<PontoLeitura[]>([]);
  const [equips, setEquips] = useState<Equipamento[]>([]);
  const [fixas, setFixas] = useState<AtividadeFixaCfg[]>([]);
  const [equipe, setEquipe] = useState<MembroEquipe[]>([]);
  const [loading, setLoading] = useState(true);
  const [busca, setBusca] = useState("");

  const [novoPonto, setNovoPonto] = useState({ grupo: "", nome: "", unidade: "", tipo: "instantanea" as TipoPonto, tem_hmi: false, tag_telemetria: "" });
  const [novoEquip, setNovoEquip] = useState({ nome: "", tag: "", linha: "", estados: "" });
  const [novaFixa, setNovaFixa] = useState("");
  const [novoMembro, setNovoMembro] = useState("");

  useEffect(() => { carregar(); }, [projectId]);

  async function carregar() {
    const [{ data: proj }, { data: pt }, { data: eq }, { data: fx }, { data: em }] = await Promise.all([
      supabase.from("projects").select("name").eq("id", projectId).single(),
      supabase.from("rdo_pontos_leitura").select("*").eq("project_id", projectId).order("ordem").order("nome"),
      supabase.from("rdo_equipamentos").select("*").eq("project_id", projectId).order("ordem").order("nome"),
      supabase.from("rdo_atividades_fixas").select("*").eq("project_id", projectId).order("ordem").order("nome"),
      supabase.from("rdo_equipe").select("*").eq("project_id", projectId).order("nome"),
    ]);
    setProjectName(proj?.name || "");
    setPontos((pt || []) as PontoLeitura[]);
    setEquips((eq || []) as Equipamento[]);
    setFixas((fx || []) as AtividadeFixaCfg[]);
    setEquipe((em || []) as MembroEquipe[]);
    setLoading(false);
  }

  function erro(e: any) { alert("Erro ao salvar: " + (e?.message ?? String(e))); }

  // ── Pontos de leitura ──
  const editarPontoLocal = (id: string, patch: Partial<PontoLeitura>) => setPontos((p) => p.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  async function gravarPonto(id: string, patch: Partial<PontoLeitura>) {
    editarPontoLocal(id, patch);
    const { error } = await supabase.from("rdo_pontos_leitura").update(patch).eq("id", id);
    if (error) { erro(error); carregar(); }
  }
  async function adicionarPonto() {
    const nome = novoPonto.nome.trim();
    if (!nome) { alert("Informe o nome/tag do ponto."); return; }
    const ordem = pontos.reduce((m, p) => Math.max(m, p.ordem), 0) + 10;
    const { error } = await supabase.from("rdo_pontos_leitura").insert({
      project_id: projectId, grupo: novoPonto.grupo.trim() || "Geral", tag: nome, nome, unidade: novoPonto.unidade.trim(),
      tipo: novoPonto.tipo, tem_hmi: novoPonto.tem_hmi, tag_telemetria: novoPonto.tem_hmi ? novoPonto.tag_telemetria.trim() || null : null,
      ordem, vigente_desde: hojeLocal(),
    });
    if (error) { erro(error); return; }
    setNovoPonto({ ...novoPonto, nome: "", tag_telemetria: "" });
    carregar();
  }
  async function excluirPonto(p: PontoLeitura) {
    if (!confirm(`Excluir "${p.nome}"? Leituras já lançadas em RDOs continuam registradas. Para só parar de pedir, desative.`)) return;
    const { error } = await supabase.from("rdo_pontos_leitura").delete().eq("id", p.id);
    if (error) { erro(error); return; }
    carregar();
  }

  // ── Equipamentos do checklist ──
  const editarEquipLocal = (id: string, patch: Partial<Equipamento>) => setEquips((p) => p.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  async function gravarEquip(id: string, patch: Partial<Equipamento>) {
    editarEquipLocal(id, patch);
    const { error } = await supabase.from("rdo_equipamentos").update(patch).eq("id", id);
    if (error) { erro(error); carregar(); }
  }
  async function adicionarEquip() {
    const nome = novoEquip.nome.trim();
    if (!nome) { alert("Informe o nome do equipamento."); return; }
    const estados = novoEquip.estados.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 3);
    const ordem = equips.reduce((m, e) => Math.max(m, e.ordem), 0) + 10;
    const { error } = await supabase.from("rdo_equipamentos").insert({
      project_id: projectId, nome, tag: novoEquip.tag.trim() || null, linha: novoEquip.linha.trim() || null, estados: estados.length ? estados : ["Funcionando"], ordem,
    });
    if (error) { erro(error); return; }
    setNovoEquip({ nome: "", tag: "", linha: novoEquip.linha, estados: novoEquip.estados });
    carregar();
  }
  async function excluirEquip(e: Equipamento) {
    if (!confirm(`Excluir "${e.nome}" do checklist? Respostas já lançadas continuam registradas.`)) return;
    const { error } = await supabase.from("rdo_equipamentos").delete().eq("id", e.id);
    if (error) { erro(error); return; }
    carregar();
  }

  // ── Atividades fixas ──
  async function adicionarFixa() {
    const nome = novaFixa.trim();
    if (!nome) return;
    const ordem = fixas.reduce((m, f) => Math.max(m, f.ordem), 0) + 10;
    const { error } = await supabase.from("rdo_atividades_fixas").insert({ project_id: projectId, nome, ordem });
    if (error) { erro(error); return; }
    setNovaFixa("");
    carregar();
  }
  async function gravarFixa(id: string, patch: Partial<AtividadeFixaCfg>) {
    setFixas((p) => p.map((f) => (f.id === id ? { ...f, ...patch } : f)));
    const { error } = await supabase.from("rdo_atividades_fixas").update(patch).eq("id", id);
    if (error) { erro(error); carregar(); }
  }
  async function excluirFixa(f: AtividadeFixaCfg) {
    if (!confirm(`Excluir a atividade fixa "${f.nome}"? RDOs já preenchidos mantêm o registro.`)) return;
    const { error } = await supabase.from("rdo_atividades_fixas").delete().eq("id", f.id);
    if (error) { erro(error); return; }
    carregar();
  }

  // ── Equipe ──
  async function adicionarMembro() {
    const nome = novoMembro.trim();
    if (!nome) return;
    const { error } = await supabase.from("rdo_equipe").insert({ project_id: projectId, nome });
    if (error) { erro(error); return; }
    setNovoMembro("");
    carregar();
  }
  async function gravarMembro(id: string, patch: Partial<MembroEquipe>) {
    setEquipe((p) => p.map((m) => (m.id === id ? { ...m, ...patch } : m)));
    const { error } = await supabase.from("rdo_equipe").update(patch).eq("id", id);
    if (error) { erro(error); carregar(); }
  }
  async function excluirMembro(m: MembroEquipe) {
    if (!confirm(`Remover "${m.nome}" da equipe do projeto?`)) return;
    const { error } = await supabase.from("rdo_equipe").delete().eq("id", m.id);
    if (error) { erro(error); return; }
    carregar();
  }

  const pontosFiltrados = useMemo(() => {
    const b = busca.trim().toLowerCase();
    return b ? pontos.filter((p) => `${p.nome} ${p.grupo} ${p.ponto ?? ""} ${p.tag_telemetria ?? ""}`.toLowerCase().includes(b)) : pontos;
  }, [pontos, busca]);

  if (loading) return <AdminShell><p className="p-10 animate-pulse" style={{ color: "var(--muted-2)" }}>Carregando...</p></AdminShell>;

  return (
    <AdminShell>
      <div style={{ maxWidth: 1200, margin: "0 auto" }} className="space-y-8">
        <div className="gs-page-head">
          <div>
            <div className="gs-kicker">Configurar RDO</div>
            <h1>{projectName}</h1>
            <p>O que se lê, o que se confere e o que se faz em toda visita a este projeto.</p>
          </div>
          <button onClick={() => router.push(`/projetos/${projectId}`)} className="gs-btn">Voltar ao projeto</button>
        </div>

        {/* Pontos de leitura */}
        <Bloco
          titulo={`Pontos de leitura (${pontos.length})`}
          descricao="Instrumentos lidos em campo. Totalizador calcula o volume do dia; Estoque (tanque) calcula o consumo; marque HMI quando o valor também deve ser anotado na tela do sistema, para comparar instrumento × telemetria."
          acao={<input className={inp} style={{ width: 220 }} placeholder="Buscar ponto..." value={busca} onChange={(e) => setBusca(e.target.value)} />}
        >
          <div className="space-y-2">
            {pontosFiltrados.length === 0 && <p className="text-sm" style={{ color: "var(--muted-2)" }}>Nenhum ponto cadastrado.</p>}
            {pontosFiltrados.map((p) => (
              <div key={p.id} className={`grid grid-cols-2 xl:grid-cols-12 gap-2 items-start p-3 rounded-xl border border-[#efeaed] ${p.ativo ? "bg-white" : "bg-[#faf8f9] opacity-70"}`}>
                <div className="xl:col-span-2"><input className={inp} value={p.grupo} placeholder="Grupo" onChange={(e) => editarPontoLocal(p.id, { grupo: e.target.value })} onBlur={(e) => gravarPonto(p.id, { grupo: e.target.value.trim() || "Geral" })} /></div>
                <div className="xl:col-span-3"><input className={inp} value={p.nome} placeholder="Nome / tag" onChange={(e) => editarPontoLocal(p.id, { nome: e.target.value })} onBlur={(e) => e.target.value.trim() ? gravarPonto(p.id, { nome: e.target.value.trim(), tag: e.target.value.trim() }) : carregar()} />
                  {p.ponto && <p style={{ fontSize: 10.5, color: "var(--muted-2)", marginTop: 3 }}>{p.ponto}</p>}</div>
                <div className="xl:col-span-1"><input className={inp} value={p.unidade} placeholder="Un." onChange={(e) => editarPontoLocal(p.id, { unidade: e.target.value })} onBlur={(e) => gravarPonto(p.id, { unidade: e.target.value.trim() })} /></div>
                <div className="xl:col-span-2">
                  <select className={inp} value={p.tipo} onChange={(e) => gravarPonto(p.id, { tipo: e.target.value as TipoPonto })}>
                    {(Object.keys(TIPO_LABEL) as TipoPonto[]).map((t) => <option key={t} value={t}>{TIPO_LABEL[t]}</option>)}
                  </select>
                </div>
                <div className="xl:col-span-2">
                  <label className="flex items-center gap-1.5 text-xs text-[#6e6268] cursor-pointer mb-1">
                    <input type="checkbox" checked={p.tem_hmi} onChange={(e) => gravarPonto(p.id, { tem_hmi: e.target.checked })} /> Tem HMI
                  </label>
                  {(p.tem_hmi || p.somente_hmi) && <input className={inp} value={p.tag_telemetria || ""} placeholder="Tag no HMI" onChange={(e) => editarPontoLocal(p.id, { tag_telemetria: e.target.value })} onBlur={(e) => gravarPonto(p.id, { tag_telemetria: e.target.value.trim() || null })} />}
                </div>
                <div className="col-span-2 xl:col-span-2 flex items-center justify-end gap-2">
                  <label className="flex items-center gap-1 text-xs text-[#6e6268] cursor-pointer"><input type="checkbox" checked={p.ativo} onChange={(e) => gravarPonto(p.id, { ativo: e.target.checked })} /> Ativo</label>
                  <button onClick={() => excluirPonto(p)} className="px-1.5 py-1 text-red-500 hover:bg-red-50 rounded" aria-label="Excluir">✕</button>
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-2 xl:grid-cols-12 gap-2 items-start mt-4 p-3 rounded-xl bg-[#80b02d]/10 border border-[#80b02d]/30">
            <div className="xl:col-span-2"><input className={inp} placeholder="Grupo" value={novoPonto.grupo} onChange={(e) => setNovoPonto({ ...novoPonto, grupo: e.target.value })} /></div>
            <div className="xl:col-span-3"><input className={inp} placeholder="Nome / tag (ex.: PI-105)" value={novoPonto.nome} onChange={(e) => setNovoPonto({ ...novoPonto, nome: e.target.value })} /></div>
            <div className="xl:col-span-1"><input className={inp} placeholder="Un." value={novoPonto.unidade} onChange={(e) => setNovoPonto({ ...novoPonto, unidade: e.target.value })} /></div>
            <div className="xl:col-span-2">
              <select className={inp} value={novoPonto.tipo} onChange={(e) => setNovoPonto({ ...novoPonto, tipo: e.target.value as TipoPonto })}>
                {(Object.keys(TIPO_LABEL) as TipoPonto[]).map((t) => <option key={t} value={t}>{TIPO_LABEL[t]}</option>)}
              </select>
            </div>
            <div className="xl:col-span-2">
              <label className="flex items-center gap-1.5 text-xs text-[#6e6268] cursor-pointer mb-1"><input type="checkbox" checked={novoPonto.tem_hmi} onChange={(e) => setNovoPonto({ ...novoPonto, tem_hmi: e.target.checked })} /> Tem HMI</label>
              {novoPonto.tem_hmi && <input className={inp} placeholder="Tag no HMI" value={novoPonto.tag_telemetria} onChange={(e) => setNovoPonto({ ...novoPonto, tag_telemetria: e.target.value })} />}
            </div>
            <div className="col-span-2 xl:col-span-2 flex justify-end"><button onClick={adicionarPonto} className="gs-btn verde">+ Adicionar</button></div>
          </div>
        </Bloco>

        {/* Checklist de equipamentos */}
        <Bloco titulo={`Checklist de equipamentos (${equips.length})`} descricao="Cada item tem até 3 estados (ex.: Operando, Estanque), respondidos com Sim / Não / N/A em cada visita. Separe os estados por vírgula.">
          <div className="space-y-2">
            {equips.length === 0 && <p className="text-sm" style={{ color: "var(--muted-2)" }}>Nenhum equipamento cadastrado.</p>}
            {equips.map((e) => (
              <div key={e.id} className={`grid grid-cols-2 xl:grid-cols-12 gap-2 items-start p-3 rounded-xl border border-[#efeaed] ${e.ativo ? "bg-white" : "bg-[#faf8f9] opacity-70"}`}>
                <div className="xl:col-span-4"><input className={inp} value={e.nome} placeholder="Equipamento" onChange={(ev) => editarEquipLocal(e.id, { nome: ev.target.value })} onBlur={(ev) => ev.target.value.trim() ? gravarEquip(e.id, { nome: ev.target.value.trim() }) : carregar()} /></div>
                <div className="xl:col-span-2"><input className={inp} value={e.tag || ""} placeholder="Tag" onChange={(ev) => editarEquipLocal(e.id, { tag: ev.target.value })} onBlur={(ev) => gravarEquip(e.id, { tag: ev.target.value.trim() || null })} /></div>
                <div className="xl:col-span-2"><input className={inp} value={e.linha || ""} placeholder="Linha / sistema" onChange={(ev) => editarEquipLocal(e.id, { linha: ev.target.value })} onBlur={(ev) => gravarEquip(e.id, { linha: ev.target.value.trim() || null })} /></div>
                <div className="xl:col-span-3"><input className={inp} value={e.estados.join(", ")} placeholder="Estados (vírgula)"
                  onChange={(ev) => editarEquipLocal(e.id, { estados: ev.target.value.split(",").map((s) => s.trimStart()) })}
                  onBlur={(ev) => gravarEquip(e.id, { estados: ev.target.value.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 3) })} /></div>
                <div className="col-span-2 xl:col-span-1 flex items-center justify-end gap-2">
                  <label className="flex items-center gap-1 text-xs text-[#6e6268] cursor-pointer"><input type="checkbox" checked={e.ativo} onChange={(ev) => gravarEquip(e.id, { ativo: ev.target.checked })} /> Ativo</label>
                  <button onClick={() => excluirEquip(e)} className="px-1.5 py-1 text-red-500 hover:bg-red-50 rounded" aria-label="Excluir">✕</button>
                </div>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-2 xl:grid-cols-12 gap-2 items-start mt-4 p-3 rounded-xl bg-[#80b02d]/10 border border-[#80b02d]/30">
            <div className="xl:col-span-4"><input className={inp} placeholder="Equipamento" value={novoEquip.nome} onChange={(e) => setNovoEquip({ ...novoEquip, nome: e.target.value })} /></div>
            <div className="xl:col-span-2"><input className={inp} placeholder="Tag" value={novoEquip.tag} onChange={(e) => setNovoEquip({ ...novoEquip, tag: e.target.value })} /></div>
            <div className="xl:col-span-2"><input className={inp} placeholder="Linha / sistema" value={novoEquip.linha} onChange={(e) => setNovoEquip({ ...novoEquip, linha: e.target.value })} /></div>
            <div className="xl:col-span-3"><input className={inp} placeholder="Estados (ex.: Operando, Estanque)" value={novoEquip.estados} onChange={(e) => setNovoEquip({ ...novoEquip, estados: e.target.value })} /></div>
            <div className="col-span-2 xl:col-span-1 flex justify-end"><button onClick={adicionarEquip} className="gs-btn verde">+</button></div>
          </div>
        </Bloco>

        {/* Atividades fixas */}
        <Bloco titulo="Atividades fixas" descricao="Realizadas em TODAS as visitas (ex.: limpeza de sensores). Aparecem em cada RDO com Sim / Não.">
          <div className="space-y-2">
            {fixas.length === 0 && <p className="text-sm" style={{ color: "var(--muted-2)" }}>Nenhuma atividade fixa cadastrada.</p>}
            {fixas.map((f) => (
              <div key={f.id} className={`flex items-center gap-2 p-3 rounded-xl border border-[#efeaed] ${f.ativo ? "bg-white" : "bg-[#faf8f9] opacity-70"}`}>
                <input className={inp} value={f.nome} onChange={(e) => setFixas((p) => p.map((x) => (x.id === f.id ? { ...x, nome: e.target.value } : x)))} onBlur={(e) => e.target.value.trim() ? gravarFixa(f.id, { nome: e.target.value.trim() }) : carregar()} />
                <label className="flex items-center gap-1 text-xs text-[#6e6268] cursor-pointer shrink-0"><input type="checkbox" checked={f.ativo} onChange={(e) => gravarFixa(f.id, { ativo: e.target.checked })} /> Ativa</label>
                <button onClick={() => excluirFixa(f)} className="px-2 py-1 text-red-500 hover:bg-red-50 rounded" aria-label="Excluir">✕</button>
              </div>
            ))}
          </div>
          <div className="flex gap-2 mt-4">
            <input className={inp} placeholder="Nova atividade fixa" value={novaFixa} onChange={(e) => setNovaFixa(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") adicionarFixa(); }} />
            <button onClick={adicionarFixa} className="gs-btn verde shrink-0">+ Adicionar</button>
          </div>
        </Bloco>

        {/* Equipe */}
        <Bloco titulo="Equipe do projeto" descricao="Nomes que podem ser marcados como equipe em campo e como responsáveis pelas atividades.">
          <div className="flex flex-wrap gap-2">
            {equipe.length === 0 && <p className="text-sm" style={{ color: "var(--muted-2)" }}>Nenhum nome cadastrado.</p>}
            {equipe.map((m) => (
              <span key={m.id} className={`inline-flex items-center gap-1 pl-3 pr-1 py-1 rounded-full border text-sm ${m.ativo ? "bg-white border-[#e2dde0] text-[#381d2a]" : "bg-[#faf8f9] border-[#efeaed] text-gray-400 line-through"}`}>
                {m.nome}
                <button onClick={() => gravarMembro(m.id, { ativo: !m.ativo })} className="text-[11px] px-1.5 text-gray-400 hover:text-gray-700" title={m.ativo ? "Desativar" : "Reativar"}>{m.ativo ? "⏸" : "▶"}</button>
                <button onClick={() => excluirMembro(m)} className="text-red-500 hover:bg-red-50 rounded-full w-6 h-6" aria-label="Remover">✕</button>
              </span>
            ))}
          </div>
          <div className="flex gap-2 mt-4">
            <input className={inp} placeholder="Novo nome" value={novoMembro} onChange={(e) => setNovoMembro(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") adicionarMembro(); }} />
            <button onClick={adicionarMembro} className="gs-btn verde shrink-0">+ Adicionar</button>
          </div>
        </Bloco>
      </div>
    </AdminShell>
  );
}

function Bloco({ titulo, descricao, children, acao }: { titulo: string; descricao: string; children: React.ReactNode; acao?: React.ReactNode }) {
  return (
    <section className="gs-card" style={{ padding: 24 }}>
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h2 style={{ font: "800 18px var(--font-display)", color: "var(--vinho)" }}>{titulo}</h2>
          <p style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 6, maxWidth: 720 }}>{descricao}</p>
        </div>
        {acao}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}
