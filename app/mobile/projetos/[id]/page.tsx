"use client";

import { useRouter, useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { supabase } from "../../../../lib/supabase";
import MobileShell from "../../../../components/layout/MobileShell";

const svg = (d: string) => (
  <svg width="22" height="22" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
);

// RDO fica em destaque (é o que o técnico abre todo dia); os demais viram lista.
const modules = [
  {
    key: "solo",
    label: "Perfil Descritivo",
    description: "Sondagem e estratigrafia de solo",
    icon: svg("M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10"),
  },
  {
    key: "fisico-quimicos",
    label: "Físico-Químicos",
    description: "Amostragem de água subterrânea",
    icon: svg("M19.428 15.428a2 2 0 00-1.022-.547l-2.387-.477a6 6 0 00-3.86.517l-.318.158a6 6 0 01-3.86.517L6.05 15.21a2 2 0 00-1.806.547M8 4h8l-1 1v5.172a2 2 0 00.586 1.414l5 5c1.26 1.26.367 3.414-1.415 3.414H4.828c-1.782 0-2.674-2.154-1.414-3.414l5-5A2 2 0 009 10.172V5L8 4z"),
  },
  {
    key: "telemetria",
    label: "Telemetria",
    description: "Status dos equipamentos em campo",
    icon: svg("M13 10V3L4 14h7v7l9-11h-7z"),
  },
  {
    key: "manutencoes",
    label: "Manutenções Preventivas",
    description: "Controle de equipamentos",
    icon: svg("M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065zM15 12a3 3 0 11-6 0 3 3 0 016 0z"),
  },
  {
    key: "documentos",
    label: "Documentos",
    description: "Arquivos e referências do projeto",
    icon: svg("M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z"),
  },
];

export default function MobileProjetoPage() {
  const router = useRouter();
  const params = useParams();
  const projectId = params.id as string;
  const [projectName, setProjectName] = useState("");
  const [loading, setLoading] = useState(true);
  const [pend, setPend] = useState<{ rascunho: number; programado: number }>({ rascunho: 0, programado: 0 });

  useEffect(() => {
    supabase.from("projects").select("name").eq("id", projectId).single()
      .then(({ data }) => { if (data) setProjectName(data.name); setLoading(false); });
    supabase.from("rdo_reports").select("status").eq("project_id", projectId).in("status", ["rascunho", "programado"])
      .then(({ data }) => {
        const r = (data || []).filter((x: any) => x.status === "rascunho").length;
        setPend({ rascunho: r, programado: (data || []).length - r });
      });
  }, [projectId]);

  const [codigo, ...resto] = projectName.split(",");
  const nome = resto.join(",").trim();
  const total = pend.rascunho + pend.programado;

  return (
    <MobileShell
      kicker={nome ? codigo : undefined}
      title={loading ? "Carregando..." : nome || projectName}
      backHref="/mobile"
    >
      <div className="space-y-5 pt-1">

        {/* RDO em destaque */}
        <button
          onClick={() => router.push(`/mobile/projetos/${projectId}/rdo`)}
          className="gs-pill w-full text-left rounded-3xl p-5 active:scale-[0.98] transition-transform"
          style={{ color: "#fff" }}
        >
          <div className="gs-kicker" style={{ color: "#b4d278", marginBottom: 10 }}>Hoje em campo</div>
          <div style={{ font: "800 22px/1.15 var(--font-display)" }}>Relatório Diário de Obra</div>
          <p style={{ color: "#ffffffb3", fontSize: 13, marginTop: 6 }}>
            {total === 0
              ? "Nenhum RDO pendente. Toque para começar um novo."
              : pend.rascunho > 0
                ? `${pend.rascunho} em preenchimento${pend.programado ? ` · ${pend.programado} programado(s)` : ""}`
                : `${pend.programado} programado(s) aguardando preenchimento`}
          </p>
          <span
            className="inline-flex items-center gap-2 mt-4 rounded-full px-4 py-2.5 text-[13px] font-bold"
            style={{ background: "linear-gradient(180deg,#fff,#efebed)", color: "var(--vinho)" }}
          >
            {total === 0 ? "Novo RDO" : "Continuar"}
            <svg width="14" height="14" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.6" d="M9 5l7 7-7 7" /></svg>
          </span>
        </button>

        {/* Demais módulos */}
        <div className="gsm-list">
          {modules.map((mod) => (
            <button key={mod.key} onClick={() => router.push(`/mobile/projetos/${projectId}/${mod.key}`)} className="gsm-row">
              <span style={{ color: "var(--vinho)", flex: "none" }}>{mod.icon}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <p style={{ font: "700 15.5px/1.2 var(--font-display)", color: "var(--vinho)" }}>{mod.label}</p>
                <p style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 3 }}>{mod.description}</p>
              </div>
              <svg width="18" height="18" fill="none" stroke="var(--muted-2)" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.4" d="M9 5l7 7-7 7" /></svg>
            </button>
          ))}
        </div>
      </div>
    </MobileShell>
  );
}
