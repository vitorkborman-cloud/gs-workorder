// Nome completo de cada colaborador, pela parte do e-mail antes do "@".
// Quem não estiver aqui cai no nome do perfil ou, por último, no próprio login.
// Usado para "Preenchido por" (RDO) e "Elaborado por" (ficha de solo).
const NOMES_POR_LOGIN: Record<string, string> = {
  "v.borman": "Vitor Borman",
  "v.oliveira": "Victor Hugo Oliveira",
  "f.oliveira": "Fábio Oliveira",
  "w.santos": "Wellington Santos",
  "m.santos": "Michael Santos",
  "g.calegari": "Gustavo Calegari",
};

export function nomeDoUsuario(user: { email?: string | null; user_metadata?: any } | null | undefined): string {
  const login = (user?.email || "").split("@")[0].toLowerCase();
  return NOMES_POR_LOGIN[login] || user?.user_metadata?.full_name || user?.user_metadata?.name || login;
}
