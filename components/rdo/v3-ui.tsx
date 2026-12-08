"use client";

import { useRef } from "react";
import type { FotoAtiv } from "@/lib/rdo/v3";

// Peças visuais compartilhadas do formulário do RDO v3.

export const inputCls =
  "w-full text-sm border border-[#e2dde0] bg-white p-2.5 rounded-xl outline-none focus:ring-2 focus:ring-[#80b02d]/40 focus:border-[#80b02d]";

export function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`gs-card ${className}`} style={{ padding: 18 }}>{children}</div>;
}

export function Secao({ titulo, subtitulo, children, direita }: { titulo: string; subtitulo?: string; children: React.ReactNode; direita?: React.ReactNode }) {
  return (
    <section className="gs-card" style={{ padding: 18 }}>
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, marginBottom: 14 }}>
        <div>
          <h3 className="gs-kicker">{titulo}</h3>
          {subtitulo && <p style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 6 }}>{subtitulo}</p>}
        </div>
        {direita}
      </div>
      {children}
    </section>
  );
}

export function Campo({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="gs-kicker" style={{ fontSize: 10, letterSpacing: 2, color: "var(--muted)", marginBottom: 6, display: "block" }}>{label}</span>
      {children}
    </label>
  );
}

export function Chip({ ativo, onClick, children, pequeno }: { ativo: boolean; onClick: () => void; children: React.ReactNode; pequeno?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full border font-semibold active:scale-95 transition ${pequeno ? "px-2.5 py-1 text-[11px]" : "px-3.5 py-1.5 text-xs"} ${
        ativo ? "bg-[#381d2a] text-white border-[#381d2a]" : "bg-white text-[#6e6268] border-[#e2dde0]"
      }`}
    >
      {children}
    </button>
  );
}

export type Opcao<T extends string> = { v: T; l: string; tom?: "ok" | "ruim" | "neutro" };

/** Botões segmentados (Sim/Não, Feito/Não/N/A...). Sem seleção = ainda sem resposta. */
export function Segmentado<T extends string>({ valor, opcoes, onChange, pequeno }: {
  valor: T | null; opcoes: Opcao<T>[]; onChange: (v: T | null) => void; pequeno?: boolean;
}) {
  return (
    <div className="inline-flex rounded-full p-0.5 shrink-0" style={{ background: "var(--line-2)" }}>
      {opcoes.map((o) => {
        const on = valor === o.v;
        const cor = !on ? "" : o.tom === "ok" ? "bg-[#80b02d] text-white" : o.tom === "ruim" ? "bg-[#b3261e] text-white" : "bg-[#381d2a] text-white";
        return (
          <button
            key={o.v}
            type="button"
            onClick={() => onChange(on ? null : o.v)}
            className={`rounded-full font-bold transition active:scale-95 ${pequeno ? "px-3 py-1.5 text-[11px]" : "px-4 py-2 text-xs"} ${on ? cor : "text-[#6e6268]"}`}
          >
            {o.l}
          </button>
        );
      })}
    </div>
  );
}

export const SIM_NAO: Opcao<"sim" | "nao">[] = [
  { v: "sim", l: "Sim", tom: "ok" },
  { v: "nao", l: "Não", tom: "ruim" },
];
export const SIM_NAO_NA: Opcao<"sim" | "nao" | "na">[] = [
  { v: "sim", l: "Sim", tom: "ok" },
  { v: "nao", l: "Não", tom: "ruim" },
  { v: "na", l: "N/A", tom: "neutro" },
];
export const FEITO_NAO_NA: Opcao<"feito" | "nao" | "na">[] = [
  { v: "feito", l: "Feito", tom: "ok" },
  { v: "nao", l: "Não", tom: "ruim" },
  { v: "na", l: "N/A", tom: "neutro" },
];

const iconeCamera = (
  <svg width="16" height="16" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M23 19a2 2 0 01-2 2H3a2 2 0 01-2-2V8a2 2 0 012-2h4l2-3h6l2 3h4a2 2 0 012 2z" /><circle cx="12" cy="13" r="4" />
  </svg>
);
const iconeGaleria = (
  <svg width="16" height="16" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="M21 15l-5-5L5 21" />
  </svg>
);

/** Fotos de uma atividade: até `max`, com botões "Câmera" (abre direto) e "Galeria". */
export function FotosBloco({ fotos, max = 3, onAdicionar, onRemover, onLegenda, desabilitado }: {
  fotos: FotoAtiv[]; max?: number; onAdicionar: (arquivos: File[]) => void; onRemover: (i: number) => void; onLegenda: (i: number, texto: string) => void; desabilitado?: boolean;
}) {
  const camRef = useRef<HTMLInputElement>(null);
  const galRef = useRef<HTMLInputElement>(null);
  const cheio = fotos.length >= max;
  const receber = (e: React.ChangeEvent<HTMLInputElement>) => {
    const arquivos = Array.from(e.target.files || []).slice(0, max - fotos.length);
    e.target.value = "";
    if (arquivos.length) onAdicionar(arquivos);
  };
  return (
    <div>
      {fotos.length > 0 && (
        <div className="grid grid-cols-3 gap-2 mb-2">
          {fotos.map((f, i) => (
            <div key={f.id || i} className="rounded-xl overflow-hidden border border-[#e2dde0] bg-white">
              <div className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={f.previewUrl} alt={f.legenda || "Foto"} className="w-full h-20 object-cover" />
                {f.uploading && <div className="absolute inset-0 bg-black/40 flex items-center justify-center text-white text-[10px] font-bold">Enviando...</div>}
                <button type="button" onClick={() => onRemover(i)} className="absolute top-1 right-1 bg-black/60 text-white w-5 h-5 rounded-full text-[10px]" aria-label="Remover foto">✕</button>
              </div>
              <input
                type="text"
                value={f.legenda}
                onChange={(e) => onLegenda(i, e.target.value)}
                placeholder="Legenda"
                className="w-full text-[11px] p-1.5 outline-none"
              />
            </div>
          ))}
        </div>
      )}
      <div className="flex gap-2">
        <button type="button" disabled={cheio || desabilitado} onClick={() => camRef.current?.click()} className="gs-btn" style={{ padding: "8px 12px", fontSize: 12 }}>
          {iconeCamera} Câmera
        </button>
        <button type="button" disabled={cheio || desabilitado} onClick={() => galRef.current?.click()} className="gs-btn" style={{ padding: "8px 12px", fontSize: 12 }}>
          {iconeGaleria} Galeria
        </button>
        {fotos.length > 0 && <span style={{ alignSelf: "center", fontSize: 11, color: "var(--muted-2)" }}>{fotos.length}/{max}</span>}
        <input ref={camRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={receber} />
        <input ref={galRef} type="file" accept="image/*" multiple className="hidden" onChange={receber} />
      </div>
    </div>
  );
}
