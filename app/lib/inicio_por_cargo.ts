// ═══════════════════════════════════════════════════════════════════════
// 🏠 14/11/2026 — Tela de início por cargo (grupo de permissão)
//   • Vendedor / PAP / VENDAS → /crm/inicio (tela do vendedor)
//   • Os outros cargos continuam caindo na Visão Geral (/crm/dashboard)
//   • Gestores (Supervisor, Gerente, Diretor, Administração Geral) publicam no mural
// ═══════════════════════════════════════════════════════════════════════

export const normalizarNome = (s: any) =>
  String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

const GRUPOS_VENDEDOR = new Set(["vendedor", "pap", "vendas"]);
const GRUPOS_GESTOR = new Set(["supervisor", "gerente", "diretor", "administracao geral", "administrador geral"]);

export const ehGrupoVendedor = (grupoNome: any) => GRUPOS_VENDEDOR.has(normalizarNome(grupoNome));
export const ehGrupoGestor = (grupoNome: any) => GRUPOS_GESTOR.has(normalizarNome(grupoNome));

// ── 📅 15/11/2026: Data de instalação ─────────────────────────────────
//   O vendedor só preenche a DATA DE AGENDAMENTO. A data de instalação é preenchida sozinha
//   quando o status vira "Instalada" (gatilho garantir_data_instalacao_venda + tela). Só BKO / gestores
//   veem e corrigem, e só com a venda "Aguardando instalação" ou instalada. Venda "Aguardando…" salva pelo vendedor fica sem data de instalação.
//   (A comissão/folha/metas usam a data de instalação: não pode sair do sistema.)
export const statusContaComoInstalada = (status: any) => ["INSTALADA", "BACKLOG"].includes(String(status ?? "").trim().toUpperCase());
export const statusAntesDaInstalacao = (status: any) => String(status ?? "").trim().toUpperCase().startsWith("AGUARDANDO");
/** O campo só aparece com a venda "Aguardando instalação" ou instalada (Instalada / Backlog). */
export const statusMostraDataInstalacao = (status: any) =>
  statusContaComoInstalada(status) || normalizarNome(status) === "aguardando instalacao";
export const podeAjustarDataInstalacao = (grupoNome: any, superAdmin = false) =>
  superAdmin || ehGrupoGestor(grupoNome) || normalizarNome(grupoNome) === "bko";

// ── 🔒 30/11/2026: vendedor e supervisor não alteram o STATUS da venda nem EXCLUEM vendas ──
//   Vale pelo cargo (grupo), mesmo que o grupo tenha "ver vendas da fila/equipe/todas" marcado.
//   Sem grupo e sem ser admin → também fica bloqueado.
export const cargoSemStatusNemExclusao = (grupoNome: any, superAdmin = false): boolean => {
  if (superAdmin) return false;
  const n = normalizarNome(grupoNome);
  return !n || GRUPOS_VENDEDOR.has(n) || n.includes("vendedor") || n.includes("supervisor");
};

/** Primeira tela depois do login, conforme o cargo. */
export const telaInicialDoGrupo = (grupoNome: any) => (ehGrupoVendedor(grupoNome) ? "/crm/inicio" : "/crm/dashboard");
