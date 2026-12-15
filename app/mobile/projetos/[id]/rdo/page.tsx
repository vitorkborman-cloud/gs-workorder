"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { ordenarPorDataDesc } from "@/lib/ordenar";
import MobileShell from "@/components/layout/MobileShell";
import { RdoStatusBadge } from "@/components/rdo/RdoStatusBadge";

type RdoListItem = {
  id: string;
  data: string;
  status: string;
  scheduled_date: string | null;
  created_at: string;
};

function formatDateBr(d: string | null) {
  if (!d) return "Sem data";
  const [y, m, day] = d.split("-");
  return `${day}/${m}/${y}`;
}

export default function MobileRdoList() {
  const params = useParams();
  const router = useRouter();
  const projectId = params.id as string;

  const [rdos, setRdos] = useState<RdoListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);

  useEffect(() => { load(); }, []);

  async function load() {
    const { data } = await supabase
      .from("rdo_reports")
      .select("id, data, status, scheduled_date, created_at, draft")
      .eq("project_id", projectId)
      .order("created_at", { ascending: false });

    if (data) {
      // Compatibilidade: registros antigos podem não ter `status` preenchido ainda.
      const normalized = data.map((r: any) => ({
        ...r,
        status: r.status || (r.draft ? "rascunho" : "finalizado"),
      }));
      setRdos(ordenarPorDataDesc(normalized.filter((r: any) => r.status !== "finalizado")));
    }
    setLoading(false);
  }

  async function novoRdo() {
    setCreating(true);
    try {
      const d = new Date();
      const hoje = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      // RDO v3: atividades, leituras, checklist e SHEQ são
      // preenchidas pelo formulário a partir do cadastro do projeto.
      const { data, error } = await supabase
        .from("rdo_reports")
        .insert({
          project_id: projectId,
          formato: "v3",
          data: hoje,
          inicio: "",
          fim: "",
          clima: [],
          envolvidos: [],
          atividades: [],
          sheq: { incidente: "Não", incidenteObs: "", vazamento: "Não", vazamentoObs: "" },
          comentarios: "",
          fotos: [],
          assinaturas: [],
          draft: true,
          status: "rascunho",
        })
        .select("id")
        .single();

      if (error) throw error;
      router.push(`/mobile/projetos/${projectId}/rdo/${data.id}`);
    } catch (err: any) {
      alert("Erro ao criar RDO: " + (err?.message ?? String(err)));
    } finally {
      setCreating(false);
    }
  }

  return (
    <MobileShell
      kicker="Relatórios"
      title="Relatório Diário de Obra"
      subtitle="Selecione para preencher"
      backHref={`/mobile/projetos/${projectId}`}
    >
      <div className="space-y-4 pt-1">

        {loading && (
          <div className="text-center text-sm mt-10" style={{ color: "var(--muted-2)" }}>Carregando...</div>
        )}

        {!loading && rdos.length === 0 && (
          <div className="text-center text-sm mt-10" style={{ color: "var(--muted-2)" }}>
            Nenhum RDO pendente. Toque abaixo para começar um novo.
          </div>
        )}

        {rdos.length > 0 && (
          <div className="gsm-list">
            {rdos.map((rdo) => {
              const programado = rdo.status === "programado";
              return (
                <button
                  key={rdo.id}
                  onClick={() => router.push(`/mobile/projetos/${projectId}/rdo/${rdo.id}`)}
                  className="gsm-row"
                >
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <p style={{ font: "800 17px/1.2 var(--font-display)", color: "var(--vinho)" }}>
                      {formatDateBr(rdo.scheduled_date || rdo.data)}
                    </p>
                    <p style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 4 }}>
                      {programado ? "Aguardando preenchimento em campo" : "Toque para continuar"}
                    </p>
                  </div>
                  <RdoStatusBadge status={rdo.status} />
                  <svg width="18" height="18" fill="none" stroke="var(--muted-2)" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.4" d="M9 5l7 7-7 7" /></svg>
                </button>
              );
            })}
          </div>
        )}

        <button onClick={novoRdo} disabled={creating} className="gs-btn primary w-full" style={{ height: 52, fontSize: 14 }}>
          {creating ? "Criando..." : "+ Novo RDO"}
        </button>

      </div>
    </MobileShell>
  );
}
