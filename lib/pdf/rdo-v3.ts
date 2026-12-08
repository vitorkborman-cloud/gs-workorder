import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { supabase } from "@/lib/supabase";
import { BRAND_PURPLE, BRAND_GREEN, generateWhiteLogoBase64, getLogoSize, drawHeaderBar, drawFooterPageNumbers } from "./brand";
import { buildRdoCoverBytes, formatPeriodoAbreviado } from "./cover";
import { mergePdfSources } from "./merge";
import { DOC_CONTROL, formatDocControl } from "./doc-control";
import { buscarAnterioresV3, calcularDiaV3, agruparPorGrupo, formatNumero } from "@/lib/rdo/v3";

function dataBr(d: string | null | undefined) {
  if (!d) return "—";
  const [y, m, dia] = d.split("-");
  return `${dia}/${m}/${y}`;
}

const NOME_TIPO: Record<string, string> = { rotina: "Rotina", amostragem: "Amostragem", corretiva: "Corretiva", emergencia: "Emergência" };
const SN: Record<string, string> = { sim: "Sim", nao: "Não", na: "N/A", feito: "Feito" };

async function imagemBase64(path: string): Promise<string | null> {
  try {
    const { data: ud } = supabase.storage.from("rdo-photos").getPublicUrl(path);
    const blob = await (await fetch(ud.publicUrl)).blob();
    return await new Promise<string>((res, rej) => { const r = new FileReader(); r.onloadend = () => res(r.result as string); r.onerror = rej; r.readAsDataURL(blob); });
  } catch { return null; }
}

