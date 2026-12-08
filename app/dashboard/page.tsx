"use client";

import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  Legend
} from "recharts";

import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";
import { useRouter } from "next/navigation";
import { isMobileDevice } from "../../lib/isMobile";
import { statusEhConcluido } from "../../lib/rdo/v2";

import AdminShell from "../../components/layout/AdminShell";
import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
} from "../../components/ui/dialog";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";

// ================= ÍCONES =================
const Icons = {
  Plus: () => <svg width="16" height="16" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.4" d="M12 4v16m8-8H4" /></svg>,
  Trash: () => <svg width="15" height="15" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>,
  Arrow: () => <svg width="16" height="16" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M9 5l7 7-7 7" /></svg>,
};

type Dev = { project_id: string; name: string; status: string | null; last_reading: any };
type InfoProj = { pendentes: number; rascunhos: number; programados: number; ultimo: string | null };

function fmtData(d: string | null) {
  if (!d) return "—";
  const [y, m, day] = d.split("-");
  return `${day}/${m}/${y}`;
}

export default function DashboardPage() {
  const router = useRouter();

  const [projects, setProjects] = useState<any[]>([]);
  const [name, setName] = useState("");
  const [open, setOpen] = useState(false);

  const [totalProjects, setTotalProjects] = useState(0);
  const [totalActivities, setTotalActivities] = useState(0);
  const [doneActivities, setDoneActivities] = useState(0);
  const [devices, setDevices] = useState<Dev[]>([]);
  const [info, setInfo] = useState<Record<string, InfoProj>>({});
  const [curveData, setCurveData] = useState<{ name: string; criadas: number; concluidas: number }[]>([]);

  useEffect(() => {
    if (isMobileDevice()) {
      router.replace("/mobile");
      return;
    }
    load();
  }, []);

  async function load() {
    // 1. Projetos
    const { data: p } = await supabase.from("projects").select("id, name");

    const sortedProjects = (p || []).sort((a, b) =>
      a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" })
    );
    setProjects(sortedProjects);
    setTotalProjects(sortedProjects.length);

    const projectIds = sortedProjects.map((x) => x.id);
    if (projectIds.length === 0) return;

    // 2. RDOs dos projetos (Work Order foi desativado — atividades agora
    // vivem dentro de cada RDO, em vez de uma tabela própria com created_at
    // individual). Cada atividade é atribuída à data do RDO em que foi
    // reportada.
    const { data: rdos } = await supabase
      .from("rdo_reports")
      .select("project_id, data, status, atividades")
      .in("project_id", projectIds);

    const mapa: Record<string, InfoProj> = {};
    (rdos || []).forEach((r: any) => {
      const m = (mapa[r.project_id] ||= { pendentes: 0, rascunhos: 0, programados: 0, ultimo: null });
      if (r.status === "rascunho") { m.pendentes++; m.rascunhos++; }
      else if (r.status === "programado") { m.pendentes++; m.programados++; }
      else if (r.data && (!m.ultimo || r.data > m.ultimo)) m.ultimo = r.data;
    });
    setInfo(mapa);

    const { data: dev } = await supabase.from("telemetry_devices").select("project_id, name, status, last_reading");
    setDevices((dev || []) as Dev[]);

    const activities: { created_at: string; status: string }[] = [];
    (rdos || []).forEach((r: any) => {
      const ativs = Array.isArray(r.atividades) ? r.atividades : [];
      ativs.forEach((a: any) => {
        if (r.data) activities.push({ created_at: r.data, status: a?.status || "" });
      });
    });

    setTotalActivities(activities.length);
    // "Não concluído" (RDO simplificado) também contém "conclu" — não conta.
    setDoneActivities(activities.filter((x) => statusEhConcluido(x.status)).length);
    setCurveData(buildCurveData(activities));
  }

  function getWeekKey(dateStr: string): string {
    const date = new Date(dateStr);
    const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    const day = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - day);
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
    return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
  }

  function weekLabel(key: string): string {
    // key = "2025-W03" → pega a segunda-feira da semana
    const [year, w] = key.split("-W");
    const jan4 = new Date(Date.UTC(Number(year), 0, 4));
    const weekStart = new Date(jan4);
    weekStart.setUTCDate(jan4.getUTCDate() - (jan4.getUTCDay() || 7) + 1 + (Number(w) - 1) * 7);
    return weekStart.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "UTC" });
  }

  function buildCurveData(activities: any[]) {
    const createdByWeek: Record<string, number> = {};
    const completedByWeek: Record<string, number> = {};

    activities.forEach((a) => {
      if (!a.created_at) return;
      const wk = getWeekKey(a.created_at);
      createdByWeek[wk] = (createdByWeek[wk] || 0) + 1;
      if (statusEhConcluido(a.status)) {
        completedByWeek[wk] = (completedByWeek[wk] || 0) + 1;
      }
    });

    const allWeeks = [...new Set([...Object.keys(createdByWeek), ...Object.keys(completedByWeek)])].sort();

    let cumCreated = 0;
    let cumCompleted = 0;

    const points = [{ name: "Início", criadas: 0, concluidas: 0 }];

    allWeeks.forEach((wk) => {
      cumCreated += createdByWeek[wk] || 0;
      cumCompleted += completedByWeek[wk] || 0;
      points.push({ name: weekLabel(wk), criadas: cumCreated, concluidas: cumCompleted });
    });

    return points;
  }

  async function createProject() {
    if (!name) return;
    await supabase.from("projects").insert({ name });
    setName("");
    setOpen(false);
    load();
  }

  async function deleteProject(id: string, name: string) {
    const ok = confirm(`Excluir o projeto "${name}" permanentemente?`);
    if (!ok) return;
    await supabase.from("projects").delete().eq("id", id);
    load();
  }

  const progress = totalActivities === 0 ? 0 : Math.round((doneActivities / totalActivities) * 100);
  const online = devices.filter((d) => d.status === "online").length;
  const offline = devices.filter((d) => d.status === "offline").length;
  const alarmes = devices.reduce((n, d) => n + (Number(d.last_reading?.number_active_alarms) || 0), 0);
  const pendentes = Object.values(info).reduce((n, i) => n + i.pendentes, 0);
  const rascunhos = Object.values(info).reduce((n, i) => n + i.rascunhos, 0);
  const programados = Object.values(info).reduce((n, i) => n + i.programados, 0);

  function statusTelemetria(projectId: string) {
    const d = devices.filter((x) => x.project_id === projectId);
    if (d.length === 0) return { txt: "Sem equipamento", cls: "" };
    const alarm = d.reduce((n, x) => n + (Number(x.last_reading?.number_active_alarms) || 0), 0);
    if (d.some((x) => x.status === "offline")) return { txt: "Offline", cls: "perigo" };
    if (alarm > 0) return { txt: `${alarm} alarme${alarm > 1 ? "s" : ""}`, cls: "perigo" };
    if (d.every((x) => x.status === "online")) return { txt: "Online", cls: "ok" };
    return { txt: "Sem dados", cls: "" };
  }

  return (
    <AdminShell>
      <div style={{ maxWidth: 1240, margin: "0 auto" }}>

        {/* CABEÇALHO */}
        <div className="gs-page-head">
          <div>
            <div className="gs-kicker">Visão geral</div>
            <h1>Projetos em operação</h1>
            <p>Acompanhe equipamentos, relatórios diários e o andamento do portfólio.</p>
          </div>

          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <button className="gs-btn primary"><Icons.Plus /> Novo projeto</button>
            </DialogTrigger>

            <DialogContent className="rounded-3xl border-0 shadow-2xl sm:max-w-md p-8">
              <DialogHeader>
                <DialogTitle className="text-2xl font-extrabold text-[#381d2a]">Criar novo projeto</DialogTitle>
              </DialogHeader>
              <div className="space-y-3 my-4">
                <Label className="gs-kicker">Nome do projeto</Label>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex: 40xxx, Nome do cliente"
                  className="h-12 border-[#e2dde0] focus:border-[#80b02d] focus:ring-[#80b02d] rounded-xl bg-[#faf8f9]"
                />
              </div>
              <DialogFooter>
                <button onClick={createProject} className="gs-btn primary w-full" style={{ height: 48 }}>
                  Confirmar e criar
                </button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>

        {/* INDICADORES */}
        <div className="gs-kpis">
          <div className="gs-kpi destaque">
            <span>Projetos</span>
            <strong>{totalProjects}</strong>
            <small>{totalActivities} atividades registradas nos RDOs</small>
          </div>
          <div className={`gs-kpi ${devices.length && online === devices.length ? "tranquilo" : offline ? "perigo" : ""}`}>
            <span>Equipamentos online</span>
            <strong>{online}<i>/{devices.length}</i></strong>
            <small>{offline ? `${offline} offline` : devices.length ? "Telemetria em dia" : "Sem equipamentos"}</small>
          </div>
          <div className={`gs-kpi ${alarmes > 0 ? "perigo" : "tranquilo"}`}>
            <span>Alarmes ativos</span>
            <strong>{alarmes}</strong>
            <small>{alarmes ? "Verifique a telemetria dos projetos" : "Nenhum alarme no momento"}</small>
          </div>
          <div className="gs-kpi">
            <span>RDOs pendentes</span>
            <strong>{pendentes}</strong>
            <small>{rascunhos} em preenchimento · {programados} programados</small>
          </div>
        </div>

        {/* PORTFÓLIO */}
        <section className="gs-card" style={{ overflow: "hidden", marginBottom: 26 }}>
          <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", padding: "18px 22px 12px" }}>
            <h2 style={{ font: "800 18px var(--font-display)", color: "var(--vinho)" }}>Projetos</h2>
            <span className="gs-chip">{projects.length} registros</span>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1.6fr) 150px 170px 130px 56px", padding: "8px 22px", borderTop: "1px solid var(--line-2)", borderBottom: "1px solid var(--line-2)", background: "#fbf9fa" }}>
            {["Projeto", "Telemetria", "RDOs", "Último RDO", ""].map((h) => (
              <span key={h} className="gs-kicker" style={{ color: "var(--muted)", letterSpacing: 2, fontSize: 10 }}>{h}</span>
            ))}
          </div>

          {projects.map((project) => {
            const [codigo, ...resto] = String(project.name).split(",");
            const nome = resto.join(",").trim();
            const inf = info[project.id];
            const tel = statusTelemetria(project.id);
            return (
              <div
                key={project.id}
                role="button"
                tabIndex={0}
                onClick={() => router.push(`/projetos/${project.id}`)}
                onKeyDown={(e) => { if (e.key === "Enter") router.push(`/projetos/${project.id}`); }}
                className="group"
                style={{ display: "grid", gridTemplateColumns: "minmax(0,1.6fr) 150px 170px 130px 56px", alignItems: "center", padding: "14px 22px", borderBottom: "1px solid var(--line-2)", cursor: "pointer", transition: "background .12s" }}
                onMouseEnter={(e) => (e.currentTarget.style.background = "#faf6f8")}
                onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
              >
                <div style={{ minWidth: 0, display: "flex", alignItems: "baseline", gap: 14 }}>
                  {nome ? (
                    <>
                      <b style={{ font: "700 12px var(--font-sans)", letterSpacing: 1.5, color: "var(--verde-esc)", minWidth: 54 }}>{codigo}</b>
                      <span style={{ font: "700 15.5px var(--font-display)", color: "var(--vinho)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{nome}</span>
                    </>
                  ) : (
                    <span style={{ font: "700 15.5px var(--font-display)", color: "var(--vinho)" }}>{project.name}</span>
                  )}
                </div>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--muted)" }}>
                  <i className={`gs-dot ${tel.cls}`} />{tel.txt}
                </span>
                <span>
                  {inf && inf.pendentes > 0 ? (
                    <span className="gs-chip vinho">
                      {inf.rascunhos > 0 ? `${inf.rascunhos} em preenchimento` : `${inf.programados} programado${inf.programados > 1 ? "s" : ""}`}
                    </span>
                  ) : (
                    <span style={{ fontSize: 13, color: "var(--muted-2)" }}>Em dia</span>
                  )}
                </span>
                <span style={{ fontSize: 13, color: "var(--muted)" }}>{fmtData(inf?.ultimo ?? null)}</span>
                <span style={{ display: "flex", justifyContent: "flex-end", gap: 6, color: "var(--muted-2)" }}>
                  <button
                    onClick={(e) => { e.stopPropagation(); deleteProject(project.id, project.name); }}
                    className="opacity-0 group-hover:opacity-100 transition-opacity"
                    style={{ border: 0, background: "none", cursor: "pointer", color: "var(--perigo)", padding: 4 }}
                    title="Excluir projeto"
                    aria-label="Excluir projeto"
                  >
                    <Icons.Trash />
                  </button>
                  <Icons.Arrow />
                </span>
              </div>
            );
          })}
        </section>

        {/* ANDAMENTO DAS ATIVIDADES (CURVA S) */}
        <section className="gs-card" style={{ padding: "22px 24px 18px" }}>
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 16, marginBottom: 18 }}>
            <div>
              <div className="gs-kicker" style={{ marginBottom: 8 }}>Atividades</div>
              <h2 style={{ font: "800 20px var(--font-display)", color: "var(--vinho)" }}>Reportadas e concluídas, semana a semana</h2>
            </div>
            <span className="gs-chip ok">{progress}% concluído</span>
          </div>

          {curveData.length <= 1 ? (
            <div className="flex items-center justify-center h-48 text-sm" style={{ color: "var(--muted-2)" }}>
              Nenhuma atividade registrada ainda.
            </div>
          ) : (
            <div style={{ width: "100%", height: 320 }}>
              <ResponsiveContainer>
                <LineChart data={curveData} margin={{ top: 10, right: 24, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#efeaed" />
                  <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: "#6e6268", fontSize: 11, fontWeight: 600 }} dy={10} interval="preserveStartEnd" />
                  <YAxis axisLine={false} tickLine={false} tick={{ fill: "#9c8e95", fontSize: 12 }} dx={-6} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{ borderRadius: 12, border: "1px solid #e2dde0", boxShadow: "0 10px 25px rgba(56,29,42,0.12)", fontWeight: 600 }}
                    itemStyle={{ color: "#381d2a" }}
                    formatter={(value: any, name: any) => [value, name]}
                  />
                  <Legend iconType="circle" wrapperStyle={{ paddingTop: 16 }} />
                  <Line name="Reportadas (acumulado)" type="monotone" dataKey="criadas" stroke="#381d2a" strokeWidth={2.5} dot={{ r: 3, fill: "#381d2a", strokeWidth: 0 }} activeDot={{ r: 6, stroke: "#fff", strokeWidth: 2 }} />
                  <Line name="Concluídas (acumulado)" type="monotone" dataKey="concluidas" stroke="#80b02d" strokeWidth={2.5} dot={{ r: 3, fill: "#80b02d", strokeWidth: 0 }} activeDot={{ r: 6, stroke: "#fff", strokeWidth: 2 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

      </div>
    </AdminShell>
  );
}
