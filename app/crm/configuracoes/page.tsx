"use client";
import { useState, useEffect, useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase } from "../../lib/supabase";
import { ConfigVendasPlanos } from "./_components/ConfigVendasPlanos";
import { ConfigMotivosReprovacao } from "./_components/ConfigMotivosReprovacao";
import { ClassificacaoComercial } from "./_components/ClassificacaoComercial";
import { isSuperAdmin as ehSuperAdminMaster } from "../../lib/superAdmin";
import GruposPermissaoSection from "../../components/GruposPermissaoSection";
import { usePermissao } from "../../hooks/usePermissao";
import { useTemPermissao } from "../../hooks/useTemPermissao";

// ═══════════════════════════════════════════════════════════════════════
// ⚙️ CONFIGURAÇÕES — UnitaSystem (single-tenant, premium)
// ───────────────────────────────────────────────────────────────────────
// 5 abas em tabs visuais: Usuários · Equipes · Filas · Permissões · Geral
// 🆕 v4: Equipes em BOTÕES (multi) liberam as filas dessas equipes em BOTÕES
//        — dropdown de equipe e de fila removidos. fila_id continua única;
//        equipe_id é derivado da fila escolhida (ou da 1ª equipe marcada).
// Estado da aba persistido em ?tab=... pra navegação direta
// Real-time em tudo, busca por aba, modo demo robusto
// ═══════════════════════════════════════════════════════════════════════

type Usuario = {
  id?: number;
  auth_user_id?: string;
  email: string;
  nome: string;
  role: "admin" | "supervisor" | "atendente";
  equipe_id?: number | null;
  fila_id?: number | null; // equipe comercial (nome legado)
  fila_operacional_id?: number | null; // nova fila operacional
  // fila de atendimento (1 por usuário, depende da equipe)
  exige_selfie?: boolean | null; // 🤳 bater ponto com selfie (true) ou só GPS (false)
  exige_ponto?: boolean | null;  // 🕐 precisa bater ponto pra acessar o sistema (true) ou não (false)
  equipes_acesso?: number[] | null; // equipes que o usuário pode VER (BKO/gerente) + libera as filas
  filas_acesso?: number[] | null; // filas (múltiplas) que o usuário atende/vê
  canais_acesso?: number[] | null; // 📡 canais (conexões) que o usuário pode ver/atender
  ativo?: boolean;
  primeiro_acesso?: boolean;
  ramal?: string | null;
  telefone?: string | null;
  grupo_id?: number | null;
  created_at?: string;
};

type Equipe = {
  id: number;
  nome: string;
  cor: string;
  icone: string;
  descricao: string | null;
  ativo: boolean;
  created_at?: string;
};

type Fila = {
  id: number;
  nome: string;
  cor: string;
  icone: string;
  descricao: string | null;
  equipe_id: number | null;
  ativo: boolean;
  created_at?: string;
  responsavel_usuario_id?: number | null;
  valor_comissao_supervisor?: number | null;
};

type FilaOperacional = { id: number; equipe_id: number; nome: string; descricao?: string | null; cor: string; icone: string; ativo: boolean };

type GrupoPermissao = {
  id: number;
  nome: string;
  descricao: string;
  permissoes: Record<string, boolean>;
  icone?: string | null; // coluna existente em grupos_permissao
};

type Aba = "usuarios" | "equipes" | "filas" | "filas_operacionais" | "permissoes" | "vendas" | "geral";

const CATEGORIAS_PERMISSAO = [
  { nome: "🎯 CRM", cor: "#16a34a", permissoes: [
    { key: "crm_acessar", label: "Acessar o CRM" },
    { key: "dashboard", label: "Dashboard de vendas" },
    { key: "funil", label: "Ver funil de vendas" },
    { key: "vendas_proprio", label: "Ver próprias vendas" },
    { key: "vendas_fila", label: "Ver vendas da própria fila" },
    { key: "vendas_equipe", label: "Ver vendas do próprio PDV/equipe" },
    { key: "vendas_todas", label: "Ver todas as vendas" },
    { key: "proposta_criar", label: "Criar propostas" },
    { key: "contatos_ver", label: "Ver contatos" },
    { key: "contatos_editar", label: "Editar cadastro de contatos" },
    { key: "etiquetas", label: "Gerenciar etiquetas" },
  ]},
  { nome: "💬 Chatbot", cor: "#3b82f6", permissoes: [
    { key: "chatbot_acessar", label: "Acessar o Chatbot" },
    { key: "chat_proprio", label: "Ver próprios atendimentos" },
    { key: "chat_todos", label: "Ver todos atendimentos" },
    { key: "chat_interno", label: "Chat interno (conversar c/ equipe)" },
    { key: "respostas_rapidas", label: "Usar respostas rápidas" },
    { key: "transferir_chat", label: "Transferir conversas" },
    { key: "finalizar_chat", label: "Finalizar atendimentos" },
    { key: "disparo_enviar", label: "Enviar disparos em massa" },
    { key: "templates_waba", label: "Gerenciar templates WABA" },
  ]},
  { nome: "📞 Telefonia", cor: "#0d9488", permissoes: [
    { key: "telefonia_acessar", label: "Acessar a Telefonia" },
    { key: "voip_usar", label: "Fazer ligações (softphone)" },
    { key: "voip_conexoes", label: "Gerenciar conexões VOIP" },
    { key: "voip_campanhas", label: "Criar campanhas VOIP" },
    { key: "relatorios_voip", label: "Relatórios de telefonia" },
  ]},
  { nome: "💰 Cobrança", cor: "#dc2626", permissoes: [
    { key: "cobranca", label: "Acessar a Cobrança (tudo)" },
    { key: "cobranca_dashboard", label: "↳ Dashboard de cobrança" },
    { key: "cobranca_negociacoes", label: "↳ Negociações (faturas/disparos)" },
    { key: "cobranca_planilha", label: "↳ Atualizar planilha de pagamento" },
  ]},
  { nome: "🛠️ Suporte", cor: "#0d9488", permissoes: [
    { key: "suporte", label: "Acessar o Suporte" },
  ]},
  { nome: "🧑‍💼 RH", cor: "#4f46e5", permissoes: [
    { key: "rh", label: "Acessar o RH (tudo)" },
    // Visão Geral
    { key: "rh_dashboard", label: "↳ Dashboard" },
    { key: "rh_indicadores", label: "↳ Indicadores" },
    // Pessoas
    { key: "rh_funcionarios", label: "↳ Funcionários" },
    { key: "rh_funcionarios_editar", label: "      ✏️ editar Funcionários" },
    { key: "rh_departamentos", label: "↳ Departamentos" },
    { key: "rh_departamentos_editar", label: "      ✏️ editar Departamentos" },
    { key: "rh_cargos", label: "↳ Cargos & Salários" },
    { key: "rh_cargos_editar", label: "      ✏️ editar Cargos & Salários" },
    // Folha de Pagamento
    { key: "rh_folha", label: "↳ Folha do Mês" },
    { key: "rh_folha_editar", label: "      ✏️ editar Folha do Mês" },
    { key: "rh_holerites", label: "↳ Holerites" },
    { key: "rh_holerites_editar", label: "      ✏️ editar Holerites" },
    { key: "rh_encargos", label: "↳ Encargos & Impostos" },
    { key: "rh_encargos_editar", label: "      ✏️ editar Encargos & Impostos" },
    // Jornada & Tempo
    { key: "rh_ponto", label: "↳ Ponto / Frequência (todos)" },
    { key: "rh_ponto_editar", label: "      ✏️ editar Ponto / Frequência" },
    { key: "rh_ponto_fila", label: "↳ Ponto / Frequência (só da própria fila)" },
    { key: "rh_ferias", label: "↳ Férias" },
    { key: "rh_ferias_editar", label: "      ✏️ editar Férias" },
    { key: "rh_afastamentos", label: "↳ Afastamentos" },
    { key: "rh_afastamentos_editar", label: "      ✏️ editar Afastamentos" },
    { key: "rh_banco_horas", label: "↳ Banco de Horas" },
    { key: "rh_banco_horas_editar", label: "      ✏️ editar Banco de Horas" },
    // Benefícios
    { key: "rh_beneficios", label: "↳ Benefícios" },
    { key: "rh_beneficios_editar", label: "      ✏️ editar Benefícios" },
    { key: "rh_vale_transporte", label: "↳ Vale Transporte" },
    { key: "rh_vale_transporte_editar", label: "      ✏️ editar Vale Transporte" },
    { key: "rh_vale_refeicao", label: "↳ Vale Refeição" },
    { key: "rh_vale_refeicao_editar", label: "      ✏️ editar Vale Refeição" },
    { key: "rh_plano_saude", label: "↳ Plano de Saúde" },
    { key: "rh_plano_saude_editar", label: "      ✏️ editar Plano de Saúde" },
    // Recrutamento
    { key: "rh_vagas", label: "↳ Vagas" },
    { key: "rh_vagas_editar", label: "      ✏️ editar Vagas" },
    { key: "rh_candidatos", label: "↳ Candidatos" },
    { key: "rh_candidatos_editar", label: "      ✏️ editar Candidatos" },
    { key: "rh_selecao", label: "↳ Processos Seletivos" },
    { key: "rh_selecao_editar", label: "      ✏️ editar Processos Seletivos" },
    // Desenvolvimento
    { key: "rh_treinamentos", label: "↳ Treinamentos" },
    { key: "rh_treinamentos_editar", label: "      ✏️ editar Treinamentos" },
    { key: "rh_avaliacoes", label: "↳ Avaliações de Desempenho" },
    { key: "rh_avaliacoes_editar", label: "      ✏️ editar Avaliações de Desempenho" },
    // Documentos
    { key: "rh_documentos", label: "↳ Documentos" },
    { key: "rh_documentos_editar", label: "      ✏️ editar Documentos" },
    { key: "rh_contratos", label: "↳ Contratos" },
    { key: "rh_contratos_editar", label: "      ✏️ editar Contratos" },
    // Config
    { key: "rh_config", label: "↳ Configurações do RH" },
    { key: "rh_config_editar", label: "      ✏️ editar Configurações do RH" },
  ]},
  { nome: "💵 Financeiro", cor: "#d97706", permissoes: [
    { key: "financeiro_acessar", label: "Acessar o Financeiro" },
  ]},
  { nome: "🕐 Bater Ponto", cor: "#db2777", permissoes: [
    { key: "bater_ponto", label: "Acessar o Bater Ponto" },
  ]},
  { nome: "⚙️ Administração", cor: "#64748b", permissoes: [
    { key: "conexoes", label: "Gerenciar conexões WhatsApp" },
    { key: "filas", label: "Gerenciar filas" },
    { key: "usuarios_gerenciar", label: "Gerenciar usuários" },
    { key: "grupos_permissao", label: "Gerenciar grupos de permissão" },
    { key: "configuracoes_workspace", label: "Configurações do sistema" },
    { key: "relatorios", label: "Relatórios de atendimento" },
    { key: "roleta_gerenciar", label: "Gerenciar roleta" },
  ]},
  { nome: "👤 Pessoal", cor: "#0ea5e9", permissoes: [
    { key: "config_proprio", label: "Editar próprio perfil" },
  ]},
];
const TODAS_PERMISSOES = CATEGORIAS_PERMISSAO.flatMap(c => c.permissoes);
const PERMISSOES_PADRAO: Record<string, boolean> = TODAS_PERMISSOES.reduce((acc, p) => { acc[p.key] = false; return acc; }, {} as Record<string, boolean>);
// 👤 "Editar próprio perfil" vem LIGADO por padrão em todo grupo novo —
//    todo usuário deve conseguir mexer no próprio cadastro.
PERMISSOES_PADRAO.config_proprio = true;
const LABELS_MAP: Record<string, string> = TODAS_PERMISSOES.reduce((acc, p) => { acc[p.key] = p.label; return acc; }, {} as Record<string, string>);

const CORES_DISPONIVEIS = ["#2563eb", "#3b82f6", "#8b5cf6", "#a855f7", "#ec4899", "#dc2626", "#f59e0b", "#16a34a", "#06b6d4", "#6366f1", "#0ea5e9", "#14b8a6"];
const ICONES_EQUIPE = ["👥", "🚀", "⚡", "🎯", "💼", "🏢", "🌐", "📞", "💰", "🛠️", "🎨", "📊"];
const ICONES_FILA = ["🎯", "📞", "💬", "🛠️", "💰", "🌐", "📋", "🔔", "🚀", "⚡", "📨", "🎫"];

const initialsFromName = (nome: string) =>
  nome.split(" ").filter(Boolean).slice(0, 2).map(p => p[0]?.toUpperCase() || "").join("") || "?";

const corHashFromString = (s: string) => {
  const cores = ["#2563eb", "#3b82f6", "#8b5cf6", "#ec4899", "#f59e0b", "#16a34a", "#06b6d4", "#6366f1"];
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return cores[Math.abs(h) % cores.length];
};

