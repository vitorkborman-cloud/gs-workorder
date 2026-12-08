"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { jsPDF } from "jspdf";
import { supabase } from "@/lib/supabase";
import MobileShell from "@/components/layout/MobileShell";
import AdminShell from "@/components/layout/AdminShell";
import { useToast } from "@/components/Toast";
import { RdoStatusBadge } from "@/components/rdo/RdoStatusBadge";
import { RdoAttachmentsPicker, type PdfAttachment } from "@/components/rdo/RdoAttachmentsPicker";
import { Card, Secao, Campo, Chip, Segmentado, FotosBloco, inputCls, SIM_NAO, SIM_NAO_NA, FEITO_NAO_NA } from "@/components/rdo/v3-ui";
import { nomeDoUsuario } from "@/lib/usuario";
import { enviarFotoRdo, urlFotoRdo } from "@/lib/rdo/foto";
import { buildRdoPdfAuto } from "@/lib/pdf/rdo-v2";
import { buildSoilProfilePdf, mergeLayersWithVocReadings } from "@/lib/pdf/soil-profile";
import { buildWaterSamplingPdf } from "@/lib/pdf/water-sampling";
import { mergePdfSources } from "@/lib/pdf/merge";
import { downloadPdfBytes } from "@/lib/pdf/download";
import {
  agruparPorGrupo, buscarAnterioresV3, calcularDiaV3, carregarRdoV3, formatNumero, novoId, parseNumero, respostaCompleta, salvarRdoV3,
  sheqCompleto, SHEQ_VAZIO, TIPOS_VISITA,
  type AnteriorV3, type AtividadeV3, type ChecklistV3, type FotoAtiv, type LeituraV3, type PendenciaV3, type SheqV3,
} from "@/lib/rdo/v3";

// Formulário do RDO v3, em blocos: Atividades · Leituras · Checklist · SHEQ · Encerramento.
// O MESMO componente serve o celular (campo) e o desktop (correções, anexos e PDF).

type Passo = "atividades" | "leituras" | "checklist" | "sheq" | "encerramento";
const PASSOS: { k: Passo; l: string }[] = [
  { k: "atividades", l: "Atividades" },
  { k: "leituras", l: "Leituras" },
  { k: "checklist", l: "Checklist" },
  { k: "sheq", l: "SHEQ" },
  { k: "encerramento", l: "Encerramento" },
];

function dataBr(d: string | null | undefined) {
  if (!d) return "—";
  const [y, m, dia] = d.split("-");
  return `${dia}/${m}/${y}`;
}

