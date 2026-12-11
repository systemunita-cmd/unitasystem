"use client";
import { useState, useEffect, useRef, useMemo, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import * as XLSX from "xlsx";
import { supabase } from "../../lib/supabase";
import { usePermissao } from "../../hooks/usePermissao";
import { useEquipeFiltro } from "../../hooks/useEquipeFiltro";
import { useTemPermissao } from "../../hooks/useTemPermissao";
import { cargoSemStatusNemExclusao, podeAjustarDataInstalacao, statusAntesDaInstalacao, statusMostraDataInstalacao } from "../../lib/inicio_por_cargo";
import { InadimplenciaComercial } from "./_components/InadimplenciaComercial";
import { LixeiraVendas } from "./_components/LixeiraVendas";
import { IntervaloDatas } from "../../components/IntervaloDatas";
import { criarSincronizador, ordenarPropostas, aplicarAlteracoes } from "./_lib/sincronia_propostas";
import { carregarTudoEmFatias } from "../../lib/carregar_em_fatias";
import { carregarTabelaPlanos, normalizarPlano, tipoPrecoDaForma, lerValorBR, formatarValorBR, type TabelaPlanos } from "../../lib/planos_tabela";
import { MOVEL_STATUS, MOVEL_TIPO, MOVEL_CHIP, MOVEL_ENVIADO, APARELHOS_ESIM, ROTULO_MOVEL, camposMovelVisiveis, linhasMovel, limparMovel, mascaraTelefoneMovel, APARELHO_OUTRO, faltaAparelhoOutro } from "../../lib/movel_combo";
import { UFS, NOME_UF, normalizarUF, conferirEmail, conferirNascimento, buscarEnderecoPorCep, mascaraCEP } from "../../lib/validacao_cliente";
import {
  STATUS_OPCOES,
  SECOES_LABEL,
  montarCamposUnificados,
  type CampoUnificado,
  type ConfigCampoPadrao,
  type CampoCustom,
} from "../../lib/campos_proposta_definicao";

// ═══════════════════════════════════════════════════════════════════════════
// 💰 VENDAS — UnitaSystem (single-tenant)
// ───────────────────────────────────────────────────────────────────────────
// Tabela mestra de propostas. Mantém o motor genérico do Wolf (colunas e
// modal lidos do Editor de Proposta), mas:
//   • Single-tenant: sem workspace_id em queries
//   • Cores: verde mantido só onde é semântica (R$, INSTALADA, ✓ Sim).
//     Identidade visual é AZUL UNITA
//   • Modo demo: gera 220 propostas mockadas se tabela vazia
//   • Real-time channel fixo "proposta_rt_unita"
//   • 🕘 Logs: grava em proposta_logs quem editou/excluiu cada venda
//     (rodar vendas_logs.sql) e mostra o histórico no modal de visualização
// ═══════════════════════════════════════════════════════════════════════════

type Proposta = {
  id: number; created_at: string; data_proposta: string; nome: string;
  cpf?: string; rg?: string; data_nascimento?: string; nome_mae?: string;
  email?: string; endereco?: string; cep?: string; cidade?: string; estado?: string;
  telefone1?: string; telefone2?: string; telefone3?: string;
  vencimento?: string; forma_pagamento?: string;
  vendedor: string; valor_plano: number; status_venda: string;
  operadora: string; plano: string;
  data_agendamento?: string; periodo_instalacao?: string;
  data_instalacao?: string; data_cancelamento?: string;
  dados_customizados?: Record<string, any>;
  equipe_id?: string | null;
  criado_por?: string | null;
  equipe_id_criador?: number | string | null;
  pdv_id?: number | string | null;
  equipe_comercial_id?: number | string | null;
  fila_operacional_id?: number | string | null;
  updated_at?: string | null;
  atualizado_por?: string | null;
};
type Usuario = { email: string; nome: string; ativo?: boolean | null; equipe_id?: string | null; fila_id?: number | string | null; equipes_acesso?: number[] | null; filas_acesso?: number[] | null; };
type ChamadoSuporte = { id: number; proposta_id: number; observacoes?: string | null; solucao?: string | null; pendencia?: string | null; status: string; criado_por?: string | null; created_at: string };

const SUPORTE_STATUS_META: Record<string, { label: string; cor: string; bg: string; border: string }> = {
  ativo: { label: "Suporte ativo", cor: "#d97706", bg: "#fffbeb", border: "#fbbf24" },
  pendente: { label: "Suporte pendente", cor: "#7c3aed", bg: "#f5f3ff", border: "#c4b5fd" },
  finalizado: { label: "Suporte finalizado", cor: "#16a34a", bg: "#f0fdf4", border: "#86efac" },
  sem: { label: "Sem suporte", cor: "#9ca3af", bg: "#f9fafb", border: "#e5e7eb" },
};

const classificarSuporte = (status?: string | null): keyof typeof SUPORTE_STATUS_META => {
  const s = String(status || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toUpperCase();
  if (!s) return "sem";
  if (s === "RESOLVIDO" || s === "FINALIZADO" || s === "FECHADO") return "finalizado";
  if (s === "PENDENTE") return "pendente";
  return "ativo";
};

const DESCONTO_META: Record<"todos" | "ativo" | "sem", { label: string; cor: string; bg: string; border: string }> = {
  todos: { label: "Desconto: Todos", cor: "#2563eb", bg: "#eff6ff", border: "#bfdbfe" },
  ativo: { label: "Desconto ativo", cor: "#16a34a", bg: "#f0fdf4", border: "#86efac" },
  sem: { label: "Sem desconto", cor: "#64748b", bg: "#f8fafc", border: "#cbd5e1" },
};

const textoNormalizado = (v: any): string =>
  String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toUpperCase();

const valorAtivoLike = (v: any): boolean => {
  if (v === true) return true;
  if (v === false || v === null || v === undefined) return false;
  if (typeof v === "number") return v > 0;
  const s = textoNormalizado(v);
  if (!s) return false;
  if (["NAO", "N", "NO", "FALSE", "FALSO", "0", "SEM", "SEM DESCONTO", "INATIVO"].includes(s)) return false;
  if (["SIM", "S", "YES", "TRUE", "VERDADEIRO", "1", "ATIVO", "COM DESCONTO"].includes(s)) return true;
  const numero = Number(s.replace(/[^\d,.-]/g, "").replace(/\./g, "").replace(",", "."));
  if (!Number.isNaN(numero) && numero > 0) return true;
  return /DESCONTO|BONIFICACAO|PROMO|PROMOCIONAL/.test(s);
};

// 🎨 Cor + emoji de cada status — casa pelo nome exato (sem acento) e cai em
//    palavras-chave pra status novos criados no Editor de Proposta
const STATUS_VENDA_META: Record<string, { cor: string; emoji: string }> = {
  "PENDENTE":               { cor: "#f59e0b", emoji: "⏳" },
  "AGUARDANDO AUDITORIA":   { cor: "#3b82f6", emoji: "🔍" },
  "AUDITADA":               { cor: "#0d9488", emoji: "📋" },
  "AGUARDANDO BIOMETRIA":   { cor: "#a855f7", emoji: "🪪" },
  "AGUARDANDO INSTALACAO":  { cor: "#0ea5e9", emoji: "🔧" },
  "GERADA":                 { cor: "#8b5cf6", emoji: "📄" },
  "INSTALADA":              { cor: "#16a34a", emoji: "✅" },
  "CANCELADA":              { cor: "#dc2626", emoji: "❌" },
  "CANCELADA INTERNAMENTE": { cor: "#dc2626", emoji: "❌" },
  "CANCELADA EXTERNAMENTE": { cor: "#dc2626", emoji: "❌" },
  "REPROVADA":              { cor: "#ef4444", emoji: "⛔" },
  "CHURN":                  { cor: "#b91c1c", emoji: "📉" },
  "CHURN VOLUNTARIO":       { cor: "#b91c1c", emoji: "📉" },
  "CHURN INVOLUNTARIO":     { cor: "#b91c1c", emoji: "📉" },
  "FRAUDE INST":            { cor: "#7f1d1d", emoji: "🚨" },
  "FR PREVENCAO":           { cor: "#7f1d1d", emoji: "🚨" },
};
const statusMeta = (s: any): { cor: string; emoji: string } => {
  const t = String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toUpperCase();
  if (STATUS_VENDA_META[t]) return STATUS_VENDA_META[t];
  if (/CANCELAD|CHURN|FRAUDE|FR PREV/.test(t)) return { cor: "#dc2626", emoji: "❌" };
  if (/REPROVAD/.test(t)) return { cor: "#ef4444", emoji: "⛔" };
  if (/INSTALADA/.test(t)) return { cor: "#16a34a", emoji: "✅" };
  if (/BIOMETRIA/.test(t)) return { cor: "#a855f7", emoji: "🪪" };
  if (/AGUARDANDO AUDITORIA/.test(t)) return { cor: "#3b82f6", emoji: "🔍" };
  if (/AUDIT/.test(t)) return { cor: "#0d9488", emoji: "📋" };
  if (/AGUARDANDO/.test(t)) return { cor: "#0ea5e9", emoji: "⏳" };
  if (/PENDENTE/.test(t)) return { cor: "#f59e0b", emoji: "⏳" };
  return { cor: "#6b7280", emoji: "🔘" };
};

// ═══ MOCK DATA pra modo demo ═══
const VENDEDORES_MOCK: Usuario[] = [
  { email: "ana.silva@grupounita.com.br", nome: "Ana Silva" },
  { email: "roberto.almeida@grupounita.com.br", nome: "Roberto Almeida" },
  { email: "carla.santos@grupounita.com.br", nome: "Carla Santos" },
  { email: "joao.pereira@grupounita.com.br", nome: "João Pereira" },
  { email: "mariana.costa@grupounita.com.br", nome: "Mariana Costa" },
];
const OPERADORAS_MOCK = ["Vivo", "Claro", "Tim", "Oi", "Sercomtel"];
const PLANOS_MOCK = ["100MB Fibra", "200MB Fibra", "500MB Fibra", "1GB Fibra", "Empresarial 2GB"];
const STATUS_MOCK = ["INSTALADA", "INSTALADA", "INSTALADA", "INSTALADA", "GERADA", "GERADA", "PENDENTE", "AGUARDANDO AUDITORIA", "CANCELADA"];
const CIDADES_MOCK = ["Goiânia", "Anápolis", "Aparecida de Goiânia", "Senador Canedo", "Trindade"];
const ESTADOS_MOCK = ["GO", "GO", "GO", "GO", "GO"];

function gerarMockData(): Proposta[] {
  const propostas: Proposta[] = [];
  const agora = new Date();
  for (let i = 0; i < 220; i++) {
    const diasAtras = Math.floor(Math.random() * 120);
    const data = new Date(agora);
    data.setDate(data.getDate() - diasAtras);
    data.setHours(8 + Math.floor(Math.random() * 12), Math.floor(Math.random() * 60));
    const statusEscolhido = STATUS_MOCK[Math.floor(Math.random() * STATUS_MOCK.length)];
    const cidIdx = Math.floor(Math.random() * CIDADES_MOCK.length);
    propostas.push({
      id: i + 1,
      created_at: data.toISOString(),
      data_proposta: data.toISOString().slice(0, 10),
      nome: `Cliente ${String(i + 1).padStart(3, "0")}`,
      cpf: `${String(Math.floor(Math.random() * 900) + 100)}.${String(Math.floor(Math.random() * 900) + 100)}.${String(Math.floor(Math.random() * 900) + 100)}-${String(Math.floor(Math.random() * 90) + 10)}`,
      email: `cliente${i + 1}@email.com`,
      telefone1: `(62) 9${String(Math.floor(Math.random() * 9000) + 1000).slice(0,4)}-${String(Math.floor(Math.random() * 9000) + 1000)}`,
      cidade: CIDADES_MOCK[cidIdx],
      estado: ESTADOS_MOCK[cidIdx],
      vendedor: VENDEDORES_MOCK[Math.floor(Math.random() * VENDEDORES_MOCK.length)].email,
      valor_plano: 80 + Math.floor(Math.random() * 320),
      status_venda: statusEscolhido,
      operadora: OPERADORAS_MOCK[Math.floor(Math.random() * OPERADORAS_MOCK.length)],
      plano: PLANOS_MOCK[Math.floor(Math.random() * PLANOS_MOCK.length)],
      vencimento: String([5, 10, 15, 20, 25][Math.floor(Math.random() * 5)]),
      dados_customizados: {},
    });
  }
  return propostas.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
}

function camposMockTelecom(): CampoUnificado[] {
  return [
    { slug: "nome", label: "Nome", tipo: "texto", origem: "fixo", visivel: true, ordem: 1, opcoes: null, obrigatorio: true, larguraTotal: false } as any,
    { slug: "cpf", label: "CPF", tipo: "texto", origem: "fixo", visivel: true, ordem: 2, opcoes: null, obrigatorio: false } as any,
    { slug: "email", label: "E-mail", tipo: "email", origem: "fixo", visivel: true, ordem: 3, opcoes: null, obrigatorio: false } as any,
    { slug: "telefone1", label: "Telefone Principal", tipo: "telefone", origem: "fixo", visivel: true, ordem: 4, opcoes: null, obrigatorio: false } as any,
    { slug: "cidade", label: "Cidade", tipo: "texto", origem: "fixo", visivel: true, ordem: 5, opcoes: null, obrigatorio: false } as any,
    { slug: "estado", label: "Estado", tipo: "texto", origem: "fixo", visivel: true, ordem: 6, opcoes: null, obrigatorio: false } as any,
    { slug: "vendedor", label: "Vendedor", tipo: "vendedor", origem: "fixo", visivel: true, ordem: 7, opcoes: null, obrigatorio: true } as any,
    { slug: "operadora", label: "Operadora", tipo: "dropdown", origem: "fixo", visivel: true, ordem: 8, opcoes: OPERADORAS_MOCK, obrigatorio: false } as any,
    { slug: "plano", label: "Plano", tipo: "dropdown", origem: "fixo", visivel: true, ordem: 9, opcoes: PLANOS_MOCK, obrigatorio: false } as any,
    { slug: "valor_plano", label: "Valor", tipo: "moeda", origem: "fixo", visivel: true, ordem: 10, opcoes: null, obrigatorio: true } as any,
    { slug: "vencimento", label: "Vencimento", tipo: "dropdown", origem: "fixo", visivel: true, ordem: 11, opcoes: ["5", "10", "15", "20", "25"], obrigatorio: false } as any,
    { slug: "status_venda", label: "Status da Venda", tipo: "dropdown", origem: "fixo", visivel: true, ordem: 12, opcoes: ["GERADA", "AGUARDANDO AUDITORIA", "PENDENTE", "INSTALADA", "CANCELADA"], obrigatorio: true } as any,
    { slug: "data_proposta", label: "Data da venda", tipo: "data", origem: "fixo", visivel: true, ordem: 13, opcoes: null, obrigatorio: false } as any,
  ];
}

type AnexoMeta = { url: string; nome: string; tipo: string; tamanho: number; enviado_em: string };

const formatarTamanhoArquivo = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
};

// 👁️ 19/11/2026: que tipo de visualização o arquivo aceita na própria tela (pelo tipo ou pela extensão)
type TipoVisual = "imagem" | "pdf" | "audio" | "video" | null;
const tipoVisualAnexo = (a: { tipo?: string; nome?: string; url?: string }): TipoVisual => {
  const t = String(a.tipo || "").toLowerCase();
  const ext = (String(a.nome || a.url || "").toLowerCase().split("?")[0].match(/\.([a-z0-9]+)$/) || [])[1] || "";
  if (t.startsWith("image/") || ["jpg", "jpeg", "png", "gif", "webp", "bmp", "heic"].includes(ext)) return "imagem";
  if (t.includes("pdf") || ext === "pdf") return "pdf";
  if (t.startsWith("audio/") || ["ogg", "oga", "opus", "mp3", "m4a", "wav", "aac", "amr"].includes(ext)) return "audio";
  if (t.startsWith("video/") || ["mp4", "webm", "mov", "3gp"].includes(ext)) return "video";
  return null;
};
/** Baixa de verdade (o link "download" não funciona em arquivo de outro domínio, ele abria em outra aba). */
const baixarAnexo = async (a: { url: string; nome: string }) => {
  try {
    const r = await fetch(a.url); if (!r.ok) throw new Error(String(r.status));
    const blob = await r.blob(); const u = URL.createObjectURL(blob);
    const link = document.createElement("a"); link.href = u; link.download = a.nome || "arquivo"; document.body.appendChild(link); link.click(); link.remove();
    window.setTimeout(() => URL.revokeObjectURL(u), 10_000);
  } catch { window.open(a.url, "_blank", "noopener"); }
};

const iconeArquivo = (tipo: string): string => {
  if (tipo?.startsWith("audio/")) return "🎵";
  if (tipo?.startsWith("video/")) return "🎬";
  if (tipo?.startsWith("image/")) return "🖼️";
  if (tipo?.includes("pdf")) return "📄";
  if (tipo?.includes("word") || tipo?.includes("document")) return "📝";
  if (tipo?.includes("sheet") || tipo?.includes("excel")) return "📊";
  return "📎";
};

// Data local YYYY-MM-DD (evita o desvio de fuso do toISOString)
// 📅 14/11/2026: data gravada → "dd/mm/aaaa" lendo SÓ o "AAAA-MM-DD" do começo.
//    Serve para colunas date ("2026-11-16") e timestamp ("2026-11-16T00:00:00+00:00", ex.: data de agendamento,
//    gravada à meia-noite UTC). Antes: new Date(valor + "T00:00:00") → "Invalid Date" nos timestamps.
// 🔎 14/11/2026: buscas por texto só valem a partir de 3 letras ou números (antes filtrava com 1 letra
//    e os funis de Nome/CPF mostravam uma lista para escolher). semAcentoBusca: compara sem acento/maiúscula.
const MIN_BUSCA = 3;
const tamanhoBusca = (v: any): number => String(v ?? "").replace(/[^0-9A-Za-zÀ-ÿ]/g, "").length;
const semAcentoBusca = (v: any): string => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
// Campos em que o funil é um campo de DIGITAR (os demais — status, plano, vendedor, equipe, UF… — continuam com lista)
const campoDeDigitar = (c: { slug: string; tipo: string }): boolean =>
  ["texto", "textarea", "email", "telefone"].includes(String(c.tipo)) && !["estado", "plano", "operadora"].includes(c.slug);
// ⛔ status de reprovação (aceita variações de caixa/acento)
// ⛔ motivo "Outros": qualquer motivo cujo nome começa com "Outro" pede o texto escrito pela pessoa
const ehMotivoOutros = (motivo: any): boolean => /^outros?\b/i.test(String(motivo ?? "").trim());
const ehReprovada = (status: any): boolean => /^REPROVAD[AO]$/.test(String(status ?? "").trim().toUpperCase());
const dataBR = (valor: any): string => {
  const m = String(valor ?? "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(valor ?? "");
};
const isoLocal = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// 🔤 Texto padrão do sistema: MAIÚSCULO, sem acento e sem ç ("José Gonçalves" → "JOSE GONCALVES")
const chaveStatusPlano = (valor: string) => String(valor || "").trim().replace(/\s+/g, " ").toLocaleUpperCase("pt-BR").replace(/GLOBO PLAY/g, "GLOBOPLAY").replace(/PARAMOUNT\+/g, "PARAMOUNT").replace(/ MEGAS/g, " MEGA").replace(/ MB/g, " MEGA").replace(/ GB/g, " GIGA").replace(/ COM /g, " ").replace(/\s*\+\s*/g, " ").replace(/\s*-\s*/g, "-").replace(/\s+/g, " ").trim();
const textoLimpo = (v: string): string =>
  v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();

// 🕘 Valor formatado pros chips do histórico (curto, sem estourar o card)
const fmtLogVal = (v: any): string => {
  if (v === null || v === undefined || v === "") return "—";
  // 📅 19/11/2026: data no formato brasileiro ("2026-11-22" ou "2026-11-22T00:00:00+00:00" → "22/11/2026")
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}(?:$|[T ])/.test(v)) return dataBR(v);
  let s = typeof v === "object" ? JSON.stringify(v) : String(v);
  if (s.length > 48) s = s.slice(0, 45) + "...";
  return s;
};


