"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "../../lib/supabase";
import MobileShell from "../../components/layout/MobileShell";

// ================= ÍCONES INLINE (Design Premium) =================
const Icons = {
  Search: () => <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>,
  MapPin: () => <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" /></svg>,
  Star: ({ filled }: { filled?: boolean }) => (
    <svg className={`w-5 h-5 transition-all duration-300 ${filled ? "text-[#80b02d] fill-[#80b02d] scale-110" : "text-[#cfc7cb] fill-transparent"}`} viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5">
      <path strokeLinecap="round" strokeLinejoin="round" d="M11.48 3.499a.562.562 0 011.04 0l2.125 5.111a.563.563 0 00.475.345l5.518.442c.499.04.701.663.321.988l-4.204 3.602a.563.563 0 00-.182.557l1.285 5.385a.562.562 0 01-.84.61l-4.725-2.885a.563.563 0 00-.586 0L6.982 20.54a.562.562 0 01-.84-.61l1.285-5.386a.562.562 0 00-.182-.557l-4.204-3.602a.563.563 0 01.321-.988l5.518-.442a.563.563 0 00.475-.345L11.48 3.5z" />
    </svg>
  ),
  ChevronRight: () => <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7" /></svg>,
  FolderOpen: () => <svg className="w-12 h-12" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1" d="M5 19a2 2 0 01-2-2V7a2 2 0 012-2h4l2 2h4a2 2 0 012 2v1M5 19h14a2 2 0 002-2v-5a2 2 0 00-2-2H9a2 2 0 00-2 2v5a2 2 0 01-2 2z" /></svg>
};

type Project = {
  id: string;
  name: string;
  favorite?: boolean;
};

const FAVORITES_KEY = "gs_favorite_projects";

function loadFavorites(): Set<string> {
  try {
    const raw = localStorage.getItem(FAVORITES_KEY);
    return new Set(raw ? JSON.parse(raw) : []);
  } catch {
    return new Set();
  }
}

function saveFavorites(ids: Set<string>) {
  localStorage.setItem(FAVORITES_KEY, JSON.stringify([...ids]));
}

const VAPID_PUBLIC_KEY = "BHGCBVibSMQZBwrB4zgGRYEkBqQ2zDq2p7z7hP43JPaMFmuOWXCb9gyz232gSxSUZOydkP5rQAujRHDVIxbwpzs";

function urlBase64ToUint8Array(base64String: string): ArrayBuffer {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  const arr = new Uint8Array([...raw].map((c) => c.charCodeAt(0)));
  return arr.buffer as ArrayBuffer;
}

