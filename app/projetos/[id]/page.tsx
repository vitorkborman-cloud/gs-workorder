"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import type { jsPDF } from "jspdf";
import { supabase } from "../../../lib/supabase";
import { ordenarPerfis, ordenarPorDataDesc } from "../../../lib/ordenar";
import AdminShell from "../../../components/layout/AdminShell";
import { isMobileDevice } from "../../../lib/isMobile";
import { RdoStatusBadge } from "../../../components/rdo/RdoStatusBadge";
import { SelectionToolbar } from "../../../components/pdf/SelectionToolbar";
import type { PdfAttachment } from "../../../components/rdo/RdoAttachmentsPicker";
import { buildRdoPdfAuto } from "../../../lib/pdf/rdo-v2";
import { buildSoilProfilePdf, mergeLayersWithVocReadings } from "../../../lib/pdf/soil-profile";
import { buildWaterSamplingPdf } from "../../../lib/pdf/water-sampling";
import { mergePdfSources } from "../../../lib/pdf/merge";
import { downloadPdfBytes } from "../../../lib/pdf/download";
import { baixarPdfsComoZip } from "../../../lib/pdf/zip";

type WorkOrder = { id: string; title: string; finalized: boolean; created_at: string; };
type Perfil = { id: string; nome_sondagem: string; nomenclatura_poco: string; created_at: string; tipo_registro?: string | null; };
type RDO = { id: string; data: string; created_at: string; status?: string; draft?: boolean; scheduled_date?: string | null; };
type CampanhaFQ = { data: string; quantidade: number; };
type CampanhaAnalitica = { chave: string; quantidadePocos: number; quantidadeResultados: number };
type ProjectDoc = { id: string; name: string; file_url: string; file_type: string; file_size: number; created_at: string; };
type TelemetryDevice = { id: string; name: string; configuration_id: string; reference_id: string; status: string; last_reading: any; last_checked_at: string | null; };

function formatDateBr(d: string) {
  if (!d) return "Sem data";
  const [y, m, day] = d.split("-");
  return `${day}/${m}/${y}`;
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function SectionHeader({ id, title, subtitle, count, action }: { id: string; title: string; subtitle: string; count: number; action?: React.ReactNode }) {
  return (
    <div id={id} style={{ scrollMarginTop: 92 }} className="flex flex-wrap items-end justify-between gap-3 mb-4">
      <div>
        <h2 style={{ font: "800 21px/1.15 var(--font-display)", color: "var(--vinho)", display: "flex", alignItems: "center", gap: 10 }}>
          {title}
          <span className="gs-chip">{count}</span>
        </h2>
        <p style={{ fontSize: 13, color: "var(--muted)", marginTop: 4 }}>{subtitle}</p>
      </div>
      {action}
    </div>
  );
}

function EmptyState({ message }: { message: string }) {
  return (
    <div style={{ border: "1px dashed #d8d0d4", borderRadius: 14, padding: "26px 18px", textAlign: "center", fontSize: 13.5, color: "var(--muted-2)" }}>
      {message}
    </div>
  );
}

function DeleteBtn({ onClick }: { onClick: (e: React.MouseEvent) => void }) {
  return (
    <button
      onClick={onClick}
      aria-label="Excluir"
      className="absolute -top-2 -right-2 w-7 h-7 rounded-full bg-white border text-xs font-bold shadow-sm opacity-0 group-hover:opacity-100 transition-all z-10 flex items-center justify-center hover:bg-[#b3261e] hover:text-white hover:border-[#b3261e]"
      style={{ borderColor: "#e8c9c5", color: "#b3261e" }}
    >
      <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M6 18L18 6M6 6l12 12" />
      </svg>
    </button>
  );
}

// Cartão de item (RDO, perfil, campanha...): rótulo pequeno, título, detalhe e status. Sem ícone decorativo.
function ItemCard({ onClick, selected, kicker, title, meta, children, as: Tag = "button", href }: {
  onClick?: () => void; selected?: boolean; kicker: string; title: string; meta?: string; children?: React.ReactNode; as?: "button" | "a"; href?: string;
}) {
  const cls = `gs-card gs-card-hover w-full text-left flex flex-col h-full ${selected ? "!border-[#80b02d] ring-2 ring-[#80b02d]/30" : ""}`;
  const inner = (
    <>
      <span className="gs-kicker" style={{ fontSize: 10, letterSpacing: 2.4 }}>{kicker}</span>
      <p style={{ font: "700 15px/1.3 var(--font-display)", color: "var(--vinho)", marginTop: 8, wordBreak: "break-word" }}>{title}</p>
      {meta && <p style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 4 }}>{meta}</p>}
      {children && <div style={{ marginTop: "auto", paddingTop: 12 }}>{children}</div>}
    </>
  );
  if (Tag === "a") return <a href={href} target="_blank" rel="noopener noreferrer" className={cls} style={{ padding: "16px 18px" }}>{inner}</a>;
  return <button onClick={onClick} className={cls} style={{ padding: "16px 18px" }}>{inner}</button>;
}

