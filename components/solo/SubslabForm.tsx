"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { useToast } from "@/components/Toast";
import { CoordinatePickerModal } from "@/components/geo/CoordinatePickerModal";
import { buildSoilProfilePdf } from "@/lib/pdf/soil-profile";
import { subslabDoRegistro, subslabVazio, validarSubslab, type SubslabData } from "@/lib/subslab";

// Formulário do perfil de ponto sub-slab (Vapor Pin sob a laje). Usado no celular
// (variant "mobile", barra de ações fixa) e no desktop (variant "desktop", botões no fim).
// Profundidades em CENTÍMETROS.

type Camada = { de: string; ate: string; tipo: string; coloracao: string };

const MATERIAIS = ["Concreto", "Aterro", "Britas", "Rachão", "Areia", "Areia fina", "Areia média", "Areia grossa", "Silte", "Argila", "Argila siltosa", "Silte argiloso", "Argila silto arenosa", "Silte arenoso"];

type Cab = {
  nomenclatura_poco: string; data: string; hora: string; cota: string;
  coord_x: string; coord_y: string; utm_zona: string;
};

const cabVazio: Cab = { nomenclatura_poco: "", data: "", hora: "", cota: "", coord_x: "", coord_y: "", utm_zona: "" };
const camadasPadrao = (): Camada[] => [
  { de: "0", ate: "", tipo: "Concreto", coloracao: "" },
  { de: "", ate: "", tipo: "Aterro", coloracao: "" },
];

