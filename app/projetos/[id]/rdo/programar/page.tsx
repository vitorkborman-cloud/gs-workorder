"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import AdminShell from "@/components/layout/AdminShell";
import { nomeDoUsuario } from "@/lib/usuario";
import type { Tarefa } from "@/lib/rdo/v3";

// Atividades pontuais (programadas antes das visitas) e pendências do projeto.
// As pontuais aparecem no RDO a partir da data prevista; a data pode ser mudada aqui
// a qualquer momento. As pendências nascem nos RDOs e podem ser resolvidas lá ou aqui.

const inp = "w-full text-sm border border-[#e2dde0] p-2.5 rounded-lg outline-none focus:ring-1 focus:ring-[#80b02d] bg-white";

function dataBr(d: string | null) {
  if (!d) return "sem data";
  const [y, m, dia] = d.split("-");
  return `${dia}/${m}/${y}`;
}

export default function ProgramarAtividadesPage() {
  const params = useParams();
  const router = useRouter();
  const projectId = params.id as string;

  const [projectName, setProjectName] = useState("");
  const [tarefas, setTarefas] = useState<Tarefa[]>([]);
  const [loading, setLoading] = useState(true);
  const [usuario, setUsuario] = useState("");
  const [novo, setNovo] = useState({ titulo: "", data: "", descricao: "" });
  const [novaPend, setNovaPend] = useState("");

  useEffect(() => { carregar(); }, [projectId]);

  async function carregar() {
    const [{ data: proj }, { data: t }, { data: u }] = await Promise.all([
      supabase.from("projects").select("name").eq("id", projectId).single(),
      supabase.from("rdo_tarefas").select("*").eq("project_id", projectId).order("data_prevista", { ascending: true, nullsFirst: false }).order("created_at"),
      supabase.auth.getUser(),
    ]);
    setProjectName(proj?.name || "");
    setTarefas((t || []) as Tarefa[]);
    setUsuario(nomeDoUsuario(u?.user));
    setLoading(false);
  }

  function erro(e: any) { alert("Erro ao salvar: " + (e?.message ?? String(e))); }

  async function criar(tipo: "pontual" | "pendencia", titulo: string, data: string, descricao: string) {
    const t = titulo.trim();
    if (!t) { alert("Informe o título."); return false; }
    const { error } = await supabase.from("rdo_tarefas").insert({
      project_id: projectId, tipo, titulo: t, descricao: descricao.trim() || null, data_prevista: data || null, created_by: usuario,
    });
    if (error) { erro(error); return false; }
    await carregar();
    return true;
  }

  async function atualizar(id: string, patch: Partial<Tarefa>) {
    setTarefas((p) => p.map((x) => (x.id === id ? { ...x, ...patch } : x)));
    const { error } = await supabase.from("rdo_tarefas").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id);
    if (error) { erro(error); carregar(); }
  }

  async function concluir(t: Tarefa) {
    const hoje = new Date().toISOString().slice(0, 10);
    await atualizar(t.id, { status: "concluida", concluida_em: hoje });
  }

  async function excluir(t: Tarefa) {
    if (!confirm(`Cancelar "${t.titulo}"? Ela deixa de aparecer nos RDOs.`)) return;
    await atualizar(t.id, { status: "cancelada" });
  }

  if (loading) return <AdminShell><p className="p-10 animate-pulse" style={{ color: "var(--muted-2)" }}>Carregando...</p></AdminShell>;

  const hoje = new Date().toISOString().slice(0, 10);
  const pontuaisAbertas = tarefas.filter((t) => t.tipo === "pontual" && t.status === "aberta");
  const pendAbertas = tarefas.filter((t) => t.tipo === "pendencia" && t.status === "aberta");
  const historico = tarefas.filter((t) => t.status !== "aberta").sort((a, b) => (b.concluida_em || b.created_at).localeCompare(a.concluida_em || a.created_at));

  return (
    <AdminShell>
      <div style={{ maxWidth: 980, margin: "0 auto" }} className="space-y-8">
        <div className="gs-page-head">
          <div>
            <div className="gs-kicker">Programar atividades</div>
            <h1>{projectName}</h1>
            <p>Atividades pontuais para as próximas visitas e pendências em aberto.</p>
          </div>
          <button onClick={() => router.push(`/projetos/${projectId}`)} className="gs-btn">Voltar ao projeto</button>
        </div>

        {/* Pontuais */}
        <section className="gs-card" style={{ padding: 24 }}>
          <h2 style={{ font: "800 18px var(--font-display)", color: "var(--vinho)" }}>Atividades pontuais ({pontuaisAbertas.length})</h2>
          <p style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 6 }}>Ex.: amostragem, troca de peça. Aparecem no RDO a partir da data prevista; sem data, aparecem em toda visita até serem feitas.</p>

          <div className="space-y-2 mt-4">
            {pontuaisAbertas.length === 0 && <p className="text-sm" style={{ color: "var(--muted-2)" }}>Nenhuma atividade pontual programada.</p>}
            {pontuaisAbertas.map((t) => (
              <div key={t.id} className="flex items-center gap-3 p-3 rounded-xl border border-[#efeaed] bg-white flex-wrap">
                <div style={{ flex: 1, minWidth: 200 }}>
                  <p style={{ font: "700 14px var(--font-display)", color: "var(--vinho)" }}>{t.titulo}</p>
                  {t.descricao && <p style={{ fontSize: 12, color: "var(--muted)", marginTop: 2 }}>{t.descricao}</p>}
                </div>
                {t.data_prevista && t.data_prevista < hoje && <span className="gs-chip aviso">Atrasada</span>}
                <input type="date" value={t.data_prevista || ""} onChange={(e) => atualizar(t.id, { data_prevista: e.target.value || null })} className={inp} style={{ width: 160 }} title={`Prevista: ${dataBr(t.data_prevista)}`} />
                <button onClick={() => concluir(t)} className="gs-btn" style={{ padding: "8px 12px", fontSize: 12 }}>Marcar feita</button>
                <button onClick={() => excluir(t)} className="px-2 py-1 text-red-500 hover:bg-red-50 rounded" aria-label="Cancelar">✕</button>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-2 mt-4 p-3 rounded-xl bg-[#80b02d]/10 border border-[#80b02d]/30">
            <div className="md:col-span-5"><input className={inp} placeholder="Atividade (ex.: Amostragem de água)" value={novo.titulo} onChange={(e) => setNovo({ ...novo, titulo: e.target.value })} /></div>
            <div className="md:col-span-3"><input type="date" className={inp} value={novo.data} onChange={(e) => setNovo({ ...novo, data: e.target.value })} /></div>
            <div className="md:col-span-3"><input className={inp} placeholder="Detalhe (opcional)" value={novo.descricao} onChange={(e) => setNovo({ ...novo, descricao: e.target.value })} /></div>
            <div className="md:col-span-1 flex justify-end"><button onClick={async () => { if (await criar("pontual", novo.titulo, novo.data, novo.descricao)) setNovo({ titulo: "", data: "", descricao: "" }); }} className="gs-btn verde">+</button></div>
          </div>
        </section>

        {/* Pendências */}
        <section className="gs-card" style={{ padding: 24 }}>
          <h2 style={{ font: "800 18px var(--font-display)", color: "var(--vinho)" }}>Pendências em aberto ({pendAbertas.length})</h2>
          <p style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 6 }}>Criadas nos RDOs para as próximas visitas. O técnico marca como resolvida no RDO; você também pode fechar aqui.</p>
          <div className="space-y-2 mt-4">
            {pendAbertas.length === 0 && <p className="text-sm" style={{ color: "var(--muted-2)" }}>Nenhuma pendência em aberto.</p>}
            {pendAbertas.map((t) => (
              <div key={t.id} className="flex items-center gap-3 p-3 rounded-xl border border-[#efeaed] bg-white flex-wrap">
                <div style={{ flex: 1, minWidth: 200 }}>
                  <p style={{ font: "700 14px var(--font-display)", color: "var(--vinho)" }}>{t.titulo}</p>
                  <p style={{ fontSize: 12, color: "var(--muted)", marginTop: 2 }}>Desde {dataBr(t.created_at.slice(0, 10))}{t.descricao ? ` · ${t.descricao}` : ""}</p>
                </div>
                <button onClick={() => concluir(t)} className="gs-btn" style={{ padding: "8px 12px", fontSize: 12 }}>Marcar resolvida</button>
                <button onClick={() => excluir(t)} className="px-2 py-1 text-red-500 hover:bg-red-50 rounded" aria-label="Cancelar">✕</button>
              </div>
            ))}
          </div>
          <div className="flex gap-2 mt-4">
            <input className={inp} placeholder="Nova pendência" value={novaPend} onChange={(e) => setNovaPend(e.target.value)} onKeyDown={async (e) => { if (e.key === "Enter" && (await criar("pendencia", novaPend, "", ""))) setNovaPend(""); }} />
            <button onClick={async () => { if (await criar("pendencia", novaPend, "", "")) setNovaPend(""); }} className="gs-btn verde shrink-0">+ Adicionar</button>
          </div>
        </section>

        {/* Histórico */}
        {historico.length > 0 && (
          <details className="gs-card" style={{ padding: 24 }}>
            <summary className="cursor-pointer" style={{ font: "800 16px var(--font-display)", color: "var(--vinho)" }}>Histórico ({historico.length})</summary>
            <div className="space-y-2 mt-4">
              {historico.map((t) => (
                <div key={t.id} className="flex items-center gap-3 p-3 rounded-xl border border-[#efeaed] bg-[#faf8f9] flex-wrap">
                  <span className={`gs-chip ${t.status === "concluida" ? "ok" : ""}`}>{t.status === "concluida" ? "Concluída" : "Cancelada"}</span>
                  <span className="gs-chip">{t.tipo === "pontual" ? "Pontual" : "Pendência"}</span>
                  <p style={{ flex: 1, minWidth: 180, fontSize: 13.5, fontWeight: 600 }}>{t.titulo}</p>
                  <span style={{ fontSize: 12, color: "var(--muted)" }}>{t.concluida_em ? dataBr(t.concluida_em) : ""}</span>
                  <button onClick={() => atualizar(t.id, { status: "aberta", concluida_em: null })} className="text-xs font-bold text-[#6e6268] hover:underline">Reabrir</button>
                </div>
              ))}
            </div>
          </details>
        )}
      </div>
    </AdminShell>
  );
}