export default function RdoV3Editor({ projectId, rdoId, variant }: { projectId: string; rdoId: string; variant: "mobile" | "desktop" }) {
  const router = useRouter();
  const { showToast } = useToast();
  const mobile = variant === "mobile";

  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [projectName, setProjectName] = useState("");
  const [passo, setPasso] = useState<Passo>("atividades");

  const [status, setStatus] = useState("rascunho");
  const [data, setData] = useState("");
  const [preenchidoPor, setPreenchidoPor] = useState("");
  const [usuario, setUsuario] = useState("");
  const [tipoVisita, setTipoVisita] = useState("");
  const [chegada, setChegada] = useState("");
  const [saida, setSaida] = useState("");
  const [equipe, setEquipe] = useState<string[]>([]);
  const [equipeCad, setEquipeCad] = useState<string[]>([]);
  const [outroNome, setOutroNome] = useState("");
  const [atividades, setAtividades] = useState<AtividadeV3[]>([]);
  const [leituras, setLeituras] = useState<LeituraV3[]>([]);
  const [checklist, setChecklist] = useState<ChecklistV3[]>([]);
  const [pendencias, setPendencias] = useState<PendenciaV3[]>([]);
  const [sheq, setSheq] = useState<SheqV3>(SHEQ_VAZIO);
  const [fotoUnidade, setFotoUnidade] = useState<FotoAtiv | null>(null);
  const [comentarios, setComentarios] = useState("");
  const [pdfAttachments, setPdfAttachments] = useState<PdfAttachment[]>([]);
  const [anteriores, setAnteriores] = useState<Record<string, AnteriorV3>>({});
  const [coletas, setColetas] = useState<{ perfis: string[]; fq: string[]; analiticos: number }>({ perfis: [], fq: [], analiticos: 0 });
  const [obsAberto, setObsAberto] = useState<Set<string>>(new Set());
  const [removidas, setRemovidas] = useState<string[]>([]);

  const [saving, setSaving] = useState(false);
  const [gerandoPdf, setGerandoPdf] = useState(false);

  const finalizado = status === "finalizado";

  // ── Carga ────────────────────────────────────────────────────────────────

  useEffect(() => {
    (async () => {
      const c = await carregarRdoV3(projectId, rdoId);
      if (!c) { setNotFound(true); setLoading(false); return; }
      const { data: u } = await supabase.auth.getUser();
      const nome = nomeDoUsuario(u?.user);
      const r = c.rdo;
      setUsuario(nome);
      setProjectName(c.projectName);
      setStatus(r.status || (r.draft ? "rascunho" : "finalizado"));
      setData(r.data || "");
      setPreenchidoPor(r.preenchido_por || nome);
      setTipoVisita(r.tipo_visita || "");
      setChegada(r.inicio || "");
      setSaida(r.fim || "");
      setEquipe(Array.isArray(r.equipe) ? r.equipe : []);
      setEquipeCad(c.equipeCadastrada);
      setComentarios(r.comentarios || "");
      setPdfAttachments(r.pdf_attachments || []);
      setAtividades(c.atividades);
      setLeituras(c.leituras);
      setChecklist(c.checklist);
      setPendencias(c.pendencias);
      setSheq(c.sheq);
      setFotoUnidade(r.foto_unidade?.storagePath
        ? { storagePath: r.foto_unidade.storagePath, legenda: r.foto_unidade.legenda || "", previewUrl: urlFotoRdo(r.foto_unidade.storagePath) }
        : null);
      setLoading(false);
    })();
  }, [projectId, rdoId]);

  // referência de cada ponto (leitura da visita anterior) e coletas do dia
  useEffect(() => {
    if (!data || loading) return;
    let cancel = false;
    buscarAnterioresV3(projectId, data, rdoId).then((a) => { if (!cancel) setAnteriores(a); });
    (async () => {
      const [pf, fq, an] = await Promise.all([
        supabase.from("soil_descriptions").select("nomenclatura_poco, nome_sondagem").eq("project_id", projectId).eq("data", data),
        supabase.from("water_samplings").select("poco").eq("project_id", projectId).eq("data", data),
        supabase.from("analytical_results").select("id", { count: "exact", head: true }).eq("project_id", projectId).eq("data_coleta", data),
      ]);
      if (cancel) return;
      setColetas({
        perfis: (pf.data || []).map((x: any) => x.nomenclatura_poco || x.nome_sondagem || "Perfil"),
        fq: (fq.data || []).map((x: any) => x.poco || "Poço"),
        analiticos: an.count || 0,
      });
    })();
    return () => { cancel = true; };
  }, [projectId, rdoId, data, loading]);

  // ── Derivados ────────────────────────────────────────────────────────────

  const opcoesEquipe = useMemo(() => Array.from(new Set([...equipeCad, ...equipe])), [equipeCad, equipe]);
  const fixas = atividades.filter((a) => a.categoria === "fixa");
  const pontuaisDevidas = atividades.filter((a) => a.categoria === "pontual" && a.devida);
  const pontuaisFuturas = atividades.filter((a) => a.categoria === "pontual" && !a.devida);
  const naoPrevistas = atividades.filter((a) => a.categoria === "nao_prevista");

  const ativObrig = [...fixas, ...pontuaisDevidas];
  const ativOk = ativObrig.filter((a) => a.realizado !== null).length;
  const leitFeitas = leituras.filter((l) => l.nao_coletado || l.valor.trim() || (l.somente_hmi && l.valor_hmi.trim())).length;
  const chkOk = checklist.filter(respostaCompleta).length;
  const sheqOk = [sheq.acesso_liberado, sheq.vazamentos, sheq.equipamentos_quebrados, sheq.wpi, sheq.lrma].filter((v) => v !== null).length;

  const progresso: Record<Passo, { feito: number; total: number } | null> = {
    atividades: { feito: ativOk, total: ativObrig.length },
    leituras: { feito: leitFeitas, total: leituras.length },
    checklist: { feito: chkOk, total: checklist.length },
    sheq: { feito: sheqOk, total: 5 },
    encerramento: null,
  };

  // ── Mutadores ────────────────────────────────────────────────────────────

  const updAtiv = (id: string, patch: Partial<AtividadeV3>) => setAtividades((p) => p.map((a) => (a.id === id ? { ...a, ...patch } : a)));
  const updLeit = (id: string, patch: Partial<LeituraV3>) => setLeituras((p) => p.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  const updChk = (id: string, patch: Partial<ChecklistV3>) => setChecklist((p) => p.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  const updPend = (id: string, patch: Partial<PendenciaV3>) => setPendencias((p) => p.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const toggleLista = (lista: string[], nome: string) => (lista.includes(nome) ? lista.filter((n) => n !== nome) : [...lista, nome]);
  const toggleObs = (id: string) => setObsAberto((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  function addPendencia(titulo = "") {
    setPendencias((p) => [...p, { id: novoId(), titulo, descricao: "", nova: true, origem_rdo_id: rdoId, data_origem: data, resolvida: false, obs_conclusao: "" }]);
    if (!titulo) return;
    showToast("Pendência criada. Complete em Pendências, na aba Atividades.", "success");
  }

  function addNaoPrevista() {
    setAtividades((p) => [...p, { id: novoId(), categoria: "nao_prevista", fixa_id: null, tarefa_id: null, titulo: "", realizado: true, obs: "", responsaveis: [], fotos: [], ordem: p.length + 1 }]);
  }

  function marcarTodosSim(ids: string[]) {
    setChecklist((p) => p.map((c) => (ids.includes(c.id) ? { ...c, respostas: c.respostas.map((r) => ({ ...r, valor: r.valor ?? "sim" })) } : c)));
  }

  // ── Fotos ────────────────────────────────────────────────────────────────

  async function adicionarFotosAtiv(id: string, arquivos: File[]) {
    for (const file of arquivos) {
      const tmp = novoId();
      setAtividades((p) => p.map((a) => (a.id === id ? { ...a, fotos: [...a.fotos, { id: tmp, storagePath: "", legenda: "", previewUrl: URL.createObjectURL(file), uploading: true }] } : a)));
      try {
        const path = await enviarFotoRdo(projectId, data, file);
        setAtividades((p) => p.map((a) => (a.id === id ? { ...a, fotos: a.fotos.map((f) => (f.id === tmp ? { ...f, storagePath: path, uploading: false } : f)) } : a)));
      } catch (err: any) {
        setAtividades((p) => p.map((a) => (a.id === id ? { ...a, fotos: a.fotos.filter((f) => f.id !== tmp) } : a)));
        showToast("Erro ao enviar a foto: " + (err?.message ?? err), "error");
      }
    }
  }

  function removerFotoAtiv(id: string, i: number) {
    setAtividades((p) => p.map((a) => {
      if (a.id !== id) return a;
      const f = a.fotos[i];
      if (f?.storagePath) setRemovidas((r) => [...r, f.storagePath]);
      return { ...a, fotos: a.fotos.filter((_, k) => k !== i) };
    }));
  }

  async function trocarFotoUnidade(arquivos: File[]) {
    const file = arquivos[0];
    if (!file) return;
    const tmp = novoId();
    if (fotoUnidade?.storagePath) setRemovidas((r) => [...r, fotoUnidade.storagePath]);
    setFotoUnidade({ id: tmp, storagePath: "", legenda: "", previewUrl: URL.createObjectURL(file), uploading: true });
    try {
      const path = await enviarFotoRdo(projectId, data, file);
      setFotoUnidade({ id: tmp, storagePath: path, legenda: "", previewUrl: urlFotoRdo(path) });
    } catch (err: any) {
      setFotoUnidade(null);
      showToast("Erro ao enviar a foto: " + (err?.message ?? err), "error");
    }
  }

  // ── Gravação ─────────────────────────────────────────────────────────────

  const persistir = useCallback(async (finalizar: boolean): Promise<boolean> => {
    const subindo = atividades.some((a) => a.fotos.some((f) => f.uploading)) || fotoUnidade?.uploading;
    if (subindo) { showToast("Aguarde o envio das fotos terminar.", "error"); return false; }
    setSaving(true);
    try {
      const novoStatus = finalizar || status === "finalizado" ? "finalizado" : "rascunho";
      await salvarRdoV3({
        rdoId, projectId, data, usuario,
        cabecalho: {
          data, formato: "v3", inicio: chegada, fim: saida, tipo_visita: tipoVisita || null, preenchido_por: preenchidoPor, equipe,
          comentarios, sheq_v3: sheq,
          foto_unidade: fotoUnidade?.storagePath ? { storagePath: fotoUnidade.storagePath, legenda: fotoUnidade.legenda } : null,
          clima: [], envolvidos: [], assinaturas: [], fotos: [], atividades: [],
          sheq: { incidente: sheq.vazamentos === "sim" ? "Sim" : "Não", incidenteObs: sheq.obs, vazamento: sheq.vazamentos === "sim" ? "Sim" : "Não", vazamentoObs: "" },
          draft: novoStatus !== "finalizado", status: novoStatus,
        },
        atividades, leituras, checklist, pendencias,
      });
      if (removidas.length) {
        await supabase.storage.from("rdo-photos").remove(removidas).catch(() => {});
        setRemovidas([]);
      }
      setStatus(novoStatus);
      return true;
    } catch (err: any) {
      showToast("Erro ao salvar: " + (err?.message ?? String(err)), "error");
      return false;
    } finally {
      setSaving(false);
    }
  }, [atividades, leituras, checklist, pendencias, sheq, fotoUnidade, status, data, chegada, saida, tipoVisita, preenchidoPor, equipe, comentarios, usuario, removidas, rdoId, projectId, showToast]);

  async function salvarRascunho() {
    if (await persistir(false)) showToast(finalizado ? "Alterações salvas." : "Rascunho salvo.", "success");
  }

  async function finalizar() {
    const faltas: { passo: Passo; txt: string }[] = [];
    const fxs = fixas.filter((a) => a.realizado === null).length;
    if (fxs) faltas.push({ passo: "atividades", txt: `${fxs} atividade(s) fixa(s) sem resposta` });
    const pts = pontuaisDevidas.filter((a) => a.realizado === null).length;
    if (pts) faltas.push({ passo: "atividades", txt: `${pts} atividade(s) pontual(is) sem resposta` });
    const chk = checklist.length - chkOk;
    if (chk) faltas.push({ passo: "checklist", txt: `${chk} item(ns) do checklist sem resposta completa` });
    if (!sheqCompleto(sheq)) faltas.push({ passo: "sheq", txt: `SHEQ incompleto (${sheqOk} de 5 respondidos)` });
    if (faltas.length > 0) {
      setPasso(faltas[0].passo);
      alert("Para finalizar, falta:\n\n• " + faltas.map((f) => f.txt).join("\n• "));
      return;
    }
    const avisos: string[] = [];
    const semLeitura = leituras.length - leitFeitas;
    if (semLeitura > 0) avisos.push(`${semLeitura} leitura(s) sem valor (nem "não coletado").`);
    const neg = leituras.filter((l) => calcularDiaV3(l, l.ponto_id ? anteriores[l.ponto_id]?.valor : undefined)?.alerta);
    if (neg.length) avisos.push(`Atenção em: ${neg.slice(0, 5).map((l) => l.nome).join(", ")}${neg.length > 5 ? "…" : ""}.`);
    if (!confirm(avisos.length ? `${avisos.join("\n")}\n\nFinalizar mesmo assim?` : "Finalizar o RDO?")) return;
    if (await persistir(true)) {
      showToast("RDO finalizado.", "success");
      if (mobile) router.push(`/mobile/projetos/${projectId}/rdo`);
    }
  }

  // ── Desktop: anexos e PDF ────────────────────────────────────────────────

  async function atualizarAnexos(next: PdfAttachment[]) {
    setPdfAttachments(next);
    await supabase.from("rdo_reports").update({ pdf_attachments: next }).eq("id", rdoId);
  }

  async function gerarPDF() {
    setGerandoPdf(true);
    try {
      if (!(await persistir(false))) return;
      const { data: rdo } = await supabase.from("rdo_reports").select("*").eq("id", rdoId).single();
      if (!rdo) return;
      const sources: (jsPDF | Uint8Array)[] = [await buildRdoPdfAuto({ rdo, projectName, projectId })];
      for (const att of (rdo.pdf_attachments || []) as PdfAttachment[]) {
        if (att.tipo === "soil_description") {
          const { data: solo } = await supabase.from("soil_descriptions").select("*").eq("id", att.id).single();
          if (solo) sources.push(await buildSoilProfilePdf({ data: solo, layers: mergeLayersWithVocReadings(solo.layers || [], solo.voc_readings || [], solo.profundidade_total), vocReadings: solo.voc_readings || [] }));
        } else if (att.tipo === "water_sampling") {
          const { data: amostra } = await supabase.from("water_samplings").select("*").eq("id", att.id).single();
          if (amostra) sources.push(await buildWaterSamplingPdf({ amostra, projectName }));
        }
      }
      downloadPdfBytes(await mergePdfSources(sources), `RDO_${projectName}_${rdo.data}.pdf`);
    } catch (err) {
      console.error(err);
      showToast("Erro ao gerar o PDF. Verifique o console.", "error");
    } finally {
      setGerandoPdf(false);
    }
  }

  // ── Render ───────────────────────────────────────────────────────────────

  const shell = (title: string, children: React.ReactNode, subtitle?: string) =>
    mobile ? (
      <MobileShell title={title} subtitle={subtitle} backHref={`/mobile/projetos/${projectId}/rdo`}>{children}</MobileShell>
    ) : (
      <AdminShell>{children}</AdminShell>
    );

  if (loading) return shell("Carregando", <div className="p-10 text-center text-gray-500 animate-pulse">Carregando RDO...</div>);
  if (notFound) return shell("Não encontrado", <div className="p-10 text-center text-gray-500">RDO não encontrado.</div>);

  const idxPasso = PASSOS.findIndex((p) => p.k === passo);
  const proximo = () => { setPasso(PASSOS[Math.min(PASSOS.length - 1, idxPasso + 1)].k); if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" }); };
  const anterior = () => { setPasso(PASSOS[Math.max(0, idxPasso - 1)].k); if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" }); };

  // ── Peças de cada bloco ──

  const cartaoAtividade = (a: AtividadeV3, opts?: { responsaveis?: boolean; titulo?: boolean }) => (
    <div key={a.id} className="rounded-2xl border border-[#e2dde0] bg-white p-3 space-y-2">
      <div className="flex items-start justify-between gap-3">
        {opts?.titulo ? (
          <input type="text" value={a.titulo} onChange={(e) => updAtiv(a.id, { titulo: e.target.value })} placeholder="O que foi feito" className={inputCls} />
        ) : (
          <div style={{ minWidth: 0 }}>
            <p style={{ font: "700 14px/1.3 var(--font-display)", color: "var(--vinho)" }}>{a.titulo}</p>
            {a.categoria === "pontual" && a.data_prevista && <p style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 3 }}>Prevista para {dataBr(a.data_prevista)}</p>}
          </div>
        )}
        {opts?.titulo ? (
          <button type="button" onClick={() => setAtividades((p) => p.filter((x) => x.id !== a.id))} className="text-red-500 px-1" aria-label="Remover">✕</button>
        ) : (
          <Segmentado valor={a.realizado === null ? null : a.realizado ? "sim" : "nao"} opcoes={SIM_NAO} onChange={(v) => updAtiv(a.id, { realizado: v === null ? null : v === "sim" })} />
        )}
      </div>
      {opts?.responsaveis && opcoesEquipe.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {opcoesEquipe.map((n) => <Chip key={n} pequeno ativo={a.responsaveis.includes(n)} onClick={() => updAtiv(a.id, { responsaveis: toggleLista(a.responsaveis, n) })}>{n}</Chip>)}
        </div>
      )}
      <input
        type="text"
        value={a.obs}
        onChange={(e) => updAtiv(a.id, { obs: e.target.value })}
        placeholder={a.realizado === false ? "Motivo / observação" : "Observação (opcional)"}
        className={inputCls}
      />
      <FotosBloco
        fotos={a.fotos}
        onAdicionar={(f) => adicionarFotosAtiv(a.id, f)}
        onRemover={(i) => removerFotoAtiv(a.id, i)}
        onLegenda={(i, t) => updAtiv(a.id, { fotos: a.fotos.map((f, k) => (k === i ? { ...f, legenda: t } : f)) })}
      />
      {(a.realizado === false || opts?.titulo) && (
        <button type="button" onClick={() => addPendencia(a.titulo || "Pendência")} className="text-[11px] font-bold" style={{ color: "var(--verde-esc)" }}>
          ↳ Criar pendência para a próxima visita
        </button>
      )}
    </div>
  );

  const cartaoLeitura = (l: LeituraV3) => {
    const ant = l.ponto_id ? anteriores[l.ponto_id] : undefined;
    const dia = calcularDiaV3(l, ant?.valor);
    const mostraObs = obsAberto.has(l.id) || !!l.obs;
    return (
      <div key={l.id} className="rounded-2xl border border-[#e2dde0] bg-white p-3">
        <div className="flex items-baseline justify-between gap-2">
          <div style={{ minWidth: 0 }}>
            <p style={{ font: "700 14px/1.25 var(--font-display)", color: "var(--vinho)" }}>{l.nome}</p>
            {(l.ponto || l.linha) && <p style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 2 }}>{[l.ponto, l.linha].filter(Boolean).join(" · ")}</p>}
          </div>
          {!l.somente_hmi && (
            <p style={{ fontSize: 11, color: "var(--muted-2)", textAlign: "right", flexShrink: 0 }}>
              {ant ? `ant.: ${formatNumero(ant.valor)} ${l.unidade} (${dataBr(ant.data).slice(0, 5)})` : "sem leitura anterior"}
            </p>
          )}
        </div>
        {l.instrucao && <p style={{ fontSize: 11, color: "#9a6b12", marginTop: 4 }}>{l.instrucao}</p>}

        <div className={`grid gap-2 mt-2 ${l.tem_hmi || l.somente_hmi ? "grid-cols-2" : "grid-cols-1"}`}>
          {!l.somente_hmi && (
            <div>
              <span className="gs-kicker" style={{ fontSize: 9, letterSpacing: 1.8, color: "var(--muted)" }}>Instrumento</span>
              <div className="flex items-center gap-1.5 mt-1">
                <input
                  type="text" inputMode="decimal" value={l.nao_coletado ? "" : l.valor} disabled={l.nao_coletado}
                  onChange={(e) => updLeit(l.id, { valor: e.target.value })}
                  placeholder={l.nao_coletado ? "não coletado" : "0"}
                  className={`${inputCls} text-right font-semibold disabled:bg-gray-50 disabled:text-gray-400`}
                />
                <span className="text-xs text-gray-500 shrink-0 w-9">{l.unidade}</span>
              </div>
            </div>
          )}
          {(l.tem_hmi || l.somente_hmi) && (
            <div>
              <span className="gs-kicker" style={{ fontSize: 9, letterSpacing: 1.8, color: "var(--muted)" }}>HMI{l.tag_telemetria ? ` · ${l.tag_telemetria}` : ""}</span>
              <div className="flex items-center gap-1.5 mt-1">
                <input
                  type="text" inputMode="decimal" value={l.valor_hmi}
                  onChange={(e) => updLeit(l.id, { valor_hmi: e.target.value })}
                  placeholder="0"
                  className={`${inputCls} text-right font-semibold`}
                />
                <span className="text-xs text-gray-500 shrink-0 w-9">{l.somente_hmi ? l.unidade : ""}</span>
              </div>
            </div>
          )}
        </div>

        {l.tipo === "estoque" && (
          <div className="flex items-center gap-2 mt-2">
            <span className="text-xs text-gray-500 shrink-0">Reposto</span>
            <input type="text" inputMode="decimal" value={l.reposto} onChange={(e) => updLeit(l.id, { reposto: e.target.value })} placeholder="0" className={`${inputCls} text-right`} />
            <span className="text-xs text-gray-500 shrink-0 w-9">{l.unidade}</span>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 mt-2">
          <div className="flex gap-2">
            {!l.somente_hmi && (
              <button
                type="button"
                onClick={() => updLeit(l.id, { nao_coletado: !l.nao_coletado, valor: "" })}
                className={`text-[11px] font-bold px-2.5 py-1.5 rounded-lg border active:scale-95 ${l.nao_coletado ? "bg-gray-700 text-white border-gray-700" : "bg-white text-gray-500 border-gray-200"}`}
              >
                Não coletado
              </button>
            )}
            <button type="button" onClick={() => toggleObs(l.id)} className="text-[11px] font-bold px-2.5 py-1.5 rounded-lg border border-gray-200 text-gray-500">
              {mostraObs ? "Ocultar obs." : "+ Obs."}
            </button>
          </div>
          {dia && (
            <p className={`text-xs font-medium text-right ${dia.alerta ? "text-amber-700" : "text-[#4b7a1c]"}`}>
              {dia.rotulo}: {formatNumero(dia.valor)} {l.unidade}
            </p>
          )}
        </div>
        {dia?.alerta && <p className="text-[11px] text-amber-700 mt-1">⚠ {dia.alerta}</p>}
        {mostraObs && <input type="text" value={l.obs} onChange={(e) => updLeit(l.id, { obs: e.target.value })} placeholder="Observação" className={`${inputCls} mt-2`} />}
      </div>
    );
  };

  const cartaoChecklist = (c: ChecklistV3) => {
    const mostraObs = obsAberto.has(c.id) || !!c.obs;
    const completo = respostaCompleta(c);
    return (
      <div key={c.id} className={`rounded-2xl border bg-white p-3 ${completo ? "border-[#e2dde0]" : "border-[#e2dde0]"}`}>
        <div className="flex items-start justify-between gap-2">
          <div style={{ minWidth: 0 }}>
            <p style={{ font: "700 14px/1.3 var(--font-display)", color: "var(--vinho)" }}>{c.nome}</p>
            {c.tag && <p style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 2 }}>{c.tag}</p>}
          </div>
          {completo && (c.respostas.some((r) => r.valor === "nao")
            ? <span className="gs-chip aviso shrink-0">Com “Não”</span>
            : <span className="gs-chip ok shrink-0">Ok</span>)}
        </div>
        {c.verificacoes && <p style={{ fontSize: 11, color: "var(--muted-2)", marginTop: 6 }}>{c.verificacoes}</p>}
        <div className="space-y-2 mt-3">
          {c.respostas.map((r, i) => (
            <div key={r.rotulo} className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-[#2e2a2c]">{r.rotulo}</span>
              <Segmentado
                pequeno valor={r.valor} opcoes={SIM_NAO_NA}
                onChange={(v) => updChk(c.id, { respostas: c.respostas.map((x, k) => (k === i ? { ...x, valor: v } : x)) })}
              />
            </div>
          ))}
        </div>
        <div className="mt-2">
          <button type="button" onClick={() => toggleObs(c.id)} className="text-[11px] font-bold px-2.5 py-1.5 rounded-lg border border-gray-200 text-gray-500">
            {mostraObs ? "Ocultar obs." : "+ Obs."}
          </button>
          {mostraObs && <input type="text" value={c.obs} onChange={(e) => updChk(c.id, { obs: e.target.value })} placeholder="Observação" className={`${inputCls} mt-2`} />}
        </div>
      </div>
    );
  };

  // ── Conteúdo por bloco ──

  const blocoAtividades = (
    <div className="space-y-4">
      <Secao titulo="Visita">
        <div className="space-y-3">
          <div>
            <span className="gs-kicker" style={{ fontSize: 10, letterSpacing: 2, color: "var(--muted)", display: "block", marginBottom: 8 }}>Tipo de visita</span>
            <div className="flex flex-wrap gap-2">
              {TIPOS_VISITA.map((t) => <Chip key={t.v} ativo={tipoVisita === t.v} onClick={() => setTipoVisita(tipoVisita === t.v ? "" : t.v)}>{t.l}</Chip>)}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Campo label="Chegada"><input type="time" value={chegada} onChange={(e) => setChegada(e.target.value)} className={inputCls} /></Campo>
            <Campo label="Saída"><input type="time" value={saida} onChange={(e) => setSaida(e.target.value)} className={inputCls} /></Campo>
          </div>
          <div>
            <span className="gs-kicker" style={{ fontSize: 10, letterSpacing: 2, color: "var(--muted)", display: "block", marginBottom: 8 }}>Equipe em campo</span>
            <div className="flex flex-wrap gap-2">
              {opcoesEquipe.length === 0 && <p className="text-xs text-gray-400">Nenhum nome cadastrado. Cadastre em Configurar RDO ou adicione abaixo.</p>}
              {opcoesEquipe.map((n) => <Chip key={n} ativo={equipe.includes(n)} onClick={() => setEquipe(toggleLista(equipe, n))}>{n}</Chip>)}
            </div>
            <div className="flex gap-2 mt-2">
              <input type="text" value={outroNome} onChange={(e) => setOutroNome(e.target.value)} placeholder="Outro nome" className={inputCls}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); const n = outroNome.trim(); if (n && !equipe.includes(n)) setEquipe([...equipe, n]); setOutroNome(""); } }} />
              <button type="button" onClick={() => { const n = outroNome.trim(); if (n && !equipe.includes(n)) setEquipe([...equipe, n]); setOutroNome(""); }} className="shrink-0 px-4 rounded-xl bg-gray-100 text-sm font-bold text-gray-600">+</button>
            </div>
          </div>
        </div>
      </Secao>

      {fixas.length > 0 && (
        <Secao titulo="Atividades fixas" subtitulo="Realizadas em todas as visitas">
          <div className="space-y-2">{fixas.map((a) => cartaoAtividade(a))}</div>
        </Secao>
      )}

      <Secao titulo="Atividades pontuais" subtitulo="Programadas antes da visita">
        {pontuaisDevidas.length === 0 && pontuaisFuturas.length === 0 && <p className="text-sm text-gray-400">Nenhuma atividade pontual programada.</p>}
        <div className="space-y-2">{pontuaisDevidas.map((a) => cartaoAtividade(a))}</div>
        {pontuaisFuturas.length > 0 && (
          <details className="mt-3">
            <summary className="text-xs font-bold text-gray-500 cursor-pointer">Programadas para depois ({pontuaisFuturas.length})</summary>
            <div className="space-y-2 mt-2">{pontuaisFuturas.map((a) => cartaoAtividade(a))}</div>
          </details>
        )}
      </Secao>

      <Secao titulo="Atividades não previstas" subtitulo="Identificadas em campo durante a visita">
        <div className="space-y-2">{naoPrevistas.map((a) => cartaoAtividade(a, { titulo: true, responsaveis: true }))}</div>
        <button type="button" onClick={addNaoPrevista} className="mt-3 w-full py-3 rounded-xl border-2 border-dashed border-gray-300 text-sm font-bold text-gray-500 active:scale-[0.98]">
          + Adicionar atividade não prevista
        </button>
      </Secao>

      <Secao titulo="Pendências" subtitulo="Para as próximas visitas">
        <div className="space-y-2">
          {pendencias.filter((p) => !p.nova).map((p) => (
            <div key={p.id} className="rounded-2xl border border-[#e2dde0] bg-white p-3 space-y-2">
              <div className="flex items-start justify-between gap-3">
                <div style={{ minWidth: 0 }}>
                  <p style={{ font: "700 14px/1.3 var(--font-display)", color: "var(--vinho)" }}>{p.titulo}</p>
                  <p style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 3 }}>Em aberto desde {dataBr(p.data_origem)}{p.descricao ? ` · ${p.descricao}` : ""}</p>
                </div>
                <Chip ativo={p.resolvida} onClick={() => updPend(p.id, { resolvida: !p.resolvida })}>{p.resolvida ? "Resolvida" : "Resolver"}</Chip>
              </div>
              {p.resolvida && <input type="text" value={p.obs_conclusao} onChange={(e) => updPend(p.id, { obs_conclusao: e.target.value })} placeholder="Como foi resolvida (opcional)" className={inputCls} />}
            </div>
          ))}
          {pendencias.filter((p) => p.nova).map((p) => (
            <div key={p.id} className="rounded-2xl border border-[#80b02d]/40 bg-[#80b02d]/5 p-3 space-y-2">
              <div className="flex gap-2">
                <input type="text" value={p.titulo} onChange={(e) => updPend(p.id, { titulo: e.target.value })} placeholder="Nova pendência" className={inputCls} />
                <button type="button" onClick={() => setPendencias((x) => x.filter((y) => y.id !== p.id))} className="text-red-500 px-1" aria-label="Remover">✕</button>
              </div>
              <input type="text" value={p.descricao} onChange={(e) => updPend(p.id, { descricao: e.target.value })} placeholder="Detalhe (opcional)" className={inputCls} />
            </div>
          ))}
        </div>
        <button type="button" onClick={() => addPendencia()} className="mt-3 w-full py-3 rounded-xl border-2 border-dashed border-gray-300 text-sm font-bold text-gray-500 active:scale-[0.98]">
          + Adicionar pendência
        </button>
      </Secao>
    </div>
  );

  const blocoLeituras = (
    <div className="space-y-4">
      {leituras.length === 0 && <Card><p className="text-sm text-gray-400">Nenhum ponto de leitura cadastrado neste projeto. Cadastre em Configurar RDO (desktop).</p></Card>}
      {agruparPorGrupo(leituras).map((g) => (
        <Secao key={g.grupo} titulo={g.grupo} subtitulo={`${g.itens.filter((l) => l.nao_coletado || l.valor.trim() || (l.somente_hmi && l.valor_hmi.trim())).length} de ${g.itens.length} lançadas`}>
          <div className="space-y-2">{g.itens.map(cartaoLeitura)}</div>
        </Secao>
      ))}
    </div>
  );

  const blocoChecklist = (
    <div className="space-y-4">
      {checklist.length === 0 && <Card><p className="text-sm text-gray-400">Nenhum equipamento no checklist deste projeto. Cadastre em Configurar RDO (desktop).</p></Card>}
      {agruparPorGrupo(checklist.map((c) => ({ ...c, grupo: c.linha || "Geral" }))).map((g) => (
        <Secao
          key={g.grupo}
          titulo={g.grupo}
          subtitulo={`${g.itens.filter(respostaCompleta).length} de ${g.itens.length} completos`}
          direita={<button type="button" onClick={() => marcarTodosSim(g.itens.map((c) => c.id))} className="gs-btn" style={{ padding: "7px 12px", fontSize: 11.5 }}>Tudo Sim</button>}
        >
          <div className="space-y-2">{g.itens.map((c) => cartaoChecklist(checklist.find((x) => x.id === c.id)!))}</div>
        </Secao>
      ))}
    </div>
  );

  const linhaSheq = (rotulo: string, ajuda: string, valor: any, opcoes: any, onChange: (v: any) => void) => (
    <div className="flex items-center justify-between gap-3 py-2.5 border-b border-[#efeaed] last:border-0">
      <div style={{ minWidth: 0 }}>
        <p className="text-sm font-semibold text-[#2e2a2c]">{rotulo}</p>
        {ajuda && <p style={{ fontSize: 11.5, color: "var(--muted)" }}>{ajuda}</p>}
      </div>
      <Segmentado valor={valor} opcoes={opcoes} onChange={onChange} />
    </div>
  );

  const blocoSheq = (
    <Secao titulo="SHEQ">
      {linhaSheq("Acesso liberado", "", sheq.acesso_liberado, SIM_NAO, (v) => setSheq((x) => ({ ...x, acesso_liberado: v })))}
      {linhaSheq("Vazamentos", "", sheq.vazamentos, [{ v: "sim", l: "Sim", tom: "ruim" }, { v: "nao", l: "Não", tom: "ok" }], (v) => setSheq((x) => ({ ...x, vazamentos: v })))}
      {linhaSheq("Instrumentos / equipamentos quebrados", "", sheq.equipamentos_quebrados, [{ v: "sim", l: "Sim", tom: "ruim" }, { v: "nao", l: "Não", tom: "ok" }], (v) => setSheq((x) => ({ ...x, equipamentos_quebrados: v })))}
      {linhaSheq("WPI", "", sheq.wpi, FEITO_NAO_NA, (v) => setSheq((x) => ({ ...x, wpi: v })))}
      {linhaSheq("LRMA", "", sheq.lrma, FEITO_NAO_NA, (v) => setSheq((x) => ({ ...x, lrma: v })))}
      <textarea value={sheq.obs} onChange={(e) => setSheq((x) => ({ ...x, obs: e.target.value }))} rows={3} placeholder="Observações de SHEQ (descreva vazamentos, quebras, etc.)" className={`${inputCls} mt-3`} />
    </Secao>
  );

  const blocoEncerramento = (
    <div className="space-y-4">
      <Secao titulo="Coletas do dia" subtitulo="Registradas no sistema nesta data">
        {coletas.perfis.length + coletas.fq.length + coletas.analiticos === 0 ? (
          <p className="text-sm text-gray-400">Nenhum perfil, físico-químico ou resultado analítico lançado em {dataBr(data)}.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {coletas.perfis.map((n, i) => <span key={`p${i}`} className="gs-chip vinho">Perfil {n}</span>)}
            {coletas.fq.map((n, i) => <span key={`f${i}`} className="gs-chip vinho">Físico-químico {n}</span>)}
            {coletas.analiticos > 0 && <span className="gs-chip vinho">{coletas.analiticos} resultado(s) analítico(s)</span>}
          </div>
        )}
      </Secao>

      <Secao titulo="Foto da unidade" subtitulo="Ao término da visita (opcional)">
        {fotoUnidade?.previewUrl && (
          <div className="relative rounded-2xl overflow-hidden border border-[#e2dde0] mb-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={fotoUnidade.previewUrl} alt="Unidade" className="w-full max-h-72 object-cover" />
            {fotoUnidade.uploading && <div className="absolute inset-0 bg-black/40 flex items-center justify-center text-white text-xs font-bold">Enviando...</div>}
            <button type="button" onClick={() => { if (fotoUnidade.storagePath) setRemovidas((r) => [...r, fotoUnidade.storagePath]); setFotoUnidade(null); }} className="absolute top-2 right-2 bg-black/60 text-white w-7 h-7 rounded-full text-xs" aria-label="Remover foto">✕</button>
          </div>
        )}
        <FotosBloco fotos={[]} max={1} onAdicionar={trocarFotoUnidade} onRemover={() => {}} onLegenda={() => {}} />
      </Secao>

      <Secao titulo="Observações">
        <textarea value={comentarios} onChange={(e) => setComentarios(e.target.value)} rows={4} placeholder="Notas gerais da visita" className={inputCls} />
      </Secao>

      {!mobile && (
        <Secao titulo="Anexar relatórios ao PDF">
          <RdoAttachmentsPicker projectId={projectId} attachments={pdfAttachments} onChange={atualizarAnexos} />
        </Secao>
      )}
    </div>
  );

  const corpo = { atividades: blocoAtividades, leituras: blocoLeituras, checklist: blocoChecklist, sheq: blocoSheq, encerramento: blocoEncerramento }[passo];

  const ultimo = idxPasso === PASSOS.length - 1;

  const conteudo = (
    <div className={mobile ? "space-y-4 pb-28" : "space-y-5"}>
      <Card>
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="gs-kicker">{projectName}</p>
            <p style={{ font: "800 20px/1.2 var(--font-display)", color: "var(--vinho)", marginTop: 8 }}>Relatório Diário de Obra</p>
          </div>
          <RdoStatusBadge status={status} />
        </div>
        <div className="grid grid-cols-2 gap-3 mt-3">
          <Campo label="Data"><input type="date" value={data} onChange={(e) => setData(e.target.value)} className={inputCls} /></Campo>
          <Campo label="Preenchido por"><input type="text" value={preenchidoPor} onChange={(e) => setPreenchidoPor(e.target.value)} className={inputCls} /></Campo>
        </div>
      </Card>

      {/* Blocos */}
      <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1" style={{ scrollbarWidth: "none" }}>
        {PASSOS.map((p) => {
          const pr = progresso[p.k];
          const ok = pr ? pr.total > 0 && pr.feito >= pr.total : false;
          const ativo = passo === p.k;
          return (
            <button
              key={p.k}
              type="button"
              onClick={() => setPasso(p.k)}
              className={`shrink-0 rounded-full border px-3.5 py-2 text-xs font-bold transition active:scale-95 flex items-center gap-1.5 ${ativo ? "bg-[#381d2a] text-white border-[#381d2a]" : "bg-white text-[#6e6268] border-[#e2dde0]"}`}
            >
              {p.l}
              {pr && pr.total > 0 && (
                <span className={`rounded-full px-1.5 py-0.5 text-[10px] ${ativo ? "bg-white/20" : ok ? "bg-[#eef4e4] text-[#5f8a1e]" : "bg-[#f3eef1]"}`}>{pr.feito}/{pr.total}</span>
              )}
            </button>
          );
        })}
      </div>

      {corpo}

      {/* Ações */}
      {mobile ? (
        <div className="fixed bottom-0 left-0 right-0 backdrop-blur-md p-4 border-t flex gap-2 z-40 max-w-md mx-auto" style={{ background: "color-mix(in srgb, var(--bg) 92%, transparent)", borderColor: "var(--line)" }}>
          <button type="button" onClick={salvarRascunho} disabled={saving} className="gs-btn" style={{ height: 48, flex: 1 }}>{saving ? "Salvando..." : finalizado ? "Salvar" : "Salvar rascunho"}</button>
          {!ultimo ? (
            <button type="button" onClick={proximo} className="gs-btn primary" style={{ height: 48, flex: 1 }}>Próximo →</button>
          ) : !finalizado ? (
            <button type="button" onClick={finalizar} disabled={saving} className="gs-btn verde" style={{ height: 48, flex: 1 }}>Finalizar RDO</button>
          ) : null}
        </div>
      ) : (
        <div className="sticky bottom-24 flex gap-3 justify-between rounded-2xl p-3 gs-card" style={{ boxShadow: "0 14px 30px -14px #381d2a55" }}>
          <div className="flex gap-2">
            <button type="button" onClick={() => router.push(`/projetos/${projectId}`)} className="gs-btn">Voltar</button>
            {idxPasso > 0 && <button type="button" onClick={anterior} className="gs-btn">← Anterior</button>}
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={salvarRascunho} disabled={saving} className="gs-btn">{saving ? "Salvando..." : finalizado ? "Salvar alterações" : "Salvar rascunho"}</button>
            {!ultimo && <button type="button" onClick={proximo} className="gs-btn primary">Próximo →</button>}
            {!finalizado && <button type="button" onClick={finalizar} disabled={saving} className="gs-btn verde">Finalizar</button>}
            <button type="button" onClick={gerarPDF} disabled={gerandoPdf || saving} className="gs-btn">{gerandoPdf ? "Gerando..." : "Baixar PDF"}</button>
          </div>
        </div>
      )}
    </div>
  );

  return mobile ? shell("Relatório Diário", <div>{conteudo}</div>, dataBr(data)) : shell("", <div className="max-w-3xl mx-auto">{conteudo}</div>);
}