export default function Vendas() {
  const router = useRouter();
  const { isDono, perfil, permissoes, isSuperAdmin, loading: carregandoPermissao } = usePermissao();
  const permGrupo = useTemPermissao(); // 📅 15/11/2026: grupo (BKO/gestor) para a data de instalação
  const podeDataInstalacao = podeAjustarDataInstalacao(permGrupo.grupoNome, isSuperAdmin || isDono);
  // 🔒 vendedor e supervisor não editam (nem o status) nem excluem vendas já lançadas
  const bloqueadoPorCargo = cargoSemStatusNemExclusao(permGrupo.grupoNome, isSuperAdmin || isDono);
  const AVISO_SEM_EDICAO = "Vendedor e supervisor não podem editar a venda depois de lançada.";
  const [propostas, setPropostas] = useState<Proposta[]>([]);
  const propostasRef = useRef<Proposta[]>([]);
  const sincRef = useRef<ReturnType<typeof criarSincronizador<any>> | null>(null);
  const [loading, setLoading] = useState(true);
  const [modoDemo, setModoDemo] = useState(false);

  // 👥 Filtro por equipe (dropdown que aparece pro admin)
  const { equipeId, EquipeSelector, equipes, carregandoPermissao: carregandoPermissaoPdv } = useEquipeFiltro();

  const [busca, setBusca] = useState("");
  const [buscaDebounced, setBuscaDebounced] = useState("");
  const [filtroStatus, setFiltroStatus] = useState("todos");
  const [filtroSuporte, setFiltroSuporte] = useState<"todos" | "ativo" | "pendente" | "finalizado" | "sem">("todos");
  const [filtroDesconto, setFiltroDesconto] = useState<"todos" | "ativo" | "sem">("todos");
  // 🏷️ Opções do filtro de status = lista fixa (STATUS_OPCOES) + QUALQUER status
  //    que exista de fato nas propostas (ex: ANULADA, CTOP, RECOMPRA...). Sem isso,
  //    status reais que não estão na lista fixa não apareciam no filtro.
  const statusOpcoesFiltro = useMemo(() => {
    const set = new Set<string>();
    for (const s of (STATUS_OPCOES as string[])) { const v = String(s || "").trim(); if (v) set.add(v); }
    for (const p of propostas) { const v = String(p.status_venda || "").trim(); if (v) set.add(v); }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "pt-BR", { sensitivity: "base" }));
  }, [propostas]);
  // 📅 Padrao = HOJE. Toggles rapidos (Hoje / 7 / 30 / 90 dias / Personalizado) controlam o range.
  const [filtroDataInicio, setFiltroDataInicio] = useState(() => isoLocal(new Date()));
  const [filtroDataFim, setFiltroDataFim] = useState(() => isoLocal(new Date()));
  const [rangeRapido, setRangeRapido] = useState<"hoje" | "7d" | "mes" | "mes_ant" | "custom">("hoje");
  // ⚡ 12/11/2026 — carga em duas fases (ver init): data usada na fase 1 (= "Hoje" inicial do filtro),
  //    se a carga completa já entrou, total do banco para o cabeçalho na fase 1, e vendas
  //    salvas/excluídas pela tela durante a fase 1 (relidas quando a carga completa chega).
  const hojeDaCargaRef = useRef<string>(filtroDataInicio);
  const [cargaCompleta, setCargaCompleta] = useState(false);
  const cargaCompletaRef = useRef(false);
  const [totalContagem, setTotalContagem] = useState<number | null>(null);
  const tocadasNaFase1Ref = useRef<Set<number>>(new Set());
  // Promessa resolvida quando a carga completa entra (recargas pedidas na fase 1 esperam por ela)
  const cargaCompletaPromRef = useRef<{ p: Promise<void>; ok: () => void } | null>(null);
  if (!cargaCompletaPromRef.current) {
    let ok: () => void = () => {};
    const p = new Promise<void>(r => { ok = r; });
    cargaCompletaPromRef.current = { p, ok };
  }
  // 🕘 Filtro por data da ÚLTIMA MODIFICAÇÃO (updated_at; venda nunca editada vale o cadastro)
  const [filtroModif, setFiltroModif] = useState<"qualquer" | "hoje" | "7d" | "30d">("qualquer");
  const [propostaVisualizando, setPropostaVisualizando] = useState<Proposta | null>(null);
  const [verVaziosDetalhe, setVerVaziosDetalhe] = useState(false); // 👁️ detalhes: mostrar também os campos vazios
  // 🏠 14/11/2026: /crm/vendas?abrir=ID abre os detalhes da venda (links da tela de Início do vendedor)
  const abrirPeloLinkRef = useRef(false);
  useEffect(() => {
    if (abrirPeloLinkRef.current || propostas.length === 0) return;
    const id = new URLSearchParams(window.location.search).get("abrir");
    if (!id) { abrirPeloLinkRef.current = true; return; }
    const p = propostas.find(x => String(x.id) === id);
    if (p) { abrirPeloLinkRef.current = true; setPropostaVisualizando(p); }
  }, [propostas]);
  const [cepEdit, setCepEdit] = useState<{ status: "" | "buscando" | "nao_achou" | "erro"; endereco?: string }>({ status: "" });
  const [userEmail, setUserEmail] = useState<string>("");
  // 🛡️ Perfil de visibilidade do PRÓPRIO usuário logado, lido DIRETO da tabela
  //    usuarios (não depende do usuariosMap nem de flags derivadas). É o que
  //    blinda o recorte: equipe (PDV) e fila vêm daqui, sempre.
  const [meuPerfilVendas, setMeuPerfilVendas] = useState<{
    equipeId: number | null; filaId: number | null;
    equipesAcesso: number[]; filasAcesso: number[]; carregado: boolean;
  }>({ equipeId: null, filaId: null, equipesAcesso: [], filasAcesso: [], carregado: false });
  // 🎚️ Filtro de FILA escolhido no segundo seletor (quando um PDV está ativo)
  const [filaFiltro, setFilaFiltro] = useState<string>("");
  const [filaOperacionalFiltro, setFilaOperacionalFiltro] = useState<string>("");
  // 🏷️ Filas carregadas (id, nome, equipe_id) pra montar o seletor PDV→fila
  const [filasLista, setFilasLista] = useState<{ id: number; nome: string; equipe_id: number | null; ativo: boolean }[]>([]);
  const [filasOperacionaisLista, setFilasOperacionaisLista] = useState<{ id:number; nome:string; equipe_id:number; ativo:boolean }[]>([]);
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [filas, setFilas] = useState<{ id: any; nome: string }[]>([]);
  const [etiquetas, setEtiquetas] = useState<{ id: any; nome: string }[]>([]);
  const [chamadosSuporte, setChamadosSuporte] = useState<ChamadoSuporte[]>([]);
  const [suporteTabelaFalta, setSuporteTabelaFalta] = useState(false);
  // 🏷️ Equipes (PDV) carregadas direto da tabela — o `equipes` do useEquipeFiltro
  //    às vezes vem vazio/incompleto, então o nome do PDV não resolvia (mostrava 1/2/3)
  const [equipesLista, setEquipesLista] = useState<{ id: any; nome: string }[]>([]);

  const [camposUnificados, setCamposUnificados] = useState<CampoUnificado[]>([]);
  const [slugsNaLista, setSlugsNaLista] = useState<Set<string>>(new Set());

  // 🔎 Filtros dinâmicos por coluna (slug → valor)
  const [filtrosColuna, setFiltrosColuna] = useState<Record<string, string>>({});
  const [pagina, setPagina] = useState(1);

  // 🕘 Histórico de alterações da venda aberta no modal de visualização
  const [logsProposta, setLogsProposta] = useState<any[]>([]);
  const [carregandoLogs, setCarregandoLogs] = useState(false);
  const [logsTabelaFalta, setLogsTabelaFalta] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  // 🗑️ 14/11/2026: lixeira de vendas. lixeiraAtiva = o banco já guarda as excluídas (migração aplicada);
  //    podeVerLixeira = Administração Geral (conferido de novo pelo banco ao listar/restaurar).
  const [lixeiraAtiva, setLixeiraAtiva] = useState(false);
  const [podeVerLixeira, setPodeVerLixeira] = useState(false);
  const [showLixeira, setShowLixeira] = useState(false);
  // 🔽 balão de filtro da coluna (chave = origem-slug) e onde ele aparece na tela
  const [filtroAberto, setFiltroAberto] = useState<string | null>(null);
  const [filtrosCelularAbertos, setFiltrosCelularAbertos] = useState(false); // 📱 painel "Filtros" no celular
  // 🏷️ categoria Fibra/Combo para o filtro: a venda nova grava plano_categoria; as antigas usam a tabela de planos
  const [tabelaPlanosLista, setTabelaPlanosLista] = useState<TabelaPlanos | null>(null);
  useEffect(() => { carregarTabelaPlanos().then(setTabelaPlanosLista).catch(() => {}); }, []);
  // 20/11/2026: Fibra/Combo — a tabela de planos manda (igual aos detalhes); sem ela, a categoria gravada na venda
  const categoriaDaVenda = (p: Proposta): string => {
    const plano = String(p.dados_customizados?.plano_escolhido || p.plano || "").trim();
    return String((plano ? tabelaPlanosLista?.categoriaEm(plano, p.created_at) : "") || p.dados_customizados?.plano_categoria || "");
  };
  const [posFiltro, setPosFiltro] = useState<{ left: number; top: number }>({ left: 0, top: 0 });
  const LARGURA_BALAO_FILTRO = 260;
  const posicionarBalao = (botao: Element) => {
    const r = botao.getBoundingClientRect();
    const left = Math.max(8, Math.min(r.left - 8, document.documentElement.clientWidth - LARGURA_BALAO_FILTRO - 8));
    setPosFiltro({ left, top: r.bottom + 6 });
  };
  const abrirFiltroColuna = (chave: string, botao: Element) => {
    if (filtroAberto === chave) { setFiltroAberto(null); return; }
    posicionarBalao(botao); setFiltroAberto(chave);
  };
  useEffect(() => {
    if (!filtroAberto) return;
    const fora = (e: MouseEvent) => {
      const alvo = e.target as Element | null;
      if (alvo?.closest?.("[data-balao-filtro]") || alvo?.closest?.("[data-btn-filtro]")) return;
      setFiltroAberto(null);
    };
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") setFiltroAberto(null); };
    const reposicionar = () => { const b = document.querySelector(`[data-btn-filtro="${filtroAberto}"]`); if (b) posicionarBalao(b); else setFiltroAberto(null); };
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", tecla);
    window.addEventListener("scroll", reposicionar, true);
    window.addEventListener("resize", reposicionar);
    return () => {
      document.removeEventListener("mousedown", fora); document.removeEventListener("keydown", tecla);
      window.removeEventListener("scroll", reposicionar, true); window.removeEventListener("resize", reposicionar);
    };
  }, [filtroAberto]);
  // ⛔ 14/11/2026: motivos de reprovação (Configurações › Vendas). null = tabela ainda não existe no banco.
  const [motivosReprovacao, setMotivosReprovacao] = useState<string[] | null>(null);
  useEffect(() => {
    supabase.from("venda_motivos_reprovacao").select("nome").eq("ativo", true).order("ordem").order("id")
      .then(({ data, error }) => { if (!error) setMotivosReprovacao((data || []).map((m: any) => String(m.nome))); });
  }, []);
  useEffect(() => {
    let vivo = true;
    (async () => {
      const ativa = await supabase.rpc("lixeira_propostas_ativa");
      if (!vivo || ativa.error || ativa.data !== true) return;
      setLixeiraAtiva(true);
      const pode = await supabase.rpc("usuario_pode_gerenciar_lixeira");
      if (vivo && !pode.error) setPodeVerLixeira(pode.data === true);
    })();
    return () => { vivo = false; };
  }, []);
  const [exportCampos, setExportCampos] = useState<string[]>([]);
  const [exportando, setExportando] = useState(false);

  // Aplica um periodo rapido (define inicio/fim). "custom" libera os campos De/Ate.
  // Quando troca o PDV do topo, zera a fila escolhida (cada PDV tem suas filas)
  useEffect(() => { setFilaFiltro(""); }, [equipeId]);

  const aplicarRange = (r: "hoje" | "7d" | "mes" | "mes_ant" | "custom") => {
    setRangeRapido(r);
    if (r === "custom") return;
    const hoje = new Date();
    let ini: string;
    let fim: string;
    if (r === "hoje") {
      ini = fim = isoLocal(hoje);
    } else if (r === "7d") {
      const d = new Date(hoje);
      d.setDate(d.getDate() - 6);
      ini = isoLocal(d);
      fim = isoLocal(hoje);
    } else if (r === "mes") {
      // 1º dia do mês atual até hoje
      const primeiro = new Date(hoje.getFullYear(), hoje.getMonth(), 1);
      ini = isoLocal(primeiro);
      fim = isoLocal(hoje);
    } else { // mes_ant — 1º ao último dia do mês passado
      const primeiroAnt = new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1);
      const ultimoAnt = new Date(hoje.getFullYear(), hoje.getMonth(), 0); // dia 0 = último do mês anterior
      ini = isoLocal(primeiroAnt);
      fim = isoLocal(ultimoAnt);
    }
    setFiltroDataInicio(ini);
    setFiltroDataFim(fim);
  };

  // 📏 Refs pro scrollbar superior sincronizado com o de baixo
  const tableContainerRef = useRef<HTMLDivElement>(null);
  const topScrollerRef = useRef<HTMLDivElement>(null);
  const tableInnerRef = useRef<HTMLTableElement>(null);
  const [topInnerWidth, setTopInnerWidth] = useState(0);
  const sincronizando = useRef(false);

  // ⬆️⬇️ Botões flutuantes — mostra "topo" só quando rolou um pouco.
  // rAF + dedupe no limiar de 200px: evita re-render da tela a cada pixel rolado.
  const [scrollY, setScrollY] = useState(0);
  useEffect(() => {
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        const y = window.scrollY;
        setScrollY(prev => ((prev > 200) === (y > 200) ? prev : y));
        ticking = false;
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 768);
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);

  // 📏 Mede a tabela pra dimensionar o scrollbar superior e ver se transborda
  const [tabelaTransborda, setTabelaTransborda] = useState(false);
  useEffect(() => {
    const medir = () => {
      if (tableContainerRef.current && tableInnerRef.current) {
        const innerW = tableInnerRef.current.offsetWidth;
        const containerW = tableContainerRef.current.offsetWidth;
        setTopInnerWidth(innerW);
        setTabelaTransborda(innerW > containerW + 1);
      }
    };
    medir();
    const t = setTimeout(medir, 50);
    window.addEventListener("resize", medir);
    return () => { clearTimeout(t); window.removeEventListener("resize", medir); };
    // só re-mede quando o que muda a largura da tabela muda — não em todo render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, isMobile, camposUnificados, slugsNaLista]);

  // Modal edição
  const [showModal, setShowModal] = useState(false);
  const [propostaEditando, setPropostaEditando] = useState<Proposta | null>(null);
  // 🏢 Tipo de pessoa no modal de edição (CPF/CNPJ) — começa pelo que está salvo
  const [tipoEdit, setTipoEdit] = useState<"cpf" | "cnpj">("cpf");
  const [form, setForm] = useState<Record<string, any>>({});
  const [dadosCustomizadosEdit, setDadosCustomizadosEdit] = useState<Record<string, any>>({});
  const [uploadandoEdit, setUploadandoEdit] = useState<Record<string, boolean>>({});
  const [salvando, setSalvando] = useState(false);
  const [atualizando, setAtualizando] = useState(false);

  const chamadosSuportePorProposta = useMemo(() => {
    const m = new Map<number, ChamadoSuporte[]>();
    for (const c of chamadosSuporte) {
      const arr = m.get(c.proposta_id) || [];
      arr.push(c);
      m.set(c.proposta_id, arr);
    }
    for (const arr of m.values()) {
      arr.sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")));
    }
    return m;
  }, [chamadosSuporte]);

  const suporteCrmDaProposta = (p: Proposta): keyof typeof SUPORTE_STATUS_META => {
    const dc = p.dados_customizados || {};
    const bruto =
      (p as any).suporte_status ??
      (p as any).status_suporte ??
      (p as any).suporte ??
      dc.suporte_status ??
      dc.status_suporte ??
      dc.suporte ??
      dc.situacao_suporte;
    if (valorAtivoLike((p as any).suporte_ativo) || valorAtivoLike(dc.suporte_ativo) || valorAtivoLike(dc.tem_suporte)) return "ativo";
    return classificarSuporte(bruto);
  };

  const descontoDaProposta = (p: Proposta) => {
    const dc = p.dados_customizados || {};
    const candidatos = [
      (p as any).desconto,
      (p as any).desconto_ativo,
      (p as any).tem_desconto,
      (p as any).possui_desconto,
      dc.desconto,
      dc.desconto_ativo,
      dc.tem_desconto,
      dc.possui_desconto,
      dc.desconto_aplicado,
      dc.com_desconto,
      dc.valor_desconto,
    ];
    const bruto = candidatos.find(v => v !== null && v !== undefined && String(v).trim() !== "");
    const ativo = candidatos.some(valorAtivoLike);
    const meta = ativo ? DESCONTO_META.ativo : DESCONTO_META.sem;
    return { ativo, bruto, meta };
  };

  const suporteDaProposta = (p: Proposta) => {
    const chamados = chamadosSuportePorProposta.get(p.id) || [];
    const ultimo = chamados[0];
    const tipo = ultimo ? classificarSuporte(ultimo.status) : suporteCrmDaProposta(p);
    const meta = SUPORTE_STATUS_META[tipo];
    if (ultimo || tipo === "sem") return { chamados, ultimo, tipo, meta };
    const origemCrm: ChamadoSuporte = {
      id: 0,
      proposta_id: p.id,
      status: meta.label,
      observacoes: "Informado no CRM",
      solucao: null,
      pendencia: null,
      criado_por: p.atualizado_por || p.criado_por || null,
      created_at: p.updated_at || p.created_at,
    };
    return { chamados, ultimo: origemCrm, tipo, meta };
  };

  // 🔄 Recarrega os dados da tela sem precisar de F5
  const recarregarTudo = async () => {
    if (atualizando) return;
    setAtualizando(true);
    try {
      await recarregarPropostas();
      await Promise.all([fetchUsuarios(false), fetchListasAux(), fetchCamposUnificados(false), fetchChamadosSuporte()]);
    } finally {
      setAtualizando(false);
    }
  };

  // 📋 Copiar valor de campos de data no modal de edição (data nasce em input
  // type=date, que não deixa selecionar o texto — o botão resolve)
  const [copiadoSlug, setCopiadoSlug] = useState<string>("");
  const copiarValor = async (slug: string, txt: string) => {
    try {
      await navigator.clipboard.writeText(txt);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = txt;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    setCopiadoSlug(slug);
    setTimeout(() => setCopiadoSlug(s2 => (s2 === slug ? "" : s2)), 1500);
  };

  // 🔔 Notificações de NOVA PROPOSTA (toast no canto + bip)
  const [notifs, setNotifs] = useState<{ id: number; titulo: string; msg: string }[]>([]);
  const notifIdRef = useRef(0);

  // 🔊 O navegador bloqueia áudio criado sem gesto do usuário (autoplay policy).
  //    Destrava o AudioContext no PRIMEIRO clique/tecla e reaproveita ele nos bips.
  const audioCtxRef = useRef<AudioContext | null>(null);
  useEffect(() => {
    const destravar = () => {
      try {
        if (!audioCtxRef.current) {
          const AC = window.AudioContext || (window as any).webkitAudioContext;
          if (AC) audioCtxRef.current = new AC();
        }
        if (audioCtxRef.current && audioCtxRef.current.state === "suspended") {
          audioCtxRef.current.resume();
        }
      } catch { /* sem áudio */ }
    };
    window.addEventListener("pointerdown", destravar);
    window.addEventListener("keydown", destravar);
    return () => {
      window.removeEventListener("pointerdown", destravar);
      window.removeEventListener("keydown", destravar);
      try { audioCtxRef.current?.close(); } catch {}
    };
  }, []);

  const tocarBip = async () => {
    try {
      let ctx = audioCtxRef.current;
      if (!ctx) {
        const AC = window.AudioContext || (window as any).webkitAudioContext;
        if (!AC) return;
        ctx = new AC();
        audioCtxRef.current = ctx;
      }
      if (ctx.state === "suspended") await ctx.resume();
      if (ctx.state !== "running") return; // usuário ainda não interagiu com a página
      // dois tons rápidos (ding-ding), mais audível que um beep seco
      const agora = ctx.currentTime;
      [[880, 0], [1175, 0.16]].forEach(([freq, off]) => {
        const osc = ctx!.createOscillator();
        const gain = ctx!.createGain();
        osc.connect(gain); gain.connect(ctx!.destination);
        osc.type = "sine";
        osc.frequency.value = freq as number;
        const ini = agora + (off as number);
        gain.gain.setValueAtTime(0.0001, ini);
        gain.gain.exponentialRampToValueAtTime(0.22, ini + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, ini + 0.22);
        osc.start(ini); osc.stop(ini + 0.24);
      });
    } catch { /* sem áudio, segue o toast */ }
  };
  const notificarNovaProposta = (nova: any) => {
    const id = ++notifIdRef.current;
    const titulo = "🔔 Nova proposta no CRM!";
    const msg = `${nova?.nome || "Cliente"} · ${nomeVendedor(nova?.vendedor || "")}${nova?.valor_plano ? ` · R$ ${Number(nova.valor_plano).toFixed(2).replace(".", ",")}` : ""}`;
    setNotifs(prev => [...prev, { id, titulo, msg }]);
    setTimeout(() => setNotifs(prev => prev.filter(n => n.id !== id)), 8000);
    tocarBip();
    // notificação do navegador, só se o usuário já tiver dado permissão
    try {
      if (typeof Notification !== "undefined" && Notification.permission === "granted") {
        new Notification(titulo, { body: msg });
      }
    } catch { /* ignora */ }
  };

  // 🗑️ Excluir: só o VENDEDOR comum (que vê apenas as próprias vendas) NÃO pode.
  //    Supervisor também não (30/11/2026). Os demais seguem as permissões do grupo.
  const podeExcluir = !bloqueadoPorCargo && (isDono || isSuperAdmin || perfil === "Administrador"
    || !!permissoes?.vendas_todas || !!permissoes?.vendas_equipe
    || !!(permissoes as any)?.vendas_fila || !!permissoes?.usuarios_gerenciar);
  const podeEditarCamposCustom = isDono || perfil === "Administrador";
  // 💳 13/11/2026: preço do plano é fixo — só Administração Geral / dono / super admin altera o valor de uma venda
  const podeAlterarPrecoVenda = isDono || isSuperAdmin || perfil === "Administrador";
  const [tabelaPlanosEdit, setTabelaPlanosEdit] = useState<TabelaPlanos | null>(null);
  // 💳 16/11/2026 (bug: trocava Débito → Boleto e o valor do débito ficava):
  //   Trocou o plano ou a forma de pagamento na edição → o valor passa a ser o preço da tabela
  //   (o que valia quando a venda foi lançada; se naquela data o plano ainda não tinha preço, o 1º preço
  //   cadastrado depois — `precoParaVenda`). Vale para TODOS (antes só para quem não é admin; o admin
  //   continua podendo ajustar o valor depois).
  //   Sem preço cadastrado para o plano/forma → o campo de valor é liberado com aviso para conferir.
  //   Plano e forma iguais aos da venda: valor intocado.
  const [semPrecoTabelaEdit, setSemPrecoTabelaEdit] = useState(false);
  const planoEdit = String(dadosCustomizadosEdit["plano_escolhido"] || form.plano || "").trim();
  const formaEdit = String(form.forma_pagamento || "");
  // 📱 20/11/2026: plano combo (fibra + pós) → o card do plano ganha os dados da linha móvel.
  //    Categoria pela tabela de planos (acompanha se trocar o plano na edição); sem tabela, a gravada na venda.
  const categoriaEdit: string | null = (planoEdit && tabelaPlanosEdit ? tabelaPlanosEdit.categoriaEm(planoEdit, propostaEditando?.created_at) : null)
    || ((dadosCustomizadosEdit as any).plano_categoria as string) || null;
  const ehComboEdit = categoriaEdit === "combo";
  useEffect(() => {
    if (!showModal || !propostaEditando || !tabelaPlanosEdit) { setSemPrecoTabelaEdit(false); return; }
    const planoOriginal = String((propostaEditando.dados_customizados as any)?.plano_escolhido || propostaEditando.plano || "").trim();
    const mudouPlano = normalizarPlano(planoEdit) !== normalizarPlano(planoOriginal);
    const mudouForma = formaEdit !== String(propostaEditando.forma_pagamento || "");
    if (!mudouPlano && !mudouForma) {
      // voltou ao plano/forma originais: valor original
      setSemPrecoTabelaEdit(false);
      setForm(f => (String(f.valor_plano ?? "") === String(propostaEditando.valor_plano ?? "") ? f : { ...f, valor_plano: propostaEditando.valor_plano }));
      return;
    }
    const preco = tabelaPlanosEdit.precoParaVenda(planoEdit, formaEdit, propostaEditando.created_at);
    if (preco) {
      setSemPrecoTabelaEdit(false);
      setForm(f => (Number(f.valor_plano) === preco.valor ? f : { ...f, valor_plano: preco.valor }));
    } else {
      setSemPrecoTabelaEdit(!!tipoPrecoDaForma(formaEdit)); // DACC/boleto sem preço cadastrado → libera o campo
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showModal, propostaEditando?.id, tabelaPlanosEdit, planoEdit, formaEdit]);
  const podeVerTudo = isDono || perfil === "Administrador" || !!permissoes?.vendas_equipe;

  // 🔑 Recorte de visibilidade — REESCRITO À PROVA DE FALHA:
  //   A equipe (PDV) e a fila vêm de meuPerfilVendas, lido DIRETO do banco pro
  //   usuário logado — não de listas auxiliares que podem não conter o usuário.
  //
  //   • veTudo  → só quem tem vendas_todas (ou admin/dono/super de verdade).
  //   • veEquipe→ tem vendas_equipe E uma equipe (PDV) definida → vê só o PDV dele.
  //   • veFila  → tem vendas_fila E uma fila definida → vê só a fila dele (via vendedor).
  //   • senão   → vê só as próprias.
  const veTudo = isDono || isSuperAdmin || perfil === "Administrador" || !!permissoes?.vendas_todas;
  const veEquipe = !veTudo && !!permissoes?.vendas_equipe;
  const veFila = !veTudo && !!(permissoes as any)?.vendas_fila;
  // Map e-mail -> usuário (O(1)) — evita varrer a lista de usuários por linha (lento com 7,5k vendas)
  const usuariosMap = useMemo(() => {
    const m = new Map<string, Usuario>();
    for (const u of usuarios) if (u.email) m.set(u.email.toLowerCase(), u);
    return m;
  }, [usuarios]);
  // 🛡️ Tudo abaixo vem de meuPerfilVendas (banco direto), com fallback no
  //    usuariosMap só por segurança extra (se um dia o perfil não carregar).
  const meuRegistro = usuariosMap.get(userEmail.toLowerCase());
  const minhaEquipe: number | null =
    meuPerfilVendas.equipeId ?? (meuRegistro?.equipe_id != null ? Number(meuRegistro.equipe_id) : null);
  const minhaFila: number | null =
    meuPerfilVendas.filaId ?? (meuRegistro?.fila_id != null ? Number(meuRegistro.fila_id) : null);
  const minhasFilas: string[] = (() => {
    const arr = meuPerfilVendas.filasAcesso.length
      ? meuPerfilVendas.filasAcesso
      : (minhaFila != null ? [minhaFila] : []);
    return arr.map((x: any) => String(x));
  })();
  const minhasEquipesAcesso: number[] = meuPerfilVendas.equipesAcesso.length
    ? meuPerfilVendas.equipesAcesso
    : (minhaEquipe != null ? [minhaEquipe] : []);
  const regDoVendedor = (emailVend: string) => {
    const alvo = String(emailVend || "").trim().toLowerCase();
    if (!alvo) return undefined;
    const direto = usuariosMap.get(alvo);
    if (direto) return direto;
    return usuarios.find(u =>
      String(u.email || "").trim().toLowerCase() === alvo ||
      String(u.nome || "").trim().toLowerCase() === alvo
    );
  };

  const idsEquipeDaProposta = (p: Proposta): string[] => {
    const ids = new Set<string>();
    const add = (v: any) => {
      if (v !== null && v !== undefined && String(v).trim() !== "") ids.add(String(v).trim());
    };
    const dc = p.dados_customizados || {};
    add(p.pdv_id);
    add(p.equipe_id_criador);
    add(dc.pdv_id);
    add(p.equipe_id);
    add((p as any).equipe);
    add((p as any).pdv);
    add(dc.equipe_id);
    add(dc.equipe);
    add(dc.pdv);
    add(dc.equipe_vendedor);
    add(dc.pdv_vendedor);

    const vendedor = regDoVendedor(p.vendedor);
    add(vendedor?.equipe_id);
    for (const id of vendedor?.equipes_acesso || []) add(id);
    return Array.from(ids);
  };

  const idsFilaDaProposta = (p: Proposta): string[] => {
    const ids = new Set<string>();
    const add = (v: any) => {
      if (v !== null && v !== undefined && String(v).trim() !== "") ids.add(String(v).trim());
    };
    const dc = p.dados_customizados || {};
    add(p.equipe_comercial_id);
    add(dc.equipe_comercial_id);
    add((p as any).fila_id);
    add((p as any).fila);
    add(dc.fila_id);
    add(dc.fila);
    add(dc.fila_vendedor);

    const vendedor = regDoVendedor(p.vendedor);
    add(vendedor?.fila_id);
    for (const id of vendedor?.filas_acesso || []) add(id);
    return Array.from(ids);
  };

  const idsFilaOperacionalDaProposta = (p: Proposta): string[] => {
    const ids = new Set<string>();
    const add = (v:any) => { if (v !== null && v !== undefined && String(v).trim()) ids.add(String(v).trim()); };
    const dc=p.dados_customizados||{};
    add(p.fila_operacional_id); add(dc.fila_operacional_id); add(dc.fila_operacional);
    return Array.from(ids);
  };

  const vendaEhDoUsuarioLogado = (p: Proposta): boolean => {
    const email = userEmail.trim().toLowerCase();
    if (!email) return false;
    const vendedor = String(p.vendedor || "").trim().toLowerCase();
    const criador = String(p.criado_por || "").trim().toLowerCase();
    if (vendedor === email || criador === email) return true;
    const meuNome = String(meuRegistro?.nome || "").trim().toLowerCase();
    if (meuNome && vendedor === meuNome) return true;
    return false;
  };

  const vendaPertenceMinhaEquipe = (p: Proposta): boolean => {
    const permitidas = minhasEquipesAcesso.length ? minhasEquipesAcesso.map((x: any) => String(x)) : [];
    if (minhaEquipe != null && !permitidas.includes(String(minhaEquipe))) permitidas.push(String(minhaEquipe));
    if (permitidas.length === 0) return false;
    const idsVenda = idsEquipeDaProposta(p);
    return idsVenda.some(id => permitidas.includes(String(id)));
  };

  const vendaPertenceMinhaFila = (p: Proposta): boolean => {
    if (minhasFilas.length === 0) return false;
    const idsVenda = idsFilaDaProposta(p);
    return idsVenda.some(id => minhasFilas.includes(String(id)));
  };

  // 🎨 ESTILOS
  const inputStyle = {
    width: "100%", background: "#ffffff", border: "1px solid #e5e7eb", borderRadius: 10,
    padding: "9px 12px", color: "#1f2937", fontSize: 13, boxSizing: "border-box" as const,
    outline: "none", transition: "border-color 0.15s, box-shadow 0.15s",
  };
  const cardStyle = {
    background: "#ffffff",
    borderRadius: 14,
    border: "1px solid #e5e7eb",
    boxShadow: "0 1px 3px rgba(0,0,0,0.06), 0 1px 2px rgba(0,0,0,0.04)",
  };

  const nomeVendedor = (v: string): string => {
    if (!v) return "—";
    const u = usuariosMap.get((v || "").toLowerCase());
    return u?.nome || v;
  };
  // 📶 14/11/2026: nome do plano mais curto SÓ NA EXIBIÇÃO da lista: "1 GIGA" → "1GB", "600 MEGA" → "600MB".
  //    O nome gravado na venda e no catálogo não muda (é ele que liga a venda à tabela de comissão/preço).
  const planoCurto = (nome: string): string => String(nome ?? "")
    .replace(/\s*R\$\s*\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?/gi, "")   // o valor já aparece embaixo do plano
    .replace(/(\d+(?:[.,]\d+)?)\s*(?:MEGAS?|MB)\b/gi, "$1MB")
    .replace(/(\d+(?:[.,]\d+)?)\s*(?:GIGAS?|GB)\b/gi, "$1GB")
    .replace(/\bMEGAS?\b/gi, "MB")
    .replace(/\bGIGAS?\b/gi, "GB")
    .replace(/\s+/g, " ").replace(/[\s+\-]+$/, "").trim();
  // 💳 forma de pagamento curta para a lista: "Débito Automático" → DACC; "Boleto"/"Boleto Bancário" → Boleto.
  const formaCurta = (forma: string | null | undefined): string => {
    const t = tipoPrecoDaForma(forma);
    return t === "dacc" ? "DACC" : t === "boleto" ? "Boleto" : String(forma || "").trim();
  };
  // 👤 14/11/2026: na lista, só o 1º e o 2º nome, pulando preposições ("Maria de Souza Lima" → "Maria Souza").
  //    E-mail (vendedor sem cadastro) fica como está. O nome completo aparece ao passar o mouse.
  const PREPOSICOES_NOME = new Set(["de", "da", "do", "das", "dos", "e", "d", "del", "della", "di", "du", "van", "von"]);
  const nomeCurtoVendedor = (v: string): string => {
    const completo = nomeVendedor(v);
    if (!completo || completo === "—" || completo.includes("@")) return completo;
    const uteis = completo.trim().split(/\s+/).filter(p => !PREPOSICOES_NOME.has(p.toLowerCase().replace(/[’'.]/g, "")));
    return uteis.slice(0, 2).join(" ") || completo;
  };

  // Resolve id -> nome usando uma lista { id, nome } (cai pro próprio valor se não achar)
  const nomePorId = (lista: { id: any; nome: string }[], id: any): string => {
    const item = (lista || []).find(x => String(x.id) === String(id));
    return item?.nome || String(id);
  };

  // 🕘 Slug → label legível pros chips do histórico (usa o Editor de Proposta)
  const labelCampoLog = (slug: string): string => {
    if (slug === "motivo_reprovacao") return "Motivo da reprovação";
    if (slug === "motivo_reprovacao_detalhe") return "Motivo da reprovação (escrito)";
    const c = camposUnificados.find(x => x.slug === slug);
    return c?.label || slug;
  };

  // 🏢 Rótulos amigáveis dos campos extras de CNPJ/sócio (ficam só em dados_customizados,
  //    não existem no Editor de Proposta — então o modal precisa conhecê-los na mão)
  const LABELS_CNPJ: Record<string, string> = {
    cnpj_nome_fantasia: "Nome Fantasia",
    cnpj_inscricao_estadual: "Inscrição Estadual",
    socio_nome: "Nome do Sócio",
    socio_cpf: "CPF do Sócio",
    socio_rg: "RG do Sócio",
    socio_nascimento: "Data de Nascimento do Sócio",
    socio_nome_mae: "Nome da Mãe do Sócio",
  };
  // venda é CNPJ? (pelo tipo_pessoa salvo, ou pelo documento ter mais de 11 dígitos)
  const propostaEhCnpj = (p?: Proposta | null): boolean => {
    if (!p) return false;
    const tp = p.dados_customizados?.tipo_pessoa;
    if (tp === "cnpj") return true;
    if (tp === "cpf") return false;
    return String(p.cpf || "").replace(/\D/g, "").length > 11;
  };

  // ═══ Renderização dinâmica de cada célula da tabela ═══
  const renderCelulaTabela = (c: CampoUnificado, v: Proposta): ReactNode => {
    const raw = c.origem === "fixo"
      ? (v as any)[c.slug]
      : v.dados_customizados?.[c.slug];

    // Estilizações especiais por slug
    if (String(c.slug).toLowerCase().includes("desconto")) {
      const d = descontoDaProposta(v);
      const texto = d.ativo ? (d.bruto ? `✓ ${String(d.bruto)}` : "✓ Ativo") : "Sem desconto";
      return (
        <span style={{
          background: d.meta.bg, color: d.meta.cor, border: `1px solid ${d.meta.border}`,
          padding: "3px 9px", borderRadius: 10, fontSize: 10.5, fontWeight: 800, whiteSpace: "nowrap",
        }}>
          {texto}
        </span>
      );
    }
    if (c.slug === "status_venda") {
      if (!raw) return <span style={{ color: "#d1d5db" }}>—</span>;
      const m = statusMeta(raw);
      const selo = (
        <span style={{
          background: `${m.cor}15`, color: m.cor, border: `1px solid ${m.cor}40`,
          padding: "3px 10px", borderRadius: 10, fontSize: 10, fontWeight: 700, whiteSpace: "nowrap",
        }}>{m.emoji} {raw}</span>
      );
      // ⛔ 14/11/2026: motivo da reprovação embaixo do selo REPROVADA
      const motivoBase = ehReprovada(raw) ? String(v.dados_customizados?.motivo_reprovacao || "").trim() : "";
      const detalheOutros = ehMotivoOutros(motivoBase) ? String(v.dados_customizados?.motivo_reprovacao_detalhe || "").trim() : "";
      const motivo = detalheOutros ? `Outros: ${detalheOutros.charAt(0) + detalheOutros.slice(1).toLowerCase()}` : motivoBase;
      // 📅 agendamento (dia + período) embaixo do status. A data de instalação não aparece na lista
      //    (decisão do usuário em 14/11); só o filtro dela continua, empilhado nesta coluna.
      const juntasStatus = colunasJuntas.get("status_venda") || [];
      const temAgend = juntasStatus.some(j => j.col.slug === "data_agendamento");
      const agend = temAgend && v.data_agendamento ? dataBR(v.data_agendamento) : "";
      const periodo = agend ? String((v as any).periodo_instalacao || "").trim() : "";
      // ❌ 15/11/2026: data de cancelamento embaixo do selo (a coluna saiu da lista), só em venda cancelada
      const temCancel = juntasStatus.some(j => j.col.slug === "data_cancelamento");
      const cancelEm = temCancel && /CANCELADA/i.test(String(raw)) && v.data_cancelamento ? dataBR(v.data_cancelamento) : "";
      // alinhado à esquerda: o selo fica sempre no mesmo lugar, com ou sem as linhas de baixo
      return (
        <span style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", whiteSpace: "nowrap" }}>
          {selo}
          {motivo && <span data-motivo-reprovacao="1" title={`Motivo da reprovação: ${motivo}`} style={{ marginTop: 4, paddingLeft: 2, color: "#b91c1c", fontSize: 10.5, fontWeight: 700, maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis" }}>{motivo}</span>}
          {cancelEm && <span data-cancelamento="1" title="Data de cancelamento" style={{ marginTop: 4, paddingLeft: 2, color: "#b91c1c", fontSize: 10.5, fontWeight: 700 }}>❌ Cancelada em {cancelEm}</span>}
          {agend && <span data-agendamento="1" title="Data de agendamento" style={{ marginTop: 4, paddingLeft: 2, color: "#7c3aed", fontSize: 10.5, fontWeight: 700 }}>📅 {agend}{periodo ? ` · ${periodo}` : ""}</span>}
        </span>
      );
    }
    if (c.slug === "valor_plano") {
      return (
        <span style={{ color: "#16a34a", fontSize: 13, fontWeight: 800, letterSpacing: -0.2, whiteSpace: "nowrap" }}>
          R$ {Number(raw || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
        </span>
      );
    }
    if (c.slug === "vendedor") {
      // 👥 14/11/2026: a Equipe da venda aparece embaixo do vendedor (a coluna Equipe saiu da lista).
      const equipeVenda = colunaEquipeJunto ? v.dados_customizados?.[colunaEquipeJunto.slug] : null;
      const nomeEquipe = equipeVenda ? (colunaEquipeJunto!.tipo === "fila" ? nomePorId(filas, equipeVenda) : colunaEquipeJunto!.tipo === "equipe" ? nomePorId(equipesParaNome, equipeVenda) : String(equipeVenda)) : "";
      return (
        <span title={nomeVendedor(raw)} style={{ display: "block", whiteSpace: "nowrap" }}>
          <span style={{ color: "#374151", fontSize: 12, fontWeight: 600, display: "block" }}>{nomeCurtoVendedor(raw)}</span>
          {colunaEquipeJunto && <span data-equipe-vendedor="1" style={{ color: "#6b7280", fontSize: 10.5, fontWeight: 700, display: "block", marginTop: 1, textTransform: "uppercase", letterSpacing: 0.3 }}>{nomeEquipe || "—"}</span>}
        </span>
      );
    }
    if (c.slug === "os") {
      return <span style={{ color: "#4b5563", fontSize: 12, whiteSpace: "nowrap" }}>{raw == null || raw === "" ? "—" : String(raw)}</span>;
    }
    if (c.slug === "observacoes") {
      // 💬 14/11/2026: observação vira um ícone — o texto aparece ao passar o mouse; clicar abre os detalhes.
      const txt = String(raw ?? "").trim();
      if (!txt) return <span style={{ color: "#e5e7eb" }}>—</span>;
      return (
        <button type="button" data-obs-icone="1" title={txt} aria-label={`Observação: ${txt}`} onClick={() => setPropostaVisualizando(v)}
          style={{ background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 8, padding: "3px 8px", cursor: "pointer", fontSize: 13, lineHeight: 1 }}>💬</button>
      );
    }
    if (c.slug === "nome") {
      const juntas = colunasJuntas.get("nome") || [];
      const cpf = juntas.some(j => j.col.slug === "cpf") ? v.cpf : undefined;
      const uf = juntas.some(j => j.col.slug === "estado") ? (v as any).estado : undefined;
      const temInfra = juntas.some(j => j.col.slug === "infra");
      const infra = temInfra ? String(v.dados_customizados?.infra ?? "").trim() : "";
      // 💬 19/11/2026: observação (coluna saiu da lista) — ícone do lado do nome; texto no passar do mouse, clique abre os detalhes
      const obs = juntas.some(j => j.col.slug === "observacoes") ? String(v.dados_customizados?.observacoes ?? "").trim() : "";
      return (
        <span style={{ display: "block", whiteSpace: "nowrap" }}>
          <span style={{ color: "#1f2937", fontSize: 13, fontWeight: 700, display: "block" }}>
            {raw || <span style={{ color: "#d1d5db" }}>—</span>}
            {obs && (
              <button type="button" data-obs-icone="1" title={obs} aria-label={`Observação: ${obs}`} onClick={() => setPropostaVisualizando(v)}
                style={{ marginLeft: 6, background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 6, padding: "0 5px", cursor: "pointer", fontSize: 11, lineHeight: "16px", verticalAlign: "1px" }}>💬</button>
            )}
          </span>
          {juntas.length > 0 && (
            <span data-cpf-uf="1" style={{ display: "block", marginTop: 2, fontSize: 11.5, color: "#6b7280" }}>
              {juntas.some(j => j.col.slug === "cpf") && <span style={{ fontFamily: "monospace" }}>{cpf || "—"}</span>}
              {juntas.some(j => j.col.slug === "cpf") && juntas.some(j => j.col.slug === "estado") && <span style={{ color: "#d1d5db", margin: "0 6px" }}>|</span>}
              {juntas.some(j => j.col.slug === "estado") && <span style={{ fontWeight: 700, color: "#4b5563" }}>{uf || "—"}</span>}
              {temInfra && infra && <><span style={{ color: "#d1d5db", margin: "0 6px" }}>|</span><span data-infra="1" title="Infra" style={{ fontWeight: 700, color: "#0e7490" }}>{infra}</span></>}
            </span>
          )}
        </span>
      );
    }
    if ((c.slug === "plano_escolhido" || c.slug === "plano") && !colunasJuntas.has(c.slug) && raw != null && raw !== "") {
      return <span title={String(raw)} style={{ color: "#4b5563", fontSize: 12, whiteSpace: "nowrap" }}>{planoCurto(String(raw))}</span>;
    }
    if ((c.slug === "plano_escolhido" || c.slug === "plano") && colunasJuntas.has(c.slug)) {
      const valor = v.valor_plano;
      return (
        <span style={{ display: "block", whiteSpace: "nowrap" }}>
          <span title={raw == null ? "" : String(raw)} style={{ color: "#374151", fontSize: 12, fontWeight: 600, display: "block" }}>{raw == null || raw === "" ? "—" : planoCurto(String(raw))}</span>
          <span style={{ display: "block", marginTop: 1 }}>
            <span data-valor-plano="1" style={{ color: "#16a34a", fontSize: 12, fontWeight: 800 }}>
              {valor == null || (valor as any) === "" ? "—" : `R$ ${Number(valor || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
            </span>
            {v.forma_pagamento && <>
              <span style={{ color: "#d1d5db", margin: "0 6px" }}>|</span>
              <span data-forma-pagamento="1" title={String(v.forma_pagamento)} style={{ color: formaCurta(v.forma_pagamento) === "DACC" ? "#2563eb" : "#b45309", fontSize: 11, fontWeight: 800 }}>{formaCurta(v.forma_pagamento)}</span>
            </>}
          </span>
        </span>
      );
    }
    if (c.slug === "cpf") {
      return <span style={{ color: "#6b7280", fontSize: 12, fontFamily: "monospace" }}>{raw || <span style={{ color: "#d1d5db" }}>—</span>}</span>;
    }
    if (c.slug === "data_proposta") {
      // mostra a data + o HORÁRIO em que a venda foi cadastrada (created_at) —
      // desempata quando 2 vendedores sobem a mesma venda: vale quem subiu primeiro
      let dt = "—";
      try { if (raw) dt = dataBR(raw); } catch { dt = String(raw || "—"); }
      let hora = "";
      // 📅 14/11/2026: a hora é a do lançamento — só aparece quando a data é o próprio dia do lançamento
      //    (vendas importadas/antigas têm "lançamento" = dia da importação, então a hora não vale para elas).
      let horaCompleta = "";
      try {
        if (v.created_at && raw && isoLocal(new Date(v.created_at)) === String(raw).slice(0, 10)) {
          hora = new Date(v.created_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
          horaCompleta = new Date(v.created_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
        }
      } catch { hora = ""; }
      // 🕐 19/11/2026: hora na MESMA linha da data, como na linha da alteração ("19/11/2026 19:51"); segundos no passar do mouse
      return (
        <span data-data-venda="1" title={horaCompleta ? `Lançada em ${dt} às ${horaCompleta}` : undefined} style={{ whiteSpace: "nowrap", display: "block", fontSize: 12 }}>
          <span style={{ color: "#6b7280" }}>{dt}</span>
          {hora && <span style={{ color: "#2563eb", fontWeight: 700 }}> {hora}</span>}
        </span>
      );
    }

    if (raw === undefined || raw === null || raw === "") {
      return <span style={{ color: "#d1d5db" }}>—</span>;
    }

    if (c.tipo === "data") {
      try {
        const periodo = c.slug === "data_agendamento" ? String((v as any).periodo_instalacao || "").trim() : "";
        return <span style={{ color: "#6b7280", fontSize: 12, whiteSpace: "nowrap" }}>
          {dataBR(raw)}
          {periodo && <span data-periodo="1" style={{ display: "block", color: "#7c3aed", fontSize: 10.5, fontWeight: 700, marginTop: 1 }}>{periodo}</span>}
        </span>;
      } catch { return <span style={{ color: "#4b5563", fontSize: 12 }}>{String(raw)}</span>; }
    }
    if (c.tipo === "moeda") {
      return <span style={{ color: "#4b5563", fontSize: 12, whiteSpace: "nowrap" }}>
        R$ {Number(raw).toFixed(2).replace(".", ",")}
      </span>;
    }
    if (c.tipo === "checkbox") {
      return <span style={{ color: raw === true ? "#16a34a" : "#9ca3af", fontSize: 12, fontWeight: 600 }}>
        {raw === true ? "✓ Sim" : "Não"}
      </span>;
    }
    if (c.slug === "vencimento") {
      return <span style={{ color: "#4b5563", fontSize: 12 }}>Dia {String(raw)}</span>;
    }

    // 🔤 Campos de seleção mostram o NOME, não o id cru (ex.: PDV/equipe = "UNITA GYN")
    if ((c.tipo as string) === "arquivo") {
      const n = Array.isArray(raw) ? raw.length : 0;
      return <span style={{ color: n ? "#2563eb" : "#d1d5db", fontSize: 12, fontWeight: 600 }}>{n ? `📎 ${n}` : "—"}</span>;
    }
    if (c.tipo === "equipe") {
      return <span style={{ color: "#4b5563", fontSize: 12 }}>{nomePorId(equipesParaNome, raw)}</span>;
    }
    if (c.tipo === "fila") {
      return <span style={{ color: "#4b5563", fontSize: 12 }}>{nomePorId(filas, raw)}</span>;
    }
    if (c.tipo === "etiqueta") {
      return <span style={{ color: "#4b5563", fontSize: 12 }}>{nomePorId(etiquetas, raw)}</span>;
    }
    if (c.tipo === "usuario") {
      return <span style={{ color: "#4b5563", fontSize: 12 }}>{nomeVendedor(String(raw))}</span>;
    }

    return <span style={{ color: "#4b5563", fontSize: 12 }}>{String(raw)}</span>;
  };

  // 🕘 14/11/2026: linha da última alteração embaixo da Data da venda (as duas colunas viraram uma).
  //    Só aparece quando a venda foi mexida depois do lançamento.
  const linhaUltimaAlteracao = (v: Proposta): ReactNode => {
    if (!v.updated_at) return null;
    const up = new Date(v.updated_at), ca = v.created_at ? new Date(v.created_at) : null;
    if (Number.isNaN(up.getTime()) || (ca && Math.abs(up.getTime() - ca.getTime()) < 60_000)) return null;
    const mesmoAno = up.getFullYear() === new Date().getFullYear();
    const dt = up.toLocaleDateString("pt-BR", mesmoAno ? { day: "2-digit", month: "2-digit" } : { day: "2-digit", month: "2-digit", year: "2-digit" });
    const hora = up.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    return (
      <span data-ultima-alteracao="1" title={`Última alteração: ${up.toLocaleString("pt-BR")}${v.atualizado_por ? ` por ${nomeVendedor(v.atualizado_por)}` : ""}`}
        style={{ color: "#7c3aed", fontSize: 10.5, fontWeight: 700, display: "block", marginTop: 3, whiteSpace: "nowrap" }}>
        ✏️ {dt} {hora}{v.atualizado_por ? ` · ${nomeCurtoVendedor(v.atualizado_por)}` : ""}
      </span>
    );
  };

  // 🕘 Célula da coluna FIXA "Última alteração" (updated_at + quem mexeu;
  //    venda nunca editada mostra o cadastro) — só aparece sozinha quando a Data da venda não está na lista
  const renderUltimaAlteracao = (v: Proposta): ReactNode => {
    if (v.updated_at) {
      let dt = "—", hora = "";
      try {
        dt = new Date(v.updated_at).toLocaleDateString("pt-BR");
        hora = new Date(v.updated_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
      } catch { /* mostra o que der */ }
      return (
        <span style={{ whiteSpace: "nowrap" }}>
          <span style={{ color: "#1f2937", fontSize: 12, fontWeight: 700, display: "block" }}>{dt}</span>
          <span style={{ color: "#7c3aed", fontSize: 10.5, fontWeight: 700, display: "block", marginTop: 1 }}>
            ✏️ {hora}{v.atualizado_por ? ` · ${nomeCurtoVendedor(v.atualizado_por)}` : ""}
          </span>
        </span>
      );
    }
    let dt = "—", hora = "";
    try {
      if (v.created_at) {
        dt = new Date(v.created_at).toLocaleDateString("pt-BR");
        hora = new Date(v.created_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
      }
    } catch { /* mostra o que der */ }
    return (
      <span style={{ whiteSpace: "nowrap" }}>
        <span style={{ color: "#6b7280", fontSize: 12, display: "block" }}>{dt}</span>
        <span style={{ color: "#9ca3af", fontSize: 10.5, fontWeight: 600, display: "block", marginTop: 1 }}>📌 cadastro {hora}</span>
      </span>
    );
  };

  const renderSuporteTabela = (v: Proposta): ReactNode => {
    const info = suporteDaProposta(v);
    if (!info.ultimo) {
      return (
        <span style={{
          background: info.meta.bg, color: info.meta.cor, border: `1px solid ${info.meta.border}`,
          padding: "3px 9px", borderRadius: 10, fontSize: 10.5, fontWeight: 700, whiteSpace: "nowrap",
        }}>
          Sem suporte
        </span>
      );
    }
    return (
      <span style={{ whiteSpace: "nowrap" }}>
        <span style={{
          background: info.meta.bg, color: info.meta.cor, border: `1px solid ${info.meta.border}`,
          padding: "3px 9px", borderRadius: 10, fontSize: 10.5, fontWeight: 800, display: "inline-block",
        }}>
          {info.meta.label}
        </span>
        <span style={{ color: "#6b7280", fontSize: 10.5, fontWeight: 600, display: "block", marginTop: 2 }}>
          {info.ultimo.status} · {info.chamados.length > 0 ? `${info.chamados.length} chamado(s)` : "CRM"}
        </span>
      </span>
    );
  };

  // ═══ Filtro por coluna ═══
  const filtroInputStyle = {
    width: "100%",
    background: "#ffffff",
    border: "1px solid #e5e7eb",
    borderRadius: 6,
    padding: "4px 8px",
    color: "#1f2937",
    fontSize: 11,
    boxSizing: "border-box" as const,
    outline: "none",
    fontWeight: 500,
  };

  const setarFiltroColuna = (slug: string, valor: string) => {
    setFiltrosColuna(prev => {
      const novo = { ...prev };
      if (!valor) delete novo[slug];
      else novo[slug] = valor;
      return novo;
    });
  };

  const renderFiltroColuna = (c: CampoUnificado, rotuloTodos = "Todos"): ReactNode => {
    const val = filtrosColuna[c.slug] ?? "";

    if (c.tipo === "data") {
      const de = filtrosColuna[`${c.slug}__de`] ?? "";
      const ate = filtrosColuna[`${c.slug}__ate`] ?? "";
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 3 }} data-filtro-data={c.slug}>
          {rotuloTodos !== "Todos" && <span style={{ fontSize: 9.5, fontWeight: 800, color: "#64748b", textTransform: "uppercase", letterSpacing: 0.4, marginTop: 2 }}>{rotuloTodos}</span>}
          {/* 📅 14/11/2026: um calendário só para início e fim */}
          <IntervaloDatas de={de} ate={ate} larguraTotal ariaLabel={`Período de ${c.label}`}
            onChange={(a, b) => { setarFiltroColuna(`${c.slug}__de`, a); setarFiltroColuna(`${c.slug}__ate`, b); }} />
        </div>
      );
    }

    if (c.tipo === "checkbox") {
      return (
        <select className="u-select u-select--sm" value={val} onChange={e => setarFiltroColuna(c.slug, e.target.value)} style={filtroInputStyle}>
          <option value="">Todos</option>
          <option value="sim">Sim</option>
          <option value="nao">Não</option>
        </select>
      );
    }

    // 👤 VENDEDOR → SEMPRE dropdown, com a lista de vendedores CADASTRADOS
    //    (tabela usuarios), não os valores brutos/inconsistentes das vendas.
    //    O valor do filtro é o email do vendedor; o passaFiltrosColuna casa por
    //    email OU nome (porque a venda pode ter gravado qualquer um dos dois).
    if (c.slug === "vendedor" || c.tipo === "vendedor" || (c.tipo as string) === "usuario") {
      const vendedoresCadastrados = [...usuarios]
        .filter(u => u.email || u.nome)
        .sort((a, b) => (a.nome || a.email || "").localeCompare(b.nome || b.email || ""));
      return (
        <select className="u-select u-select--sm" value={val} onChange={e => setarFiltroColuna(c.slug, e.target.value)} style={filtroInputStyle} aria-label="Filtrar vendedor">
          <option value="">{rotuloTodos}</option>
          {vendedoresCadastrados.map(u => (
            <option key={u.email || u.nome} value={u.email || u.nome}>
              {u.nome || u.email}
            </option>
          ))}
        </select>
      );
    }

    // 🔎 14/11/2026: campos de texto (nome, CPF, OS, telefone, observações…) = DIGITAR, filtra a partir de 3
    if (campoDeDigitar(c)) {
      const curto = !!val && tamanhoBusca(val) < MIN_BUSCA;
      return (
        <div style={{ display: "grid", gap: 3 }}>
          {rotuloTodos !== "Todos" && <span style={{ fontSize: 9.5, fontWeight: 800, color: "#64748b", textTransform: "uppercase", letterSpacing: 0.4, marginTop: 2 }}>{rotuloTodos}</span>}
          <input data-filtro-texto={c.slug} aria-label={`Pesquisar ${c.label}`} placeholder={`Digite ${c.slug === "cpf" ? "o CPF" : c.slug.startsWith("telefone") ? "o telefone" : ""}…`.replace("Digite …", "Digite para pesquisar…")}
            value={val} onChange={e => setarFiltroColuna(c.slug, e.target.value)}
            style={{ ...filtroInputStyle, width: "100%", boxSizing: "border-box", borderColor: val && !curto ? "#93c5fd" : undefined, background: val && !curto ? "#eff6ff" : undefined }} />
          {curto && <small style={{ color: "#9ca3af", fontSize: 10.5, textTransform: "none", letterSpacing: 0, fontWeight: 500 }}>Digite pelo menos 3 letras ou números</small>}
        </div>
      );
    }

    // 🔄 Opções DINÂMICAS: vêm dos valores que existem de fato nas propostas (custom ou fixo).
    const distintos = opcoesPorColuna[c.slug] || [];
    if (distintos.length > 0 && distintos.length <= 150) {
      const rotulo = (op: string): string => {
        if (c.slug === "status_venda") return `${statusMeta(op).emoji} ${op}`;
        if (c.slug === "vendedor" || c.tipo === "vendedor" || (c.tipo as string) === "usuario") return nomeVendedor(op);
        if ((c.tipo as string) === "equipe") return nomePorId(equipesParaNome, op);
        if ((c.tipo as string) === "fila") return nomePorId(filas, op);
        if ((c.tipo as string) === "etiqueta") return nomePorId(etiquetas, op);
        if (c.slug === "vencimento") return `Dia ${op}`;
        if (c.slug === "plano_escolhido" || c.slug === "plano") return planoCurto(op);
        return op;
      };
      return (
        <select className="u-select u-select--sm" value={val} onChange={e => setarFiltroColuna(c.slug, e.target.value)} style={filtroInputStyle} aria-label={`Filtrar ${c.label}`}>
          <option value="">{rotuloTodos}</option>
          {distintos.map(op => <option key={op} value={op}>{rotulo(op)}</option>)}
        </select>
      );
    }

    // muitos valores distintos (nome, cpf, etc.) → busca por texto
    return <input placeholder={rotuloTodos === "Todos" ? "filtrar..." : `${rotuloTodos}...`} value={val} onChange={e => setarFiltroColuna(c.slug, e.target.value)} style={filtroInputStyle} />;
  };

  // Avalia UM filtro de coluna isolado (slug + valor) sobre uma proposta.
  //  Retorna true se passa. Usado tanto no filtro final quanto no facetado.
  const passaUmFiltroColuna = (p: Proposta, slug: string, valor: string): boolean => {
    if (!valor) return true;
    // 📅 Intervalo de data: chaves "slug__de" e "slug__ate"
    if (slug.endsWith("__de") || slug.endsWith("__ate")) {
      const ehDe = slug.endsWith("__de");
      const baseSlug = slug.replace(/__(de|ate)$/, "");
      let raw: any;
      if (baseSlug === "__ultima_alteracao") {
        const ts = p.updated_at || p.created_at;
        try { raw = ts ? isoLocal(new Date(ts)) : ""; } catch { raw = ""; }
      } else {
        const campo = camposUnificados.find(c => c.slug === baseSlug);
        if (!campo) return true;
        raw = campo.origem === "fixo" ? (p as any)[baseSlug] : p.dados_customizados?.[baseSlug];
      }
      const d = String(raw ?? "").slice(0, 10);
      if (!d) return false;
      if (ehDe && d < valor) return false;
      if (!ehDe && d > valor) return false;
      return true;
    }
    // 🕘 coluna fixa "Última alteração" (dia único)
    if (slug === "__ultima_alteracao") {
      const ts = p.updated_at || p.created_at;
      let d = "";
      try { if (ts) d = isoLocal(new Date(ts)); } catch { d = ""; }
      return d === valor;
    }
    if (slug === "__suporte") {
      return suporteDaProposta(p).tipo === valor;
    }
    // 🔽 14/11/2026 — filtros extras dos balões
    if (slug === "__categoria_plano") {
      const cat = categoriaDaVenda(p);
      return valor === "__sem" ? !cat : cat === valor;
    }
    // 📱 20/11/2026: linha móvel do combo (só vendas combo entram; "__sem" = combo sem a informação)
    if (slug === "__movel_status" || slug === "__movel_tipo" || slug === "__movel_chip") {
      if (categoriaDaVenda(p) !== "combo") return false;
      const campo = slug.slice(2), dcm = p.dados_customizados || {};
      const v = String(dcm[campo] ?? "").trim();
      // "Não informado" só conta onde o campo vale (ex.: Migração não tem chip)
      return valor === "__sem" ? (!v && camposMovelVisiveis(dcm).includes(campo)) : v === valor;
    }
    if (slug === "__forma_pagamento") {
      const t = tipoPrecoDaForma(p.forma_pagamento);
      return valor === "__sem" ? !t : t === valor;
    }
    if (slug === "__os_preenchida") {
      const tem = String(p.dados_customizados?.os ?? "").replace(/[^0-9A-Za-z]/g, "") !== "";
      return valor === "com" ? tem : !tem;
    }
    if (slug === "__obs_preenchida") {
      const tem = String(p.dados_customizados?.observacoes ?? "").trim() !== "";
      return valor === "com" ? tem : !tem;
    }
    if (slug === "__tipo_pessoa") {
      return (propostaEhCnpj(p) ? "cnpj" : "cpf") === valor;
    }
    if (slug === "__alterado_por") {
      const quem = String(p.atualizado_por || "").trim().toLowerCase();
      if (valor === "__nunca") return !p.updated_at || !quem;
      const u = usuarios.find(x => (x.email || "").toLowerCase() === valor.toLowerCase());
      return !!quem && (quem === valor.toLowerCase() || (!!u?.nome && quem === u.nome.toLowerCase()));
    }
    if (slug === "__situacao_vendedor") {
      const raw = String(p.vendedor || "").trim().toLowerCase();
      const u = raw ? (usuariosMap.get(raw) || usuarios.find(x => (x.nome || "").trim().toLowerCase() === raw)) : undefined;
      const sit = !u ? "sem_cadastro" : u.ativo === false ? "inativo" : "ativo";
      return sit === valor;
    }
    if (slug === "__motivo_reprovacao") {
      const mv = ehReprovada(p.status_venda) ? String(p.dados_customizados?.motivo_reprovacao || "").trim() : "";
      return valor === "__sem" ? ehReprovada(p.status_venda) && !mv : mv === valor;
    }
    const campo = camposUnificados.find(c => c.slug === slug);
    if (!campo) return true;
    const raw = campo.origem === "fixo" ? (p as any)[slug] : p.dados_customizados?.[slug];

    if (campo.tipo === "checkbox") {
      return !!raw === (valor === "sim");
    }
    // 👤 Vendedor: filtro guarda o EMAIL cadastrado, mas a venda pode ter gravado
    //    email OU nome. Casa pelos dois.
    if (campo.tipo === "vendedor" || slug === "vendedor") {
      const rawStr = String(raw ?? "").toLowerCase();
      const sel = String(valor).toLowerCase();
      if (rawStr === sel) return true;
      const uSel = usuarios.find(u => (u.email || "").toLowerCase() === sel || (u.nome || "").toLowerCase() === sel);
      const nomeSel = (uSel?.nome || "").toLowerCase();
      const emailSel = (uSel?.email || "").toLowerCase();
      return !!(rawStr && (rawStr === nomeSel || rawStr === emailSel));
    }
    if (campo.tipo === "dropdown" || campo.tipo === "data") {
      return String(raw ?? "") === valor;
    }
    if (campoDeDigitar(campo)) {
      if (tamanhoBusca(valor) < MIN_BUSCA) return true; // ainda digitando: não filtra
      const dig = valor.replace(/\D/g, "");
      if (dig.length >= MIN_BUSCA && dig.length === valor.replace(/[\s.\-/()]/g, "").length) return String(raw ?? "").replace(/\D/g, "").includes(dig);
      return semAcentoBusca(raw).includes(semAcentoBusca(valor.trim()));
    }
    return String(raw ?? "").toLowerCase().includes(valor.toLowerCase());
  };

  const passaFiltrosColuna = (p: Proposta): boolean => {
    for (const [slug, valor] of Object.entries(filtrosColuna)) {
      if (!valor) continue;
      if (!passaUmFiltroColuna(p, slug, valor)) return false;
    }
    return true;
  };

  // ═══ FETCH (single-tenant — sem workspace_id) ═══
  // 🔄 12/11/2026: a lista fica também num ref, para o sincronizador incremental
  //    (realtime) sempre ler a versão mais recente, sem esperar o React re-renderizar.
  const definirPropostas = (lista: Proposta[]) => {
    propostasRef.current = lista;
    setPropostas(lista);
    // 🧪 Só em desenvolvimento (next dev): expõe id + updated_at da lista para os testes
    //    automáticos compararem a tela com o banco. Removido do build de produção.
    if (process.env.NODE_ENV !== "production" && typeof window !== "undefined") {
      (window as any).__vendasResumo = () => propostasRef.current.map((p: any) => ({ id: p.id, updated_at: p.updated_at }));
    }
  };

  // Busca TODAS as vendas e devolve já ordenadas. Lança erro se falhar (sem modo demo):
  // usada pelo sincronizador, que nunca troca a lista real por dados de demonstração.
  const buscarTodasPropostas = async (): Promise<Proposta[]> => {
    const linhas = await buscarTodasPropostasBruto();
    return ordenarPropostas(linhas as any) as any;
  };

  const fetchPropostas = async (): Promise<boolean> => {
    let lista: any[] = [];
    try {
      lista = await buscarTodasPropostasBruto();
    } catch {
      lista = [];
    }
    // ⚠️ SEM dedupe nenhum: a tela mostra EXATAMENTE as linhas que o banco devolver.
    //    Venda lançada 3x = 3 linhas na tela. Só ordena pra exibição (recente primeiro).
    lista = ordenarPropostas(lista as any);
    let usouMock = false;
    if (lista.length === 0) {
      usouMock = true;
      lista = gerarMockData();
    }
    definirPropostas(lista);
    return usouMock;
  };

  // ⚡ FASE 1: só as vendas que o filtro "Hoje" pode mostrar — mesma regra do filtro da tela:
  //    data_proposta = hoje  OU  created_at dentro do dia de hoje no fuso do navegador.
  //    (data_proposta é do tipo date no banco; o dia local vira o intervalo [00:00, 24:00) em UTC.)
  //    Pagina por keyset (id decrescente) caso um dia passe de 1000 vendas. Lança erro se falhar.
  const buscarPropostasDeHoje = async (hoje: string): Promise<any[]> => {
    const [a, m, d] = hoje.split("-").map(Number);
    const ini = new Date(a, m - 1, d, 0, 0, 0, 0).toISOString();
    const fim = new Date(a, m - 1, d + 1, 0, 0, 0, 0).toISOString();
    let linhas: any[] = [];
    let ultimoId: number | null = null;
    for (let i = 0; i < 60; i++) {
      let q = supabase.from("proposta").select("*")
        .or(`data_proposta.eq.${hoje},and(created_at.gte."${ini}",created_at.lt."${fim}")`)
        .order("id", { ascending: false }).limit(1000);
      if (ultimoId != null) q = q.lt("id", ultimoId);
      const { data, error } = await q;
      if (error) throw error;
      const pag = (data || []) as any[];
      linhas = linhas.concat(pag);
      if (pag.length < 1000) break;
      ultimoId = pag[pag.length - 1].id;
    }
    return linhas;
  };
  const contarPropostas = async (): Promise<number | null> => {
    const { count, error } = await supabase.from("proposta").select("id", { count: "exact", head: true });
    if (error) throw error;
    return typeof count === "number" ? count : null;
  };
  // Roda na fila do sincronizador (se existir) — nada se cruza com realtime/salvar/excluir.
  const naFila = async (nome: string, tarefa: () => Promise<void>) => {
    const s = sincRef.current;
    if (s) await s.exclusivo(nome, tarefa); else await tarefa();
  };

  const buscarTodasPropostasBruto = async (): Promise<any[]> => {
    // 🔒 Paginação por KEYSET (id < último id da página anterior): imune a
    //    inserts/edições acontecendo DURANTE a busca — a paginação por range
    //    podia perder uma linha na borda da página quando entrava venda nova
    //    no meio do fetch (o realtime dispara fetch a cada mudança).
    // ⚡ 12/11/2026: as páginas eram buscadas UMA APÓS A OUTRA (~9s para 10 mil vendas).
    //    Agora o intervalo de ids [menor, maior] é dividido em fatias buscadas EM PARALELO.
    //    Cada fatia continua usando keyset dentro dela (id < último), então nenhuma linha
    //    se perde mesmo que uma fatia tenha mais de 1000 vendas, e o resultado é o mesmo conjunto
    //    de linhas que a busca sequencial trazia.
    const PAGE_SIZE = 1000;
    const MAX_PAGINAS = 60;      // teto de segurança (por fatia)
    const IDS_POR_FATIA = 800;   // largura de cada fatia em ids (~1 requisição por fatia)
    const PARALELO = 6;          // requisições simultâneas
    let lista: any[] = [];
    {
      const [rMin, rMax] = await Promise.all([
        supabase.from("proposta").select("id").order("id", { ascending: true }).limit(1),
        supabase.from("proposta").select("id").order("id", { ascending: false }).limit(1),
      ]);
      if (rMin.error) throw rMin.error;
      if (rMax.error) throw rMax.error;
      const menorId = Number(rMin.data?.[0]?.id);
      const maiorId = Number(rMax.data?.[0]?.id);
      if (Number.isFinite(menorId) && Number.isFinite(maiorId)) {
        // fatias [de, ate) cobrindo menorId..maiorId, da mais recente para a mais antiga
        const fatias: Array<[number, number]> = [];
        for (let ate = maiorId + 1; ate > menorId; ate -= IDS_POR_FATIA) {
          fatias.push([Math.max(menorId, ate - IDS_POR_FATIA), ate]);
        }
        const buscarFatia = async ([de, ate]: [number, number]) => {
          let linhas: any[] = [];
          let ultimoId: number | null = null;
          for (let i = 0; i < MAX_PAGINAS; i++) {
            let q = supabase.from("proposta").select("*")
              .gte("id", de).lt("id", ultimoId ?? ate)
              .order("id", { ascending: false })
              .limit(PAGE_SIZE);
            const { data, error } = await q;
            if (error) throw error;
            const pagina = data || [];
            linhas = linhas.concat(pagina);
            if (pagina.length < PAGE_SIZE) break;
            ultimoId = pagina[pagina.length - 1].id;
          }
          return linhas;
        };
        const resultados: any[][] = new Array(fatias.length);
        let proxima = 0;
        const trabalhador = async () => {
          while (proxima < fatias.length) {
            const idx = proxima++;
            resultados[idx] = await buscarFatia(fatias[idx]);
          }
        };
        await Promise.all(Array.from({ length: Math.min(PARALELO, fatias.length) }, trabalhador));
        lista = resultados.flat();
      }
    }
    return lista;
  };

  const fetchUsuarios = async (usouMock: boolean) => {
    let lista: Usuario[] = [];
    try {
      const { data: us } = await supabase.from("usuarios").select("email, nome, ativo, equipe_id, fila_id, equipes_acesso, filas_acesso");
      lista = (us || []) as Usuario[];
    } catch {
      // tabela não existe
    }
    if (lista.length === 0 && usouMock) {
      lista = VENDEDORES_MOCK;
    }
    setUsuarios(lista);
  };

  const fetchChamadosSuporte = async () => {
    try {
      const { data, error } = await supabase.from("suporte_chamados")
        .select("id, proposta_id, observacoes, solucao, pendencia, status, criado_por, created_at")
        .order("created_at", { ascending: false })
        .limit(20000);
      if (error) {
        setSuporteTabelaFalta((error as any)?.code === "PGRST205");
        setChamadosSuporte([]);
        return;
      }
      setSuporteTabelaFalta(false);
      setChamadosSuporte((data || []) as ChamadoSuporte[]);
    } catch {
      setSuporteTabelaFalta(true);
      setChamadosSuporte([]);
    }
  };

  // Listas auxiliares pra traduzir id -> nome nas colunas (PDV/equipe, fila, etiqueta)
  const fetchListasAux = async () => {
    try {
      const [rf, re, req] = await Promise.all([
        supabase.from("filas").select("id, nome"),
        supabase.from("etiquetas").select("id, nome"),
        supabase.from("equipes").select("id, nome"),
      ]);
      setFilas((rf.data as any) || []);
      setEtiquetas((re.data as any) || []);
      setEquipesLista((req.data as any) || []);
    } catch {
      /* tabelas podem não existir — segue sem tradução */
    }
  };

  // 🏷️ Lista de equipes pra resolver nome do PDV: usa a tabela; cai no hook se vazio
  const equipesParaNome = (equipesLista.length > 0 ? equipesLista : (equipes as any)) || [];

  const fetchCamposUnificados = async (usouMock: boolean) => {
    let configs: ConfigCampoPadrao[] = [];
    let customs: CampoCustom[] = [];
    let slugsListaSet = new Set<string>();
    let planosInativos = new Set<string>();
    try {
      const [respConfig, respCustom, respPlanos] = await Promise.all([
        supabase.from("proposta_campos_padrao_config").select("*"),
        supabase.from("proposta_campos_customizados").select("*").eq("ativo", true).order("ordem", { ascending: true }),
        supabase.from("proposta_planos_status").select("plano_chave,ativo"),
      ]);
      configs = (respConfig.data || []).map((c: any) => ({
        id: c.id, campo_slug: c.campo_slug, label_custom: c.label_custom,
        obrigatorio: c.obrigatorio, visivel: c.visivel, ordem: c.ordem,
        opcoes: Array.isArray(c.opcoes) ? c.opcoes : (typeof c.opcoes === "string" && c.opcoes ? JSON.parse(c.opcoes) : null),
        placeholder_custom: c.placeholder_custom,
      }));
      customs = (respCustom.data || []).map((c: any) => ({
        id: c.id, slug: c.slug, label: c.label, tipo: c.tipo,
        obrigatorio: c.obrigatorio, ordem: c.ordem,
        opcoes: Array.isArray(c.opcoes) ? c.opcoes : (typeof c.opcoes === "string" ? JSON.parse(c.opcoes) : []),
        placeholder: c.placeholder, ativo: c.ativo,
      }));
      planosInativos = new Set((respPlanos.data || []).filter((item: any) => item.ativo === false).map((item: any) => String(item.plano_chave || "")));

      for (const c of (respConfig.data || [])) {
        if (c.mostrar_na_lista) slugsListaSet.add(c.campo_slug);
      }
      for (const c of (respCustom.data || [])) {
        if (c.mostrar_na_lista) slugsListaSet.add(c.slug);
      }
    } catch {
      // tabelas não existem
    }
    setSlugsNaLista(slugsListaSet);

    // 13/11/2026: inativos também saem do catálogo real ("plano_escolhido"); o plano já gravado numa
    //    venda continua aparecendo na edição dela (marcado "inativo").
    let camposFinais = montarCamposUnificados(configs, customs).filter(c => c.visivel).map(c => ((c.origem === "fixo" && c.slug === "plano") || (c.origem === "custom" && c.slug === "plano_escolhido")) ? { ...c, opcoes: (c.opcoes || []).filter(opcao => !planosInativos.has(chaveStatusPlano(opcao))) } : c);
    if (camposFinais.length === 0 && usouMock) {
      camposFinais = camposMockTelecom();
    }
    setCamposUnificados(camposFinais);
  };

  // 🔄 12/11/2026: o sincronizador nasce junto com a tela (antes nascia só ao ligar o realtime),
  //    para a carga em duas fases, o salvar/excluir e o realtime usarem a MESMA fila.
  useEffect(() => {
    const sinc = criarSincronizador<any>({
      buscarPorIds: async (ids) => {
        const { data, error } = await supabase.from("proposta").select("*").in("id", ids);
        if (error) throw error;
        return (data || []) as any[];
      },
      buscarResumo: () => carregarTudoEmFatias<any>("proposta", "id, updated_at"),
      buscarTudo: () => buscarTodasPropostas(),
      obterLista: () => propostasRef.current as any[],
      definirLista: (l) => definirPropostas(l as any),
    });
    sincRef.current = sinc;
    return () => { sinc.parar(); if (sincRef.current === sinc) sincRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let cancelado = false; // tela desmontada (ou 2ª montagem do modo dev): para de aplicar resultados
    const init = async () => {
      // ⚡ 12/11/2026: getSession() lê a sessão já guardada no navegador (sem ida ao servidor,
      //    como fazia o getUser()). O AuthGuard já validou o login antes de a tela montar, e
      //    a segurança dos dados continua no banco (RLS valida o token em toda consulta).
      const { data: { session } } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) { router.push("/login"); return; }
      setUserEmail(user.email || "");

      // ⚡ 12/11/2026: perfil, filas e dados eram carregados UM APÓS O OUTRO; como não
      //    dependem entre si, agora carregam juntos. A tela só sai do "Carregando..." quando
      //    os três terminam (igual antes).
      // 🛡️ Lê o registro do usuário logado DIRETO (auth_user_id, fallback email).
      //    Isso define o recorte de visibilidade sem depender de listas auxiliares.
      const carregarPerfil = async () => { try {
        let meu: any = null;
        const { data: porAuth } = await supabase.from("usuarios")
          .select("equipe_id, fila_id, equipes_acesso, filas_acesso")
          .eq("auth_user_id", user.id).maybeSingle();
        meu = porAuth;
        if (!meu && user.email) {
          const { data: porEmail } = await supabase.from("usuarios")
            .select("equipe_id, fila_id, equipes_acesso, filas_acesso")
            .ilike("email", user.email).maybeSingle();
          meu = porEmail;
        }
        setMeuPerfilVendas({
          equipeId: meu?.equipe_id ?? null,
          filaId: meu?.fila_id ?? null,
          equipesAcesso: Array.isArray(meu?.equipes_acesso) ? meu.equipes_acesso : [],
          filasAcesso: Array.isArray(meu?.filas_acesso) ? meu.filas_acesso : [],
          carregado: true,
        });
      } catch {
        setMeuPerfilVendas(p => ({ ...p, carregado: true }));
      } };

      // Carrega filas (pro seletor PDV→fila)
      const carregarFilas = async () => { try {
        const [{ data: fl }, { data: fo }] = await Promise.all([
          supabase.from("filas").select("id, nome, equipe_id, ativo").eq("ativo", true).order("nome"),
          supabase.from("filas_operacionais").select("id, nome, equipe_id, ativo").eq("ativo", true).order("nome"),
        ]);
        setFilasLista((fl || []) as any);
        setFilasOperacionaisLista((fo || []) as any);
      } catch { /* sem filas */ } };

      // ⚡ Listas auxiliares e suporte não dependem das propostas: carregam junto.
      // ⚡ 12/11/2026: usuários e campos também carregam JUNTO com as propostas (antes
      //    esperavam as 10 mil vendas só para saber se era modo demonstração). No caso
      //    normal o resultado é idêntico. Se as propostas falharem (modo demo), recarrega
      //    usuários e campos com o fallback de demonstração, exatamente como antes.
      //
      // ⚡ 12/11/2026 — CARGA EM DUAS FASES:
      //   FASE 1: assim que perfil, filas, usuários, campos e suporte chegam (como antes) e
      //           as vendas de HOJE chegam (consulta pequena no banco, mesma regra do filtro
      //           "Hoje"), a tela já aparece pronta para o filtro padrão.
      //   FASE 2: em segundo plano, todas as vendas carregam (como antes) e substituem a
      //           lista. Enquanto isso, qualquer filtro que precise de outras datas (outro
      //           período / busca) mostra "Carregando..." — nunca um número parcial.
      //   As duas fases entram na FILA do sincronizador, junto com salvar/excluir.
      const pPerfil = carregarPerfil();
      const pFilas = carregarFilas();
      const pAux = Promise.all([fetchListasAux(), fetchChamadosSuporte(), fetchUsuarios(false), fetchCamposUnificados(false)]);
      const pBase = Promise.all([pPerfil, pFilas, pAux]);
      const pHoje = buscarPropostasDeHoje(hojeDaCargaRef.current).catch(() => null);
      const pContagem = contarPropostas().catch(() => null);
      const pTudo = buscarTodasPropostasBruto().then(l => ({ ok: true, lista: l }), () => ({ ok: false, lista: [] as any[] }));
      let tudoAplicado = false;

      // FASE 1 (não espera a carga completa)
      const fase1 = (async () => {
        const [hoje, contagem] = await Promise.all([pHoje, pContagem, pBase]).then(r => [r[0], r[1]] as const);
        if (cancelado || !hoje) return; // se a consulta de hoje falhou, segue só com a fase 2 (como antes)
        await naFila("fase1_hoje", async () => {
          if (cancelado || tudoAplicado) return;
          definirPropostas(ordenarPropostas(hoje as any) as any);
          setTotalContagem(contagem);
          setLoading(false);
        });
      })();

      // FASE 2 (carga completa — mesmo resultado e mesmo modo demo de antes)
      const tudo = await pTudo;
      await pBase;
      if (cancelado) return;
      let usouMock = false;
      await naFila("carga_completa", async () => {
        if (cancelado) return;
        let lista: any[] = ordenarPropostas(tudo.ok ? tudo.lista : []);
        if (lista.length === 0) { usouMock = true; lista = gerarMockData(); }
        // vendas salvas/excluídas pela tela DURANTE a fase 1: a lista completa começou a ser
        // baixada antes delas → relê essas vendas agora, para a lista completa não desfazer.
        const tocadas = [...tocadasNaFase1Ref.current];
        if (!usouMock && tocadas.length) {
          try {
            const { data, error } = await supabase.from("proposta").select("*").in("id", tocadas);
            if (error) throw error;
            const linhas = (data || []) as any[];
            const vieram = new Set(linhas.map(l => Number(l.id)));
            lista = aplicarAlteracoes(lista, linhas, tocadas.filter(id => !vieram.has(id)));
          } catch { /* a conferência ao conectar o realtime corrige logo em seguida */ }
        }
        tocadasNaFase1Ref.current.clear();
        tudoAplicado = true;
        cargaCompletaRef.current = true;
        definirPropostas(lista as any);
        setModoDemo(usouMock);
        cargaCompletaPromRef.current?.ok();
      });
      // NÃO espera a fase 1: se a consulta de hoje estiver lenta/falhando (o supabase-js
      // tenta de novo em erro), a tela libera assim que a carga completa entra — como antes.
      // (a fase 1, se terminar depois, não faz nada: tudoAplicado = true)
      void fase1;
      if (cancelado) return;
      if (usouMock) await Promise.all([fetchUsuarios(true), fetchCamposUnificados(true)]);
      if (cancelado) return;
      setCargaCompleta(true);
      setLoading(false);
    };
    init();
    return () => { cancelado = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Real-time updates (channel fixo single-tenant)
  // 🔄 12/11/2026 — SINCRONIA INCREMENTAL (ver _lib/sincronia_propostas.ts):
  //   antes, cada aviso de venda criada/editada/excluída recarregava as ~10 mil vendas.
  //   Agora o aviso busca/remove só aquela venda. Para nada ficar de fora mesmo se algum
  //   aviso se perder, uma CONFERÊNCIA leve (id + updated_at de todas) roda:
  //     • toda vez que o realtime conecta/reconecta (cobre o intervalo carga→conexão);
  //     • a cada 5 min com a aba visível;
  //     • ao voltar para a aba (se a última foi há mais de 1 min);
  //     • quando a internet volta.
  useEffect(() => {
    // só liga depois da carga COMPLETA (na fase 1 a lista é parcial de propósito)
    if (!cargaCompleta || modoDemo) return; // sem realtime em modo demo
    const sinc = sincRef.current;
    if (!sinc) return;

    let ultimaConferencia = 0;
    const conferir = () => { ultimaConferencia = Date.now(); void sinc.conferir(); };

    const ch = supabase.channel("proposta_rt_unita")
      .on("postgres_changes", { event: "*", schema: "public", table: "proposta" }, (payload: any) => {
        if (payload?.eventType === "INSERT" && payload?.new) notificarNovaProposta(payload.new);
        const id = payload?.eventType === "DELETE" ? payload?.old?.id : (payload?.new?.id ?? payload?.old?.id);
        if (id == null) { conferir(); return; } // aviso sem id: confere tudo (barato)
        sinc.notificar(payload.eventType, id);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "suporte_chamados" }, () => fetchChamadosSuporte())
      .on("postgres_changes", { event: "*", schema: "public", table: "usuarios" }, () => fetchUsuarios(false))
      .on("postgres_changes", { event: "*", schema: "public", table: "proposta_campos_customizados" }, () => fetchCamposUnificados(false))
      .on("postgres_changes", { event: "*", schema: "public", table: "proposta_campos_padrao_config" }, () => fetchCamposUnificados(false))
      .subscribe((status) => {
        // SUBSCRIBED vem na 1ª conexão e em TODA reconexão → confere o que pode ter passado.
        if (status === "SUBSCRIBED") conferir();
      });

    const periodica = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") conferir();
    }, 5 * 60 * 1000);
    const aoVoltarParaAba = () => {
      if (document.visibilityState === "visible" && Date.now() - ultimaConferencia > 60 * 1000) conferir();
    };
    const aoVoltarInternet = () => conferir();
    document.addEventListener("visibilitychange", aoVoltarParaAba);
    window.addEventListener("online", aoVoltarInternet);

    return () => {
      clearInterval(periodica);
      document.removeEventListener("visibilitychange", aoVoltarParaAba);
      window.removeEventListener("online", aoVoltarInternet);
      supabase.removeChannel(ch);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cargaCompleta, modoDemo]);

  // Recarga completa pedida pela própria tela (salvar, excluir, botão atualizar):
  // roda na MESMA fila do sincronizador para nunca se cruzar com uma atualização incremental.
  const recarregarPropostas = async () => {
    // na fase 1, espera a carga completa entrar primeiro (senão ela, mais antiga, sobrescreveria esta)
    if (!cargaCompletaRef.current) await cargaCompletaPromRef.current?.p;
    const s = sincRef.current;
    if (s) await s.exclusivo("recarga_tela", async () => { await fetchPropostas(); });
    else await fetchPropostas();
  };

  // 🕘 Carrega o histórico de alterações quando abre o modal de visualização.
  //    Se a tabela proposta_logs ainda não existe (PGRST205), mostra o aviso
  //    pra rodar o vendas_logs.sql — sem quebrar nada.
  useEffect(() => {
    if (!propostaVisualizando || modoDemo) { setLogsProposta([]); setCarregandoLogs(false); return; }
    let ativo = true;
    (async () => {
      setCarregandoLogs(true);
      try {
        const { data, error } = await supabase.from("proposta_logs").select("*")
          .eq("proposta_id", propostaVisualizando.id)
          .order("created_at", { ascending: false })
          .limit(100);
        if (!ativo) return;
        if (error) {
          setLogsTabelaFalta((error as any)?.code === "PGRST205");
          setLogsProposta([]);
        } else {
          setLogsTabelaFalta(false);
          setLogsProposta(data || []);
        }
      } catch {
        if (ativo) setLogsProposta([]);
      }
      if (ativo) setCarregandoLogs(false);
    })();
    return () => { ativo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propostaVisualizando?.id, modoDemo]);

  // 👁️ 19/11/2026: anexo aberto na própria tela (foto, PDF, áudio, vídeo)
  //    Galeria (19/11/2026): com mais de um arquivo, setas ‹ › (ou ← → do teclado) e miniaturas embaixo, tipo WhatsApp.
  const [galeriaAnexos, setGaleriaAnexos] = useState<{ lista: AnexoMeta[]; i: number } | null>(null);
  const anexoAberto = galeriaAnexos ? galeriaAnexos.lista[galeriaAnexos.i] || null : null;
  const abrirGaleria = (lista: AnexoMeta[], i: number) => setGaleriaAnexos({ lista, i });
  const fecharGaleria = () => setGaleriaAnexos(null);
  const toqueAnexoRef = useRef<number | null>(null); // 📱 arrastar o dedo para o lado troca de arquivo
  const irParaAnexo = (passo: number) => setGaleriaAnexos(g => (g && g.lista.length > 1 ? { ...g, i: (g.i + passo + g.lista.length) % g.lista.length } : g));
  useEffect(() => {
    if (!galeriaAnexos) return;
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); fecharGaleria(); }
      else if (e.key === "ArrowRight") { e.preventDefault(); irParaAnexo(1); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); irParaAnexo(-1); }
    };
    window.addEventListener("keydown", tecla, true);
    return () => window.removeEventListener("keydown", tecla, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!galeriaAnexos]);
  useEffect(() => { setGaleriaAnexos(null); }, [propostaVisualizando?.id]);

  // 💬 19/11/2026: comentários da venda (proposta_logs, acao = "comentario", detalhes = { texto })
  const [textoComentario, setTextoComentario] = useState("");
  const [enviandoComentario, setEnviandoComentario] = useState(false);
  useEffect(() => { setTextoComentario(""); }, [propostaVisualizando?.id]);
  const enviarComentario = async (p: Proposta | null) => {
    const texto = textoComentario.trim().replace(/\s+\n/g, "\n");
    if (!p || !texto || enviandoComentario) return;
    if (modoDemo) { alert("Modo demonstração: comentário não é gravado."); return; }
    setEnviandoComentario(true);
    const { data, error } = await supabase.from("proposta_logs")
      .insert({ proposta_id: p.id, usuario: userEmail || null, acao: "comentario", detalhes: { texto } })
      .select("*").single();
    setEnviandoComentario(false);
    if (error) { alert(`Não foi possível gravar o comentário: ${error.message}`); return; }
    setTextoComentario("");
    setLogsProposta(prev => [...prev, data].sort((a: any, b: any) => String(b.created_at).localeCompare(String(a.created_at))));
  };

  // 🕘 Grava uma linha de log (não pode travar a operação principal se falhar)
  const gravarLog = async (propostaId: number, acao: string, detalhes: any) => {
    try {
      const { error } = await supabase.from("proposta_logs").insert({
        proposta_id: propostaId,
        usuario: userEmail || null,
        acao,
        detalhes,
      });
      if (error) console.warn("[Vendas] log não gravado (rode vendas_logs.sql?):", error.message);
    } catch (e) {
      console.warn("[Vendas] log não gravado:", e);
    }
  };

  // ✏️ 19/11/2026: o ✏️ de cada bloco dos detalhes abre a edição JÁ no 1º campo daquele bloco
  const [focoEdit, setFocoEdit] = useState<string | null>(null);
  useEffect(() => {
    if (!showModal || !focoEdit) return;
    const t = window.setTimeout(() => {
      const alvo = document.querySelector(`[data-campo-edit="${focoEdit}"]`) as HTMLElement | null;
      if (alvo) {
        alvo.scrollIntoView({ block: "center", behavior: "smooth" });
        const campo = alvo.querySelector("input:not([disabled]), select:not([disabled]), textarea:not([disabled])") as HTMLElement | null;
        campo?.focus({ preventScroll: true });
        // (19/11/2026: sem borda extra em volta do campo — encostava no rótulo; o próprio campo já fica selecionado)
      }
      setFocoEdit(null);
    }, 350);
    return () => window.clearTimeout(t);
  }, [showModal, focoEdit]);

  // ✏️ 19/11/2026: editar SÓ um bloco (o ✏️ de cada bloco dos detalhes). null = formulário inteiro.
  //   "status" = Status da venda + datas de instalação e cancelamento (o motivo da reprovação vem junto do status).
  const [blocoEdit, setBlocoEdit] = useState<string | null>(null);
  // ✏️ 19/11/2026: edição do bloco DENTRO dos detalhes (sem abrir outra janela). true = a janela "Editar" não aparece;
  //   os campos do bloco aparecem no próprio bloco, com Salvar/Cancelar ali.
  const [edicaoInline, setEdicaoInline] = useState(false);
  const [salvoInline, setSalvoInline] = useState<string | null>(null);
  const cancelarEdicaoInline = () => { setEdicaoInline(false); setBlocoEdit(null); setShowModal(false); setPropostaEditando(null); };
  const CAMPOS_BLOCO_STATUS = ["status_venda", "data_instalacao", "data_cancelamento"];
  const secaoDoCampo = (idx: number): string => {
    const c = camposUnificados[idx];
    if (!c) return "personalizado";
    if (c.origem === "fixo") return c.secao || "proposta";
    if (c.tipo === "textarea") return "observacoes";
    for (let i = idx - 1; i >= 0; i--) if (camposUnificados[i].origem === "fixo" && camposUnificados[i].secao) return camposUnificados[i].secao!;
    return "personalizado";
  };
  const campoNoBlocoEdit = (idx: number): boolean => {
    if (!blocoEdit) return true;
    const c = camposUnificados[idx];
    if (blocoEdit === "status") return c.origem === "fixo" && CAMPOS_BLOCO_STATUS.includes(c.slug);
    return secaoDoCampo(idx) === blocoEdit;
  };
  const tituloBlocoEdit = (k: string | null): string =>
    !k ? "" : k === "status" ? "Status" : k === "observacoes" ? "Observações" : k === "personalizado" ? "Outros dados"
      : String((SECOES_LABEL as any)[k]?.titulo || k).replace(/^\W+\s*/u, "");

  const abrirEditar = (p: Proposta, foco?: string, bloco?: string) => {
    if (bloqueadoPorCargo) { alert(AVISO_SEM_EDICAO); return; } // 🔒 01/12/2026
    setFocoEdit(foco || null);
    setBlocoEdit(bloco || null);
    setEdicaoInline(false); // quem edita dentro dos detalhes liga de novo logo depois
    setSalvoInline(null);
    if (modoDemo) {
      alert("⚠️ Modo demonstração ativo. Edição desabilitada até a tabela 'proposta' ser criada.");
      return;
    }
    setPropostaEditando(p);
    setForm({ ...p });
    setCepEdit({ status: "" });
    // 💳 tabela de planos para recalcular o preço se o plano/forma de pagamento mudar na edição
    setTabelaPlanosEdit(null);
    carregarTabelaPlanos().then(setTabelaPlanosEdit).catch(() => setTabelaPlanosEdit(null));
    setTipoEdit(propostaEhCnpj(p) ? "cnpj" : "cpf");
    // 🏢 Começa com TODO o dados_customizados original (preserva tipo_pessoa, cnpj_*, socio_*
    //    que não existem no Editor de Proposta e antes eram descartados ao salvar)
    const dadosIniciais: Record<string, any> = { ...(p.dados_customizados || {}) };
    for (const c of camposUnificados) {
      if (c.origem === "custom" && dadosIniciais[c.slug] === undefined) {
        dadosIniciais[c.slug] = (c.tipo === "checkbox" ? false : "");
      }
    }
    setDadosCustomizadosEdit(dadosIniciais);
    setShowModal(true);
  };

  const salvar = async () => {
    if (bloqueadoPorCargo) { alert(AVISO_SEM_EDICAO); return; } // 🔒 01/12/2026
    if (!propostaEditando) return;
    for (const [idxC, c] of camposUnificados.entries()) {
      if (!c.obrigatorio) continue;
      if (!campoNoBlocoEdit(idxC)) continue; // ✏️ editando só um bloco: só cobra os obrigatórios do bloco
      const v = c.origem === "fixo" ? form[c.slug] : dadosCustomizadosEdit[c.slug];
      const vazio = c.tipo === "checkbox" ? v !== true : (v === undefined || v === null || String(v).trim() === "");
      if (vazio) { alert(`O campo "${c.label}" é obrigatório.`); return; }
    }
    // ✅ 14/11/2026: nascimento / e-mail / valor — só barra o que foi MEXIDO agora (dado antigo errado não trava outra edição)
    {
      const orig: any = propostaEditando;
      if (tipoEdit !== "cnpj" && String(form.data_nascimento ?? "") !== String(orig.data_nascimento ?? "")) {
        const erroNasc = conferirNascimento(form.data_nascimento);
        if (erroNasc) { alert(`Data de nascimento: ${erroNasc}`); return; }
      }
      if (tipoEdit === "cnpj" && String(dadosCustomizadosEdit.socio_nascimento ?? "") !== String(orig.dados_customizados?.socio_nascimento ?? "")) {
        const erroNasc = conferirNascimento(dadosCustomizadosEdit.socio_nascimento);
        if (erroNasc) { alert(`Data de nascimento do sócio: ${erroNasc}`); return; }
      }
      if (String(form.email ?? "").trim() !== String(orig.email ?? "").trim()) {
        const av = conferirEmail(form.email);
        if (av?.tipo === "erro") { alert(av.texto); return; }
        if (av?.tipo === "sugestao" && window.confirm(`O e-mail "${String(form.email).trim()}" parece estar errado.\n\n${av.texto}\n\nOK = corrigir para ${av.sugestao}\nCancelar = manter como está`)) {
          form.email = av.sugestao; setForm(f => ({ ...f, email: av.sugestao }));
        }
      }
      const valorLido = lerValorBR(form.valor_plano);
      if (Number.isNaN(valorLido)) { alert(`Valor do plano inválido: "${form.valor_plano}". Use, por exemplo, 99,90.`); return; }
    }
    if (ehReprovada(form.status_venda) && motivosReprovacao && motivosReprovacao.length > 0 && !String(dadosCustomizadosEdit.motivo_reprovacao || "").trim()) {
      alert("Escolha o motivo da reprovação.");
      return;
    }
    if (ehReprovada(form.status_venda) && ehMotivoOutros(dadosCustomizadosEdit.motivo_reprovacao) && String(dadosCustomizadosEdit.motivo_reprovacao_detalhe || "").trim().length < 3) {
      alert('Você escolheu "Outros": escreva o motivo da reprovação.');
      return;
    }
    if (ehComboEdit && (!blocoEdit || blocoEdit === "plano") && faltaAparelhoOutro(dadosCustomizadosEdit)) {
      alert('Você escolheu "Outro" no aparelho: digite qual é o aparelho.');
      return;
    }
    setSalvando(true);
    try {
      const up = (v: any) => (typeof v === "string" ? textoLimpo(v) : v);
      // 🏢 Garante o tipo_pessoa e limpa campos CNPJ se virou CPF
      const dcFinal: Record<string, any> = { ...dadosCustomizadosEdit, tipo_pessoa: tipoEdit };
      if (!ehReprovada(form.status_venda)) { delete dcFinal.motivo_reprovacao; delete dcFinal.motivo_reprovacao_detalhe; } // ⛔ motivo só existe em venda reprovada
      if (!ehMotivoOutros(dcFinal.motivo_reprovacao)) delete dcFinal.motivo_reprovacao_detalhe;
      else {
        // "Outros": o texto escrito entra nas Observações (uma vez — só quando é novo ou mudou)
        const detalhe = textoLimpo(String(dcFinal.motivo_reprovacao_detalhe || "").trim().replace(/\s+/g, " "));
        dcFinal.motivo_reprovacao_detalhe = detalhe;
        const antes = textoLimpo(String((propostaEditando.dados_customizados as any)?.motivo_reprovacao_detalhe || "").trim());
        const linhaObs = `MOTIVO DA REPROVACAO: ${detalhe}`;
        const obsAtual = String(dcFinal.observacoes || "").trim();
        if (detalhe && detalhe !== antes && !obsAtual.includes(linhaObs)) dcFinal.observacoes = obsAtual ? `${obsAtual}\n${linhaObs}` : linhaObs;
      }
      // 📱 20/11/2026: dados do móvel só valem no combo e só os que combinam com as escolhas (ex.: rastreio só se enviado)
      limparMovel(dcFinal, categoriaEdit ? ehComboEdit : null);
      if (tipoEdit === "cpf") {
        for (const s of ["cnpj_nome_fantasia", "cnpj_inscricao_estadual", "socio_nome", "socio_cpf", "socio_rg", "socio_nascimento", "socio_nome_mae"]) {
          delete dcFinal[s];
        }
      }
      const statusContaComoInstalada = ["INSTALADA","BACKLOG"].includes(String(form.status_venda || "").trim().toUpperCase());
      const agora = new Date();
      const hojeLocal = `${agora.getFullYear()}-${String(agora.getMonth()+1).padStart(2,"0")}-${String(agora.getDate()).padStart(2,"0")}`;
      // 📅 15/11/2026: instalada sem data → hoje; "Aguardando…" salvo por quem não vê o campo (vendedor) → sem data de instalação
      const dataInstalacaoEfetiva = statusContaComoInstalada ? (form.data_instalacao || hojeLocal)
        : statusAntesDaInstalacao(form.status_venda) && !podeDataInstalacao ? null : (form.data_instalacao || null);
      const payload: Record<string, any> = {
        data_proposta: form.data_proposta, nome: up(form.nome), cpf: form.cpf, rg: up(form.rg),
        data_nascimento: form.data_nascimento, nome_mae: up(form.nome_mae), email: typeof form.email === "string" ? form.email.trim() : form.email,
        endereco: up(form.endereco), cep: form.cep, cidade: up(form.cidade),
        // UF: sigla ("GOIAS" → "GO"); se não mexeu e não era UF conhecida, fica como estava
        estado: form.estado === (propostaEditando as any).estado && !(UFS as readonly string[]).includes(normalizarUF(form.estado)) ? form.estado : normalizarUF(up(form.estado)),
        telefone1: form.telefone1, telefone2: form.telefone2, telefone3: form.telefone3,
        vencimento: form.vencimento, forma_pagamento: form.forma_pagamento, plano: form.plano,
        valor_plano: lerValorBR(form.valor_plano), // aceita "99,90" (valor digitado no formato brasileiro)
        data_agendamento: form.data_agendamento, periodo_instalacao: form.periodo_instalacao,
        vendedor: form.vendedor, status_venda: form.status_venda,
        data_instalacao: dataInstalacaoEfetiva, data_cancelamento: form.data_cancelamento,
        operadora: form.operadora,
        dados_customizados: dcFinal,
      };

      // 🕘 Diff pro log: compara o payload com a proposta original, campo a campo
      const norm = (v: any) => (v === undefined || v === null) ? "" : (typeof v === "object" ? JSON.stringify(v) : String(v));
      const mudancas: { campo: string; de: any; para: any }[] = [];
      for (const [k, vNovo] of Object.entries(payload)) {
        if (k === "dados_customizados") continue;
        const vAntigo = (propostaEditando as any)[k];
        if (norm(vAntigo) !== norm(vNovo)) mudancas.push({ campo: k, de: vAntigo ?? null, para: vNovo ?? null });
      }
      const antigosCustom: Record<string, any> = propostaEditando.dados_customizados || {};
      const slugsCustom = new Set([...Object.keys(antigosCustom), ...Object.keys(dcFinal)]);
      for (const slug of Array.from(slugsCustom)) {
        const vA = antigosCustom[slug];
        const vN = dcFinal[slug];
        if (norm(vA) !== norm(vN)) {
          const ehArquivo = Array.isArray(vA) || Array.isArray(vN);
          mudancas.push({
            campo: slug,
            de: ehArquivo ? `${Array.isArray(vA) ? vA.length : 0} anexo(s)` : (vA ?? null),
            para: ehArquivo ? `${Array.isArray(vN) ? vN.length : 0} anexo(s)` : (vN ?? null),
          });
        }
      }

      // 🕘 Quem mexeu por último — só manda se as colunas já existem na proposta
      //    (antes de rodar o vendas_logs.sql, mandar coluna inexistente quebraria o update)
      if ("atualizado_por" in (propostaEditando as any)) {
        payload.atualizado_por = userEmail || null;
        payload.updated_at = new Date().toISOString();
      }

      const { error } = await supabase.from("proposta").update(payload).eq("id", propostaEditando.id);
      if (error) { alert("Erro ao salvar: " + error.message); setSalvando(false); return; }

      // grava o log só se mudou alguma coisa de fato
      if (mudancas.length > 0) {
        await gravarLog(propostaEditando.id, "editou", mudancas.slice(0, 40));
      }

      // ⚡ 12/11/2026: atualiza SÓ esta venda na lista (antes: recarregava as ~10 mil).
      //    Relê a venda do banco (já com o que os gatilhos ajustaram, ex.: data de instalação).
      await atualizarPropostaNaLista(propostaEditando.id);
      if (edicaoInline) {
        // ✏️ editou um bloco nos detalhes: continua nos detalhes, já com os dados novos
        const { data: atual } = await supabase.from("proposta").select("*").eq("id", propostaEditando.id).maybeSingle();
        if (atual) setPropostaVisualizando(atual as any);
        setSalvoInline(tituloBlocoEdit(blocoEdit));
        window.setTimeout(() => setSalvoInline(null), 2500);
        cancelarEdicaoInline();
      } else {
        setShowModal(false);
        setPropostaEditando(null);
        alert("✅ Proposta atualizada!");
      }
    } catch (e: any) { alert("Erro: " + e.message); }
    setSalvando(false);
  };

  const excluir = async (p: Proposta) => {
    if (modoDemo) {
      alert("⚠️ Modo demonstração ativo. Exclusão desabilitada.");
      return;
    }
    if (!podeExcluir) { alert("Você não tem permissão para excluir!"); return; }
    if (!confirm(lixeiraAtiva
      ? `🗑️ Excluir a proposta de ${p.nome}?\n\nEla vai para a Lixeira (com faturas, suporte e inadimplência) e sai da lista, da comissão e da cobrança.\nA Administração Geral pode restaurá-la depois.`
      : `⚠️ Excluir a proposta de ${p.nome}?\n\nEsta ação NÃO pode ser desfeita.`)) return;
    try {
      const { error } = await supabase.from("proposta").delete().eq("id", p.id);
      if (error) { alert("Erro ao excluir: " + error.message); return; }
      // 🕘 registra a exclusão (fica no proposta_logs mesmo com a venda apagada)
      await gravarLog(p.id, "excluiu", [{ campo: "nome", de: p.nome || null, para: "(venda excluída)" }]);
      // ⚡ 12/11/2026: tira SÓ esta venda da lista (antes: recarregava as ~10 mil).
      await removerPropostaDaLista(p.id);
      alert(lixeiraAtiva ? "✅ Proposta enviada para a lixeira." : "✅ Proposta excluída!");
    } catch (e: any) { alert("Erro: " + e.message); }
  };

  // ⚡ 12/11/2026 — atualização pontual da lista depois de salvar/excluir pela própria tela.
  //    Roda na MESMA fila do sincronizador (nunca se cruza com o realtime). Se a releitura
  //    falhar, cai no comportamento antigo (recarga completa), para a tela nunca ficar errada.
  const atualizarPropostaNaLista = async (id: number) => {
    if (!cargaCompletaRef.current) tocadasNaFase1Ref.current.add(Number(id)); // relida quando a carga completa chegar
    const aplicar = async () => {
      const { data, error } = await supabase.from("proposta").select("*").eq("id", id);
      if (error) throw error;
      const linhas = (data || []) as any[];
      definirPropostas(aplicarAlteracoes(propostasRef.current as any[], linhas, linhas.length ? [] : [id]) as any);
    };
    try {
      const s = sincRef.current;
      if (s) await s.exclusivo("salvou_na_tela", aplicar); else await aplicar();
    } catch {
      await recarregarPropostas();
    }
  };
  const removerPropostaDaLista = async (id: number) => {
    if (!cargaCompletaRef.current) tocadasNaFase1Ref.current.add(Number(id)); // relida (= some) quando a carga completa chegar
    const aplicar = async () => { definirPropostas(aplicarAlteracoes(propostasRef.current as any[], [], [id]) as any); };
    const s = sincRef.current;
    if (s) await s.exclusivo("excluiu_na_tela", aplicar); else await aplicar();
  };

  // ═══ Renderização dinâmica de campos no modal ═══
  // ── Upload / remoção de anexos no modal de edição (bucket propostas-anexos) ──
  const uploadArquivoEdit = async (slug: string, files: FileList) => {
    setUploadandoEdit(prev => ({ ...prev, [slug]: true }));
    const novos: AnexoMeta[] = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      if (file.size > 20 * 1024 * 1024) { alert(`"${file.name}" excede 20 MB e foi pulado.`); continue; }
      try {
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
        const path = `vendas/${Date.now()}-${safeName}`;
        const { error } = await supabase.storage.from("propostas-anexos").upload(path, file, { cacheControl: "3600", upsert: false });
        if (error) { alert(`Erro ao enviar "${file.name}": ${error.message}`); continue; }
        const { data: urlData } = supabase.storage.from("propostas-anexos").getPublicUrl(path);
        novos.push({ url: urlData.publicUrl, nome: file.name, tipo: file.type || "application/octet-stream", tamanho: file.size, enviado_em: new Date().toISOString() });
      } catch (e: any) {
        console.error("Falha no upload:", e);
        alert(`Erro inesperado em "${file.name}".`);
      }
    }
    if (novos.length > 0) {
      setDadosCustomizadosEdit(prev => {
        const atuais = Array.isArray(prev[slug]) ? prev[slug] : [];
        return { ...prev, [slug]: [...atuais, ...novos] };
      });
    }
    setUploadandoEdit(prev => ({ ...prev, [slug]: false }));
  };

  const removerAnexoEdit = (slug: string, idx: number) => {
    setDadosCustomizadosEdit(prev => {
      const atuais = Array.isArray(prev[slug]) ? prev[slug] : [];
      return { ...prev, [slug]: atuais.filter((_: any, i: number) => i !== idx) };
    });
  };

  const renderCampoModal = (c: CampoUnificado) => {
    // 🏢 CNPJ: renomeia cpf → CNPJ e nome → Razão Social
    let labelTxt = c.label;
    if (tipoEdit === "cnpj" && c.origem === "fixo") {
      if (c.slug === "cpf") labelTxt = "CNPJ";
      else if (c.slug === "nome") labelTxt = "Razão Social";
    }
    const labelComObr = (
      <>
        {labelTxt}
        {c.obrigatorio && <span style={{ color: "#dc2626", marginLeft: 4 }}>*</span>}
      </>
    );
    const lab = (
      <label style={{ color: "#6b7280", fontSize: 10, textTransform: "uppercase", letterSpacing: 0.5, display: "block", marginBottom: 5, fontWeight: 700 }}>
        {labelComObr}
      </label>
    );

    if (c.origem === "fixo") {
      const val = form[c.slug] ?? "";
      const set = (v: any) => setForm({ ...form, [c.slug]: v });

      if (c.tipo === "vendedor") {
        return (
          <div>{lab}
            {podeVerTudo ? (
              <select value={val} onChange={e => set(e.target.value)} style={inputStyle}>
                <option value="">Selecione...</option>
                {usuarios.map(u => <option key={u.email} value={u.email}>{u.nome}</option>)}
                {val && !usuarios.find(u => u.email?.toLowerCase() === String(val).toLowerCase()) && (
                  <option value={val}>⚠️ {val} (legado)</option>
                )}
              </select>
            ) : (
              <input value={nomeVendedor(val)} disabled style={{ ...inputStyle, background: "#f3f4f6", color: "#6b7280", cursor: "not-allowed" }} />
            )}
          </div>
        );
      }

      if (c.slug === "data_proposta" && !podeAlterarPrecoVenda) {
        // 📅 14/11/2026: Data da venda = dia do lançamento; só a Administração Geral corrige.
        const txt = val ? dataBR(val) : "—";
        const hora = (() => { try { const ca = propostaEditando?.created_at; return ca && isoLocal(new Date(ca)) === String(val).slice(0, 10) ? new Date(ca).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : ""; } catch { return ""; } })();
        return (
          <div>{lab}
            <input data-data-venda-travada="1" value={hora ? `${txt} às ${hora}` : txt} disabled title="Só a Administração Geral corrige a data da venda"
              style={{ ...inputStyle, background: "#f3f4f6", color: "#374151", cursor: "not-allowed" }} />
            <small style={{ color: "#9ca3af", fontSize: 10.5 }}>🔒 dia do lançamento</small>
          </div>
        );
      }
      if (c.tipo === "data") {
        const txtData = val ? dataBR(val) : "";
        const copiado = copiadoSlug === `fixo-${c.slug}`;
        // ✅ 14/11/2026: nascimento — não pode ser futura nem de menor de 18
        const erroNasc = c.slug === "data_nascimento" ? conferirNascimento(val) : null;
        return (
          <div>{lab}
            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <input type="date" value={val ? String(val).slice(0, 10) : ""} onChange={e => set(e.target.value)}
                max={c.slug === "data_nascimento" ? isoLocal(new Date()) : undefined}
                style={{ ...inputStyle, flex: 1, ...(erroNasc ? { borderColor: "#fca5a5", background: "#fff7f7" } : {}) }} />
              <button type="button" onClick={() => txtData && copiarValor(`fixo-${c.slug}`, txtData)}
                title={txtData ? `Copiar ${txtData}` : "Sem data pra copiar"}
                style={{ background: copiado ? "#f0fdf4" : "#eff6ff", color: copiado ? "#16a34a" : "#2563eb", border: `1px solid ${copiado ? "#bbf7d0" : "#bfdbfe"}`, borderRadius: 8, padding: "8px 10px", fontSize: 12, cursor: "pointer", fontWeight: 700, whiteSpace: "nowrap", flexShrink: 0 }}>
                {copiado ? "✓" : "📋"}
              </button>
            </div>
            {erroNasc && <small data-aviso-nascimento="1" style={{ color: "#dc2626", fontSize: 10.5, fontWeight: 700 }}>⚠️ {erroNasc}</small>}
          </div>
        );
      }
      if (c.tipo === "email") {
        // ✅ 14/11/2026: confere o formato e sugere o domínio certo
        const av = conferirEmail(val);
        return (
          <div>{lab}
            <input type="email" placeholder={c.placeholder || ""} value={val} onChange={e => set(e.target.value.replace(/\s+/g, ""))}
              style={{ ...inputStyle, ...(av ? { borderColor: av.tipo === "erro" ? "#fca5a5" : "#fcd34d", background: av.tipo === "erro" ? "#fff7f7" : "#fffbeb" } : {}) }} />
            {av?.tipo === "erro" && <small data-aviso-email="erro" style={{ color: "#dc2626", fontSize: 10.5, fontWeight: 700 }}>⚠️ {av.texto}</small>}
            {av?.tipo === "sugestao" && (
              <small data-aviso-email="sugestao" style={{ color: "#b45309", fontSize: 10.5, fontWeight: 700 }}>
                ⚠️ {av.texto}{" "}
                <button type="button" onClick={() => set(av.sugestao)}
                  style={{ background: "#fef3c7", color: "#92400e", border: "1px solid #fcd34d", borderRadius: 6, padding: "0 7px", fontSize: 10.5, fontWeight: 800, cursor: "pointer" }}>Corrigir</button>
              </small>
            )}
          </div>
        );
      }
      if (c.slug === "estado") {
        // ✅ 14/11/2026: UF em lista. Valor antigo fora da lista ("GOIAS") já aparece convertido.
        const uf = normalizarUF(val);
        return (
          <div>{lab}
            <select data-campo="estado" value={uf} onChange={e => set(e.target.value)} style={inputStyle}>
              <option value="">Selecione...</option>
              {uf && !(UFS as readonly string[]).includes(uf) && <option value={uf}>{uf} (confira)</option>}
              {UFS.map(sg => <option key={sg} value={sg}>{sg} — {NOME_UF[sg]}</option>)}
            </select>
          </div>
        );
      }
      if (c.slug === "cep") {
        // ✅ 14/11/2026: CEP completo → cidade e UF; rua/bairro entram se o endereço estiver vazio (senão, botão "Usar")
        const buscar = async (cep: string) => {
          setCepEdit({ status: "buscando" });
          try {
            const r = await buscarEnderecoPorCep(cep);
            if (!r) { setCepEdit({ status: "nao_achou" }); return; }
            const rua = r.logradouro ? `${r.logradouro}${r.bairro ? `, ${r.bairro}` : ""}` : "";
            setForm(f => ({ ...f, cidade: r.cidade || f.cidade, estado: r.uf || f.estado, endereco: String(f.endereco || "").trim() ? f.endereco : (rua || f.endereco) }));
            setCepEdit({ status: "", endereco: rua });
          } catch { setCepEdit({ status: "erro" }); }
        };
        const ruaSugerida = cepEdit.endereco && String(form.endereco || "").trim().toUpperCase() !== cepEdit.endereco.toUpperCase() ? cepEdit.endereco : "";
        return (
          <div>{lab}
            <input data-campo="cep" placeholder={c.placeholder || "00000-000"} value={val} inputMode="numeric"
              onChange={e => { const v = mascaraCEP(e.target.value); set(v); setCepEdit({ status: "" }); if (v.replace(/\D/g, "").length === 8) buscar(v); }} style={inputStyle} />
            {cepEdit.status === "buscando" && <small style={{ color: "#2563eb", fontSize: 10.5, fontWeight: 700 }}>🔍 Buscando o endereço...</small>}
            {cepEdit.status === "nao_achou" && <small data-cep-nao-achado="1" style={{ color: "#b45309", fontSize: 10.5, fontWeight: 700 }}>⚠️ CEP não encontrado — confira os números.</small>}
            {cepEdit.status === "erro" && <small style={{ color: "#b45309", fontSize: 10.5, fontWeight: 700 }}>Não deu para consultar o CEP agora.</small>}
            {cepEdit.status === "" && ruaSugerida && (
              <small data-cep-sugestao="1" style={{ color: "#4b5563", fontSize: 10.5 }}>
                Endereço do CEP: <b>{ruaSugerida}</b>{" "}
                <button type="button" onClick={() => setForm(f => ({ ...f, endereco: ruaSugerida }))}
                  style={{ background: "#eff6ff", color: "#2563eb", border: "1px solid #bfdbfe", borderRadius: 6, padding: "0 7px", fontSize: 10.5, fontWeight: 800, cursor: "pointer" }}>Usar</button>
              </small>
            )}
          </div>
        );
      }
      if (c.tipo === "numero") return <div>{lab}<input type="number" placeholder={c.placeholder || ""} value={val} onChange={e => set(e.target.value)} style={inputStyle} /></div>;
      if (c.tipo === "moeda" && c.slug === "valor_plano" && semPrecoTabelaEdit) {
        // ⚠️ 16/11/2026: trocou plano/forma e não há preço cadastrado → campo liberado (para todos) com aviso
        const mostrar = typeof val === "number" ? formatarValorBR(val) : String(val ?? "");
        const invalido = mostrar.trim() !== "" && Number.isNaN(lerValorBR(mostrar));
        return (
          <div>{lab}
            <input data-campo-moeda={c.slug} data-sem-preco-tabela="1" type="text" inputMode="decimal" placeholder="0,00" value={mostrar}
              onChange={e => set(e.target.value.replace(/[^\d.,]/g, ""))}
              onBlur={() => { const n = lerValorBR(mostrar); if (n != null && !Number.isNaN(n)) set(n); }}
              style={{ ...inputStyle, borderColor: "#f59e0b", background: "#fffbeb" }} />
            <small style={{ color: "#b45309", fontSize: 10.5, fontWeight: 700 }}>
              ⚠️ Sem preço na tabela para {formaEdit || "essa forma"}. Confira e digite o valor certo{invalido ? " (formato 99,90)" : ""}.
            </small>
          </div>
        );
      }
      if (c.tipo === "moeda" && c.slug === "valor_plano" && !podeAlterarPrecoVenda) {
        // 🔒 13/11/2026: preço fixo — só Administração Geral altera o valor de uma venda.
        //    Se o plano/forma de pagamento mudar aqui, o valor segue a tabela vigente quando a venda foi lançada.
        return (
          <div>{lab}
            <input data-preco-travado="1" value={val === "" || val == null ? "" : Number.isNaN(lerValorBR(val)) ? String(val) : formatarValorBR(lerValorBR(val) as number)} disabled
              title="Só a Administração Geral altera o valor de uma venda" style={{ ...inputStyle, background: "#f3f4f6", color: "#374151", cursor: "not-allowed", fontWeight: 700 }} />
            <small style={{ color: "#9ca3af", fontSize: 10.5 }}>🔒 definido pela tabela de planos</small>
          </div>
        );
      }
      if (c.tipo === "moeda") {
        // 💲 14/11/2026: valor no formato brasileiro ("99,90" — antes aparecia "99.9")
        const mostrar = typeof val === "number" ? formatarValorBR(val) : String(val ?? "");
        const invalido = mostrar.trim() !== "" && Number.isNaN(lerValorBR(mostrar));
        return (
          <div>{lab}
            <input data-campo-moeda={c.slug} type="text" inputMode="decimal" placeholder="0,00" value={mostrar}
              onChange={e => set(e.target.value.replace(/[^\d.,]/g, ""))}
              onBlur={() => { const n = lerValorBR(mostrar); if (n != null && !Number.isNaN(n)) set(n); }}
              style={{ ...inputStyle, ...(invalido ? { borderColor: "#fca5a5", background: "#fff7f7" } : {}) }} />
            {invalido && <small style={{ color: "#dc2626", fontSize: 10.5, fontWeight: 700 }}>Use o formato 99,90</small>}
          </div>
        );
      }
      if (c.tipo === "telefone") return <div>{lab}<input type="tel" placeholder={c.placeholder || ""} value={val} onChange={e => set(e.target.value)} style={inputStyle} /></div>;
      if (c.tipo === "dropdown") {
        const prefixoVenc = c.slug === "vencimento";
        const ehStatus = c.slug === "status_venda";
        return (
          <div>{lab}
            <select value={val} onChange={e => set(e.target.value)} style={inputStyle}>
              <option value="">Selecione...</option>
              {val && !(c.opcoes || []).includes(String(val)) && <option value={String(val)}>{String(val)} (inativo)</option>}
              {(c.opcoes || []).map(op => <option key={op} value={op}>{prefixoVenc ? `Dia ${op}` : ehStatus ? `${statusMeta(op).emoji} ${op}` : op}</option>)}
            </select>
            {ehStatus && ehReprovada(val) && motivosReprovacao && (() => {
              const atual = String(dadosCustomizadosEdit.motivo_reprovacao || "");
              return (
                <div style={{ marginTop: 8 }}>
                  <label style={{ color: "#b91c1c", fontSize: 10, textTransform: "uppercase", letterSpacing: 0.5, display: "block", marginBottom: 5, fontWeight: 700 }}>
                    Motivo da reprovação<span style={{ color: "#dc2626", marginLeft: 4 }}>*</span>
                  </label>
                  <select data-campo="motivo_reprovacao" aria-label="Motivo da reprovação" value={atual}
                    onChange={e => setDadosCustomizadosEdit(prev => ({ ...prev, motivo_reprovacao: e.target.value }))}
                    style={{ ...inputStyle, borderColor: atual ? undefined : "#fca5a5", background: atual ? undefined : "#fff7f7" }}>
                    <option value="">Selecione o motivo...</option>
                    {atual && !motivosReprovacao.includes(atual) && <option value={atual}>{atual} (inativo)</option>}
                    {motivosReprovacao.map(m => <option key={m} value={m}>{m}</option>)}
                  </select>
                  {ehMotivoOutros(atual) && (() => {
                    const detalhe = String(dadosCustomizadosEdit.motivo_reprovacao_detalhe || "");
                    return (
                      <div style={{ marginTop: 6 }}>
                        <input data-campo="motivo_reprovacao_detalhe" aria-label="Escreva o motivo da reprovação" value={detalhe} maxLength={120} autoFocus
                          placeholder="Escreva o motivo (curto e claro)"
                          onChange={e => setDadosCustomizadosEdit(prev => ({ ...prev, motivo_reprovacao_detalhe: e.target.value }))}
                          style={{ ...inputStyle, borderColor: detalhe.trim().length >= 3 ? undefined : "#fca5a5", background: detalhe.trim().length >= 3 ? undefined : "#fff7f7" }} />
                        <small style={{ color: "#9ca3af", fontSize: 10.5 }}>Vai também para as Observações da venda.</small>
                      </div>
                    );
                  })()}
                </div>
              );
            })()}
          </div>
        );
      }
      return <div>{lab}<input placeholder={c.placeholder || ""} value={val} onChange={e => set(textoLimpo(e.target.value))} style={inputStyle} /></div>;
    }

    // CUSTOM
    const val = dadosCustomizadosEdit[c.slug];
    const set = (v: any) => setDadosCustomizadosEdit(prev => ({ ...prev, [c.slug]: v }));

    if (c.tipo === "arquivo") {
      const arquivos: AnexoMeta[] = Array.isArray(val) ? val : [];
      const carregando = !!uploadandoEdit[c.slug];
      return (
        <div style={{ gridColumn: "1 / -1" }}>{lab}
          <label style={{
            display: "block", padding: "12px 14px", background: "#fafbfc",
            border: "2px dashed #93c5fd", borderRadius: 10,
            cursor: carregando ? "wait" : "pointer", textAlign: "center" as const,
          }}>
            <input type="file" multiple disabled={carregando} style={{ display: "none" }}
              onChange={(e) => { if (e.target.files && e.target.files.length > 0) { uploadArquivoEdit(c.slug, e.target.files); e.target.value = ""; } }} />
            <p style={{ color: carregando ? "#9ca3af" : "#2563eb", fontSize: 13, margin: 0, fontWeight: 700 }}>
              {carregando ? "Enviando..." : "Clique para anexar arquivos"}
            </p>
            <p style={{ color: "#9ca3af", fontSize: 11, margin: "4px 0 0" }}>Vários arquivos · até 20 MB cada</p>
          </label>
          {arquivos.length > 0 && (
            <div style={{ marginTop: 8, display: "flex", flexDirection: "column" as const, gap: 6 }}>
              {arquivos.map((a, i) => (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", background: "#ffffff", border: "1px solid #e5e7eb", borderRadius: 8 }}>
                  <span style={{ fontSize: 20 }}>{iconeArquivo(a.tipo)}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <p style={{ color: "#1f2937", fontSize: 12, margin: 0, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" as const }}>{a.nome}</p>
                    <p style={{ color: "#9ca3af", fontSize: 10, margin: "1px 0 0" }}>{formatarTamanhoArquivo(a.tamanho)}</p>
                  </div>
                  <a href={a.url} target="_blank" rel="noopener noreferrer" download style={{ color: "#2563eb", fontSize: 11, fontWeight: 600, textDecoration: "none", padding: "4px 10px", border: "1px solid #bfdbfe", borderRadius: 6 }}>Baixar</a>
                  <button type="button" onClick={() => removerAnexoEdit(c.slug, i)} style={{ background: "#fef2f2", color: "#dc2626", border: "1px solid #fecaca", borderRadius: 6, padding: "4px 10px", fontSize: 11, cursor: "pointer", fontWeight: 600 }}>Remover</button>
                </div>
              ))}
            </div>
          )}
        </div>
      );
    }

    if (c.tipo === "textarea") return <div>{lab}<textarea placeholder={c.placeholder || ""} value={val || ""} onChange={e => set(textoLimpo(e.target.value))} rows={3} style={{ ...inputStyle, resize: "vertical" as const, fontFamily: "inherit" }} /></div>;
    if (c.tipo === "numero") return <div>{lab}<input type="number" placeholder={c.placeholder || ""} value={val || ""} onChange={e => set(e.target.value)} style={inputStyle} /></div>;
    if (c.tipo === "moeda") return <div>{lab}<input type="number" step="0.01" placeholder={c.placeholder || "0,00"} value={val || ""} onChange={e => set(e.target.value)} style={inputStyle} /></div>;
    if (c.tipo === "data") {
      const txtData = val ? dataBR(val) : "";
      const copiado = copiadoSlug === `custom-${c.slug}`;
      return (
        <div>{lab}
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <input type="date" value={val ? String(val).slice(0, 10) : ""} onChange={e => set(e.target.value)} style={{ ...inputStyle, flex: 1 }} />
            <button type="button" onClick={() => txtData && copiarValor(`custom-${c.slug}`, txtData)}
              title={txtData ? `Copiar ${txtData}` : "Sem data pra copiar"}
              style={{ background: copiado ? "#f0fdf4" : "#eff6ff", color: copiado ? "#16a34a" : "#2563eb", border: `1px solid ${copiado ? "#bbf7d0" : "#bfdbfe"}`, borderRadius: 8, padding: "8px 10px", fontSize: 12, cursor: "pointer", fontWeight: 700, whiteSpace: "nowrap", flexShrink: 0 }}>
              {copiado ? "✓" : "📋"}
            </button>
          </div>
        </div>
      );
    }
    if (c.tipo === "dropdown") return (
      <div>{lab}<select aria-label={c.label} value={val || ""} onChange={e => set(e.target.value)} style={inputStyle}>
        <option value="">Selecione...</option>
        {/* 13/11/2026: valor gravado que não está mais na lista (ex.: plano inativado) continua visível */}
        {val && !(c.opcoes || []).includes(String(val)) && <option value={String(val)}>{String(val)} (inativo)</option>}
        {(c.opcoes || []).map((op, i) => <option key={i} value={op}>{op}</option>)}
      </select></div>
    );
    if (c.tipo === "checkbox") {
      const marcado = val === true;
      return (
        <div>{lab}
          <label style={{
            display: "flex", alignItems: "center", gap: 10,
            padding: "9px 14px",
            background: marcado ? "#f0fdf4" : "#ffffff",
            borderRadius: 10,
            border: `1px solid ${marcado ? "#bbf7d0" : "#e5e7eb"}`,
            cursor: "pointer",
            transition: "all 0.15s",
          }}>
            <input type="checkbox" checked={marcado} onChange={e => set(e.target.checked)} style={{ accentColor: "#16a34a", width: 16, height: 16, cursor: "pointer" }} />
            <span style={{ color: marcado ? "#16a34a" : "#6b7280", fontSize: 13, fontWeight: 600 }}>{marcado ? "Sim" : "Não"}</span>
          </label>
        </div>
      );
    }
    // 🏷️ PDV/equipe, fila e etiqueta: select mostrando o NOME (não o id cru)
    if ((c.tipo as string) === "equipe" || (c.tipo as string) === "fila" || (c.tipo as string) === "etiqueta") {
      const lista = (c.tipo as string) === "equipe" ? equipesParaNome
        : (c.tipo as string) === "fila" ? filas
        : etiquetas;
      const temOpcao = lista.some((o: any) => String(o.id) === String(val ?? ""));
      return (
        <div>{lab}
          <select value={val ?? ""} onChange={e => set(e.target.value)} style={inputStyle}>
            <option value="">Selecione...</option>
            {lista.map((o: any) => <option key={o.id} value={String(o.id)}>{o.nome}</option>)}
            {val != null && String(val) !== "" && !temOpcao && (
              <option value={String(val)}>{nomePorId(lista as any, val) || `#${val}`}</option>
            )}
          </select>
        </div>
      );
    }
    if ((c.tipo as string) === "usuario") {
      return (
        <div>{lab}
          <select value={val ?? ""} onChange={e => set(e.target.value)} style={inputStyle}>
            <option value="">Selecione...</option>
            {usuarios.map(u => <option key={u.email} value={u.email}>{u.nome}</option>)}
          </select>
        </div>
      );
    }
    return <div>{lab}<input placeholder={c.placeholder || ""} value={val || ""} onChange={e => set(textoLimpo(e.target.value))} style={inputStyle} /></div>;
  };

  // 🔎 12/11/2026 — ÍNDICE DE BUSCA: o texto pesquisável de cada venda (os MESMOS campos
  //    de sempre: dados do cliente, vendedor, status, suporte, desconto e campos custom)
  //    é montado UMA vez quando os dados mudam, e não a cada busca. Antes, cada busca
  //    recalculava suporte/desconto/nome do vendedor das ~10 mil vendas.
  //    Equivalência com a regra antiga (campo a campo):
  //      • texto: cada campo em minúsculas, unidos por \u0000 — "includes" num campo
  //        equivale a "includes" na junção, pois a busca nunca contém \u0000;
  //      • dígitos: só os dígitos de cada campo, unidos por "|" (não é dígito), então um
  //        trecho de dígitos nunca "atravessa" de um campo para outro.
  const SEP_BUSCA = "\u0000";
  const indiceBusca = useMemo(() => {
    const m = new Map<Proposta, { texto: string; digitos: string }>();
    for (const p of propostas) {
      const campos: (string | null | undefined)[] = [
        p.nome, p.cpf, p.rg, p.email, p.endereco, p.cidade, p.estado, p.cep,
        p.telefone1, p.telefone2, p.telefone3, p.operadora, p.plano,
        nomeVendedor(p.vendedor), p.status_venda,
      ];
      const suporte = suporteDaProposta(p);
      const desconto = descontoDaProposta(p);
      campos.push(suporte.meta.label, suporte.ultimo?.status, suporte.ultimo?.observacoes, suporte.ultimo?.pendencia, suporte.ultimo?.solucao);
      campos.push(desconto.meta.label, desconto.bruto != null ? String(desconto.bruto) : "");
      if (p.dados_customizados) {
        for (const v of Object.values(p.dados_customizados)) {
          if (v != null && typeof v !== "object") campos.push(String(v));
        }
      }
      const textos: string[] = [];
      const digitos: string[] = [];
      for (const c of campos) {
        if (!c) continue;
        const s = String(c);
        textos.push(s.toLowerCase());
        const d = s.replace(/\D/g, "");
        if (d) digitos.push(d);
      }
      m.set(p, { texto: textos.join(SEP_BUSCA), digitos: digitos.join("|") });
    }
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propostas, usuarios, camposUnificados, chamadosSuportePorProposta]);

  // 🧱 BASE do recorte: visibilidade + PDV + fila + status + busca + datas.
  //    NÃO inclui os filtros de coluna (esses entram depois). Serve de fonte
  //    tanto pra lista final quanto pras OPÇÕES dos dropdowns de filtro (facetado).
  const propostasNoEscopo = useMemo(() => propostas
    // 👁️ Recorte de visibilidade — HIERARQUIA:
    //   • Administrador / Dono / Super / "Ver todas"   → todas as vendas.
    //   • "Ver vendas do PDV/equipe" (Diretor/Gerente) → vendas do próprio PDV (equipe_id_criador == minha equipe).
    //   • "Ver vendas da própria fila" (Supervisor)    → vendas cujo VENDEDOR está na mesma fila que a minha.
    //   • Atendente (nenhuma acima)                    → só as próprias.
    //   A comparação geral entre todos fica só no Dashboard.
    .filter(p => {
      if (veTudo) return true;
      if (vendaEhDoUsuarioLogado(p)) return true; // venda atribuída ao usuário aparece mesmo se foi criada por admin/backoffice
      if (veEquipe && vendaPertenceMinhaEquipe(p)) return true;
      if (veFila && vendaPertenceMinhaFila(p)) return true;
      return false;
    })
    // 🔒 Seletor de PDV do topo: considera o PDV gravado na venda E o PDV do vendedor.
    //    Assim venda criada por admin/backoffice para outro login aparece na equipe certa.
    .filter(p => !equipeId || idsEquipeDaProposta(p).includes(String(equipeId)))
    // 🎚️ Seletor de FILA: considera a fila gravada e, principalmente, a fila do vendedor atribuído.
    .filter(p => !filaFiltro || idsFilaDaProposta(p).includes(String(filaFiltro)))
    .filter(p => !filaOperacionalFiltro || idsFilaOperacionalDaProposta(p).includes(String(filaOperacionalFiltro)))
    .filter(p => filtroStatus === "todos" || p.status_venda === filtroStatus)
    .filter(p => filtroSuporte === "todos" || suporteDaProposta(p).tipo === filtroSuporte)
    .filter(p => filtroDesconto === "todos" || descontoDaProposta(p).ativo === (filtroDesconto === "ativo"))
    .filter(p => {
      // 🔎 Busca geral: varre QUALQUER dado do cliente (nome, cpf, telefones,
      //    email, endereço, cidade, rg, vendedor e todos os campos customizados).
      if (!buscaDebounced || tamanhoBusca(buscaDebounced) < MIN_BUSCA) return true; // 🔎 só com 3+ letras/números
      const q = buscaDebounced.toLowerCase().trim();
      const soDigitos = q.replace(/\D/g, "");
      // usa o índice pré-montado (mesmos campos e mesma regra de antes — ver indiceBusca)
      const idx = indiceBusca.get(p);
      if (!idx) return false;
      if (q === "") return idx.texto !== ""; // busca só com espaços: regra antiga = "tem algum campo preenchido"
      if (idx.texto.includes(q)) return true;
      // pra telefone/cpf: compara só os dígitos (ignora máscara/espaços)
      if (soDigitos.length >= 3 && idx.digitos.includes(soDigitos)) return true;
      return false;
    })
    .filter(p => {
      // 🔎 Se há busca por nome/CPF/vendedor, IGNORA o filtro de data —
      //    procura em qualquer período. Sem busca, o filtro de data vale normal.
      if (tamanhoBusca(buscaDebounced) >= MIN_BUSCA) return true;
      if (!filtroDataInicio && !filtroDataFim) return true;
      // passa se a DATA DA PROPOSTA *ou* a data de CADASTRO (created_at, em hora
      // local) cair no período — venda que subiu hoje nunca some do "Hoje"
      const dentro = (d: string) => !!d
        && (!filtroDataInicio || d >= filtroDataInicio)
        && (!filtroDataFim || d <= filtroDataFim);
      const dProp = p.data_proposta || "";
      let dCad = "";
      try { if (p.created_at) dCad = isoLocal(new Date(p.created_at)); } catch { dCad = ""; }
      return dentro(dProp) || dentro(dCad);
    })
    // 🕘 Filtro por data da ÚLTIMA MODIFICAÇÃO (updated_at; sem edição, vale o cadastro)
    .filter(p => {
      if (filtroModif === "qualquer") return true;
      const ts = p.updated_at || p.created_at;
      if (!ts) return false;
      let d = "";
      try { d = isoLocal(new Date(ts)); } catch { return false; }
      const hoje = new Date();
      if (filtroModif === "hoje") return d === isoLocal(hoje);
      const ini = new Date(hoje);
      ini.setDate(ini.getDate() - (filtroModif === "7d" ? 6 : 29));
      return d >= isoLocal(ini) && d <= isoLocal(hoje);
    })
    ,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [propostas, podeVerTudo, veTudo, veEquipe, veFila, minhaFila, minhaEquipe, minhasEquipesAcesso, meuPerfilVendas, userEmail, equipeId, filaFiltro, filaOperacionalFiltro, filtroStatus, filtroSuporte, filtroDesconto, buscaDebounced, filtroDataInicio, filtroDataFim, filtroModif, usuarios, camposUnificados, chamadosSuportePorProposta, indiceBusca]
  );

  // 🔎 Lista FINAL = base no escopo + filtros de coluna (a linha "filtrar..." de cada coluna)
  const propostasFiltradas = useMemo(
    () => propostasNoEscopo.filter(p => passaFiltrosColuna(p)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [propostasNoEscopo, filtrosColuna, camposUnificados, usuarios]
  );

  // 📊 Colunas a renderizar
  const COLUNAS_LEGADO = ["nome", "cpf", "vendedor", "plano", "valor_plano", "status_venda", "data_proposta"];
  const colunasTabelaTodas = slugsNaLista.size > 0
    ? camposUnificados.filter(c => slugsNaLista.has(c.slug))
    : camposUnificados.filter(c => COLUNAS_LEGADO.includes(c.slug));
  // 🧩 14/11/2026: colunas que viram uma linha embaixo de outra (lista mais enxuta).
  //    Só junta quando as duas estão na lista; os filtros das colunas juntadas ficam empilhados na coluna principal.
  //    • Vendedor  ← Equipe (campo personalizado "equipe")
  //    • Nome      ← CPF · UF
  //    • Plano     ← Valor do plano
  const AGRUPAR_COLUNAS: { principal: string[]; juntas: { slug: string; fixo: boolean; rotulo: string }[] }[] = [
    { principal: ["vendedor"], juntas: [{ slug: "equipe", fixo: false, rotulo: "Equipe: todas" }] },
    //    • Nome      ← OS (19/11/2026): a coluna OS sai da lista; só o FILTRO dela fica aqui (não aparece na célula)
    //    • Nome      ← Observações (19/11/2026): a coluna sai; o 💬 aparece do lado do nome do cliente
    { principal: ["nome"], juntas: [{ slug: "cpf", fixo: true, rotulo: "CPF" }, { slug: "estado", fixo: true, rotulo: "UF: todas" }, { slug: "infra", fixo: false, rotulo: "Infra: todas" }, { slug: "os", fixo: false, rotulo: "OS" }, { slug: "observacoes", fixo: false, rotulo: "Observação" }] },
    { principal: ["plano_escolhido", "plano"], juntas: [{ slug: "valor_plano", fixo: true, rotulo: "Valor: todos" }] },
    //    • Status    ← Agendamento (dia + período). Instalação: coluna sai da lista, só o filtro fica aqui.
    //                ← Cancelamento (15/11/2026): a data aparece embaixo do selo só quando a venda está cancelada.
    { principal: ["status_venda"], juntas: [{ slug: "data_agendamento", fixo: true, rotulo: "Agendamento" }, { slug: "data_instalacao", fixo: true, rotulo: "Instalação" }, { slug: "data_cancelamento", fixo: true, rotulo: "Cancelamento" }] },
  ];
  const colunasJuntas = new Map<string, { col: CampoUnificado; rotulo: string }[]>();
  for (const g of AGRUPAR_COLUNAS) {
    const principal = g.principal.map(sl => colunasTabelaTodas.find(c => c.slug === sl)).find(Boolean);
    if (!principal) continue;
    const juntas = g.juntas
      .map(j => ({ col: colunasTabelaTodas.find(c => c.slug === j.slug && (c.origem === "fixo") === j.fixo), rotulo: j.rotulo }))
      .filter(j => j.col && j.col !== principal) as { col: CampoUnificado; rotulo: string }[];
    if (juntas.length) colunasJuntas.set(principal.slug, juntas);
  }
  const opcoesMotivoFiltro = (() => {
    const set = new Set<string>(motivosReprovacao || []);
    for (const p of propostasNoEscopo) { const m = ehReprovada(p.status_venda) ? String(p.dados_customizados?.motivo_reprovacao || "").trim() : ""; if (m) set.add(m); }
    return [...set];
  })();
  const colunasEscondidas = new Set([...colunasJuntas.values()].flat().map(j => j.col));
  const colunaEquipeJunto = colunasJuntas.get("vendedor")?.[0]?.col || null;
  const colunasTabela = colunasTabelaTodas.filter(c => !colunasEscondidas.has(c));

  // 🕘 Coluna FIXA "Última alteração" — entra SEMPRE, colada na Data da Proposta
  //    (se a Data da Proposta não estiver visível, vira a primeira coluna)
  const COL_ULT_ALT: any = { slug: "__ultima_alteracao", label: "🕘 Última Alteração", origem: "fixo", especial: "ultima" };
  const ultimaNaData = colunasTabela.some(c => c.slug === "data_proposta");
  const COL_SUPORTE: any = { slug: "__suporte", label: "Suporte", origem: "fixo", especial: "suporte" };
  const colunasRenderTodas: any[] = (() => {
    const arr: any[] = [...colunasTabela];
    // 🕘 14/11/2026: com a Data da venda na lista, a última alteração vai para baixo dela (mesma coluna)
    if (!ultimaNaData) arr.unshift(COL_ULT_ALT);
    // 🛟 14/11/2026: coluna Suporte saiu da lista (pedido do usuário). O filtro "Suporte: Todos / Ativo / …"
    //    da barra de cima continua; COL_SUPORTE fica definido para voltar fácil se precisar.
    void COL_SUPORTE;
    return arr;
  })();
  // 🏢 19/11/2026: coluna PDV só aparece quando, nas vendas da lista (período/filtros escolhidos), há algum
  //    PDV diferente do padrão "UNITA TELECOM" (ex.: "UNITA GYN" em set/out). Com filtro de PDV ativo ela
  //    continua aparecendo (para dar para limpar). O Excel continua saindo com a coluna PDV.
  const PDV_PADRAO = "UNITA TELECOM";
  const ehColunaPdv = (c: any) => c.origem !== "fixo" && c.slug === "pdv";
  const colunaPdv = colunasRenderTodas.find(ehColunaPdv);
  const mostrarColunaPdv = !colunaPdv
    || [colunaPdv.slug, `${colunaPdv.slug}__de`, `${colunaPdv.slug}__ate`].some(k => !!filtrosColuna[k])
    || propostasFiltradas.some(p => {
      const val = p.dados_customizados?.[colunaPdv.slug];
      if (val === null || val === undefined || String(val).trim() === "") return false;
      const nome = colunaPdv.tipo === "equipe" ? nomePorId(equipesParaNome, val) : String(val);
      return textoLimpo(String(nome || val)).trim() !== PDV_PADRAO;
    });
  const colunasRender: any[] = mostrarColunaPdv ? colunasRenderTodas : colunasRenderTodas.filter(c => !ehColunaPdv(c));

  // 🔽 14/11/2026: filtros de coluna abrem num balão pelo funil ao lado do nome (antes: linha fixa embaixo do cabeçalho).
  //    Quais chaves de filtrosColuna pertencem a cada coluna (inclui as colunas juntadas e o motivo da reprovação).
  const filtroConta = (k: string): boolean => {
    const v = filtrosColuna[k]; if (!v) return false;
    const campo = camposUnificados.find(x => x.slug === k);
    return !campo || !campoDeDigitar(campo) || tamanhoBusca(v) >= MIN_BUSCA;
  };
  const chavesFiltroDaColuna = (c: any): string[] => {
    if (c.especial === "ultima" || (c.slug === "data_proposta" && ultimaNaData && c.origem === "fixo")) {
      const ult = ["__ultima_alteracao__de", "__ultima_alteracao__ate", "__alterado_por"];
      return c.especial === "ultima" ? ult : [c.slug, `${c.slug}__de`, `${c.slug}__ate`, ...ult];
    }
    if (c.especial === "suporte") return ["__suporte"];
    const de = (x: any) => [x.slug, `${x.slug}__de`, `${x.slug}__ate`];
    const lista = [...de(c), ...(colunasJuntas.get(c.slug) || []).flatMap(j => de(j.col))];
    if (c.slug === "status_venda") lista.push("__motivo_reprovacao");
    for (const k of EXTRAS_FILTRO[c.slug] || []) lista.push(k);
    // 19/11/2026: filtros extras das colunas juntadas vão junto (ex.: "Com/Sem OS" no funil do Nome)
    for (const j of colunasJuntas.get(c.slug) || []) for (const k of EXTRAS_FILTRO[j.col.slug] || []) lista.push(k);
    return lista;
  };
  // filtros extras por coluna (chaves "__…" tratadas em passaUmFiltroColuna)
  const EXTRAS_FILTRO: Record<string, string[]> = {
    plano_escolhido: ["__categoria_plano", "__forma_pagamento", "__movel_status", "__movel_tipo", "__movel_chip"],
    plano: ["__categoria_plano", "__forma_pagamento", "__movel_status", "__movel_tipo", "__movel_chip"],
    os: ["__os_preenchida"], observacoes: ["__obs_preenchida"], nome: ["__tipo_pessoa"], vendedor: ["__situacao_vendedor"],
  };
  const selectExtra = (chave: string, rotulo: string, opcoes: [string, string][]) => (
    <div key={chave} style={{ display: "grid", gap: 3 }}>
      <span style={{ fontSize: 9.5, fontWeight: 800, color: "#64748b", textTransform: "uppercase", letterSpacing: 0.4, marginTop: 2 }}>{rotulo}</span>
      <select className="u-select u-select--sm" data-filtro={chave.replace(/^__/, "")} aria-label={`Filtrar ${rotulo}`} value={filtrosColuna[chave] || ""} onChange={e => setarFiltroColuna(chave, e.target.value)} style={filtroInputStyle}>
        <option value="">Todos</option>
        {opcoes.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
    </div>
  );
  const filtrosExtrasDaColuna = (c: any): ReactNode => {
    if (c.especial === "ultima" || (c.slug === "data_proposta" && ultimaNaData && c.origem === "fixo")) {
      const emails = new Set<string>();
      for (const p of propostasNoEscopo) if (p.atualizado_por) emails.add(String(p.atualizado_por).toLowerCase());
      const ops = [...emails].map(e => [e, nomeVendedor(e)] as [string, string]).sort((a, b) => a[1].localeCompare(b[1], "pt-BR"));
      return selectExtra("__alterado_por", "Alterado por", [["__nunca", "Nunca alterada"], ...ops]);
    }
    const extras = [...(EXTRAS_FILTRO[c.slug] || []), ...(colunasJuntas.get(c.slug) || []).flatMap(j => EXTRAS_FILTRO[j.col.slug] || [])];
    return <>{extras.map(k =>
      k === "__categoria_plano" ? selectExtra(k, "Categoria", [["fibra", "Fibra"], ["combo", "Combo (fibra + pós)"], ["__sem", "Sem categoria"]])
      : k === "__forma_pagamento" ? selectExtra(k, "Forma de pagamento", [["dacc", "DACC (débito automático)"], ["boleto", "Boleto"], ["__sem", "Não informada"]])
      : k === "__movel_status" ? selectExtra(k, "📱 Status do móvel (combo)", [...MOVEL_STATUS.map(s => [s, s[0] + s.slice(1).toLowerCase()] as [string, string]), ["__sem", "Não informado"]])
      : k === "__movel_tipo" ? selectExtra(k, "📱 Tipo da linha (combo)", [...MOVEL_TIPO.map(s => [s, s[0] + s.slice(1).toLowerCase()] as [string, string]), ["__sem", "Não informado"]])
      : k === "__movel_chip" ? selectExtra(k, "📱 Chip (combo)", [["FÍSICO", "Físico"], ["E-SIM DIGITAL", "E-SIM Digital"], ["__sem", "Não informado"]])
      : k === "__os_preenchida" ? selectExtra(k, "OS", [["com", "Com OS"], ["sem", "Sem OS"]])
      : k === "__obs_preenchida" ? selectExtra(k, "Observação", [["com", "Com observação"], ["sem", "Sem observação"]])
      : k === "__tipo_pessoa" ? selectExtra(k, "Tipo", [["cpf", "CPF (pessoa física)"], ["cnpj", "CNPJ (empresa)"]])
      : k === "__situacao_vendedor" ? selectExtra(k, "Situação do vendedor", [["ativo", "Ativo"], ["inativo", "Inativo"], ["sem_cadastro", "Sem cadastro"]])
      : null)}</>;
  };
  const conteudoFiltroColuna = (c: any): ReactNode => (
    (c.slug === "data_proposta" && ultimaNaData && c.origem === "fixo")
      ? (
        <div style={{ display: "grid", gap: 4 }}>
          <span style={{ fontSize: 9.5, fontWeight: 800, color: "#64748b", textTransform: "uppercase", letterSpacing: 0.4 }}>Data da venda</span>
          {renderFiltroColuna(c)}
          <span style={{ fontSize: 9.5, fontWeight: 800, color: "#64748b", textTransform: "uppercase", letterSpacing: 0.4, marginTop: 4 }}>Última alteração</span>
          <div data-filtro-data="__ultima_alteracao">
            <IntervaloDatas de={filtrosColuna["__ultima_alteracao__de"] ?? ""} ate={filtrosColuna["__ultima_alteracao__ate"] ?? ""} larguraTotal ariaLabel="Período da última alteração"
              onChange={(a, b) => { setarFiltroColuna("__ultima_alteracao__de", a); setarFiltroColuna("__ultima_alteracao__ate", b); }} />
          </div>
        </div>
      )
    : c.especial === "ultima"
                      ? (
                        <div style={{ display: "flex", flexDirection: "column", gap: 3 }} data-filtro-data="__ultima_alteracao">
                          <IntervaloDatas de={filtrosColuna["__ultima_alteracao__de"] ?? ""} ate={filtrosColuna["__ultima_alteracao__ate"] ?? ""} larguraTotal ariaLabel="Período da última alteração"
                            onChange={(a, b) => { setarFiltroColuna("__ultima_alteracao__de", a); setarFiltroColuna("__ultima_alteracao__ate", b); }} />
                        </div>
                      )
                      : c.especial === "suporte"
                        ? (() => {
                          const valSup = filtrosColuna["__suporte"] ?? "";
                          const metaSup = valSup ? SUPORTE_STATUS_META[valSup] : { cor: "#2563eb", bg: "#eff6ff", border: "#bfdbfe" };
                          return (
                            <select className="u-select u-select--sm" value={valSup} onChange={e => setarFiltroColuna("__suporte", e.target.value)}
                              style={{
                                ...filtroInputStyle,
                                background: metaSup.bg,
                                color: metaSup.cor,
                                borderColor: metaSup.border,
                                fontWeight: 800,
                              }}>
                              <option value="">Todos</option>
                              <option value="ativo">Ativo</option>
                              <option value="pendente">Pendente</option>
                              <option value="finalizado">Finalizado</option>
                              <option value="sem">Sem suporte</option>
                            </select>
                          );
                        })()
                      : c.slug === "status_venda"
                        ? <div style={{ display: "grid", gap: 4 }}>
                            {renderFiltroColuna(c)}
                            {motivosReprovacao && <select className="u-select u-select--sm" data-filtro="motivo_reprovacao" aria-label="Filtrar motivo da reprovação" value={filtrosColuna.__motivo_reprovacao || ""}
                              onChange={e => setarFiltroColuna("__motivo_reprovacao", e.target.value)} style={filtroInputStyle}>
                              <option value="">Motivo: todos</option>
                              <option value="__sem">Reprovada sem motivo</option>
                              {opcoesMotivoFiltro.map(m => <option key={m} value={m}>{m}</option>)}
                            </select>}
                            {(colunasJuntas.get(c.slug) || []).map(j => <div key={j.col.slug}>{renderFiltroColuna(j.col, j.rotulo)}</div>)}
                          </div>
                      : colunasJuntas.has(c.slug)
                        ? <div style={{ display: "grid", gap: 4 }}>
                            {renderFiltroColuna(c, c.slug === "vendedor" ? "Vendedor: todos" : c.slug === "nome" ? "Nome" : "Plano: todos")}
                            {colunasJuntas.get(c.slug)!.map(j => <div key={j.col.slug}>{renderFiltroColuna(j.col, j.rotulo)}</div>)}
                          </div>
                        : renderFiltroColuna(c)
  );

  // 📱 14/11/2026: filtros gerais da barra de cima viram funções — no computador ficam na barra,
  //    no celular vão para o bloco "Geral" do painel Filtros (a barra fica só com busca + período).
  const elFiltroStatus = () => (
    <select className="u-select" value={filtroStatus} onChange={e => setFiltroStatus(e.target.value)} style={{ ...inputStyle, maxWidth: 220 }}
      disabled={!cargaCompleta} title={!cargaCompleta ? "Aguarde: carregando as demais vendas" : undefined}>
      <option value="todos">Status: Todos</option>
      {statusOpcoesFiltro.map(s => <option key={s} value={s}>{statusMeta(s).emoji} {s}</option>)}
    </select>
  );
  const elFiltroSuporte = () => (
    <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
      {([
        { k: "todos", l: "Suporte: Todos", cor: "#2563eb", bg: "#eff6ff", border: "#bfdbfe" },
        { k: "ativo", l: "Ativo", cor: SUPORTE_STATUS_META.ativo.cor, bg: SUPORTE_STATUS_META.ativo.bg, border: SUPORTE_STATUS_META.ativo.border },
        { k: "pendente", l: "Pendente", cor: SUPORTE_STATUS_META.pendente.cor, bg: SUPORTE_STATUS_META.pendente.bg, border: SUPORTE_STATUS_META.pendente.border },
        { k: "finalizado", l: "Finalizado", cor: SUPORTE_STATUS_META.finalizado.cor, bg: SUPORTE_STATUS_META.finalizado.bg, border: SUPORTE_STATUS_META.finalizado.border },
        { k: "sem", l: "Sem suporte", cor: SUPORTE_STATUS_META.sem.cor, bg: SUPORTE_STATUS_META.sem.bg, border: SUPORTE_STATUS_META.sem.border },
      ] as { k: "todos" | "ativo" | "pendente" | "finalizado" | "sem"; l: string; cor: string; bg: string; border: string }[]).map(o => {
        const at = filtroSuporte === o.k;
        return (
          <button key={o.k} onClick={() => setFiltroSuporte(o.k)}
            style={{
              background: at ? o.cor : o.bg,
              color: at ? "#ffffff" : o.cor,
              border: `1px solid ${at ? o.cor : o.border}`,
              borderRadius: 20,
              padding: "7px 13px",
              fontSize: 12,
              fontWeight: 800,
              cursor: "pointer",
              whiteSpace: "nowrap",
              boxShadow: at ? `0 4px 10px ${o.cor}30` : "none",
            }}>
            {o.l}
          </button>
        );
      })}
    </div>
  );
  const elFiltroDesconto = () => (
    <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
      {([
        { k: "todos", l: DESCONTO_META.todos.label, cor: DESCONTO_META.todos.cor, bg: DESCONTO_META.todos.bg, border: DESCONTO_META.todos.border },
        { k: "ativo", l: "Ativo", cor: DESCONTO_META.ativo.cor, bg: DESCONTO_META.ativo.bg, border: DESCONTO_META.ativo.border },
        { k: "sem", l: "Sem desconto", cor: DESCONTO_META.sem.cor, bg: DESCONTO_META.sem.bg, border: DESCONTO_META.sem.border },
      ] as { k: "todos" | "ativo" | "sem"; l: string; cor: string; bg: string; border: string }[]).map(o => {
        const at = filtroDesconto === o.k;
        return (
          <button key={o.k} onClick={() => setFiltroDesconto(o.k)}
            style={{
              background: at ? o.cor : o.bg,
              color: at ? "#ffffff" : o.cor,
              border: `1px solid ${at ? o.cor : o.border}`,
              borderRadius: 20,
              padding: "7px 13px",
              fontSize: 12,
              fontWeight: 800,
              cursor: "pointer",
              whiteSpace: "nowrap",
              boxShadow: at ? `0 4px 10px ${o.cor}30` : "none",
            }}>
            {o.l}
          </button>
        );
      })}
    </div>
  );
  const elFiltroModif = () => (
    <select className="u-select" value={filtroModif} onChange={e => setFiltroModif(e.target.value as "qualquer" | "hoje" | "7d" | "30d")}
      style={{ ...inputStyle, maxWidth: 250, borderColor: filtroModif !== "qualquer" ? "#bfdbfe" : "#e5e7eb", background: filtroModif !== "qualquer" ? "#eff6ff" : "#ffffff", fontWeight: filtroModif !== "qualquer" ? 700 : 400 }}>
      <option value="qualquer">🕘 Modificação: qualquer data</option>
      <option value="hoje">🕘 Modificadas hoje</option>
      <option value="7d">🕘 Modificadas nos últimos 7 dias</option>
      <option value="30d">🕘 Modificadas nos últimos 30 dias</option>
    </select>
  );
  const totalFiltrosGerais = (filtroStatus !== "todos" ? 1 : 0) + (filtroSuporte !== "todos" ? 1 : 0) + (filtroDesconto !== "todos" ? 1 : 0) + (filtroModif !== "qualquer" ? 1 : 0);

  // 📱 14/11/2026 — CELULAR: cada venda é um cartão em 3 colunas
  //    [dados: cliente, CPF | UF | Infra, plano + valor | forma, vendedor · equipe, data]  [status + motivo + agendamento]  [ver / editar / lixeira]
  //    Usa os MESMOS desenhos das células da tabela (renderCelulaTabela), então o que aparece é igual ao computador.
  //    Os filtros dos funis ficam no painel "Filtros" (o cabeçalho da tabela não existe no celular).
  const colunaLista = (...slugs: string[]) => slugs.map(sl => colunasTabelaTodas.find(c => c.slug === sl)).find(Boolean) || null;
  const totalFiltrosColuna = colunasRender.reduce((t: number, c: any) => t + chavesFiltroDaColuna(c).filter(filtroConta).length, 0);
  const totalFiltrosCelular = () => totalFiltrosColuna + totalFiltrosGerais;
  const renderListaCelular = (): ReactNode => {
    const cNome = colunaLista("nome"), cPlano = colunaLista("plano_escolhido", "plano"), cVend = colunaLista("vendedor");
    const cStatus = colunaLista("status_venda"), cData = colunaLista("data_proposta");
    const btnAcao = (bg: string, cor: string, borda: string): React.CSSProperties => ({ background: bg, color: cor, border: `1px solid ${borda}`, borderRadius: 10, width: 38, height: 38, fontSize: 15, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", padding: 0 });
    return (
      <div data-lista-celular="1" style={{ display: "grid", gap: 10, paddingBottom: 96 }}>
        <style>{`
          [data-lista-celular] .vc-dados span { white-space: normal !important; }
          [data-lista-celular] .vc-dados [data-cpf-uf], [data-lista-celular] .vc-dados [data-cpf-uf] span { white-space: nowrap !important; }
          [data-lista-celular] .vc-status span { white-space: normal !important; }
          [data-lista-celular] .vc-status [data-motivo-reprovacao] { max-width: 118px !important; }
        `}</style>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 48px", gap: 8 }}>
        <button type="button" data-btn-filtros-celular="1" onClick={() => setFiltrosCelularAbertos(true)}
          style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, background: totalFiltrosCelular() ? "#2563eb" : "#fff", color: totalFiltrosCelular() ? "#fff" : "#2563eb",
            border: "1px solid #bfdbfe", borderRadius: 12, padding: "11px 14px", fontSize: 14, fontWeight: 800, cursor: "pointer" }}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill={totalFiltrosCelular() ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 5h18l-7 8.5V19l-4 2v-7.5L3 5z" /></svg>
          Filtros{totalFiltrosCelular() ? ` (${totalFiltrosCelular()})` : ""}
        </button>
        <button type="button" onClick={recarregarTudo} disabled={atualizando} aria-label="Atualizar vendas" title="Atualizar"
          style={{ border: "1px solid #bfdbfe", background: "#fff", color: "#2563eb", borderRadius: 12, fontSize: 18, cursor: atualizando ? "wait" : "pointer" }}>
          <span style={{ display: "inline-block", animation: atualizando ? "giraAtualiza 0.8s linear infinite" : "none" }}>🔄</span>
        </button>
        </div>
        {(telaCarregando || aguardandoTudo) ? (
          <div style={{ ...cardStyle, padding: 28, textAlign: "center", color: "#6b7280", fontSize: 13 }}>⏳ Carregando...</div>
        ) : propostasFiltradas.length === 0 ? (
          <div style={{ ...cardStyle, padding: 28, textAlign: "center", color: "#6b7280", fontSize: 13 }}>
            {busca || filtroStatus !== "todos" || totalFiltrosColuna ? "Nenhum resultado pros filtros" : podeVerTudo ? "Nenhuma proposta cadastrada ainda" : "Você ainda não cadastrou nenhuma proposta"}
          </div>
        ) : propostasPagina.map(v => (
          <div key={v.id} data-cartao-venda={v.id}
            style={{ ...cardStyle, padding: 12, display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto 38px", gap: 10, alignItems: "start" }}>
            <div className="vc-dados" style={{ display: "grid", gap: 6, minWidth: 0 }}>
              {cNome && <div>{renderCelulaTabela(cNome, v)}</div>}
              {cPlano && <div>{renderCelulaTabela(cPlano, v)}</div>}
              {cVend && <div>{renderCelulaTabela(cVend, v)}</div>}
              {cData && <div style={{ fontSize: 11 }}>{renderCelulaTabela(cData, v)}{linhaUltimaAlteracao(v)}</div>}
            </div>
            <div className="vc-status" style={{ maxWidth: 124 }}>{cStatus ? renderCelulaTabela(cStatus, v) : null}</div>
            <div style={{ display: "grid", gap: 6 }}>
              <button onClick={() => setPropostaVisualizando(v)} title="Visualizar" aria-label={`Ver venda de ${v.nome}`} style={btnAcao("#ecfeff", "#0891b2", "#a5f3fc")}>👁️</button>
              {podeExcluir && <button onClick={() => excluir(v)} title="Excluir" aria-label={`Excluir venda de ${v.nome}`} style={btnAcao("#fef2f2", "#dc2626", "#fecaca")}>🗑️</button>}
            </div>
          </div>
        ))}
      </div>
    );
  };
  // 📱 painel de filtros do celular: os mesmos filtros dos funis, um bloco por coluna
  const renderPainelFiltrosCelular = (): ReactNode => {
    if (!filtrosCelularAbertos) return null;
    const colunas = colunasRender.filter((c: any) => c.slug !== "__acoes");
    return (
      <div onClick={() => setFiltrosCelularAbertos(false)} style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.45)", zIndex: 2060, display: "flex", alignItems: "flex-end" }}>
        <div onClick={e => e.stopPropagation()} role="dialog" aria-label="Filtros" data-painel-filtros-celular="1"
          style={{ background: "#fff", width: "100%", maxHeight: "85vh", borderRadius: "18px 18px 0 0", display: "flex", flexDirection: "column", boxShadow: "0 -10px 30px rgba(0,0,0,0.15)" }}>
          <div style={{ padding: "14px 16px", borderBottom: "1px solid #e5e7eb", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <b style={{ fontSize: 16, color: "#1f2937" }}>Filtros{totalFiltrosCelular() ? ` (${totalFiltrosCelular()})` : ""}</b>
            <button type="button" onClick={() => setFiltrosCelularAbertos(false)} aria-label="Fechar filtros" style={{ border: "none", background: "#f3f4f6", borderRadius: 10, width: 36, height: 36, fontSize: 18, cursor: "pointer" }}>×</button>
          </div>
          <div style={{ overflowY: "auto", padding: "8px 16px", display: "grid", gap: 8 }}>
            <details data-grupo-filtro="__geral" open style={{ border: `1px solid ${totalFiltrosGerais ? "#93c5fd" : "#e5e7eb"}`, borderRadius: 12, padding: "10px 12px", background: totalFiltrosGerais ? "#f8fbff" : "#fff" }}>
              <summary style={{ cursor: "pointer", fontSize: 13, fontWeight: 800, color: "#374151", listStyle: "revert" }}>
                Geral{totalFiltrosGerais ? <span style={{ marginLeft: 8, background: "#2563eb", color: "#fff", borderRadius: 999, padding: "1px 7px", fontSize: 11 }}>{totalFiltrosGerais}</span> : null}
              </summary>
              <div data-filtros-gerais="1" style={{ display: "grid", gap: 10, marginTop: 10 }}>
                {elFiltroStatus()}
                {elFiltroModif()}
                {elFiltroSuporte()}
                {elFiltroDesconto()}
              </div>
            </details>
            {colunas.map((c: any) => {
              const n = chavesFiltroDaColuna(c).filter(filtroConta).length;
              return (
                <details key={`${c.origem}-${c.slug}`} data-grupo-filtro={c.slug} open={n > 0} style={{ border: `1px solid ${n ? "#93c5fd" : "#e5e7eb"}`, borderRadius: 12, padding: "10px 12px", background: n ? "#f8fbff" : "#fff" }}>
                  <summary style={{ cursor: "pointer", fontSize: 13, fontWeight: 800, color: "#374151", listStyle: "revert" }}>
                    {c.label}{n ? <span style={{ marginLeft: 8, background: "#2563eb", color: "#fff", borderRadius: 999, padding: "1px 7px", fontSize: 11 }}>{n}</span> : null}
                  </summary>
                  <div style={{ display: "grid", gap: 6, marginTop: 10 }}>{conteudoFiltroColuna(c)}{filtrosExtrasDaColuna(c)}</div>
                </details>
              );
            })}
          </div>
          <div style={{ padding: "12px 16px", borderTop: "1px solid #e5e7eb", display: "flex", gap: 10 }}>
            <button type="button" disabled={!totalFiltrosCelular()} onClick={() => { setFiltrosColuna({}); setFiltroStatus("todos"); setFiltroSuporte("todos"); setFiltroDesconto("todos"); setFiltroModif("qualquer"); }}
              style={{ flex: 1, border: "1px solid #fecaca", background: totalFiltrosCelular() ? "#fef2f2" : "#f9fafb", color: totalFiltrosCelular() ? "#dc2626" : "#cbd5e1", borderRadius: 12, padding: "12px", fontSize: 14, fontWeight: 700 }}>Limpar</button>
            <button type="button" onClick={() => setFiltrosCelularAbertos(false)}
              style={{ flex: 2, border: "none", background: "#2563eb", color: "#fff", borderRadius: 12, padding: "12px", fontSize: 14, fontWeight: 800 }}>Ver {propostasFiltradas.length.toLocaleString("pt-BR")} venda(s)</button>
          </div>
        </div>
      </div>
    );
  };

  // Opções de filtro por coluna = valores distintos presentes nas propostas.
  // Colunas com mais de 150 distintos viram busca por texto, então paramos de
  // coletar nelas (evita varrer 7,5k linhas montando listas que seriam descartadas).
  // Aplica os filtros de coluna EXCETO o de \`slugIgnorar\` (pra facetar as opções
  //  sem que o filtro de uma coluna esconda as próprias opções dela).
  const passaFiltrosColunaExceto = (p: Proposta, slugIgnorar: string): boolean => {
    for (const [slug, valor] of Object.entries(filtrosColuna)) {
      if (!valor) continue;
      const base = slug.replace(/__(de|ate)$/, "");
      if (base === slugIgnorar || slug === slugIgnorar) continue; // ignora o próprio
      // reusa a lógica existente filtrando um filtrosColuna reduzido a esse slug
      if (!passaUmFiltroColuna(p, slug, valor)) return false;
    }
    return true;
  };

  // 🔎 OPÇÕES dos dropdowns de filtro = valores distintos presentes nas vendas
  //    do ESCOPO (PDV/fila/data/status), aplicando os demais filtros de coluna
  //    (facetado: as opções encolhem conforme você filtra, mas o filtro de uma
  //    coluna nunca esconde as próprias opções dela).
  const opcoesPorColuna = useMemo(() => {
    const map: Record<string, string[]> = {};
    for (const c of camposUnificados) {
      if (c.tipo === "data" || c.tipo === "checkbox") continue;
      const set = new Set<string>();
      let estourou = false;
      for (const p of propostasNoEscopo) {
        if (!passaFiltrosColunaExceto(p, c.slug)) continue;
        const raw = c.origem === "fixo" ? (p as any)[c.slug] : p.dados_customizados?.[c.slug];
        if (raw === null || raw === undefined || raw === "") continue;
        set.add(String(raw));
        if (set.size > 300) { estourou = true; break; }
      }
      map[c.slug] = estourou ? [] : Array.from(set).sort((a, b) => a.localeCompare(b, "pt-BR"));
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propostasNoEscopo, filtrosColuna, camposUnificados]);

  // Paginação: 50 por página
  const POR_PAGINA = 20;
  const totalPaginas = Math.max(1, Math.ceil(propostasFiltradas.length / POR_PAGINA));
  const paginaAtual = Math.min(pagina, totalPaginas);
  const propostasPagina = propostasFiltradas.slice((paginaAtual - 1) * POR_PAGINA, paginaAtual * POR_PAGINA);
  const btnPag = (off: boolean) => ({
    background: off ? "#f3f4f6" : "#ffffff", color: off ? "#9ca3af" : "#2563eb",
    border: "1px solid " + (off ? "#e5e7eb" : "#bfdbfe"),
    borderRadius: 8, padding: "6px 12px", fontSize: 12, fontWeight: 600,
    cursor: off ? "default" : "pointer",
  } as const);

  // Debounce da busca: só filtra 250ms após parar de digitar (evita travar com milhares de linhas)
  useEffect(() => {
    const t = setTimeout(() => setBuscaDebounced(busca), 250);
    return () => clearTimeout(t);
  }, [busca]);

  // Volta pra página 1 quando qualquer filtro muda
  useEffect(() => { setPagina(1); }, [buscaDebounced, filtroStatus, filtroSuporte, filtroDesconto, filtrosColuna, filtroDataInicio, filtroDataFim, filtroModif, equipeId, filaFiltro, filaOperacionalFiltro]);

  const totalVisivel = propostasFiltradas.length;
  // ⚡ Fase 1 (só vendas de hoje na lista): o total do cabeçalho vem da contagem do banco.
  const totalGeral = cargaCompleta ? propostas.length : (totalContagem ?? propostas.length);
  const totalGeralConhecido = cargaCompleta || totalContagem != null;
  // ⚡ Fase 1: filtro que precisa de vendas de OUTRAS datas (outro período / busca, que ignora
  //    a data) → mostra "Carregando..." até a carga completa, nunca um número parcial.
  // ⚡ A tela só mostra números quando os dados E as permissões (quem vê o quê / PDV travado)
  //    estão prontos. Sem isso, na fase 1 a lista podia aparecer antes das permissões e o
  //    admin era tratado como vendedor ("0 proposta(s) suas") — pego no teste automático.
  const telaCarregando = loading || carregandoPermissao || carregandoPermissaoPdv;
  const aguardandoTudo = !telaCarregando && !cargaCompleta && (
    filtroDataInicio !== hojeDaCargaRef.current || filtroDataFim !== hojeDaCargaRef.current
    || busca.trim() !== "" || buscaDebounced.trim() !== ""
  );
  const semNumero = telaCarregando || aguardandoTudo;
  const numCard = (n: number) => (semNumero ? "…" : n.toLocaleString("pt-BR"));
  const reaisCard = (n: number) => (semNumero ? "…" : n.toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 0 }));

  // 📊 KPIs rápidos
  const kpis = useMemo(() => {
    const norm = (s: any) => String(s ?? "").trim().toUpperCase();
    // Todos os status que representam cancelamento/perda da venda
    const STATUS_CANCELAMENTO = [
      "CANCELADA", "CANCELADA INTERNAMENTE", "CANCELADA EXTERNAMENTE",
      "REPROVADA", "CHURN", "CHURN VOLUNTÁRIO", "CHURN INVOLUNTÁRIO",
      "FRAUDE INST", "FR PREVENÇÃO",
    ];
    const instaladasArr = propostasFiltradas.filter(p => ["INSTALADA","BACKLOG"].includes(norm(p.status_venda)));
    const aguardandoArr = propostasFiltradas.filter(p => norm(p.status_venda) === "AGUARDANDO INSTALAÇÃO");
    const instaladas = instaladasArr.length;
    const aguardando = aguardandoArr.length;
    const canceladas = propostasFiltradas.filter(p => STATUS_CANCELAMENTO.includes(norm(p.status_venda))).length;
    const receita = instaladasArr.reduce((a, p) => a + (Number(p.valor_plano) || 0), 0);
    const receitaAguardando = aguardandoArr.reduce((a, p) => a + (Number(p.valor_plano) || 0), 0);
    const ticketMedio = instaladas > 0 ? receita / instaladas : 0;
    return { instaladas, aguardando, canceladas, ticketMedio, receita, receitaAguardando };
  }, [propostasFiltradas]);

  // ✏️ 19/11/2026: campos da edição separados em funções — usados na janela "Editar" e DENTRO dos detalhes
  //    (editar um bloco ali mesmo). Mesmos campos, mesmo estado (form / dadosCustomizadosEdit) e o mesmo salvar().
  const renderSeletorTipoEdicao = (): ReactNode => (
    <>
              {/* 🏢 Seletor de tipo de pessoa — igual à tela de criação (editando um bloco: só no de Dados pessoais) */}
              <div style={{ display: !blocoEdit || blocoEdit === "pessoais" ? "flex" : "none", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 16 }}>
                <span style={{ fontSize: 11, fontWeight: 800, color: "#9ca3af", letterSpacing: 0.3 }}>TIPO DE CLIENTE</span>
                {(["cpf", "cnpj"] as const).map(t => {
                  const ativo = tipoEdit === t;
                  return (
                    <button key={t} type="button" onClick={() => {
                      setTipoEdit(t);
                      setDadosCustomizadosEdit(prev => ({ ...prev, tipo_pessoa: t }));
                    }}
                      style={{
                        padding: "8px 16px", borderRadius: 10, cursor: "pointer",
                        fontSize: 13, fontWeight: 700,
                        border: ativo ? "2px solid #2563eb" : "1px solid #e5e7eb",
                        background: ativo ? "#eff6ff" : "#fff",
                        color: ativo ? "#1d4ed8" : "#6b7280",
                      }}>
                      {t === "cpf" ? "👤 CPF (Pessoa Física)" : "🏢 CNPJ (Pessoa Jurídica)"}
                    </button>
                  );
                })}
              </div>
    </>
  );
  const painelEdicaoInline = (): ReactNode => (
    <div data-edicao-inline={blocoEdit || ""} style={{ background: "#fff", border: "2px solid #93c5fd", borderRadius: 12, padding: 14 }}>
      {renderSeletorTipoEdicao()}
      {renderGradeEdicao()}
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 14 }}>
        <button type="button" data-cancelar-inline="1" onClick={cancelarEdicaoInline}
          style={{ background: "#fff", color: "#6b7280", border: "1px solid #e5e7eb", borderRadius: 9, padding: "8px 18px", fontSize: 12.5, cursor: "pointer", fontWeight: 600 }}>Cancelar</button>
        <button type="button" data-salvar-inline="1" onClick={salvar} disabled={salvando}
          style={{ background: salvando ? "#1e40af" : "linear-gradient(135deg, #2563eb 0%, #3b82f6 100%)", color: "#fff", border: "none", borderRadius: 9, padding: "8px 22px", fontSize: 12.5, cursor: salvando ? "not-allowed" : "pointer", fontWeight: 700 }}>
          {salvando ? "⏳ Salvando..." : "💾 Salvar"}
        </button>
      </div>
    </div>
  );
  // 📱 20/11/2026: bloco "Linha móvel" do combo, logo depois do último campo do plano
  const ultimoIdxPlano = (() => { let u = -1; camposUnificados.forEach((_, i) => { if (secaoDoCampo(i) === "plano") u = i; }); return u; })();
  const blocoMovelEdicao = (): ReactNode => {
    const d = dadosCustomizadosEdit;
    const vis = camposMovelVisiveis(d);
    const lab = (t: string) => <label style={{ color: "#6b7280", fontSize: 10, textTransform: "uppercase", letterSpacing: 0.5, display: "block", marginBottom: 5, fontWeight: 700 }}>{t}</label>;
    const muda = (slug: string, v: string) => setDadosCustomizadosEdit(prev => ({ ...prev, [slug]: v }));
    const sel = (slug: string, ops: string[]) => (
      <select data-campo={slug} value={d[slug] ?? ""} onChange={e => muda(slug, e.target.value)} style={inputStyle}>
        <option value="">Selecione…</option>
        {ops.map(o => <option key={o} value={o}>{o}</option>)}
      </select>
    );
    const txt = (slug: string, ph: string) => (
      <input data-campo={slug} value={d[slug] ?? ""} placeholder={ph} onChange={e => muda(slug, e.target.value.toUpperCase().trim())} style={inputStyle} />
    );
    return (
      <div key="bloco_movel" data-bloco-movel="1" style={{ gridColumn: "1 / -1", border: "1px dashed #bfdbfe", borderRadius: 12, padding: 14, background: "#f8faff", marginTop: 4 }}>
        <div style={{ fontSize: 11, fontWeight: 800, color: "#2563eb", letterSpacing: 0.3, marginBottom: 10 }}>📱 LINHA MÓVEL (COMBO)</div>
        <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr 1fr", gap: 12 }}>
          <div data-campo-edit="movel_status">{lab(ROTULO_MOVEL.movel_status)}{sel("movel_status", MOVEL_STATUS)}</div>
          {vis.includes("movel_iccid") && <div data-campo-edit="movel_iccid">{lab(ROTULO_MOVEL.movel_iccid + " (opcional)")}{txt("movel_iccid", "Número do chip")}</div>}
          <div data-campo-edit="movel_tipo">{lab(ROTULO_MOVEL.movel_tipo)}{sel("movel_tipo", MOVEL_TIPO)}</div>
          {vis.includes("movel_numero_portabilidade") && (
            <div data-campo-edit="movel_numero_portabilidade">
              {lab(ROTULO_MOVEL.movel_numero_portabilidade)}
              <input data-campo="movel_numero_portabilidade" inputMode="tel" value={d.movel_numero_portabilidade ?? ""} placeholder="(62) 99999-9999"
                onChange={e => muda("movel_numero_portabilidade", mascaraTelefoneMovel(e.target.value))} style={inputStyle} />
            </div>
          )}
          {vis.includes("movel_chip") && <div data-campo-edit="movel_chip">{lab(ROTULO_MOVEL.movel_chip)}{sel("movel_chip", MOVEL_CHIP)}</div>}
          {vis.includes("movel_aparelho") && (
            <div data-campo-edit="movel_aparelho" style={isMobile ? undefined : { gridColumn: "span 2" }}>
              {lab(ROTULO_MOVEL.movel_aparelho)}
              <select data-campo="movel_aparelho" value={d.movel_aparelho ?? ""} onChange={e => muda("movel_aparelho", e.target.value)} style={inputStyle}>
                <option value="">Selecione o aparelho…</option>
                {APARELHOS_ESIM.map(([marca, lista]) => (
                  <optgroup key={marca} label={marca}>
                    {lista.map(a => <option key={a} value={`${marca} ${a}`}>{a}</option>)}
                  </optgroup>
                ))}
                {d.movel_aparelho && d.movel_aparelho !== APARELHO_OUTRO && !APARELHOS_ESIM.some(([m, l]) => l.some(a => `${m} ${a}` === d.movel_aparelho)) && <option value={d.movel_aparelho}>{d.movel_aparelho}</option>}
                <option value={APARELHO_OUTRO}>Outro</option>
              </select>
            </div>
          )}
          {vis.includes("movel_aparelho_outro") && (
            <div data-campo-edit="movel_aparelho_outro">
              {lab(ROTULO_MOVEL.movel_aparelho_outro)}
              <input data-campo="movel_aparelho_outro" value={d.movel_aparelho_outro ?? ""} placeholder="Digite o modelo do aparelho"
                onChange={e => muda("movel_aparelho_outro", e.target.value.toUpperCase())}
                style={{ ...inputStyle, ...(faltaAparelhoOutro(d) ? { borderColor: "#fca5a5", background: "#fff7f7" } : {}) }} />
            </div>
          )}
          {vis.includes("movel_enviado") && <div data-campo-edit="movel_enviado">{lab(ROTULO_MOVEL.movel_enviado)}{sel("movel_enviado", MOVEL_ENVIADO)}</div>}
          {vis.includes("movel_rastreio") && <div data-campo-edit="movel_rastreio">{lab(ROTULO_MOVEL.movel_rastreio + " (opcional)")}{txt("movel_rastreio", "Ex.: AA123456789BR")}</div>}
        </div>
      </div>
    );
  };
  const renderGradeEdicao = (): ReactNode => (
              <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr 1fr", gap: 12 }}>
                {ehComboEdit && ultimoIdxPlano < 0 && (!blocoEdit || blocoEdit === "plano") && blocoMovelEdicao()}
                {camposUnificados.map((c, idxCampo) => {
                  // ✏️ 19/11/2026: editando só um bloco → só os campos dele
                  if (!campoNoBlocoEdit(idxCampo)) return null;
                  // 🏢 No CNPJ, esconde os campos de pessoa física (viram dados do sócio)
                  if (tipoEdit === "cnpj" && c.origem === "fixo" && ["rg", "data_nascimento", "nome_mae"].includes(c.slug)) return null;
                  // 📅 15/11/2026: data de instalação só para BKO/gestor e só com status "Aguardando instalação" ou instalada (o vendedor usa o agendamento)
                  if (c.origem === "fixo" && c.slug === "data_instalacao" && !(podeDataInstalacao && statusMostraDataInstalacao(form.status_venda))) return null;
                  const out = (
                    <div key={`${c.origem}-${c.slug}`} data-campo-edit={c.slug} style={c.larguraTotal || c.tipo === "textarea" ? { gridColumn: "1 / -1" } : undefined}>
                      {renderCampoModal(c)}
                    </div>
                  );
                  // 🏢 logo após o CPF/CNPJ, injeta Nome Fantasia + Inscrição Estadual
                  //    e o bloco DADOS DO SÓCIO — tudo junto, na mesma posição da criação
                  if (tipoEdit === "cnpj" && c.origem === "fixo" && c.slug === "cpf") {
                    return [
                      out,
                      <div key="cnpj_nome_fantasia">
                        <label style={{ color: "#6b7280", fontSize: 10, textTransform: "uppercase", letterSpacing: 0.5, display: "block", marginBottom: 5, fontWeight: 700 }}>Nome Fantasia</label>
                        <input value={dadosCustomizadosEdit.cnpj_nome_fantasia ?? ""} onChange={e => setDadosCustomizadosEdit(prev => ({ ...prev, cnpj_nome_fantasia: e.target.value }))} style={inputStyle} />
                      </div>,
                      <div key="cnpj_inscricao_estadual">
                        <label style={{ color: "#6b7280", fontSize: 10, textTransform: "uppercase", letterSpacing: 0.5, display: "block", marginBottom: 5, fontWeight: 700 }}>Inscrição Estadual</label>
                        <input value={dadosCustomizadosEdit.cnpj_inscricao_estadual ?? ""} onChange={e => setDadosCustomizadosEdit(prev => ({ ...prev, cnpj_inscricao_estadual: e.target.value }))} style={inputStyle} />
                      </div>,
                      <div key="bloco_socio" style={{ gridColumn: "1 / -1", border: "1px dashed #bfdbfe", borderRadius: 12, padding: 14, background: "#f8faff", marginTop: 4 }}>
                        <div style={{ fontSize: 11, fontWeight: 800, color: "#2563eb", letterSpacing: 0.3, marginBottom: 10 }}>👤 DADOS DO SÓCIO</div>
                        <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr 1fr", gap: 12 }}>
                          {([
                            ["socio_nome", "Nome do Sócio", "text"],
                            ["socio_cpf", "CPF do Sócio", "text"],
                            ["socio_rg", "RG do Sócio", "text"],
                            ["socio_nascimento", "Data de Nascimento", "date"],
                            ["socio_nome_mae", "Nome da Mãe", "text"],
                          ] as [string, string, string][]).map(([slug, label, tipo]) => {
                            // ✅ 14/11/2026: nascimento do sócio — mesma regra do cliente (não futura, 18+)
                            const erroNasc = slug === "socio_nascimento" ? conferirNascimento(dadosCustomizadosEdit[slug]) : null;
                            return (
                              <div key={slug}>
                                <label style={{ color: "#6b7280", fontSize: 10, textTransform: "uppercase", letterSpacing: 0.5, display: "block", marginBottom: 5, fontWeight: 700 }}>{label}</label>
                                <input type={tipo} data-campo={slug} value={dadosCustomizadosEdit[slug] ?? ""} max={slug === "socio_nascimento" ? isoLocal(new Date()) : undefined}
                                  onChange={e => setDadosCustomizadosEdit(prev => ({ ...prev, [slug]: e.target.value }))}
                                  style={{ ...inputStyle, ...(erroNasc ? { borderColor: "#fca5a5", background: "#fff7f7" } : {}) }} />
                                {erroNasc && <small data-aviso-nascimento="socio" style={{ color: "#dc2626", fontSize: 10.5, fontWeight: 700 }}>⚠️ {erroNasc}</small>}
                              </div>
                            );
                          })}
                        </div>
                      </div>,
                    ];
                  }
                  if (ehComboEdit && idxCampo === ultimoIdxPlano) return [out, blocoMovelEdicao()];
                  return out;
                })}
              </div>
  );

  const colunasExportaveis = [
    // 19/11/2026: o Excel usa TODAS as colunas da lista, inclusive as juntadas em outra (CPF, UF, Infra, Equipe,
    //   valor, agendamento, instalação, cancelamento, OS) — desde 14/11 elas tinham saído da exportação sem querer.
    ...(ultimaNaData ? [] : [COL_ULT_ALT]).concat(colunasTabelaTodas).map((c: any) => ({ slug: c.slug, label: String(c.label || c.slug), campo: c })),
    ...(ultimaNaData ? [{ slug: COL_ULT_ALT.slug, label: "Última Alteração", campo: COL_ULT_ALT }] : []),
    { slug: "__desconto_ativo", label: "Desconto ativo", campo: { slug: "__desconto_ativo", label: "Desconto ativo", origem: "fixo", especial: "desconto" } as any },
  ];

  const abrirExportacao = () => {
    setExportCampos(colunasExportaveis.map(c => c.slug));
    setShowExportModal(true);
  };

  const toggleCampoExport = (slug: string) => {
    setExportCampos(prev => prev.includes(slug) ? prev.filter(s => s !== slug) : [...prev, slug]);
  };

  const valorCampoExport = (p: Proposta, c: any): any => {
    if (c.especial === "ultima") {
      const ts = p.updated_at || p.created_at;
      return ts ? new Date(ts).toLocaleString("pt-BR") : "";
    }
    if (c.especial === "suporte") {
      const s = suporteDaProposta(p);
      return s.ultimo ? `${s.meta.label} - ${s.ultimo.status} (${s.chamados.length > 0 ? `${s.chamados.length} chamado(s)` : "CRM"})` : "Sem suporte";
    }
    if (c.especial === "desconto") {
      const d = descontoDaProposta(p);
      return d.ativo ? `Ativo${d.bruto ? ` - ${String(d.bruto)}` : ""}` : "Sem desconto";
    }
    const raw = c.origem === "fixo" ? (p as any)[c.slug] : p.dados_customizados?.[c.slug];
    if (raw === null || raw === undefined) return "";
    if (c.slug === "vendedor" || c.tipo === "vendedor" || c.tipo === "usuario") return nomeVendedor(String(raw));
    if (c.tipo === "equipe") return nomePorId(equipesParaNome, raw);
    if (c.tipo === "fila") return nomePorId(filas, raw);
    if (c.tipo === "etiqueta") return nomePorId(etiquetas, raw);
    if (c.tipo === "checkbox") return raw === true ? "Sim" : "Não";
    if (c.slug === "data_proposta") {
      // 📅 14/11/2026: Data da venda com a hora do lançamento (quando é o mesmo dia)
      try {
        const txt = raw ? dataBR(raw) : "";
        const ca = (p as any).created_at;
        return txt && ca && isoLocal(new Date(ca)) === String(raw).slice(0, 10) ? `${txt} ${new Date(ca).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}` : txt;
      } catch { return String(raw || ""); }
    }
    if (c.tipo === "data") {
      try { return raw ? dataBR(raw) : ""; } catch { return String(raw || ""); }
    }
    if (c.tipo === "arquivo") return Array.isArray(raw) ? raw.map((a: any) => a?.nome || a?.url || "").filter(Boolean).join(", ") : "";
    if (typeof raw === "object") return JSON.stringify(raw);
    return raw;
  };

  const exportarExcel = () => {
    if (propostasFiltradas.length === 0) { alert("Nenhuma venda para exportar."); return; }
    const selecionadas = colunasExportaveis.filter(c => exportCampos.includes(c.slug));
    if (selecionadas.length === 0) { alert("Selecione pelo menos um campo para exportar."); return; }
    setExportando(true);
    try {
      const dados = propostasFiltradas.map(p => {
        const row: Record<string, any> = {};
        for (const c of selecionadas) row[c.label] = valorCampoExport(p, c.campo);
        return row;
      });
      const ws = XLSX.utils.json_to_sheet(dados);
      ws["!cols"] = selecionadas.map(c => ({ wch: Math.max(14, Math.min(36, c.label.length + 8)) }));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Vendas");
      const hoje = new Date().toISOString().slice(0, 10);
      XLSX.writeFile(wb, `vendas_unita_${hoje}.xlsx`);
      setShowExportModal(false);
    } catch (e: any) {
      alert("Erro ao exportar: " + (e?.message || e));
    }
    setExportando(false);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
      <InadimplenciaComercial />

      {/* ═══ MODAL EDITAR ═══ */}
      {showModal && propostaEditando && !edicaoInline && (
        <div onClick={() => { setShowModal(false); setPropostaEditando(null); }}
          style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.5)", backdropFilter: "blur(4px)", zIndex: 2000, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
          <div onClick={e => e.stopPropagation()}
            style={{
              ...cardStyle,
              width: "100%", maxWidth: 860, maxHeight: "92vh",
              display: "flex", flexDirection: "column", overflow: "hidden",
              boxShadow: "0 20px 50px rgba(0,0,0,0.15), 0 10px 20px rgba(0,0,0,0.08)",
            }}>
            <div style={{ padding: "18px 24px", borderBottom: "1px solid #e5e7eb", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <div style={{ width: 36, height: 36, borderRadius: 10, background: "#eff6ff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16 }}>✏️</div>
                <h2 style={{ color: "#1f2937", fontSize: 17, fontWeight: 700, margin: 0 }}>
                  {blocoEdit ? <>Editar {tituloBlocoEdit(blocoEdit)}</> : "Editar Proposta"} <span style={{ color: "#9ca3af", fontWeight: 500 }}>#{propostaEditando.id}</span>
                </h2>
                {blocoEdit && (
                  <button type="button" data-editar-tudo="1" onClick={() => setBlocoEdit(null)}
                    style={{ background: "none", border: "none", color: "#2563eb", fontSize: 12, fontWeight: 700, cursor: "pointer", textDecoration: "underline", padding: 0 }}>
                    Editar tudo
                  </button>
                )}
              </div>
              <button onClick={() => { setShowModal(false); setPropostaEditando(null); }}
                style={{ background: "#f3f4f6", border: "none", color: "#6b7280", fontSize: 16, cursor: "pointer", width: 32, height: 32, borderRadius: 8, display: "flex", alignItems: "center", justifyContent: "center" }}>✕</button>
            </div>

            <div style={{ padding: 24, overflowY: "auto", flex: 1 }}>
              {renderSeletorTipoEdicao()}
              {renderGradeEdicao()}
            </div>

            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", padding: "14px 24px", borderTop: "1px solid #e5e7eb", background: "#f9fafb" }}>
              <button onClick={() => { setShowModal(false); setPropostaEditando(null); }}
                style={{ background: "#ffffff", color: "#6b7280", border: "1px solid #e5e7eb", borderRadius: 10, padding: "10px 22px", fontSize: 13, cursor: "pointer", fontWeight: 600 }}>
                Cancelar
              </button>
              <button onClick={salvar} disabled={salvando}
                style={{
                  background: salvando ? "#1e40af" : "linear-gradient(135deg, #2563eb 0%, #3b82f6 100%)",
                  color: "white", border: "none", borderRadius: 10,
                  padding: "10px 28px", fontSize: 13, cursor: salvando ? "not-allowed" : "pointer", fontWeight: 700,
                  boxShadow: "0 4px 12px rgba(37,99,235,0.3)",
                }}>
                {salvando ? "⏳ Salvando..." : "💾 Salvar"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ═══ MODAL EXPORTAR EXCEL ═══ */}
      {renderPainelFiltrosCelular()}
      {filtroAberto && (() => {
        const c = colunasRender.find((x: any) => `${x.origem}-${x.slug}` === filtroAberto);
        if (!c) return null;
        const chaves = chavesFiltroDaColuna(c);
        const ativos = chaves.filter(filtroConta).length;
        return (
          <div data-balao-filtro="1" role="dialog" aria-label={`Filtros de ${c.label}`}
            style={{ position: "fixed", left: posFiltro.left, top: posFiltro.top, width: LARGURA_BALAO_FILTRO, boxSizing: "border-box", maxHeight: "70vh", overflowY: "auto", zIndex: 2050,
              background: "#fff", border: "1px solid #e5e7eb", borderRadius: 12, boxShadow: "0 12px 32px rgba(15,23,42,0.16)", padding: 12, display: "grid", gap: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <b style={{ fontSize: 11, color: "#374151", textTransform: "uppercase", letterSpacing: 0.5 }}>Filtrar: {c.label}</b>
              <button type="button" onClick={() => setFiltroAberto(null)} aria-label="Fechar filtro" style={{ border: "none", background: "transparent", color: "#9ca3af", fontSize: 18, lineHeight: 1, cursor: "pointer" }}>×</button>
            </div>
            <div style={{ display: "grid", gap: 6 }}>{conteudoFiltroColuna(c)}{filtrosExtrasDaColuna(c)}</div>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, borderTop: "1px solid #f1f5f9", paddingTop: 8 }}>
              <button type="button" disabled={!ativos} onClick={() => chaves.forEach(k => filtrosColuna[k] && setarFiltroColuna(k, ""))}
                style={{ border: "1px solid #fecaca", background: ativos ? "#fef2f2" : "#f9fafb", color: ativos ? "#dc2626" : "#cbd5e1", borderRadius: 8, padding: "6px 10px", fontSize: 11, fontWeight: 700, cursor: ativos ? "pointer" : "default" }}>
                Limpar{ativos ? ` (${ativos})` : ""}
              </button>
              <button type="button" onClick={() => setFiltroAberto(null)}
                style={{ border: "none", background: "#2563eb", color: "#fff", borderRadius: 8, padding: "6px 14px", fontSize: 11, fontWeight: 700, cursor: "pointer" }}>Pronto</button>
            </div>
          </div>
        );
      })()}

      {showLixeira && (
        <LixeiraVendas
          onFechar={() => setShowLixeira(false)}
          onRestaurada={async (id, nome) => {
            await gravarLog(id, "restaurou", [{ campo: "nome", de: "(venda excluída)", para: nome || null }]);
            await atualizarPropostaNaLista(id);
          }}
        />
      )}

      {showExportModal && (
        <div onClick={() => !exportando && setShowExportModal(false)}
          style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.5)", backdropFilter: "blur(4px)", zIndex: 2100, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
          <div onClick={e => e.stopPropagation()}
            style={{
              ...cardStyle,
              width: "100%", maxWidth: 620, maxHeight: "88vh",
              display: "flex", flexDirection: "column", overflow: "hidden",
              boxShadow: "0 20px 50px rgba(0,0,0,0.15), 0 10px 20px rgba(0,0,0,0.08)",
            }}>
            <div style={{ padding: "18px 24px", borderBottom: "1px solid #e5e7eb", display: "flex", justifyContent: "space-between", alignItems: "center", background: "#ffffff" }}>
              <div>
                <h2 style={{ color: "#1f2937", fontSize: 18, fontWeight: 800, margin: 0 }}>Exportar vendas</h2>
                <p style={{ color: "#6b7280", fontSize: 12, margin: "3px 0 0" }}>{propostasFiltradas.length.toLocaleString("pt-BR")} venda(s) filtrada(s)</p>
              </div>
              <button onClick={() => setShowExportModal(false)} disabled={exportando}
                style={{ background: "#f3f4f6", border: "none", borderRadius: 8, width: 34, height: 34, cursor: exportando ? "not-allowed" : "pointer", color: "#6b7280", fontSize: 18 }}>×</button>
            </div>

            <div style={{ padding: 20, overflowY: "auto" }}>
              <div style={{ display: "flex", gap: 8, marginBottom: 14, flexWrap: "wrap" }}>
                <button onClick={() => setExportCampos(colunasExportaveis.map(c => c.slug))}
                  style={{ background: "#eff6ff", color: "#2563eb", border: "1px solid #bfdbfe", borderRadius: 8, padding: "7px 12px", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>
                  Selecionar todos
                </button>
                <button onClick={() => setExportCampos([])}
                  style={{ background: "#f9fafb", color: "#6b7280", border: "1px solid #e5e7eb", borderRadius: 8, padding: "7px 12px", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>
                  Limpar seleção
                </button>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap: 8 }}>
                {colunasExportaveis.map(c => {
                  const marcado = exportCampos.includes(c.slug);
                  return (
                    <label key={c.slug}
                      style={{
                        display: "flex", alignItems: "center", gap: 10,
                        border: `1px solid ${marcado ? "#bfdbfe" : "#e5e7eb"}`,
                        background: marcado ? "#eff6ff" : "#ffffff",
                        borderRadius: 10, padding: "9px 11px", cursor: "pointer",
                      }}>
                      <input type="checkbox" checked={marcado} onChange={() => toggleCampoExport(c.slug)}
                        style={{ width: 16, height: 16, accentColor: "#2563eb", cursor: "pointer" }} />
                      <span style={{ color: marcado ? "#1d4ed8" : "#374151", fontSize: 12.5, fontWeight: 700 }}>{c.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", padding: "14px 24px", borderTop: "1px solid #e5e7eb", background: "#f9fafb", flexWrap: "wrap" }}>
              <button onClick={() => setShowExportModal(false)} disabled={exportando}
                style={{ background: "#ffffff", color: "#6b7280", border: "1px solid #e5e7eb", borderRadius: 10, padding: "10px 18px", fontSize: 13, cursor: exportando ? "not-allowed" : "pointer", fontWeight: 700 }}>
                Cancelar
              </button>
              <button onClick={exportarExcel} disabled={exportando || exportCampos.length === 0}
                style={{
                  background: exportando || exportCampos.length === 0 ? "#f3f4f6" : "linear-gradient(135deg, #16a34a 0%, #22c55e 100%)",
                  color: exportando || exportCampos.length === 0 ? "#9ca3af" : "#ffffff",
                  border: "none", borderRadius: 10, padding: "10px 22px", fontSize: 13,
                  cursor: exportando || exportCampos.length === 0 ? "not-allowed" : "pointer", fontWeight: 800,
                  boxShadow: exportando || exportCampos.length === 0 ? "none" : "0 4px 12px rgba(22,163,74,0.28)",
                }}>
                {exportando ? "Exportando..." : "Baixar Excel"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ═══ BANNER MODO DEMO ═══ */}
      {modoDemo && (
        <div style={{
          background: "linear-gradient(135deg, #eff6ff 0%, #dbeafe 100%)",
          border: "1px solid #bfdbfe",
          borderLeft: "4px solid #2563eb",
          borderRadius: 12,
          padding: "12px 18px",
          display: "flex",
          alignItems: "center",
          gap: 12,
        }}>
          <span style={{ fontSize: 22 }}>💡</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <p style={{ color: "#1e40af", fontSize: 13.5, margin: 0, fontWeight: 700 }}>
              Modo demonstração ativo
            </p>
            <p style={{ color: "#3b82f6", fontSize: 12, margin: "2px 0 0", lineHeight: 1.4 }}>
              Mostrando 220 propostas fictícias — crie a tabela <code style={{ background: "#dbeafe", padding: "1px 6px", borderRadius: 4, fontFamily: "monospace", fontSize: 11.5 }}>proposta</code> no Supabase pra começar a usar de verdade. Edição/exclusão estão desabilitadas.
            </p>
          </div>
        </div>
      )}

      {/* ═══ HEADER ═══ */}
      <div style={{ display: "flex", flexDirection: isMobile ? "column" : "row", justifyContent: "space-between", alignItems: isMobile ? "stretch" : "center", gap: 14 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <div style={{
            width: 48, height: 48, borderRadius: 14,
            background: "linear-gradient(135deg, #2563eb 0%, #3b82f6 100%)",
            display: "flex", alignItems: "center", justifyContent: "center",
            fontSize: 24, boxShadow: "0 8px 20px rgba(37,99,235,0.25)",
            flexShrink: 0,
          }}>
            <span style={{ filter: "saturate(0) brightness(2)" }}>💰</span>
          </div>
          <div>
            <h1 style={{ color: "#1f2937", fontSize: isMobile ? 20 : 24, fontWeight: 700, margin: 0, letterSpacing: -0.3 }}>Vendas</h1>
            <p style={{ color: "#6b7280", fontSize: 12, margin: "2px 0 0" }}>
              {podeVerTudo
                ? <><b style={{ color: "#2563eb" }}>{totalGeralConhecido && !telaCarregando ? totalGeral : "…"}</b> proposta(s) cadastrada(s){!semNumero && totalGeralConhecido && totalVisivel !== totalGeral && <> · <b>{totalVisivel}</b> filtradas</>}</>
                : <><b style={{ color: "#2563eb" }}>{semNumero ? "…" : totalVisivel}</b> proposta(s) suas{!semNumero && totalGeralConhecido && totalGeral > totalVisivel ? <> · {totalGeral - totalVisivel} de outros vendedores ocultas</> : ""}</>}
              {!telaCarregando && !cargaCompleta && <span style={{ color: "#9ca3af", fontStyle: "italic" }}> · ⏳ carregando as demais vendas…</span>}
            </p>
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <EquipeSelector />
          {/* 🎚️ Seletor de FILA — aparece quando há um PDV ativo e filas nele */}
          {(() => {
            const pdvAtivo = equipeId || (meuPerfilVendas.equipeId != null ? String(meuPerfilVendas.equipeId) : "");
            if (!pdvAtivo) return null;
            const filasDoPdv = filasLista.filter(f => String(f.equipe_id ?? "") === String(pdvAtivo));
            if (filasDoPdv.length === 0) return null;
            return (
              <div style={{
                display: "flex", alignItems: "center", gap: 8,
                background: filaFiltro ? "#eff6ff" : "#ffffff",
                border: `1px solid ${filaFiltro ? "#bfdbfe" : "#e5e7eb"}`,
                borderRadius: 12, padding: "6px 12px 6px 14px",
                boxShadow: "0 1px 3px rgba(0,0,0,0.04)",
              }}>
                <span style={{ fontSize: 14, lineHeight: 1 }}>🎯</span>
                <span style={{ color: "#6b7280", fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, whiteSpace: "nowrap" }}>Equipe</span>
                <select className="u-select u-select--sem-borda" value={filaFiltro} onChange={e => setFilaFiltro(e.target.value)}
                  style={{ background: "transparent", border: "none", outline: "none", color: filaFiltro ? "#2563eb" : "#1f2937", fontSize: 13, fontWeight: 700, cursor: "pointer", padding: "4px 0", minWidth: 130 }}>
                  <option value="">🌐 Todas as equipes</option>
                  {filasDoPdv.map(f => <option key={f.id} value={f.id}>{f.nome}</option>)}
                </select>
              </div>
            );
          })()}
          {(() => {
            if (!filaFiltro) return null;
            const opcoes=filasOperacionaisLista.filter(f => String(f.equipe_id)===String(filaFiltro));
            if (!opcoes.length) return null;
            return <div style={{display:"flex",alignItems:"center",gap:8,background:filaOperacionalFiltro?"#f0f9ff":"#fff",border:"1px solid #bae6fd",borderRadius:12,padding:"6px 12px"}}>
              <span>📥</span><span style={{fontSize:10,fontWeight:700,textTransform:"uppercase"}}>Fila</span>
              <select className="u-select u-select--sem-borda" value={filaOperacionalFiltro} onChange={e=>setFilaOperacionalFiltro(e.target.value)} style={{border:"none",outline:"none",fontSize:13,fontWeight:700,background:"transparent"}}>
                <option value="">Todas as filas</option>{opcoes.map(f=><option key={f.id} value={f.id}>{f.nome}</option>)}
              </select>
            </div>;
          })()}
          <button onClick={abrirExportacao} disabled={propostasFiltradas.length === 0 || aguardandoTudo}
            title={aguardandoTudo ? "Aguarde: carregando as demais vendas" : undefined}
            style={{
              flex: isMobile ? 1 : "0 0 auto",
              background: (propostasFiltradas.length === 0 || aguardandoTudo) ? "#f3f4f6" : "#ecfdf5",
              color: (propostasFiltradas.length === 0 || aguardandoTudo) ? "#9ca3af" : "#15803d",
              border: `1px solid ${(propostasFiltradas.length === 0 || aguardandoTudo) ? "#e5e7eb" : "#bbf7d0"}`,
              borderRadius: 10, padding: "10px 18px", fontSize: 13,
              cursor: (propostasFiltradas.length === 0 || aguardandoTudo) ? "not-allowed" : "pointer", fontWeight: 700, whiteSpace: "nowrap",
            }}>
            Exportar Excel
          </button>

          {podeVerLixeira && (
            <button onClick={() => setShowLixeira(true)} title="Vendas excluídas — ver e restaurar"
              style={{
                flex: isMobile ? 1 : "0 0 auto",
                background: "#fef2f2", color: "#b91c1c", border: "1px solid #fecaca",
                borderRadius: 10, padding: "10px 18px", fontSize: 13, cursor: "pointer", fontWeight: 700, whiteSpace: "nowrap",
              }}>
              🗑️ Lixeira
            </button>
          )}

          {podeEditarCamposCustom && (
            <button onClick={() => router.push("/crm/editor-proposta")} title="Configurar campos da proposta"
              style={{
                flex: isMobile ? 1 : "0 0 auto",
                background: "#f3e8ff", color: "#a855f7", border: "1px solid #ddd6fe",
                borderRadius: 10, padding: "10px 18px", fontSize: 13,
                cursor: "pointer", fontWeight: 700, whiteSpace: "nowrap",
              }}>
              🛠️ Editar Campos
            </button>
          )}
          <button onClick={() => router.push("/crm/proposta")}
            style={{
              flex: isMobile ? 1 : "0 0 auto",
              background: "linear-gradient(135deg, #2563eb 0%, #3b82f6 100%)",
              color: "white", border: "none", borderRadius: 10,
              padding: "10px 22px", fontSize: 13, cursor: "pointer", fontWeight: 700,
              whiteSpace: "nowrap", boxShadow: "0 4px 12px rgba(37,99,235,0.3)",
            }}>
            📋 Nova Proposta
          </button>
        </div>
      </div>

      {/* ═══ KPIs QUICK STATS ═══ */}
      {isMobile && <style>{`
        [data-kpis-celular] > div { flex: 0 0 auto; min-width: 124px; padding: 10px 12px !important; grid-column: auto !important; }
        [data-kpis-celular] > div > p:nth-child(2) { font-size: 18px !important; }
      `}</style>}
      <div data-kpis-celular={isMobile ? "1" : undefined} style={isMobile
        ? { display: "flex", gap: 8, overflowX: "auto", paddingBottom: 4, scrollSnapType: "x proximity" }
        : { display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 12 }}>
        <div style={{ ...cardStyle, padding: 14, borderTop: "3px solid #2563eb" }}>
          <p style={{ color: "#6b7280", fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, margin: 0 }}>📊 Visíveis</p>
          <p style={{ color: "#2563eb", fontSize: 22, fontWeight: 800, margin: "4px 0 0", letterSpacing: -0.5 }}>{numCard(totalVisivel)}</p>
        </div>
        <div style={{ ...cardStyle, padding: 14, borderTop: "3px solid #16a34a" }}>
          <p style={{ color: "#6b7280", fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, margin: 0 }}>✅ Instaladas</p>
          <p style={{ color: "#16a34a", fontSize: 22, fontWeight: 800, margin: "4px 0 0", letterSpacing: -0.5 }}>{numCard(kpis.instaladas)}</p>
        </div>
        <div style={{ ...cardStyle, padding: 14, borderTop: "3px solid #0ea5e9" }}>
          <p style={{ color: "#6b7280", fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, margin: 0 }}>🔧 Aguardando Instalação</p>
          <p style={{ color: "#0ea5e9", fontSize: 22, fontWeight: 800, margin: "4px 0 0", letterSpacing: -0.5 }}>{numCard(kpis.aguardando)}</p>
          <p style={{ color: "#9ca3af", fontSize: 10, margin: "2px 0 0", fontWeight: 500 }}>
            receita: R$ {reaisCard(kpis.receitaAguardando)}
          </p>
        </div>
        <div style={{ ...cardStyle, padding: 14, borderTop: "3px solid #dc2626" }}>
          <p style={{ color: "#6b7280", fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, margin: 0 }}>❌ Canceladas</p>
          <p style={{ color: "#dc2626", fontSize: 22, fontWeight: 800, margin: "4px 0 0", letterSpacing: -0.5 }}>{numCard(kpis.canceladas)}</p>
        </div>
        <div style={{ ...cardStyle, padding: 14, borderTop: "3px solid #06b6d4", gridColumn: isMobile ? "1 / -1" : undefined }}>
          <p style={{ color: "#6b7280", fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, margin: 0 }}>💰 Receita Instaladas</p>
          <p style={{ color: "#16a34a", fontSize: 18, fontWeight: 800, margin: "4px 0 0", letterSpacing: -0.3 }}>
            R$ {reaisCard(kpis.receita)}
          </p>
          <p style={{ color: "#9ca3af", fontSize: 10, margin: "2px 0 0", fontWeight: 500 }}>
            ticket: R$ {reaisCard(kpis.ticketMedio)}
          </p>
        </div>
      </div>

      {/* ═══ FILTROS ═══ */}
      <div style={{ ...cardStyle, padding: 14, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <span style={{ display: "grid", gap: 3, flex: "1 1 200px", maxWidth: isMobile ? "none" : 360 }}>
        <input placeholder="🔍 Buscar por nome, CPF, vendedor..." value={busca} onChange={e => setBusca(e.target.value)}
          style={{ ...inputStyle, maxWidth: isMobile ? "none" : 360, width: "100%", boxSizing: "border-box", borderRadius: 20 }} />
          {busca.trim() && tamanhoBusca(busca) < MIN_BUSCA && <small data-aviso-busca="1" style={{ color: "#9ca3af", fontSize: 11, paddingLeft: 12 }}>Digite pelo menos 3 letras ou números</small>}
        </span>
        {!isMobile && elFiltroStatus()}
        {!isMobile && elFiltroSuporte()}
        {!isMobile && elFiltroDesconto()}
        <div data-periodo-rapido="1" style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: isMobile ? "nowrap" : "wrap", overflowX: isMobile ? "auto" : undefined, width: isMobile ? "100%" : undefined, paddingBottom: isMobile ? 2 : undefined }}>
          {([
            { k: "hoje", l: "Hoje" },
            { k: "7d", l: "7 dias" },
            { k: "mes", l: "Este mês" },
            { k: "mes_ant", l: "Mês anterior" },
            { k: "custom", l: "Personalizado" },
          ] as { k: "hoje" | "7d" | "mes" | "mes_ant" | "custom"; l: string }[]).map(o => {
            const at = rangeRapido === o.k;
            return (
              <button key={o.k} onClick={() => aplicarRange(o.k)}
                style={{ background: at ? "#2563eb" : "#ffffff", color: at ? "#ffffff" : "#6b7280", border: `1px solid ${at ? "#2563eb" : "#e5e7eb"}`, borderRadius: 20, padding: "7px 14px", fontSize: 12, fontWeight: at ? 700 : 600, cursor: "pointer", whiteSpace: "nowrap" }}>
                {o.l}
              </button>
            );
          })}
          {rangeRapido === "custom" && (
            <span data-periodo-personalizado="1" style={{ flex: "0 0 auto" }}>
              <IntervaloDatas de={filtroDataInicio} ate={filtroDataFim} ariaLabel="Período personalizado (data da venda)"
                onChange={(a, b) => { setFiltroDataInicio(a); setFiltroDataFim(b); }} />
            </span>
          )}
        </div>
        {!isMobile && elFiltroModif()}
        {(busca || filtroStatus !== "todos" || filtroSuporte !== "todos" || filtroDesconto !== "todos" || rangeRapido !== "hoje" || filtroModif !== "qualquer" || filaFiltro || Object.keys(filtrosColuna).length > 0) && (
          <button onClick={() => { setBusca(""); setFiltroStatus("todos"); setFiltroSuporte("todos"); setFiltroDesconto("todos"); setFiltrosColuna({}); setFiltroModif("qualquer"); setFilaFiltro(""); aplicarRange("hoje"); }}
            style={{ background: "#fef2f2", border: "1px solid #fecaca", color: "#dc2626", borderRadius: 10, padding: "8px 14px", fontSize: 12, cursor: "pointer", fontWeight: 700 }}>
            ✕ Limpar filtros
          </button>
        )}
      </div>

      {/* ═══ TABELA (computador) / CARTÕES (celular) ═══ */}
      {isMobile ? renderListaCelular() : (
      <div style={{ ...cardStyle, overflow: "hidden" }}>
        {tabelaTransborda && (
          <div ref={topScrollerRef}
            onScroll={() => {
              if (sincronizando.current) return;
              sincronizando.current = true;
              if (tableContainerRef.current && topScrollerRef.current) {
                tableContainerRef.current.scrollLeft = topScrollerRef.current.scrollLeft;
              }
              sincronizando.current = false;
            }}
            style={{
              overflowX: "auto", overflowY: "hidden",
              height: 14, borderBottom: "1px solid #f3f4f6",
            }}>
            <div style={{ width: topInnerWidth || "100%", height: 1 }} />
          </div>
        )}

        <div ref={tableContainerRef}
          onScroll={() => {
            if (sincronizando.current) return;
            sincronizando.current = true;
            if (tableContainerRef.current && topScrollerRef.current) {
              topScrollerRef.current.scrollLeft = tableContainerRef.current.scrollLeft;
            }
            sincronizando.current = false;
          }}
          style={{ overflowX: "auto", WebkitOverflowScrolling: "touch" }}>
          <table ref={tableInnerRef}
            style={{ width: "100%", borderCollapse: "collapse", minWidth: isMobile ? 720 : "auto" }}>
            <thead>
              <tr style={{ background: "#f9fafb" }}>
                {colunasRender.map(c => {
                  const chave = `${c.origem}-${c.slug}`;
                  const ativos = chavesFiltroDaColuna(c).filter(filtroConta).length;
                  const aberto = filtroAberto === chave;
                  return (
                  <th key={`th-${chave}`}
                    style={{ padding: "12px 16px", color: "#6b7280", fontSize: 11, textAlign: "left", textTransform: "uppercase", letterSpacing: 0.5, whiteSpace: "nowrap", fontWeight: 700, borderBottom: "1px solid #e5e7eb" }}>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      {c.label}
                      <button type="button" data-btn-filtro={chave} aria-label={`Filtrar ${c.label}`} title={ativos ? `${ativos} filtro(s) ativo(s)` : `Filtrar ${c.label}`}
                        onClick={e => { e.stopPropagation(); abrirFiltroColuna(chave, e.currentTarget); }}
                        style={{
                          display: "inline-flex", alignItems: "center", gap: 3, border: `1px solid ${ativos || aberto ? "#93c5fd" : "transparent"}`,
                          background: ativos ? "#2563eb" : aberto ? "#eff6ff" : "transparent", color: ativos ? "#fff" : aberto ? "#2563eb" : "#9ca3af",
                          borderRadius: 6, padding: "2px 4px", cursor: "pointer", lineHeight: 1,
                        }}>
                        <svg width="12" height="12" viewBox="0 0 24 24" fill={ativos ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 5h18l-7 8.5V19l-4 2v-7.5L3 5z" /></svg>
                        {ativos > 0 && <span style={{ fontSize: 9.5, fontWeight: 800 }}>{ativos}</span>}
                      </button>
                    </span>
                  </th>
                  );
                })}
                <th key="th-acoes"
                  style={{ padding: "12px 16px", color: "#6b7280", fontSize: 11, textAlign: "left", textTransform: "uppercase", letterSpacing: 0.5, whiteSpace: "nowrap", fontWeight: 700, borderBottom: "1px solid #e5e7eb" }}>
                  Ações
                </th>
              </tr>
            </thead>
            <tbody>
              {(telaCarregando || aguardandoTudo) ? (
                <tr><td colSpan={colunasRender.length + 1} style={{ padding: 32, color: "#6b7280", textAlign: "center", fontSize: 13 }}>⏳ Carregando...</td></tr>
              ) : propostasFiltradas.length === 0 ? (
                <tr><td colSpan={colunasRender.length + 1} style={{ padding: 48, textAlign: "center" }}>
                  <div style={{
                    width: 72, height: 72, borderRadius: 18,
                    background: "linear-gradient(135deg, #2563eb 0%, #3b82f6 100%)",
                    display: "flex", alignItems: "center", justifyContent: "center",
                    fontSize: 36, margin: "0 auto 14px",
                    boxShadow: "0 12px 24px rgba(37,99,235,0.25)",
                  }}>
                    <span style={{ filter: "saturate(0) brightness(2)" }}>💰</span>
                  </div>
                  <p style={{ color: "#6b7280", fontSize: 13, margin: 0 }}>
                    {busca || filtroStatus !== "todos" ? "Nenhum resultado pros filtros" : podeVerTudo ? "Nenhuma proposta cadastrada ainda" : "Você ainda não cadastrou nenhuma proposta"}
                  </p>
                </td></tr>
              ) : propostasPagina.map((v, i) => {
                return (
                  <tr key={v.id}
                    style={{
                      borderTop: "1px solid #f3f4f6",
                      background: i % 2 === 0 ? "#ffffff" : "#fafbfc",
                      transition: "background 0.1s",
                    }}
                    onMouseEnter={(e) => e.currentTarget.style.background = "#f3f4f6"}
                    onMouseLeave={(e) => e.currentTarget.style.background = i % 2 === 0 ? "#ffffff" : "#fafbfc"}
                  >
                    {colunasRender.map(c => (
                      <td key={`td-${c.origem}-${c.slug}`} style={{ padding: "12px 16px" }}>
                        {c.especial === "ultima" ? renderUltimaAlteracao(v) : c.especial === "suporte" ? renderSuporteTabela(v) : renderCelulaTabela(c, v)}
                        {c.slug === "data_proposta" && c.origem === "fixo" && ultimaNaData && linhaUltimaAlteracao(v)}
                      </td>
                    ))}
                    <td style={{ padding: "12px 16px" }}>
                      <div style={{ display: "flex", gap: 6 }}>
                        <button onClick={() => setPropostaVisualizando(v)} title="Visualizar"
                          style={{ background: "#ecfeff", color: "#0891b2", border: "1px solid #a5f3fc", borderRadius: 8, padding: "5px 11px", fontSize: 11, cursor: "pointer", fontWeight: 600 }}>👁️</button>
                        {/* ✏️ 19/11/2026: botão Editar saiu da lista — a edição é feita pelos detalhes (👁️), com ✏️ em cada bloco */}
                        {podeExcluir && (
                          <button onClick={() => excluir(v)} title="Excluir"
                            style={{ background: "#fef2f2", color: "#dc2626", border: "1px solid #fecaca", borderRadius: 8, padding: "5px 11px", fontSize: 11, cursor: "pointer", fontWeight: 600 }}>🗑️</button>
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

      {propostasFiltradas.length > POR_PAGINA && (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 12, flexWrap: "wrap" as const }}>
          <span style={{ color: "#6b7280", fontSize: 12 }}>
            Mostrando {(paginaAtual - 1) * POR_PAGINA + 1}–{Math.min(paginaAtual * POR_PAGINA, propostasFiltradas.length)} de {propostasFiltradas.length.toLocaleString("pt-BR")}
          </span>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <button onClick={() => setPagina(1)} disabled={paginaAtual === 1} style={btnPag(paginaAtual === 1)}>« Primeira</button>
            <button onClick={() => setPagina(p => Math.max(1, p - 1))} disabled={paginaAtual === 1} style={btnPag(paginaAtual === 1)}>‹ Anterior</button>
            <span style={{ color: "#1f2937", fontSize: 12, fontWeight: 700, padding: "0 8px" }}>Página {paginaAtual} de {totalPaginas}</span>
            <button onClick={() => setPagina(p => Math.min(totalPaginas, p + 1))} disabled={paginaAtual === totalPaginas} style={btnPag(paginaAtual === totalPaginas)}>Próxima ›</button>
            <button onClick={() => setPagina(totalPaginas)} disabled={paginaAtual === totalPaginas} style={btnPag(paginaAtual === totalPaginas)}>Última »</button>
          </div>
        </div>
      )}

      {/* Avisos rodapé */}
      {!podeExcluir && propostas.length > 0 && (
        <p style={{ color: "#9ca3af", fontSize: 11, fontStyle: "italic", margin: 0 }}>🔒 {bloqueadoPorCargo ? "Vendedores e supervisores não podem editar nem excluir vendas depois de lançadas." : "Você não tem permissão para excluir vendas."}</p>
      )}
      {!podeVerTudo && (
        <p style={{ color: "#9ca3af", fontSize: 11, fontStyle: "italic", margin: 0 }}>👤 Você só vê suas próprias propostas. Pra ver as da equipe, peça ao admin para habilitar <b style={{ color: "#6b7280" }}>"Ver vendas da equipe"</b>.</p>
      )}

      {/* ═══ MODAL DE VISUALIZAÇÃO ═══ */}
      {propostaVisualizando && (
        <div onClick={() => { if (edicaoInline) cancelarEdicaoInline(); setPropostaVisualizando(null); }}
          style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.5)", backdropFilter: "blur(4px)", zIndex: 2000, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
          <div onClick={e => e.stopPropagation()}
            style={{
              ...cardStyle,
              width: "100%", maxWidth: 760, maxHeight: "92vh",
              display: "flex", flexDirection: "column", overflow: "hidden",
              boxShadow: "0 20px 50px rgba(0,0,0,0.15), 0 10px 20px rgba(0,0,0,0.08)",
            }}>
            <div style={{ padding: "18px 24px", borderBottom: "1px solid #e5e7eb", display: "flex", justifyContent: "space-between", alignItems: "center", background: "#ffffff" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <div style={{ width: 36, height: 36, borderRadius: 10, background: "#ecfeff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16 }}>👁️</div>
                <div>
                  <h2 style={{ color: "#1f2937", fontSize: 17, fontWeight: 700, margin: 0 }}>Detalhes da Proposta</h2>
                  <p style={{ color: "#6b7280", fontSize: 12, margin: "2px 0 0" }}>{propostaVisualizando.nome} <span style={{ color: "#d1d5db" }}>·</span> #{propostaVisualizando.id}{propostaVisualizando.created_at && <> <span style={{ color: "#d1d5db" }}>·</span> <b style={{ color: "#2563eb" }}>⏰ cadastrada {new Date(propostaVisualizando.created_at).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" })}</b></>}{propostaVisualizando.updated_at && <> <span style={{ color: "#d1d5db" }}>·</span> <b style={{ color: "#7c3aed" }}>✏️ modificada {new Date(propostaVisualizando.updated_at).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })}{propostaVisualizando.atualizado_por ? ` por ${nomeVendedor(propostaVisualizando.atualizado_por)}` : ""}</b></>}</p>
                </div>
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                {!bloqueadoPorCargo && <button onClick={() => { const p = propostaVisualizando; setPropostaVisualizando(null); abrirEditar(p); }}
                  style={{
                    background: "linear-gradient(135deg, #2563eb 0%, #3b82f6 100%)",
                    color: "white", border: "none", borderRadius: 10,
                    padding: "8px 14px", fontSize: 12, fontWeight: 700, cursor: "pointer",
                    boxShadow: "0 4px 12px rgba(37,99,235,0.3)",
                  }}>✏️ Editar</button>}
                <button onClick={() => { if (edicaoInline) cancelarEdicaoInline(); setPropostaVisualizando(null); }}
                  style={{ background: "#f3f4f6", color: "#6b7280", border: "1px solid #e5e7eb", borderRadius: 10, padding: "8px 14px", fontSize: 12, cursor: "pointer", fontWeight: 600 }}>✕ Fechar</button>
              </div>
            </div>

            <div style={{ padding: 24, overflowY: "auto", flex: 1, display: "flex", flexDirection: "column", gap: 20 }}>
              {/* Destaques no topo */}
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 }}>
                <div style={{
                  background: "#f9fafb", borderRadius: 12, padding: 14,
                  border: "1px solid #e5e7eb",
                  borderLeft: `4px solid ${statusMeta(propostaVisualizando.status_venda).cor}`,
                }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                    <p style={{ color: "#6b7280", fontSize: 10, margin: 0, textTransform: "uppercase", fontWeight: 700, letterSpacing: 0.5 }}>Status</p>
                    {!edicaoInline && !bloqueadoPorCargo && <BotaoEditarBloco rotulo="Status" onClick={() => { const p = propostaVisualizando; abrirEditar(p, "status_venda", "status"); setEdicaoInline(true); }} />}
                  </div>
                  <p style={{ color: statusMeta(propostaVisualizando.status_venda).cor, fontSize: 14, margin: "5px 0 0", fontWeight: 700 }}>{propostaVisualizando.status_venda ? `${statusMeta(propostaVisualizando.status_venda).emoji} ${propostaVisualizando.status_venda}` : "—"}</p>
                </div>
                <div style={{
                  background: "#f0fdf4", borderRadius: 12, padding: 14,
                  border: "1px solid #bbf7d0",
                  borderLeft: "4px solid #16a34a",
                }}>
                  <p style={{ color: "#15803d", fontSize: 10, margin: 0, textTransform: "uppercase", fontWeight: 700, letterSpacing: 0.5 }}>Valor</p>
                  <p style={{ color: "#16a34a", fontSize: 16, margin: "5px 0 0", fontWeight: 800, letterSpacing: -0.3 }}>R$ {Number(propostaVisualizando.valor_plano || 0).toFixed(2).replace(".", ",")}</p>
                </div>
                <div style={{
                  background: "#eff6ff", borderRadius: 12, padding: 14,
                  border: "1px solid #bfdbfe",
                  borderLeft: "4px solid #2563eb",
                }}>
                  <p style={{ color: "#1e40af", fontSize: 10, margin: 0, textTransform: "uppercase", fontWeight: 700, letterSpacing: 0.5 }}>Vendedor</p>
                  <p style={{ color: "#1e40af", fontSize: 14, margin: "5px 0 0", fontWeight: 700 }}>{nomeVendedor(propostaVisualizando.vendedor)}</p>
                </div>
              </div>

              {/* ✏️ 19/11/2026: editando o Status ali mesmo (status + datas de instalação/cancelamento) */}
              {edicaoInline && blocoEdit === "status" && propostaEditando && painelEdicaoInline()}
              {salvoInline && <div data-salvo-inline="1" style={{ background: "#f0fdf4", border: "1px solid #bbf7d0", color: "#15803d", borderRadius: 10, padding: "8px 12px", fontSize: 12.5, fontWeight: 700 }}>✅ {salvoInline} salvo</div>}
              {(() => {
                // 👁️ 14/11/2026: detalhes em blocos (Dados da proposta / Pessoais / Endereço / Contato / Plano / Agendamento /
                //    Observações), escondendo os campos vazios — o botão no fim mostra os vazios se precisar.
                const pv: any = propostaVisualizando;
                const ehCnpj = propostaEhCnpj(propostaVisualizando);
                const dc = propostaVisualizando.dados_customizados || {};
                const vazio = (v: any) => v === "" || v === null || v === undefined || (typeof v === "string" && (v.trim() === "" || v.trim() === "—"));
                const secaoDe = (idx: number): string => {
                  const c = camposUnificados[idx];
                  if (c.origem === "fixo") return c.secao || "proposta";
                  if (c.tipo === "textarea") return "observacoes";
                  for (let i = idx - 1; i >= 0; i--) if (camposUnificados[i].origem === "fixo" && camposUnificados[i].secao) return camposUnificados[i].secao!;
                  return "personalizado";
                };
                type Linha = { label: string; valor: any; largo?: boolean };
                const grupos = new Map<string, Linha[]>();
                const add = (sec: string, l: Linha) => { if (!grupos.has(sec)) grupos.set(sec, []); grupos.get(sec)!.push(l); };
                let vazios = 0;
                camposUnificados.forEach((c, idx) => {
                  if (c.slug === "status_venda" || c.slug === "valor_plano" || c.slug === "vendedor" || (c.tipo as string) === "arquivo") return;
                  let v = c.origem === "fixo" ? pv[c.slug] : dc[c.slug];
                  if (c.tipo === "checkbox") v = v === true ? "Sim" : "";
                  else if (c.tipo === "moeda" && !vazio(v)) v = `R$ ${Number(v).toFixed(2).replace(".", ",")}`;
                  else if (c.slug === "data_proposta" && !vazio(v)) {
                    try { const ca = pv.created_at; v = dataBR(v) + (ca && isoLocal(new Date(ca)) === String(pv.data_proposta).slice(0, 10) ? ` às ${new Date(ca).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}` : ""); } catch { /* mantém */ }
                  }
                  else if (c.tipo === "data" && !vazio(v)) v = dataBR(v);
                  else if (c.tipo === "vendedor" && v) v = nomeVendedor(v);
                  else if ((c.tipo as string) === "equipe" && v) v = nomePorId(equipesParaNome, v);
                  else if ((c.tipo as string) === "fila" && v) v = nomePorId(filas, v);
                  else if ((c.tipo as string) === "etiqueta" && v) v = nomePorId(etiquetas, v);
                  else if ((c.tipo as string) === "usuario" && v) v = nomeVendedor(String(v));
                  else if (c.slug === "data_nascimento" && !vazio(v)) v = dataBR(v);
                  let label = c.label;
                  if (ehCnpj && c.origem === "fixo") {
                    if (c.slug === "cpf") label = "CNPJ";
                    else if (c.slug === "nome") label = "Razão Social";
                    else if (["rg", "data_nascimento", "nome_mae"].includes(c.slug)) return; // são do sócio no CNPJ
                  }
                  if (c.slug === "data_nascimento" && !vazio(pv.data_nascimento)) {
                    const id = (() => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(pv.data_nascimento)); if (!m) return null; const h = new Date(); let a = h.getFullYear() - +m[1]; if (h.getMonth() + 1 < +m[2] || (h.getMonth() + 1 === +m[2] && h.getDate() < +m[3])) a--; return a; })();
                    if (id != null && id >= 0) v = `${v} (${id} anos)`;
                  }
                  if (vazio(v) && !verVaziosDetalhe) { vazios++; return; }
                  const sec = secaoDe(idx);
                  const txt = vazio(v) ? "" : String(v);
                  add(sec, { label, valor: txt, largo: c.tipo === "textarea" || !!c.larguraTotal });
                  // 🏢 logo após o CNPJ, Nome Fantasia / Inscrição / Sócio
                  if (ehCnpj && c.origem === "fixo" && c.slug === "cpf") {
                    for (const [slug, lab] of Object.entries(LABELS_CNPJ)) {
                      let x = dc[slug];
                      if (slug === "socio_nascimento" && x) { try { x = dataBR(x); } catch { /* mantém */ } }
                      if (vazio(x) && !verVaziosDetalhe) { vazios++; continue; }
                      add(sec, { label: lab, valor: x ?? "" });
                    }
                  }
                });
                // 📱 20/11/2026: combo → dados da linha móvel no card do plano
                {
                  const planoPv = String(dc.plano_escolhido || pv.plano || "").trim();
                  // a tabela de planos manda (igual à edição); sem ela, a categoria gravada na venda
                  const catPv = String((planoPv ? tabelaPlanosLista?.categoriaEm(planoPv, pv.created_at) : "") || dc.plano_categoria || "");
                  if (catPv === "combo") {
                    const lm = linhasMovel(dc);
                    if (lm.length === 0) add("plano", { label: ROTULO_MOVEL.movel_status, valor: verVaziosDetalhe ? "" : "Não informado" });
                    for (const l of lm) add("plano", l); // aparelho ao lado do chip (sem ocupar a linha inteira)
                  }
                }
                const ordem = ["proposta", "pessoais", "endereco", "contato", "plano", "agendamento", "personalizado", "observacoes"];
                const titulo = (k: string) => k === "observacoes" ? "📝 Observações" : k === "personalizado" ? "⚙️ Outros dados" : (SECOES_LABEL as any)[k]?.titulo || k;
                const secoes = [...grupos.entries()].sort((a, b) => ordem.indexOf(a[0]) - ordem.indexOf(b[0]));
                // ✏️ 19/11/2026: 1º campo de cada bloco (contando os vazios) — o ✏️ do bloco abre a edição nele
                const primeiroDoBloco = new Map<string, string>();
                camposUnificados.forEach((c, idx) => {
                  if (c.slug === "valor_plano" || c.slug === "vendedor" || (c.tipo as string) === "arquivo") return;
                  if (ehCnpj && c.origem === "fixo" && ["rg", "data_nascimento", "nome_mae"].includes(c.slug)) return;
                  const sec = c.slug === "status_venda" ? "agendamento" : secaoDe(idx);
                  if (!primeiroDoBloco.has(sec)) primeiroDoBloco.set(sec, c.slug);
                });
                const pvAtual = propostaVisualizando;
                const editarBloco = (k: string) => () => { abrirEditar(pvAtual, primeiroDoBloco.get(k), k); setEdicaoInline(true); };
                return (
                  <>
                    {secoes.map(([k, linhas]) => <ViewSection key={k} titulo={titulo(k)} cor={(SECOES_LABEL as any)[k]?.cor} campos={linhas}
                      onEditar={edicaoInline || bloqueadoPorCargo ? undefined : editarBloco(k)}
                      edicao={edicaoInline && blocoEdit === k && propostaEditando ? painelEdicaoInline() : undefined} />)}
                    {(vazios > 0 || verVaziosDetalhe) && (
                      <button type="button" data-ver-vazios="1" onClick={() => setVerVaziosDetalhe(x => !x)}
                        style={{ alignSelf: "flex-start", background: "none", border: "none", color: "#6b7280", fontSize: 12, fontWeight: 700, cursor: "pointer", padding: 0, textDecoration: "underline" }}>
                        {verVaziosDetalhe ? "Esconder campos vazios" : `Mostrar ${vazios} campo${vazios === 1 ? "" : "s"} vazio${vazios === 1 ? "" : "s"}`}
                      </button>
                    )}
                  </>
                );
              })()}


              {camposUnificados.filter(c => (c.tipo as string) === "arquivo").map(c => {
                const arquivos: AnexoMeta[] = Array.isArray(propostaVisualizando.dados_customizados?.[c.slug])
                  ? propostaVisualizando.dados_customizados[c.slug] : [];
                return (
                  <div key={c.slug} style={{ marginTop: 18 }}>
                    <h3 style={{ color: "#6b7280", fontSize: 11, fontWeight: 700, margin: "0 0 10px", textTransform: "uppercase" as const, letterSpacing: 0.5 }}>{c.label}</h3>
                    {arquivos.length === 0 ? (
                      <p style={{ color: "#9ca3af", fontSize: 12, margin: 0, fontStyle: "italic" as const }}>Nenhum arquivo anexado</p>
                    ) : (
                      <div style={{ display: "flex", flexDirection: "column" as const, gap: 6 }}>
                        {arquivos.map((a, i) => {
                          // 👁️ 19/11/2026: clicar no arquivo ou em "Visualizar" abre na própria tela; "Baixar" baixa de verdade
                          const visual = tipoVisualAnexo(a);
                          const abrir = () => (visual ? abrirGaleria(arquivos, i) : baixarAnexo(a));
                          return (
                            <div key={i} data-anexo={a.nome}
                              style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", background: "#f9fafb", border: "1px solid #e5e7eb", borderRadius: 8 }}>
                              <span style={{ fontSize: 20 }}>{iconeArquivo(a.tipo)}</span>
                              <button type="button" onClick={abrir} title={visual ? "Visualizar" : "Baixar"}
                                style={{ flex: 1, minWidth: 0, background: "none", border: "none", padding: 0, textAlign: "left", cursor: "pointer", fontFamily: "inherit" }}>
                                <p style={{ color: "#1f2937", fontSize: 12, margin: 0, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" as const }}>{a.nome}</p>
                                <p style={{ color: "#9ca3af", fontSize: 10, margin: "1px 0 0" }}>{formatarTamanhoArquivo(a.tamanho)}</p>
                              </button>
                              {visual && (
                                <button type="button" data-visualizar-anexo="1" onClick={() => abrirGaleria(arquivos, i)}
                                  style={{ background: "#ecfeff", color: "#0e7490", border: "1px solid #a5f3fc", borderRadius: 7, padding: "4px 10px", fontSize: 11, fontWeight: 700, cursor: "pointer" }}>👁️ Visualizar</button>
                              )}
                              <button type="button" data-baixar-anexo="1" onClick={() => baixarAnexo(a)}
                                style={{ background: "#eff6ff", color: "#2563eb", border: "1px solid #bfdbfe", borderRadius: 7, padding: "4px 10px", fontSize: 11, fontWeight: 700, cursor: "pointer" }}>⬇️ Baixar</button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}

              {/* ═══ 💬 COMENTÁRIOS (19/11/2026) — gravados em proposta_logs com acao = "comentario" ═══ */}
              <div data-comentarios="1">
                <h3 style={{ color: "#6b7280", fontSize: 11, fontWeight: 700, margin: "0 0 10px", textTransform: "uppercase", letterSpacing: 0.5 }}>💬 Comentários</h3>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {logsProposta.filter((l: any) => l.acao === "comentario").slice().reverse().map((l: any) => ( /* mais antigo primeiro, como uma conversa */
                    <div key={l.id} data-comentario={l.id} style={{ background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 10, padding: "9px 12px" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                        <b style={{ color: "#92400e", fontSize: 12 }}>{nomeVendedor(l.usuario || "")}</b>
                        <span style={{ color: "#9ca3af", fontSize: 11 }}>{l.created_at ? new Date(l.created_at).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" }) : ""}</span>
                      </div>
                      <div style={{ color: "#1f2937", fontSize: 13, marginTop: 3, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{String(l.detalhes?.texto ?? "")}</div>
                    </div>
                  ))}
                  {!carregandoLogs && !logsProposta.some((l: any) => l.acao === "comentario") && (
                    <p style={{ color: "#9ca3af", fontSize: 12, margin: 0, fontStyle: "italic" }}>Nenhum comentário ainda.</p>
                  )}
                  <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
                    <textarea data-novo-comentario="1" value={textoComentario} onChange={e => setTextoComentario(e.target.value)} maxLength={1000} rows={2}
                      placeholder="Escreva um comentário sobre esta venda…"
                      style={{ flex: 1, border: "1px solid #e5e7eb", borderRadius: 10, padding: "8px 10px", fontSize: 13, fontFamily: "inherit", resize: "vertical", minHeight: 40 }} />
                    <button type="button" data-enviar-comentario="1" disabled={enviandoComentario || !textoComentario.trim()} onClick={() => enviarComentario(propostaVisualizando)}
                      style={{ background: textoComentario.trim() ? "#2563eb" : "#cbd5e1", color: "#fff", border: "none", borderRadius: 10, padding: "9px 14px", fontSize: 12.5, fontWeight: 700, cursor: textoComentario.trim() ? "pointer" : "default", whiteSpace: "nowrap" }}>
                      {enviandoComentario ? "Enviando…" : "Comentar"}
                    </button>
                  </div>
                </div>
              </div>

              {/* ═══ 🕘 HISTÓRICO DE ALTERAÇÕES (quem mexeu na venda) ═══ */}
              <div>
                <h3 style={{ color: "#6b7280", fontSize: 11, fontWeight: 700, margin: "0 0 10px", textTransform: "uppercase", letterSpacing: 0.5 }}>🕘 Histórico de alterações</h3>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {logsTabelaFalta && (
                    <div style={{ background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 10, padding: "10px 14px", color: "#92400e", fontSize: 12, lineHeight: 1.5 }}>
                      ⚠️ A tabela <code style={{ background: "#fef3c7", padding: "1px 6px", borderRadius: 4, fontFamily: "monospace", fontSize: 11 }}>proposta_logs</code> ainda não existe no Supabase — rode o <b>vendas_logs.sql</b> pra começar a registrar quem mexeu em cada venda.
                    </div>
                  )}
                  {carregandoLogs ? (
                    <p style={{ color: "#9ca3af", fontSize: 12, margin: 0 }}>⏳ Carregando histórico...</p>
                  ) : (
                    <>
                      {logsProposta.filter((l: any) => l.acao !== "comentario").map((l: any) => {
                        const quando = l.created_at ? new Date(l.created_at).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
                        const dets: any[] = Array.isArray(l.detalhes) ? l.detalhes : [];
                        const ehExclusao = l.acao === "excluiu";
                        return (
                          <div key={l.id} style={{ background: "#f9fafb", border: "1px solid #e5e7eb", borderLeft: `3px solid ${ehExclusao ? "#dc2626" : "#2563eb"}`, borderRadius: 10, padding: "10px 14px" }}>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                              <span style={{ color: "#1f2937", fontSize: 12.5, fontWeight: 700 }}>
                                {ehExclusao ? "🗑️" : "✏️"} {nomeVendedor(l.usuario || "")} {ehExclusao ? "excluiu a venda" : "editou a venda"}
                              </span>
                              <span style={{ color: "#9ca3af", fontSize: 11, whiteSpace: "nowrap" }}>{quando}</span>
                            </div>
                            {dets.length > 0 && (
                              <div style={{ display: "flex", flexDirection: "column", gap: 3, marginTop: 6 }}>
                                {dets.slice(0, 10).map((d: any, di: number) => (
                                  <div key={di} style={{ fontSize: 11.5, color: "#4b5563", lineHeight: 1.45 }}>
                                    <b style={{ color: "#374151" }}>{labelCampoLog(String(d?.campo || ""))}:</b>{" "}
                                    <span style={{ color: "#9ca3af" }}>{fmtLogVal(d?.de)}</span>
                                    <span style={{ color: "#2563eb", fontWeight: 700 }}> → </span>
                                    <span style={{ color: "#1f2937", fontWeight: 600 }}>{fmtLogVal(d?.para)}</span>
                                  </div>
                                ))}
                                {dets.length > 10 && (
                                  <span style={{ color: "#9ca3af", fontSize: 11 }}>+ {dets.length - 10} outra(s) alteração(ões)</span>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                      {!logsTabelaFalta && !logsProposta.some((l: any) => l.acao !== "comentario") && (
                        <p style={{ color: "#9ca3af", fontSize: 12, margin: 0, fontStyle: "italic" }}>Nenhuma edição registrada — os logs valem pras edições feitas a partir de agora.</p>
                      )}
                      {/* 📌 Cadastro da venda (sempre o evento mais antigo) */}
                      <div style={{ background: "#f0fdf4", border: "1px solid #bbf7d0", borderLeft: "3px solid #16a34a", borderRadius: 10, padding: "10px 14px", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <span style={{ color: "#14532d", fontSize: 12.5, fontWeight: 700 }}>
                          📌 {nomeVendedor(propostaVisualizando.criado_por || propostaVisualizando.vendedor || "")} cadastrou a venda
                        </span>
                        <span style={{ color: "#9ca3af", fontSize: 11, whiteSpace: "nowrap" }}>
                          {propostaVisualizando.created_at ? new Date(propostaVisualizando.created_at).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" }) : ""}
                        </span>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ═══ 👁️ VISUALIZAR ANEXO NA PRÓPRIA TELA (19/11/2026) ═══ */}
      {anexoAberto && (() => {
        const visual = tipoVisualAnexo(anexoAberto);
        return (
          <div data-visualizador-anexo="1" onClick={fecharGaleria}
            style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.75)", zIndex: 2200, display: "flex", alignItems: "center", justifyContent: "center", padding: isMobile ? 10 : 24 }}>
            <div onClick={e => e.stopPropagation()}
              style={{ background: "#fff", borderRadius: 14, width: visual === "audio" && galeriaAnexos!.lista.length === 1 ? "min(520px, 100%)" : "min(1000px, 100%)", maxHeight: "94vh", display: "flex", flexDirection: "column", overflow: "hidden", boxShadow: "0 20px 50px rgba(0,0,0,0.3)" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: "1px solid #e5e7eb" }}>
                <span style={{ fontSize: 18 }}>{iconeArquivo(anexoAberto.tipo)}</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: "#1f2937", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{anexoAberto.nome}</div>
                  <div style={{ fontSize: 10.5, color: "#9ca3af" }}>
                    {formatarTamanhoArquivo(anexoAberto.tamanho)}
                    {galeriaAnexos!.lista.length > 1 && <span data-contador-anexo="1"> · {galeriaAnexos!.i + 1} de {galeriaAnexos!.lista.length}</span>}
                  </div>
                </div>
                <button type="button" onClick={() => baixarAnexo(anexoAberto)}
                  style={{ background: "#eff6ff", color: "#2563eb", border: "1px solid #bfdbfe", borderRadius: 8, padding: "6px 12px", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>⬇️ Baixar</button>
                <button type="button" data-fechar-anexo="1" onClick={fecharGaleria} aria-label="Fechar"
                  style={{ background: "#f3f4f6", border: "none", color: "#6b7280", fontSize: 15, width: 32, height: 32, borderRadius: 8, cursor: "pointer" }}>✕</button>
              </div>
              <div data-area-anexo="1"
                onTouchStart={e => { toqueAnexoRef.current = e.touches[0]?.clientX ?? null; }}
                onTouchEnd={e => { const x0 = toqueAnexoRef.current; toqueAnexoRef.current = null; const x1 = e.changedTouches[0]?.clientX; if (x0 == null || x1 == null) return; const dx = x1 - x0; if (Math.abs(dx) > 50) irParaAnexo(dx < 0 ? 1 : -1); }}
                style={{ position: "relative", flex: 1, minHeight: 0, overflow: "auto", background: visual === "audio" || !visual ? "#fff" : "#0f172a", display: "flex", alignItems: "center", justifyContent: "center" }}>
                {visual === "imagem" && <img key={anexoAberto.url} src={anexoAberto.url} alt={anexoAberto.nome} style={{ maxWidth: "100%", maxHeight: galeriaAnexos!.lista.length > 1 ? "68vh" : "80vh", objectFit: "contain", display: "block" }} />}
                {visual === "pdf" && <iframe key={anexoAberto.url} src={anexoAberto.url} title={anexoAberto.nome} style={{ width: "100%", height: galeriaAnexos!.lista.length > 1 ? "68vh" : "80vh", border: "none", background: "#fff" }} />}
                {visual === "video" && <video key={anexoAberto.url} src={anexoAberto.url} controls autoPlay style={{ maxWidth: "100%", maxHeight: "68vh", display: "block" }} />}
                {visual === "audio" && (
                  <div style={{ padding: "22px 60px", width: "100%", boxSizing: "border-box" }}>
                    <audio key={anexoAberto.url} data-player-audio="1" src={anexoAberto.url} controls autoPlay style={{ width: "100%" }} />
                    <p style={{ fontSize: 11, color: "#9ca3af", margin: "8px 0 0", textAlign: "center" }}>Se o áudio não tocar neste aparelho, use "Baixar".</p>
                  </div>
                )}
                {!visual && (
                  <div style={{ padding: 40, textAlign: "center", color: "#6b7280", fontSize: 13 }}>
                    <div style={{ fontSize: 36 }}>{iconeArquivo(anexoAberto.tipo)}</div>
                    Este tipo de arquivo não dá para mostrar na tela. Use "Baixar".
                  </div>
                )}
                {/* ‹ › setas (só com mais de um arquivo) */}
                {galeriaAnexos!.lista.length > 1 && (
                  <>
                    <button type="button" data-anexo-anterior="1" aria-label="Arquivo anterior" onClick={() => irParaAnexo(-1)}
                      style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", width: 42, height: 42, borderRadius: 999, border: "none", background: "rgba(255,255,255,0.92)", color: "#0f172a", fontSize: 24, fontWeight: 700, cursor: "pointer", boxShadow: "0 2px 8px rgba(0,0,0,0.3)", lineHeight: 1 }}>‹</button>
                    <button type="button" data-anexo-proximo="1" aria-label="Próximo arquivo" onClick={() => irParaAnexo(1)}
                      style={{ position: "absolute", right: 10, top: "50%", transform: "translateY(-50%)", width: 42, height: 42, borderRadius: 999, border: "none", background: "rgba(255,255,255,0.92)", color: "#0f172a", fontSize: 24, fontWeight: 700, cursor: "pointer", boxShadow: "0 2px 8px rgba(0,0,0,0.3)", lineHeight: 1 }}>›</button>
                  </>
                )}
              </div>
              {/* miniaturas embaixo, tipo WhatsApp */}
              {galeriaAnexos!.lista.length > 1 && (
                <div data-miniaturas-anexo="1" style={{ display: "flex", gap: 8, padding: "10px 12px", overflowX: "auto", borderTop: "1px solid #e5e7eb", background: "#f8fafc" }}>
                  {galeriaAnexos!.lista.map((m, k) => {
                    const atual = k === galeriaAnexos!.i;
                    const ehImg = tipoVisualAnexo(m) === "imagem";
                    return (
                      <button type="button" key={k} data-miniatura={k} title={m.nome} onClick={() => setGaleriaAnexos(g => (g ? { ...g, i: k } : g))}
                        style={{ flexShrink: 0, width: 64, height: 64, borderRadius: 9, padding: 0, overflow: "hidden", cursor: "pointer", background: "#fff",
                          border: atual ? "3px solid #2563eb" : "1px solid #e5e7eb", opacity: atual ? 1 : 0.75, display: "flex", alignItems: "center", justifyContent: "center" }}>
                        {ehImg
                          ? <img src={m.url} alt="" loading="lazy" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                          : <span style={{ fontSize: 24 }}>{iconeArquivo(m.tipo)}</span>}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* ═══ TOASTS DE NOVA PROPOSTA ═══ */}
      {notifs.length > 0 && (
        <div style={{ position: "fixed", top: 16, right: 16, zIndex: 2500, display: "flex", flexDirection: "column", gap: 8, maxWidth: 340 }}>
          <style>{`@keyframes notifIn { from { transform: translateX(120%); opacity: 0; } to { transform: translateX(0); opacity: 1; } }`}</style>
          {notifs.map(n => (
            <div key={n.id} onClick={() => setNotifs(prev => prev.filter(x => x.id !== n.id))}
              style={{
                background: "linear-gradient(135deg, #2563eb 0%, #3b82f6 100%)",
                color: "#ffffff", borderRadius: 12, padding: "12px 16px",
                boxShadow: "0 10px 28px rgba(37,99,235,0.45)",
                cursor: "pointer", animation: "notifIn 0.25s ease-out",
              }}
              title="Clique pra fechar">
              <p style={{ margin: 0, fontSize: 13, fontWeight: 800 }}>{n.titulo}</p>
              <p style={{ margin: "3px 0 0", fontSize: 12, opacity: 0.95 }}>{n.msg}</p>
            </div>
          ))}
        </div>
      )}

      {/* ═══ BOTÕES FLUTUANTES 🔄↑↓ ═══ */}
      <div style={{
        position: "fixed", right: 16, bottom: 20, zIndex: 1500,
        display: isMobile ? "none" : "flex", flexDirection: "column", gap: 6, // 📱 no celular cobriam os botões dos cartões; o 🔄 fica ao lado de "Filtros"
      }}>
        <style>{`@keyframes giraAtualiza { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
        <button onClick={recarregarTudo} disabled={atualizando}
          title={atualizando ? "Atualizando..." : "Atualizar dados (sem F5)"}
          style={{
            width: 42, height: 42, borderRadius: "50%",
            background: "#ffffff",
            color: "#2563eb", border: "1px solid #bfdbfe",
            cursor: atualizando ? "wait" : "pointer", fontSize: 17,
            boxShadow: "0 6px 16px rgba(0,0,0,0.10)",
            display: "flex", alignItems: "center", justifyContent: "center",
            fontWeight: 700,
          }}>
          <span style={{ display: "inline-block", animation: atualizando ? "giraAtualiza 0.8s linear infinite" : "none" }}>🔄</span>
        </button>
        {scrollY > 200 && (
          <button onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
            title="Ir para o topo"
            style={{
              width: 42, height: 42, borderRadius: "50%",
              background: "linear-gradient(135deg, #2563eb 0%, #3b82f6 100%)",
              color: "white", border: "none", cursor: "pointer", fontSize: 18,
              boxShadow: "0 6px 16px rgba(37,99,235,0.35)",
              display: "flex", alignItems: "center", justifyContent: "center",
              fontWeight: 700,
            }}>↑</button>
        )}
        <button onClick={() => window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" })}
          title="Ir para o fim"
          style={{
            width: 42, height: 42, borderRadius: "50%",
            background: "#ffffff",
            color: "#2563eb", border: "1px solid #bfdbfe", cursor: "pointer", fontSize: 18,
            boxShadow: "0 6px 16px rgba(0,0,0,0.10)",
            display: "flex", alignItems: "center", justifyContent: "center",
            fontWeight: 700,
          }}>↓</button>
      </div>
    </div>
  );
}

type LinhaView = { label: string; valor: any; largo?: boolean };
function BotaoEditarBloco({ onClick, rotulo }: { onClick: () => void; rotulo: string }) {
  return (
    <button type="button" data-editar-bloco={rotulo} onClick={onClick} title={`Editar ${rotulo}`} aria-label={`Editar ${rotulo}`}
      style={{ background: "#eff6ff", color: "#2563eb", border: "1px solid #bfdbfe", borderRadius: 7, padding: "2px 8px", fontSize: 10.5, fontWeight: 800, cursor: "pointer", textTransform: "none", letterSpacing: 0 }}>
      ✏️ Editar
    </button>
  );
}

function ViewSection({ titulo, campos, cor, onEditar, edicao }: { titulo: string; campos: LinhaView[]; cor?: string; onEditar?: () => void; edicao?: ReactNode }) {
  const todosVazios = campos.every(({ valor: v }) => !v && v !== false);
  return (
    <div data-secao-detalhe={titulo}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, margin: "0 0 8px" }}>
        <h3 style={{ color: cor || "#6b7280", fontSize: 11, fontWeight: 800, margin: 0, textTransform: "uppercase", letterSpacing: 0.5 }}>{titulo}</h3>
        {onEditar && <BotaoEditarBloco onClick={onEditar} rotulo={titulo.replace(/^\W+\s*/u, "")} />}
      </div>
      {edicao ? edicao : todosVazios ? (
        <p style={{ color: "#9ca3af", fontSize: 12, margin: 0, fontStyle: "italic" }}>Nenhuma informação cadastrada</p>
      ) : (
        <div style={{
          display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))",
          gap: 12, background: "#f9fafb", padding: 14, borderRadius: 12,
          border: "1px solid #e5e7eb", borderLeft: cor ? `3px solid ${cor}` : "1px solid #e5e7eb",
        }}>
          {campos.map(({ label, valor, largo }) => {
            const tem = valor !== "" && valor !== null && valor !== undefined;
            return (
              <div key={label} style={largo ? { gridColumn: "1 / -1" } : undefined}>
                <p style={{ color: "#9ca3af", fontSize: 10, margin: 0, textTransform: "uppercase", letterSpacing: 0.3, fontWeight: 700 }}>{label}</p>
                <p style={{
                  color: tem ? "#1f2937" : "#d1d5db", fontSize: 13, margin: "3px 0 0", wordBreak: "break-word",
                  whiteSpace: largo ? "pre-wrap" : undefined, fontWeight: tem ? 600 : 400,
                }}>{tem ? String(valor) : "—"}</p>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
