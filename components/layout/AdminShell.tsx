"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { nomeDoUsuario } from "@/lib/usuario";

// Estrutura do desktop, no mesmo desenho do GS Workplan: trilho de ícones à
// esquerda, barra escura no topo (boas-vindas, frase que muda e sino de alertas)
// e barra de baixo com as seções do projeto. O botão claro desliza até o item ativo.

const I = {
  grid: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></svg>,
  folder: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" /></svg>,
  tv: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="4" width="20" height="13" rx="2" /><path d="M8 21h8M12 17v4" /></svg>,
  out: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9" /></svg>,
  bell: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8a6 6 0 10-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 01-3.4 0" /></svg>,
  search: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="16" height="16"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></svg>,
};

type Device = { id: string; name: string; status: string | null; project_id: string; last_reading: any };
type Pendente = { id: string; project_id: string; status: string; data: string; scheduled_date: string | null };

// Seções do projeto na barra de baixo: âncoras da página do projeto, mais o mapa (outra rota).
const SECOES = [
  { key: "topo", label: "Resumo" },
  { key: "rdos", label: "RDOs" },
  { key: "perfis", label: "Perfis" },
  { key: "fq", label: "Físico-químicos" },
  { key: "resultados", label: "Resultados" },
  { key: "telemetria", label: "Telemetria" },
  { key: "docs", label: "Documentos" },
  { key: "mapa", label: "Mapa" },
];

function nomeCurto(n: string) {
  return n.replace(/^\d+[a-z.]*,?\s*/i, "") || n;
}

