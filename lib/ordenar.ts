// Ordenação padrão das listas do app:
//  - RDOs, fichas de físico-químicos (amostragens) e afins: por data, da mais recente para a mais antiga.
//  - Perfis descritivos (poços): ordem alfabética "natural" (PM-2 antes de PM-10).

const collator = new Intl.Collator("pt-BR", { numeric: true, sensitivity: "base" });

/** Comparador alfabético natural (ignora maiúsculas/acentos; números por valor). */
export function compararTexto(a: string | null | undefined, b: string | null | undefined): number {
  return collator.compare((a ?? "").trim(), (b ?? "").trim());
}

/** Nome exibido do perfil/poço — o mesmo usado nos cartões e seletores. */
export function nomePerfil(p: { nomenclatura_poco?: string | null; nome_sondagem?: string | null }): string {
  return (p.nomenclatura_poco || p.nome_sondagem || "").trim();
}

/** Perfis em ordem alfabética (sem identificação por último). */
export function ordenarPerfis<T extends { nomenclatura_poco?: string | null; nome_sondagem?: string | null }>(lista: T[]): T[] {
  return [...lista].sort((a, b) => {
    const na = nomePerfil(a), nb = nomePerfil(b);
    if (!na && nb) return 1;
    if (na && !nb) return -1;
    return compararTexto(na, nb);
  });
}

function chaveData(r: { data?: string | null; scheduled_date?: string | null; created_at?: string | null }): string {
  return (r.data || r.scheduled_date || (r.created_at ? r.created_at.slice(0, 10) : "") || "").slice(0, 10);
}

/** Registros por data (mais recente primeiro). Empate: o criado por último vem antes. */
export function ordenarPorDataDesc<T extends { data?: string | null; scheduled_date?: string | null; created_at?: string | null }>(lista: T[]): T[] {
  return [...lista].sort((a, b) => {
    const d = chaveData(b).localeCompare(chaveData(a));
    if (d !== 0) return d;
    return (b.created_at || "").localeCompare(a.created_at || "");
  });
}