export async function buildRdoV3Pdf(input: { rdo: any; projectName: string; projectId: string }): Promise<Uint8Array> {
  const { rdo, projectName, projectId } = input;
  const rdoId: string = rdo.id;

  const [ativsQ, leitQ, chkQ, tarQ, pfQ, fqQ, anQ] = await Promise.all([
    supabase.from("rdo_atividades").select("*").eq("rdo_id", rdoId).order("ordem"),
    supabase.from("rdo_leituras").select("*").eq("rdo_id", rdoId).order("ordem"),
    supabase.from("rdo_checklist").select("*").eq("rdo_id", rdoId).order("ordem"),
    supabase.from("rdo_tarefas").select("*").eq("project_id", projectId).eq("tipo", "pendencia"),
    supabase.from("soil_descriptions").select("nomenclatura_poco, nome_sondagem").eq("project_id", projectId).eq("data", rdo.data),
    supabase.from("water_samplings").select("poco").eq("project_id", projectId).eq("data", rdo.data),
    supabase.from("analytical_results").select("id", { count: "exact", head: true }).eq("project_id", projectId).eq("data_coleta", rdo.data),
  ]);
  const ativs: any[] = ativsQ.data || [];
  const leits: any[] = leitQ.data || [];
  const chks: any[] = chkQ.data || [];
  const anteriores = await buscarAnterioresV3(projectId, rdo.data, rdoId);
  const sheq = rdo.sheq_v3 || {};
  const equipe: string[] = Array.isArray(rdo.equipe) ? rdo.equipe.filter(Boolean) : [];

  // pendências: criadas aqui, resolvidas aqui, ou em aberto até esta data
  const tarefas: any[] = (tarQ.data || []).filter((t: any) => {
    const criada = (t.created_at || "").slice(0, 10);
    if (t.origem_rdo_id === rdoId || t.concluida_rdo_id === rdoId) return true;
    if (criada && criada > rdo.data) return false;
    return t.status === "aberta" || (t.concluida_em && t.concluida_em >= rdo.data);
  });

  let whiteLogo: string | null = null;
  try { whiteLogo = await generateWhiteLogoBase64("/logo.png"); } catch {}

  const doc = new jsPDF("p", "mm", "a4");
  const marginX = 15;
  const pageWidth = doc.internal.pageSize.getWidth();
  const cW = pageWidth - marginX * 2;
  let y = 0;
  const [lW, lH] = whiteLogo ? await getLogoSize(whiteLogo, 10) : [33, 10];

  const BAR_H = 38;
  const headered = new Set<number>();
  const header = () => {
    headered.add(doc.getCurrentPageInfo().pageNumber);
    drawHeaderBar(doc, { pageWidth, barHeight: BAR_H, logoBase64: whiteLogo, logoX: marginX, logoWidth: lW, logoHeight: lH });
    doc.setFillColor(...BRAND_GREEN); doc.rect(0, 0, 2.2, BAR_H, "F");
    const rightX = pageWidth - marginX;
    doc.setFont("helvetica", "bold"); doc.setFontSize(8); doc.setTextColor(180, 210, 120);
    doc.text("RELATÓRIO DIÁRIO DE OBRA", rightX, 11, { align: "right" });
    doc.setTextColor(255, 255, 255); doc.setFont("helvetica", "bold");
    let titleSize = 15; doc.setFontSize(titleSize);
    const maxTitleW = pageWidth - marginX * 2 - lW - 6;
    while (titleSize > 10 && doc.getTextWidth(projectName) > maxTitleW) { titleSize -= 0.5; doc.setFontSize(titleSize); }
    doc.text(projectName, rightX, 21, { align: "right" });
    doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(230, 230, 235);
    const dateLabel = `Data: ${dataBr(rdo.data)}`;
    doc.text(dateLabel, rightX, 30, { align: "right" });
    const dateW = doc.getTextWidth(dateLabel);
    const badge = formatDocControl(DOC_CONTROL.rdoV3).replace("   |   ", "  ·  ");
    doc.setFont("helvetica", "bold"); doc.setFontSize(7);
    const badgeW = doc.getTextWidth(badge) + 6, badgeH = 5.2;
    const badgeX = rightX - dateW - 6 - badgeW, badgeY = 30 - badgeH + 1.6;
    doc.setDrawColor(180, 210, 120); doc.setLineWidth(0.35);
    doc.roundedRect(badgeX, badgeY, badgeW, badgeH, 1.3, 1.3, "S");
    doc.setTextColor(180, 210, 120);
    doc.text(badge, badgeX + badgeW / 2, badgeY + badgeH / 2 + 1, { align: "center" });
    doc.setTextColor(0, 0, 0); doc.setFont("helvetica", "normal");
  };

  const CONTENT_START_Y = BAR_H + 14;
  const chk = (n: number) => { if (y + n > 275) { doc.addPage(); header(); y = CONTENT_START_Y; } };
  const sec = (title: string) => {
    chk(26);
    doc.setFont("helvetica", "bold"); doc.setFontSize(11); doc.setTextColor(...BRAND_PURPLE);
    doc.text(title.toUpperCase(), marginX, y);
    doc.setDrawColor(...BRAND_GREEN); doc.setLineWidth(0.8); doc.line(marginX, y + 2, marginX + 15, y + 2);
    y += 8;
  };
  const sub = (title: string) => {
    chk(18);
    doc.setFont("helvetica", "bold"); doc.setFontSize(8.5); doc.setTextColor(95, 138, 30);
    doc.text(title.toUpperCase(), marginX, y); y += 4;
  };
  const tbl: any = {
    margin: { left: marginX, right: marginX, top: CONTENT_START_Y },
    styles: { fontSize: 7.8, cellPadding: 2.2, overflow: "linebreak" },
    headStyles: { fillColor: BRAND_PURPLE, textColor: 255, fontStyle: "bold" },
    alternateRowStyles: { fillColor: [252, 252, 252] },
    didDrawPage: (d: any) => { if (!headered.has(d.pageNumber)) header(); },
  };
  const after = (gap = 9) => { y = (doc as any).lastAutoTable.finalY + gap; };
  const corSimNao = (d: any, col: number) => {
    if (d.section === "body" && d.column.index === col) {
      const v = String(d.cell.raw);
      d.cell.styles.fontStyle = "bold";
      if (v === "Sim" || v === "Feito") d.cell.styles.textColor = [0, 140, 0];
      else if (v === "Não") d.cell.styles.textColor = [190, 40, 40];
      else d.cell.styles.textColor = [130, 130, 130];
    }
  };

  header(); y = CONTENT_START_Y;

  // ── Cabeçalho da visita ──
  const info = [
    { label: "PREENCHIDO POR", val: rdo.preenchido_por || "—" },
    { label: "TIPO DE VISITA", val: NOME_TIPO[rdo.tipo_visita] || "—" },
    { label: "CHEGADA / SAÍDA", val: `${rdo.inicio || "—"} / ${rdo.fim || "—"}` },
    { label: "EQUIPE EM CAMPO", val: equipe.length ? equipe.join(", ") : "—" },
  ];
  const colW = cW / 2 - 2;
  doc.setFont("helvetica", "bold"); doc.setFontSize(9);
  const linhas = info.map((c) => doc.splitTextToSize(c.val, colW - 8).slice(0, 3) as string[]);
  for (let k = 0; k < info.length; k += 2) {
    const h = 12 + Math.max(linhas[k].length, (linhas[k + 1] || []).length) * 4.4;
    for (let j = 0; j < 2 && k + j < info.length; j++) {
      const x = marginX + j * (colW + 4);
      doc.setFillColor(248, 248, 250); doc.roundedRect(x, y, colW, h, 1, 1, "F");
      doc.setFont("helvetica", "normal"); doc.setFontSize(7); doc.setTextColor(100);
      doc.text(info[k + j].label, x + 4, y + 6);
      doc.setFontSize(9); doc.setTextColor(...BRAND_PURPLE); doc.setFont("helvetica", "bold");
      doc.text(linhas[k + j], x + 4, y + 12);
    }
    y += h + 3;
  }
  y += 5;

  // ── Resumo da visita (regras simples, sem IA) ──
  const fixas = ativs.filter((a) => a.categoria === "fixa");
  const pontuais = ativs.filter((a) => a.categoria === "pontual");
  const naoPrev = ativs.filter((a) => a.categoria === "nao_prevista");
  const feitas = (l: any[]) => l.filter((a) => a.realizado === true).length;
  const lidas = leits.filter((l) => l.valor !== null || l.valor_hmi !== null).length;
  const nCheckNao = chks.reduce((n, c) => n + (c.respostas || []).filter((r: any) => r.valor === "nao").length, 0);
  const abertas = tarefas.filter((t) => t.status === "aberta").length;
  const novas = tarefas.filter((t) => t.origem_rdo_id === rdoId).length;
  const resolv = tarefas.filter((t) => t.concluida_rdo_id === rdoId).length;
  const resumo: string[] = [];
  if (fixas.length) resumo.push(`Atividades fixas: ${feitas(fixas)} de ${fixas.length} realizadas.`);
  if (pontuais.length) resumo.push(`Atividades pontuais: ${feitas(pontuais)} de ${pontuais.length} realizadas.`);
  resumo.push(`Atividades não previstas: ${naoPrev.length}.`);
  resumo.push(`Pendências: ${novas} nova(s), ${resolv} resolvida(s) nesta visita, ${abertas} em aberto.`);
  resumo.push(`Leituras: ${lidas} de ${leits.length} pontos com valor lançado.`);
  resumo.push(`Checklist: ${chks.length} item(ns) verificados, ${nCheckNao} resposta(s) "Não".`);
  const alertasSheq: string[] = [];
  if (sheq.acesso_liberado === "nao") alertasSheq.push("acesso NÃO liberado");
  if (sheq.vazamentos === "sim") alertasSheq.push("vazamento(s)");
  if (sheq.equipamentos_quebrados === "sim") alertasSheq.push("instrumento(s)/equipamento(s) quebrado(s)");
  if (sheq.wpi === "nao") alertasSheq.push("WPI não feito");
  if (sheq.lrma === "nao") alertasSheq.push("LRMA não feito");
  resumo.push(`SHEQ: ${alertasSheq.length ? "atenção — " + alertasSheq.join("; ") : "sem ocorrências"}.`);

  sec("Resumo da visita");
  doc.setFont("helvetica", "normal"); doc.setFontSize(8.6); doc.setTextColor(60, 60, 60);
  for (const linha of resumo) {
    const ls = doc.splitTextToSize(`•  ${linha}`, cW - 4);
    chk(ls.length * 4.4 + 2);
    doc.text(ls, marginX + 2, y); y += ls.length * 4.4 + 1.2;
  }
  y += 6;

  // ── SHEQ ──
  sec("SHEQ");
  autoTable(doc, {
    ...tbl, startY: y, head: [["Item", "Resposta"]],
    body: [
      ["Acesso liberado", SN[sheq.acesso_liberado] || "—"],
      ["Vazamentos", SN[sheq.vazamentos] || "—"],
      ["Instrumentos / equipamentos quebrados", SN[sheq.equipamentos_quebrados] || "—"],
      ["WPI", SN[sheq.wpi] || "—"],
      ["LRMA", SN[sheq.lrma] || "—"],
    ],
    columnStyles: { 1: { cellWidth: 28, halign: "center" } },
    didParseCell: (d: any) => {
      corSimNao(d, 1);
      // Vazamentos e equipamentos quebrados: "Sim" é o ruim, "Não" é o bom.
      if (d.section === "body" && d.column.index === 1 && (d.row.index === 1 || d.row.index === 2)) {
        const v = String(d.cell.raw);
        if (v === "Sim") d.cell.styles.textColor = [190, 40, 40];
        else if (v === "Não") d.cell.styles.textColor = [0, 140, 0];
      }
    },
  });
  after(4);
  if (sheq.obs?.trim()) {
    const ls = doc.splitTextToSize(`Obs.: ${sheq.obs}`, cW - 4);
    chk(ls.length * 4.4 + 4); doc.setFont("helvetica", "italic"); doc.setFontSize(8); doc.setTextColor(90);
    doc.text(ls, marginX + 2, y + 3); y += ls.length * 4.4 + 4;
  }
  y += 6;

  // ── Atividades ──
  sec("Atividades");
  if (fixas.length) {
    sub("Fixas");
    autoTable(doc, { ...tbl, startY: y, head: [["Atividade", "Realizada", "Observação"]],
      body: fixas.map((a) => [a.titulo, a.realizado === null ? "—" : a.realizado ? "Sim" : "Não", a.obs || "-"]),
      columnStyles: { 1: { cellWidth: 22, halign: "center" } }, didParseCell: (d: any) => corSimNao(d, 1) });
    after();
  }
  if (pontuais.length) {
    sub("Pontuais");
    autoTable(doc, { ...tbl, startY: y, head: [["Atividade", "Realizada", "Observação"]],
      body: pontuais.map((a) => [a.titulo, a.realizado === null ? "—" : a.realizado ? "Sim" : "Não", a.obs || "-"]),
      columnStyles: { 1: { cellWidth: 22, halign: "center" } }, didParseCell: (d: any) => corSimNao(d, 1) });
    after();
  }
  sub("Não previstas");
  if (naoPrev.length === 0) { doc.setFont("helvetica", "italic"); doc.setFontSize(8); doc.setTextColor(120); doc.text("Nenhuma.", marginX, y + 2); y += 9; }
  else {
    autoTable(doc, { ...tbl, startY: y, head: [["Atividade", "Responsável", "Observação"]],
      body: naoPrev.map((a) => [a.titulo, (a.responsaveis || []).join(", ") || "-", a.obs || "-"]) });
    after();
  }

  // ── Pendências ──
  sec("Pendências para as próximas visitas");
  if (tarefas.length === 0) { doc.setFont("helvetica", "italic"); doc.setFontSize(8); doc.setTextColor(120); doc.text("Nenhuma pendência.", marginX, y + 2); y += 10; }
  else {
    autoTable(doc, { ...tbl, startY: y, head: [["Pendência", "Situação", "Desde", "Detalhe"]],
      body: tarefas.map((t) => [
        t.titulo,
        t.concluida_rdo_id === rdoId ? "Resolvida nesta visita" : t.origem_rdo_id === rdoId ? "Nova" : "Em aberto",
        dataBr((t.created_at || "").slice(0, 10)),
        [t.descricao, t.concluida_rdo_id === rdoId ? t.obs_conclusao : ""].filter(Boolean).join(" · ") || "-",
      ]),
      columnStyles: { 1: { cellWidth: 34 }, 2: { cellWidth: 20 } } });
    after();
  }

  // ── Leituras ──
  if (leits.length) {
    sec("Leituras");
    const body: any[] = [];
    for (const g of agruparPorGrupo(leits.map((l) => ({ ...l, grupo: l.grupo || "Geral" })))) {
      body.push([{ content: g.grupo, colSpan: 6, styles: { fillColor: [235, 240, 225], fontStyle: "bold", textColor: BRAND_PURPLE } }]);
      for (const l of g.itens) {
        const ant = l.ponto_id ? anteriores[l.ponto_id] : undefined;
        const dia = calcularDiaV3({ tipo: l.tipo, valor: l.valor === null ? "" : String(l.valor), reposto: l.reposto === null ? "" : String(l.reposto), nao_coletado: !!l.nao_coletado }, ant?.valor);
        const un = l.unidade || "";
        const campo = l.nao_coletado ? "Não coletado" : l.valor === null ? (l.somente_hmi ? "—" : "—") : `${formatNumero(Number(l.valor))} ${un}`.trim();
        const hmi = l.valor_hmi === null || l.valor_hmi === undefined ? (l.tem_hmi || l.somente_hmi ? "—" : "") : `${formatNumero(Number(l.valor_hmi))} ${un}`.trim();
        const antTxt = ant ? `${formatNumero(ant.valor)} ${un}`.trim() : "—";
        const diaTxt = dia ? `${dia.rotulo}: ${formatNumero(dia.valor)} ${un}${l.tipo === "estoque" && l.reposto ? ` (repôs ${formatNumero(Number(l.reposto))})` : ""}${dia.alerta ? " (!)" : ""}`.trim() : "";
        body.push([`${l.nome}${l.tag_telemetria && l.tem_hmi ? ` (HMI ${l.tag_telemetria})` : ""}`, campo, hmi, antTxt, diaTxt, l.obs || ""]);
      }
    }
    autoTable(doc, { ...tbl, startY: y, head: [["Ponto", "Instrumento", "HMI", "Anterior", "Do dia", "Obs."]], body,
      columnStyles: { 1: { halign: "right", fontStyle: "bold", cellWidth: 26 }, 2: { halign: "right", cellWidth: 24 }, 3: { halign: "right", cellWidth: 24 }, 4: { cellWidth: 34 }, 5: { cellWidth: 22 } },
      didParseCell: (d: any) => { if (d.section === "body" && d.column.index === 1 && String(d.cell.raw) === "Não coletado") { d.cell.styles.textColor = [150, 150, 150]; d.cell.styles.fontStyle = "italic"; } } });
    after();
  }

  // ── Checklist ──
  if (chks.length) {
    sec("Checklist de equipamentos e instrumentos");
    const body: any[] = [];
    for (const g of agruparPorGrupo(chks.map((c) => ({ ...c, grupo: c.linha || "Geral" })))) {
      body.push([{ content: g.grupo, colSpan: 3, styles: { fillColor: [235, 240, 225], fontStyle: "bold", textColor: BRAND_PURPLE } }]);
      for (const c of g.itens) {
        const est = (c.respostas || []).map((r: any) => `${r.rotulo}: ${SN[r.valor] || "—"}`).join("   ·   ");
        body.push([`${c.nome}${c.tag ? `\n${c.tag}` : ""}`, est, c.obs || ""]);
      }
    }
    autoTable(doc, { ...tbl, startY: y, head: [["Equipamento / instrumento", "Estado", "Obs."]], body,
      columnStyles: { 0: { cellWidth: 62 }, 2: { cellWidth: 42 } },
      didParseCell: (d: any) => { if (d.section === "body" && d.column.index === 1 && /Não/.test(String(d.cell.raw))) d.cell.styles.textColor = [190, 40, 40]; } });
    after();
  }

  // ── Coletas do dia ──
  const perfis = (pfQ.data || []).map((x: any) => x.nomenclatura_poco || x.nome_sondagem || "Perfil");
  const fq = (fqQ.data || []).map((x: any) => x.poco || "Poço");
  const nAn = anQ.count || 0;
  if (perfis.length + fq.length + nAn > 0) {
    sec("Coletas do dia");
    const itens: string[] = [];
    if (perfis.length) itens.push(`Perfis descritivos: ${perfis.join(", ")}`);
    if (fq.length) itens.push(`Físico-químicos: ${fq.join(", ")}`);
    if (nAn) itens.push(`Resultados analíticos lançados: ${nAn}`);
    doc.setFont("helvetica", "normal"); doc.setFontSize(8.6); doc.setTextColor(60, 60, 60);
    for (const t of itens) { const ls = doc.splitTextToSize(`•  ${t}`, cW - 4); chk(ls.length * 4.4 + 2); doc.text(ls, marginX + 2, y); y += ls.length * 4.4 + 1.2; }
    y += 6;
  }

  // ── Observações ──
  if (rdo.comentarios?.trim()) {
    sec("Observações");
    const lines = doc.splitTextToSize(rdo.comentarios, cW - 10);
    const bH = lines.length * 5 + 10; chk(bH);
    doc.setFillColor(250, 250, 250); doc.setDrawColor(230, 230, 230); doc.rect(marginX, y, cW, bH, "FD");
    doc.setTextColor(60, 60, 60); doc.setFont("helvetica", "normal"); doc.setFontSize(9);
    doc.text(lines, marginX + 5, y + 7); y += bH + 12;
  }

  // ── Fotos ──
  const fotos: { path: string; legenda: string }[] = [];
  for (const a of ativs) for (const f of a.fotos || []) fotos.push({ path: f.storagePath, legenda: `${a.titulo}${f.legenda ? " — " + f.legenda : ""}` });
  if (fotos.length) {
    sec("Registro fotográfico");
    const bW = cW / 2 - 5, bH = 55;
    for (let i = 0; i < fotos.length; i++) {
      const isPar = i % 2 === 0;
      const xPos = isPar ? marginX : marginX + bW + 10;
      if (isPar) chk(bH + 22);
      const b64 = await imagemBase64(fotos[i].path);
      if (b64) {
        try {
          const p = doc.getImageProperties(b64);
          let iW = bW, iH = (p.height * bW) / p.width;
          if (iH > bH) { iH = bH; iW = (p.width * bH) / p.height; }
          doc.setFillColor(248, 248, 248); doc.rect(xPos, y, bW, bH, "F");
          doc.addImage(b64, "JPEG", xPos + (bW - iW) / 2, y + (bH - iH) / 2, iW, iH);
          doc.setDrawColor(220); doc.rect(xPos, y, bW, bH, "S");
        } catch { doc.setFillColor(240, 240, 240); doc.rect(xPos, y, bW, bH, "F"); }
      }
      doc.setFont("helvetica", "normal"); doc.setFontSize(7); doc.setTextColor(120);
      doc.text(doc.splitTextToSize(fotos[i].legenda || "Sem legenda", bW).slice(0, 3), xPos, y + bH + 4);
      if (!isPar || i === fotos.length - 1) y += bH + 16;
    }
  }

  if (rdo.foto_unidade?.storagePath) {
    const b64 = await imagemBase64(rdo.foto_unidade.storagePath);
    if (b64) {
      sec("Foto da unidade ao término da visita");
      try {
        const p = doc.getImageProperties(b64);
        const maxH = 110;
        let iW = cW, iH = (p.height * cW) / p.width;
        if (iH > maxH) { iH = maxH; iW = (p.width * maxH) / p.height; }
        chk(iH + 8);
        doc.addImage(b64, "JPEG", marginX + (cW - iW) / 2, y, iW, iH);
        doc.setDrawColor(220); doc.rect(marginX + (cW - iW) / 2, y, iW, iH, "S");
        y += iH + 8;
      } catch {}
    }
  }

  drawFooterPageNumbers(doc, { pageWidth });

  const coverBytes = await buildRdoCoverBytes({ projectName, periodo: formatPeriodoAbreviado(rdo.data) });
  return mergePdfSources([coverBytes, doc]);
}