export default function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();

  const [projects, setProjects] = useState<{ id: string; name: string }[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [pendentes, setPendentes] = useState<Pendente[]>([]);
  const [primeiroNome, setPrimeiroNome] = useState("");
  const [pop, setPop] = useState<null | "projetos" | "alertas">(null);
  const [busca, setBusca] = useState("");
  const [secaoAtiva, setSecaoAtiva] = useState("topo");
  const [pronto, setPronto] = useState(false);

  const projectId = useMemo(() => pathname.match(/^\/projetos\/([^/]+)/)?.[1] ?? null, [pathname]);
  const projeto = projects.find((p) => p.id === projectId) || null;

  // ── dados ────────────────────────────────────────────────────────────────

  const carregarProjetos = useCallback(async () => {
    const { data } = await supabase.from("projects").select("id, name").order("name", { ascending: true });
    if (data) setProjects(data);
  }, []);

  const carregarStatus = useCallback(async () => {
    const [{ data: dev }, { data: rdo }] = await Promise.all([
      supabase.from("telemetry_devices").select("id, name, status, project_id, last_reading"),
      supabase.from("rdo_reports").select("id, project_id, status, data, scheduled_date").in("status", ["rascunho", "programado"]),
    ]);
    if (dev) setDevices(dev as Device[]);
    if (rdo) setPendentes(rdo as Pendente[]);
  }, []);

  useEffect(() => {
    carregarProjetos();
    carregarStatus();
    supabase.auth.getUser().then(({ data }) => {
      const nome = nomeDoUsuario(data?.user);
      setPrimeiroNome(nome ? nome.split(" ")[0] : "");
    });
    const t = setInterval(carregarStatus, 5 * 60 * 1000);

    // Atualiza a lista de projetos em tempo real se um projeto for criado/deletado
    const channel = supabase
      .channel("realtime-sidebar")
      .on("postgres_changes", { event: "*", schema: "public", table: "projects" }, () => carregarProjetos())
      .subscribe();

    return () => {
      clearInterval(t);
      supabase.removeChannel(channel);
    };
  }, [carregarProjetos, carregarStatus]);

  useEffect(() => { setPop(null); setBusca(""); }, [pathname]);

  // ── alertas e frases da barra do topo ────────────────────────────────────

  const alarmes = devices.filter((d) => (d.last_reading?.number_active_alarms ?? 0) > 0);
  const offline = devices.filter((d) => d.status === "offline");
  const online = devices.filter((d) => d.status === "online").length;
  // Um equipamento offline E com alarme conta uma vez só.
  const totalAlertas = new Set([...alarmes, ...offline].map((d) => d.id)).size;

  const mensagens = useMemo(() => {
    const m: string[] = [];
    if (devices.length) m.push(`${online} de ${devices.length} equipamentos online`);
    m.push(totalAlertas ? `${totalAlertas} equipamento(s) pedindo atenção` : "Nenhum alarme ativo. Tudo em dia");
    const rasc = pendentes.filter((p) => p.status === "rascunho").length;
    const prog = pendentes.filter((p) => p.status === "programado").length;
    if (rasc) m.push(`${rasc} RDO(s) em preenchimento`);
    if (prog) m.push(`${prog} RDO(s) programado(s) aguardando campo`);
    return m;
  }, [devices.length, online, totalAlertas, pendentes]);

  const [texto, setTexto] = useState("");
  const msgsRef = useRef<string[]>([]);
  msgsRef.current = mensagens;
  useEffect(() => {
    const calmo = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let vivo = true, i = 0, txt = "", alvo = "", fase: "escrever" | "apagar" = "escrever";
    let timer: ReturnType<typeof setTimeout>;
    const passo = () => {
      if (!vivo) return;
      const msgs = msgsRef.current;
      if (!msgs.length) { timer = setTimeout(passo, 300); return; }
      if (fase === "escrever") {
        if (!alvo) alvo = msgs[i % msgs.length];
        txt = calmo ? alvo : alvo.slice(0, txt.length + 1);
        setTexto(txt);
        if (txt === alvo) { fase = "apagar"; timer = setTimeout(passo, 3800); return; }
        timer = setTimeout(passo, 32);
        return;
      }
      txt = calmo ? "" : txt.slice(0, -2);
      setTexto(txt);
      if (!txt) { fase = "escrever"; alvo = ""; i++; timer = setTimeout(passo, 350); return; }
      timer = setTimeout(passo, 14);
    };
    passo();
    return () => { vivo = false; clearTimeout(timer); };
  }, []);

  // ── botão claro do trilho (desliza até o item ativo) ─────────────────────

  const railRef = useRef<HTMLDivElement>(null);
  const [knobY, setKnobY] = useState<number | null>(null);
  const ativoRail = pop === "projetos" || (pathname.startsWith("/projetos") && !pop) ? "projetos"
    : pathname === "/dashboard" || pathname === "/" ? "dashboard" : null;

  useLayoutEffect(() => {
    const el = railRef.current?.querySelector<HTMLElement>(`[data-rail="${ativoRail}"]`);
    if (!el || !railRef.current) { setKnobY(null); return; }
    setKnobY(el.offsetTop + el.offsetHeight / 2);
  }, [ativoRail, pop]);

  // ── barra de baixo: seção ativa ──────────────────────────────────────────

  const naPaginaDoProjeto = !!projectId && pathname === `/projetos/${projectId}`;

  const chaveRota = useMemo(() => {
    if (!projectId) return null;
    if (pathname.endsWith("/mapa")) return "mapa";
    if (pathname.includes("/solo")) return "perfis";
    if (pathname.includes("/fisico-quimicos")) return "fq";
    if (pathname.includes("/resultados-analiticos")) return "resultados";
    if (pathname.includes("/rdo")) return "rdos";
    return null;
  }, [pathname, projectId]);

  useEffect(() => {
    if (!naPaginaDoProjeto) return;
    const ids = SECOES.filter((s) => s.key !== "mapa").map((s) => s.key);
    const onScroll = () => {
      let atual = "topo";
      for (const id of ids) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= 140) atual = id;
      }
      setSecaoAtiva(atual);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [naPaginaDoProjeto, pathname]);

  const barraAtiva = chaveRota ?? (naPaginaDoProjeto ? secaoAtiva : null);

  const barRef = useRef<HTMLDivElement>(null);
  const [ind, setInd] = useState<{ x: number; w: number } | null>(null);
  useLayoutEffect(() => {
    const el = barRef.current?.querySelector<HTMLElement>(`[data-sec="${barraAtiva}"]`);
    if (!el) { setInd(null); return; }
    setInd({ x: el.offsetLeft, w: el.offsetWidth });
  }, [barraAtiva, projectId, pathname]);

  useEffect(() => { const t = setTimeout(() => setPronto(true), 80); return () => clearTimeout(t); }, []);

  function irPara(key: string) {
    if (!projectId) return;
    if (key === "mapa") { router.push(`/projetos/${projectId}/mapa`); return; }
    if (naPaginaDoProjeto) {
      if (key === "topo") window.scrollTo({ top: 0, behavior: "smooth" });
      else document.getElementById(key)?.scrollIntoView({ behavior: "smooth", block: "start" });
      setSecaoAtiva(key);
    } else {
      router.push(key === "topo" ? `/projetos/${projectId}` : `/projetos/${projectId}#${key}`);
    }
  }

  // rola até a âncora quando a página do projeto abre com #secao
  useEffect(() => {
    if (!naPaginaDoProjeto || typeof window === "undefined") return;
    const h = window.location.hash.replace("#", "");
    if (!h) return;
    const t = setTimeout(() => document.getElementById(h)?.scrollIntoView({ block: "start" }), 400);
    return () => clearTimeout(t);
  }, [naPaginaDoProjeto]);

  const filtrados = projects.filter((p) => p.name.toLowerCase().includes(busca.toLowerCase()));

  async function sair() {
    await supabase.auth.signOut();
    router.push("/login");
  }

  return (
    <div className={pronto ? "gs-ready" : ""} style={{ minHeight: "100vh", background: "var(--bg)" }}>

      {/* TRILHO DE ÍCONES */}
      <aside className="gs-rail" aria-label="Menu">
        <div className="gs-rail-in gs-pill" ref={railRef}>
          <span className={`gs-knob ${knobY !== null ? "vis" : ""}`} style={{ transform: `translateY(${knobY ?? 0}px)` }} aria-hidden="true" />
          <Link href="/dashboard" data-rail="dashboard" data-tip="Visão geral" aria-label="Visão geral" className={`gs-rail-item gs-tip ${ativoRail === "dashboard" ? "on" : ""}`}>{I.grid}</Link>
          <button type="button" data-rail="projetos" data-tip="Projetos" aria-label="Projetos" onClick={() => setPop(pop === "projetos" ? null : "projetos")} className={`gs-rail-item gs-tip ${ativoRail === "projetos" ? "on" : ""}`}>{I.folder}</button>
          <a href="/tv" target="_blank" rel="noopener noreferrer" data-tip="Modo TV" aria-label="Modo TV" className="gs-rail-item gs-tip">{I.tv}</a>
          <span className="gs-rail-sep" />
          <button type="button" data-tip="Sair" aria-label="Sair do sistema" onClick={sair} className="gs-rail-item gs-tip">{I.out}</button>
        </div>
      </aside>

      {/* BARRA DO TOPO */}
      <header className="gs-top gs-pill">
        <div className="gs-top-eu">
          <span className="gs-avatar"><img src="/brand/greensoil-simbolo-negativo.png" alt="" /></span>
          <span>Bem-vindo{primeiroNome ? <>, <b>{primeiroNome}</b></> : null}</span>
        </div>
        <button type="button" className="gs-msg" onClick={() => router.push("/dashboard")} title="Ir para a Visão geral" style={{ border: 0, cursor: "pointer", textAlign: "left" }}>
          <span className="gs-orbe" aria-hidden="true" />
          <span className="gs-msg-txt">{texto}</span>
          <span className="gs-cursor" aria-hidden="true" />
        </button>
        <button type="button" className="gs-sino" aria-label="Alertas" onClick={() => setPop(pop === "alertas" ? null : "alertas")}>
          {I.bell}
          {totalAlertas > 0 && <span className="ponto" />}
        </button>
      </header>

      {/* PAINÉIS */}
      {pop && <div style={{ position: "fixed", inset: 0, zIndex: 45 }} onClick={() => setPop(null)} />}

      {pop === "projetos" && (
        <div className="gs-pop" style={{ left: 92, top: 90, width: 320, maxHeight: "calc(100vh - 190px)", display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 10px", borderRadius: 10, background: "var(--line-2)", marginBottom: 6, color: "var(--muted)" }}>
            {I.search}
            <input autoFocus value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar projeto..." style={{ flex: 1, border: 0, outline: 0, background: "transparent", font: "500 13px var(--font-sans)", color: "var(--color-foreground)", padding: "4px 0" }} />
          </div>
          <div style={{ overflowY: "auto" }}>
            {filtrados.length === 0 && <p style={{ padding: "12px 10px", fontSize: 13, color: "var(--muted)" }}>Nenhum projeto encontrado.</p>}
            {filtrados.map((p) => {
              const ativo = p.id === projectId;
              const [codigo, ...resto] = p.name.split(",");
              const nome = resto.join(",").trim();
              return (
                <Link key={p.id} href={`/projetos/${p.id}`} style={{ display: "flex", alignItems: "baseline", gap: 10, padding: "9px 10px", borderRadius: 10, textDecoration: "none", background: ativo ? "var(--vinho)" : "transparent", color: ativo ? "#fff" : "var(--color-foreground)", fontSize: 13.5 }}>
                  {nome ? <><b style={{ font: "700 12px var(--font-sans)", letterSpacing: 1, color: ativo ? "#cfe8a3" : "var(--verde-esc)", minWidth: 46 }}>{codigo}</b><span style={{ fontWeight: ativo ? 700 : 500 }}>{nome}</span></> : <span style={{ fontWeight: 600 }}>{p.name}</span>}
                </Link>
              );
            })}
          </div>
        </div>
      )}

      {pop === "alertas" && (
        <div className="gs-pop" style={{ right: 28, top: 82, width: 380, maxHeight: "60vh", overflow: "auto" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "6px 8px 10px", fontSize: 13 }}>
            <b style={{ fontFamily: "var(--font-display)" }}>Alertas</b>
            <span style={{ color: "var(--muted)", fontSize: 12 }}>{totalAlertas || "nenhum"}</span>
          </div>
          {totalAlertas === 0 && pendentes.length === 0 && (
            <p style={{ padding: "6px 8px 12px", fontSize: 13, color: "var(--verde-esc)", fontWeight: 600 }}>Nada pedindo atenção agora.</p>
          )}
          {[...alarmes.map((d) => ({ d, tipo: "alarme" as const })), ...offline.filter((d) => !alarmes.includes(d)).map((d) => ({ d, tipo: "offline" as const }))].map(({ d, tipo }) => (
            <Link key={d.id} href={`/projetos/${d.project_id}#telemetria`} style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "2px 10px", padding: "9px 8px", borderRadius: 10, textDecoration: "none", color: "inherit", fontSize: 13 }}>
              <span className={`gs-chip ${tipo === "alarme" ? "aviso" : "perigo"}`}>{tipo === "alarme" ? "Alarme" : "Offline"}</span>
              <span style={{ fontWeight: 600 }}>{nomeCurto(d.name)}</span>
              {tipo === "alarme" && <small style={{ gridColumn: 2, color: "var(--muted)", fontSize: 11.5 }}>{d.last_reading?.number_active_alarms} alarme(s) ativo(s)</small>}
            </Link>
          ))}
          {pendentes.length > 0 && (
            <>
              <div style={{ padding: "10px 8px 4px", fontSize: 11, fontWeight: 700, letterSpacing: 2, textTransform: "uppercase", color: "var(--muted)" }}>RDOs pendentes</div>
              {pendentes.slice(0, 8).map((r) => {
                const p = projects.find((x) => x.id === r.project_id);
                return (
                  <Link key={r.id} href={`/projetos/${r.project_id}/rdo/${r.id}`} style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "2px 10px", padding: "9px 8px", borderRadius: 10, textDecoration: "none", color: "inherit", fontSize: 13 }}>
                    <span className="gs-chip vinho">{r.status === "programado" ? "Programado" : "Rascunho"}</span>
                    <span style={{ fontWeight: 600 }}>{p ? nomeCurto(p.name) : "Projeto"}</span>
                    <small style={{ gridColumn: 2, color: "var(--muted)", fontSize: 11.5 }}>{(r.scheduled_date || r.data || "").split("-").reverse().join("/")}</small>
                  </Link>
                );
              })}
            </>
          )}
        </div>
      )}

      {/* BARRA DE BAIXO: SEÇÕES DO PROJETO */}
      {projectId && (
        <nav className="gs-bar gs-pill" aria-label="Seções do projeto">
          <div className="gs-bar-in" ref={barRef}>
            <span className={`gs-bar-ind ${ind ? "vis" : ""}`} style={{ transform: `translateX(${ind?.x ?? 0}px)`, width: ind?.w ?? 0 }} aria-hidden="true" />
            {SECOES.map((s) => (
              <button key={s.key} type="button" data-sec={s.key} onClick={() => irPara(s.key)} className={`gs-bar-item ${barraAtiva === s.key ? "on" : ""}`}>{s.label}</button>
            ))}
          </div>
        </nav>
      )}

      {/* Em tela pequena as barras flutuantes somem: fica só um atalho para o app de campo */}
      <div className="gs-mini">
        <Link href="/mobile" style={{ font: "700 13px var(--font-sans)", color: "var(--vinho)", textDecoration: "none" }}>← Projetos</Link>
        <img src="/brand/greensoil-simbolo.png" alt="" style={{ height: 22 }} />
      </div>

      {/* PÁGINA */}
      <main className="gs-main">
        {children}
      </main>
    </div>
  );
}