const GRID = "grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4";

// ─── Page ────────────────────────────────────────────────────────────────────

export default function ProjetoPage() {
  const params = useParams();
  const router = useRouter();
  const projectId = params.id as string;

  const [workOrders, setWorkOrders] = useState<WorkOrder[]>([]);
  const [perfis, setPerfis] = useState<Perfil[]>([]);
  const [rdos, setRdos] = useState<RDO[]>([]);
  const [campanhasFQ, setCampanhasFQ] = useState<CampanhaFQ[]>([]);
  const [campanhasAnaliticas, setCampanhasAnaliticas] = useState<CampanhaAnalitica[]>([]);
  const [docs, setDocs] = useState<ProjectDoc[]>([]);
  const [telemetryDevices, setTelemetryDevices] = useState<TelemetryDevice[]>([]);
  const [loadingTelemetry, setLoadingTelemetry] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [mobile, setMobile] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [projectName, setProjectName] = useState("");

  // ── Seleção múltipla (baixar vários RDOs/Perfis de uma vez — mesclados
  // num único PDF, ou cada um separado dentro de um .zip) ──
  const [selectModeRdo, setSelectModeRdo] = useState(false);
  const [selectedRdos, setSelectedRdos] = useState<Set<string>>(new Set());
  const [downloadingRdos, setDownloadingRdos] = useState(false);
  const [downloadingRdosZip, setDownloadingRdosZip] = useState(false);
  const [selectModePerfil, setSelectModePerfil] = useState(false);
  const [selectedPerfis, setSelectedPerfis] = useState<Set<string>>(new Set());
  const [downloadingPerfis, setDownloadingPerfis] = useState(false);
  const [downloadingPerfisZip, setDownloadingPerfisZip] = useState(false);
  const [perfisSoLitologia, setPerfisSoLitologia] = useState(false);

  function toggleInSet(set: Set<string>, id: string, setter: (s: Set<string>) => void) {
    const next = new Set(set);
    if (next.has(id)) next.delete(id); else next.add(id);
    setter(next);
  }

  useEffect(() => {
    setMobile(isMobileDevice());
    load();
  }, []);

  async function load() {
    const [{ data: wo }, { data: sd }, { data: rdoData }, { data: fqData }, { data: docsData }, { data: telData }, { data: analiticosData }] = await Promise.all([
      supabase.from("work_orders").select("*").eq("project_id", projectId).order("created_at", { ascending: false }),
      supabase.from("soil_descriptions").select("id, nome_sondagem, nomenclatura_poco, created_at, tipo_registro").eq("project_id", projectId).eq("finalized", true).order("created_at", { ascending: false }),
      supabase.from("rdo_reports").select("id, data, created_at, status, draft, scheduled_date").eq("project_id", projectId).order("created_at", { ascending: false }),
      supabase.from("water_samplings").select("id, data").eq("project_id", projectId).eq("finalized", true),
      supabase.from("project_documents").select("*").eq("project_id", projectId).order("created_at", { ascending: false }),
      supabase.from("telemetry_devices").select("*").eq("project_id", projectId).order("created_at", { ascending: false }),
      supabase.from("analytical_results").select("soil_description_id, data_coleta, campanha").eq("project_id", projectId),
    ]);

    supabase.from("projects").select("name").eq("id", projectId).single().then(({ data: pj }) => { if (pj) setProjectName(pj.name); });
    if (wo) setWorkOrders(wo);
    if (docsData) setDocs(docsData);
    if (sd) setPerfis(ordenarPerfis(sd));
    else {
      // coluna tipo_registro ainda não existe (migração 0025 pendente): recarrega sem ela
      const { data: sd2 } = await supabase.from("soil_descriptions").select("id, nome_sondagem, nomenclatura_poco, created_at").eq("project_id", projectId).eq("finalized", true);
      if (sd2) setPerfis(ordenarPerfis(sd2 as Perfil[]));
    }
    if (rdoData) setRdos(ordenarPorDataDesc(rdoData));
    if (telData) setTelemetryDevices(telData);
    if (fqData) {
      const grouped = fqData.reduce((acc: any, curr: any) => { acc[curr.data] = (acc[curr.data] || 0) + 1; return acc; }, {});
      setCampanhasFQ(Object.keys(grouped).map(d => ({ data: d, quantidade: grouped[d] })).sort((a, b) => b.data.localeCompare(a.data)));
    }
    if (analiticosData) {
      const grupos = new Map<string, { pocos: Set<string>; resultados: number }>();
      analiticosData.forEach((r: any) => {
        const chave = r.campanha?.trim() || r.data_coleta;
        const atual = grupos.get(chave) || { pocos: new Set<string>(), resultados: 0 };
        atual.pocos.add(r.soil_description_id);
        atual.resultados += 1;
        grupos.set(chave, atual);
      });
      setCampanhasAnaliticas(
        Array.from(grupos.entries())
          .map(([chave, info]) => ({ chave, quantidadePocos: info.pocos.size, quantidadeResultados: info.resultados }))
          .sort((a, b) => b.chave.localeCompare(a.chave))
      );
    }
    setLoading(false);
  }

  async function refreshTelemetry(device: TelemetryDevice) {
    setLoadingTelemetry(device.id);
    try {
      const { data, error } = await supabase.functions.invoke(
        `telemetria?action=dados&configId=${device.configuration_id}`,
        { method: "GET" }
      );
      if (error) {
        const detail = await error.context?.json?.().catch(() => null);
        throw new Error(detail?.error || error.message);
      }

      await supabase
        .from("telemetry_devices")
        .update({ status: "online", last_reading: data, last_checked_at: new Date().toISOString() })
        .eq("id", device.id);
    } catch (err: any) {
      await supabase
        .from("telemetry_devices")
        .update({ status: "offline", last_checked_at: new Date().toISOString() })
        .eq("id", device.id);
      alert("Não foi possível buscar a leitura: " + (err.message || err));
    } finally {
      setLoadingTelemetry(null);
      load();
    }
  }

  async function createWorkOrder() {
    const title = prompt("Nome da Work Order:");
    if (!title) return;
    await supabase.from("work_orders").insert({ title, project_id: projectId });
    load();
  }

  async function uploadDoc(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const path = `${projectId}/${Date.now()}_${file.name}`;
      const { error: upErr } = await supabase.storage.from("project-documents").upload(path, file);
      if (upErr) throw upErr;
      const { data: { publicUrl } } = supabase.storage.from("project-documents").getPublicUrl(path);
      await supabase.from("project_documents").insert({
        project_id: projectId,
        name: file.name,
        file_url: publicUrl,
        file_type: file.type,
        file_size: file.size,
      });
      load();
    } catch (err: any) {
      alert("Erro ao fazer upload: " + err.message);
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  }

  async function deleteDoc(id: string, name: string) {
    if (!confirm(`Excluir "${name}"?`)) return;
    await supabase.from("project_documents").delete().eq("id", id);
    load();
  }

  function formatSize(bytes: number) {
    if (!bytes) return "";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  async function deleteWorkOrder(id: string, title: string) {
    if (!confirm(`Excluir "${title}"?`)) return;
    await supabase.from("work_orders").delete().eq("id", id);
    load();
  }

  // Baixa os Perfis Descritivos selecionados como um único PDF mesclado —
  // mesma lógica de geração da página de detalhe (buildSoilProfilePdf), só
  // que em lote, sem precisar abrir cada registro.
  async function baixarPerfisSelecionados() {
    if (selectedPerfis.size === 0) return;
    setDownloadingPerfis(true);
    try {
      const orderedIds = perfis.filter((p) => selectedPerfis.has(p.id)).map((p) => p.id);
      const sources: jsPDF[] = [];
      for (const id of orderedIds) {
        const { data: solo } = await supabase.from("soil_descriptions").select("*").eq("id", id).single();
        if (!solo) continue;
        const mergedLayers = mergeLayersWithVocReadings(solo.layers || [], solo.voc_readings || [], solo.profundidade_total);
        sources.push(await buildSoilProfilePdf({ data: solo, layers: mergedLayers, vocReadings: solo.voc_readings || [], somenteLitologia: perfisSoLitologia }));
      }
      const mergedBytes = await mergePdfSources(sources);
      downloadPdfBytes(mergedBytes, `${perfisSoLitologia ? "Descricoes_Litologicas" : "Perfis_Descritivos"}_${orderedIds.length}.pdf`);
    } catch (err) {
      alert("Erro ao gerar os PDFs. Verifique o console.");
      console.error(err);
    } finally {
      setDownloadingPerfis(false);
      setSelectModePerfil(false);
      setSelectedPerfis(new Set());
    }
  }

  // Mesma coisa, mas cada Perfil Descritivo vira seu próprio arquivo dentro
  // de um .zip, em vez de tudo colado num PDF só.
  async function baixarPerfisSelecionadosZip() {
    if (selectedPerfis.size === 0) return;
    setDownloadingPerfisZip(true);
    try {
      const selecionados = perfis.filter((p) => selectedPerfis.has(p.id));
      const arquivos: { nome: string; fonte: jsPDF }[] = [];
      for (const p of selecionados) {
        const { data: solo } = await supabase.from("soil_descriptions").select("*").eq("id", p.id).single();
        if (!solo) continue;
        const mergedLayers = mergeLayersWithVocReadings(solo.layers || [], solo.voc_readings || [], solo.profundidade_total);
        const pdf = await buildSoilProfilePdf({ data: solo, layers: mergedLayers, vocReadings: solo.voc_readings || [], somenteLitologia: perfisSoLitologia });
        arquivos.push({ nome: `${perfisSoLitologia ? "Descricao_Litologica" : "Perfil"}_${p.nome_sondagem || p.nomenclatura_poco || p.id}`, fonte: pdf });
      }
      await baixarPdfsComoZip(arquivos, `${perfisSoLitologia ? "Descricoes_Litologicas" : "Perfis_Descritivos"}_${arquivos.length}.zip`);
    } catch (err) {
      alert("Erro ao gerar o zip. Verifique o console.");
      console.error(err);
    } finally {
      setDownloadingPerfisZip(false);
      setSelectModePerfil(false);
      setSelectedPerfis(new Set());
    }
  }

  // Baixa os RDOs selecionados como um único PDF mesclado — cada RDO junto
  // com seus anexos de perfil de solo/físico-químico, na mesma ordem da
  // geração individual (gerarPDF em app/projetos/[id]/rdo/[rdoId]/page.tsx).
  async function baixarRdosSelecionados() {
    if (selectedRdos.size === 0) return;
    setDownloadingRdos(true);
    try {
      const { data: proj } = await supabase.from("projects").select("name").eq("id", projectId).single();
      const projectName = proj?.name || "";
      const orderedIds = rdos.filter((r) => selectedRdos.has(r.id)).map((r) => r.id);
      const sources: (jsPDF | Uint8Array)[] = [];
      for (const id of orderedIds) {
        const { data: rdo } = await supabase.from("rdo_reports").select("*").eq("id", id).single();
        if (!rdo) continue;
        sources.push(await buildRdoPdfAuto({ rdo, projectName, projectId }));

        const attachments: PdfAttachment[] = rdo.pdf_attachments || [];
        for (const att of attachments) {
          if (att.tipo === "soil_description") {
            const { data: solo } = await supabase.from("soil_descriptions").select("*").eq("id", att.id).single();
            if (solo) {
              const mergedLayers = mergeLayersWithVocReadings(solo.layers || [], solo.voc_readings || [], solo.profundidade_total);
              sources.push(await buildSoilProfilePdf({ data: solo, layers: mergedLayers, vocReadings: solo.voc_readings || [] }));
            }
          } else if (att.tipo === "water_sampling") {
            const { data: amostra } = await supabase.from("water_samplings").select("*").eq("id", att.id).single();
            if (amostra) sources.push(await buildWaterSamplingPdf({ amostra, projectName }));
          }
        }
      }
      const mergedBytes = await mergePdfSources(sources);
      downloadPdfBytes(mergedBytes, `RDOs_${projectName}_${orderedIds.length}.pdf`);
    } catch (err) {
      alert("Erro ao gerar os PDFs. Verifique o console.");
      console.error(err);
    } finally {
      setDownloadingRdos(false);
      setSelectModeRdo(false);
      setSelectedRdos(new Set());
    }
  }

  // Mesma coisa, mas cada RDO (já com seus próprios anexos mesclados nele,
  // igual ao download individual de um RDO) vira um arquivo separado dentro
  // de um .zip, em vez de todos colados num PDF só.
  async function baixarRdosSelecionadosZip() {
    if (selectedRdos.size === 0) return;
    setDownloadingRdosZip(true);
    try {
      const { data: proj } = await supabase.from("projects").select("name").eq("id", projectId).single();
      const projectName = proj?.name || "";
      const selecionados = rdos.filter((r) => selectedRdos.has(r.id));
      const arquivos: { nome: string; fonte: Uint8Array }[] = [];
      for (const r of selecionados) {
        const { data: rdo } = await supabase.from("rdo_reports").select("*").eq("id", r.id).single();
        if (!rdo) continue;
        const sources: (jsPDF | Uint8Array)[] = [await buildRdoPdfAuto({ rdo, projectName, projectId })];

        const attachments: PdfAttachment[] = rdo.pdf_attachments || [];
        for (const att of attachments) {
          if (att.tipo === "soil_description") {
            const { data: solo } = await supabase.from("soil_descriptions").select("*").eq("id", att.id).single();
            if (solo) {
              const mergedLayers = mergeLayersWithVocReadings(solo.layers || [], solo.voc_readings || [], solo.profundidade_total);
              sources.push(await buildSoilProfilePdf({ data: solo, layers: mergedLayers, vocReadings: solo.voc_readings || [] }));
            }
          } else if (att.tipo === "water_sampling") {
            const { data: amostra } = await supabase.from("water_samplings").select("*").eq("id", att.id).single();
            if (amostra) sources.push(await buildWaterSamplingPdf({ amostra, projectName }));
          }
        }
        const bytesDoRdo = await mergePdfSources(sources);
        arquivos.push({ nome: `RDO_${r.data || r.id}`, fonte: bytesDoRdo });
      }
      await baixarPdfsComoZip(arquivos, `RDOs_${projectName}_${arquivos.length}.zip`);
    } catch (err) {
      alert("Erro ao gerar o zip. Verifique o console.");
      console.error(err);
    } finally {
      setDownloadingRdosZip(false);
      setSelectModeRdo(false);
      setSelectedRdos(new Set());
    }
  }

  async function deletePerfil(id: string, nome: string) {
    if (!confirm(`Excluir o perfil "${nome}"?`)) return;
    await supabase.from("soil_descriptions").delete().eq("id", id);
    load();
  }

  async function deleteRDO(id: string, data: string) {
    if (!confirm(`Excluir RDO do dia ${data}?`)) return;
    await supabase.from("rdo_reports").delete().eq("id", id);
    load();
  }

  async function deleteFisicoQuimico(dataCampanha: string) {
    if (!confirm(`Excluir todas as amostragens do dia ${formatDateBr(dataCampanha)}?`)) return;
    await supabase.from("water_samplings").delete().eq("project_id", projectId).eq("data", dataCampanha);
    load();
  }

  if (loading) {
    return (
      <AdminShell>
        <div className="flex items-center justify-center h-64 animate-pulse" style={{ color: "var(--muted-2)" }}>Carregando projeto...</div>
      </AdminShell>
    );
  }

  const [codigo, ...resto] = projectName.split(",");
  const nomeProj = resto.join(",").trim();
  const pendRdos = rdos.filter((r) => (r.status || (r.draft ? "rascunho" : "finalizado")) !== "finalizado").length;
  const devOnline = telemetryDevices.filter((d) => d.status === "online").length;
  const alarmesAtivos = telemetryDevices.reduce((n, d) => n + (Number(d.last_reading?.number_active_alarms) || 0), 0);

  return (
    <AdminShell>
      <div style={{ maxWidth: 1240, margin: "0 auto" }}>

        {/* ── CABEÇALHO ── */}
        <div id="topo" className="gs-page-head">
          <div>
            <div className="gs-kicker">{nomeProj ? `Projeto ${codigo}` : "Projeto"}</div>
            <h1>{nomeProj || projectName || "Projeto"}</h1>
            <p>RDOs, perfis, amostragens e telemetria do projeto em um só lugar.</p>
          </div>
        </div>

        <div className="gs-kpis" style={{ marginBottom: 34 }}>
          <div className="gs-kpi destaque">
            <span>RDOs</span>
            <strong>{rdos.length}</strong>
            <small>{pendRdos} pendente{pendRdos === 1 ? "" : "s"}</small>
          </div>
          <div className="gs-kpi">
            <span>Perfis descritivos</span>
            <strong>{perfis.length}</strong>
            <small>finalizados</small>
          </div>
          <div className="gs-kpi">
            <span>Campanhas</span>
            <strong>{campanhasFQ.length + campanhasAnaliticas.length}</strong>
            <small>{campanhasFQ.length} físico-químicas · {campanhasAnaliticas.length} analíticas</small>
          </div>
          <div className={`gs-kpi ${alarmesAtivos > 0 ? "perigo" : telemetryDevices.length && devOnline === telemetryDevices.length ? "tranquilo" : ""}`}>
            <span>Telemetria</span>
            <strong>{devOnline}<i>/{telemetryDevices.length}</i></strong>
            <small>{alarmesAtivos > 0 ? `${alarmesAtivos} alarme(s) ativo(s)` : telemetryDevices.length ? "equipamentos online" : "sem equipamentos"}</small>
          </div>
        </div>

        <div className="space-y-12">

        {/* ── RDOS ── */}
        <section>
          <SectionHeader
            id="rdos"
            title="Relatórios Diários"
            subtitle="Programados, em preenchimento e finalizados"
            count={rdos.length}
            action={!mobile && (
              <div className="flex items-center gap-2 flex-wrap">
                {rdos.length > 0 && (
                  <SelectionToolbar
                    active={selectModeRdo}
                    count={selectedRdos.size}
                    downloading={downloadingRdos}
                    downloadingZip={downloadingRdosZip}
                    onToggle={() => setSelectModeRdo(true)}
                    onDownload={baixarRdosSelecionados}
                    onDownloadZip={baixarRdosSelecionadosZip}
                    onCancel={() => { setSelectModeRdo(false); setSelectedRdos(new Set()); }}
                  />
                )}
                {!selectModeRdo && (
                  <>
                    <button onClick={() => router.push(`/projetos/${projectId}/rdo/configuracao`)} className="gs-btn">Configurar RDO</button>
                    <button onClick={() => router.push(`/projetos/${projectId}/rdo/programar`)} className="gs-btn primary">
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.4" d="M12 4v16m8-8H4" /></svg>
                      Programar atividades
                    </button>
                  </>
                )}
              </div>
            )}
          />
          {rdos.length === 0 ? <EmptyState message="Nenhum RDO criado ainda." /> : (
            <div className={GRID}>
              {rdos.map((r) => {
                const status = r.status || (r.draft ? "rascunho" : "finalizado");
                const selected = selectedRdos.has(r.id);
                return (
                  <div key={r.id} className="relative group">
                    {!mobile && !selectModeRdo && <DeleteBtn onClick={(e) => { e.stopPropagation(); deleteRDO(r.id, r.data || "Sem data"); }} />}
                    {selectModeRdo && (
                      <label
                        onClick={(e) => e.stopPropagation()}
                        className="absolute -top-2 -left-2 z-10 w-7 h-7 rounded-full bg-white border border-gray-200 shadow-sm flex items-center justify-center cursor-pointer"
                      >
                        <input type="checkbox" checked={selected} onChange={() => toggleInSet(selectedRdos, r.id, setSelectedRdos)} className="w-4 h-4 accent-[#80b02d]" />
                      </label>
                    )}
                    <ItemCard
                      kicker="RDO"
                      title={formatDateBr(r.scheduled_date || r.data)}
                      meta={`Criado em ${new Date(r.created_at).toLocaleDateString("pt-BR")}`}
                      selected={selected}
                      onClick={() => selectModeRdo ? toggleInSet(selectedRdos, r.id, setSelectedRdos) : router.push(`/projetos/${projectId}/rdo/${r.id}`)}
                    >
                      <RdoStatusBadge status={status} />
                    </ItemCard>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* ── PERFIS DESCRITIVOS ── */}
        <section>
          <SectionHeader
            id="perfis"
            title="Perfis Descritivos"
            subtitle="Perfis estratigráficos de sondagem"
            count={perfis.length}
            action={
              <div className="flex items-center gap-2 flex-wrap">
                {perfis.length > 0 && (
                  <SelectionToolbar
                    active={selectModePerfil}
                    count={selectedPerfis.size}
                    downloading={downloadingPerfis}
                    downloadingZip={downloadingPerfisZip}
                    onToggle={() => setSelectModePerfil(true)}
                    onDownload={baixarPerfisSelecionados}
                    onDownloadZip={baixarPerfisSelecionadosZip}
                    onCancel={() => { setSelectModePerfil(false); setSelectedPerfis(new Set()); }}
                  />
                )}
                {selectModePerfil && (
                  <label className="flex items-center gap-2 text-xs font-bold cursor-pointer" style={{ color: "var(--vinho)" }}>
                    <input type="checkbox" checked={perfisSoLitologia} onChange={(e) => setPerfisSoLitologia(e.target.checked)} />
                    Somente descrição litológica
                  </label>
                )}
                {!selectModePerfil && (
                  <button onClick={() => router.push(`/projetos/${projectId}/mapa`)} className="gs-btn">Mapa geral</button>
                )}
              </div>
            }
          />
          {perfis.length === 0 ? <EmptyState message="Nenhum perfil gerado." /> : (
            <div className={GRID}>
              {perfis.map((pf) => {
                const selected = selectedPerfis.has(pf.id);
                return (
                  <div key={pf.id} className="relative group">
                    {!selectModePerfil && <DeleteBtn onClick={(e) => { e.stopPropagation(); deletePerfil(pf.id, pf.nome_sondagem || pf.nomenclatura_poco); }} />}
                    {selectModePerfil && (
                      <label
                        onClick={(e) => e.stopPropagation()}
                        className="absolute -top-2 -left-2 z-10 w-7 h-7 rounded-full bg-white border border-gray-200 shadow-sm flex items-center justify-center cursor-pointer"
                      >
                        <input type="checkbox" checked={selected} onChange={() => toggleInSet(selectedPerfis, pf.id, setSelectedPerfis)} className="w-4 h-4 accent-[#80b02d]" />
                      </label>
                    )}
                    <ItemCard
                      kicker={pf.tipo_registro === "subslab" ? "Sub-slab" : "Perfil"}
                      title={pf.nomenclatura_poco || pf.nome_sondagem || "Sem identificação"}
                      meta={new Date(pf.created_at).toLocaleDateString("pt-BR")}
                      selected={selected}
                      onClick={() => selectModePerfil ? toggleInSet(selectedPerfis, pf.id, setSelectedPerfis) : router.push(`/projetos/${projectId}/solo/${pf.id}`)}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* ── FÍSICO-QUÍMICOS ── */}
        <section>
          <SectionHeader id="fq" title="Físico-Químicos" subtitle="Amostragens de água subterrânea" count={campanhasFQ.length} />
          {campanhasFQ.length === 0 ? <EmptyState message="Nenhuma amostragem recebida." /> : (
            <div className={GRID}>
              {campanhasFQ.map((c) => (
                <div key={c.data} className="relative group">
                  {!mobile && <DeleteBtn onClick={(e) => { e.stopPropagation(); deleteFisicoQuimico(c.data); }} />}
                  <ItemCard
                    kicker="Campanha FQ"
                    title={formatDateBr(c.data)}
                    meta={`${c.quantidade} ${c.quantidade === 1 ? "poço amostrado" : "poços amostrados"}`}
                    onClick={() => router.push(`/projetos/${projectId}/fisico-quimicos`)}
                  />
                </div>
              ))}
            </div>
          )}
        </section>

        {/* ── RESULTADOS ANALÍTICOS ── */}
        <section>
          <SectionHeader
            id="resultados"
            title="Resultados Analíticos"
            subtitle="Concentração de contaminantes por ponto de amostragem"
            count={campanhasAnaliticas.length}
            action={
              <button onClick={() => router.push(`/projetos/${projectId}/resultados-analiticos`)} className="gs-btn primary">
                {campanhasAnaliticas.length === 0 ? "Lançar resultados" : "Ver resultados"}
              </button>
            }
          />
          {campanhasAnaliticas.length === 0 ? <EmptyState message="Nenhum resultado analítico lançado ainda." /> : (
            <div className={GRID}>
              {campanhasAnaliticas.map((c) => (
                <ItemCard
                  key={c.chave}
                  kicker="Campanha"
                  title={c.chave}
                  meta={`${c.quantidadePocos} ${c.quantidadePocos === 1 ? "poço" : "poços"} · ${c.quantidadeResultados} resultado${c.quantidadeResultados === 1 ? "" : "s"}`}
                  onClick={() => router.push(`/projetos/${projectId}/resultados-analiticos`)}
                />
              ))}
            </div>
          )}
        </section>

        {/* ── TELEMETRIA ── */}
        <section>
          <SectionHeader
            id="telemetria"
            title="Telemetria"
            subtitle="Status e leituras dos equipamentos (HI Tecnologia)"
            count={telemetryDevices.length}
            action={telemetryDevices.length > 0 ? (
              <button
                onClick={async () => {
                  const { error } = await supabase.functions.invoke("test-push", { method: "POST" });
                  if (error) alert("Erro ao enviar teste: " + error.message);
                  else alert("Notificação de teste enviada! Verifique os celulares.");
                }}
                className="gs-btn"
              >
                Testar push
              </button>
            ) : undefined}
          />
          {telemetryDevices.length === 0 ? <EmptyState message="Nenhum equipamento de telemetria vinculado a este projeto." /> : (
            <div className={GRID}>
              {telemetryDevices.map((dev) => (
                <div key={dev.id} className="gs-card flex flex-col" style={{ padding: "16px 18px" }}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="gs-kicker" style={{ fontSize: 10, letterSpacing: 2.4 }}>Equipamento</span>
                    <span className={`gs-chip ${dev.status === "online" ? "ok" : dev.status === "offline" ? "perigo" : ""}`}>
                      <i className={`gs-dot ${dev.status === "online" ? "ok" : dev.status === "offline" ? "perigo" : ""}`} />
                      {dev.status === "online" ? "Online" : dev.status === "offline" ? "Offline" : "Sem dados"}
                    </span>
                  </div>
                  <p style={{ font: "700 15px/1.3 var(--font-display)", color: "var(--vinho)", marginTop: 8 }}>{dev.name}</p>

                  {dev.last_reading?.number_active_alarms > 0 && (
                    <p className="gs-chip aviso" style={{ marginTop: 10, alignSelf: "flex-start" }}>
                      {dev.last_reading.number_active_alarms} alarme{dev.last_reading.number_active_alarms > 1 ? "s" : ""} ativo{dev.last_reading.number_active_alarms > 1 ? "s" : ""}
                    </p>
                  )}
                  {dev.last_reading?.last_activity_at && (
                    <p style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 10 }}>
                      Última atividade: {new Date(dev.last_reading.last_activity_at).toLocaleString("pt-BR")}
                    </p>
                  )}
                  {dev.last_checked_at && (
                    <p style={{ fontSize: 11, color: "var(--muted-2)", marginTop: 3 }}>
                      Checado: {new Date(dev.last_checked_at).toLocaleString("pt-BR")}
                    </p>
                  )}

                  <button
                    onClick={() => refreshTelemetry(dev)}
                    disabled={loadingTelemetry === dev.id}
                    className="gs-btn"
                    style={{ marginTop: "auto", width: "100%", fontSize: 12.5 }}
                  >
                    {loadingTelemetry === dev.id ? "Buscando..." : "Atualizar leitura"}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* ── DOCUMENTOS ── */}
        <section>
          <SectionHeader
            id="docs"
            title="Documentos"
            subtitle="Arquivos disponíveis para consulta em campo"
            count={docs.length}
            action={
              <label className={`gs-btn primary ${uploading ? "opacity-50" : ""}`} style={{ cursor: uploading ? "wait" : "pointer" }}>
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
                </svg>
                {uploading ? "Enviando..." : "Anexar arquivo"}
                <input type="file" className="hidden" onChange={uploadDoc} disabled={uploading} />
              </label>
            }
          />
          {docs.length === 0 ? <EmptyState message="Nenhum documento anexado ainda." /> : (
            <div className={GRID}>
              {docs.map((doc) => (
                <div key={doc.id} className="relative group">
                  <DeleteBtn onClick={(e) => { e.stopPropagation(); deleteDoc(doc.id, doc.name); }} />
                  <ItemCard
                    as="a"
                    href={doc.file_url}
                    kicker="Arquivo"
                    title={doc.name}
                    meta={`${formatSize(doc.file_size)} · ${new Date(doc.created_at).toLocaleDateString("pt-BR")}`}
                  />
                </div>
              ))}
            </div>
          )}
        </section>

        {/* ── WORK ORDERS ── */}
        <section>
          <SectionHeader
            id="wo"
            title="Work Orders"
            subtitle="Checklists de visitas e atividades de campo"
            count={workOrders.length}
            action={!mobile && (
              <button onClick={createWorkOrder} className="gs-btn">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.4" d="M12 4v16m8-8H4" /></svg>
                Nova Work Order
              </button>
            )}
          />
          {workOrders.length === 0 ? <EmptyState message="Nenhum Work Order criado." /> : (
            <div className={GRID}>
              {workOrders.map((wo) => (
                <div key={wo.id} className="relative group">
                  {!mobile && <DeleteBtn onClick={(e) => { e.stopPropagation(); deleteWorkOrder(wo.id, wo.title); }} />}
                  <ItemCard
                    kicker="Work Order"
                    title={wo.title}
                    meta={new Date(wo.created_at).toLocaleDateString("pt-BR")}
                    onClick={() => router.push(`/work-orders/${wo.id}`)}
                  >
                    <span className={`gs-chip ${wo.finalized ? "ok" : "aviso"}`}>{wo.finalized ? "Finalizada" : "Em andamento"}</span>
                  </ItemCard>
                </div>
              ))}
            </div>
          )}
        </section>

        </div>
      </div>
    </AdminShell>
  );
}
