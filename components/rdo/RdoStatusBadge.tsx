const STATUS_CONFIG: Record<string, { label: string; className: string }> = {
  programado: { label: "Programado", className: "aviso" },
  rascunho: { label: "Em preenchimento", className: "vinho" },
  finalizado: { label: "Finalizado", className: "ok" },
};

export function RdoStatusBadge({ status }: { status: string }) {
  const cfg = STATUS_CONFIG[status] ?? { label: status || "—", className: "" };
  return <span className={`gs-chip ${cfg.className}`}>{cfg.label}</span>;
}
