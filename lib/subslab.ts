// Ponto de amostragem sub-slab (Vapor Pin sob a laje).
// Guardado em soil_descriptions com tipo_registro = 'subslab'. As camadas (layers) e a
// profundidade_total desses registros ficam em CENTÍMETROS (os perfis de poço ficam em metros).

export type SubslabFuro = {
  diametro_mm: string; // broca
  de_cm: string;
  ate_cm: string;
};

export type SubslabData = {
  furos: SubslabFuro[];
  vapor_pin_cm: string;     // comprimento do Vapor Pin (ex.: 5)
  tampa: boolean;           // tampa de proteção rente ao piso
  prefiltro_areia: boolean; // areia no furo de menor diâmetro
  local: string;            // edificação / ambiente
  observacoes: string;
};

export function subslabVazio(): SubslabData {
  return {
    furos: [
      { diametro_mm: "38", de_cm: "0", ate_cm: "" },
      { diametro_mm: "16", de_cm: "", ate_cm: "" },
    ],
    vapor_pin_cm: "5",
    tampa: true,
    prefiltro_areia: true,
    local: "",
    observacoes: "",
  };
}

export function subslabDoRegistro(raw: any): SubslabData {
  const base = subslabVazio();
  if (!raw || typeof raw !== "object") return base;
  return {
    furos: Array.isArray(raw.furos) && raw.furos.length > 0 ? raw.furos : base.furos,
    vapor_pin_cm: raw.vapor_pin_cm ?? base.vapor_pin_cm,
    tampa: raw.tampa ?? base.tampa,
    prefiltro_areia: raw.prefiltro_areia ?? base.prefiltro_areia,
    local: raw.local ?? "",
    observacoes: raw.observacoes ?? "",
  };
}

export function ehSubslab(registro: { tipo_registro?: string | null } | null | undefined): boolean {
  return registro?.tipo_registro === "subslab";
}

const num = (v: string | number | null | undefined) => parseFloat(String(v ?? "").replace(",", "."));

/** Lista de pendências que impedem concluir o perfil (vazia = ok). */
export function validarSubslab(
  d: { nomenclatura_poco: string; data: string },
  layers: { de: string; ate: string; tipo: string }[],
  s: SubslabData,
): string[] {
  const erros: string[] = [];
  if (!d.nomenclatura_poco.trim()) erros.push("Informe o(s) ponto(s) (ex.: SS-01).");
  if (!d.data) erros.push("Informe a data.");
  const camadas = layers.filter((l) => l.de !== "" || l.ate !== "" || l.tipo);
  if (camadas.length === 0) erros.push("Descreva ao menos uma camada.");
  camadas.forEach((l, i) => {
    const de = num(l.de), ate = num(l.ate);
    if (isNaN(de) || isNaN(ate) || ate <= de) erros.push(`Camada ${i + 1}: profundidades inválidas (Até deve ser maior que De).`);
    else if (!l.tipo) erros.push(`Camada ${i + 1}: escolha o tipo de material.`);
  });
  const furos = s.furos.filter((f) => f.diametro_mm !== "" || f.de_cm !== "" || f.ate_cm !== "");
  if (furos.length === 0) erros.push("Informe ao menos um furo (broca).");
  furos.forEach((f, i) => {
    const dm = num(f.diametro_mm), de = num(f.de_cm), ate = num(f.ate_cm);
    if (isNaN(dm) || dm <= 0 || isNaN(de) || isNaN(ate) || ate <= de) erros.push(`Furo ${i + 1}: informe diâmetro e profundidades (Até maior que De).`);
  });
  return erros;
}