export default function MobileHome() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [search, setSearch] = useState("");
  const [notifWarning, setNotifWarning] = useState<string | null>(null);
  const [pendencias, setPendencias] = useState<Record<string, number>>({});

  const router = useRouter();

  async function loadProjects() {
    const { data: p } = await supabase.from("projects").select("*");

    if (p) {
      const favorites = loadFavorites();
      const sorted = p
        .map((proj) => ({ ...proj, favorite: favorites.has(proj.id) }))
        .sort((a, b) => a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" }));
      setProjects(sorted);
    }

    // RDOs pendentes (programados ou em preenchimento) por projeto
    const { data: rdos } = await supabase
      .from("rdo_reports")
      .select("project_id")
      .in("status", ["rascunho", "programado"]);
    const cont: Record<string, number> = {};
    (rdos || []).forEach((r: any) => { cont[r.project_id] = (cont[r.project_id] || 0) + 1; });
    setPendencias(cont);

    // Fix 5: verifica manutenções com prazo próximo ao abrir o app
    checkMaintenanceNotifications();
  }

  useEffect(() => {
    loadProjects();
    registerPushSubscription();
  }, []);

  async function registerPushSubscription() {
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
      setNotifWarning(
        "Seu navegador não suporta notificações push. No iPhone, adicione o app à Tela de Início (Compartilhar → Adicionar à Tela de Início) para poder ativá-las."
      );
      return;
    }

    try {
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;

      let permission = Notification.permission;
      if (permission === "default") {
        permission = await Notification.requestPermission();
      }
      if (permission !== "granted") {
        setNotifWarning(
          "As notificações estão desativadas neste dispositivo. Você não receberá avisos de alarme. Ative nas configurações de notificação do navegador/celular."
        );
        return;
      }

      const existing = await reg.pushManager.getSubscription();
      const sub = existing ?? await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
      });

      const { endpoint, keys } = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
      const { data: { user } } = await supabase.auth.getUser();

      await supabase.from("push_subscriptions").upsert(
        { user_id: user?.id ?? null, endpoint, p256dh: keys.p256dh, auth: keys.auth },
        { onConflict: "endpoint" }
      );
      setNotifWarning(null);
    } catch (err: any) {
      console.error("Push registration failed:", err);
      setNotifWarning("Não foi possível ativar as notificações de alarme neste dispositivo. Tente novamente mais tarde.");
    }
  }

  async function checkMaintenanceNotifications() {
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    const { data } = await supabase
      .from("preventive_maintenances")
      .select("id, name, max_hours, started_at, project_id, projects(name)");
    if (!data) return;
    const notified: string[] = JSON.parse(localStorage.getItem("gs_notified_maintenance") || "[]");
    const newNotified = [...notified];
    data.forEach((eq: any) => {
      if (!eq.name || !eq.max_hours) return;
      const elapsed = (Date.now() - new Date(eq.started_at).getTime()) / 3_600_000;
      const remaining = Number(eq.max_hours) - elapsed;
      const key = `${eq.id}-${Math.floor(elapsed / eq.max_hours * 10)}`;
      if (remaining <= 168 && remaining > 0 && !notified.includes(key)) {
        const projectName = eq.projects?.name || "Projeto";
        new Notification(`GS ${projectName}`, {
          body: `Faltam 7 dias para a troca do ${eq.name}`,
          icon: "/logo.png",
        });
        newNotified.push(key);
      }
    });
    localStorage.setItem("gs_notified_maintenance", JSON.stringify(newNotified));
  }

  function toggleFavorite(id: string) {
    const favorites = loadFavorites();
    if (favorites.has(id)) favorites.delete(id);
    else favorites.add(id);
    saveFavorites(favorites);
    setProjects((prev) =>
      prev.map((p) => (p.id === id ? { ...p, favorite: favorites.has(id) } : p))
    );
  }

  const filteredProjects = projects
    .filter((p) =>
      p.name.toLowerCase().includes(search.toLowerCase())
    )
    .sort((a, b) => {
      if (a.favorite && !b.favorite) return -1;
      if (!a.favorite && b.favorite) return 1;
      return a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" });
    });

  return (
    <MobileShell
      kicker="GreenSoil"
      title="Projetos"
      subtitle="Selecione um projeto para continuar"
    >
      <div className="space-y-5 pt-1">

        {/* AVISO: NOTIFICAÇÕES DE ALARME DESATIVADAS */}
        {notifWarning && (
          <button
            onClick={() => router.push("/mobile/configuracoes")}
            className="w-full text-left rounded-2xl p-4 active:scale-[0.98] transition-transform"
            style={{ background: "#fbf4e3", border: "1px solid #ecd9b4" }}
          >
            <p className="text-sm font-bold" style={{ color: "#7a5410" }}>Notificações de alarme desativadas</p>
            <p className="text-xs mt-1" style={{ color: "#9a6b12" }}>{notifWarning}</p>
          </button>
        )}

        {/* BUSCA */}
        <div className="relative group">
          <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none" style={{ color: "var(--muted-2)" }}>
            <Icons.Search />
          </div>
          <input
            placeholder="Buscar projeto..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full bg-white rounded-full py-3.5 pl-12 pr-4 text-sm font-medium outline-none transition-all placeholder:text-[#b8adb3]"
            style={{ border: "1px solid var(--line)", color: "var(--vinho)", boxShadow: "var(--sombra)" }}
          />
        </div>

        {/* LISTA DE PROJETOS */}
        {filteredProjects.length === 0 ? (
          <div className="flex flex-col items-center justify-center mt-16 space-y-3" style={{ color: "var(--muted-2)" }}>
            <Icons.FolderOpen />
            <p className="text-sm font-medium">Nenhum projeto encontrado.</p>
          </div>
        ) : (
          <div className="gsm-list">
            {filteredProjects.map((project) => {
              const [codigo, ...resto] = String(project.name).split(",");
              const nome = resto.join(",").trim();
              const pend = pendencias[project.id] || 0;
              return (
                <div
                  key={project.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => router.push(`/mobile/projetos/${project.id}`)}
                  onKeyDown={(e) => { if (e.key === "Enter") router.push(`/mobile/projetos/${project.id}`); }}
                  className="gsm-row"
                >
                  <div style={{ flex: 1, minWidth: 0 }}>
                    {nome && <div className="gs-kicker" style={{ marginBottom: 6 }}>{codigo}</div>}
                    <h3 style={{ font: "800 17px/1.2 var(--font-display)", color: "var(--vinho)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {nome || project.name}
                    </h3>
                    {pend > 0 && (
                      <span className="gs-chip vinho" style={{ marginTop: 8 }}>
                        {pend} {pend === 1 ? "RDO pendente" : "RDOs pendentes"}
                      </span>
                    )}
                  </div>

                  <div
                    onClick={(e) => { e.stopPropagation(); toggleFavorite(project.id); }}
                    className="p-2 -m-2"
                    role="button"
                    aria-label="Favoritar"
                  >
                    <Icons.Star filled={project.favorite} />
                  </div>
                  <span style={{ color: "var(--muted-2)" }}><Icons.ChevronRight /></span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </MobileShell>
  );
}
