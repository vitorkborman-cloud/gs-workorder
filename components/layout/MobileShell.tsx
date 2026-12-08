"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";

type Props = {
  title: string;
  subtitle?: string;
  /** Texto pequeno em verde acima do título (ex.: código do projeto). */
  kicker?: string;
  backHref?: string;
  children: React.ReactNode;
  actions?: React.ReactNode;
  /** Força mostrar/ocultar a barra de navegação de baixo. Padrão: só nas telas de lista. */
  nav?: boolean;
};

const ic = {
  proj: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" /></svg>,
  mod: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></svg>,
  rdo: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8l-5-5zM14 3v5h5M9 13h6M9 17h6" /></svg>,
  bell: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8a6 6 0 10-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 01-3.4 0" /></svg>,
};

// Barra de navegação de baixo (pílula vinho com botão claro deslizante), no mesmo
// desenho do desktop. Só aparece nas telas de lista: nos formulários a barra de
// ações (Salvar/Finalizar) ocupa o rodapé.
function MobileNav() {
  const pathname = usePathname();
  const router = useRouter();
  const projectId = pathname.match(/^\/mobile\/projetos\/([^/]+)/)?.[1] ?? null;

  const itens = useMemo(() => {
    const base = [{ key: "projetos", label: "Projetos", href: "/mobile", icon: ic.proj }];
    if (projectId) {
      base.push({ key: "modulos", label: "Módulos", href: `/mobile/projetos/${projectId}`, icon: ic.mod });
      base.push({ key: "rdo", label: "RDO", href: `/mobile/projetos/${projectId}/rdo`, icon: ic.rdo });
    }
    base.push({ key: "alertas", label: "Alertas", href: "/mobile/configuracoes", icon: ic.bell });
    return base;
  }, [projectId]);

  const ativo = pathname === "/mobile" ? "projetos"
    : pathname.startsWith("/mobile/configuracoes") ? "alertas"
    : projectId && pathname === `/mobile/projetos/${projectId}` ? "modulos"
    : projectId && pathname.startsWith(`/mobile/projetos/${projectId}/rdo`) ? "rdo"
    : null;

  const ref = useRef<HTMLDivElement>(null);
  const [ind, setInd] = useState<{ x: number; w: number } | null>(null);
  const [pronto, setPronto] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>(`[data-k="${ativo}"]`);
    if (!el) { setInd(null); return; }
    setInd({ x: el.offsetLeft, w: el.offsetWidth });
    const t = setTimeout(() => setPronto(true), 60);
    return () => clearTimeout(t);
  }, [ativo, itens]);

  return (
    <nav className="gsm-nav gs-pill" aria-label="Navegação">
      <div className="gsm-nav-in" ref={ref}>
        <span
          aria-hidden="true"
          style={{
            position: "absolute", zIndex: 0, left: 0, top: 0, bottom: 0, borderRadius: 999,
            background: "linear-gradient(180deg, #ffffff, #efebed)", boxShadow: "inset 0 1px 0 #fff, 0 2px 6px #00000059",
            width: ind?.w ?? 0, transform: `translateX(${ind?.x ?? 0}px)`, opacity: ind ? 1 : 0,
            transition: pronto ? "transform .45s cubic-bezier(.3,1.3,.5,1), width .45s cubic-bezier(.3,1.3,.5,1)" : "none",
          }}
        />
        {itens.map((i) => (
          <button
            key={i.key}
            type="button"
            data-k={i.key}
            aria-label={i.label}
            onClick={() => router.push(i.href)}
            className={`gsm-nav-item ${ativo === i.key ? "on" : ""}`}
            style={{ padding: ativo === i.key ? "0 18px" : "0 14px" }}
          >
            {i.icon}
            {ativo === i.key && <span>{i.label}</span>}
          </button>
        ))}
      </div>
    </nav>
  );
}

export default function MobileShell({ title, subtitle, kicker, backHref, children, actions, nav }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const mostrarNav = nav ?? /^\/mobile(\/configuracoes|\/projetos\/[^/]+(\/[^/]+)?)?\/?$/.test(pathname);

  return (
    <div className="gsm-wrap">

      {/* CABEÇALHO */}
      <header className="gsm-top">
        <div style={{ maxWidth: 576, margin: "0 auto", display: "flex", alignItems: "center", gap: 12 }}>
          {backHref && (
            <button onClick={() => router.push(backHref)} className="gsm-back active:scale-90 transition" aria-label="Voltar">
              <svg width="16" height="16" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.6" d="M15 19l-7-7 7-7" />
              </svg>
            </button>
          )}
          <div style={{ minWidth: 0, flex: 1 }}>
            {kicker && <div className="gs-kicker" style={{ marginBottom: 5 }}>{kicker}</div>}
            <h1 className="gsm-title" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{title}</h1>
            {subtitle && (
              <p style={{ color: "var(--muted)", fontSize: 13, marginTop: 3, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{subtitle}</p>
            )}
          </div>
          {actions && <div style={{ flexShrink: 0 }}>{actions}</div>}
        </div>
      </header>

      {/* CONTEÚDO */}
      <div style={{ maxWidth: 576, margin: "0 auto", padding: `8px 16px ${mostrarNav ? 104 : 40}px` }}>
        {children}
      </div>

      {mostrarNav && <MobileNav />}
    </div>
  );
}