export default function SubslabForm({ soloId, projectId, variant, voltarHref }: { soloId: string; projectId: string; variant: "mobile" | "desktop"; voltarHref: string }) {
  const router = useRouter();
  const { showToast } = useToast();
  const mobile = variant === "mobile";

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [finalized, setFinalized] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [cab, setCab] = useState<Cab>(cabVazio);
  const [layers, setLayers] = useState<Camada[]>(camadasPadrao());
  const [sub, setSub] = useState<SubslabData>(subslabVazio());
  const [elaboradoPor, setElaboradoPor] = useState<string | null>(null);
  const bloqueado = mobile && finalized; // no desktop, perfis concluídos continuam editáveis

  useEffect(() => { load(); }, [soloId]);

  async function load() {
    setLoading(true);
    const { data } = await supabase.from("soil_descriptions").select("*").eq("id", soloId).single();
    if (data) {
      setFinalized(!!data.finalized);
      setElaboradoPor(data.elaborado_por ?? null);
      setCab({
        nomenclatura_poco: data.nomenclatura_poco ?? "", data: data.data ?? "", hora: data.hora ?? "", cota: data.cota ?? "",
        coord_x: data.coord_x ?? "", coord_y: data.coord_y ?? "", utm_zona: data.utm_zona ?? "",
      });
      if (Array.isArray(data.layers) && data.layers.length > 0) setLayers(data.layers.map((l: any) => ({ de: String(l.de ?? ""), ate: String(l.ate ?? ""), tipo: l.tipo ?? "", coloracao: l.coloracao ?? "" })));
      setSub(subslabDoRegistro(data.subslab));
    }
    setLoading(false);
  }

  const setC = (k: keyof Cab, v: string) => setCab((p) => ({ ...p, [k]: v }));
  const setS = <K extends keyof SubslabData>(k: K, v: SubslabData[K]) => setSub((p) => ({ ...p, [k]: v }));

  function setCamada(i: number, k: keyof Camada, v: string) {
    setLayers((prev) => {
      const c = prev.map((x) => ({ ...x }));
      c[i][k] = v;
      if (k === "ate" && c[i + 1] && c[i + 1].de === "") c[i + 1].de = v; // continua de onde a anterior termina
      return c;
    });
  }
  function setFuro(i: number, k: "diametro_mm" | "de_cm" | "ate_cm", v: string) {
    setSub((prev) => {
      const f = prev.furos.map((x) => ({ ...x }));
      f[i][k] = v;
      if (k === "ate_cm" && f[i + 1] && f[i + 1].de_cm === "") f[i + 1].de_cm = v;
      return { ...prev, furos: f };
    });
  }

  function payload(extra: Record<string, any> = {}) {
    const camadas = layers.filter((l) => l.de !== "" || l.ate !== "" || l.tipo);
    const maior = Math.max(0, ...camadas.map((l) => parseFloat(String(l.ate).replace(",", "."))).filter((n) => !isNaN(n)));
    return {
      ...cab,
      tipo_registro: "subslab",
      nome_sondagem: sub.local, // espelha o local, para as listas que mostram esse campo
      layers: camadas,
      voc_readings: [],
      subslab: sub,
      profundidade_total: maior > 0 ? String(maior) : "",
      ...extra,
    };
  }

  async function salvar() {
    setSaving(true);
    const { error } = await supabase.from("soil_descriptions").update(payload()).eq("id", soloId);
    setSaving(false);
    if (error) showToast("Erro ao salvar: " + error.message, "error");
    else showToast("Salvo com sucesso!");
  }

  async function concluir() {
    const erros = validarSubslab(cab, layers, sub);
    if (erros.length > 0) { alert("Antes de concluir:\n\n• " + erros.join("\n• ")); return; }
    if (!confirm("Concluir este perfil sub-slab?" + (mobile ? " Após isso não será possível editar no celular." : ""))) return;
    setSaving(true);
    const { error } = await supabase.from("soil_descriptions").update(payload({ finalized: true })).eq("id", soloId);
    setSaving(false);
    if (error) { showToast("Erro ao concluir: " + error.message, "error"); return; }
    showToast("Perfil concluído!");
    router.push(voltarHref);
  }

  async function baixarPdf() {
    try {
      const p = payload();
      const pdf = await buildSoilProfilePdf({ data: { ...p, elaborado_por: elaboradoPor, data: cab.data } as any, layers: p.layers as any });
      pdf.save(`Subslab_${(cab.nomenclatura_poco || "ponto").replace(/[/\\:*?"<>|,\s]+/g, "-")}.pdf`);
    } catch (e) {
      console.error(e);
      alert("Erro ao gerar o PDF. Verifique o console.");
    }
  }

  if (loading) return <div className="p-10 text-center text-gray-400 animate-pulse">Carregando...</div>;

  return (
    <div className={mobile ? "pb-28" : ""}>
      <div className="py-2 space-y-6 max-w-3xl mx-auto">
        {bloqueado && (
          <div className="bg-green-50 border border-green-200 rounded-2xl p-3 text-center text-sm text-green-700 font-semibold">✓ Este perfil foi concluído e está somente leitura.</div>
        )}

        <Section title="Identificação">
          <Input label="Ponto(s) *" value={cab.nomenclatura_poco} onChange={(v: string) => setC("nomenclatura_poco", v)} placeholder="Ex: SS-01, SS-02, SS-03" disabled={bloqueado} />
          <p className="text-[11px] text-gray-400 -mt-2 px-1">Pontos com a mesma construção podem ser listados juntos no mesmo perfil.</p>
          <Input label="Local / edificação" value={sub.local} onChange={(v: string) => setS("local", v)} placeholder="Ex: Galpão 2 — área de produção" disabled={bloqueado} />
          <div className="grid grid-cols-2 gap-4 items-end">
            <Input label="Data *" type="date" value={cab.data} onChange={(v: string) => setC("data", v)} disabled={bloqueado} />
            <Input label="Hora" type="time" value={cab.hora} onChange={(v: string) => setC("hora", v)} disabled={bloqueado} />
          </div>
        </Section>

        <Section title="Perfuração (brocas)">
          <p className="text-xs text-gray-400 -mt-2">Um furo por broca. Ex.: 38 mm de 0 a 20 cm (atravessa a laje) e 16 mm de 20 a 50 cm.</p>
          {sub.furos.map((f, i) => (
            <div key={i} className="bg-white border-2 border-gray-100 p-4 rounded-2xl space-y-3">
              <div className="flex justify-between items-center">
                <span className="bg-gray-100 text-gray-600 text-[10px] font-bold uppercase tracking-wider py-1 px-3 rounded-md">Furo {i + 1}</span>
                {!bloqueado && sub.furos.length > 1 && <Remover onClick={() => setS("furos", sub.furos.filter((_, k) => k !== i))} />}
              </div>
              <div className="grid grid-cols-3 gap-3 items-end">
                <Input label="Broca (mm)" type="number" value={f.diametro_mm} onChange={(v: string) => setFuro(i, "diametro_mm", v)} placeholder="38" disabled={bloqueado} />
                <Input label="De (cm)" type="number" value={f.de_cm} onChange={(v: string) => setFuro(i, "de_cm", v)} placeholder="0" disabled={bloqueado} />
                <Input label="Até (cm)" type="number" value={f.ate_cm} onChange={(v: string) => setFuro(i, "ate_cm", v)} placeholder="20" disabled={bloqueado} />
              </div>
            </div>
          ))}
          {!bloqueado && <Adicionar onClick={() => setS("furos", [...sub.furos, { diametro_mm: "", de_cm: "", ate_cm: "" }])}>Adicionar furo</Adicionar>}
        </Section>

        <Section title="Vapor Pin e acabamento">
          <Input label="Comprimento do Vapor Pin (cm)" type="number" value={sub.vapor_pin_cm} onChange={(v: string) => setS("vapor_pin_cm", v)} placeholder="5" disabled={bloqueado} />
          <Check label="Tampa de proteção rente ao piso" checked={sub.tampa} onChange={(v) => setS("tampa", v)} disabled={bloqueado} />
          <Check label="Pré-filtro de areia no furo de menor diâmetro" checked={sub.prefiltro_areia} onChange={(v) => setS("prefiltro_areia", v)} disabled={bloqueado} />
        </Section>

        <Section title={`Descrição do material (${layers.length})`}>
          <p className="text-xs text-gray-400 -mt-2">Profundidades em centímetros, a partir da superfície do piso. Ex.: 0–20 piso de concreto, 20–50 aterro.</p>
          {layers.map((l, i) => (
            <div key={i} className="bg-white border-2 border-gray-100 p-4 rounded-2xl space-y-3">
              <div className="flex justify-between items-center">
                <span className="bg-gray-100 text-gray-600 text-[10px] font-bold uppercase tracking-wider py-1 px-3 rounded-md">Camada {i + 1}</span>
                {!bloqueado && layers.length > 1 && <Remover onClick={() => setLayers((p) => p.filter((_, k) => k !== i))} />}
              </div>
              <div className="grid grid-cols-2 gap-3 items-end">
                <Input label="De (cm)" type="number" value={l.de} onChange={(v: string) => setCamada(i, "de", v)} placeholder="0" disabled={bloqueado} />
                <Input label="Até (cm)" type="number" value={l.ate} onChange={(v: string) => setCamada(i, "ate", v)} placeholder="20" disabled={bloqueado} />
              </div>
              <Select label="Material" value={l.tipo} options={MATERIAIS} onChange={(v: string) => setCamada(i, "tipo", v)} disabled={bloqueado} />
              <Input label="Observação" value={l.coloracao} onChange={(v: string) => setCamada(i, "coloracao", v)} placeholder="Ex: úmido, com odor" disabled={bloqueado} />
            </div>
          ))}
          {!bloqueado && <Adicionar onClick={() => setLayers((p) => [...p, { de: p[p.length - 1]?.ate ?? "", ate: "", tipo: "", coloracao: "" }])}>Adicionar camada</Adicionar>}
        </Section>

        <Section title="Localização">
          <div className="grid grid-cols-2 gap-3 items-end">
            <Input label="UTM Este (X)" value={cab.coord_x} onChange={(v: string) => setC("coord_x", v)} placeholder="Ex: 333420" disabled={bloqueado} />
            <Input label="UTM Norte (Y)" value={cab.coord_y} onChange={(v: string) => setC("coord_y", v)} placeholder="Ex: 7393300" disabled={bloqueado} />
            <Input label="Zona" value={cab.utm_zona} onChange={(v: string) => setC("utm_zona", v)} placeholder="Ex: 23S" disabled={bloqueado} />
            <Input label="Cota / Alt. (m)" type="number" value={cab.cota} onChange={(v: string) => setC("cota", v)} placeholder="Ex: 750.50" disabled={bloqueado} />
          </div>
          {!bloqueado && (
            <button type="button" onClick={() => setMapOpen(true)} className="w-full bg-[#391e2a]/5 text-[#391e2a] hover:bg-[#391e2a]/10 py-3 rounded-xl border border-[#391e2a]/20 text-sm font-bold active:scale-[0.98] transition">
              Selecionar no mapa (satélite)
            </button>
          )}
          <CoordinatePickerModal open={mapOpen} onOpenChange={setMapOpen} initial={{ coordX: cab.coord_x, coordY: cab.coord_y, utmZona: cab.utm_zona }}
            onConfirm={({ coordX, coordY, utmZona }) => setCab((p) => ({ ...p, coord_x: coordX, coord_y: coordY, utm_zona: utmZona }))} />
        </Section>

        <Section title="Observações">
          <textarea value={sub.observacoes} onChange={(e) => setS("observacoes", e.target.value)} disabled={bloqueado} rows={3} placeholder="Opcional"
            className="w-full border border-gray-200 rounded-xl p-3 text-sm bg-white focus:ring-2 focus:ring-[#80b02d]/30 focus:border-[#80b02d] disabled:bg-gray-50 disabled:text-gray-400" />
        </Section>

        {!mobile && (
          <div className="flex gap-3 justify-end pb-6 flex-wrap">
            <button onClick={baixarPdf} className="gs-btn">Baixar PDF</button>
            <button onClick={salvar} disabled={saving} className="gs-btn">{saving ? "Salvando..." : "Salvar"}</button>
            {!finalized && <button onClick={concluir} disabled={saving} className="gs-btn verde">Concluir perfil</button>}
          </div>
        )}
      </div>

      {mobile && (
        <div className="fixed bottom-0 left-0 right-0 bg-white/90 backdrop-blur-md p-4 border-t shadow-[0_-10px_40px_rgba(0,0,0,0.08)] z-40">
          <div className="max-w-3xl mx-auto w-full flex gap-3">
            {finalized ? (
              <button onClick={baixarPdf} className="flex-1 bg-[#80b02d] text-white font-bold py-3.5 rounded-xl text-sm active:scale-95 transition">Baixar PDF</button>
            ) : (
              <>
                <button onClick={salvar} disabled={saving} className="flex-1 bg-white border-2 border-[#391e2a] text-[#391e2a] font-bold py-3.5 rounded-xl text-sm disabled:opacity-50 active:scale-95 transition">Salvar rascunho</button>
                <button onClick={concluir} disabled={saving} className="flex-1 bg-[#80b02d] text-white font-bold py-3.5 rounded-xl text-sm disabled:opacity-80 active:scale-95 transition">Concluir perfil</button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Section({ title, children }: any) {
  return (
    <div className="bg-white rounded-3xl shadow-sm border border-gray-200 p-6 space-y-5 overflow-hidden">
      <div className="border-b border-gray-100 pb-4"><h2 className="text-xs font-extrabold text-[#391e2a] uppercase tracking-wider">{title}</h2></div>
      <div className="space-y-4">{children}</div>
    </div>
  );
}

function Input({ label, value, onChange, type = "text", placeholder = "", disabled = false }: any) {
  return (
    <div className="flex flex-col justify-end gap-1.5 w-full">
      <label className="text-[11px] font-bold text-gray-500 ml-1 tracking-tight">{label}</label>
      <input type={type} inputMode={type === "number" ? "decimal" : undefined} value={value} placeholder={placeholder} disabled={disabled} onChange={(e) => onChange(e.target.value)}
        className="w-full h-[46px] border border-gray-200 rounded-xl px-4 text-sm bg-white focus:ring-2 focus:ring-[#80b02d]/30 focus:border-[#80b02d] transition-all placeholder:text-gray-300 disabled:bg-gray-50 disabled:text-gray-400" />
    </div>
  );
}

function Select({ label, value, options, onChange, disabled = false }: any) {
  const lista = value && !options.includes(value) ? [value, ...options] : options;
  return (
    <div className="flex flex-col justify-end gap-1.5 w-full">
      <label className="text-[11px] font-bold text-gray-500 ml-1 tracking-tight">{label}</label>
      <select value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}
        className="w-full h-[46px] border border-gray-200 rounded-xl px-4 text-sm bg-white focus:ring-2 focus:ring-[#80b02d]/30 focus:border-[#80b02d] transition-all disabled:bg-gray-50 disabled:text-gray-400">
        <option value="">Selecione...</option>
        {lista.map((o: string) => <option key={o} value={o}>{o}</option>)}
      </select>
    </div>
  );
}

function Check({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className={`flex items-center gap-3 rounded-xl border p-3.5 bg-white border-gray-200 ${disabled ? "opacity-60" : "cursor-pointer active:scale-[0.98]"}`}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="w-5 h-5 accent-[#80b02d] shrink-0" />
      <span className="text-sm font-bold text-[#391e2a]">{label}</span>
    </label>
  );
}

function Remover({ onClick }: { onClick: () => void }) {
  return <button type="button" onClick={onClick} aria-label="Remover" className="bg-red-50 text-red-500 hover:bg-red-500 hover:text-white w-7 h-7 rounded-full flex items-center justify-center transition-colors">✕</button>;
}

function Adicionar({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return <button type="button" onClick={onClick} className="w-full bg-white hover:bg-gray-50 text-[#391e2a] py-3.5 rounded-xl border-2 border-gray-200 border-dashed text-sm font-bold active:scale-[0.98] transition">+ {children}</button>;
}