export default function Configuracoes() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { isDono, isSuperAdmin, perfil, permissoes } = usePermissao();
  // 🛡️ Sistema novo de permissões
  const perm = useTemPermissao();
  const escopoVerUsuarios   = perm.escopo("cfg_usuarios.ver");
  const escopoCriarUsuarios = perm.escopo("cfg_usuarios.criar");
  const escopoEditarUsr     = perm.escopo("cfg_usuarios.editar");
  const escopoExcluirUsr    = perm.escopo("cfg_usuarios.excluir");
  const novoPodeMudarGrupo  = perm.tem("cfg_usuarios.mudar_grupo");
  const escopoVerEquipes    = perm.escopo("cfg_equipes.ver");
  const escopoEditarEquipes = perm.escopo("cfg_equipes.editar");
  const novoPodeCriarEquipe = perm.tem("cfg_equipes.criar");
  const novoPodeExcluirEquipe = perm.tem("cfg_equipes.excluir");
  const escopoFilas         = perm.escopo("cfg_filas.gerenciar");
  const novoPodeVerGrupos   = perm.tem("cfg_grupos.ver");
  const novoPodeCrudGrupos  = perm.tem("cfg_grupos.crud");
  const novoPodeConfigGeral = perm.tem("cfg_geral.acessar");

  // Variáveis combinadas (antigo OR novo)
  const podeGerenciarUsuarios = isDono || isSuperAdmin || perm.superAdmin || perfil === "Administrador"
    || !!permissoes?.usuarios_gerenciar
    || escopoVerUsuarios !== "none";
  const podeGerenciarFilas = isDono || isSuperAdmin || perm.superAdmin || perfil === "Administrador"
    || !!permissoes?.filas
    || escopoFilas !== "none";
  const podeGerenciarGrupos = isDono || isSuperAdmin || perm.superAdmin || perfil === "Administrador"
    || !!permissoes?.grupos_permissao
    || novoPodeVerGrupos || novoPodeCrudGrupos;
  // Etapa 07: removida a leitura de `permissoes.configuracoes_sistema` — usePermissao só copia as chaves
  // conhecidas de PERMISSOES_ZERO, então ela era sempre undefined (condição morta, erro TS2339).
  const podeConfigSistema = isDono || isSuperAdmin || perm.superAdmin || perfil === "Administrador"
    || novoPodeConfigGeral;
  const algumaPermissao = podeGerenciarUsuarios || podeGerenciarFilas || podeGerenciarGrupos || podeConfigSistema;

  // ═══ Aba atual (persistida em URL) ═══
  const abaUrl = (searchParams.get("tab") as Aba) || "usuarios";
  const [abaAtiva, setAbaAtiva] = useState<Aba>(abaUrl);
  const trocarAba = (a: Aba) => {
    setAbaAtiva(a);
    const sp = new URLSearchParams(searchParams.toString());
    sp.set("tab", a);
    router.replace(`/crm/configuracoes?${sp.toString()}`);
  };

  // ═══ Estados ═══
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [equipes, setEquipes] = useState<Equipe[]>([]);
  const [filas, setFilas] = useState<Fila[]>([]);
  const [filasOperacionais, setFilasOperacionais] = useState<FilaOperacional[]>([]);
  const [canais, setCanais] = useState<{ id: number; nome: string; tipo: string }[]>([]);
  const [gruposPermissao, setGruposPermissao] = useState<GrupoPermissao[]>([]);
  const [loadingInicial, setLoadingInicial] = useState(true);
  const [tabelasFaltando, setTabelasFaltando] = useState<string[]>([]);

  // Mobile
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 768);
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);

  // ═══ Estilos ═══
  const IS = {
    width: "100%", background: "#ffffff", border: "1px solid #e5e7eb", borderRadius: 10,
    padding: "10px 14px", color: "#1f2937", fontSize: 14, boxSizing: "border-box" as const,
    outline: "none", transition: "border-color 0.15s, box-shadow 0.15s",
  };
  const cardStyle = {
    background: "#ffffff", borderRadius: 14, border: "1px solid #e5e7eb",
    boxShadow: "0 1px 3px rgba(0,0,0,0.06), 0 1px 2px rgba(0,0,0,0.04)",
  };
  const labelStyle = {
    color: "#6b7280", fontSize: 11, fontWeight: 700,
    textTransform: "uppercase" as const, letterSpacing: 0.5,
    display: "block" as const, marginBottom: 6,
  };

  // ═══ FETCHES ═══
  const fetchUsuarios = async () => {
    const { data, error } = await supabase.from("usuarios").select("*").order("created_at", { ascending: false });
    if (error?.code === "PGRST205") { setTabelasFaltando(p => p.includes("usuarios") ? p : [...p, "usuarios"]); return; }
    if (data) setUsuarios(data);
  };
  const fetchEquipes = async () => {
    const { data, error } = await supabase.from("equipes").select("*").eq("ativo", true).order("nome", { ascending: true });
    if (error?.code === "PGRST205") { setTabelasFaltando(p => p.includes("equipes") ? p : [...p, "equipes"]); return; }
    if (data) setEquipes(data);
  };
  const fetchFilas = async () => {
    const { data, error } = await supabase.from("filas").select("*").eq("ativo", true).order("nome", { ascending: true });
    if (error?.code === "PGRST205") { setTabelasFaltando(p => p.includes("filas") ? p : [...p, "filas"]); return; }
    if (data) setFilas(data);
    try {
      const { data: cx } = await supabase.from("conexoes").select("id, nome, tipo").order("nome", { ascending: true });
      if (cx) setCanais(cx);
    } catch {}
  };
  const fetchFilasOperacionais = async () => {
    const { data, error } = await supabase.from("filas_operacionais").select("*").eq("ativo", true).order("nome", { ascending: true });
    if (error?.code === "PGRST205" || error?.code === "PGRST204") { setTabelasFaltando(p => p.includes("filas_operacionais") ? p : [...p, "filas_operacionais"]); return; }
    if (data) setFilasOperacionais(data as FilaOperacional[]);
  };
  const fetchGrupos = async () => {
    const { data, error } = await supabase.from("grupos_permissao").select("*").order("created_at", { ascending: false });
    if (error?.code === "PGRST205") { setTabelasFaltando(p => p.includes("grupos_permissao") ? p : [...p, "grupos_permissao"]); return; }
    if (data) setGruposPermissao(data);
  };

  // Init
  useEffect(() => {
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { router.push("/"); return; }
      await Promise.all([fetchUsuarios(), fetchEquipes(), fetchFilas(), fetchFilasOperacionais(), fetchGrupos()]);
      setLoadingInicial(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Real-time
  useEffect(() => {
    const ch = supabase.channel("config_rt_unita")
      .on("postgres_changes", { event: "*", schema: "public", table: "usuarios" }, fetchUsuarios)
      .on("postgres_changes", { event: "*", schema: "public", table: "equipes" }, fetchEquipes)
      .on("postgres_changes", { event: "*", schema: "public", table: "filas" }, fetchFilas)
      .on("postgres_changes", { event: "*", schema: "public", table: "filas_operacionais" }, fetchFilasOperacionais)
      .on("postgres_changes", { event: "*", schema: "public", table: "grupos_permissao" }, fetchGrupos)
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, []);

  // ═══ HELPERS DE LOOKUP ═══
  const equipeById = useMemo(() => {
    const m = new Map<number, Equipe>();
    equipes.forEach(e => m.set(e.id, e));
    return m;
  }, [equipes]);

  const usuariosPorEquipe = useMemo(() => {
    const m = new Map<number, number>();
    usuarios.forEach(u => {
      if (u.equipe_id) m.set(u.equipe_id, (m.get(u.equipe_id) || 0) + 1);
    });
    return m;
  }, [usuarios]);

  const filasPorEquipe = useMemo(() => {
    const m = new Map<number, number>();
    filas.forEach(f => {
      if (f.equipe_id) m.set(f.equipe_id, (m.get(f.equipe_id) || 0) + 1);
    });
    return m;
  }, [filas]);

  // 🛡️ Filtro por escopo: usuário com escopo "team" vê só a equipe dele
  const minhaEquipe = perm.equipeId;

  // Lista de equipes que o user pode ver
  const equipesVisiveis: any[] = (() => {
    if (perm.superAdmin || isDono || isSuperAdmin || escopoVerEquipes === "all") return equipes;
    if (escopoVerEquipes === "team" && minhaEquipe) {
      return equipes.filter((eq: any) => eq.id === minhaEquipe);
    }
    return equipes;
  })();

  // Lista de usuários que o user pode ver
  const usuariosVisiveis: any[] = (() => {
    if (perm.superAdmin || isDono || isSuperAdmin || escopoVerUsuarios === "all") return usuarios;
    if (escopoVerUsuarios === "team" && minhaEquipe) {
      return usuarios.filter((u: any) => u.equipe_id === minhaEquipe);
    }
    if (escopoVerUsuarios === "own") {
      return usuarios.filter((u: any) => u.auth_user_id === perm.userId);
    }
    return usuarios;
  })();

  // Filas: só das equipes visíveis
  const idsEquipesVisiveis = new Set(equipesVisiveis.map((eq: any) => eq.id));
  const filasVisiveis: any[] = filas.filter((f: any) => !f.equipe_id || idsEquipesVisiveis.has(f.equipe_id));

  // ═══ ABAS DEFINIDAS ═══
  const abas: { id: Aba; nome: string; icone: string; cor: string; count: number; podeVer: boolean }[] = [
    { id: "usuarios",   nome: "Usuários",   icone: "👥", cor: "#2563eb", count: usuariosVisiveis.length,        podeVer: podeGerenciarUsuarios },
    { id: "equipes",    nome: "Empresas/PDVs",    icone: "🏢", cor: "#a855f7", count: equipesVisiveis.length,         podeVer: podeGerenciarUsuarios },
    { id: "filas",      nome: "Equipes",      icone: "📋", cor: "#06b6d4", count: filasVisiveis.length,           podeVer: podeGerenciarFilas },
    { id: "filas_operacionais", nome: "Filas", icone: "📥", cor: "#0ea5e9", count: filasOperacionais.length, podeVer: podeGerenciarFilas },
    { id: "permissoes", nome: "Permissões", icone: "🔐", cor: "#8b5cf6", count: gruposPermissao.length, podeVer: podeGerenciarGrupos },
    // 💳 13/11/2026: planos (comissão e preço com vigência) — só Administração Geral / dono / super admin
    { id: "vendas",     nome: "Vendas",     icone: "💳", cor: "#16a34a", count: 0,                      podeVer: !!(perm.superAdmin || isSuperAdmin || isDono) },
    { id: "geral",      nome: "Geral",      icone: "⚙️", cor: "#f59e0b", count: 0,                      podeVer: podeConfigSistema },
  ];
  const abasVisiveis = abas.filter(a => a.podeVer);
  if (abaAtiva && !abasVisiveis.some(a => a.id === abaAtiva) && abasVisiveis.length > 0) {
    setTimeout(() => setAbaAtiva(abasVisiveis[0].id), 0);
  }

  // ═══ Sem permissão ═══
  if (!algumaPermissao && !loadingInicial) {
    return (
      <div style={{ minHeight: "60vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
        <div style={{ ...cardStyle, padding: 48, textAlign: "center", maxWidth: 480 }}>
          <div style={{
            width: 80, height: 80, borderRadius: 20,
            background: "linear-gradient(135deg, #ef4444 0%, #dc2626 100%)",
            display: "flex", alignItems: "center", justifyContent: "center",
            fontSize: 40, margin: "0 auto 16px",
            boxShadow: "0 12px 24px rgba(239,68,68,0.25)",
          }}>
            <span style={{ filter: "saturate(0) brightness(2)" }}>🔒</span>
          </div>
          <h1 style={{ color: "#1f2937", fontSize: 18, fontWeight: 700, margin: "0 0 8px" }}>Acesso restrito</h1>
          <p style={{ color: "#6b7280", fontSize: 13, margin: "0 0 22px", lineHeight: 1.5 }}>
            Você não tem permissão para acessar as configurações do sistema. Fale com um administrador.
          </p>
          <button onClick={() => router.back()}
            style={{
              background: "linear-gradient(135deg, #2563eb 0%, #3b82f6 100%)",
              color: "white", border: "none", borderRadius: 12,
              padding: "11px 24px", fontSize: 13, fontWeight: 700, cursor: "pointer",
              boxShadow: "0 4px 12px rgba(37,99,235,0.3)",
            }}>← Voltar</button>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: isMobile ? 16 : 22 }}>

      {/* ═══ HEADER ═══ */}
      <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
        <div style={{
          width: 52, height: 52, borderRadius: 14,
          background: "linear-gradient(135deg, #2563eb 0%, #3b82f6 50%, #4f46e5 100%)",
          display: "flex", alignItems: "center", justifyContent: "center",
          fontSize: 26, boxShadow: "0 8px 20px rgba(37,99,235,0.30)",
          flexShrink: 0,
        }}>
          <span style={{ filter: "saturate(0) brightness(2)" }}>⚙️</span>
        </div>
        <div style={{ flex: 1, minWidth: 200 }}>
          <h1 style={{ color: "#1f2937", fontSize: isMobile ? 20 : 24, fontWeight: 700, margin: 0, letterSpacing: -0.3 }}>Configurações do Sistema</h1>
          <p style={{ color: "#6b7280", fontSize: 12, margin: "3px 0 0" }}>
            UnitaSystem · <b style={{ color: "#2563eb" }}>Grupo Unita</b> · Gerenciamento completo
          </p>
        </div>
      </div>

      {/* Banner de tabelas faltando */}
      {tabelasFaltando.length > 0 && (
        <div style={{
          background: "linear-gradient(135deg, #fef3c7 0%, #fde68a 100%)",
          border: "1px solid #fcd34d",
          borderLeft: "4px solid #f59e0b",
          borderRadius: 12,
          padding: "12px 18px",
          display: "flex",
          alignItems: "center",
          gap: 12,
        }}>
          <span style={{ fontSize: 22 }}>⚠️</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <p style={{ color: "#92400e", fontSize: 13.5, margin: 0, fontWeight: 700 }}>Tabelas não encontradas no Supabase</p>
            <p style={{ color: "#78350f", fontSize: 12, margin: "2px 0 0", lineHeight: 1.4 }}>
              {tabelasFaltando.map(t => <code key={t} style={{ background: "#fef3c7", padding: "1px 6px", borderRadius: 4, fontFamily: "monospace", fontSize: 11.5, marginRight: 4 }}>{t}</code>)}
              {" "} — rode o SQL de setup ou descomente as tabelas faltantes.
            </p>
          </div>
        </div>
      )}

      {/* ═══ TABS ═══ */}
      <div style={{ ...cardStyle, padding: isMobile ? 6 : 8, overflowX: "auto" }}>
        <div style={{ display: "flex", gap: 4, minWidth: "fit-content" }}>
          {abasVisiveis.map(aba => {
            const ativo = abaAtiva === aba.id;
            return (
              <button key={aba.id} onClick={() => trocarAba(aba.id)}
                style={{
                  background: ativo ? `linear-gradient(135deg, ${aba.cor}15, ${aba.cor}08)` : "transparent",
                  color: ativo ? aba.cor : "#6b7280",
                  border: ativo ? `1px solid ${aba.cor}40` : "1px solid transparent",
                  borderRadius: 10,
                  padding: isMobile ? "9px 12px" : "10px 18px",
                  fontSize: isMobile ? 12 : 13,
                  fontWeight: 700,
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  whiteSpace: "nowrap",
                  transition: "all 0.15s",
                  boxShadow: ativo ? `0 2px 8px ${aba.cor}15` : "none",
                }}>
                <span style={{ fontSize: 16 }}>{aba.icone}</span>
                <span>{aba.nome}</span>
                {aba.count > 0 && (
                  <span style={{
                    background: ativo ? aba.cor : "#e5e7eb",
                    color: ativo ? "white" : "#6b7280",
                    fontSize: 10,
                    padding: "1px 7px",
                    borderRadius: 8,
                    fontWeight: 800,
                    minWidth: 18,
                    textAlign: "center",
                  }}>{aba.count}</span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* ═══ CONTEÚDO DA ABA ═══ */}
      {loadingInicial ? (
        <div style={{ ...cardStyle, padding: 48, textAlign: "center", color: "#6b7280" }}>
          ⏳ Carregando configurações...
        </div>
      ) : (
        <>
          {abaAtiva === "usuarios" && (
            <AbaUsuarios
              usuarios={usuariosVisiveis}
              equipes={equipesVisiveis}
              filas={filasVisiveis}
              filasOperacionais={filasOperacionais}
              canais={canais}
              gruposPermissao={gruposPermissao}
              equipeById={equipeById}
              isMobile={isMobile}
              IS={IS}
              cardStyle={cardStyle}
              labelStyle={labelStyle}
              podeGerenciar={podeGerenciarUsuarios}
              onRefetch={fetchUsuarios}
            />
          )}
          {abaAtiva === "equipes" && (
            <AbaEquipes
              equipes={equipesVisiveis}
              usuariosPorEquipe={usuariosPorEquipe}
              filasPorEquipe={filasPorEquipe}
              isMobile={isMobile}
              IS={IS}
              cardStyle={cardStyle}
              labelStyle={labelStyle}
              podeGerenciar={podeGerenciarUsuarios}
              onRefetch={async () => { await fetchEquipes(); await fetchUsuarios(); await fetchFilas(); }}
            />
          )}
          {abaAtiva === "filas" && (
            <AbaFilas
              filas={filas}
              equipes={equipes}
              equipeById={equipeById}
              usuarios={usuariosVisiveis}
              isMobile={isMobile}
              IS={IS}
              cardStyle={cardStyle}
              labelStyle={labelStyle}
              podeGerenciar={podeGerenciarFilas}
              onRefetch={fetchFilas}
            />
          )}
          {abaAtiva === "filas" && (
            <div style={{ marginTop: 16 }}><ClassificacaoComercial filas={filas} usuarios={usuariosVisiveis} cardStyle={cardStyle} isMobile={isMobile} /></div>
          )}
          {abaAtiva === "filas_operacionais" && (
            <AbaFilasOperacionais filas={filasOperacionais} equipes={filasVisiveis} isMobile={isMobile} IS={IS} cardStyle={cardStyle} labelStyle={labelStyle} podeGerenciar={podeGerenciarFilas} onRefetch={fetchFilasOperacionais} />
          )}
          {abaAtiva === "permissoes" && (
            <AbaPermissoes
              canais={canais}
              gruposPermissao={gruposPermissao}
              podeEditar={podeGerenciarGrupos}
              onRefetch={fetchGrupos}
              isMobile={isMobile}
              cardStyle={cardStyle}
            />
          )}
          {abaAtiva === "vendas" && (perm.superAdmin || isSuperAdmin || isDono) && (
            <div style={{ display: "grid", gap: 16 }}>
              <ConfigVendasPlanos isMobile={isMobile} cardStyle={cardStyle} IS={IS} podeGerenciar={!!(perm.superAdmin || isSuperAdmin || isDono)} />
              <ConfigMotivosReprovacao isMobile={isMobile} cardStyle={cardStyle} IS={IS} podeGerenciar={!!(perm.superAdmin || isSuperAdmin || isDono)} />
            </div>
          )}
          {abaAtiva === "geral" && (
            <AbaGeral
              isMobile={isMobile}
              IS={IS}
              cardStyle={cardStyle}
              labelStyle={labelStyle}
              podeGerenciar={podeConfigSistema}
            />
          )}
        </>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════
// 👥 ABA USUÁRIOS — 🆕 v4: equipes (multi, botões) liberam as filas (botões)
// ═══════════════════════════════════════════════════════════════════════
// Mapa: nome do grupo → role legado equivalente
function deriveRoleFromGrupo(nomeGrupo: string): "admin" | "supervisor" | "atendente" {
  if (!nomeGrupo) return "atendente";
  const n = nomeGrupo.toLowerCase();
  if (n.includes("administração") || n.includes("administracao") || n === "administrador") return "admin";
  if (n.includes("diretor") || n.includes("gerente") || n.includes("supervisor")) return "supervisor";
  return "atendente";
}

function AbaUsuarios({ usuarios, equipes, filas, filasOperacionais, canais, gruposPermissao, equipeById, isMobile, IS, cardStyle, labelStyle, podeGerenciar, onRefetch }: any) {
  const [busca, setBusca] = useState("");
  const [filtroRole, setFiltroRole] = useState<string>("todos"); // "todos" | role | "grupo:<id>" (Etapa 07: o tipo antigo não previa grupo:<id>)
  const [filtroEquipe, setFiltroEquipe] = useState<string>("todas");
  const [showForm, setShowForm] = useState(false);
  const [editandoUsuario, setEditandoUsuario] = useState<Usuario | null>(null);
  // 🆕 v4: equipes_acesso (multi) libera as filas; fila_id (single) escolhida nos botões
  const [formUsuario, setFormUsuario] = useState({
    nome: "", email: "", senha: "",
    role: "atendente" as "admin" | "supervisor" | "atendente",
    grupo_id: "", ramal: "", telefone: "",
    fila_id: "",
    fila_operacional_id: "",
    ativo: true,
    exige_selfie: true,
    exige_ponto: true,
    equipes_acesso: [] as number[],
    filas_acesso: [] as number[],
    canais_acesso: [] as number[],
  });
  const [showSenha, setShowSenha] = useState(false);
  const [salvando, setSalvando] = useState(false);

  const usuariosFiltrados = useMemo(() => {
    let l: Usuario[] = usuarios;
    if (busca) {
      const b = busca.toLowerCase();
      l = l.filter((u: Usuario) =>
        u.nome.toLowerCase().includes(b) ||
        u.email.toLowerCase().includes(b)
      );
    }
    if (filtroRole !== "todos") {
      if (filtroRole.startsWith("grupo:")) {
        const gid = parseInt(filtroRole.split(":")[1]);
        l = l.filter((u: Usuario) => u.grupo_id === gid);
      } else {
        l = l.filter((u: Usuario) => u.role === filtroRole);
      }
    }
    if (filtroEquipe !== "todas") {
      if (filtroEquipe === "sem") l = l.filter((u: Usuario) => !u.equipe_id);
      else l = l.filter((u: Usuario) => String(u.equipe_id) === filtroEquipe);
    }
    return l;
  }, [usuarios, busca, filtroRole, filtroEquipe]);

  // 🆕 v4: filas das equipes marcadas (união). Sem equipe marcada → vazio.
  const filasDisponiveis = useMemo(() => {
    if (!formUsuario.equipes_acesso.length) return [] as Fila[];
    const set = new Set(formUsuario.equipes_acesso);
    return filas.filter((f: Fila) => f.equipe_id != null && set.has(f.equipe_id));
  }, [filas, formUsuario.equipes_acesso]);

  // Deriva equipe_id pra gravar: equipe da 1ª fila marcada, senão a 1ª equipe marcada
  const filasOperacionaisDisponiveis = useMemo(() => {
    if (!formUsuario.filas_acesso.length) return [] as FilaOperacional[];
    const equipesComerciais = new Set(formUsuario.filas_acesso.map(Number));
    return (filasOperacionais || []).filter((f: FilaOperacional) => equipesComerciais.has(Number(f.equipe_id)));
  }, [filasOperacionais, formUsuario.filas_acesso]);

  const derivarEquipeId = (): number | null => {
    const primeiraFila = formUsuario.filas_acesso[0];
    if (primeiraFila != null) {
      const f = filas.find((x: Fila) => x.id === primeiraFila);
      if (f && f.equipe_id != null) return f.equipe_id;
    }
    return formUsuario.equipes_acesso.length ? formUsuario.equipes_acesso[0] : null;
  };

  const abrirNovo = () => {
    if (!podeGerenciar) { alert("Você não tem permissão pra gerenciar usuários."); return; }
    setEditandoUsuario(null);
    setFormUsuario({ nome: "", email: "", senha: "", role: "atendente", grupo_id: "", ramal: "", telefone: "", fila_id: "", fila_operacional_id: "", ativo: true, exige_selfie: true, exige_ponto: true, equipes_acesso: [], filas_acesso: [], canais_acesso: [] });
    setShowForm(true);
  };

  const abrirEditar = (u: Usuario) => {
    // 🛡️ Defesa extra: bloqueia edição do super admin
    if (ehSuperAdminMaster(u.email)) {
      alert("🛡️ Esse usuário é o Super Admin do sistema e seus dados são protegidos.");
      return;
    }
    if (!podeGerenciar) { alert("Você não tem permissão pra gerenciar usuários."); return; }
    setEditandoUsuario(u);
    // Equipes marcadas: usa equipes_acesso; se vazio mas tem equipe_id legado, semeia com ela
    const equipesIniciais = Array.isArray(u.equipes_acesso) && u.equipes_acesso.length
      ? u.equipes_acesso
      : (u.equipe_id ? [u.equipe_id] : []);
    // Filas marcadas: usa filas_acesso; se vazio mas tem fila_id legado, semeia com ela
    const filasIniciais = Array.isArray(u.filas_acesso) && u.filas_acesso.length
      ? u.filas_acesso
      : (u.fila_id ? [u.fila_id] : []);
    setFormUsuario({
      nome: u.nome, email: u.email, senha: "",
      role: u.role,
      grupo_id: u.grupo_id?.toString() || "",
      ramal: u.ramal || "", telefone: u.telefone || "",
      fila_id: u.fila_id?.toString() || "",
      fila_operacional_id: u.fila_operacional_id?.toString() || "",
      ativo: u.ativo !== false,
      exige_selfie: u.exige_selfie !== false, // default true
      exige_ponto: u.exige_ponto !== false,   // default true
      equipes_acesso: equipesIniciais,
      filas_acesso: filasIniciais,
      canais_acesso: Array.isArray(u.canais_acesso) ? u.canais_acesso : [],
    });
    setShowForm(true);
  };

  const salvarUsuario = async () => {
    if (!formUsuario.nome.trim() || !formUsuario.email.trim()) {
      alert("Preencha nome e e-mail.");
      return;
    }
    setSalvando(true);

    const equipeIdDerivada = derivarEquipeId();

    if (editandoUsuario) {
      // ── EDIT ── atualiza só dados não-auth
      const { error } = await supabase.from("usuarios").update({
        nome: formUsuario.nome.trim(),
        role: formUsuario.role,
        equipe_id: equipeIdDerivada,
        grupo_id: formUsuario.grupo_id ? parseInt(formUsuario.grupo_id) : null,
        ramal: formUsuario.ramal.trim() || null,
        telefone: formUsuario.telefone.trim() || null,
        fila_id: formUsuario.filas_acesso.length ? formUsuario.filas_acesso[0] : null,
        fila_operacional_id: formUsuario.fila_operacional_id ? Number(formUsuario.fila_operacional_id) : null,
        exige_selfie: formUsuario.exige_selfie,
        exige_ponto: formUsuario.exige_ponto,
        equipes_acesso: formUsuario.equipes_acesso,
        filas_acesso: formUsuario.filas_acesso,
        canais_acesso: formUsuario.canais_acesso,
        ativo: formUsuario.ativo,
      }).eq("id", editandoUsuario.id);
      setSalvando(false);
      if (error) { alert("Erro: " + error.message); return; }
      await onRefetch();
      setShowForm(false);
      setEditandoUsuario(null);
      alert("✅ Usuário atualizado!");
      return;
    }

    // ── NOVO ── precisa de senha
    if (!formUsuario.senha || formUsuario.senha.length < 6) {
      setSalvando(false);
      alert("Senha obrigatória (mínimo 6 caracteres).");
      return;
    }

    // Tenta chamar API; se não existir, mostra instrução
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token;
      const resp = await fetch("/api/criar-usuario", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${token || ""}` },
        body: JSON.stringify({
          email: formUsuario.email.trim().toLowerCase(),
          senha: formUsuario.senha,
          nome: formUsuario.nome.trim(),
          role: formUsuario.role,
          equipe_id: equipeIdDerivada,
          grupo_id: formUsuario.grupo_id ? parseInt(formUsuario.grupo_id) : null,
          ramal: formUsuario.ramal.trim() || null,
          telefone: formUsuario.telefone.trim() || null,
          fila_id: formUsuario.filas_acesso.length ? formUsuario.filas_acesso[0] : null,
          fila_operacional_id: formUsuario.fila_operacional_id ? Number(formUsuario.fila_operacional_id) : null,
          exige_selfie: formUsuario.exige_selfie,
          exige_ponto: formUsuario.exige_ponto,
          equipes_acesso: formUsuario.equipes_acesso,
          filas_acesso: formUsuario.filas_acesso,
          canais_acesso: formUsuario.canais_acesso,
        }),
      });
      if (resp.status === 404) {
        setSalvando(false);
        alert(
          "⚠️ A API /api/criar-usuario ainda não foi configurada.\n\n" +
          "Como alternativa, crie o usuário em:\n" +
          "Supabase Dashboard → Authentication → Users → Add user\n\n" +
          "O trigger automático já vai criar a entry em `usuarios` (como atendente). Depois é só voltar aqui, clicar ✏️ e ajustar o role, equipe, fila e grupo."
        );
        return;
      }
      const data = await resp.json();
      setSalvando(false);
      if (!data?.success) {
        alert("Erro: " + (data?.error || "desconhecido"));
        return;
      }
      await onRefetch();
      setShowForm(false);
      alert("✅ Usuário criado!");
    } catch (e: any) {
      setSalvando(false);
      alert(
        "⚠️ Não consegui chamar /api/criar-usuario. Erro: " + e.message + "\n\n" +
        "Crie via Supabase Dashboard → Authentication → Users → Add user.\n" +
        "O trigger automático já cria a entry em `usuarios`."
      );
    }
  };

  const alternarStatusUsuario = async (u: Usuario) => {
    // 🛡️ Defesa extra: bloqueia inativação do super admin
    if (ehSuperAdminMaster(u.email)) {
      alert("🛡️ Esse usuário é o Super Admin do sistema e não pode ser inativado.");
      return;
    }
    if (!podeGerenciar) { alert("Você não tem permissão."); return; }
    const ativoAtual = u.ativo !== false;
    const acao = ativoAtual ? "Inativar" : "Reativar";
    if (!confirm(`${acao} o login de ${u.nome}?\n\nAs vendas e todo o histórico desse usuário serão preservados.`)) return;
    const { error } = await supabase.from("usuarios").update({ ativo: !ativoAtual }).eq("id", u.id);
    if (error) { alert("Erro: " + error.message); return; }
    await onRefetch();
    alert(`✅ Login ${ativoAtual ? "inativado" : "reativado"}!`);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>

      {/* Toolbar */}
      <div style={{ ...cardStyle, padding: 14, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <input placeholder="🔍 Buscar por nome ou e-mail..." value={busca} onChange={e => setBusca(e.target.value)}
          style={{ ...IS, flex: "1 1 240px", maxWidth: 400, borderRadius: 20 }} />
        <select className="u-select" value={filtroRole} onChange={e => setFiltroRole(e.target.value)}
            style={{ ...IS, maxWidth: 220 }}>
            <option value="todos">Cargo: Todos</option>
            {gruposPermissao.map((g: any) => (
              <option key={g.id} value={`grupo:${g.id}`}>{g.icone || "👥"} {g.nome}</option>
            ))}
          </select>
        <select className="u-select" value={filtroEquipe} onChange={e => setFiltroEquipe(e.target.value)} style={{ ...IS, maxWidth: 200 }}>
          <option value="todas">Empresa/PDV: Todos</option>
          <option value="sem">Sem equipe</option>
          {equipes.map((eq: Equipe) => (
            <option key={eq.id} value={eq.id.toString()}>{eq.icone} {eq.nome}</option>
          ))}
        </select>
        <div style={{ flex: 1 }} />
        <button onClick={abrirNovo}
          style={{
            background: "linear-gradient(135deg, #2563eb 0%, #3b82f6 100%)",
            color: "white", border: "none", borderRadius: 10,
            padding: "10px 18px", fontSize: 13, fontWeight: 700, cursor: "pointer",
            boxShadow: "0 4px 12px rgba(37,99,235,0.3)",
            whiteSpace: "nowrap",
          }}>+ Novo Usuário</button>
      </div>

      {/* Form */}
      {showForm && (
        <div style={{ ...cardStyle, padding: 22, borderTop: "3px solid #2563eb" }}>
          <p style={{ color: "#2563eb", fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, margin: "0 0 14px" }}>
            {editandoUsuario ? "✏️ Editar Usuário" : "➕ Novo Usuário"}
          </p>
          <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "repeat(4,1fr)", gap: 12, marginBottom: 14 }}>
            <div>
              <label style={labelStyle}>Nome completo *</label>
              <input placeholder="Ex: Ana Silva" value={formUsuario.nome} onChange={e => setFormUsuario({ ...formUsuario, nome: e.target.value })} style={IS} />
            </div>
            <div>
              <label style={labelStyle}>E-mail *</label>
              <input type="email" placeholder="ana@unita.com" value={formUsuario.email}
                onChange={e => setFormUsuario({ ...formUsuario, email: e.target.value })}
                disabled={!!editandoUsuario}
                style={{ ...IS, background: editandoUsuario ? "#f3f4f6" : "#ffffff", opacity: editandoUsuario ? 0.6 : 1 }} />
            </div>
            {/* 🛡️ GRUPO DE PERMISSÃO — Campo principal (cargo do usuário) */}
            <div style={{ gridColumn: isMobile ? "1" : "span 2" }}>
              <label style={{ ...labelStyle, color: "#7c3aed", fontSize: 12 }}>
                🛡️ CARGO / GRUPO DE PERMISSÃO *
              </label>
              <select className="u-select" value={formUsuario.grupo_id}
                onChange={e => setFormUsuario({ ...formUsuario, grupo_id: e.target.value })}
                style={{ ...IS, borderColor: formUsuario.grupo_id ? "#a78bfa" : "#e5e7eb", borderWidth: 2, fontWeight: 700 }}>
                <option value="">— Selecione o cargo do usuário —</option>
                {gruposPermissao.map((g: GrupoPermissao) => (
                  <option key={g.id} value={g.id.toString()}>
                    {g.icone || "👥"} {g.nome}{g.descricao ? ` — ${g.descricao}` : ""}
                  </option>
                ))}
              </select>
              <p style={{ color: "#7c3aed", fontSize: 10, margin: "4px 0 0", fontStyle: "italic" }}>
                💡 É o GRUPO que define todas as permissões do usuário (configuráveis em Permissões).
              </p>
            </div>

            {/* 🆕 v4 — EQUIPES (multi, botões). Marcar libera as filas abaixo */}
            <div style={{ gridColumn: isMobile ? "1" : "span 3" }}>
              <label style={labelStyle}>🏢 Empresas/PDVs (selecione para liberar as equipes abaixo)</label>
              <div style={{ display: "flex", flexWrap: "wrap" as const, gap: 8, marginTop: 4 }}>
                {equipes.map((eq: Equipe) => {
                  const marcada = formUsuario.equipes_acesso.includes(eq.id);
                  return (
                    <button key={eq.id} type="button"
                      onClick={() => setFormUsuario(f => {
                        const estava = f.equipes_acesso.includes(eq.id);
                        const novas = estava
                          ? f.equipes_acesso.filter(x => x !== eq.id)
                          : [...f.equipes_acesso, eq.id];
                        // Se desmarcou a equipe, tira as filas dela das filas selecionadas
                        let novasFilas = f.filas_acesso;
                        if (estava) {
                          novasFilas = f.filas_acesso.filter(fid => {
                            const fObj = filas.find((x: Fila) => x.id === fid);
                            return !fObj || fObj.equipe_id !== eq.id;
                          });
                        }
                        return { ...f, equipes_acesso: novas, filas_acesso: novasFilas };
                      })}
                      style={{
                        padding: "8px 16px", borderRadius: 999, fontSize: 12.5, fontWeight: 700, cursor: "pointer",
                        border: "1px solid " + (marcada ? eq.cor : "#e5e7eb"),
                        background: marcada ? `${eq.cor}15` : "#ffffff",
                        color: marcada ? eq.cor : "#6b7280",
                        boxShadow: marcada ? `0 2px 8px ${eq.cor}25` : "none",
                        transition: "all 0.12s",
                      }}>
                      {marcada ? "\u2713 " : ""}{eq.icone} {eq.nome}
                    </button>
                  );
                })}
                {equipes.length === 0 && <span style={{ color: "#9ca3af", fontSize: 12 }}>Nenhum Empresa/PDV cadastrado</span>}
              </div>
              <p style={{ color: "#9ca3af", fontSize: 11, margin: "6px 0 0", lineHeight: 1.4 }}>
                Marque as equipes deste usuário. As vendas dessas equipes ficam visíveis pra ele (útil pra BKO e gerentes).
              </p>
            </div>

            {/* 🆕 v4 — FILAS (botões), aparecem conforme as equipes marcadas */}
            <div style={{ gridColumn: isMobile ? "1" : "span 3" }}>
              <label style={labelStyle}>
                📋 Equipes comerciais (pode marcar várias)
                {formUsuario.equipes_acesso.length > 0 && filasDisponiveis.length > 0 && (
                  <span style={{ color: "#9ca3af", fontWeight: 500, marginLeft: 6, textTransform: "none", letterSpacing: 0, fontSize: 10 }}>
                    · {filasDisponiveis.length} disponível{filasDisponiveis.length > 1 ? "is" : ""}
                  </span>
                )}
              </label>

              {formUsuario.equipes_acesso.length === 0 ? (
                <div style={{ background: "#f9fafb", border: "1px dashed #e5e7eb", borderRadius: 10, padding: "12px 14px", color: "#9ca3af", fontSize: 12.5, fontWeight: 600 }}>
                  ⚠️ Selecione uma equipe acima pra liberar as filas
                </div>
              ) : filasDisponiveis.length === 0 ? (
                <div style={{ background: "#fffbeb", border: "1px dashed #fcd34d", borderRadius: 10, padding: "12px 14px", color: "#92400e", fontSize: 12.5, fontWeight: 600 }}>
                  ⚠️ Os Empresas/PDVs selecionados não têm equipes cadastradas — crie na aba Equipes
                </div>
              ) : (
                <div style={{ display: "flex", flexWrap: "wrap" as const, gap: 8, marginTop: 4 }}>
                  {/* Botão "Todas as filas" = sem fila específica (vê todas das equipes marcadas) */}
                  <button type="button"
                    onClick={() => setFormUsuario(f => ({ ...f, filas_acesso: [] }))}
                    style={{
                      padding: "8px 16px", borderRadius: 999, fontSize: 12.5, fontWeight: 700, cursor: "pointer",
                      border: "1px solid " + (formUsuario.filas_acesso.length === 0 ? "#10b981" : "#e5e7eb"),
                      background: formUsuario.filas_acesso.length === 0 ? "#ecfdf5" : "#ffffff",
                      color: formUsuario.filas_acesso.length === 0 ? "#059669" : "#6b7280",
                      boxShadow: formUsuario.filas_acesso.length === 0 ? "0 2px 8px rgba(16,185,129,0.20)" : "none",
                      transition: "all 0.12s",
                    }}>
                    {formUsuario.filas_acesso.length === 0 ? "\u2713 " : ""}👀 Todas as filas
                  </button>

                  {filasDisponiveis.map((f: Fila) => {
                    const on = formUsuario.filas_acesso.includes(f.id);
                    const eq = equipes.find((e: Equipe) => e.id === f.equipe_id);
                    const multi = formUsuario.equipes_acesso.length > 1;
                    return (
                      <button key={f.id} type="button"
                        onClick={() => setFormUsuario(prev => {
                          const estava = prev.filas_acesso.includes(f.id);
                          return { ...prev, filas_acesso: estava ? prev.filas_acesso.filter(x => x !== f.id) : [...prev.filas_acesso, f.id] };
                        })}
                        style={{
                          padding: "8px 16px", borderRadius: 999, fontSize: 12.5, fontWeight: 700, cursor: "pointer",
                          border: "1px solid " + (on ? f.cor : "#e5e7eb"),
                          background: on ? `${f.cor}15` : "#ffffff",
                          color: on ? f.cor : "#6b7280",
                          boxShadow: on ? `0 2px 8px ${f.cor}25` : "none",
                          transition: "all 0.12s",
                          display: "inline-flex", alignItems: "center", gap: 6,
                        }}>
                        {on ? "\u2713 " : ""}{f.icone} {f.nome}
                        {multi && eq && (
                          <span style={{ fontSize: 10, fontWeight: 600, opacity: 0.7 }}>· {eq.nome}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              <p style={{ color: "#9ca3af", fontSize: 10, margin: "6px 0 0", lineHeight: 1.4 }}>
                {formUsuario.equipes_acesso.length === 0
                  ? "💡 Marque uma equipe acima pra liberar as filas"
                  : formUsuario.filas_acesso.length
                    ? `✅ Usuário verá ${formUsuario.filas_acesso.length} fila(s) selecionada(s)`
                    : "👀 Usuário verá todas as filas das equipes marcadas"}
              </p>
            </div>

            <div style={{ gridColumn: isMobile ? "1" : "span 2" }}>
              <label style={labelStyle}>📥 Fila operacional</label>
              <select className="u-select" value={formUsuario.fila_operacional_id} onChange={e => setFormUsuario({ ...formUsuario, fila_operacional_id: e.target.value })} style={IS}>
                <option value="">— Sem fila operacional específica —</option>
                {filasOperacionaisDisponiveis.map((f: FilaOperacional) => <option key={f.id} value={f.id}>{f.nome}</option>)}
              </select>
              <p style={{ color: "#9ca3af", fontSize: 10, margin: "5px 0 0" }}>Selecione primeiro a Equipe comercial acima. Esta é a nova Fila usada nas vendas.</p>
            </div>

            <div>
              <label style={labelStyle}>📞 Ramal VOIP</label>
              <input placeholder="Ex: 1001" value={formUsuario.ramal} onChange={e => setFormUsuario({ ...formUsuario, ramal: e.target.value })} style={IS} />
            </div>
            <div>
              <label style={labelStyle}>Telefone</label>
              <input placeholder="(62) 99999-9999" value={formUsuario.telefone} onChange={e => setFormUsuario({ ...formUsuario, telefone: e.target.value })} style={IS} />
            </div>
            {/* 📡 Canais (conexões) que o usuário pode ver/atender no chat.
                Soma com o que vier do grupo. Vazio aqui E no grupo = não vê nenhum canal. */}
            <div style={{ gridColumn: isMobile ? "1" : "span 2" }}>
              <label style={labelStyle}>📡 Canais que pode atender</label>
              {(!canais || canais.length === 0) ? (
                <div style={{ background: "#f9fafb", border: "1px dashed #e5e7eb", borderRadius: 10, padding: "10px 12px", color: "#9ca3af", fontSize: 12 }}>
                  Nenhum canal criado ainda — crie em Chatbot → Conexões.
                </div>
              ) : (
                <>
                  <div style={{ display: "flex", flexWrap: "wrap" as const, gap: 8, marginTop: 4 }}>
                    {canais.map((c: { id: number; nome: string; tipo: string }) => {
                      const on = (formUsuario.canais_acesso || []).includes(c.id);
                      return (
                        <button key={c.id} type="button"
                          onClick={() => setFormUsuario(prev => {
                            const estava = (prev.canais_acesso || []).includes(c.id);
                            return { ...prev, canais_acesso: estava ? prev.canais_acesso.filter((x: number) => x !== c.id) : [...prev.canais_acesso, c.id] };
                          })}
                          style={{
                            padding: "8px 14px", borderRadius: 999, fontSize: 12.5, fontWeight: 700, cursor: "pointer",
                            border: "1px solid " + (on ? "#2563eb" : "#e5e7eb"),
                            background: on ? "#eff6ff" : "#ffffff",
                            color: on ? "#1d4ed8" : "#6b7280",
                            boxShadow: on ? "0 2px 8px rgba(37,99,235,0.20)" : "none",
                            transition: "all 0.12s",
                            display: "inline-flex", alignItems: "center", gap: 6,
                          }}>
                          {on ? "\u2713 " : ""}{c.tipo === "waba" ? "🟢" : "💬"} {c.nome}
                        </button>
                      );
                    })}
                  </div>
                  <p style={{ color: "#9ca3af", fontSize: 11, margin: "6px 0 0" }}>
                    Marque os canais que este usuário pode ver no chat. Soma com os canais do grupo dele.
                  </p>
                </>
              )}
            </div>
            {editandoUsuario && (
              <div style={{ gridColumn: isMobile ? "1" : "span 2" }}>
                <label style={labelStyle}>🔐 Status do login</label>
                <div
                  onClick={() => setFormUsuario({ ...formUsuario, ativo: !formUsuario.ativo })}
                  style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer", border: `1px solid ${formUsuario.ativo ? "#a7f3d0" : "#fecaca"}`, borderRadius: 10, padding: "10px 12px", background: formUsuario.ativo ? "#ecfdf5" : "#fef2f2" }}
                >
                  <div style={{ width: 40, height: 22, borderRadius: 999, background: formUsuario.ativo ? "#10b981" : "#ef4444", position: "relative", flexShrink: 0, transition: "background 0.15s" }}>
                    <div style={{ width: 18, height: 18, borderRadius: "50%", background: "#fff", position: "absolute", top: 2, left: formUsuario.ativo ? 20 : 2, transition: "left 0.15s", boxShadow: "0 1px 3px rgba(0,0,0,0.2)" }} />
                  </div>
                  <span style={{ fontSize: 12.5, fontWeight: 700, color: formUsuario.ativo ? "#047857" : "#b91c1c" }}>
                    {formUsuario.ativo ? "Ativo — pode entrar no sistema" : "Inativo — acesso bloqueado, histórico preservado"}
                  </span>
                </div>
                <p style={{ color: "#9ca3af", fontSize: 11, margin: "5px 0 0" }}>Inativar não apaga vendas, atendimentos nem o histórico do usuário.</p>
              </div>
            )}
            {/* 🤳 Selfie no ponto: sim (com foto) ou não (só GPS, p/ internos) */}
            <div>
              <label style={labelStyle}>🤳 Selfie ao bater ponto</label>
              <div
                onClick={() => setFormUsuario({ ...formUsuario, exige_selfie: !formUsuario.exige_selfie })}
                style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer", border: "1px solid #e5e7eb", borderRadius: 10, padding: "9px 12px", background: formUsuario.exige_selfie ? "#eff6ff" : "#f9fafb" }}
              >
                <div style={{ width: 40, height: 22, borderRadius: 999, background: formUsuario.exige_selfie ? "#2563eb" : "#cbd5e1", position: "relative", flexShrink: 0, transition: "background 0.15s" }}>
                  <div style={{ width: 18, height: 18, borderRadius: "50%", background: "#fff", position: "absolute", top: 2, left: formUsuario.exige_selfie ? 20 : 2, transition: "left 0.15s", boxShadow: "0 1px 3px rgba(0,0,0,0.2)" }} />
                </div>
                <span style={{ fontSize: 12.5, fontWeight: 700, color: formUsuario.exige_selfie ? "#1d4ed8" : "#6b7280" }}>
                  {formUsuario.exige_selfie ? "Sim — exige selfie + GPS" : "Não — só localização (GPS)"}
                </span>
              </div>
              <p style={{ color: "#9ca3af", fontSize: 11, margin: "5px 0 0" }}>Funcionários internos podem bater só com localização.</p>
            </div>
            {/* 🕐 Exige bater ponto pra acessar: sim (trava até bater) ou não (acessa direto) */}
            <div>
              <label style={labelStyle}>🕐 Bater ponto para acessar</label>
              <div
                onClick={() => setFormUsuario({ ...formUsuario, exige_ponto: !formUsuario.exige_ponto })}
                style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer", border: "1px solid #e5e7eb", borderRadius: 10, padding: "9px 12px", background: formUsuario.exige_ponto ? "#fdf2f8" : "#f9fafb" }}
              >
                <div style={{ width: 40, height: 22, borderRadius: 999, background: formUsuario.exige_ponto ? "#db2777" : "#cbd5e1", position: "relative", flexShrink: 0, transition: "background 0.15s" }}>
                  <div style={{ width: 18, height: 18, borderRadius: "50%", background: "#fff", position: "absolute", top: 2, left: formUsuario.exige_ponto ? 20 : 2, transition: "left 0.15s", boxShadow: "0 1px 3px rgba(0,0,0,0.2)" }} />
                </div>
                <span style={{ fontSize: 12.5, fontWeight: 700, color: formUsuario.exige_ponto ? "#be185d" : "#6b7280" }}>
                  {formUsuario.exige_ponto ? "Sim — precisa bater ponto pra entrar" : "Não — acessa direto (sem bater ponto)"}
                </span>
              </div>
              <p style={{ color: "#9ca3af", fontSize: 11, margin: "5px 0 0" }}>Logins administrativos podem acessar sem bater ponto.</p>
            </div>
            {!editandoUsuario && (
              <div style={{ position: "relative", gridColumn: isMobile ? "1" : "span 2" }}>
                <label style={labelStyle}>Senha inicial *</label>
                <input type={showSenha ? "text" : "password"} placeholder="Mínimo 6 caracteres" value={formUsuario.senha}
                  onChange={e => setFormUsuario({ ...formUsuario, senha: e.target.value })}
                  style={{ ...IS, paddingRight: 40 }} />
                <button onClick={() => setShowSenha(!showSenha)} type="button"
                  style={{ position: "absolute", right: 8, top: 32, background: "#f3f4f6", border: "none", cursor: "pointer", color: "#6b7280", fontSize: 12, width: 28, height: 28, borderRadius: 6 }}>
                  {showSenha ? "🙈" : "👁️"}
                </button>
                <p style={{ color: "#9ca3af", fontSize: 11, margin: "5px 0 0", lineHeight: 1.4 }}>
                  Será trocada no primeiro acesso (campo <code style={{ background: "#f3f4f6", padding: "1px 5px", borderRadius: 4, fontFamily: "monospace", fontSize: 10.5 }}>primeiro_acesso</code> em <code style={{ background: "#f3f4f6", padding: "1px 5px", borderRadius: 4, fontFamily: "monospace", fontSize: 10.5 }}>usuarios</code>).
                </p>
              </div>
            )}
          </div>

          <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
            <button onClick={() => { setShowForm(false); setEditandoUsuario(null); }}
              style={{ background: "#ffffff", color: "#6b7280", border: "1px solid #e5e7eb", borderRadius: 10, padding: "9px 18px", fontSize: 12, cursor: "pointer", fontWeight: 600 }}>
              Cancelar
            </button>
            <button onClick={salvarUsuario} disabled={salvando}
              style={{
                background: salvando ? "#1e40af" : "linear-gradient(135deg, #2563eb 0%, #3b82f6 100%)",
                color: "white", border: "none", borderRadius: 10,
                padding: "9px 22px", fontSize: 12, cursor: salvando ? "not-allowed" : "pointer", fontWeight: 700,
                boxShadow: "0 4px 12px rgba(37,99,235,0.3)",
              }}>{salvando ? "Salvando..." : "💾 Salvar"}</button>
          </div>
        </div>
      )}

      {/* Lista */}
      {usuariosFiltrados.length === 0 ? (
        <div style={{ ...cardStyle, padding: 48, textAlign: "center" }}>
          <p style={{ fontSize: 40, margin: "0 0 8px" }}>{busca || filtroRole !== "todos" || filtroEquipe !== "todas" ? "🔍" : "👥"}</p>
          <p style={{ color: "#9ca3af", fontSize: 13 }}>
            {busca || filtroRole !== "todos" || filtroEquipe !== "todas" ? "Nenhum usuário com esses filtros" : "Nenhum usuário cadastrado ainda"}
          </p>
        </div>
      ) : (
        <div style={{ ...cardStyle, overflow: "hidden" }}>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: isMobile ? 900 : "auto" }}>
              <thead>
                <tr style={{ background: "#f9fafb" }}>
                  {["Nome", "Função", "Equipe", "Filas", "Grupo", "Ramal", "Status", "Ações"].map(h => (
                    <th key={h} style={{ padding: "12px 16px", color: "#6b7280", fontSize: 11, textAlign: "left", textTransform: "uppercase", letterSpacing: 0.5, fontWeight: 700, borderBottom: "1px solid #e5e7eb", whiteSpace: "nowrap" }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {usuariosFiltrados.map((u: Usuario, i: number) => {
                  const equipe = u.equipe_id ? equipeById.get(u.equipe_id) : null;
                  const grupo = u.grupo_id ? gruposPermissao.find((g: GrupoPermissao) => g.id === u.grupo_id) : null;
                  const corAvatar = corHashFromString(u.email || u.nome);
                  return (
                    <tr key={u.id || i}
                      style={{ borderTop: "1px solid #f3f4f6", background: i % 2 === 0 ? "#ffffff" : "#fafbfc", transition: "background 0.1s" }}
                      onMouseEnter={(e) => e.currentTarget.style.background = "#f3f4f6"}
                      onMouseLeave={(e) => e.currentTarget.style.background = i % 2 === 0 ? "#ffffff" : "#fafbfc"}
                    >
                      <td style={{ padding: "12px 16px" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                          <div style={{
                            width: 36, height: 36, borderRadius: "50%",
                            background: `linear-gradient(135deg, ${corAvatar} 0%, ${corAvatar}cc 100%)`,
                            display: "flex", alignItems: "center", justifyContent: "center",
                            color: "white", fontSize: 12, fontWeight: 800,
                            flexShrink: 0,
                            boxShadow: `0 2px 6px ${corAvatar}40`,
                          }}>
                            {initialsFromName(u.nome)}
                          </div>
                          <div style={{ minWidth: 0 }}>
                            <p style={{ color: "#1f2937", fontSize: 13, fontWeight: 700, margin: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{u.nome}</p>
                            <p style={{ color: "#9ca3af", fontSize: 11, margin: "2px 0 0", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{u.email}</p>
                          </div>
                        </div>
                      </td>
                      <td style={{ padding: "12px 16px" }}>
                        {ehSuperAdminMaster(u.email) ? (
                          <span style={{ background: "linear-gradient(135deg, #fef3c7 0%, #fde68a 100%)", color: "#7c2d12", border: "1px solid #f59e0b", padding: "3px 10px", borderRadius: 10, fontSize: 11, fontWeight: 800, boxShadow: "0 1px 3px rgba(245,158,11,0.3)" }}>🛡️ Super Admin</span>
                        ) : (() => {
                          // 🛡️ Mostra o nome do GRUPO (cargo real do usuário)
                          const grupoDoUser = gruposPermissao.find((g: any) => g.id === u.grupo_id);
                          if (grupoDoUser) {
                            const cor = grupoDoUser.cor || "#6b7280";
                            return (
                              <span style={{ background: `${cor}15`, color: cor, border: `1px solid ${cor}40`, padding: "3px 10px", borderRadius: 10, fontSize: 11, fontWeight: 700, whiteSpace: "nowrap" }}>
                                {grupoDoUser.icone || "👤"} {grupoDoUser.nome}
                              </span>
                            );
                          }
                          return (
                            <span style={{ background: "#f9fafb", color: "#6b7280", border: "1px dashed #d1d5db", padding: "3px 10px", borderRadius: 10, fontSize: 11, fontWeight: 600, whiteSpace: "nowrap" }}>
                              ⚠️ Sem cargo
                            </span>
                          );
                        })()}
                      </td>
                      <td style={{ padding: "12px 16px" }}>
                        {equipe ? (
                          <span style={{ background: `${equipe.cor}15`, color: equipe.cor, border: `1px solid ${equipe.cor}40`, padding: "3px 10px", borderRadius: 10, fontSize: 11, fontWeight: 700, whiteSpace: "nowrap" }}>
                            {equipe.icone} {equipe.nome}
                          </span>
                        ) : <span style={{ color: "#d1d5db", fontSize: 12 }}>—</span>}
                      </td>
                      {/* Coluna FILA (single) */}
                      <td style={{ padding: "12px 16px" }}>
                        {u.fila_id ? (() => {
                          const f = filas.find((x: Fila) => x.id === u.fila_id);
                          if (!f) return <span style={{ color: "#d1d5db", fontSize: 12 }}>—</span>;
                          return (
                            <span style={{
                              background: `${f.cor}15`,
                              color: f.cor,
                              border: `1px solid ${f.cor}40`,
                              padding: "3px 10px",
                              borderRadius: 10,
                              fontSize: 11,
                              fontWeight: 700,
                              whiteSpace: "nowrap",
                            }}>
                              {f.icone} {f.nome}
                            </span>
                          );
                        })() : (
                          <span style={{
                            background: "#ecfdf5",
                            color: "#10b981",
                            border: "1px solid #a7f3d0",
                            padding: "3px 10px",
                            borderRadius: 10,
                            fontSize: 11,
                            fontWeight: 700,
                          }}>Todas da equipe</span>
                        )}
                      </td>
                      <td style={{ padding: "12px 16px" }}>
                        {grupo ? (
                          <span style={{ background: "#f3e8ff", color: "#8b5cf6", border: "1px solid #ddd6fe", padding: "3px 10px", borderRadius: 10, fontSize: 11, fontWeight: 700, whiteSpace: "nowrap" }}>{grupo.nome}</span>
                        ) : <span style={{ color: "#d1d5db", fontSize: 12 }}>—</span>}
                      </td>
                      <td style={{ padding: "12px 16px", color: "#6b7280", fontSize: 12, fontFamily: "monospace" }}>
                        {u.ramal || <span style={{ color: "#d1d5db" }}>—</span>}
                      </td>
                      <td style={{ padding: "12px 16px" }}>
                        <span style={{ background: u.ativo !== false ? "#ecfdf5" : "#fef2f2", color: u.ativo !== false ? "#047857" : "#b91c1c", border: `1px solid ${u.ativo !== false ? "#a7f3d0" : "#fecaca"}`, padding: "3px 10px", borderRadius: 10, fontSize: 11, fontWeight: 800, whiteSpace: "nowrap" }}>
                          {u.ativo !== false ? "● Ativo" : "○ Inativo"}
                        </span>
                      </td>
                      <td style={{ padding: "12px 16px" }}>
                        <div style={{ display: "flex", gap: 6 }}>
                          {/* 🛡️ Super Admin não pode ser editado nem inativado */}
                          {ehSuperAdminMaster(u.email) ? (
                            <span title="Super Admin protegido" style={{ color: "#9ca3af", fontSize: 11, fontStyle: "italic", padding: "5px 11px" }}>🔒 Protegido</span>
                          ) : (
                            <>
                              <button onClick={() => abrirEditar(u)}
                                style={{ background: "#eff6ff", color: "#2563eb", border: "1px solid #bfdbfe", borderRadius: 8, padding: "5px 11px", fontSize: 11, cursor: "pointer", fontWeight: 600 }}>✏️</button>
                              <button onClick={() => alternarStatusUsuario(u)} title={u.ativo !== false ? "Inativar login" : "Reativar login"}
                                style={{ background: u.ativo !== false ? "#fef2f2" : "#ecfdf5", color: u.ativo !== false ? "#dc2626" : "#047857", border: `1px solid ${u.ativo !== false ? "#fecaca" : "#a7f3d0"}`, borderRadius: 8, padding: "5px 11px", fontSize: 11, cursor: "pointer", fontWeight: 700 }}>{u.ativo !== false ? "⛔ Inativar" : "✅ Reativar"}</button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════
// 🏢 ABA EQUIPES
// ═══════════════════════════════════════════════════════════════════════
function AbaEquipes({ equipes, usuariosPorEquipe, filasPorEquipe, isMobile, IS, cardStyle, labelStyle, podeGerenciar, onRefetch }: any) {
  const [busca, setBusca] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editando, setEditando] = useState<Equipe | null>(null);
  const [formEquipe, setFormEquipe] = useState({ nome: "", descricao: "", cor: "#2563eb", icone: "👥" });
  const [salvando, setSalvando] = useState(false);

  const equipesFiltradas = useMemo(() => {
    if (!busca) return equipes;
    const b = busca.toLowerCase();
    return equipes.filter((e: Equipe) => e.nome.toLowerCase().includes(b) || (e.descricao || "").toLowerCase().includes(b));
  }, [equipes, busca]);

  const abrirNova = () => {
    if (!podeGerenciar) return alert("Sem permissão.");
    setEditando(null);
    setFormEquipe({ nome: "", descricao: "", cor: "#2563eb", icone: "👥" });
    setShowForm(true);
  };
  const abrirEditar = (e: Equipe) => {
    if (!podeGerenciar) return alert("Sem permissão.");
    setEditando(e);
    setFormEquipe({ nome: e.nome, descricao: e.descricao || "", cor: e.cor, icone: e.icone });
    setShowForm(true);
  };
  const salvar = async () => {
    if (!formEquipe.nome.trim()) return alert("Nome obrigatório.");
    setSalvando(true);
    const payload = {
      nome: formEquipe.nome.trim(),
      descricao: formEquipe.descricao.trim() || null,
      cor: formEquipe.cor,
      icone: formEquipe.icone,
    };
    const { error } = editando
      ? await supabase.from("equipes").update(payload).eq("id", editando.id)
      : await supabase.from("equipes").insert([{ ...payload, ativo: true }]);
    setSalvando(false);
    if (error) return alert("Erro: " + error.message);
    await onRefetch();
    setShowForm(false);
    setEditando(null);
  };
  const excluir = async (eq: Equipe) => {
    if (!podeGerenciar) return alert("Sem permissão.");
    const qtdU = usuariosPorEquipe.get(eq.id) || 0;
    const qtdF = filasPorEquipe.get(eq.id) || 0;
    const aviso = (qtdU > 0 || qtdF > 0)
      ? `\n\nEla tem ${qtdU} usuário(s) e ${qtdF} fila(s) vinculadas. Eles serão desassociados (ficarão "Sem equipe") mas não serão apagados.`
      : "";
    if (!confirm(`Desativar o Empresa/PDV "${eq.nome}"?${aviso}`)) return;
    await supabase.from("usuarios").update({ equipe_id: null }).eq("equipe_id", eq.id);
    await supabase.from("filas").update({ equipe_id: null }).eq("equipe_id", eq.id);
    await supabase.from("equipes").update({ ativo: false }).eq("id", eq.id);
    await onRefetch();
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {/* Toolbar */}
      <div style={{ ...cardStyle, padding: 14, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <input placeholder="🔍 Buscar Empresas/PDVs..." value={busca} onChange={e => setBusca(e.target.value)}
          style={{ ...IS, flex: "1 1 240px", maxWidth: 400, borderRadius: 20 }} />
        <div style={{ flex: 1 }} />
        <button onClick={abrirNova}
          style={{
            background: "linear-gradient(135deg, #a855f7 0%, #8b5cf6 100%)",
            color: "white", border: "none", borderRadius: 10,
            padding: "10px 18px", fontSize: 13, fontWeight: 700, cursor: "pointer",
            boxShadow: "0 4px 12px rgba(168,85,247,0.3)",
          }}>+ Novo Empresa/PDV</button>
      </div>

      {/* Form */}
      {showForm && (
        <div style={{ ...cardStyle, padding: 22, borderTop: "3px solid #a855f7" }}>
          <p style={{ color: "#a855f7", fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, margin: "0 0 14px" }}>
            {editando ? "✏️ Editar Empresa/PDV" : "➕ Novo Empresa/PDV"}
          </p>
          <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 2fr", gap: 12, marginBottom: 14 }}>
            <div>
              <label style={labelStyle}>Nome *</label>
              <input autoFocus placeholder='Ex: "Vendas Fibra"' value={formEquipe.nome} onChange={e => setFormEquipe({ ...formEquipe, nome: e.target.value })} style={IS} />
            </div>
            <div>
              <label style={labelStyle}>Descrição</label>
              <input placeholder="Quem coordena, onde fica, etc." value={formEquipe.descricao} onChange={e => setFormEquipe({ ...formEquipe, descricao: e.target.value })} style={IS} />
            </div>
          </div>
          <div style={{ marginBottom: 14 }}>
            <label style={labelStyle}>🎨 Cor</label>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {CORES_DISPONIVEIS.map(c => (
                <button key={c} onClick={() => setFormEquipe({ ...formEquipe, cor: c })}
                  style={{
                    width: 32, height: 32, borderRadius: 8,
                    background: c,
                    border: formEquipe.cor === c ? "3px solid #1f2937" : "1px solid #e5e7eb",
                    cursor: "pointer",
                    boxShadow: formEquipe.cor === c ? "0 2px 8px rgba(0,0,0,0.15)" : "none",
                  }} />
              ))}
            </div>
          </div>
          <div style={{ marginBottom: 18 }}>
            <label style={labelStyle}>🎭 Ícone</label>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {ICONES_EQUIPE.map(ic => (
                <button key={ic} onClick={() => setFormEquipe({ ...formEquipe, icone: ic })}
                  style={{
                    width: 36, height: 36, borderRadius: 8,
                    background: formEquipe.icone === ic ? `${formEquipe.cor}15` : "#ffffff",
                    border: formEquipe.icone === ic ? `2px solid ${formEquipe.cor}` : "1px solid #e5e7eb",
                    cursor: "pointer", fontSize: 18,
                  }}>{ic}</button>
              ))}
            </div>
          </div>
          {/* Preview */}
          <div style={{ marginBottom: 14, padding: 14, background: "#f9fafb", borderRadius: 10, border: "1px dashed #e5e7eb" }}>
            <p style={{ color: "#9ca3af", fontSize: 10, margin: "0 0 8px", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5 }}>PREVIEW</p>
            <span style={{ background: `${formEquipe.cor}15`, color: formEquipe.cor, border: `1px solid ${formEquipe.cor}40`, padding: "5px 14px", borderRadius: 10, fontSize: 13, fontWeight: 700, display: "inline-flex", alignItems: "center", gap: 6 }}>
              <span style={{ fontSize: 16 }}>{formEquipe.icone}</span>
              <span>{formEquipe.nome || "Nome do Empresa/PDV"}</span>
            </span>
          </div>
          <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
            <button onClick={() => { setShowForm(false); setEditando(null); }}
              style={{ background: "#ffffff", color: "#6b7280", border: "1px solid #e5e7eb", borderRadius: 10, padding: "9px 18px", fontSize: 12, cursor: "pointer", fontWeight: 600 }}>
              Cancelar
            </button>
            <button onClick={salvar} disabled={salvando}
              style={{
                background: salvando ? "#7e22ce" : "linear-gradient(135deg, #a855f7 0%, #8b5cf6 100%)",
                color: "white", border: "none", borderRadius: 10,
                padding: "9px 22px", fontSize: 12, cursor: salvando ? "not-allowed" : "pointer", fontWeight: 700,
                boxShadow: "0 4px 12px rgba(168,85,247,0.3)",
              }}>{salvando ? "Salvando..." : "💾 Salvar"}</button>
          </div>
        </div>
      )}

      {/* Lista de cards */}
      {equipesFiltradas.length === 0 ? (
        <div style={{ ...cardStyle, padding: 48, textAlign: "center" }}>
          <p style={{ fontSize: 40, margin: "0 0 8px" }}>{busca ? "🔍" : "🏢"}</p>
          <p style={{ color: "#9ca3af", fontSize: 13 }}>
            {busca ? "Nenhum Empresa/PDV encontrado" : "Nenhum Empresa/PDV cadastrado"}
          </p>
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 12 }}>
          {equipesFiltradas.map((eq: Equipe) => {
            const qtdU = usuariosPorEquipe.get(eq.id) || 0;
            const qtdF = filasPorEquipe.get(eq.id) || 0;
            return (
              <div key={eq.id} style={{
                ...cardStyle,
                padding: 0,
                overflow: "hidden",
                transition: "all 0.15s",
                borderTop: `4px solid ${eq.cor}`,
              }}
                onMouseEnter={(e) => { e.currentTarget.style.transform = "translateY(-2px)"; e.currentTarget.style.boxShadow = `0 8px 20px ${eq.cor}20`; }}
                onMouseLeave={(e) => { e.currentTarget.style.transform = "translateY(0)"; e.currentTarget.style.boxShadow = "0 1px 3px rgba(0,0,0,0.06), 0 1px 2px rgba(0,0,0,0.04)"; }}
              >
                <div style={{ padding: "16px 18px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
                    <div style={{
                      width: 40, height: 40, borderRadius: 10,
                      background: `linear-gradient(135deg, ${eq.cor} 0%, ${eq.cor}cc 100%)`,
                      display: "flex", alignItems: "center", justifyContent: "center",
                      fontSize: 20,
                      boxShadow: `0 4px 10px ${eq.cor}40`,
                      flexShrink: 0,
                    }}><span style={{ filter: "saturate(0) brightness(2)" }}>{eq.icone}</span></div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <p style={{ color: "#1f2937", fontSize: 14, fontWeight: 700, margin: 0, wordBreak: "break-word" }}>{eq.nome}</p>
                      {eq.descricao && <p style={{ color: "#6b7280", fontSize: 11, margin: "3px 0 0", lineHeight: 1.3 }}>{eq.descricao}</p>}
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 6, marginTop: 12 }}>
                    <div style={{ flex: 1, background: `${eq.cor}10`, border: `1px solid ${eq.cor}30`, borderRadius: 8, padding: "8px 10px", textAlign: "center" }}>
                      <p style={{ color: eq.cor, fontSize: 9, margin: 0, textTransform: "uppercase", letterSpacing: 0.5, fontWeight: 700 }}>Usuários</p>
                      <p style={{ color: eq.cor, fontSize: 18, fontWeight: 800, margin: "2px 0 0", letterSpacing: -0.3 }}>{qtdU}</p>
                    </div>
                    <div style={{ flex: 1, background: "#f0fdf4", border: "1px solid #bbf7d0", borderRadius: 8, padding: "8px 10px", textAlign: "center" }}>
                      <p style={{ color: "#15803d", fontSize: 9, margin: 0, textTransform: "uppercase", letterSpacing: 0.5, fontWeight: 700 }}>Equipes</p>
                      <p style={{ color: "#16a34a", fontSize: 18, fontWeight: 800, margin: "2px 0 0", letterSpacing: -0.3 }}>{qtdF}</p>
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 6, marginTop: 12, justifyContent: "flex-end" }}>
                    <button onClick={() => abrirEditar(eq)}
                      style={{ background: "#eff6ff", color: "#2563eb", border: "1px solid #bfdbfe", borderRadius: 8, padding: "6px 12px", fontSize: 11, cursor: "pointer", fontWeight: 600 }}>✏️ Editar</button>
                    <button onClick={() => excluir(eq)}
                      style={{ background: "#fef2f2", color: "#dc2626", border: "1px solid #fecaca", borderRadius: 8, padding: "6px 12px", fontSize: 11, cursor: "pointer", fontWeight: 600 }}>🗑️</button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════
// 📋 ABA FILAS
// ═══════════════════════════════════════════════════════════════════════
function AbaFilas({ filas, equipes, equipeById, usuarios, isMobile, IS, cardStyle, labelStyle, podeGerenciar, onRefetch }: any) {
  const [busca, setBusca] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editando, setEditando] = useState<Fila | null>(null);
  const [formFila, setFormFila] = useState({ nome: "", descricao: "", cor: "#06b6d4", icone: "🎯", equipe_id: "", responsavel_usuario_id: "" });
  const [salvando, setSalvando] = useState(false);

  const filasFiltradas = useMemo(() => {
    if (!busca) return filas;
    const b = busca.toLowerCase();
    return filas.filter((f: Fila) => f.nome.toLowerCase().includes(b) || (f.descricao || "").toLowerCase().includes(b));
  }, [filas, busca]);

  const abrirNova = () => {
    if (!podeGerenciar) return alert("Sem permissão.");
    setEditando(null);
    setFormFila({ nome: "", descricao: "", cor: "#06b6d4", icone: "🎯", equipe_id: "", responsavel_usuario_id: "" });
    setShowForm(true);
  };
  const abrirEditar = (f: Fila) => {
    if (!podeGerenciar) return alert("Sem permissão.");
    setEditando(f);
    setFormFila({ nome: f.nome, descricao: f.descricao || "", cor: f.cor, icone: f.icone, equipe_id: f.equipe_id?.toString() || "", responsavel_usuario_id: f.responsavel_usuario_id?.toString() || "" });
    setShowForm(true);
  };
  const salvar = async () => {
    if (!formFila.nome.trim()) return alert("Nome obrigatório.");
    setSalvando(true);
    const payload = {
      nome: formFila.nome.trim(),
      descricao: formFila.descricao.trim() || null,
      cor: formFila.cor,
      icone: formFila.icone,
      equipe_id: formFila.equipe_id ? parseInt(formFila.equipe_id) : null,
      responsavel_usuario_id: formFila.responsavel_usuario_id ? parseInt(formFila.responsavel_usuario_id) : null,
    };
    const { error } = editando
      ? await supabase.from("filas").update(payload).eq("id", editando.id)
      : await supabase.from("filas").insert([{ ...payload, ativo: true }]);
    setSalvando(false);
    if (error) return alert("Erro: " + error.message);
    await onRefetch();
    setShowForm(false);
    setEditando(null);
  };
  const excluir = async (f: Fila) => {
    if (!podeGerenciar) return alert("Sem permissão.");
    if (!confirm(`Desativar a equipe "${f.nome}"?`)) return;
    await supabase.from("filas").update({ ativo: false }).eq("id", f.id);
    await onRefetch();
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ ...cardStyle, padding: 14, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <input placeholder="🔍 Buscar equipes..." value={busca} onChange={e => setBusca(e.target.value)}
          style={{ ...IS, flex: "1 1 240px", maxWidth: 400, borderRadius: 20 }} />
        <div style={{ flex: 1 }} />
        <button onClick={abrirNova}
          style={{
            background: "linear-gradient(135deg, #06b6d4 0%, #0891b2 100%)",
            color: "white", border: "none", borderRadius: 10,
            padding: "10px 18px", fontSize: 13, fontWeight: 700, cursor: "pointer",
            boxShadow: "0 4px 12px rgba(6,182,212,0.3)",
          }}>+ Nova Equipe</button>
      </div>

      {showForm && (
        <div style={{ ...cardStyle, padding: 22, borderTop: "3px solid #06b6d4" }}>
          <p style={{ color: "#06b6d4", fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, margin: "0 0 14px" }}>
            {editando ? "✏️ Editar Equipe" : "➕ Nova Equipe"}
          </p>
          <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "repeat(4,1fr)", gap: 12, marginBottom: 14 }}>
            <div>
              <label style={labelStyle}>Nome *</label>
              <input autoFocus placeholder='Ex: "Vendas Fibra"' value={formFila.nome} onChange={e => setFormFila({ ...formFila, nome: e.target.value })} style={IS} />
            </div>
            <div>
              <label style={labelStyle}>🏢 Empresa/PDV</label>
              <select className="u-select" value={formFila.equipe_id} onChange={e => setFormFila({ ...formFila, equipe_id: e.target.value })} style={IS}>
                <option value="">Sem Empresa/PDV (global)</option>
                {equipes.map((eq: Equipe) => <option key={eq.id} value={eq.id.toString()}>{eq.icone} {eq.nome}</option>)}
              </select>
            </div>
            <div>
              <label style={labelStyle}>Responsável por esta equipe</label>
              <select className="u-select" value={formFila.responsavel_usuario_id} onChange={e => setFormFila({ ...formFila, responsavel_usuario_id: e.target.value })} style={IS}>
                <option value="">Sem responsável</option>
                {usuarios.filter((u: Usuario) => u.ativo !== false).sort((a: Usuario,b: Usuario) => a.nome.localeCompare(b.nome,"pt-BR")).map((u: Usuario) => <option key={u.id || u.email} value={String(u.id)}>{u.nome} · {u.email}</option>)}
              </select>
            </div>
            <div>
              <label style={labelStyle}>Descrição</label>
              <input placeholder="Tipo de atendimento" value={formFila.descricao} onChange={e => setFormFila({ ...formFila, descricao: e.target.value })} style={IS} />
            </div>
          </div>
          <div style={{ marginBottom: 14 }}>
            <label style={labelStyle}>🎨 Cor</label>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {CORES_DISPONIVEIS.map(c => (
                <button key={c} onClick={() => setFormFila({ ...formFila, cor: c })}
                  style={{
                    width: 32, height: 32, borderRadius: 8,
                    background: c,
                    border: formFila.cor === c ? "3px solid #1f2937" : "1px solid #e5e7eb",
                    cursor: "pointer",
                  }} />
              ))}
            </div>
          </div>
          <div style={{ marginBottom: 18 }}>
            <label style={labelStyle}>🎭 Ícone</label>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {ICONES_FILA.map(ic => (
                <button key={ic} onClick={() => setFormFila({ ...formFila, icone: ic })}
                  style={{
                    width: 36, height: 36, borderRadius: 8,
                    background: formFila.icone === ic ? `${formFila.cor}15` : "#ffffff",
                    border: formFila.icone === ic ? `2px solid ${formFila.cor}` : "1px solid #e5e7eb",
                    cursor: "pointer", fontSize: 18,
                  }}>{ic}</button>
              ))}
            </div>
          </div>
          <div style={{ marginBottom: 14, padding: 14, background: "#f9fafb", borderRadius: 10, border: "1px dashed #e5e7eb" }}>
            <p style={{ color: "#9ca3af", fontSize: 10, margin: "0 0 8px", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5 }}>PREVIEW</p>
            <span style={{ background: `${formFila.cor}15`, color: formFila.cor, border: `1px solid ${formFila.cor}40`, padding: "5px 14px", borderRadius: 10, fontSize: 13, fontWeight: 700, display: "inline-flex", alignItems: "center", gap: 6 }}>
              <span style={{ fontSize: 16 }}>{formFila.icone}</span>
              <span>{formFila.nome || "Nome da equipe"}</span>
            </span>
          </div>
          <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
            <button onClick={() => { setShowForm(false); setEditando(null); }}
              style={{ background: "#ffffff", color: "#6b7280", border: "1px solid #e5e7eb", borderRadius: 10, padding: "9px 18px", fontSize: 12, cursor: "pointer", fontWeight: 600 }}>
              Cancelar
            </button>
            <button onClick={salvar} disabled={salvando}
              style={{
                background: salvando ? "#0e7490" : "linear-gradient(135deg, #06b6d4 0%, #0891b2 100%)",
                color: "white", border: "none", borderRadius: 10,
                padding: "9px 22px", fontSize: 12, cursor: salvando ? "not-allowed" : "pointer", fontWeight: 700,
                boxShadow: "0 4px 12px rgba(6,182,212,0.3)",
              }}>{salvando ? "Salvando..." : "💾 Salvar"}</button>
          </div>
        </div>
      )}

      {filasFiltradas.length === 0 ? (
        <div style={{ ...cardStyle, padding: 48, textAlign: "center" }}>
          <p style={{ fontSize: 40, margin: "0 0 8px" }}>{busca ? "🔍" : "📋"}</p>
          <p style={{ color: "#9ca3af", fontSize: 13 }}>
            {busca ? "Nenhuma equipe encontrada" : "Nenhuma equipe cadastrada"}
          </p>
        </div>
      ) : (
        <div style={{ ...cardStyle, overflow: "hidden" }}>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: isMobile ? 600 : "auto" }}>
              <thead>
                <tr style={{ background: "#f9fafb" }}>
                  {["Equipe", "Empresa/PDV", "Responsável", "Usuários", "Ações"].map(h => (
                    <th key={h} style={{ padding: "12px 16px", color: "#6b7280", fontSize: 11, textAlign: "left", textTransform: "uppercase", letterSpacing: 0.5, fontWeight: 700, borderBottom: "1px solid #e5e7eb", whiteSpace: "nowrap" }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filasFiltradas.map((f: Fila, i: number) => {
                  const equipe = f.equipe_id ? equipeById.get(f.equipe_id) : null;
                  // conta usuários que têm essa fila (fila_id == f.id) OU que estão na equipe sem fila específica
                  const usuariosDaFila = usuarios.filter((u: Usuario) => {
                    const temEspecifica = u.fila_id === f.id;
                    const semFiltro = !u.fila_id && equipe && u.equipe_id === equipe.id;
                    return temEspecifica || semFiltro;
                  }).length;
                  return (
                    <tr key={f.id}
                      style={{ borderTop: "1px solid #f3f4f6", background: i % 2 === 0 ? "#ffffff" : "#fafbfc" }}
                      onMouseEnter={(e) => e.currentTarget.style.background = "#f3f4f6"}
                      onMouseLeave={(e) => e.currentTarget.style.background = i % 2 === 0 ? "#ffffff" : "#fafbfc"}
                    >
                      <td style={{ padding: "14px 16px" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                          <div style={{
                            width: 34, height: 34, borderRadius: 8,
                            background: `linear-gradient(135deg, ${f.cor} 0%, ${f.cor}cc 100%)`,
                            display: "flex", alignItems: "center", justifyContent: "center",
                            fontSize: 16, flexShrink: 0,
                            boxShadow: `0 2px 6px ${f.cor}40`,
                          }}><span style={{ filter: "saturate(0) brightness(2)" }}>{f.icone}</span></div>
                          <div>
                            <p style={{ color: "#1f2937", fontSize: 13, fontWeight: 700, margin: 0 }}>{f.nome}</p>
                            {f.descricao && <p style={{ color: "#9ca3af", fontSize: 11, margin: "2px 0 0" }}>{f.descricao}</p>}
                          </div>
                        </div>
                      </td>
                      <td style={{ padding: "14px 16px" }}>
                        {equipe ? (
                          <span style={{ background: `${equipe.cor}15`, color: equipe.cor, border: `1px solid ${equipe.cor}40`, padding: "3px 10px", borderRadius: 10, fontSize: 11, fontWeight: 700, whiteSpace: "nowrap" }}>
                            {equipe.icone} {equipe.nome}
                          </span>
                        ) : <span style={{ color: "#d1d5db", fontSize: 12 }}>—</span>}
                      </td>
                      <td style={{ padding: "14px 16px" }}>
                        {(() => { const responsavel = usuarios.find((u: Usuario) => String(u.id) === String(f.responsavel_usuario_id || "")); return responsavel ? <span style={{ color: "#334155", fontSize: 11, fontWeight: 700 }}>{responsavel.nome}<small style={{ display: "block", color: "#94a3b8", fontWeight: 500 }}>{responsavel.email}</small></span> : <span style={{ color: "#cbd5e1", fontSize: 11 }}>Sem responsável</span>; })()}
                      </td>
                      <td style={{ padding: "14px 16px" }}>
                        <span style={{ background: "#f3e8ff", color: "#8b5cf6", border: "1px solid #ddd6fe", padding: "3px 10px", borderRadius: 10, fontSize: 12, fontWeight: 700 }}>{usuariosDaFila}</span>
                      </td>
                      <td style={{ padding: "14px 16px" }}>
                        <div style={{ display: "flex", gap: 6 }}>
                          <button onClick={() => abrirEditar(f)}
                            style={{ background: "#eff6ff", color: "#2563eb", border: "1px solid #bfdbfe", borderRadius: 8, padding: "5px 11px", fontSize: 11, cursor: "pointer", fontWeight: 600 }}>✏️</button>
                          <button onClick={() => excluir(f)}
                            style={{ background: "#fef2f2", color: "#dc2626", border: "1px solid #fecaca", borderRadius: 8, padding: "5px 11px", fontSize: 11, cursor: "pointer", fontWeight: 600 }}>🗑️</button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════
// ⚙️ ABA GERAL
// ═══════════════════════════════════════════════════════════════════════
function AbaGeral({ isMobile, IS, cardStyle, labelStyle, podeGerenciar }: any) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ ...cardStyle, padding: 22 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14 }}>
          <div style={{ width: 40, height: 40, borderRadius: 10, background: "#fffbeb", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 20 }}>⚙️</div>
          <div>
            <h2 style={{ color: "#1f2937", fontSize: 15, fontWeight: 700, margin: 0 }}>Configurações Gerais</h2>
            <p style={{ color: "#6b7280", fontSize: 12, margin: "3px 0 0" }}>Comportamento global do sistema</p>
          </div>
        </div>

        <div style={{
          background: "linear-gradient(135deg, #eff6ff 0%, #dbeafe 100%)",
          border: "1px solid #bfdbfe",
          borderLeft: "4px solid #2563eb",
          borderRadius: 12,
          padding: "14px 18px",
          marginBottom: 18,
        }}>
          <p style={{ color: "#1e40af", fontSize: 13, margin: 0, fontWeight: 700 }}>🏢 UnitaSystem · Grupo Unita</p>
          <p style={{ color: "#3b82f6", fontSize: 12, margin: "4px 0 0", lineHeight: 1.5 }}>
            Sistema interno do Grupo Unita, sem multi-tenant. Todas as configurações acima valem pra todos os usuários. Pra mudanças de identidade visual, env vars ou integrações externas, edite o código-fonte.
          </p>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap: 12 }}>
          <InfoCard titulo="Banco de dados" valor="Supabase" detalhe="PostgreSQL gerenciado · Realtime ativo" cor="#16a34a" icone="🗄️" />
          <InfoCard titulo="Storage de anexos" valor="20 MB/arquivo" detalhe="Bucket: propostas-anexos" cor="#2563eb" icone="📎" />
          <InfoCard titulo="Auth" valor="Email + Senha" detalhe="Trigger auto-cria entry em usuarios" cor="#8b5cf6" icone="🔐" />
          <InfoCard titulo="Versão" valor="1.0.0" detalhe="UnitaSystem CRM" cor="#f59e0b" icone="🏷️" />
        </div>
      </div>

      {/* Bloqueio pós-finalização */}
      <BloqueioPosFinalizacao podeGerenciar={podeGerenciar} IS={IS} cardStyle={cardStyle} labelStyle={labelStyle} />

      {/* Dica final */}
      <div style={{ background: "#eff6ff", border: "1px solid #bfdbfe", borderLeft: "4px solid #2563eb", borderRadius: 12, padding: "14px 18px" }}>
        <p style={{ color: "#1e40af", fontSize: 13, margin: 0, lineHeight: 1.5 }}>
          💡 <b>Roleta de Distribuição</b> fica em <b>Chatbot → Configurações → Roleta</b> (mais relacionado ao fluxo de atendimento).
        </p>
      </div>
    </div>
  );
}

function InfoCard({ titulo, valor, detalhe, cor, icone }: any) {
  return (
    <div style={{
      background: `linear-gradient(135deg, ${cor}08 0%, ${cor}03 100%)`,
      border: `1px solid ${cor}30`,
      borderRadius: 12,
      padding: "14px 16px",
      display: "flex",
      alignItems: "center",
      gap: 12,
    }}>
      <div style={{
        width: 40, height: 40, borderRadius: 10,
        background: `linear-gradient(135deg, ${cor} 0%, ${cor}cc 100%)`,
        display: "flex", alignItems: "center", justifyContent: "center",
        fontSize: 20, flexShrink: 0,
        boxShadow: `0 4px 10px ${cor}40`,
      }}><span style={{ filter: "saturate(0) brightness(2)" }}>{icone}</span></div>
      <div style={{ minWidth: 0 }}>
        <p style={{ color: "#6b7280", fontSize: 10, margin: 0, textTransform: "uppercase", letterSpacing: 0.5, fontWeight: 700 }}>{titulo}</p>
        <p style={{ color: "#1f2937", fontSize: 15, margin: "2px 0 0", fontWeight: 800, letterSpacing: -0.3 }}>{valor}</p>
        <p style={{ color: "#9ca3af", fontSize: 11, margin: "2px 0 0" }}>{detalhe}</p>
      </div>
    </div>
  );
}

function BloqueioPosFinalizacao({ podeGerenciar, IS, cardStyle, labelStyle }: any) {
  const [horasBloqueio, setHorasBloqueio] = useState<number>(24);
  const [salvando, setSalvando] = useState(false);
  const [editado, setEditado] = useState(false);
  const [carregou, setCarregou] = useState(false);

  useEffect(() => {
    (async () => {
      // Tenta ler de uma tabela `configuracoes` (key/value) — se não existir, mantém o default
      const { data } = await supabase.from("configuracoes").select("valor").eq("chave", "bloqueio_pos_finalizacao_horas").maybeSingle();
      if (data?.valor !== undefined && data?.valor !== null) {
        const v = typeof data.valor === "number" ? data.valor : parseInt(data.valor as any) || 24;
        setHorasBloqueio(v);
      }
      setCarregou(true);
    })();
  }, []);

  const salvar = async () => {
    setSalvando(true);
    const { error } = await supabase.from("configuracoes").upsert([{ chave: "bloqueio_pos_finalizacao_horas", valor: horasBloqueio }], { onConflict: "chave" });
    if (!error && horasBloqueio === 0) {
      await supabase.from("atendimentos").update({ bloqueado_ate: null, atendente_finalizou: null }).not("bloqueado_ate", "is", null);
    }
    setSalvando(false);
    if (error) {
      alert("⚠️ Não conseguiu salvar (provavelmente a tabela `configuracoes` não existe ainda).\n\nCrie ela ou edite manualmente. Erro: " + error.message);
    } else {
      setEditado(false);
      alert(horasBloqueio === 0 ? "✅ Bloqueio desativado!" : "✅ Configuração salva!");
    }
  };

  return (
    <div style={{ ...cardStyle, padding: 22 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14 }}>
        <div style={{ width: 40, height: 40, borderRadius: 10, background: "#fff7ed", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 20 }}>🔒</div>
        <div>
          <h2 style={{ color: "#1f2937", fontSize: 15, fontWeight: 700, margin: 0 }}>Bloqueio Pós-Finalização</h2>
          <p style={{ color: "#6b7280", fontSize: 12, margin: "3px 0 0" }}>Quanto tempo um cliente fica bloqueado de reabrir após finalização</p>
        </div>
      </div>

      <div style={{ background: "#f9fafb", border: "1px solid #e5e7eb", borderRadius: 12, padding: 18 }}>
        <p style={{ color: "#6b7280", fontSize: 11, margin: "0 0 14px", lineHeight: 1.5 }}>
          Quando um atendente finaliza um chat, o cliente fica bloqueado de reabrir por essa quantidade de horas.
          Mensagens nesse período são registradas mas o atendimento <b>NÃO</b> volta pra "Aguardando".
          <br /><b>0 = desativa o bloqueio</b>. Recomendado: <b>24h</b>. Aplica só em finalização manual humana.
        </p>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <input type="number" min={0} max={720} value={horasBloqueio}
            onChange={e => { setHorasBloqueio(Math.max(0, Math.min(720, parseInt(e.target.value) || 0))); setEditado(true); }}
            disabled={!podeGerenciar}
            style={{ ...IS, width: 110, fontWeight: 700 }} />
          <span style={{ color: "#6b7280", fontSize: 12, fontWeight: 500 }}>
            {horasBloqueio === 0 ? "(desativado)" : horasBloqueio === 24 ? "(1 dia)" : horasBloqueio === 48 ? "(2 dias)" : horasBloqueio === 168 ? "(1 semana)" : `(${horasBloqueio}h)`}
          </span>
          <div style={{ flex: 1 }} />
          {editado && podeGerenciar && (
            <button onClick={salvar} disabled={salvando}
              style={{
                background: salvando ? "#1e40af" : "linear-gradient(135deg, #2563eb 0%, #3b82f6 100%)",
                color: "white", border: "none", borderRadius: 10,
                padding: "10px 18px", fontSize: 13, fontWeight: 700, cursor: salvando ? "wait" : "pointer",
                boxShadow: "0 4px 12px rgba(37,99,235,0.3)",
              }}>{salvando ? "Salvando..." : "💾 Salvar"}</button>
          )}
        </div>
        <div style={{ display: "flex", gap: 6, marginTop: 14, flexWrap: "wrap" }}>
          {[0, 12, 24, 48, 72, 168].map(h => {
            const ativo = horasBloqueio === h;
            return (
              <button key={h} disabled={!podeGerenciar} onClick={() => { setHorasBloqueio(h); setEditado(true); }}
                style={{
                  background: ativo ? "#2563eb" : "#ffffff",
                  color: ativo ? "white" : "#6b7280",
                  border: `1px solid ${ativo ? "#2563eb" : "#e5e7eb"}`,
                  borderRadius: 8, padding: "5px 12px", fontSize: 11, cursor: podeGerenciar ? "pointer" : "not-allowed", fontWeight: 700,
                  boxShadow: ativo ? "0 2px 6px rgba(37,99,235,0.25)" : "none",
                  opacity: podeGerenciar ? 1 : 0.5,
                }}>
                {h === 0 ? "Off" : h < 24 ? `${h}h` : h === 24 ? "1d" : h === 48 ? "2d" : h === 72 ? "3d" : "1sem"}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════
// 🔐 AbaPermissoes — editor de grupos no estilo Wolf (categorias + checkboxes)
// Grava o mapa booleano em grupos_permissao.permissoes
// ═══════════════════════════════════════════════════════════════════════
function AbaFilasOperacionais({ filas, equipes, isMobile, IS, cardStyle, labelStyle, podeGerenciar, onRefetch }: any) {
  const vazio = { nome: "", descricao: "", cor: "#0ea5e9", icone: "📥", equipe_id: "" };
  const [form, setForm] = useState(vazio);
  const [editando, setEditando] = useState<FilaOperacional | null>(null);
  const [aberto, setAberto] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const abrirNovo = () => { setEditando(null); setForm(vazio); setAberto(true); };
  const abrirEditar = (item: FilaOperacional) => { setEditando(item); setForm({ nome:item.nome, descricao:item.descricao||"", cor:item.cor, icone:item.icone, equipe_id:String(item.equipe_id) }); setAberto(true); };
  const salvar = async () => {
    if (!podeGerenciar) return alert("Sem permissão.");
    if (!form.nome.trim() || !form.equipe_id) return alert("Informe o nome da fila e a equipe.");
    setSalvando(true);
    const payload = { nome:form.nome.trim(), descricao:form.descricao.trim()||null, cor:form.cor, icone:form.icone, equipe_id:Number(form.equipe_id), updated_at:new Date().toISOString() };
    const resposta = editando ? await supabase.from("filas_operacionais").update(payload).eq("id",editando.id) : await supabase.from("filas_operacionais").insert({ ...payload, ativo:true });
    setSalvando(false); if (resposta.error) return alert("Erro: "+resposta.error.message); setAberto(false); setEditando(null); setForm(vazio); await onRefetch();
  };
  const desativar = async (item: FilaOperacional) => { if (!confirm(`Desativar a fila "${item.nome}"?`)) return; const {error}=await supabase.from("filas_operacionais").update({ativo:false,updated_at:new Date().toISOString()}).eq("id",item.id); if(error) return alert(error.message); await onRefetch(); };
  const nomeEquipe = (id:number) => equipes.find((e:Fila)=>String(e.id)===String(id))?.nome || "Equipe não encontrada";
  return <div style={{display:"grid",gap:16}}>
    <div style={{...cardStyle,padding:14,display:"flex",justifyContent:"space-between",alignItems:"center",gap:12}}><div><b style={{color:"#0f172a"}}>Filas operacionais</b><p style={{margin:"3px 0 0",fontSize:11,color:"#64748b"}}>Terceiro nível: Empresa/PDV → Equipe → Fila.</p></div><button onClick={abrirNovo} style={{background:"#0ea5e9",color:"#fff",border:0,borderRadius:10,padding:"10px 16px",fontWeight:800,cursor:"pointer"}}>+ Nova Fila</button></div>
    {aberto && <div style={{...cardStyle,padding:20,borderTop:"3px solid #0ea5e9"}}><div style={{display:"grid",gridTemplateColumns:isMobile?"1fr":"1fr 1fr 1fr",gap:12}}><label style={labelStyle}>Nome *<input value={form.nome} onChange={e=>setForm({...form,nome:e.target.value})} style={IS}/></label><label style={labelStyle}>Equipe *<select className="u-select" value={form.equipe_id} onChange={e=>setForm({...form,equipe_id:e.target.value})} style={IS}><option value="">Selecione...</option>{equipes.map((e:Fila)=><option key={e.id} value={e.id}>{e.nome}</option>)}</select></label><label style={labelStyle}>Descrição<input value={form.descricao} onChange={e=>setForm({...form,descricao:e.target.value})} style={IS}/></label></div><div style={{display:"flex",justifyContent:"flex-end",gap:8,marginTop:14}}><button onClick={()=>setAberto(false)} style={{padding:"9px 16px",border:"1px solid #cbd5e1",borderRadius:9,background:"#fff"}}>Cancelar</button><button onClick={salvar} disabled={salvando} style={{padding:"9px 18px",border:0,borderRadius:9,background:"#0ea5e9",color:"#fff",fontWeight:800}}>{salvando?"Salvando...":"Salvar fila"}</button></div></div>}
    <div style={{...cardStyle,overflow:"hidden"}}><table style={{width:"100%",borderCollapse:"collapse"}}><thead><tr style={{background:"#f8fafc"}}>{["Fila","Equipe","Descrição","Ações"].map(h=><th key={h} style={{padding:12,textAlign:"left",fontSize:10,color:"#64748b"}}>{h}</th>)}</tr></thead><tbody>{filas.map((item:FilaOperacional)=><tr key={item.id} style={{borderTop:"1px solid #e2e8f0"}}><td style={{padding:12,fontWeight:800}}>{item.nome}</td><td style={{padding:12}}>{nomeEquipe(item.equipe_id)}</td><td style={{padding:12,color:"#64748b"}}>{item.descricao||"—"}</td><td style={{padding:12}}><button onClick={()=>abrirEditar(item)} style={{marginRight:6}}>Editar</button><button onClick={()=>desativar(item)} style={{color:"#dc2626"}}>Desativar</button></td></tr>)}</tbody></table>{!filas.length&&<p style={{padding:30,textAlign:"center",color:"#94a3b8"}}>Nenhuma fila cadastrada.</p>}</div>
  </div>;
}

function AbaPermissoes({ gruposPermissao, canais, podeEditar, onRefetch, isMobile, cardStyle }: any) {
  const [selId, setSelId] = useState<number | null>(null);
  const [criando, setCriando] = useState(false);
  const [nome, setNome] = useState("");
  const [descricao, setDescricao] = useState("");
  const [perms, setPerms] = useState<Record<string, boolean>>({ ...PERMISSOES_PADRAO });
  const [canaisGrupo, setCanaisGrupo] = useState<number[]>([]);
  const [orig, setOrig] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; txt: string } | null>(null);

  function selecionar(g: any) {
    setCriando(false);
    setSelId(g.id);
    setNome(g.nome || "");
    setDescricao(g.descricao || "");
    const pp = { ...PERMISSOES_PADRAO, ...(g.permissoes || {}) };
    setPerms(pp);
    const cg = Array.isArray(g.canais_acesso) ? g.canais_acesso : [];
    setCanaisGrupo(cg);
    setOrig(JSON.stringify({ nome: g.nome || "", descricao: g.descricao || "", perms: pp, canais: cg }));
    setMsg(null);
  }
  function novo() {
    setCriando(true);
    setSelId(null);
    setNome("");
    setDescricao("");
    const pp = { ...PERMISSOES_PADRAO };
    setPerms(pp);
    setCanaisGrupo([]);
    setOrig(JSON.stringify({ nome: "", descricao: "", perms: pp, canais: [] }));
    setMsg(null);
  }

  useEffect(() => {
    if (gruposPermissao.length && selId === null && !criando) selecionar(gruposPermissao[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gruposPermissao.length]);

  const dirty = JSON.stringify({ nome, descricao, perms, canais: canaisGrupo }) !== orig;
  const toggle = (key: string) => { if (podeEditar) setPerms((p) => ({ ...p, [key]: !p[key] })); };
  const marcarCat = (cat: any, val: boolean) => {
    if (!podeEditar) return;
    setPerms((p) => { const n = { ...p }; cat.permissoes.forEach((x: any) => { n[x.key] = val; }); return n; });
  };

  async function salvar() {
    if (!podeEditar || !nome.trim()) { setMsg({ ok: false, txt: "Informe um nome." }); return; }
    setSalvando(true);
    try {
      if (criando) {
        const { error } = await supabase.from("grupos_permissao").insert([{ nome: nome.trim(), descricao, permissoes: perms, canais_acesso: canaisGrupo }]);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("grupos_permissao").update({ nome: nome.trim(), descricao, permissoes: perms, canais_acesso: canaisGrupo }).eq("id", selId);
        if (error) throw error;
      }
      setMsg({ ok: true, txt: "Salvo com sucesso." });
      setCriando(false);
      await onRefetch();
    } catch (e: any) {
      setMsg({ ok: false, txt: "Erro: " + (e?.message || "desconhecido") });
    } finally { setSalvando(false); }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ ...cardStyle, padding: 16 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12, flexWrap: "wrap", gap: 8 }}>
          <span style={{ fontSize: 12, fontWeight: 800, color: "#6b7280", textTransform: "uppercase", letterSpacing: 0.6 }}>Selecione um grupo pra editar</span>
          {podeEditar && (
            <button onClick={novo} style={{ background: "linear-gradient(135deg,#7c3aed,#a855f7)", color: "#fff", border: "none", borderRadius: 10, padding: "8px 16px", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>+ Novo Grupo</button>
          )}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {gruposPermissao.map((g: any) => {
            const ativo = !criando && g.id === selId;
            return (
              <button key={g.id} onClick={() => selecionar(g)}
                style={{ padding: "8px 14px", borderRadius: 10, cursor: "pointer", fontSize: 13, fontWeight: 700, border: "1px solid " + (ativo ? "#7c3aed" : "#e5e7eb"), background: ativo ? "#f5f3ff" : "#fff", color: ativo ? "#6d28d9" : "#374151" }}>
                {g.nome}
              </button>
            );
          })}
          {criando && (
            <span style={{ padding: "8px 14px", borderRadius: 10, fontSize: 13, fontWeight: 700, border: "1px dashed #a855f7", background: "#f5f3ff", color: "#6d28d9" }}>Novo grupo</span>
          )}
        </div>
      </div>

      {(selId !== null || criando) ? (
        <div style={{ ...cardStyle, padding: 20, display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap: 14 }}>
            <div>
              <label style={{ fontSize: 11, fontWeight: 700, color: "#6b7280" }}>NOME *</label>
              <input value={nome} onChange={(e) => setNome(e.target.value)} disabled={!podeEditar} placeholder="Ex: Atendente Vendas"
                style={{ width: "100%", boxSizing: "border-box", padding: "10px 12px", border: "1px solid #e5e7eb", borderRadius: 10, fontSize: 13, marginTop: 4 }} />
            </div>
            <div>
              <label style={{ fontSize: 11, fontWeight: 700, color: "#6b7280" }}>DESCRIÇÃO</label>
              <input value={descricao} onChange={(e) => setDescricao(e.target.value)} disabled={!podeEditar} placeholder="Ex: Acesso a vendas e chat"
                style={{ width: "100%", boxSizing: "border-box", padding: "10px 12px", border: "1px solid #e5e7eb", borderRadius: 10, fontSize: 13, marginTop: 4 }} />
            </div>
          </div>

          {/* 📡 Canais que o GRUPO pode atender (soma com os canais do usuário) */}
          <div style={{ border: "1px solid #bfdbfe", borderRadius: 12, overflow: "hidden", marginTop: 4 }}>
            <div style={{ padding: "10px 14px", background: "#eff6ff" }}>
              <span style={{ fontSize: 13, fontWeight: 800, color: "#1d4ed8" }}>📡 Canais que este grupo pode atender</span>
            </div>
            <div style={{ padding: 14 }}>
              {(!canais || canais.length === 0) ? (
                <p style={{ color: "#9ca3af", fontSize: 12, margin: 0 }}>Nenhum canal criado ainda — crie em Chatbot → Conexões.</p>
              ) : (
                <>
                  <div style={{ display: "flex", flexWrap: "wrap" as const, gap: 8 }}>
                    {canais.map((c: { id: number; nome: string; tipo: string }) => {
                      const on = canaisGrupo.includes(c.id);
                      return (
                        <button key={c.id} type="button" disabled={!podeEditar}
                          onClick={() => { if (!podeEditar) return; setCanaisGrupo(prev => prev.includes(c.id) ? prev.filter(x => x !== c.id) : [...prev, c.id]); }}
                          style={{
                            padding: "8px 14px", borderRadius: 999, fontSize: 12.5, fontWeight: 700, cursor: podeEditar ? "pointer" : "default",
                            border: "1px solid " + (on ? "#2563eb" : "#e5e7eb"),
                            background: on ? "#eff6ff" : "#ffffff",
                            color: on ? "#1d4ed8" : "#6b7280",
                            display: "inline-flex", alignItems: "center", gap: 6,
                          }}>
                          {on ? "\u2713 " : ""}{c.tipo === "waba" ? "🟢" : "💬"} {c.nome}
                        </button>
                      );
                    })}
                  </div>
                  <p style={{ color: "#9ca3af", fontSize: 11, margin: "8px 0 0" }}>
                    Todos os usuários deste grupo poderão ver estes canais. Soma com os canais marcados em cada usuário.
                  </p>
                </>
              )}
            </div>
          </div>

          {CATEGORIAS_PERMISSAO.map((cat) => {
            const marcadas = cat.permissoes.filter((x) => perms[x.key]).length;
            return (
              <div key={cat.nome} style={{ border: "1px solid " + cat.cor + "33", borderRadius: 12, overflow: "hidden" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "10px 14px", background: cat.cor + "0d" }}>
                  <span style={{ fontSize: 13, fontWeight: 800, color: cat.cor }}>{cat.nome} <span style={{ fontSize: 11, color: "#9ca3af" }}>{marcadas}/{cat.permissoes.length}</span></span>
                  {podeEditar && (
                    <div style={{ display: "flex", gap: 6 }}>
                      <button onClick={() => marcarCat(cat, true)} style={{ fontSize: 11, fontWeight: 700, color: cat.cor, background: "#fff", border: "1px solid " + cat.cor + "55", borderRadius: 8, padding: "4px 10px", cursor: "pointer" }}>+ Todos</button>
                      <button onClick={() => marcarCat(cat, false)} style={{ fontSize: 11, fontWeight: 700, color: "#9ca3af", background: "#fff", border: "1px solid #e5e7eb", borderRadius: 8, padding: "4px 10px", cursor: "pointer" }}>Limpar</button>
                    </div>
                  )}
                </div>
                <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr" }}>
                  {cat.permissoes.map((x) => {
                    const on = !!perms[x.key];
                    return (
                      <button key={x.key} onClick={() => toggle(x.key)} disabled={!podeEditar}
                        style={{ display: "flex", alignItems: "center", gap: 10, padding: "11px 14px", border: "none", borderTop: "1px solid #f3f4f6", background: on ? "#f0fdf4" : "#fff", cursor: podeEditar ? "pointer" : "default", textAlign: "left", width: "100%" }}>
                        <span style={{ width: 18, height: 18, borderRadius: 5, border: "2px solid " + (on ? "#16a34a" : "#d1d5db"), background: on ? "#16a34a" : "#fff", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, flexShrink: 0, fontWeight: 700 }}>{on ? "✓" : ""}</span>
                        <span style={{ fontSize: 12.5, fontWeight: 600, color: on ? "#15803d" : "#374151" }}>{x.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {podeEditar && (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 10, borderTop: "1px solid #e5e7eb", paddingTop: 14 }}>
              {msg && <span style={{ marginRight: "auto", fontSize: 12, fontWeight: 700, color: msg.ok ? "#16a34a" : "#dc2626" }}>{msg.txt}</span>}
              <button onClick={salvar} disabled={!dirty || salvando || !nome.trim()}
                style={{ background: (!dirty || salvando || !nome.trim()) ? "#c4b5fd" : "linear-gradient(135deg,#7c3aed,#a855f7)", color: "#fff", border: "none", borderRadius: 10, padding: "10px 22px", fontSize: 13, fontWeight: 700, cursor: (!dirty || salvando || !nome.trim()) ? "not-allowed" : "pointer" }}>
                {salvando ? "Salvando..." : criando ? "Criar Grupo" : "Salvar Alterações"}
              </button>
            </div>
          )}
        </div>
      ) : (
        <div style={{ ...cardStyle, padding: 40, textAlign: "center", color: "#9ca3af", fontSize: 13 }}>Selecione um grupo acima pra editar as permissões.</div>
      )}
    </div>
  );
}