"use client";
export const dynamic = "force-dynamic";

import { Fragment, useState, useEffect, useMemo, useRef } from "react";
import { IntervaloDatas } from "../../../components/IntervaloDatas";
import { lerValorBR, formatarValorBR } from "../../../lib/planos_tabela";
import { useRouter } from "next/navigation";
import * as XLSX from "xlsx";
import { supabase } from "../../../lib/supabase";
import { useTemPermissao } from "../../../hooks/useTemPermissao";
import { ChatSection } from "../../../chatbot/_sections/ChatSection";
import { situacaoDaVenda, cicloDaVenda, vencimentoEmAberto, faturaEmAbertoMaisAntiga, STATUS_ABERTOS, CICLO as CICLO_COBRANCA, contarSituacoes, rotuloSituacao, SITUACOES, type SituacaoVenda, type EstadoM } from "../../../lib/cobranca_indicadores";

// ═══════════════════════════════════════════════════════════════════════════
// 💰 COBRANÇA — UnitaSystem
// ───────────────────────────────────────────────────────────────────────────
// Single-tenant · Cores azul Unita · Mantém 12 status de fatura e disparos
// Duas fontes:
//   • "Do CRM"     → puxa propostas com status INSTALADA, gera faturas dinâmicas
//   • "Da planilha" → upload CSV/XLSX
// ═══════════════════════════════════════════════════════════════════════════

type Proposta = {
  id: number;
  nome?: string | null;
  telefone1?: string | null;
  telefone2?: string | null;
  telefone3?: string | null;
  plano?: string | null;
  valor_plano?: number | null;
  vencimento?: string | null;
  forma_pagamento?: string | null;
  status_venda?: string | null;
  data_instalacao?: string | null;
  operadora?: string | null;
  estado?: string | null;
  cpf?: string | null;
  dados_customizados?: Record<string, any> | null;
  created_at: string;
};

type ChamadoSuporte = {
  id: number;
  proposta_id: number;
  observacoes?: string | null;
  solucao?: string | null;
  pendencia?: string | null;
  status?: string | null;
  criado_por?: string | null;
  created_at?: string | null;
};

// 🔍 Busca de cliente: nome, telefone, plano, CPF (com ou sem pontos) e OS do CRM
const buscaMatch = (p: Proposta, termo: string): boolean => {
  const t = termo.toLowerCase();
  const dig = termo.replace(/\D/g, "");
  const cpfDig = String(p.cpf || "").replace(/\D/g, "");
  const os = String(p.dados_customizados?.os || "").toLowerCase();
  const custcode = String(p.dados_customizados?.custcode || "").toLowerCase();
  return (p.nome || "").toLowerCase().includes(t)
    || (p.telefone1 || "").includes(termo)
    || (p.telefone2 || "").includes(termo)
    || (p.telefone3 || "").includes(termo)
    // telefone digitado/colado formatado, ex.: "(62) 99999-0000" — compara só os dígitos
    || (dig.length >= 8 && [p.telefone1, p.telefone2, p.telefone3].some(x => String(x || "").replace(/\D/g, "").includes(dig)))
    || (p.plano || "").toLowerCase().includes(t)
    || String(p.cpf || "").toLowerCase().includes(t)
    || (dig.length > 0 && cpfDig.includes(dig))
    || (os.length > 0 && os.includes(t))
    || (custcode.length > 0 && custcode.includes(t));
};

type Canal = { id: number; nome: string; tipo: string; status: string; waba_id?: string };
type Template = {
  id: number; canal_id: number; meta_template_name: string; nome_amigavel: string;
  categoria: string; idioma: string; status: string; componentes: any[];
};
type Campanha = {
  id: number; nome: string; criado_por: string; status: string; modo: string;
  total_contatos: number; total_enviados: number; total_falhas: number;
  created_at: string; finalizado_em?: string;
};

type DetalheErroDisparo = {
  id: string;
  fonte: string;
  nome: string;
  numero: string;
  status: string;
  erro: string;
  criado_em?: string | null;
  enviado_em?: string | null;
  bruto: any;
};

type StatusFatura =
  | "pendente" | "paga" | "paga_atraso" | "paga_parcial" | "promessa"
  | "negociacao" | "acordo" | "nao_pagara" | "cancelada" | "juridico"
  | "protestada" | "atrasada";

type FaturaStatusDB = {
  proposta_id: number; numero_referencia: string;
  status: StatusFatura; data_pagamento?: string | null; forma_pagamento?: string | null;
  valor_pago?: number | null; promessa_data?: string | null; observacoes?: string | null;
  atualizado_por?: string | null; updated_at?: string;
};

type Fatura = {
  proposta: Proposta;
  numero_referencia: string;
  data_vencimento: Date;
  valor: number;
  proporcional: boolean;
  dias_cobertos: number;
  status: StatusFatura;
  status_visual: StatusFatura;
  data_pagamento?: string | null;
  observacoes?: string | null;
  dias_atraso: number;
  // 🆕 dados CRUS da planilha (uma fatura = uma linha real da planilha)
  numero_fatura?: number | null;     // 1..10
  codigo_status?: string | null;     // "01".."05"
  status_planilha?: string | null;   // texto cru "02 - PAGOU ATÉ 30 DIAS..."
  detalhamento?: string | null;
  mes_gross?: string | null;
  nome_banco?: string | null;
  opcao_pagamento?: string | null;   // BOLETO / DACC
  suspensao_fraude?: boolean | null;
  churn?: boolean | null;
  insucesso_dacc?: boolean | null;
  daPlanilha?: boolean;              // veio da planilha (true) ou gerada pelo CRM (false)
};

type AbaKey = "do_crm" | "planilha" | "campanhas" | "atendimentos";
type FiltroVenc = "todos" | "hoje" | "vencendo_7d" | "vencidos" | "este_mes";

// ─── HELPERS ───────────────────────────────────────────────────────────────
const formatBRL = (v: number) =>
  `R$ ${(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const formatNum = (v: number) => (v || 0).toLocaleString("pt-BR");
const formatBRLCompacto = (v: number): string => {
  v = v || 0;
  if (Math.abs(v) >= 1_000_000) return `R$ ${(v / 1_000_000).toFixed(1)}M`;
  if (Math.abs(v) >= 1_000)     return `R$ ${(v / 1_000).toFixed(1)}k`;
  return formatBRL(v);
};

const formatData = (d: Date | string | null | undefined) => {
  if (!d) return "—";
  const dt = typeof d === "string" ? new Date(d + (d.length === 10 ? "T00:00:00" : "")) : d;
  if (isNaN(dt.getTime())) return "—";
  return dt.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" });
};

const formatMesExtenso = (numRef: string): string => {
  const [ano, mes] = numRef.split("-");
  const meses = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
  return `${meses[parseInt(mes, 10) - 1]}/${ano.slice(2)}`;
};

const aplicarStatusEAtrasos = (faturas: Fatura[], statusMap: Map<string, FaturaStatusDB>): Fatura[] => {
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  return faturas.map(f => {
    const chave = `${f.proposta.id}_${f.numero_referencia}`;
    const db = statusMap.get(chave);
    const diasAtraso = Math.round((hoje.getTime() - f.data_vencimento.getTime()) / 86400000);
    // 🆕 fatura que veio da planilha já carrega o status correto (código 01..05).
    //    Só deixamos o operador SOBRESCREVER quando ele mexeu manualmente — ou seja,
    //    quando há uma linha de status com atualizado_por preenchido (ação humana).
    if (f.daPlanilha && (!db || !db.atualizado_por)) {
      return { ...f, dias_atraso: diasAtraso };
    }
    const status = (db?.status || f.status || "pendente") as StatusFatura;
    const visual: StatusFatura = (status === "pendente" && diasAtraso > 0) ? "atrasada" : status;
    return {
      ...f, status, status_visual: visual, dias_atraso: diasAtraso,
      data_pagamento: db?.data_pagamento ?? f.data_pagamento ?? null,
      observacoes: db?.observacoes ?? f.observacoes ?? null,
    };
  });
};

const STATUS_META: Record<StatusFatura, {
  label: string; icone: string; bg: string; border: string; color: string;
  recebido: boolean; pendencia: boolean; descricao: string;
}> = {
  pendente:     { label: "Em vencer",          icone: "⏳", bg: "#fffbeb", border: "#fde68a", color: "#d97706", recebido: false, pendencia: true,  descricao: "Ainda não venceu" },
  atrasada:     { label: "Em aberto",          icone: "🔴", bg: "#fef2f2", border: "#fecaca", color: "#dc2626", recebido: false, pendencia: true,  descricao: "Venceu e não foi paga" },
  paga:         { label: "Paga",               icone: "✅", bg: "#f0fdf4", border: "#bbf7d0", color: "#16a34a", recebido: true,  pendencia: false, descricao: "Paga em dia" },
  paga_atraso:  { label: "Paga c/ atraso",     icone: "⏰", bg: "#ecfdf5", border: "#a7f3d0", color: "#059669", recebido: true,  pendencia: false, descricao: "Paga depois do vencimento" },
  paga_parcial: { label: "Paga parcial",       icone: "💰", bg: "#fffbeb", border: "#fcd34d", color: "#b45309", recebido: true,  pendencia: true,  descricao: "Pagou só parte do valor" },
  promessa:     { label: "Promessa pagto",     icone: "🤝", bg: "#eff6ff", border: "#bfdbfe", color: "#2563eb", recebido: false, pendencia: true,  descricao: "Cliente prometeu pagar" },
  negociacao:   { label: "Em negociação",      icone: "📞", bg: "#f5f3ff", border: "#ddd6fe", color: "#7c3aed", recebido: false, pendencia: true,  descricao: "Renegociando prazo/valor" },
  acordo:       { label: "Acordo / Parcelada", icone: "📋", bg: "#f0f9ff", border: "#bae6fd", color: "#0284c7", recebido: false, pendencia: true,  descricao: "Acordo de parcelamento ativo" },
  nao_pagara:   { label: "Não vai pagar",      icone: "❌", bg: "#fef2f2", border: "#fca5a5", color: "#991b1b", recebido: false, pendencia: false, descricao: "Cliente recusou pagar" },
  cancelada:    { label: "Cancelada",          icone: "🚫", bg: "#f3f4f6", border: "#d1d5db", color: "#6b7280", recebido: false, pendencia: false, descricao: "Fatura anulada / cortesia" },
  juridico:     { label: "Jurídico",           icone: "⚖️", bg: "#fef2f2", border: "#fca5a5", color: "#7f1d1d", recebido: false, pendencia: true,  descricao: "Escalonada pro jurídico" },
  protestada:   { label: "Protestada",         icone: "📋", bg: "#fef2f2", border: "#fca5a5", color: "#7f1d1d", recebido: false, pendencia: true,  descricao: "Em protesto em cartório" },
};

const corStatus = (s: StatusFatura) => {
  const m = STATUS_META[s] || STATUS_META.pendente;
  return { bg: m.bg, border: m.border, color: m.color, label: `${m.icone} ${m.label}` };
};

const normalizarTelefone = (t: string | null | undefined): string => {
  if (!t) return "";
  return String(t).replace(/\D/g, "");
};

const normalizarTelefoneWhatsApp = (t: string | null | undefined): string => {
  let n = normalizarTelefone(t);
  n = n.replace(/^0+/, "");
  if ((n.length === 10 || n.length === 11) && !n.startsWith("55")) return `55${n}`;
  if (n.startsWith("550") && (n.length === 13 || n.length === 14)) return `55${n.slice(3)}`;
  return n;
};

const normalizarTxt = (v: any): string =>
  String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toUpperCase();

const valorAtivoLike = (v: any): boolean => {
  if (v === true) return true;
  if (v === false || v === null || v === undefined) return false;
  if (typeof v === "number") return v > 0;
  const s = normalizarTxt(v);
  if (!s) return false;
  if (["NAO", "N", "NO", "FALSE", "FALSO", "0", "SEM", "SEM DESCONTO", "INATIVO"].includes(s)) return false;
  if (["SIM", "S", "YES", "TRUE", "VERDADEIRO", "1", "ATIVO", "COM DESCONTO"].includes(s)) return true;
  const numero = Number(s.replace(/[^\d,.-]/g, "").replace(/\./g, "").replace(",", "."));
  if (!Number.isNaN(numero) && numero > 0) return true;
  return /DESCONTO|BONIFICACAO|PROMO|PROMOCIONAL/.test(s);
};

const SUPORTE_CRM_META: Record<"ativo" | "pendente" | "finalizado" | "sem", { label: string; color: string; bg: string; border: string }> = {
  ativo: { label: "Suporte ativo", color: "#d97706", bg: "#fffbeb", border: "#fbbf24" },
  pendente: { label: "Suporte pendente", color: "#7c3aed", bg: "#f5f3ff", border: "#c4b5fd" },
  finalizado: { label: "Suporte finalizado", color: "#16a34a", bg: "#f0fdf4", border: "#86efac" },
  sem: { label: "Sem suporte", color: "#64748b", bg: "#f8fafc", border: "#cbd5e1" },
};

const classificarSuporteCrm = (status?: string | null): keyof typeof SUPORTE_CRM_META => {
  const s = normalizarTxt(status);
  if (!s) return "sem";
  if (/RESOLVID|FINALIZ|FECHAD|CONCLUID/.test(s)) return "finalizado";
  if (/PENDENT|AGUARD|ABERT/.test(s)) return "pendente";
  return "ativo";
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
  return { ativo, bruto, label: ativo ? "Desconto ativo" : "Sem desconto" };
};

const substituirVars = (texto: string, vars: Record<string, string>): string =>
  texto.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? "");

// ─── ESTILOS ───────────────────────────────────────────────────────────────
const cardStyle = {
  background: "#ffffff",
  borderRadius: 14,
  border: "1px solid #e5e7eb",
  boxShadow: "0 1px 3px rgba(0,0,0,0.06), 0 1px 2px rgba(0,0,0,0.04)",
};
const inputStyle = {
  background: "#ffffff", border: "1px solid #e5e7eb", borderRadius: 10,
  padding: "9px 12px", color: "#1f2937", fontSize: 13, outline: "none",
  width: "100%", boxSizing: "border-box" as const,
};
const labelStyle = {
  color: "#6b7280", fontSize: 11, fontWeight: 700, textTransform: "uppercase" as const,
  letterSpacing: 0.5, display: "block", marginBottom: 6,
};
const btnPrimario = {
  background: "linear-gradient(135deg, #dc2626 0%, #b91c1c 100%)",
  color: "#ffffff", border: "none", borderRadius: 10, padding: "10px 18px",
  fontSize: 13, cursor: "pointer", fontWeight: 700,
  boxShadow: "0 4px 12px rgba(220,38,38,0.3)",
};
const btnSecundario = {
  background: "#ffffff", color: "#374151", border: "1px solid #e5e7eb",
  borderRadius: 10, padding: "10px 16px", fontSize: 13, cursor: "pointer", fontWeight: 600,
};

const CAMPOS_PLANILHA = [
  { key: "telefone", label: "📱 Telefone (obrigatório)", obrigatorio: true },
  { key: "nome",     label: "👤 Nome do cliente",         obrigatorio: false },
  { key: "valor",    label: "💰 Valor da fatura",         obrigatorio: false },
  { key: "vencimento", label: "📅 Vencimento",            obrigatorio: false },
  { key: "plano",    label: "📦 Plano / produto",         obrigatorio: false },
  { key: "codigo",   label: "🔖 Código / identificador",  obrigatorio: false },
] as const;

// ═══════════════════════════════════════════════════════════════════════════
// 10/12/2026 — Acompanhamento de vendas (aba "Do CRM"): ícones, cores e estilos
// ═══════════════════════════════════════════════════════════════════════════
const ICONES: Record<string, string> = {
  check: "M20 6 9 17l-5-5",
  clock: "M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z",
  alert: "M12 8v5M12 16.5v.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z",
  dash: "M7 12h10",
  chevron: "m9 6 6 6-6 6",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-3.5-3.5",
  filtro: "M4 6h16M7 12h10M10 18h4",
  download: "M12 4v11M7 10l5 5 5-5M5 20h14",
  grafico: "M4 20V11M10 20V5M16 20v-8M21 20H3",
  upload: "M12 16V4M7 9l5-5 5 5M5 20h14",
  x: "M6 6l12 12M18 6 6 18",
  users: "M16 20v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 20v-1a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8",
  ok: "M22 11.1V12a10 10 0 1 1-5.9-9.1M22 4 12 14l-3-3",
  ciclo: "M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5",
  carteira: "M3 7h18v13H3zM3 7l3-4h12l3 4M16 14h2",
  editar: "M4 20h4L19 9l-4-4L4 16v4z",
  enviar: "M22 2 11 13M22 2l-7 20-4-9-9-4 20-7z",
  info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 8v.01",
  copiar: "M9 9h11v11H9zM5 15H4V4h11v1",
  voltar: "m15 6-6 6 6 6",
  bandeira: "M5 21V4M5 4h11l-2 4 2 4H5",
};
function Ico({ n, s = 16, w = 2 }: { n: string; s?: number; w?: number }) {
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={w}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" style={{ flexShrink: 0 }}>
      <path d={ICONES[n] || ""} />
    </svg>
  );
}

const COR_SIT: Record<SituacaoVenda, { cor: string; bg: string; borda: string }> = {
  adimplente: { cor: "#15803d", bg: "#f0fdf4", borda: "#cfe9d8" },
  andamento:  { cor: "#1d4ed8", bg: "#eff6ff", borda: "#d3e1fb" },
  vencido:    { cor: "#b91c1c", bg: "#fef2f2", borda: "#f5d0d0" },
  churn:      { cor: "#7e22ce", bg: "#faf5ff", borda: "#e7d6f7" },
  fraude:     { cor: "#be123c", bg: "#fff1f2", borda: "#f7d0d8" },
};
const COR_M: Record<EstadoM, { cor: string; bg: string; borda: string; icone: string; rotulo: string }> = {
  paga:        { cor: "#15803d", bg: "#f0fdf4", borda: "#bbf7d0", icone: "check", rotulo: "Paga" },
  aberta:      { cor: "#b45309", bg: "#fffbeb", borda: "#fde68a", icone: "clock", rotulo: "Em aberto, ainda não venceu" },
  vencida:     { cor: "#b91c1c", bg: "#fef2f2", borda: "#fecaca", icone: "alert", rotulo: "Vencida" },
  inexistente: { cor: "#94a3b8", bg: "#f8fafc", borda: "#e2e8f0", icone: "dash",  rotulo: "Fatura não existe" },
};
const TRILHA_M: Record<EstadoM, { fundo: string; borda: string; icone: string; estilo?: string }> = {
  paga:        { fundo: "#16a34a", borda: "#16a34a", icone: "#fff" },
  aberta:      { fundo: "#fffbeb", borda: "#f59e0b", icone: "#b45309" },
  vencida:     { fundo: "#fef2f2", borda: "#ef4444", icone: "#dc2626" },
  inexistente: { fundo: "#fff",    borda: "#cbd5e1", icone: "#94a3b8", estilo: "dashed" },
};
const formatarTelefone = (t?: string | null) => {
  const d = String(t || "").replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return String(t || "").trim();
};
const separarPlano = (p?: string | null) => {
  const t = String(p || "").trim();
  if (!t) return null;
  const i = t.indexOf("+");
  return i > 0 ? { base: t.slice(0, i).trim(), extra: t.slice(i + 1).trim() } : { base: t, extra: "" };
};
const ufDe = (e?: string | null) => { const u = String(e || "").trim().toUpperCase(); return /^[A-Z]{2}$/.test(u) ? u : ""; };
const ROTULO_M: Record<EstadoM, string> = { paga: "Paga", aberta: "A vencer", vencida: "Vencida", inexistente: "Sem fatura" };
const COR_DATA: Record<"futuro" | "hoje" | "vencido", string> = { futuro: "#64748b", hoje: "#b45309", vencido: "#b91c1c" };
const ROTULO_DATA: Record<"futuro" | "hoje" | "vencido", string> = { futuro: "vencimento futuro", hoje: "vence hoje", vencido: "vencimento já passou" };
const MESES_CURTOS = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
const rotuloMesRef = (ref: string) => { const [y, m] = ref.split("-"); return `${MESES_CURTOS[Number(m) - 1]}/${y.slice(2)}`; };
const dataCompleta = (d: Date | null | undefined) => (d && !isNaN(d.getTime()) ? d.toLocaleDateString("pt-BR") : "—");
const STATUS_NEGOCIACAO = new Set(["promessa", "negociacao", "acordo", "juridico", "protestada", "nao_pagara", "paga_parcial"]);

const CSS_ACOMP = `
.acp{--acp-azul:#2563eb;--acp-tx:#0f172a;--acp-tx2:#475569;--acp-tx3:#64748b;--acp-borda:#e2e8f0}
.acp-card{background:#fff;border:1px solid var(--acp-borda);border-radius:12px;box-shadow:0 1px 2px rgba(15,23,42,.04)}
.acp-btn{display:inline-flex;align-items:center;gap:7px;height:38px;padding:0 14px;border-radius:9px;font-size:13px;font-weight:600;cursor:pointer;border:1px solid var(--acp-borda);background:#fff;color:#334155;white-space:nowrap;font-family:inherit}
.acp-btn:hover{background:#f8fafc;border-color:#cbd5e1}
.acp-btn--pri{background:var(--acp-azul);border-color:var(--acp-azul);color:#fff}
.acp-btn--pri:hover{background:#1d4ed8;border-color:#1d4ed8}
.acp-btn:disabled{opacity:.5;cursor:not-allowed}
.acp-btn[aria-expanded=true]{background:#eff6ff;border-color:#93c5fd;color:#1d4ed8}
.acp-chip{display:inline-flex;align-items:center;gap:7px;height:34px;padding:0 14px;border-radius:999px;border:1px solid var(--acp-borda);background:#fff;color:#334155;font-size:13.5px;font-weight:600;cursor:pointer;white-space:nowrap;font-family:inherit}
.acp-chip:hover{border-color:#cbd5e1;background:#f8fafc}
.acp-chip[aria-pressed=true]{background:var(--acp-azul);border-color:var(--acp-azul);color:#fff;box-shadow:0 2px 6px rgba(37,99,235,.25)}
.acp-chip[aria-pressed=true] .acp-ponto{box-shadow:0 0 0 2px #fff}
.acp-chip .acp-n{font-size:12.5px;font-weight:700;color:var(--acp-tx3);font-variant-numeric:tabular-nums}
.acp-chip[aria-pressed=true] .acp-n{color:#dbeafe}
.acp-tab{height:42px;padding:0 2px;margin-right:24px;border:none;background:none;font-size:14px;font-weight:600;color:var(--acp-tx3);cursor:pointer;border-bottom:2px solid transparent;display:inline-flex;align-items:center;gap:8px;font-family:inherit;white-space:nowrap}
.acp-tab[aria-selected=true]{color:#1d4ed8;border-bottom-color:var(--acp-azul)}
.acp-tab:hover{color:var(--acp-tx)}
.acp-abrir{width:32px;height:32px;border-radius:8px;border:1px solid transparent;background:transparent;color:var(--acp-tx3);display:inline-flex;align-items:center;justify-content:center;cursor:pointer}
.acp-abrir:hover{background:#eff6ff;color:var(--acp-azul);border-color:#bfdbfe}
.acp-pg{min-width:32px;height:32px;padding:0 8px;border-radius:8px;border:1px solid var(--acp-borda);background:#fff;color:#334155;font-size:13px;font-weight:600;cursor:pointer;font-variant-numeric:tabular-nums;font-family:inherit}
.acp-pg:hover:not(:disabled){background:#f8fafc}
.acp-pg[aria-current=page]{background:var(--acp-azul);border-color:var(--acp-azul);color:#fff}
.acp-pg:disabled{opacity:.45;cursor:not-allowed}
.acp-busca{position:relative;flex:1 1 300px;min-width:240px}
.acp-busca svg{position:absolute;left:11px;top:50%;transform:translateY(-50%);color:#94a3b8}
.acp-input,.acp-txt{height:38px;border:1px solid var(--acp-borda);border-radius:9px;font-size:13px;color:var(--acp-tx);background:#fff;outline:none;width:100%;box-sizing:border-box;font-family:inherit}
.acp-input{padding:0 12px 0 34px}
.acp-txt{padding:0 10px}
.acp-input:focus,.acp-txt:focus{border-color:var(--acp-azul);box-shadow:0 0 0 3px rgba(37,99,235,.18)}
.acp-btn:focus-visible,.acp-chip:focus-visible,.acp-tab:focus-visible,.acp-abrir:focus-visible,.acp-pg:focus-visible,.acp-lnk:focus-visible{outline:2px solid var(--acp-azul);outline-offset:2px}
.acp-tabela{width:100%;border-collapse:separate;border-spacing:0;table-layout:fixed}
.acp-tabela th{position:sticky;top:var(--acp-sticky,0px);z-index:3;background:#f8fafc;color:#475569;font-size:11.5px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;text-align:left;padding:11px 10px;border-bottom:1px solid var(--acp-borda);white-space:nowrap}
.acp-tabela th.acp-c,.acp-tabela td.acp-c{text-align:center;padding-left:6px;padding-right:6px}
.acp-tabela td{padding:11px 10px;border-bottom:1px solid #eef2f6;vertical-align:middle}
.acp-tabela th:first-child,.acp-tabela td:first-child{padding-left:14px}
.acp-tabela th:last-child,.acp-tabela td:last-child{padding-right:8px;padding-left:0}
.acp-tabela tbody tr:last-child td{border-bottom:none}
.acp-row{cursor:pointer;transition:background .12s}
.acp-row:hover,.acp-row:focus-within{background:#f5f8fd}
.acp-row:hover td:first-child{box-shadow:inset 3px 0 0 #93c5fd}
.acp-row[data-sel="1"]{background:#eef4ff}
.acp-row[data-sel="1"] td:first-child{box-shadow:inset 3px 0 0 var(--acp-azul)}
.acp-m{position:relative;display:inline-flex;align-items:center;gap:4px;height:26px;padding:0 8px 0 6px;border-radius:7px;border:1px solid;font-size:12px;font-weight:700;outline:none;cursor:default;font-variant-numeric:tabular-nums}
.acp-m--g{height:30px;width:100%;max-width:120px;box-sizing:border-box;justify-content:center;padding:0 8px;gap:6px;border-radius:8px;font-size:13px;font-weight:600;white-space:nowrap}
.acp-trilha{display:inline-flex;align-items:flex-start}
.acp-trilha-l{width:12px;height:2px;margin-top:11px;border-radius:2px;background:#e2e8f0}
.acp-trilha-l[data-ok="1"]{background:#86efac}
.acp-step{position:relative;display:inline-flex;flex-direction:column;align-items:center;gap:3px;outline:none;cursor:default}
.acp-step-o{width:24px;height:24px;border-radius:50%;border:1.5px solid;display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box}
.acp-step-l{font-size:10.5px;font-weight:700;color:#64748b;letter-spacing:.03em;line-height:1}
.acp-step:focus-visible .acp-step-o{box-shadow:0 0 0 3px rgba(37,99,235,.35)}
.acp-step:hover .acp-tip,.acp-step:focus .acp-tip{opacity:1;visibility:visible}
.acp-tel{display:inline-flex;align-items:center;gap:2px;max-width:100%;min-width:0}
.acp-copiar{width:0;height:22px;padding:0;flex:none;overflow:hidden;border-radius:6px;border:none;background:transparent;color:#94a3b8;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;opacity:0;transition:opacity .12s}
.acp-row:hover .acp-copiar,.acp-row:focus-within .acp-copiar,.acp-copiar[data-ok="1"]{opacity:1;width:22px}
.acp-copiar:hover{background:#eff6ff;color:var(--acp-azul)}
.acp-copiar:focus-visible{outline:2px solid var(--acp-azul);outline-offset:1px}
.acp-sit2{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:600;white-space:nowrap}
.acp-cel{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.acp-m:focus-visible,.acp-dt:focus-visible{box-shadow:0 0 0 3px rgba(37,99,235,.35);border-radius:6px}
.acp-tip{position:absolute;bottom:calc(100% + 8px);left:50%;transform:translateX(-50%);background:#0f172a;color:#e2e8f0;font-size:12px;font-weight:500;line-height:1.55;padding:8px 10px;border-radius:8px;white-space:nowrap;box-shadow:0 8px 20px rgba(15,23,42,.25);opacity:0;visibility:hidden;transition:opacity .12s;z-index:30;pointer-events:none;text-align:left}
.acp-tip b{color:#fff;font-weight:700}
.acp-m:hover .acp-tip,.acp-m:focus .acp-tip,.acp-dt:hover .acp-tip,.acp-dt:focus .acp-tip{opacity:1;visibility:visible}
.acp-dt{position:relative;outline:none;display:inline-block}
.acp-dt .acp-tip{left:auto;right:0;transform:none}
.acp-num{font-variant-numeric:tabular-nums}
.acp-lnk{background:none;border:none;padding:0;color:var(--acp-azul);font-weight:600;font-size:13px;cursor:pointer;font-family:inherit}
.acp-lnk:hover{text-decoration:underline}
.acp-sec{padding:16px 20px;border-bottom:1px solid #f1f5f9}
.acp-sec h3{margin:0 0 10px;font-size:12px;font-weight:700;color:var(--acp-tx3);text-transform:uppercase;letter-spacing:.04em}
.acp-dl{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 16px;margin:0}
.acp-dl dt{font-size:12px;color:var(--acp-tx3);margin:0 0 2px}
.acp-dl dd{margin:0;font-size:13.5px;color:var(--acp-tx);font-weight:600;word-break:break-word}
.acp-tag{display:inline-flex;align-items:center;gap:5px;height:22px;padding:0 8px;border-radius:6px;font-size:12px;font-weight:600}
.acp-sit{display:inline-flex;align-items:center;gap:7px;height:28px;padding:0 11px;border-radius:999px;border:1px solid;font-size:13px;font-weight:600;white-space:nowrap}
.acp-kpi-n{font-size:clamp(22px,1.75vw,30px);font-weight:700;letter-spacing:-.02em;line-height:1.15;white-space:nowrap}
@media (max-width:600px){.acp-kpi-n{letter-spacing:-.03em}}
@media (max-width:767px){.acp-dl{grid-template-columns:1fr 1fr}}
.cc-raiz{position:fixed;inset:0;z-index:300;display:flex;align-items:center;justify-content:center;padding:4vh 3vw}
.cc-fundo{position:absolute;inset:0;background:rgba(15,23,42,.45)}
.cc-modal{position:relative;width:min(94vw,1160px);max-height:92vh;background:#fff;border-radius:16px;box-shadow:0 28px 70px rgba(15,23,42,.24),0 2px 8px rgba(15,23,42,.06);display:flex;flex-direction:column;color:#0f172a;overflow:hidden}
.cc-cab{flex:none;display:flex;align-items:center;gap:16px;padding:16px 24px 14px;border-bottom:1px solid #e9eef4}
.cc-nome{margin:0;font-size:22px;line-height:1.25;font-weight:700;letter-spacing:-.02em;color:#0f172a;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cc-linha-sit{display:flex;flex-wrap:wrap;align-items:center;gap:4px 16px;margin-top:5px;font-size:14px;color:#475569}
.cc-linha-sit>span:not(.acp-sit2){position:relative}
.cc-flag{font-weight:600}
.cc-cab-acoes{display:flex;align-items:center;gap:8px;flex:none}
.cc-nav{display:inline-flex;align-items:center;gap:2px;height:36px;padding:0 2px;border:1px solid #e2e8f0;border-radius:10px;background:#fff}
.cc-nav-btn{width:32px;height:30px;border:none;background:transparent;border-radius:7px;color:#334155;display:inline-flex;align-items:center;justify-content:center;cursor:pointer}
.cc-nav-btn:hover:not(:disabled){background:#eff6ff;color:#1d4ed8}
.cc-nav-btn:disabled{color:#cbd5e1;cursor:default}
.cc-nav-pos{min-width:64px;text-align:center;font-size:13px;color:#64748b;white-space:nowrap}
.cc-nav-pos b{color:#0f172a;font-weight:700}
.cc-cab-sep{width:1px;height:24px;background:#e2e8f0;margin:0 4px}
.cc-editar{height:36px;padding:0 14px}
.cc-fechar{width:36px!important;height:36px!important}
.cc-corpo{flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain}
.cc-dados{display:grid;grid-template-columns:minmax(0,4fr) minmax(0,7fr);gap:14px;padding:16px 24px 0}
.cc-bloco{border:1px solid #e9eef4;border-radius:12px;padding:12px 16px 14px;background:#fbfcfd}
.cc-bloco h3,.cc-ciclo-cab h3{margin:0 0 10px;font-size:12px;font-weight:700;color:#64748b;letter-spacing:.06em;text-transform:uppercase}
.cc-ids,.cc-contrato{display:grid;gap:12px 20px;margin:0}
.cc-ids{grid-template-columns:repeat(2,minmax(0,1fr))}
.cc-contrato{grid-template-columns:repeat(4,minmax(0,1fr))}
.cc-ids>div,.cc-contrato>div{min-width:0}
.cc-ids dt,.cc-contrato dt{font-size:12.5px;color:#64748b;margin:0 0 3px;line-height:1.3}
.cc-ids dd,.cc-contrato dd{margin:0;font-size:15px;font-weight:600;color:#1e293b;line-height:1.35;min-width:0}
.cc-ids dd{display:flex;align-items:center;gap:4px;height:28px}
.cc-ids dd>.acp-num{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cc-tel dd{font-size:16.5px;font-weight:700;color:#0f172a}
.cc-contrato dd{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-height:28px;display:flex;align-items:center}
.cc-contrato dd>*{overflow:hidden;text-overflow:ellipsis}
.cc-contrato .cc-destaque{grid-column:span 2}
.cc-contrato .cc-destaque+.cc-destaque{grid-column:span 1}
.cc-contrato .cc-destaque dd{font-size:17px;font-weight:700;color:#0f172a;display:block;line-height:28px}
.cc-contrato--info{grid-template-columns:repeat(3,minmax(0,1fr))}
.cc-contrato--info dd{white-space:normal;display:block;min-height:0}
.cc-copiar{position:relative;width:28px;height:28px;border:1px solid transparent;background:transparent;border-radius:7px;color:#94a3b8;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;flex:none;padding:0}
.cc-copiar:hover{background:#eff6ff;color:#2563eb;border-color:#dbeafe}
.cc-copiar[data-ok="1"]{color:#15803d;background:#f0fdf4;border-color:#bbf7d0}
.cc-copiar::after{content:attr(data-tip);position:absolute;bottom:calc(100% + 6px);left:50%;transform:translateX(-50%);background:#0f172a;color:#fff;font-size:11.5px;font-weight:500;line-height:1;padding:6px 8px;border-radius:6px;white-space:nowrap;opacity:0;pointer-events:none;transition:opacity .12s;z-index:5}
.cc-copiar:hover::after,.cc-copiar:focus-visible::after,.cc-copiar[data-ok="1"]::after{opacity:1}
.cc-copiar:focus-visible,.cc-mais:focus-visible,.cc-acao:focus-visible,.cc-aba:focus-visible,.cc-sel input:focus-visible,.cc-nav-btn:focus-visible{outline:2px solid #2563eb;outline-offset:2px}
.cc-vazio{color:#94a3b8;font-weight:500}
.cc-sec{padding:16px 24px 0}
.cc-ciclo-cab{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:10px}
.cc-ciclo-cab h3{margin:0}
.cc-progresso{display:flex;align-items:center;gap:10px;font-size:13px;color:#475569;font-weight:600}
.cc-segs{display:inline-flex;gap:4px}
.cc-segs i{display:block;width:30px;height:6px;border-radius:3px}
.cc-fats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}
.cc-fat{position:relative;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:14px 16px 10px;display:flex;flex-direction:column;gap:10px;box-shadow:0 1px 2px rgba(15,23,42,.04);transition:border-color .12s,box-shadow .12s}
.cc-fat:hover{border-color:#cbd5e1}
.cc-fat[data-prioritaria="1"]{border-color:#c3d4f3}
.cc-fat[data-sel="1"]{border-color:#93c5fd;box-shadow:0 0 0 3px rgba(37,99,235,.10);background:#fbfdff}
.cc-fat-top{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:26px}
.cc-fat-id{display:flex;align-items:center;gap:8px;min-width:0}
.cc-fat-m{font-size:18px;font-weight:800;letter-spacing:-.01em;color:#0f172a;line-height:1}
.cc-prior{display:inline-flex;align-items:center;gap:4px;height:22px;padding:0 8px;border-radius:999px;background:#eff6ff;color:#1d4ed8;font-size:11.5px;font-weight:600;white-space:nowrap}
.cc-status{display:inline-flex;align-items:center;gap:5px;height:26px;padding:0 10px;border-radius:999px;border:1px solid;font-size:12.5px;font-weight:600;white-space:nowrap;flex:none}
.cc-fat-valor{font-size:26px;font-weight:700;letter-spacing:-.025em;line-height:1.05;white-space:nowrap}
.cc-fat-linhas{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:2px 12px;font-size:14px;min-height:20px}
.cc-fat-venc{display:flex;gap:6px;margin:0}
.cc-fat-venc dt{color:#64748b}
.cc-fat-venc dd{margin:0;color:#0f172a;font-weight:600}
.cc-fat-det{font-weight:600;font-size:13.5px}
.cc-fat-acoes{display:flex;align-items:center;gap:8px;border-top:1px solid #f1f5f9;padding-top:10px;margin-top:auto}
.cc-sel{flex:1;display:inline-flex;align-items:center;gap:8px;font-size:13px;font-weight:500;color:#475569;cursor:pointer;user-select:none;min-height:34px}
.cc-sel input{width:17px;height:17px;accent-color:#2563eb;cursor:pointer;margin:0}
.cc-fat[data-sel="1"] .cc-sel{color:#1d4ed8;font-weight:600}
.cc-acao{height:34px;padding:0 12px;border-radius:8px;border:1px solid #cbd5e1;background:#fff;color:#1d4ed8;font-size:13px;font-weight:600;display:inline-flex;align-items:center;justify-content:center;gap:6px;cursor:pointer;font-family:inherit;white-space:nowrap}
.cc-acao:hover{background:#eff6ff;border-color:#93c5fd}
.cc-mais{width:34px;height:34px;border-radius:8px;border:1px solid #e2e8f0;background:#fff;color:#475569;font-size:16px;line-height:1;cursor:pointer;font-family:inherit;flex:none}
.cc-mais:hover,.cc-mais[aria-expanded=true]{background:#f1f5f9}
.cc-mudo{font-size:12.5px;color:#94a3b8;height:34px;display:inline-flex;align-items:center}
.cc-menu-wrap{position:relative}
.cc-menu{position:absolute;right:0;bottom:calc(100% + 6px);z-index:20;min-width:250px;background:#fff;border:1px solid #e2e8f0;border-radius:10px;box-shadow:0 12px 28px rgba(15,23,42,.16);padding:5px;display:grid}
.cc-menu button{text-align:left;padding:9px 11px;border:none;background:none;border-radius:7px;font-size:13.5px;color:#1e293b;cursor:pointer;font-family:inherit}
.cc-menu button:hover,.cc-menu button:focus-visible{background:#eff6ff;color:#1d4ed8;outline:none}
.cc-resumo{display:flex;align-items:center;gap:20px;margin-top:12px;padding:10px 16px;border-radius:12px;background:#f8fafc;border:1px solid #eef2f6}
.cc-res-item{flex:1;min-width:0;display:flex;align-items:baseline;flex-wrap:wrap;gap:2px 10px}
.cc-res-item b{font-size:18px;font-weight:700;letter-spacing:-.01em}
.cc-res-sep{width:1px;align-self:stretch;background:#e2e8f0}
.cc-rot{display:inline-flex;align-items:center;gap:5px;font-size:13px;color:#475569;font-weight:600}
.cc-res-sub{font-size:13px;color:#64748b}
.cc-abas-sec{padding-bottom:14px}
.cc-abas{display:flex;gap:26px;border-bottom:1px solid #e2e8f0}
.cc-aba{height:40px;border:none;background:none;padding:0;font-size:14px;font-weight:600;color:#64748b;box-shadow:inset 0 -2px 0 transparent;cursor:pointer;display:inline-flex;align-items:center;gap:8px;white-space:nowrap;font-family:inherit;flex:none}
.cc-aba:hover{color:#334155}
.cc-aba[aria-selected=true]{color:#0f172a;box-shadow:inset 0 -2px 0 #2563eb}
.cc-aba-n{font-size:12px;min-width:20px;height:19px;padding:0 6px;border-radius:999px;background:#f1f5f9;color:#475569;display:inline-flex;align-items:center;justify-content:center}
.cc-aba-n[data-zero="1"]{color:#94a3b8}
.cc-aba[aria-selected=true] .cc-aba-n{background:#dbeafe;color:#1d4ed8}
.cc-pan{padding-top:10px}
.cc-vazio-bloco{margin:0;padding:2px 0;font-size:13.5px;color:#64748b}
.cc-lista{list-style:none;margin:0;padding:0;display:grid}
.cc-lista li{padding:10px 0;border-bottom:1px solid #f1f5f9}
.cc-lista li:first-child{padding-top:2px}
.cc-lista li:last-child{border-bottom:none}
.cc-li-cab{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 12px;font-size:13.5px;color:#475569}
.cc-li-cab b{font-size:14px}
.cc-li-data{margin-left:auto;color:#64748b;font-size:13px}
.cc-lista p{margin:4px 0 0;font-size:14px;color:#1e293b;white-space:pre-wrap;line-height:1.45}
.cc-li-pe{margin-top:3px;font-size:12.5px;color:#64748b}
.cc-det-fats{margin-top:14px}
.cc-det-fats h4{margin:0 0 6px;font-size:12px;font-weight:700;color:#64748b;letter-spacing:.06em;text-transform:uppercase}
.cc-det-fats table{width:100%;border-collapse:collapse;font-size:13.5px}
.cc-det-fats th,.cc-det-fats td{text-align:left;padding:7px 10px 7px 0;border-bottom:1px solid #f1f5f9;color:#1e293b}
.cc-det-fats thead th{font-size:12px;font-weight:600;color:#64748b}
.cc-det-fats tbody th{font-weight:700;width:60px}
.cc-rodape{flex:none;display:flex;align-items:center;gap:10px;padding:12px 24px;border-top:1px solid #e9eef4;background:#fbfcfd}
.cc-rodape--aviso{background:#fffbeb;border-top-color:#fde68a}
.cc-rod-info{flex:1;min-width:0;display:flex;flex-direction:column;font-size:13px;color:#64748b}
.cc-rod-info b{font-size:14px;color:#0f172a}
@media (max-height:820px) and (min-width:768px){.cc-raiz{padding:2vh 3vw}.cc-modal{max-height:96vh}.cc-cab{padding:12px 24px 10px}.cc-nome{font-size:21px}.cc-linha-sit{margin-top:3px}.cc-dados{padding-top:12px}.cc-sec{padding-top:12px}.cc-bloco{padding:10px 16px 12px}.cc-bloco h3{margin-bottom:6px}.cc-ids,.cc-contrato{gap:8px 20px}.cc-ciclo-cab{margin-bottom:8px}.cc-fat{gap:8px;padding:12px 14px 8px}.cc-fat-valor{font-size:24px}.cc-fat-acoes{padding-top:8px}.cc-resumo{margin-top:10px;padding:8px 16px}.cc-res-item b{font-size:17px}.cc-aba{height:38px}.cc-pan{padding-top:8px}.cc-abas-sec{padding-bottom:12px}.cc-rodape{padding:10px 24px}}
@media (max-width:1100px){.cc-fat-linhas{flex-direction:column;align-items:flex-start}}
@media (max-width:1000px){.cc-dados{grid-template-columns:1fr}.cc-ids{grid-template-columns:repeat(2,minmax(0,1fr))}.cc-sel span{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}.cc-fats{gap:12px}.cc-prior{font-size:0;gap:0;width:22px;padding:0;justify-content:center}.cc-prior svg{width:12px;height:12px}}
@media (max-width:767px){
.cc-raiz{padding:0}
.cc-modal{width:100vw;height:100dvh;max-height:none;border-radius:0}
.cc-cab{padding:12px 14px 10px;flex-wrap:wrap;gap:10px}.cc-cab>div:first-child{flex-basis:100%;order:2}.cc-cab-acoes{width:100%;justify-content:space-between;order:1}
.cc-editar span{display:none}.cc-editar{padding:0 10px}.cc-cab-sep{display:none}
.cc-dados{padding:12px 14px 0;gap:12px}.cc-sec{padding:16px 14px 0}.cc-abas-sec{padding-bottom:14px}.cc-rodape{padding:10px 14px}
.cc-nome{font-size:20px;white-space:normal}
.cc-bloco{padding:12px 14px 14px}
.cc-ids{grid-template-columns:repeat(2,minmax(0,1fr))}.cc-ids .cc-tel{grid-column:1/-1}.cc-ids .cc-tel[data-vazio]{display:none}
.cc-contrato{grid-template-columns:repeat(2,minmax(0,1fr))}.cc-contrato .cc-destaque{grid-column:1/-1}.cc-contrato .cc-destaque+.cc-destaque{grid-column:span 1}.cc-contrato .cc-destaque dd{white-space:normal;line-height:1.3}
.cc-contrato--info{grid-template-columns:repeat(2,minmax(0,1fr))}
.cc-sel span{position:static;width:auto;height:auto;overflow:visible;clip:auto}
.cc-prior{font-size:11.5px;gap:4px;width:auto;padding:0 8px}
.cc-fats{grid-template-columns:1fr;gap:10px}
.cc-fat-linhas{flex-direction:row;align-items:baseline}
.cc-fat-valor{font-size:24px}
.cc-resumo{flex-direction:column;align-items:stretch;gap:8px}.cc-res-sep{width:auto;height:1px}
.cc-abas{gap:20px;overflow-x:auto;scrollbar-width:none}.cc-abas::-webkit-scrollbar{display:none}
.cc-rodape--aviso{flex-wrap:wrap}.cc-rodape--aviso .cc-rod-info{flex-basis:100%}
.cc-rodape:not(.cc-rodape--aviso) .cc-rod-info span{display:none}
}

`;

function MarcaM({ m, estado, f, grande = false, trilha = false }: { m: number; estado: EstadoM; f: Fatura | null; grande?: boolean; trilha?: boolean }) {
  const k = COR_M[estado];
  const pago = estado === "paga";
  const dica = (
    <span className="acp-tip" role="tooltip">
      <b>Fatura M{m}</b><br />
      {f ? (<>
        Valor: {formatBRL(f.valor)}<br />
        Vencimento: {dataCompleta(f.data_vencimento)}<br />
        Situação: {pago && f.status_visual === "paga_atraso" ? "Paga com atraso" : k.rotulo}{estado === "vencida" ? ` (${f.dias_atraso} dia${f.dias_atraso === 1 ? "" : "s"})` : ""}
      </>) : "Ainda não existe fatura M" + m}
    </span>
  );
  if (trilha) {
    const t = TRILHA_M[estado];
    return (
      <span className="acp-step" tabIndex={0} data-m={m} data-estado={estado} onClick={e => e.stopPropagation()}
        aria-label={`M${m}: ${k.rotulo}${f ? `, ${formatBRL(f.valor)}, vencimento ${dataCompleta(f.data_vencimento)}` : ""}`}>
        <span className="acp-step-o" style={{ background: t.fundo, borderColor: t.borda, borderStyle: (t.estilo as any) || "solid", color: t.icone }}><Ico n={k.icone} s={13} w={2.8} /></span>
        <span className="acp-step-l">M{m}</span>
        {dica}
      </span>
    );
  }
  return (
    <span className={grande ? "acp-m acp-m--g" : "acp-m"} tabIndex={0} data-m={m} data-estado={estado} onClick={e => e.stopPropagation()}
      aria-label={`M${m}: ${k.rotulo}${f ? `, ${formatBRL(f.valor)}, vencimento ${dataCompleta(f.data_vencimento)}` : ""}`}
      style={{ color: k.cor, background: k.bg, borderColor: k.borda }}>
      {grande ? <><Ico n={k.icone} s={15} w={2.4} /><span className="acp-m-txt">{ROTULO_M[estado]}</span></> : <><Ico n={k.icone} s={13} w={2.4} />M{m}</>}
      <span className="acp-tip" role="tooltip">
        <b>Fatura M{m}</b><br />
        {f ? (<>
          Valor: {formatBRL(f.valor)}<br />
          Vencimento: {dataCompleta(f.data_vencimento)}<br />
          Situação: {pago && f.status_visual === "paga_atraso" ? "Paga com atraso" : k.rotulo}{estado === "vencida" ? ` (${f.dias_atraso} dia${f.dias_atraso === 1 ? "" : "s"})` : ""}
        </>) : "Ainda não existe fatura M" + m}
      </span>
    </span>
  );
}

export default function CobrancaPage() {
  const router = useRouter();
  const [userEmail, setUserEmail] = useState<string>("");
  const [userId, setUserId] = useState<string>("");

  // 🛡️ Sistema novo de permissões
  const perm = useTemPermissao();
  const escopoCobranca = perm.escopo("cobranca.acessar");
  const podeMudarStatus = perm.escopo("cobranca.mudar_status") !== "none" || perm.superAdmin;
  const podeDisparar     = perm.tem("cobranca.disparar");
  const podeCancelar     = perm.tem("cobranca.cancelar_fatura");
  const podeJuridico     = perm.tem("cobranca.juridico");
  const podeProtestada   = perm.tem("cobranca.protestada");
  const permitido: boolean | null = perm.carregando
    ? null
    : (perm.superAdmin || escopoCobranca !== "none");

  const [aba, setAba] = useState<AbaKey>("do_crm");
  const [loading, setLoading] = useState(true);
  const [isMobile, setIsMobile] = useState(false);
  const [tabelasFaltando, setTabelasFaltando] = useState<string[]>([]);

  const [propostas, setPropostas] = useState<Proposta[]>([]);
  const [canais, setCanais] = useState<Canal[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [campanhas, setCampanhas] = useState<Campanha[]>([]);
  const [chamadosSuporte, setChamadosSuporte] = useState<ChamadoSuporte[]>([]);
  const [campanhaDetalhes, setCampanhaDetalhes] = useState<Campanha | null>(null);
  const [detalhesDisparo, setDetalhesDisparo] = useState<DetalheErroDisparo[]>([]);
  const [carregandoDetalhesDisparo, setCarregandoDetalhesDisparo] = useState(false);
  const [erroDetalhesDisparo, setErroDetalhesDisparo] = useState("");

  // 💬 ATENDIMENTOS DA COBRANÇA — leads que RESPONDERAM os disparos
  const [respostasCob, setRespostasCob] = useState<any[]>([]);
  const [carregandoResp, setCarregandoResp] = useState(false);
  const [convAberta, setConvAberta] = useState<string | null>(null);
  const [msgsConv, setMsgsConv] = useState<any[]>([]);
  const [buscaRespCob, setBuscaRespCob] = useState("");
  const chatCobRef = useRef<HTMLDivElement | null>(null);

  const so8 = (t: any) => String(t || "").replace(/\D/g, "").slice(-8);
  const so10 = (t: any) => String(t || "").replace(/\D/g, "").slice(-10);
  const soDig = (t: any) => String(t || "").replace(/\D/g, "");
  const variantesNumero = (t: any): string[] => {
    const n = soDig(t);
    const set = new Set<string>();
    if (n) set.add(n);
    if (n.startsWith("55") && n.length > 11) set.add(n.slice(2));
    if (!n.startsWith("55") && (n.length === 10 || n.length === 11)) set.add(`55${n}`);
    return Array.from(set);
  };

  const chamadosSuportePorProposta = useMemo(() => {
    const m = new Map<number, ChamadoSuporte[]>();
    for (const c of chamadosSuporte) {
      if (!c.proposta_id) continue;
      const arr = m.get(c.proposta_id) || [];
      arr.push(c);
      m.set(c.proposta_id, arr);
    }
    for (const arr of m.values()) {
      arr.sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")));
    }
    return m;
  }, [chamadosSuporte]);

  const suporteDaProposta = (p: Proposta) => {
    const chamados = chamadosSuportePorProposta.get(p.id) || [];
    const ultimo = chamados[0];
    const dc = p.dados_customizados || {};
    let tipo: keyof typeof SUPORTE_CRM_META = ultimo
      ? classificarSuporteCrm(ultimo.status)
      : classificarSuporteCrm((p as any).suporte_status ?? (p as any).status_suporte ?? (p as any).suporte ?? dc.suporte_status ?? dc.status_suporte ?? dc.suporte ?? dc.situacao_suporte);
    if (!ultimo && tipo === "sem" && (valorAtivoLike((p as any).suporte_ativo) || valorAtivoLike(dc.suporte_ativo) || valorAtivoLike(dc.tem_suporte))) tipo = "ativo";
    const meta = SUPORTE_CRM_META[tipo];
    return { chamados, ultimo, tipo, meta, label: meta.label };
  };

  const fetchRespostasCobranca = async () => {
    setCarregandoResp(true);
    try {
      // 1. desde quando vale: o PRIMEIRO disparo de cobrança
      const { data: disp } = await supabase.from("disparos")
        .select("id, created_at").eq("origem", "cobranca")
        .order("created_at", { ascending: true }).limit(200);
      const desde = disp && disp[0] ? disp[0].created_at : null;
      if (!desde) { setRespostasCob([]); setCarregandoResp(false); return; }

      // 2. mapa telefone -> cliente. Primeiro CRM, depois contatos que receberam disparo.
      const mapaTel = new Map<string, Proposta>();
      for (const pr of propostas) {
        if (!/INSTALAD/.test(normalizarTxt(pr.status_venda))) continue;
        for (const t of [pr.telefone1, pr.telefone2, pr.telefone3]) {
          const k = so8(t);
          const k10 = so10(t);
          if (k.length === 8 && !mapaTel.has(k)) mapaTel.set(k, pr);
          if (k10.length >= 10 && !mapaTel.has(k10)) mapaTel.set(k10, pr);
        }
      }
      const disparoIds = (disp || []).map((d: any) => d.id).filter(Boolean);
      const mapaDisparo = new Map<string, any>();
      if (disparoIds.length > 0) {
        const { data: contatosDisparo } = await supabase.from("disparo_contatos")
          .select("disparo_id, numero, vars, created_at, status")
          .in("disparo_id", disparoIds)
          .limit(10000);
        for (const c of (contatosDisparo || [])) {
          const numero = c?.numero ?? c?.vars?.telefone;
          const fake: any = {
            id: Number(`9${so10(numero) || Math.floor(Math.random() * 99999999)}`),
            nome: c?.vars?.nome || c?.vars?.cliente || numero || "Cliente",
            telefone1: numero,
            telefone2: "",
            telefone3: "",
            plano: c?.vars?.plano || "",
            // 14/11/2026: antes apagava todo ponto ("89.99" virava 8999) — agora lê no formato brasileiro
            valor_plano: (() => { const n = lerValorBR(String(c?.vars?.valor || "").replace(/[^\d,.]/g, "")); return n == null || Number.isNaN(n) ? 0 : n; })(),
            status_venda: "INSTALADO",
            data_instalacao: null,
            operadora: "",
            cpf: "",
            dados_customizados: {},
            created_at: c?.created_at || desde,
          };
          for (const v of variantesNumero(numero)) {
            if (!mapaTel.has(so10(v)) && so10(v).length >= 10) mapaTel.set(so10(v), fake);
            if (!mapaTel.has(so8(v)) && so8(v).length === 8) mapaTel.set(so8(v), fake);
            mapaDisparo.set(so10(v) || so8(v), fake);
          }
        }
      }

      // 3. atendimentos/mensagens depois do disparo, casados com número que respondeu
      const numeroAtendimento = (a: any) =>
        a?.numero ?? a?.telefone ?? a?.contato_numero ?? a?.cliente_telefone ?? a?.whatsapp ?? a?.remote_jid ?? a?.jid ?? "";
      const acharCliente = (numero: any, nomeFallback?: any) => {
        const cli = mapaTel.get(so10(numero)) || mapaTel.get(so8(numero)) || mapaDisparo.get(so10(numero)) || mapaDisparo.get(so8(numero));
        if (cli) return cli;
        const n = soDig(numero);
        if (!n) return null;
        return {
          id: Number(`8${so10(n) || so8(n) || Math.floor(Math.random() * 99999999)}`),
          nome: nomeFallback || n,
          telefone1: n,
          telefone2: "",
          telefone3: "",
          plano: "",
          valor_plano: 0,
          status_venda: "RESPOSTA COBRANCA",
          data_instalacao: null,
          operadora: "",
          cpf: "",
          dados_customizados: {},
          created_at: desde,
        } as Proposta;
      };
      const isEntrada = (m: any) => {
        if (m?.from_me === true || m?.fromMe === true || m?.enviado_por_mim === true) return false;
        const dir = normalizarTxt(m?.de ?? m?.direcao ?? m?.direction ?? m?.tipo ?? m?.origem ?? m?.status);
        if (/OUT|SAIDA|ENVIAD|SENT|DISPAR/.test(dir)) return false;
        if (/IN|ENTRAD|RECEB|CLIENTE|REPLY|RESPOST/.test(dir)) return true;
        return m?.from_me === false || m?.fromMe === false || m?.enviado_por_mim === false;
      };
      const [{ data: ats }, { data: msgs }] = await Promise.all([
        supabase.from("atendimentos").select("*")
          .or(`updated_at.gte.${desde},created_at.gte.${desde}`)
          .order("updated_at", { ascending: false })
          .limit(2000),
        supabase.from("mensagens").select("*")
          .gte("created_at", desde)
          .order("created_at", { ascending: false })
          .limit(3000),
      ]);
      const ultimaEntradaPorNumero = new Map<string, any>();
      for (const m of (msgs || [])) {
        if (!isEntrada(m)) continue;
        const numero = m?.numero ?? m?.telefone ?? m?.remote_jid ?? m?.jid ?? m?.from ?? m?.contato_numero;
        const chave = so10(numero) || so8(numero);
        if (!chave) continue;
        const atual = ultimaEntradaPorNumero.get(chave);
        if (!atual || String(m?.created_at || "").localeCompare(String(atual?.created_at || "")) > 0) {
          ultimaEntradaPorNumero.set(chave, m);
        }
      }
      const porCliente = new Map<number, any>();
      for (const a of (ats || [])) {
        const numero = numeroAtendimento(a);
        const chave = so10(numero) || so8(numero);
        const entrada = ultimaEntradaPorNumero.get(chave);
        const ehCanalCobranca = /COBRAN/.test(normalizarTxt(a?.fila ?? a?.tag ?? a?.canal_nome ?? a?.modulo ?? a?.origem ?? ""));
        if (!entrada && !ehCanalCobranca) continue;
        const cli = acharCliente(numero, a?.nome ?? a?.cliente ?? entrada?.nome ?? entrada?.push_name);
        if (!cli) continue;
        porCliente.set(cli.id, {
          a: {
            ...a,
            numero,
            nome: a?.nome || a?.cliente || entrada?.nome || entrada?.push_name || cli.nome,
            mensagem: entrada?.mensagem || a?.mensagem || a?.ultima_mensagem || a?.preview || "",
            updated_at: entrada?.created_at || a?.updated_at || a?.created_at,
            status: a?.status || "respondeu",
          },
          cli,
          origem: "atendimento",
        });
      }
      for (const m of ultimaEntradaPorNumero.values()) {
        const numero = m?.numero ?? m?.telefone ?? m?.remote_jid ?? m?.jid ?? m?.from ?? m?.contato_numero;
        const cli = acharCliente(numero, m?.nome || m?.push_name);
        if (!cli || porCliente.has(cli.id)) continue;
        porCliente.set(cli.id, {
          a: { ...m, numero, nome: m?.nome || m?.push_name || cli.nome, updated_at: m?.created_at, status: "respondeu" },
          cli,
          origem: "mensagem",
        });
      }
      const lista = Array.from(porCliente.values())
        .sort((x: any, y: any) => String(y.a?.updated_at || y.a?.created_at || "").localeCompare(String(x.a?.updated_at || x.a?.created_at || "")));
      setRespostasCob(lista);
    } catch (e) {
      console.error("[Cobrança] respostas:", e);
      setRespostasCob([]);
    }
    setCarregandoResp(false);
  };

  const abrirConversaCob = async (numero: string) => {
    if (!numero) return;
    setConvAberta(numero);
    setMsgsConv([]);
    try {
      const nums = variantesNumero(numero);
      const { data } = await supabase.from("mensagens").select("*")
        .in("numero", nums.length ? nums : [numero])
        .order("created_at", { ascending: false }).limit(60);
      setMsgsConv((data || []).reverse());
    } catch { setMsgsConv([]); }
  };

  useEffect(() => {
    if (aba === "atendimentos") fetchRespostasCobranca();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aba, propostas.length]);

  const respostasCobFiltradas = useMemo(() => {
    const q = buscaRespCob.trim().toLowerCase();
    if (!q) return respostasCob;
    const dig = q.replace(/\D/g, "");
    return respostasCob.filter(({ a, cli }: any) => {
      const texto = [
        cli?.nome,
        a?.nome,
        a?.numero,
        cli?.cpf,
        cli?.plano,
        a?.mensagem,
        a?.status,
      ].map(v => String(v || "").toLowerCase()).join(" ");
      const numeros = soDig(`${a?.numero || ""} ${cli?.telefone1 || ""} ${cli?.telefone2 || ""} ${cli?.telefone3 || ""}`);
      return texto.includes(q) || (!!dig && numeros.includes(dig));
    });
  }, [respostasCob, buscaRespCob]);

  const abrirRetornoCobranca = (numero: string) => {
    abrirConversaCob(numero);
    requestAnimationFrame(() => chatCobRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  const [statusMap, setStatusMap] = useState<Map<string, FaturaStatusDB>>(new Map());

  const [filtroVenc, setFiltroVenc] = useState<FiltroVenc>("todos");
  const [filtroBusca, setFiltroBusca] = useState("");
  const [selecionadasFat, setSelecionadasFat] = useState<Set<string>>(new Set());
  const [filtroStatus, setFiltroStatus] = useState<string>("todas");
  // 🆕 MENU LATERAL de clientes: abre/fecha (libera a tabela em largura total)
  const [showSidebar, setShowSidebar] = useState(false);
  // 🆕 DROPDOWN de vencimento detectado da base (dia + mês reais)
  //    "" = todos | "dia:10" = todas que vencem dia 10 | "mes:2026-05" = vencem em mai/26
  const [filtroVencSel, setFiltroVencSel] = useState("");
  const [filtroMesFatura, setFiltroMesFatura] = useState(""); // "" todos | "1".."10" = M1..M10 em débito
  // 🆕 filtro por MÊS DE INSTALAÇÃO (mês a mês) — opcional, segue existindo
  const [mesInst, setMesInst] = useState("");
  const [dataInstInicio, setDataInstInicio] = useState("");
  const [dataInstFim, setDataInstFim] = useState("");
  const [exportandoExcel, setExportandoExcel] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [exportEscopo, setExportEscopo] = useState<"filtros" | "geral" | "mes" | "periodo">("filtros");
  const [exportMesInst, setExportMesInst] = useState("");
  const [exportDataInicio, setExportDataInicio] = useState("");
  const [exportDataFim, setExportDataFim] = useState("");
  const [exportAbas, setExportAbas] = useState({
    clientes: true,
    faturas: true,
    tabulacao: true,
    filtros: true,
  });
  const [exportCampos, setExportCampos] = useState({
    cliente: true,
    cobranca: true,
    fpd: true,
  });
  // 🆕 filtros por coluna (cabeçalho da tabela)
  const [colNome, setColNome] = useState("");
  const [colOs, setColOs] = useState("");
  const [colCust, setColCust] = useState("");
  const [colFraude, setColFraude] = useState("");  // "" todos | "sim" | "nao"
  const [colChurn, setColChurn] = useState("");    // "" todos | "sim" | "nao"
  const [colSuporte, setColSuporte] = useState(""); // "" todos | "ativo" | "pendente" | "finalizado" | "sem"
  const [colDesconto, setColDesconto] = useState(""); // "" todos | "ativo" | "sem"
  const [segmento, setSegmento] = useState<"inadimplentes" | "em_dia" | "todos">("inadimplentes");
  const [clienteSel, setClienteSel] = useState<number | null>(null);
  // 🆕 paginação da tabela principal (10 por página pra não pesar)
  const [pagina, setPagina] = useState(1);
  const TAM_PAGINA = 20;
  // 🆕 Histórico REAL da planilha (colunas numero_fatura/codigo_status/detalhamento/datas)
  const [histPlanilha, setHistPlanilha] = useState<Map<number, any[]>>(new Map());
  const [buscaCliente, setBuscaCliente] = useState("");
  // 10/12/2026 — acompanhamento de vendas: safra, situação (regra do Dashboard) e filtros avançados
  const [filtroSafra, setFiltroSafra] = useState("");                                  // "" todas | "YYYY-MM"
  const [filtroSituacao, setFiltroSituacao] = useState<"todas" | SituacaoVenda>("todas");
  const [showAvancados, setShowAvancados] = useState(false);
  const [telCopiado, setTelCopiado] = useState<number | null>(null);
  const [abaPainel, setAbaPainel] = useState<"neg" | "hist" | "info">("neg");
  const [menuFat, setMenuFat] = useState<string | null>(null);
  const [copiadoCc, setCopiadoCc] = useState<string | null>(null);
  const [navPendente, setNavPendente] = useState<number | null>(null);   // navegação aguardando confirmação (há faturas selecionadas)
  const corpoCcRef = useRef<HTMLDivElement | null>(null);

  const [showStatus, setShowStatus] = useState<Fatura | null>(null);
  const [novoStatus, setNovoStatus] = useState<StatusFatura>("paga");
  const [statusData, setStatusData] = useState("");
  const [statusForma, setStatusForma] = useState("");
  const [statusValor, setStatusValor] = useState("");
  const [statusPromessa, setStatusPromessa] = useState("");
  const [statusObs, setStatusObs] = useState("");

  const [planilhaLinhas, setPlanilhaLinhas] = useState<any[][]>([]);
  const [planilhaNomeArquivo, setPlanilhaNomeArquivo] = useState("");
  const [mapeamento, setMapeamento] = useState<Record<string, number>>({});
  const [primeiraLinhaCabecalho, setPrimeiraLinhaCabecalho] = useState(true);
  const [selecionadosPlanilha, setSelecionadosPlanilha] = useState<Set<number>>(new Set());
  const inputArquivoRef = useRef<HTMLInputElement>(null);

  // ✏️ ADIÇÃO: edição COMPLETA do cliente (igual nas vendas)
  const [editCliente, setEditCliente] = useState<Proposta | null>(null);
  const [editForm, setEditForm] = useState<Record<string, string>>({});
  const [salvandoEdit, setSalvandoEdit] = useState(false);
  const abrirEdicaoCliente = (p: Proposta) => {
    setEditCliente(p);
    setEditForm({
      nome: String(p.nome || ""),
      cpf: String(p.cpf || ""),
      telefone1: String(p.telefone1 || ""),
      plano: String(p.plano || ""),
      operadora: String((p as any).operadora || ""),
      valor_plano: p.valor_plano != null && Number.isFinite(Number(p.valor_plano)) ? formatarValorBR(Number(p.valor_plano)) : "",
      vencimento: String(p.vencimento || ""),
      forma_pagamento: String(p.forma_pagamento || ""),
      data_instalacao: String(p.data_instalacao || "").slice(0, 10),
      os: String(p.dados_customizados?.os || ""),
      custcode: String(p.dados_customizados?.custcode || ""),
    });
  };
  const salvarEdicaoCliente = async () => {
    if (!editCliente) return;
    // 💲 14/11/2026: valor lido no formato brasileiro — antes "1.299,90" virava 1,30 (parseFloat parava no 2º ponto)
    const valorLido = lerValorBR(editForm.valor_plano);
    if (Number.isNaN(valorLido)) { alert(`Valor do plano inválido: "${editForm.valor_plano}". Use, por exemplo, 99,90.`); return; }
    setSalvandoEdit(true);
    const novoDados = { ...(editCliente.dados_customizados || {}) } as Record<string, any>;
    if (editForm.os.trim()) novoDados.os = editForm.os.trim(); else delete novoDados.os;
    if (editForm.custcode.trim()) novoDados.custcode = editForm.custcode.trim(); else delete novoDados.custcode;
    const payload: Record<string, any> = {
      nome: editForm.nome.trim() || null,
      cpf: editForm.cpf.trim() || null,
      telefone1: editForm.telefone1.trim() || null,
      plano: editForm.plano.trim() || null,
      operadora: editForm.operadora.trim() || null,
      valor_plano: valorLido,
      vencimento: editForm.vencimento.trim() || null,
      forma_pagamento: editForm.forma_pagamento.trim() || null,
      data_instalacao: editForm.data_instalacao.trim() || null,
      dados_customizados: novoDados,
    };
    const { error } = await supabase.from("proposta").update(payload).eq("id", editCliente.id);
    setSalvandoEdit(false);
    if (error) {
      setFeedback({ tipo: "erro", titulo: "Não foi possível salvar", mensagem: error.message });
      return;
    }
    setEditCliente(null);
    await fetchPropostas();
    setFeedback({ tipo: "sucesso", titulo: "Cliente atualizado", mensagem: `Dados de ${editForm.nome || "—"} salvos.` });
  };

  const [showEnvio, setShowEnvio] = useState(false);
  const [envioFonte, setEnvioFonte] = useState<"crm" | "planilha">("crm");
  const [envioContatos, setEnvioContatos] = useState<{ nome: string; telefone: string; vars: Record<string, string> }[]>([]);
  const [envioCanalId, setEnvioCanalId] = useState<number | null>(null);
  const [envioTipo, setEnvioTipo] = useState<"webjs" | "waba">("webjs");
  const [envioTemplateId, setEnvioTemplateId] = useState<number | null>(null);
  // 🆕 seleção de CLIENTES na tabela principal + modo de disparo (por cliente ou por fatura)
  const [clientesSel, setClientesSel] = useState<Set<number>>(new Set());
  const [envioModo, setEnvioModo] = useState<"cliente" | "fatura">("cliente");
  const [envioModoTrocavel, setEnvioModoTrocavel] = useState(true); // origem permite trocar o modo?
  const [envioOrigemClientes, setEnvioOrigemClientes] = useState<any[]>([]); // clientes que originaram o disparo
  const [envioMensagem, setEnvioMensagem] = useState(
    "Olá {{nome}}! 👋\n\nLembrete: sua fatura referente a {{mes_referencia}} no valor de {{valor}} vence em {{vencimento}}.\n\nPara evitar atrasos, faça o pagamento até o vencimento.\n\nQualquer dúvida, estou à disposição!\n\nGrupo Unita"
  );
  const [envioNomeCampanha, setEnvioNomeCampanha] = useState("");
  const [envioDelayMin, setEnvioDelayMin] = useState(45);
  const [envioDelayMax, setEnvioDelayMax] = useState(120);
  const [envioEnviando, setEnvioEnviando] = useState(false);

  const [feedback, setFeedback] = useState<{
    tipo: "erro" | "aviso" | "sucesso" | "info";
    titulo: string; mensagem: string; detalhes?: string[];
    onConfirmar?: () => void; confirmarLabel?: string;
  } | null>(null);

  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 768);
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);

  // 🔐 Pega só os dados básicos do user logado (permissão vem do hook acima)
  useEffect(() => {
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { router.push("/"); return; }
      setUserEmail(user.email || "");
      setUserId(user.id);
    })();
  }, [router]);

  useEffect(() => {
    if (permitido !== true) return;
    fetchTudo();

    const ch = supabase.channel("cobranca_rt_unita")
      .on("postgres_changes", { event: "*", schema: "public", table: "proposta" }, () => fetchPropostas())
      .on("postgres_changes", { event: "*", schema: "public", table: "faturas_status" }, () => fetchStatusFaturas())
      .on("postgres_changes", { event: "*", schema: "public", table: "suporte_chamados" }, () => fetchChamadosSuporte())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [permitido]);

  async function fetchTudo() {
    setLoading(true);
    const fts: string[] = [];
    await Promise.all([
      fetchPropostas(fts),
      fetchStatusFaturas(fts),
      fetchCanais(fts),
      fetchTemplates(fts),
      fetchCampanhas(fts),
      fetchChamadosSuporte(fts),
    ]);
    setTabelasFaltando(fts);
    setLoading(false);
  }

  async function fetchStatusFaturas(faltando?: string[]) {
    // ⚠️ Mesmo corte de 1000 linhas — pagina tudo (já temos 1500+ faturas com status)
    const PAGE_SIZE = 1000;
    let data: any[] = [];
    let error: any = null;
    try {
      const { count, error: errCount } = await supabase
        .from("faturas_status").select("proposta_id", { count: "exact", head: true });
      if (errCount) {
        error = errCount;
      } else {
        const total = count || 0;
        const nPaginas = Math.max(1, Math.ceil(total / PAGE_SIZE));
        const reqs = [];
        for (let i = 0; i < nPaginas; i++) {
          reqs.push(supabase.from("faturas_status").select("*").order("proposta_id", { ascending: true }).order("numero_referencia", { ascending: true }).range(i * PAGE_SIZE, i * PAGE_SIZE + PAGE_SIZE - 1));
        }
        const resultados = await Promise.all(reqs);
        for (const r of resultados) {
          if (r.error) { error = r.error; break; }
          data = data.concat(r.data || []);
        }
      }
    } catch (e) {
      error = e;
    }
    if (error) {
      if (error.code === "PGRST205") faltando?.push("faturas_status");
      setStatusMap(new Map());
      return;
    }
    const m = new Map<string, FaturaStatusDB>();
    for (const r of (data || [])) m.set(`${r.proposta_id}_${r.numero_referencia}`, r);
    setStatusMap(m);
    // 🆕 Histórico por proposta: só as linhas que vieram da planilha (têm numero_fatura)
    const h = new Map<number, any[]>();
    for (const r of (data || [])) {
      if (r.numero_fatura == null) continue;
      const arr = h.get(r.proposta_id) || [];
      arr.push(r); h.set(r.proposta_id, arr);
    }
    for (const arr of h.values()) arr.sort((a, b) => (a.numero_fatura || 0) - (b.numero_fatura || 0));
    setHistPlanilha(h);
  }

  async function fetchChamadosSuporte(faltando?: string[]) {
    try {
      const { data, error } = await supabase.from("suporte_chamados")
        .select("id, proposta_id, observacoes, solucao, pendencia, status, criado_por, created_at")
        .order("created_at", { ascending: false })
        .limit(20000);
      if (error) {
        if ((error as any)?.code === "PGRST205") faltando?.push("suporte_chamados");
        setChamadosSuporte([]);
        return;
      }
      setChamadosSuporte((data || []) as ChamadoSuporte[]);
    } catch {
      setChamadosSuporte([]);
    }
  }

  async function fetchPropostas(faltando?: string[]) {
    // ⚠️ Sem paginação o Supabase devolve no máximo 1000 linhas — com 2k+ vendas
    //    os clientes mais antigos sumiam da cobrança. Busca TODAS as páginas em paralelo.
    const PAGE_SIZE = 1000;
    const COLS = "id, nome, telefone1, telefone2, telefone3, plano, valor_plano, vencimento, forma_pagamento, status_venda, data_instalacao, operadora, estado, cpf, dados_customizados, created_at";
    try {
      const { count, error: errCount } = await supabase
        .from("proposta").select("id", { count: "exact", head: true });
      if (errCount) {
        if ((errCount as any)?.code === "PGRST205") faltando?.push("proposta");
        setPropostas([]);
        return;
      }
      const total = count || 0;
      const nPaginas = Math.max(1, Math.ceil(total / PAGE_SIZE));
      const reqs = [];
      for (let i = 0; i < nPaginas; i++) {
        reqs.push(
          supabase.from("proposta").select(COLS)
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .range(i * PAGE_SIZE, i * PAGE_SIZE + PAGE_SIZE - 1)
        );
      }
      const resultados = await Promise.all(reqs);
      let lista: any[] = [];
      for (const r of resultados) {
        if (r.error) {
          if ((r.error as any)?.code === "PGRST205") faltando?.push("proposta");
          continue;
        }
        lista = lista.concat(r.data || []);
      }
      setPropostas(lista);
    } catch {
      setPropostas([]);
    }
  }

  async function fetchCanais(faltando?: string[]) {
    const { data, error } = await supabase
      .from("conexoes")
      .select("id, nome, tipo, status");
    if (error?.code === "PGRST205") { faltando?.push("conexoes"); return; }
    setCanais(data || []);
    const primeiro = (data || []).find(c => c.status === "conectado" || c.status === "pronto");
    if (primeiro && !envioCanalId) setEnvioCanalId(primeiro.id);
  }

  async function fetchTemplates(faltando?: string[]) {
    const { data, error } = await supabase
      .from("templates_waba")
      .select("id, canal_id, meta_template_name, nome_amigavel, categoria, idioma, status, componentes")
      .in("status", ["aprovado", "approved", "APPROVED", "Approved"]);
    if (error?.code === "PGRST205") { faltando?.push("templates_waba"); return; }
    setTemplates(data || []);
  }

  async function fetchCampanhas(faltando?: string[]) {
    try {
      const { data, error } = await supabase
        .from("disparos")
        .select("id, nome, criado_por, status, total_contatos, total_enviados, total_falhas, created_at, finalizado_em, tipo, origem")
        .eq("origem", "cobranca")
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) {
        if (error.code === "PGRST205") faltando?.push("disparos");
        else if (String(error.message || "").toLowerCase().includes("origem")) {
          console.warn("[Cobrança Unita] coluna disparos.origem ainda não existe");
        }
        return;
      }
      setCampanhas((data || []).map((d: any) => ({
        id: d.id, nome: d.nome, criado_por: d.criado_por, status: d.status, modo: "crm",
        total_contatos: d.total_contatos || 0,
        total_enviados: d.total_enviados || 0,
        total_falhas: d.total_falhas || 0,
        created_at: d.created_at, finalizado_em: d.finalizado_em,
      })));
    } catch (e) { console.warn("[Cobrança Unita]", e); }
  }

  // 🆕 mapeia o código bruto da planilha (01..05) -> status visual da fatura
  const textoCampoErroDisparo = (v: any): string => {
    if (v === null || v === undefined || v === "") return "";
    if (typeof v === "string") return v;
    try { return JSON.stringify(v); } catch { return String(v); }
  };

  const erroDoContatoDisparo = (r: any): string => {
    const candidatos = [
      r?.erro,
      r?.erro_msg,
      r?.mensagem_erro,
      r?.erro_envio,
      r?.detalhe_erro,
      r?.motivo,
      r?.reason,
      r?.message,
      r?.resposta?.error?.message,
      r?.response?.error?.message,
      r?.retorno?.error?.message,
      r?.retorno?.erro,
      r?.resultado?.erro,
    ];
    for (const c of candidatos) {
      const txt = textoCampoErroDisparo(c).trim();
      if (txt) return txt;
    }
    return "";
  };

  const statusDoContatoDisparo = (r: any): string =>
    String(r?.status ?? r?.situacao ?? r?.estado ?? r?.resultado ?? "").trim();

  const ehFalhaContatoDisparo = (r: any): boolean => {
    const st = normalizarTxt(statusDoContatoDisparo(r));
    if (erroDoContatoDisparo(r)) return true;
    return /FALH|ERRO|ERROR|FAILED|INVALID|BLOQUE|REJEIT|RECUS|NAO ENVI|NAO_ENVI|CANCEL/.test(st);
  };

  const nomeDoContatoDisparo = (r: any): string =>
    String(r?.nome ?? r?.cliente ?? r?.nome_cliente ?? r?.variaveis?.nome ?? r?.payload?.nome ?? r?.contato?.nome ?? "—");

  const numeroDoContatoDisparo = (r: any): string =>
    String(r?.numero ?? r?.telefone ?? r?.phone ?? r?.celular ?? r?.whatsapp ?? r?.variaveis?.telefone ?? r?.payload?.telefone ?? r?.contato?.telefone ?? "—");

  const dataDoContatoDisparo = (r: any): string | null =>
    r?.enviado_em ?? r?.updated_at ?? r?.created_at ?? r?.processado_em ?? null;

  const normalizarDetalhesErroDisparo = (rows: any[], fonte: string): DetalheErroDisparo[] => {
    return rows
      .filter(ehFalhaContatoDisparo)
      .map((r, idx) => ({
        id: `${fonte}-${String(r?.id ?? idx)}-${idx}`,
        fonte,
        nome: nomeDoContatoDisparo(r),
        numero: numeroDoContatoDisparo(r),
        status: statusDoContatoDisparo(r) || "falha",
        erro: erroDoContatoDisparo(r) || "Falha registrada sem mensagem detalhada.",
        criado_em: r?.created_at ?? null,
        enviado_em: dataDoContatoDisparo(r),
        bruto: r,
      }));
  };

  const extrairArraysDeCampoDisparo = (v: any): any[] => {
    if (!v) return [];
    if (Array.isArray(v)) return v;
    if (typeof v === "string") {
      const s = v.trim();
      if (!s) return [];
      try { return extrairArraysDeCampoDisparo(JSON.parse(s)); } catch { return []; }
    }
    if (typeof v === "object") {
      if (Array.isArray(v.falhas)) return v.falhas;
      if (Array.isArray(v.erros)) return v.erros;
      if (Array.isArray(v.contatos)) return v.contatos;
      if (Array.isArray(v.items)) return v.items;
      return Object.values(v).filter(x => typeof x === "object");
    }
    return [];
  };

  const abrirDetalhesCampanha = async (campanha: Campanha) => {
    setCampanhaDetalhes(campanha);
    setDetalhesDisparo([]);
    setErroDetalhesDisparo("");
    setCarregandoDetalhesDisparo(true);
    try {
      const encontrados: DetalheErroDisparo[] = [];

      const { data: contatos, error: erroContatos } = await supabase
        .from("disparo_contatos")
        .select("*")
        .eq("disparo_id", campanha.id)
        .order("id", { ascending: true })
        .limit(3000);
      if (!erroContatos && contatos?.length) {
        encontrados.push(...normalizarDetalhesErroDisparo(contatos, "disparo_contatos"));
      }

      const tabelasAlternativas = ["disparos_contatos", "disparo_itens", "disparos_itens", "disparos_logs"];
      for (const tabela of tabelasAlternativas) {
        const { data, error } = await supabase
          .from(tabela)
          .select("*")
          .eq("disparo_id", campanha.id)
          .limit(3000);
        if (!error && data?.length) {
          encontrados.push(...normalizarDetalhesErroDisparo(data, tabela));
        }
      }

      const { data: disparoRows } = await supabase
        .from("disparos")
        .select("*")
        .eq("id", campanha.id)
        .limit(1);
      const disparo = disparoRows?.[0];
      if (disparo) {
        const camposJson = [
          disparo.falhas, disparo.erros, disparo.logs, disparo.log,
          disparo.detalhes, disparo.resultado, disparo.resultados, disparo.retorno,
        ];
        camposJson.forEach((campo, idx) => {
          const linhas = extrairArraysDeCampoDisparo(campo);
          if (linhas.length) encontrados.push(...normalizarDetalhesErroDisparo(linhas, `disparos.${idx}`));
        });
        const erroGeral = erroDoContatoDisparo(disparo);
        if (erroGeral && encontrados.length === 0) {
          encontrados.push({
            id: `disparo-${campanha.id}`,
            fonte: "disparos",
            nome: campanha.nome || "Campanha",
            numero: "—",
            status: disparo.status || campanha.status || "falha",
            erro: erroGeral,
            criado_em: disparo.created_at || campanha.created_at,
            enviado_em: disparo.finalizado_em || campanha.finalizado_em || null,
            bruto: disparo,
          });
        }
      }

      const dedup = new Map<string, DetalheErroDisparo>();
      for (const item of encontrados) {
        const chave = `${normalizarTelefone(item.numero)}|${normalizarTxt(item.status)}|${item.erro}`;
        if (!dedup.has(chave)) dedup.set(chave, item);
      }
      const lista = Array.from(dedup.values());
      setDetalhesDisparo(lista);
      if (lista.length === 0) {
        setErroDetalhesDisparo(
          campanha.total_falhas > 0
            ? `A campanha marcou ${campanha.total_falhas} falha(s), mas não encontrei o texto do erro salvo em disparo_contatos ou nos logs do disparo.`
            : "Essa campanha não tem falhas registradas."
        );
      }
    } catch (e: any) {
      setErroDetalhesDisparo(e?.message || "Não foi possível carregar os detalhes das falhas.");
    } finally {
      setCarregandoDetalhesDisparo(false);
    }
  };

  const copiarDetalhesDisparo = async () => {
    if (!detalhesDisparo.length) return;
    const texto = detalhesDisparo.map((d, i) =>
      `${i + 1}. ${d.nome} | ${d.numero} | ${d.status} | ${d.erro}`
    ).join("\n");
    try {
      await navigator.clipboard.writeText(texto);
      setFeedback({ tipo: "sucesso", titulo: "Erros copiados", mensagem: "A lista de falhas foi copiada para a área de transferência." });
    } catch {
      setFeedback({ tipo: "aviso", titulo: "Não consegui copiar", mensagem: "Selecione os textos no modal e copie manualmente." });
    }
  };

  const statusVisualDoCodigo = (cod: string | null | undefined, venc: Date, hoje: Date): StatusFatura => {
    const c = String(cod || "").replace(/\D/g, "");
    if (c === "01") return "paga";
    if (c === "02" || c === "03" || c === "04") return "paga_atraso";
    if (c === "05") {
      const diasAtraso = Math.round((hoje.getTime() - venc.getTime()) / 86400000);
      return diasAtraso > 0 ? "atrasada" : "pendente";
    }
    return "pendente";
  };

  const todasFaturas = useMemo<Fatura[]>(() => {
    const propostasInstaladas = propostas.filter(p => (p.status_venda || "").toUpperCase().includes("INSTALAD"));
    const hoje = new Date();
    hoje.setHours(0, 0, 0, 0);
    const CICLO = 10; // 10 faturas por cliente a partir do mês gross
    const result: Fatura[] = [];

    const parseDataBR = (v: any): Date | null => {
      if (!v) return null;
      const s = String(v).trim();
      // ISO completa (formato do banco): 2026-01-01
      let d = new Date(s.slice(0, 10) + "T00:00:00");
      if (!isNaN(d.getTime()) && /^\d{4}-\d{2}-\d{2}/.test(s)) return d;
      // mês abreviado PT (defensivo): jan/26, mai/26, set/25
      const MESES: Record<string, number> = { jan: 0, fev: 1, mar: 2, abr: 3, mai: 4, jun: 5, jul: 6, ago: 7, set: 8, out: 9, nov: 10, dez: 11 };
      const m = s.toLowerCase().match(/^([a-zç]{3,})[\/\-\s.]+(\d{2,4})$/);
      if (m && m[1].slice(0, 3) in MESES) {
        let ano = Number(m[2]); if (ano < 100) ano += 2000;
        return new Date(ano, MESES[m[1].slice(0, 3)], 1);
      }
      return isNaN(d.getTime()) ? null : d;
    };

    const parseDataSegura = (v: any): Date | null => {
      if (!v) return null;
      const anoValido = (ano: number) => ano >= 2020 && ano <= hoje.getFullYear() + 2;
      const mk = (ano: number, mes: number, dia = 1): Date | null => {
        if (!anoValido(ano) || mes < 0 || mes > 11 || dia < 1 || dia > 31) return null;
        const d = new Date(ano, mes, dia);
        return d.getFullYear() === ano && d.getMonth() === mes && d.getDate() === dia ? d : null;
      };
      if (v instanceof Date && !isNaN(v.getTime())) return mk(v.getFullYear(), v.getMonth(), v.getDate());
      const s = String(v).trim();

      let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (m) return mk(Number(m[1]), Number(m[2]) - 1, Number(m[3]));

      m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/);
      if (m) {
        let ano = Number(m[3]);
        if (ano < 100) ano += 2000;
        return mk(ano, Number(m[2]) - 1, Number(m[1]));
      }

      m = s.match(/^(\d{1,2})[\/\-.](\d{4})$/);
      if (m) return mk(Number(m[2]), Number(m[1]) - 1, 1);

      const MESES_SEGURO: Record<string, number> = { jan: 0, fev: 1, mar: 2, abr: 3, mai: 4, jun: 5, jul: 6, ago: 7, set: 8, out: 9, nov: 10, dez: 11 };
      m = s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").match(/^([a-z]{3,})[\/\-\s.]+(\d{2,4})$/);
      if (m && m[1].slice(0, 3) in MESES_SEGURO) {
        let ano = Number(m[2]);
        if (ano < 100) ano += 2000;
        return mk(ano, MESES_SEGURO[m[1].slice(0, 3)], 1);
      }

      if (/^\d+(\.\d+)?$/.test(s)) {
        const serial = Number(s);
        if (serial > 30000 && serial < 60000) {
          const base = new Date(Date.UTC(1899, 11, 30));
          const d = new Date(base.getTime() + serial * 86400000);
          return mk(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
        }
      }
      return null;
    };

    const inicioJanelaInstalacao = new Date(hoje.getFullYear(), hoje.getMonth() - 9, 1);
    const fimJanelaInstalacao = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0, 23, 59, 59, 999);
    const instalados = propostasInstaladas.filter(p => {
      const dataInst = parseDataSegura(p.data_instalacao);
      return !!dataInst && dataInst >= inicioJanelaInstalacao && dataInst <= fimJanelaInstalacao;
    });

    for (const p of instalados) {
      const hist = histPlanilha.get(p.id) || [];
      // 1) indexa as faturas REAIS da planilha por numero_fatura
      const porNum = new Map<number, any>();
      for (const r of hist) {
        if (r.numero_fatura == null) continue;
        porNum.set(Number(r.numero_fatura), r);
      }

      // 2) descobre o MÊS GROSS e o DIA DE VENCIMENTO do cliente.
      //    Prioridade:
      //    - Planilha, quando existir, porque ela é o acerto financeiro oficial.
      //    - Data de instalação do CRM, quando ainda não existe planilha para o cliente.
      let mesGrossDate: Date | null = null;
      const diasVenc: number[] = [];
      for (const r of hist) {
        const mg = parseDataSegura(r.mes_gross);
        if (mg && !mesGrossDate) mesGrossDate = mg;
        const dv = parseDataSegura(r.data_vencimento);
        if (dv) diasVenc.push(dv.getDate());
      }
      // dia de vencimento = o mais comum da planilha; fallback no cadastro do CRM; senão 10
      let diaVenc = parseInt(String(p.vencimento || "").replace(/\D/g, ""), 10);
      if (diasVenc.length > 0) {
        const cont = new Map<number, number>();
        for (const d of diasVenc) cont.set(d, (cont.get(d) || 0) + 1);
        diaVenc = [...cont.entries()].sort((a, b) => b[1] - a[1])[0][0];
      }
      if (!diaVenc || diaVenc < 1 || diaVenc > 31) diaVenc = 10;

      // Cliente sem planilha também precisa aparecer na cobrança:
      // usa o mês da instalação do CRM como mês gross inicial.
      if (!mesGrossDate) {
        const dataInst = parseDataSegura(p.data_instalacao);
        if (dataInst) mesGrossDate = new Date(dataInst.getFullYear(), dataInst.getMonth(), 1);
      }

      // Se não tem planilha nem data de instalação, ainda não dá para montar o ciclo.
      if (!mesGrossDate) continue;

      // 3) gera o CICLO de 10 faturas: fatura N vence (mês gross + N meses) no dia de venc.
      for (let n = 1; n <= CICLO; n++) {
        const r = porNum.get(n);
        // data de vencimento da fatura N
        let dv: Date | null = r ? parseDataSegura(r.data_vencimento) : null;
        if (!dv) dv = new Date(mesGrossDate.getFullYear(), mesGrossDate.getMonth() + n, diaVenc);
        const diasAtraso = Math.round((hoje.getTime() - dv.getTime()) / 86400000);

        if (r) {
          // FATURA REAL da planilha — usa os dados crus
          const sv = statusVisualDoCodigo(r.codigo_status, dv, hoje);
          result.push({
            proposta: p,
            numero_referencia: (() => {
              const ref = String(r.numero_referencia || "");
              return /^\d{4}-\d{2}$/.test(ref) && Number(ref.slice(0, 4)) >= 2020
                ? ref
                : `${dv.getFullYear()}-${String(dv.getMonth() + 1).padStart(2, "0")}`;
            })(),
            data_vencimento: dv, valor: p.valor_plano || 0, proporcional: false, dias_cobertos: 30,
            status: sv, status_visual: sv,
            data_pagamento: r.data_pagamento || null, observacoes: r.observacao || null, dias_atraso: diasAtraso,
            numero_fatura: n, codigo_status: r.codigo_status || null, status_planilha: r.status_planilha || null,
            detalhamento: r.detalhamento || null,
            mes_gross: (() => {
              const mgSeguro = parseDataSegura(r.mes_gross) || mesGrossDate;
              return mgSeguro ? `${mgSeguro.getFullYear()}-${String(mgSeguro.getMonth() + 1).padStart(2, "0")}-01` : null;
            })(),
            nome_banco: r.nome_banco || null, opcao_pagamento: r.opcao_pagamento || null,
            suspensao_fraude: r.suspensao_fraude ?? null, churn: r.churn ?? null, insucesso_dacc: r.insucesso_dacc ?? null,
            daPlanilha: true,
          } as Fatura);
        } else {
          // FATURA GERADA (não veio na planilha) — a vencer ou em aberto conforme a data
          const sv: StatusFatura = diasAtraso > 0 ? "atrasada" : "pendente";
          result.push({
            proposta: p,
            numero_referencia: `${dv.getFullYear()}-${String(dv.getMonth() + 1).padStart(2, "0")}`,
            data_vencimento: dv, valor: p.valor_plano || 0, proporcional: false, dias_cobertos: 30,
            status: sv, status_visual: sv,
            data_pagamento: null, observacoes: null, dias_atraso: diasAtraso,
            numero_fatura: n, codigo_status: null, status_planilha: null,
            detalhamento: null, mes_gross: mesGrossDate ? `${mesGrossDate.getFullYear()}-${String(mesGrossDate.getMonth() + 1).padStart(2, "0")}-01` : null,
            nome_banco: null, opcao_pagamento: null,
            suspensao_fraude: null, churn: null, insucesso_dacc: null,
            daPlanilha: false,
          } as Fatura);
        }
      }
    }
    return aplicarStatusEAtrasos(result, statusMap);
  }, [propostas, statusMap, histPlanilha]);

  const faturasBaseCobranca = useMemo<Fatura[]>(() => {
    if (!filtroMesFatura) return todasFaturas;
    const n = Number(filtroMesFatura);
    return todasFaturas.filter(f =>
      Number(f.numero_fatura) === n &&
      !STATUS_META[f.status_visual]?.recebido
    );
  }, [todasFaturas, filtroMesFatura]);

  // 10/12/2026 — situação da venda (regra do Dashboard), ciclo M1–M3 e safra, sempre sobre TODAS as faturas da venda
  const infoVenda = useMemo(() => {
    const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
    const porId = new Map<number, Fatura[]>();
    for (const f of todasFaturas) {
      const arr = porId.get(f.proposta.id) || [];
      arr.push(f); porId.set(f.proposta.id, arr);
    }
    const m = new Map<number, { situacaoVenda: SituacaoVenda; ciclo: { m: number; estado: EstadoM; fatura: Fatura | null }[]; safra: string; todas: Fatura[] }>();
    for (const [id, fs] of porId) {
      const mg = fs.map(f => String(f.mes_gross || "").slice(0, 7)).find(x => /^\d{4}-\d{2}$/.test(x)) || "";
      m.set(id, { situacaoVenda: situacaoDaVenda(fs), ciclo: cicloDaVenda(fs, hoje), safra: mg, todas: fs });
    }
    return m;
  }, [todasFaturas]);

  // 🆕 VENCIMENTOS DISPONÍVEIS na base — alimenta o menu suspenso de filtro.
  //    Detecta os DIAS de vencimento (1..31) e os MESES (YYYY-MM) que realmente existem,
  //    com a contagem de faturas de cada um.
  const vencimentosDisponiveis = useMemo(() => {
    const dias = new Map<number, number>();
    const meses = new Map<string, number>();
    for (const f of faturasBaseCobranca) {
      const d = f.data_vencimento;
      if (!d || isNaN(d.getTime())) continue;
      dias.set(d.getDate(), (dias.get(d.getDate()) || 0) + 1);
      const mk = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      meses.set(mk, (meses.get(mk) || 0) + 1);
    }
    const mesesNome = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
    const listaDias = Array.from(dias.entries()).sort((a, b) => a[0] - b[0])
      .map(([dia, n]) => ({ value: `dia:${dia}`, label: `Dia ${String(dia).padStart(2, "0")}`, n }));
    const listaMeses = Array.from(meses.entries()).sort((a, b) => a[0].localeCompare(b[0]))
      .map(([mk, n]) => { const [y, m] = mk.split("-"); return { value: `mes:${mk}`, label: `${mesesNome[Number(m) - 1]}/${y.slice(2)}`, n }; });
    return { listaDias, listaMeses };
  }, [faturasBaseCobranca]);

  // 🆕 Lista de clientes: agrupa faturas por cliente com resumo completo.
  const clientes = useMemo<any[]>(() => {
    const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
    const MS = 86400000;
    const map = new Map<number, any>();
    for (const f of faturasBaseCobranca) {
      const id = f.proposta.id;
      let c = map.get(id);
      if (!c) {
        c = {
          proposta: f.proposta,
          faturas: [],
          totalAberto: 0,
          atrasadas: 0,
          atrasoMax: 0,
          pagas: 0,
          emAberto: 0,
          aVencer: 0,
          proxVenc: null as Date | null,
          proxDias: null as number | null,
          temFraude: false,
          temChurn: false,
          suporte: suporteDaProposta(f.proposta),
          desconto: descontoDaProposta(f.proposta),
        };
        map.set(id, c);
      }
      c.faturas.push(f);
      const meta = STATUS_META[f.status_visual];
      if (meta?.recebido) c.pagas++;
      else {
        c.totalAberto += f.valor;
        const dias = Math.round((f.data_vencimento.getTime() - hoje.getTime()) / MS);
        if (f.status_visual === "atrasada") { c.atrasadas++; c.emAberto++; c.atrasoMax = Math.max(c.atrasoMax, f.dias_atraso); }
        else { c.aVencer++; }
        // próximo vencimento em aberto (o mais cedo a vencer, dias >= 0)
        if (dias >= 0 && (c.proxDias == null || dias < c.proxDias)) { c.proxDias = dias; c.proxVenc = f.data_vencimento; }
      }
      if (f.suspensao_fraude === true) c.temFraude = true;
      if (f.churn === true) c.temChurn = true;
    }
    const hojeV = new Date(); hojeV.setHours(0, 0, 0, 0);
    const arr = Array.from(map.values()).map(c => {
      const iv = infoVenda.get(c.proposta.id);
      // data embaixo do valor em aberto: a mais antiga entre as faturas em aberto (mesma base do valor)
      const venc = vencimentoEmAberto(c.faturas.filter((f: Fatura) => !STATUS_META[f.status_visual]?.recebido), hojeV);
      // coluna "Em aberto" (v1.3): só a fatura em aberto mais antiga, sem somar
      const prox = faturaEmAbertoMaisAntiga(c.faturas as Fatura[], hojeV);
      return {
        ...c, situacao: c.atrasadas > 0 ? "inadimplente" : "em_dia",
        situacaoVenda: (iv?.situacaoVenda || "andamento") as SituacaoVenda,
        ciclo: iv?.ciclo || [], safra: iv?.safra || "", vencAberto: venc,
        faturaAberta: prox,
      };
    });
    return arr.sort((a, b) => {
      const ina = a.situacao === "inadimplente", inb = b.situacao === "inadimplente";
      if (ina !== inb) return ina ? -1 : 1;
      if (b.atrasoMax !== a.atrasoMax) return b.atrasoMax - a.atrasoMax;
      return b.totalAberto - a.totalAberto;
    });
  }, [faturasBaseCobranca, chamadosSuportePorProposta, infoVenda]);
  const qtdInad = useMemo(() => clientes.filter(c => c.situacao === "inadimplente").length, [clientes]);
  const qtdEmDia = useMemo(() => clientes.length - qtdInad, [clientes, qtdInad]);
  const passaFiltroInstalacao = (c: any): boolean => {
    const data = String(c.proposta.data_instalacao || "").slice(0, 10);
    if (mesInst && !data.startsWith(mesInst)) return false;
    if (dataInstInicio && (!data || data < dataInstInicio)) return false;
    if (dataInstFim && (!data || data > dataInstFim)) return false;
    return true;
  };
  const clientesFiltrados = useMemo(() => {
    let arr = clientes;
    if (segmento === "inadimplentes") arr = arr.filter(c => c.situacao === "inadimplente");
    else if (segmento === "em_dia") arr = arr.filter(c => c.situacao === "em_dia");
    arr = arr.filter(passaFiltroInstalacao);
    if (buscaCliente) {
      arr = arr.filter(c => buscaMatch(c.proposta, buscaCliente));
    }
    return arr;
  }, [clientes, segmento, buscaCliente, mesInst, dataInstInicio, dataInstFim]);

  // 🆕 CLIENTES para a TABELA PRINCIPAL (uma linha por cliente). Aplica os filtros
  //    de cima: status, dropdown de vencimento, busca da barra e mês de instalação.
  const clientesSemSituacao = useMemo(() => {
    let arr = clientes;
    if (filtroSafra) arr = arr.filter(c => c.safra === filtroSafra);
    // segmento (inadimplente/em dia/todos) compartilhado com a barra de status
    if (filtroStatus === "atrasadas") arr = arr.filter(c => c.atrasadas > 0);
    else if (filtroStatus === "pagas") arr = arr.filter(c => c.pagas > 0);
    else if (filtroStatus === "pendentes") arr = arr.filter(c => c.aVencer > 0);
    arr = arr.filter(passaFiltroInstalacao);
    // dropdown de vencimento (dia ou mês) — cliente entra se TEM alguma fatura nesse vencimento
    if (filtroVencSel.startsWith("dia:")) {
      const dia = Number(filtroVencSel.slice(4));
      arr = arr.filter(c => c.faturas.some((f: Fatura) => f.data_vencimento.getDate() === dia));
    } else if (filtroVencSel.startsWith("mes:")) {
      const mk = filtroVencSel.slice(4);
      arr = arr.filter(c => c.faturas.some((f: Fatura) => `${f.data_vencimento.getFullYear()}-${String(f.data_vencimento.getMonth() + 1).padStart(2, "0")}` === mk));
    }
    // janela de vencimento (próx 7 dias / hoje / vencidos / este mês)
    if (filtroVenc !== "todos" && !filtroBusca) {
      const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
      arr = arr.filter(c => c.faturas.some((f: Fatura) => {
        const dias = f.dias_atraso;
        if (filtroVenc === "hoje") return dias === 0;
        if (filtroVenc === "vencendo_7d") return dias >= -7 && dias <= 0;
        if (filtroVenc === "vencidos") return dias > 0 && f.status_visual === "atrasada";
        if (filtroVenc === "este_mes") return f.data_vencimento.getMonth() === hoje.getMonth() && f.data_vencimento.getFullYear() === hoje.getFullYear();
        return true;
      }));
    }
    // busca da barra (nome, cpf, os, telefone, plano)
    if (filtroBusca) arr = arr.filter(c => buscaMatch(c.proposta, filtroBusca));
    // filtros por coluna (nome, os, custcode)
    const inc = (v: any, q: string) => String(v ?? "").toLowerCase().includes(q.toLowerCase());
    if (colNome) arr = arr.filter(c => inc(c.proposta.nome, colNome));
    if (colOs)   arr = arr.filter(c => inc(c.proposta.dados_customizados?.os, colOs));
    if (colCust) arr = arr.filter(c => inc(c.proposta.dados_customizados?.custcode, colCust));
    if (colFraude === "sim") arr = arr.filter(c => c.temFraude === true);
    if (colFraude === "nao") arr = arr.filter(c => !c.temFraude);
    if (colChurn === "sim")  arr = arr.filter(c => c.temChurn === true);
    if (colChurn === "nao")  arr = arr.filter(c => !c.temChurn);
    if (colSuporte) arr = arr.filter(c => (c.suporte || suporteDaProposta(c.proposta)).tipo === colSuporte);
    if (colDesconto === "ativo") arr = arr.filter(c => (c.desconto || descontoDaProposta(c.proposta)).ativo);
    if (colDesconto === "sem") arr = arr.filter(c => !(c.desconto || descontoDaProposta(c.proposta)).ativo);
    return arr;
  }, [clientes, filtroSafra, filtroStatus, mesInst, dataInstInicio, dataInstFim, filtroVencSel, filtroVenc, filtroBusca, colNome, colOs, colCust, colFraude, colChurn, colSuporte, colDesconto]);
  // situação (filtro rápido) por último: os indicadores e as contagens dos atalhos usam a lista ANTES dele
  const clientesTabela = useMemo(
    () => (filtroSituacao === "todas" ? clientesSemSituacao : clientesSemSituacao.filter(c => c.situacaoVenda === filtroSituacao)),
    [clientesSemSituacao, filtroSituacao]
  );
  const contagemSituacao = useMemo(() => contarSituacoes(clientesSemSituacao), [clientesSemSituacao]);
  const resumoAcomp = useMemo(() => ({
    total: clientesSemSituacao.length,
    valorAberto: clientesSemSituacao.reduce((s, c) => s + (c.totalAberto || 0), 0),
    comAberto: clientesSemSituacao.filter(c => (c.totalAberto || 0) > 0).length,
  }), [clientesSemSituacao]);
  const opcoesSafra = useMemo(() => {
    const n = new Map<string, number>();
    for (const c of clientes) if (c.safra) n.set(c.safra, (n.get(c.safra) || 0) + 1);
    return Array.from(n.keys()).sort((a, b) => b.localeCompare(a));
  }, [clientes]);
  // última atualização da planilha = maior updated_at das linhas que vieram da planilha
  const ultimaAtualizacao = useMemo(() => {
    let max = "";
    for (const r of statusMap.values()) {
      const u = String(r.updated_at || "");
      if ((r as any).status_planilha && u > max) max = u;
    }
    if (!max) return null;
    const d = new Date(max);
    return isNaN(d.getTime()) ? null : d;
  }, [statusMap]);
  const qtdAvancados = [filtroStatus !== "todas", !!filtroMesFatura, !!mesInst, !!(dataInstInicio || dataInstFim), !!colNome, !!colOs, !!colCust, !!colFraude, !!colChurn, !!colSuporte, !!colDesconto].filter(Boolean).length;
  const temFiltroAtivo = qtdAvancados > 0 || !!filtroBusca || !!filtroSafra || !!filtroVencSel || filtroVenc !== "todos" || filtroSituacao !== "todas";
  const limparFiltros = () => {
    setFiltroVenc("todos"); setFiltroStatus("todas"); setFiltroBusca(""); setMesInst(""); setFiltroMesFatura("");
    setDataInstInicio(""); setDataInstFim(""); setFiltroVencSel(""); setColNome(""); setColOs(""); setColCust("");
    setColFraude(""); setColChurn(""); setColSuporte(""); setColDesconto(""); setFiltroSafra(""); setFiltroSituacao("todas");
    setSelecionadasFat(new Set());
  };

  // 🆕 PAGINAÇÃO POR CLIENTE: 10 clientes por página. Volta pra pág. 1 ao mudar filtro.
  const totalPaginas = Math.max(1, Math.ceil(clientesTabela.length / TAM_PAGINA));
  useEffect(() => { setPagina(1); }, [filtroVenc, filtroStatus, filtroBusca, mesInst, filtroMesFatura, dataInstInicio, dataInstFim, filtroVencSel, colNome, colOs, colCust, colFraude, colChurn, colSuporte, colDesconto, filtroSafra, filtroSituacao]);
  const paginaSegura = Math.min(pagina, totalPaginas);
  const clientesPagina = useMemo(
    () => clientesTabela.slice((paginaSegura - 1) * TAM_PAGINA, paginaSegura * TAM_PAGINA),
    [clientesTabela, paginaSegura]
  );

  const mesInstalacaoLabel = (data: any): string => {
    const s = String(data || "").slice(0, 10);
    if (!s) return "SEM DATA";
    const d = new Date(s + "T00:00:00");
    if (isNaN(d.getTime())) return "SEM DATA";
    return d.toLocaleDateString("pt-BR", { month: "2-digit", year: "numeric" });
  };

  const dataInstalacaoBR = (data: any): string => {
    const s = String(data || "").slice(0, 10);
    if (!s) return "";
    const d = new Date(s + "T00:00:00");
    return isNaN(d.getTime()) ? "" : d.toLocaleDateString("pt-BR");
  };

  const simNao = (v: any): string => v === true ? "Sim" : v === false ? "Nao" : "";

  const clientesParaExportar = (): any[] => {
    if (exportEscopo === "filtros") return clientesTabela;
    let arr = clientes;
    if (exportEscopo === "mes" && exportMesInst) {
      arr = arr.filter(c => String(c.proposta.data_instalacao || "").startsWith(exportMesInst));
    }
    if (exportEscopo === "periodo") {
      arr = arr.filter(c => {
        const data = String(c.proposta.data_instalacao || "").slice(0, 10);
        if (exportDataInicio && (!data || data < exportDataInicio)) return false;
        if (exportDataFim && (!data || data > exportDataFim)) return false;
        return true;
      });
    }
    return arr;
  };

  const exportarExcel = () => {
    if (exportEscopo === "mes" && !exportMesInst) {
      setFeedback({ tipo: "aviso", titulo: "Escolha um mês", mensagem: "Selecione o mês de instalação antes de gerar o Excel." });
      return;
    }
    if (exportEscopo === "periodo" && !exportDataInicio && !exportDataFim) {
      setFeedback({ tipo: "aviso", titulo: "Escolha um período", mensagem: "Informe pelo menos uma data inicial ou final para exportar por período." });
      return;
    }
    const base = clientesParaExportar();
    if (base.length === 0) {
      setFeedback({ tipo: "aviso", titulo: "Nada para exportar", mensagem: "Nenhum cliente encontrado com as opções escolhidas." });
      return;
    }
    if (!exportAbas.clientes && !exportAbas.faturas && !exportAbas.tabulacao && !exportAbas.filtros) {
      setFeedback({ tipo: "aviso", titulo: "Escolha pelo menos uma aba", mensagem: "Marque Clientes, Faturas, Tabulação ou Filtros usados antes de exportar." });
      return;
    }
    if (!exportCampos.cliente && !exportCampos.cobranca && !exportCampos.fpd) {
      setFeedback({ tipo: "aviso", titulo: "Escolha pelo menos um grupo de dados", mensagem: "Marque Dados do cliente, Resumo de cobrança ou Dados FPD." });
      return;
    }
    setExportandoExcel(true);
    try {
      const montarClienteRow = (c: any) => {
        const row: Record<string, any> = {};
        if (exportCampos.cliente) {
          Object.assign(row, {
            "Nome": c.proposta.nome || "",
            "CPF": c.proposta.cpf || "",
            "Contato 1": c.proposta.telefone1 || "",
            "Contato 2": c.proposta.telefone2 || "",
            "Contato 3": c.proposta.telefone3 || "",
            "Plano": c.proposta.plano || "",
            "Status venda": c.proposta.status_venda || "",
            "Suporte": (c.suporte || suporteDaProposta(c.proposta)).meta.label,
            "Desconto ativo": (c.desconto || descontoDaProposta(c.proposta)).ativo ? "Sim" : "Nao",
            "Desconto valor/info": (c.desconto || descontoDaProposta(c.proposta)).bruto || "",
            "Data instalacao": dataInstalacaoBR(c.proposta.data_instalacao),
            "Mes instalacao": mesInstalacaoLabel(c.proposta.data_instalacao),
            "OS": c.proposta.dados_customizados?.os || "",
            "Custcode": c.proposta.dados_customizados?.custcode || "",
          });
        }
        if (exportCampos.cobranca) {
          Object.assign(row, {
            "Situacao": c.situacao === "inadimplente" ? "Inadimplente" : "Em dia",
            "Classificacao": rotuloSituacao(c.situacaoVenda),
            "Safra": c.safra ? rotuloMesRef(c.safra) : "",
            "Qtd faturas": c.faturas.length,
            "Pagas": c.pagas,
            "Em aberto": c.emAberto,
            "A vencer": c.aVencer,
            "Total em aberto": c.totalAberto,
            "Maior atraso": c.atrasoMax,
          });
        }
        if (exportCampos.fpd) {
          Object.assign(row, {
            "Fraude": c.temFraude ? "Sim" : "Nao",
            "Churn": c.temChurn ? "Sim" : "Nao",
          });
        }
        return row;
      };

      const clientesRows = base.map(montarClienteRow);
      const faturasRows = base.flatMap(c => {
        const fs = [...c.faturas].sort((a: Fatura, b: Fatura) =>
          (a.numero_fatura ?? 999) - (b.numero_fatura ?? 999) || a.data_vencimento.getTime() - b.data_vencimento.getTime()
        );
        return fs.map((f: Fatura) => {
          const row: Record<string, any> = {};
          if (exportCampos.cliente) {
            Object.assign(row, {
              "Nome": c.proposta.nome || "",
              "CPF": c.proposta.cpf || "",
              "Contato 1": c.proposta.telefone1 || "",
              "Contato 2": c.proposta.telefone2 || "",
              "Contato 3": c.proposta.telefone3 || "",
              "Plano": c.proposta.plano || "",
              "Status venda": c.proposta.status_venda || "",
              "Suporte": (c.suporte || suporteDaProposta(c.proposta)).meta.label,
              "Desconto ativo": (c.desconto || descontoDaProposta(c.proposta)).ativo ? "Sim" : "Nao",
              "Desconto valor/info": (c.desconto || descontoDaProposta(c.proposta)).bruto || "",
              "Data instalacao": dataInstalacaoBR(c.proposta.data_instalacao),
              "Mes instalacao": mesInstalacaoLabel(c.proposta.data_instalacao),
              "OS": c.proposta.dados_customizados?.os || "",
              "Custcode": c.proposta.dados_customizados?.custcode || "",
            });
          }
          if (exportCampos.cobranca) {
            Object.assign(row, {
              "Numero fatura": f.numero_fatura ?? "",
              "Referencia": f.numero_referencia,
              "Mes vencimento": `${String(f.data_vencimento.getMonth() + 1).padStart(2, "0")}/${f.data_vencimento.getFullYear()}`,
              "Data vencimento": formatData(f.data_vencimento),
              "Data pagamento": f.data_pagamento ? formatData(f.data_pagamento) : "",
              "Valor": f.valor,
              "Status sistema": STATUS_META[f.status_visual]?.label || f.status_visual,
              "Dias atraso": f.dias_atraso,
              "Origem": f.daPlanilha ? "Planilha FPD" : "Gerada pelo sistema",
            });
          }
          if (exportCampos.fpd) {
            Object.assign(row, {
              "Mes gross": f.mes_gross ? formatData(String(f.mes_gross).slice(0, 10)) : "",
              "Codigo status FPD": f.codigo_status || "",
              "Status planilha FPD": f.status_planilha || "",
              "Detalhamento": f.detalhamento || "",
              "Banco": f.nome_banco || "",
              "Opcao pagamento": f.opcao_pagamento || "",
              "Fraude": simNao(f.suspensao_fraude),
              "Churn": simNao(f.churn),
              "Insucesso DACC": simNao(f.insucesso_dacc),
            });
          }
          return row;
        });
      });

      const tabMap = new Map<string, any>();
      for (const c of base) {
        const mes = mesInstalacaoLabel(c.proposta.data_instalacao);
        const row = tabMap.get(mes) || {
          "Mes instalacao": mes,
          "Clientes": 0,
          "Faturas": 0,
          "Pagas": 0,
          "Em aberto": 0,
          "A vencer": 0,
          "Valor em aberto": 0,
          "Fraude": 0,
          "Churn": 0,
        };
        row["Clientes"] += 1;
        row["Faturas"] += c.faturas.length;
        row["Pagas"] += c.pagas;
        row["Em aberto"] += c.emAberto;
        row["A vencer"] += c.aVencer;
        row["Valor em aberto"] += c.totalAberto;
        if (c.temFraude) row["Fraude"] += 1;
        if (c.temChurn) row["Churn"] += 1;
        tabMap.set(mes, row);
      }
      const tabRows = Array.from(tabMap.values()).sort((a, b) => String(a["Mes instalacao"]).localeCompare(String(b["Mes instalacao"])));

      const filtrosRows = [{
        "Exportado em": new Date().toLocaleString("pt-BR"),
        "Modo de exportacao": exportEscopo,
        "Status": filtroStatus,
        "Vencimento": filtroVencSel || filtroVenc || "todos",
        "Busca": filtroBusca || "",
        "Safra": filtroSafra ? rotuloMesRef(filtroSafra) : "Todas",
        "Classificacao": filtroSituacao === "todas" ? "Todas" : rotuloSituacao(filtroSituacao),
        "Mes instalacao": mesInst || "Geral",
        "Fatura em debito": filtroMesFatura ? `M${filtroMesFatura}` : "Todas",
        "Data instalacao inicio": dataInstInicio || "Geral",
        "Data instalacao fim": dataInstFim || "Geral",
        "Mes escolhido no modal": exportMesInst || "",
        "Inicio escolhido no modal": exportDataInicio || "",
        "Fim escolhido no modal": exportDataFim || "",
        "Filtro nome": colNome || "",
        "Filtro OS": colOs || "",
        "Filtro custcode": colCust || "",
        "Filtro fraude": colFraude || "",
        "Filtro churn": colChurn || "",
        "Filtro suporte": colSuporte || "",
        "Filtro desconto": colDesconto || "",
        "Regra da base": "Clientes instalados nos ultimos 10 meses, contando o mes atual",
      }];

      const wb = XLSX.utils.book_new();
      const wsClientes = XLSX.utils.json_to_sheet(clientesRows);
      wsClientes["!cols"] = [
        { wch: 28 }, { wch: 16 }, { wch: 16 }, { wch: 24 }, { wch: 16 }, { wch: 14 }, { wch: 14 },
        { wch: 18 }, { wch: 18 }, { wch: 14 }, { wch: 10 }, { wch: 10 }, { wch: 10 }, { wch: 10 },
        { wch: 16 }, { wch: 12 }, { wch: 10 }, { wch: 10 },
      ];
      const wsFaturas = XLSX.utils.json_to_sheet(faturasRows);
      wsFaturas["!cols"] = Array.from({ length: 29 }, (_, i) => ({ wch: i < 9 ? 18 : 16 }));
      const wsTab = XLSX.utils.json_to_sheet(tabRows);
      wsTab["!cols"] = Array.from({ length: 9 }, () => ({ wch: 16 }));
      const wsFiltros = XLSX.utils.json_to_sheet(filtrosRows);
      wsFiltros["!cols"] = Array.from({ length: 20 }, () => ({ wch: 24 }));

      if (exportAbas.clientes) XLSX.utils.book_append_sheet(wb, wsClientes, "Clientes");
      if (exportAbas.faturas) XLSX.utils.book_append_sheet(wb, wsFaturas, "Faturas");
      if (exportAbas.tabulacao) XLSX.utils.book_append_sheet(wb, wsTab, "Tabulacao mensal");
      if (exportAbas.filtros) XLSX.utils.book_append_sheet(wb, wsFiltros, "Filtros usados");

      const sufixo = exportEscopo === "periodo" ? `${exportDataInicio || "inicio"}_${exportDataFim || "fim"}`
        : exportEscopo === "mes" ? (exportMesInst || "mes")
        : exportEscopo;
      XLSX.writeFile(wb, `negociacoes_cobranca_${sufixo}.xlsx`);
      setShowExportModal(false);
    } catch (e: any) {
      setFeedback({ tipo: "erro", titulo: "Erro ao exportar", mensagem: e?.message || "Nao foi possivel gerar o Excel." });
    }
    setExportandoExcel(false);
  };

  // 🆕 MODAL de faturas do cliente: guarda a proposta_id do cliente aberto (null = fechado).
  const [modalCliente, setModalCliente] = useState<number | null>(null);

  // cabeçalho fixo da tabela: compensa o espaçamento de cima da área que rola (32px, 56px com o menu recolhido)
  const raizRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = raizRef.current; if (!el) return;
    let pai: HTMLElement | null = el.parentElement;
    while (pai && !/(auto|scroll)/.test(getComputedStyle(pai).overflowY)) pai = pai.parentElement;
    if (!pai) return;
    const area = pai;
    const aplicar = () => el.style.setProperty("--acp-sticky", `-${parseFloat(getComputedStyle(area).paddingTop) || 0}px`);
    aplicar();
    const mo = new MutationObserver(aplicar);
    mo.observe(area, { attributes: true, attributeFilter: ["style"] });
    window.addEventListener("resize", aplicar);
    return () => { mo.disconnect(); window.removeEventListener("resize", aplicar); };
  }, [permitido, loading]);

  // foco do painel lateral: vai para o botão "fechar" ao abrir e volta para onde estava ao fechar
  const painelRef = useRef<HTMLElement | null>(null);
  const fecharPainelRef = useRef<HTMLButtonElement | null>(null);
  const focoAntesPainel = useRef<HTMLElement | null>(null);
  const centralAberta = modalCliente != null;
  useEffect(() => {
    if (!centralAberta) return;
    focoAntesPainel.current = document.activeElement as HTMLElement;
    requestAnimationFrame(() => fecharPainelRef.current?.focus());
    const overflowAntes = document.body.style.overflow;
    document.body.style.overflow = "hidden";   // modal centralizado: a página de trás não rola
    return () => { document.body.style.overflow = overflowAntes; focoAntesPainel.current?.focus?.(); };
  }, [centralAberta]);
  useEffect(() => {
    if (modalCliente == null) return;
    // cada cliente (inclusive ao navegar ‹ ›) começa na 1ª aba, sem menu, sem confirmação pendente e no topo
    setAbaPainel("neg"); setMenuFat(null); setNavPendente(null);
    corpoCcRef.current?.scrollTo({ top: 0 });
  }, [modalCliente]);

  const chaveSelecao = (f: Fatura) => `${f.proposta.id}_${f.numero_fatura ?? f.numero_referencia}`;
  const toggleSelFat = (k: string) => {
    setSelecionadasFat(prev => { const n = new Set(prev); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  };
  const selecionarTodasFat = (lista: Fatura[]) => {
    const chaves = lista.map(chaveSelecao);
    const todasSelecionadas = chaves.length > 0 && chaves.every(k => selecionadasFat.has(k));
    setSelecionadasFat(prev => {
      const n = new Set(prev);
      if (todasSelecionadas) chaves.forEach(k => n.delete(k));
      else chaves.forEach(k => n.add(k));
      return n;
    });
  };

  // 🆕 seleção de CLIENTES na tabela principal
  const toggleSelCliente = (id: number) => {
    setClientesSel(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  };
  const selecionarTodosClientesPagina = () => {
    const ids = clientesPagina.map(c => c.proposta.id);
    const todosSel = ids.length > 0 && ids.every(id => clientesSel.has(id));
    setClientesSel(prev => {
      const n = new Set(prev);
      if (todosSel) ids.forEach(id => n.delete(id));
      else ids.forEach(id => n.add(id));
      return n;
    });
  };

  const abrirStatus = (f: Fatura, statusInicial: StatusFatura = "paga") => {
    setNovoStatus(statusInicial);
    setStatusData(new Date().toISOString().slice(0, 10));
    setStatusForma(f.proposta.forma_pagamento || "");
    setStatusValor(String(f.valor.toFixed(2)));
    setStatusPromessa("");
    setStatusObs(f.observacoes || "");
    setShowStatus(f);
  };

  const confirmarStatus = async () => {
    if (!showStatus) return;
    const f = showStatus;
    const meta = STATUS_META[novoStatus];
    const payload: any = {
      proposta_id: f.proposta.id,
      numero_referencia: f.numero_referencia,
      status: novoStatus,
      atualizado_por: userEmail || null,
      observacoes: statusObs || null,
    };
    if (meta?.recebido) {
      payload.data_pagamento = statusData || new Date().toISOString().slice(0, 10);
      payload.forma_pagamento = statusForma || null;
      payload.valor_pago = statusValor ? parseFloat(statusValor.replace(",", ".")) : f.valor;
    } else {
      payload.data_pagamento = null;
      payload.valor_pago = null;
    }
    if (novoStatus === "promessa" && statusPromessa) {
      payload.promessa_data = statusPromessa;
    } else {
      payload.promessa_data = null;
    }

    const error = await salvarStatusFatura(payload);
    if (error) {
      setFeedback({ tipo: "erro", titulo: "Não foi possível salvar", mensagem: error.message });
      return;
    }
    setShowStatus(null);
    await fetchStatusFaturas();
  };

  // 💾 Salva o status da fatura SEM upsert/onConflict (a tabela não tem constraint
  //    única em proposta_id+numero_referencia, e ainda há duplicatas da importação).
  //    Estratégia: UPDATE por (proposta_id, numero_referencia); se não existir, INSERT.
  //    Atualiza TODAS as linhas dessa referência (cobre duplicatas) pra ficar consistente.
  const salvarStatusFatura = async (payload: any): Promise<{ message: string } | null> => {
    try {
      // tenta atualizar as linhas existentes dessa fatura
      const { data: upd, error: e1 } = await supabase
        .from("faturas_status")
        .update(payload)
        .eq("proposta_id", payload.proposta_id)
        .eq("numero_referencia", payload.numero_referencia)
        .select("id");
      if (e1) return { message: e1.message };
      // se nenhuma linha existia, insere
      if (!upd || upd.length === 0) {
        const { error: e2 } = await supabase.from("faturas_status").insert(payload);
        if (e2) return { message: e2.message };
      }
      return null;
    } catch (e: any) {
      return { message: e?.message || "erro desconhecido" };
    }
  };

  const marcarAPagar = async (f: Fatura) => {
    const error = await salvarStatusFatura({
      proposta_id: f.proposta.id, numero_referencia: f.numero_referencia,
      status: "pendente", data_pagamento: null, valor_pago: null, promessa_data: null,
      atualizado_por: userEmail || null,
    });
    if (error) {
      setFeedback({ tipo: "erro", titulo: "Erro ao atualizar", mensagem: error.message });
      return;
    }
    await fetchStatusFaturas();
  };

  const clienteCancelou = (f: Fatura) => {
    setFeedback({
      tipo: "aviso",
      titulo: "Cliente cancelou o serviço?",
      mensagem: `Isso vai mudar o status da proposta de ${f.proposta.nome || "—"} para CANCELADA. As faturas dele param de aparecer na cobrança. Faturas já pagas ficam no histórico.`,
      onConfirmar: async () => {
        setFeedback(null);
        const { error } = await supabase
          .from("proposta")
          .update({ status_venda: "CANCELADA", data_cancelamento: new Date().toISOString().slice(0, 10) })
          .eq("id", f.proposta.id);
        if (error) {
          setFeedback({ tipo: "erro", titulo: "Erro ao cancelar", mensagem: error.message });
          return;
        }
        await fetchPropostas();
        setFeedback({ tipo: "sucesso", titulo: "Cliente cancelado", mensagem: `${f.proposta.nome || "—"} foi marcado como CANCELADA no CRM.` });
      },
    });
  };

  const abrirEnvioCrm = (apenas?: Set<string>) => {
    const alvo = apenas || selecionadasFat;
    if (alvo.size === 0) {
      setFeedback({ tipo: "aviso", titulo: "Nenhuma fatura selecionada", mensagem: "Marque ao menos uma fatura pra disparar a cobrança." });
      return;
    }
    const contatos = todasFaturas
      .filter(f => alvo.has(chaveSelecao(f)))
      .map(f => {
        const p = f.proposta;
        const tel = normalizarTelefoneWhatsApp(p.telefone1) || normalizarTelefoneWhatsApp(p.telefone2) || normalizarTelefoneWhatsApp(p.telefone3);
        return {
          nome: p.nome || "Cliente", telefone: tel,
          vars: {
            nome: p.nome || "Cliente", telefone: tel,
            plano: p.plano || "",
            valor: formatBRL(f.valor),
            vencimento: formatData(f.data_vencimento),
            mes_referencia: formatMesExtenso(f.numero_referencia),
            dias_atraso: f.dias_atraso > 0 ? String(f.dias_atraso) : "0",
            operadora: p.operadora || "",
          },
        };
      })
      .filter(c => c.telefone.length >= 10);
    if (contatos.length === 0) {
      setFeedback({ tipo: "aviso", titulo: "Nenhum telefone válido", mensagem: "Os clientes selecionados não têm telefone com 10+ dígitos." });
      return;
    }
    setEnvioFonte("crm");
    setEnvioModoTrocavel(false);   // veio de faturas específicas → modo fixo "fatura"
    setEnvioModo("fatura");
    setEnvioContatos(contatos);
    setEnvioNomeCampanha(`Cobrança CRM ${new Date().toLocaleDateString("pt-BR")} (${contatos.length} faturas)`);
    setShowEnvio(true);
  };

  // 🆕 monta os contatos de uma lista de CLIENTES, conforme o modo escolhido.
  //    modo "cliente" = 1 mensagem por cliente (resumo das faturas em aberto)
  //    modo "fatura"  = 1 mensagem por fatura em aberto
  const montarContatosClientes = (lista: any[], modo: "cliente" | "fatura") => {
    const contatos: { nome: string; telefone: string; vars: Record<string, string> }[] = [];
    for (const c of lista) {
      const p = c.proposta;
      const tel = normalizarTelefoneWhatsApp(p.telefone1) || normalizarTelefoneWhatsApp(p.telefone2) || normalizarTelefoneWhatsApp(p.telefone3);
      if (tel.length < 10) continue;
      // faturas em aberto do cliente (não pagas)
      const abertas = (c.faturas as Fatura[]).filter(f => !STATUS_META[f.status_visual]?.recebido);
      const base = abertas.length > 0 ? abertas : (c.faturas as Fatura[]);
      if (modo === "fatura") {
        for (const f of abertas) {
          contatos.push({
            nome: p.nome || "Cliente", telefone: tel,
            vars: {
              nome: p.nome || "Cliente", telefone: tel, plano: p.plano || "",
              valor: formatBRL(f.valor), vencimento: formatData(f.data_vencimento),
              mes_referencia: formatMesExtenso(f.numero_referencia),
              dias_atraso: f.dias_atraso > 0 ? String(f.dias_atraso) : "0",
              operadora: p.operadora || "",
              qtd_faturas: "1", total_aberto: formatBRL(f.valor),
            },
          });
        }
      } else {
        // 1 mensagem por cliente: resumo. Usa a fatura em aberto mais antiga como referência.
        const ref = [...base].sort((a, b) => a.data_vencimento.getTime() - b.data_vencimento.getTime())[0];
        const totalAberto = abertas.reduce((s, f) => s + f.valor, 0);
        contatos.push({
          nome: p.nome || "Cliente", telefone: tel,
          vars: {
            nome: p.nome || "Cliente", telefone: tel, plano: p.plano || "",
            valor: formatBRL(totalAberto || ref?.valor || 0),
            vencimento: ref ? formatData(ref.data_vencimento) : "",
            mes_referencia: ref ? formatMesExtenso(ref.numero_referencia) : "",
            dias_atraso: ref && ref.dias_atraso > 0 ? String(ref.dias_atraso) : "0",
            operadora: p.operadora || "",
            qtd_faturas: String(abertas.length || base.length),
            total_aberto: formatBRL(totalAberto),
          },
        });
      }
    }
    return contatos;
  };

  // 🆕 abre o disparo a partir de uma lista de CLIENTES (tabela ou modal). Modo trocável.
  const abrirEnvioClientes = (lista: any[], modoInicial: "cliente" | "fatura" = "cliente") => {
    if (lista.length === 0) {
      setFeedback({ tipo: "aviso", titulo: "Nenhum cliente selecionado", mensagem: "Marque ao menos um cliente pra disparar a cobrança." });
      return;
    }
    const contatos = montarContatosClientes(lista, modoInicial);
    if (contatos.length === 0) {
      setFeedback({ tipo: "aviso", titulo: "Nenhum telefone válido", mensagem: "Os clientes selecionados não têm telefone com 10+ dígitos, ou não têm fatura em aberto." });
      return;
    }
    setEnvioFonte("crm");
    setEnvioOrigemClientes(lista);
    setEnvioModoTrocavel(true);
    setEnvioModo(modoInicial);
    setEnvioContatos(contatos);
    setEnvioNomeCampanha(`Cobrança CRM ${new Date().toLocaleDateString("pt-BR")} (${lista.length} cliente${lista.length > 1 ? "s" : ""})`);
    setShowEnvio(true);
  };

  const onArquivoSelecionado = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setPlanilhaNomeArquivo(f.name);
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const data = new Uint8Array(ev.target?.result as ArrayBuffer);
        const wb = XLSX.read(data, { type: "array" });
        const sheet = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json<any[]>(sheet, { header: 1, raw: false, defval: "" });
        if (!rows || rows.length === 0) {
          setFeedback({ tipo: "aviso", titulo: "Planilha vazia", mensagem: "Não consegui ler nenhuma linha do arquivo." });
          return;
        }
        setPlanilhaLinhas(rows);
        setSelecionadosPlanilha(new Set());
        const cabec = (rows[0] || []).map((c: any) => String(c || "").toLowerCase().trim());
        const novoMap: Record<string, number> = {};
        const padroes = {
          telefone: ["telefone", "celular", "fone", "whatsapp", "numero", "número", "tel", "phone"],
          nome:     ["nome", "cliente", "name", "contato"],
          valor:    ["valor", "preço", "preco", "value", "fatura", "boleto", "amount", "total"],
          vencimento: ["vencimento", "vence", "due", "data", "dia"],
          plano:    ["plano", "produto", "servico", "serviço", "pacote"],
          codigo:   ["codigo", "código", "id", "ref", "referencia", "referência"],
        };
        for (const [campo, palavras] of Object.entries(padroes)) {
          const idx = cabec.findIndex(c => palavras.some(p => c.includes(p)));
          if (idx >= 0) novoMap[campo] = idx;
        }
        setMapeamento(novoMap);
      } catch (err: any) {
        setFeedback({ tipo: "erro", titulo: "Não consegui ler o arquivo", mensagem: err?.message || "Verifique se o arquivo é .csv, .xlsx ou .xls válido." });
      }
    };
    reader.readAsArrayBuffer(f);
    if (inputArquivoRef.current) inputArquivoRef.current.value = "";
  };

  const planilhaDados = useMemo(() => {
    if (planilhaLinhas.length === 0) return [];
    return primeiraLinhaCabecalho ? planilhaLinhas.slice(1) : planilhaLinhas;
  }, [planilhaLinhas, primeiraLinhaCabecalho]);

  const cabecalhoColunas = useMemo(() => {
    if (planilhaLinhas.length === 0) return [];
    if (primeiraLinhaCabecalho) return (planilhaLinhas[0] || []).map((c: any) => String(c || "").trim() || "(vazio)");
    const n = (planilhaLinhas[0] || []).length;
    return Array.from({ length: n }, (_, i) => `Coluna ${String.fromCharCode(65 + i)}`);
  }, [planilhaLinhas, primeiraLinhaCabecalho]);

  const linhasMapeadas = useMemo(() => {
    return planilhaDados.map(linha => {
      const obj: Record<string, string> = {};
      for (const campo of CAMPOS_PLANILHA) {
        const idx = mapeamento[campo.key];
        obj[campo.key] = idx !== undefined ? String(linha[idx] || "").trim() : "";
      }
      return obj;
    });
  }, [planilhaDados, mapeamento]);

  const linhasValidas = useMemo(() => {
    return linhasMapeadas.filter(l => normalizarTelefoneWhatsApp(l.telefone).length >= 12);
  }, [linhasMapeadas]);

  const toggleSelPlanilha = (idx: number) => {
    setSelecionadosPlanilha(prev => {
      const novo = new Set(prev);
      if (novo.has(idx)) novo.delete(idx); else novo.add(idx);
      return novo;
    });
  };
  const selecionarTodosPlanilha = () => {
    setSelecionadosPlanilha(prev => {
      if (prev.size === linhasValidas.length) return new Set();
      return new Set(linhasValidas.map((_, i) => i));
    });
  };

  const abrirEnvioPlanilha = () => {
    const idsParaEnvio = selecionadosPlanilha.size > 0
      ? linhasValidas.filter((_, i) => selecionadosPlanilha.has(i))
      : linhasValidas;
    if (idsParaEnvio.length === 0) {
      setFeedback({ tipo: "aviso", titulo: "Nenhuma linha válida", mensagem: "Faça o mapeamento de pelo menos a coluna Telefone, ou selecione linhas com telefone válido." });
      return;
    }
    const contatos = idsParaEnvio.map(l => ({
      nome: l.nome || "Cliente",
      telefone: normalizarTelefoneWhatsApp(l.telefone),
      vars: {
        nome: l.nome || "Cliente",
        telefone: normalizarTelefoneWhatsApp(l.telefone),
        plano: l.plano || "", valor: l.valor || "",
        vencimento: l.vencimento || "", codigo: l.codigo || "",
      },
    }));
    setEnvioFonte("planilha");
    setEnvioContatos(contatos);
    setEnvioNomeCampanha(`Cobrança planilha ${planilhaNomeArquivo || ""} (${contatos.length} contatos)`);
    setShowEnvio(true);
  };

  const dispararCobranca = async () => {
    if (!envioCanalId) {
      setFeedback({ tipo: "aviso", titulo: "Selecione um canal", mensagem: "Escolha qual WhatsApp vai disparar a cobrança." });
      return;
    }
    if (envioTipo === "webjs" && !envioMensagem.trim()) {
      setFeedback({ tipo: "aviso", titulo: "Mensagem vazia", mensagem: "Escreva a mensagem de cobrança." });
      return;
    }
    if (envioTipo === "waba" && !envioTemplateId) {
      setFeedback({ tipo: "aviso", titulo: "Template não selecionado", mensagem: "Escolha um template WABA aprovado." });
      return;
    }

    const contatosProntos = envioContatos
      .map(c => {
        const numero = normalizarTelefoneWhatsApp(c.telefone);
        return {
          ...c,
          telefone: numero,
          vars: { ...c.vars, telefone: numero },
        };
      })
      .filter(c => c.telefone.length >= 12);
    if (contatosProntos.length === 0) {
      setFeedback({
        tipo: "aviso",
        titulo: "Nenhum telefone pronto para WhatsApp",
        mensagem: "Os contatos precisam ter DDD e número. Exemplo: 62991209509 vira 5562991209509.",
      });
      return;
    }

    setEnvioEnviando(true);
    try {
      const rota = envioTipo === "waba" ? "disparos/criar-waba" : "disparos/criar";
      const resp = await fetch(`/api/whatsapp?rota=${rota}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          canalId: envioCanalId,
          criadoPor: userEmail,
          nome: envioNomeCampanha,
          origem: "cobranca",
          contatos: contatosProntos.map(c => ({ numero: c.telefone, vars: c.vars })),
          mensagem: envioTipo === "webjs" ? envioMensagem : undefined,
          templateId: envioTipo === "waba" ? envioTemplateId : undefined,
          delayMinSeg: envioDelayMin,
          delayMaxSeg: envioDelayMax,
        }),
      });
      const data = await resp.json();
      if (data.success) {
        setShowEnvio(false);
        setSelecionadasFat(new Set());
        setClientesSel(new Set());
        setSelecionadosPlanilha(new Set());
        setFeedback({
          tipo: "sucesso",
          titulo: "Cobrança disparada!",
          mensagem: `Campanha "${envioNomeCampanha}" criada com ${contatosProntos.length} contatos. Os envios começam agora, respeitando o delay configurado.`,
          detalhes: [`Disparo ID: ${data.disparoId}`, `Acompanhe na aba Campanhas.`],
        });
        await fetchCampanhas();
        setAba("campanhas");
      } else {
        setFeedback({ tipo: "erro", titulo: "Não foi possível disparar", mensagem: data.error || "Erro desconhecido do backend." });
      }
    } catch (e: any) {
      setFeedback({
        tipo: "erro",
        titulo: "Erro de rede ao disparar",
        mensagem: e?.message || "Não consegui conectar com o servidor de WhatsApp.",
        detalhes: ["Verifique se o backend de WhatsApp está rodando."],
      });
    }
    setEnvioEnviando(false);
  };

  const previewMensagem = useMemo(() => {
    if (envioContatos.length === 0) return envioMensagem;
    return substituirVars(envioMensagem, envioContatos[0].vars);
  }, [envioMensagem, envioContatos]);

  // Loading permissão
  if (permitido === null) {
    return (
      <div style={{ minHeight: "60vh", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <div style={{ color: "#6b7280", fontSize: 13 }}>⏳ Verificando permissões...</div>
      </div>
    );
  }

  if (!permitido) {
    return (
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: "60vh", padding: 32 }}>
        <div style={{ ...cardStyle, padding: 48, textAlign: "center", maxWidth: 480 }}>
          <div style={{ width: 80, height: 80, borderRadius: 20, background: "linear-gradient(135deg, #dc2626 0%, #b91c1c 100%)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 40, margin: "0 auto 16px", boxShadow: "0 12px 24px rgba(220,38,38,0.25)" }}>🔒</div>
          <h1 style={{ color: "#1f2937", fontSize: 18, fontWeight: 700, margin: "0 0 8px" }}>Sem acesso à Cobrança</h1>
          <p style={{ color: "#6b7280", fontSize: 13, margin: "0 0 8px" }}>
            Teu grupo de permissão <b style={{ color: "#374151" }}>{perm.grupoNome || "(sem grupo)"}</b> não tem acesso ao módulo de Cobrança.
          </p>
          <p style={{ color: "#9ca3af", fontSize: 12, margin: "0 0 22px" }}>Peça ao admin pra ativar <code style={{ background: "#f3f4f6", padding: "1px 6px", borderRadius: 4, fontFamily: "monospace" }}>cobranca.acessar</code> no teu grupo.</p>
          <button onClick={() => router.back()}
            style={{ background: "linear-gradient(135deg, #2563eb 0%, #3b82f6 100%)", color: "white", border: "none", borderRadius: 12, padding: "11px 24px", fontSize: 13, fontWeight: 700, cursor: "pointer", boxShadow: "0 4px 12px rgba(37,99,235,0.3)" }}>← Voltar</button>
        </div>
      </div>
    );
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 10/12/2026 — ABA "DO CRM" = Acompanhamento de vendas
  //   pesquisa + safra + vencimento + filtros avançados · atalhos de situação · tabela enxuta
  // ═══════════════════════════════════════════════════════════════════════════
  const valorVencimento = filtroVenc !== "todos" ? `j:${filtroVenc}` : filtroVencSel;
  const mudarVencimento = (v: string) => {
    if (v.startsWith("j:")) { setFiltroVenc(v.slice(2) as FiltroVenc); setFiltroVencSel(""); }
    else { setFiltroVenc("todos"); setFiltroVencSel(v); }
    setSelecionadasFat(new Set());
  };

  // modo "fatura" (tabela e celular, v1.3): fatura em aberto mais antiga; modo "saldo" (painel): soma, como antes
  const celulaValor = (c: any, alinhar: "left" | "right" = "right", modo: "fatura" | "saldo" = "fatura") => {
    const fa = c.faturaAberta as null | { valor: number | null; data: Date | null; tom: string | null; semData: boolean; fatura: Fatura };
    const saldo = modo === "saldo";
    const v = saldo ? (c.vencAberto || { data: null, tom: null, semData: false }) : (fa || { data: null, tom: null, semData: false });
    const temDebito = saldo ? (c.totalAberto || 0) > 0 : !!fa;
    return (
      <div style={{ textAlign: alinhar, lineHeight: 1.3 }}>
        <div className="acp-num" style={{ fontSize: 14.5, fontWeight: 700, letterSpacing: -0.1, whiteSpace: "nowrap", color: temDebito ? "#0f172a" : "#94a3b8" }}>{saldo ? formatBRL(c.totalAberto || 0) : fa ? (fa.valor != null ? formatBRL(fa.valor) : "Valor desconhecido") : formatBRL(0)}</div>
        <div style={{ fontSize: 12.5, marginTop: 3 }}>
          {!temDebito ? <span style={{ color: "#94a3b8" }} aria-label="Sem débito">—</span>
            : v.data ? (
              <span className="acp-num" data-tom={v.tom} style={{ color: COR_DATA[v.tom as "futuro"], fontWeight: v.tom === "futuro" ? 500 : 700 }}
                title={ROTULO_DATA[v.tom as "futuro"]}>{dataCompleta(v.data)}</span>
            ) : (
              <span className="acp-dt" tabIndex={0} aria-label="Sem data de vencimento cadastrada" style={{ color: "#94a3b8" }}>—
                <span className="acp-tip" role="tooltip">A fatura em aberto não tem<br />data de vencimento cadastrada.</span>
              </span>
            )}
        </div>
      </div>
    );
  };

  const copiarTelefone = async (id: number, tel: string) => {
    try { await navigator.clipboard.writeText(tel.replace(/\D/g, "")); setTelCopiado(id); setTimeout(() => setTelCopiado(v => (v === id ? null : v)), 1500); } catch { /* sem permissão de área de transferência */ }
  };
  const traco = <span style={{ color: "#cbd5e1" }} aria-label="Não informado">—</span>;
  const trilhaCiclo = (c: any) => (
    <span className="acp-trilha" role="group" aria-label="Ciclo de pagamento" onClick={e => e.stopPropagation()}>
      {c.ciclo.map((e: any, i: number) => (
        <Fragment key={e.m}>
          {i > 0 && <span className="acp-trilha-l" aria-hidden="true" data-ok={c.ciclo[i - 1].estado === "paga" ? "1" : "0"} />}
          <MarcaM m={e.m} estado={e.estado} f={e.fatura} trilha />
        </Fragment>
      ))}
    </span>
  );
  const textoSituacao = (s: SituacaoVenda) => (
    <span className="acp-sit2" data-situacao={s} style={{ color: COR_SIT[s].cor }}>
      <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 999, background: COR_SIT[s].cor, flex: "none" }} />{rotuloSituacao(s)}
    </span>
  );
  const seloSituacao = (s: SituacaoVenda) => (
    <span className="acp-sit" data-situacao={s} style={{ color: COR_SIT[s].cor, background: COR_SIT[s].bg, borderColor: COR_SIT[s].borda }}>
      <span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: 999, background: COR_SIT[s].cor }} />{rotuloSituacao(s)}
    </span>
  );

  const renderDoCrm = () => {
    const rotulo = (t: string) => <span style={{ fontSize: 12, fontWeight: 600, color: "#475569" }}>{t}</span>;
    const inicio = clientesTabela.length ? (paginaSegura - 1) * TAM_PAGINA + 1 : 0;
    const fim = Math.min(paginaSegura * TAM_PAGINA, clientesTabela.length);
    const paginas = (() => {
      const out: (number | "…")[] = [];
      for (let p = 1; p <= totalPaginas; p++) {
        if (p === 1 || p === totalPaginas || Math.abs(p - paginaSegura) <= 1) out.push(p);
        else if (out[out.length - 1] !== "…") out.push("…");
      }
      return out;
    })();
    const todosPagSel = clientesPagina.length > 0 && clientesPagina.every(c => clientesSel.has(c.proposta.id));
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {/* ░░ PESQUISA E FILTROS ░░ */}
        <div className="acp-card" style={{ padding: isMobile ? 12 : 14, display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <label className="acp-busca">
              <span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>Pesquisar</span>
              <Ico n="search" s={16} />
              <input className="acp-input" type="search" value={filtroBusca}
                onChange={e => { const v = e.target.value; setFiltroBusca(v); if (v) { setFiltroVenc("todos"); setClienteSel(null); } }}
                placeholder={isMobile ? "Nome, CPF, telefone, OS, Custcode" : "Nome, CPF, telefone, OS ou Custcode"} />
            </label>
            <select className="u-select" aria-label="Safra" value={filtroSafra} onChange={e => setFiltroSafra(e.target.value)}
              style={{ height: 38, width: isMobile ? "calc(50% - 4px)" : "auto", minWidth: isMobile ? 0 : 170, fontSize: 13.5, fontWeight: 500 }}>
              <option value="">Todas as safras</option>
              {opcoesSafra.map(s => <option key={s} value={s}>Safra {rotuloMesRef(s)}</option>)}
            </select>
            <select className="u-select" aria-label="Vencimento" value={valorVencimento} onChange={e => mudarVencimento(e.target.value)}
              style={{ height: 38, width: isMobile ? "calc(50% - 4px)" : "auto", minWidth: isMobile ? 0 : 190, fontSize: 13.5, fontWeight: 500 }}>
              <option value="">Todos os vencimentos</option>
              <optgroup label="Atalhos">
                <option value="j:hoje">Vencem hoje</option>
                <option value="j:vencendo_7d">Próximos 7 dias</option>
                <option value="j:vencidos">Vencidas</option>
                <option value="j:este_mes">Este mês</option>
              </optgroup>
              {vencimentosDisponiveis.listaDias.length > 0 && (
                <optgroup label="Dia do vencimento">
                  {vencimentosDisponiveis.listaDias.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </optgroup>
              )}
              {vencimentosDisponiveis.listaMeses.length > 0 && (
                <optgroup label="Mês do vencimento">
                  {vencimentosDisponiveis.listaMeses.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </optgroup>
              )}
            </select>
            <button className="acp-btn" aria-expanded={showAvancados} aria-controls="acp-avancados" onClick={() => setShowAvancados(v => !v)}>
              <Ico n="filtro" /> Filtros{qtdAvancados > 0 && <span className="acp-num" style={{ background: "#2563eb", color: "#fff", borderRadius: 999, minWidth: 18, height: 18, fontSize: 11, display: "inline-flex", alignItems: "center", justifyContent: "center", padding: "0 5px" }}>{qtdAvancados}</span>}
            </button>
            {temFiltroAtivo && (
              <button className="acp-btn" onClick={limparFiltros} style={{ color: "#b91c1c" }}><Ico n="x" s={14} /> Limpar</button>
            )}
          </div>

          {showAvancados && (
            <div id="acp-avancados" data-filtros-avancados="1" style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr 1fr" : "repeat(auto-fill, minmax(170px, 1fr))", gap: 12, padding: "12px 0 2px", borderTop: "1px solid #f1f5f9" }}>
              <label style={{ display: "grid", gap: 4 }}>{rotulo("Faturas")}
                <select className="u-select" value={filtroStatus} onChange={e => { setFiltroStatus(e.target.value); setSelecionadasFat(new Set()); }} style={{ height: 38, fontSize: 13.5 }}>
                  <option value="todas">Todas</option>
                  <option value="pagas">Com fatura paga</option>
                  <option value="atrasadas">Com fatura vencida</option>
                  <option value="pendentes">Com fatura a vencer</option>
                </select>
              </label>
              <label style={{ display: "grid", gap: 4 }}>{rotulo("Fatura em débito")}
                <select className="u-select" value={filtroMesFatura} onChange={e => { setFiltroMesFatura(e.target.value); setSelecionadasFat(new Set()); setClienteSel(null); }} style={{ height: 38, fontSize: 13.5 }}>
                  <option value="">Todas</option>
                  {Array.from({ length: 10 }, (_, i) => i + 1).map(n => <option key={n} value={String(n)}>M{n}</option>)}
                </select>
              </label>
              <label style={{ display: "grid", gap: 4 }}>{rotulo("Instalaram em")}
                <input className="acp-txt" type="month" value={mesInst} onChange={e => { setMesInst(e.target.value); setSelecionadasFat(new Set()); }} />
              </label>
              <div style={{ display: "grid", gap: 4, gridColumn: isMobile ? "1 / -1" : "span 2" }}>{rotulo("Período de instalação")}
                <IntervaloDatas de={dataInstInicio} ate={dataInstFim} ariaLabel="Período de instalação"
                  onChange={(a, b) => { setDataInstInicio(a); setDataInstFim(b); setSelecionadasFat(new Set()); }} />
              </div>
              <label style={{ display: "grid", gap: 4 }}>{rotulo("Nome")}<input className="acp-txt" value={colNome} onChange={e => setColNome(e.target.value)} placeholder="Contém…" /></label>
              <label style={{ display: "grid", gap: 4 }}>{rotulo("OS")}<input className="acp-txt" value={colOs} onChange={e => setColOs(e.target.value)} placeholder="Contém…" /></label>
              <label style={{ display: "grid", gap: 4 }}>{rotulo("Custcode")}<input className="acp-txt" value={colCust} onChange={e => setColCust(e.target.value)} placeholder="Contém…" /></label>
              <label style={{ display: "grid", gap: 4 }}>{rotulo("Fraude")}
                <select className="u-select" value={colFraude} onChange={e => setColFraude(e.target.value)} style={{ height: 38, fontSize: 13.5 }}><option value="">Todos</option><option value="sim">Com fraude</option><option value="nao">Sem fraude</option></select>
              </label>
              <label style={{ display: "grid", gap: 4 }}>{rotulo("Churn")}
                <select className="u-select" value={colChurn} onChange={e => setColChurn(e.target.value)} style={{ height: 38, fontSize: 13.5 }}><option value="">Todos</option><option value="sim">Com churn</option><option value="nao">Sem churn</option></select>
              </label>
              <label style={{ display: "grid", gap: 4 }}>{rotulo("Suporte")}
                <select className="u-select" value={colSuporte} onChange={e => setColSuporte(e.target.value)} style={{ height: 38, fontSize: 13.5 }}><option value="">Todos</option><option value="ativo">Ativo</option><option value="pendente">Pendente</option><option value="finalizado">Finalizado</option><option value="sem">Sem suporte</option></select>
              </label>
              <label style={{ display: "grid", gap: 4 }}>{rotulo("Desconto")}
                <select className="u-select" value={colDesconto} onChange={e => setColDesconto(e.target.value)} style={{ height: 38, fontSize: 13.5 }}><option value="">Todos</option><option value="ativo">Com desconto</option><option value="sem">Sem desconto</option></select>
              </label>
            </div>
          )}

          {/* atalhos de situação (regra do Dashboard) */}
          <div role="group" aria-label="Situação da venda" style={{ display: "flex", gap: 6, flexWrap: isMobile ? "nowrap" : "wrap", overflowX: isMobile ? "auto" : "visible", paddingBottom: isMobile ? 2 : 0 }}>
            {([{ k: "todas", rotulo: "Todas" }, ...SITUACOES] as { k: "todas" | SituacaoVenda; rotulo: string }[]).map(o => {
              const n = o.k === "todas" ? clientesSemSituacao.length : contagemSituacao[o.k];
              return (
                <button key={o.k} className="acp-chip" data-chip={o.k} aria-pressed={filtroSituacao === o.k} onClick={() => setFiltroSituacao(o.k)}>
                  {o.k !== "todas" && <span aria-hidden="true" className="acp-ponto" style={{ width: 8, height: 8, borderRadius: 999, background: COR_SIT[o.k].cor }} />}
                  {o.k === "vencido" ? "Inadimplentes" : o.k === "adimplente" ? "Adimplentes" : o.rotulo}
                  <span className="acp-n">{formatNum(n)}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* ░░ TABELA ░░ */}
        <div className="acp-card" data-tabela-acomp="1">
          {clientesTabela.length === 0 ? (
            <div data-vazio="1" style={{ padding: "48px 24px", textAlign: "center" }}>
              <div style={{ width: 44, height: 44, borderRadius: 12, background: "#f1f5f9", color: "#64748b", display: "inline-flex", alignItems: "center", justifyContent: "center", marginBottom: 10 }}><Ico n="search" s={20} /></div>
              <p style={{ color: "#0f172a", fontSize: 15, fontWeight: 700, margin: "0 0 4px" }}>Nenhuma venda encontrada</p>
              <p style={{ color: "#64748b", fontSize: 13, margin: "0 0 16px" }}>
                {temFiltroAtivo ? "Os filtros se somam. Revise ou limpe os filtros ativos." : "As vendas aparecem aqui quando ficam instaladas no CRM."}
              </p>
              {temFiltroAtivo && <button className="acp-btn" onClick={limparFiltros}><Ico n="x" s={14} /> Limpar filtros</button>}
            </div>
          ) : isMobile ? (
            <div data-clientes-celular="1" style={{ display: "flex", flexDirection: "column" }}>
              {podeDisparar && (
                <label style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13, color: "#334155", fontWeight: 600, padding: "12px 14px", borderBottom: "1px solid #f1f5f9" }}>
                  <input type="checkbox" checked={todosPagSel} onChange={selecionarTodosClientesPagina} style={{ width: 20, height: 20, accentColor: "#2563eb" }} />
                  Selecionar os {clientesPagina.length} desta página
                </label>
              )}
              {clientesPagina.map(c => {
                const sel = clientesSel.has(c.proposta.id);
                return (
                  <div key={c.proposta.id} data-cartao-cliente={c.proposta.id} onClick={() => setModalCliente(c.proposta.id)}
                    style={{ display: "grid", gridTemplateColumns: podeDisparar ? "28px minmax(0,1fr) 32px" : "minmax(0,1fr) 32px", gap: 10, padding: "12px 14px", borderBottom: "1px solid #f1f5f9", background: sel ? "#eff6ff" : "#fff", cursor: "pointer" }}>
                    {podeDisparar && (
                      <div onClick={e => e.stopPropagation()} style={{ paddingTop: 2 }}>
                        <input type="checkbox" checked={sel} onChange={() => toggleSelCliente(c.proposta.id)} aria-label={`Selecionar ${c.proposta.nome || "cliente"}`} style={{ width: 20, height: 20, accentColor: "#2563eb" }} />
                      </div>
                    )}
                    <div style={{ minWidth: 0, display: "grid", gridTemplateColumns: "minmax(0,1fr)", gap: 8 }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ color: "#0f172a", fontSize: 14.5, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.proposta.nome || "—"}</div>
                        <div className="acp-num" style={{ color: "#64748b", fontSize: 12.5 }}>{c.proposta.dados_customizados?.custcode || "Sem custcode"}</div>
                        <div data-linha-dados="1" className="acp-cel" style={{ color: "#64748b", fontSize: 12, marginTop: 3 }}>
                          {[formatarTelefone(c.proposta.telefone1 || c.proposta.telefone2 || c.proposta.telefone3), ufDe(c.proposta.estado), c.proposta.plano, c.safra ? `Safra ${rotuloMesRef(c.safra)}` : ""].filter(Boolean).join(" · ") || "—"}
                        </div>
                      </div>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 8 }}>
                        <div style={{ display: "grid", gap: 6 }}>
                          {trilhaCiclo(c)}
                          <div>{textoSituacao(c.situacaoVenda)}</div>
                        </div>
                        {celulaValor(c)}
                      </div>
                    </div>
                    <button className="acp-abrir" aria-label={`Abrir ${c.proposta.nome || "venda"}`} onClick={e => { e.stopPropagation(); setModalCliente(c.proposta.id); }}><Ico n="chevron" s={18} /></button>
                  </div>
                );
              })}
            </div>
          ) : (
            <table className="acp-tabela">
              <caption style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>Vendas do CRM com ciclo de pagamento e valor em aberto</caption>
              <colgroup>
                {podeDisparar && <col style={{ width: 42 }} />}
                <col style={{ width: "18.5%" }} />
                <col style={{ width: "14.5%" }} />
                <col style={{ width: "4%" }} />
                <col style={{ width: "9%" }} />
                <col style={{ width: "6.5%" }} />
                <col style={{ width: 114 }} />
                <col style={{ width: "12%" }} />
                <col style={{ width: "11.5%" }} />
                <col style={{ width: 42 }} />
              </colgroup>
              <thead>
                <tr>
                  {podeDisparar && (
                    <th style={{ textAlign: "center", borderTopLeftRadius: 12 }}>
                      <input type="checkbox" aria-label="Selecionar todos desta página" checked={todosPagSel} onChange={selecionarTodosClientesPagina} style={{ width: 16, height: 16, accentColor: "#2563eb", cursor: "pointer" }} />
                    </th>
                  )}
                  <th style={podeDisparar ? undefined : { borderTopLeftRadius: 12 }}>Cliente</th>
                  <th>Telefone</th>
                  <th>UF</th>
                  <th>Plano</th>
                  <th>Safra</th>
                  <th title="1ª, 2ª e 3ª faturas">Ciclo</th>
                  <th>Situação</th>
                  <th style={{ textAlign: "right" }} title="Valor da fatura em aberto com vencimento mais antigo" data-dica-aberto="1">Em aberto</th>
                  <th style={{ borderTopRightRadius: 12 }}><span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>Abrir</span></th>
                </tr>
              </thead>
              <tbody>
                {clientesPagina.map(c => {
                  const sel = clientesSel.has(c.proposta.id);
                  const tel = formatarTelefone(c.proposta.telefone1 || c.proposta.telefone2 || c.proposta.telefone3);
                  const plano = separarPlano(c.proposta.plano);
                  const uf = ufDe(c.proposta.estado);
                  return (
                    <tr key={c.proposta.id} className="acp-row" data-linha-cliente={c.proposta.id} data-sel={sel ? "1" : "0"} onClick={() => setModalCliente(c.proposta.id)}>
                      {podeDisparar && (
                        <td style={{ textAlign: "center" }} onClick={e => e.stopPropagation()}>
                          <input type="checkbox" checked={sel} onChange={() => toggleSelCliente(c.proposta.id)} aria-label={`Selecionar ${c.proposta.nome || "cliente"}`} style={{ width: 16, height: 16, accentColor: "#2563eb", cursor: "pointer" }} />
                        </td>
                      )}
                      <td style={{ minWidth: 0 }}>
                        <div className="acp-cel" style={{ color: "#0f172a", fontSize: 14, fontWeight: 600, letterSpacing: -0.1 }} title={c.proposta.nome || undefined}>{c.proposta.nome || "—"}</div>
                        <div className="acp-num" style={{ color: "#64748b", fontSize: 12.5, marginTop: 2 }}>{c.proposta.dados_customizados?.custcode || <span style={{ color: "#94a3b8" }}>Sem custcode</span>}</div>
                      </td>
                      <td data-col="telefone">
                        {tel ? (
                          <span className="acp-tel">
                            <span className="acp-num acp-cel" style={{ fontSize: 12.5, color: "#334155" }}>{tel}</span>
                            <button type="button" className="acp-copiar" data-ok={telCopiado === c.proposta.id ? "1" : "0"} aria-label={telCopiado === c.proposta.id ? "Telefone copiado" : `Copiar telefone ${tel}`} title={telCopiado === c.proposta.id ? "Copiado" : "Copiar telefone"}
                              onClick={e => { e.stopPropagation(); copiarTelefone(c.proposta.id, tel); }}
                              style={telCopiado === c.proposta.id ? { color: "#16a34a" } : undefined}>
                              <Ico n={telCopiado === c.proposta.id ? "check" : "copiar"} s={14} />
                            </button>
                          </span>
                        ) : traco}
                      </td>
                      <td data-col="uf" style={{ fontSize: 13, fontWeight: 600, color: "#334155" }}>{uf || traco}</td>
                      <td data-col="plano" style={{ minWidth: 0 }}>
                        {plano ? (<>
                          <div className="acp-cel" style={{ fontSize: 13, fontWeight: 600, color: "#1e293b" }} title={c.proposta.plano || undefined}>{plano.base}</div>
                          {plano.extra && <div className="acp-cel" style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>+ {plano.extra}</div>}
                        </>) : traco}
                      </td>
                      <td data-col="safra" className="acp-num" style={{ fontSize: 12.5, color: "#334155", whiteSpace: "nowrap" }}>{c.safra ? rotuloMesRef(c.safra) : traco}</td>
                      <td data-col="ciclo">{trilhaCiclo(c)}</td>
                      <td>{textoSituacao(c.situacaoVenda)}</td>
                      <td>{celulaValor(c)}</td>
                      <td style={{ textAlign: "center" }}>
                        <button className="acp-abrir" aria-label={`Abrir detalhes de ${c.proposta.nome || "venda"}`} onClick={e => { e.stopPropagation(); setModalCliente(c.proposta.id); }}><Ico n="chevron" s={18} /></button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}

          {/* rodapé: legenda + paginação */}
          {clientesTabela.length > 0 && (
            <div style={{ borderTop: "1px solid #f1f5f9", padding: "10px 14px", display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", justifyContent: "space-between" }}>
              <div data-legenda="1" style={{ display: "flex", gap: 14, flexWrap: "wrap", fontSize: 12.5, color: "#64748b", alignItems: "center" }}>
                {(["paga", "aberta", "vencida", "inexistente"] as EstadoM[]).map(k => (
                  <span key={k} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <span style={{ width: 18, height: 18, borderRadius: 999, background: TRILHA_M[k].fundo, border: `1.5px ${TRILHA_M[k].estilo || "solid"} ${TRILHA_M[k].borda}`, color: TRILHA_M[k].icone, display: "inline-flex", alignItems: "center", justifyContent: "center", boxSizing: "border-box" }}><Ico n={COR_M[k].icone} s={10} w={3} /></span>
                    {ROTULO_M[k] === "Sem fatura" ? "Não existe" : ROTULO_M[k]}
                  </span>
                ))}
              </div>

              <nav aria-label="Paginação" style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                <span className="acp-num" style={{ fontSize: 12.5, color: "#64748b", marginRight: 4 }}>{formatNum(inicio)}–{formatNum(fim)} de {formatNum(clientesTabela.length)}</span>
                <button className="acp-pg" aria-label="Página anterior" disabled={paginaSegura <= 1} onClick={() => setPagina(paginaSegura - 1)}>‹</button>
                {!isMobile && paginas.map((p, i) => p === "…"
                  ? <span key={"r" + i} style={{ color: "#94a3b8", padding: "0 2px" }}>…</span>
                  : <button key={p} className="acp-pg" aria-current={p === paginaSegura ? "page" : undefined} onClick={() => setPagina(p)}>{p}</button>)}
                {isMobile && <span className="acp-num" style={{ fontSize: 12.5, color: "#334155", fontWeight: 600 }}>{paginaSegura}/{totalPaginas}</span>}
                <button className="acp-pg" aria-label="Próxima página" disabled={paginaSegura >= totalPaginas} onClick={() => setPagina(paginaSegura + 1)}>›</button>
              </nav>
            </div>
          )}
        </div>
        {/* ░░ BARRA DE SELEÇÃO (só aparece com clientes marcados) ░░ */}
        {podeDisparar && clientesSel.size > 0 && (
          <div data-barra-selecao="1" role="region" aria-label="Clientes selecionados"
            style={{ position: "sticky", bottom: 12, zIndex: 6, background: "#1e3a8a", color: "#fff", borderRadius: 12, padding: "10px 14px", display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", boxShadow: "0 8px 20px rgba(30,58,138,.25)" }}>
            <span className="acp-num" style={{ fontSize: 13.5, fontWeight: 700 }}>{formatNum(clientesSel.size)} cliente{clientesSel.size === 1 ? "" : "s"} selecionado{clientesSel.size === 1 ? "" : "s"}</span>
            <span style={{ flex: 1 }} />
            <button className="acp-btn" onClick={() => abrirEnvioClientes(clientes.filter(c => clientesSel.has(c.proposta.id)), "cliente")} style={{ background: "#fff", color: "#1e3a8a", borderColor: "#fff" }}>
              <Ico n="enviar" s={15} /> Cobrar selecionados
            </button>
            <button className="acp-btn" onClick={() => setClientesSel(new Set())} style={{ background: "transparent", color: "#fff", borderColor: "rgba(255,255,255,.4)" }}>
              <Ico n="x" s={14} /> Limpar seleção
            </button>
          </div>
        )}

      </div>
    );
  };

  return (
    <div className="acp" ref={raizRef} style={{ padding: isMobile ? 14 : 24, background: "#f8fafc", minHeight: "100vh", display: "flex", flexDirection: "column", gap: 16 }}>
      <style>{CSS_ACOMP}</style>
      {/* CABEÇALHO */}
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: isMobile ? "flex-start" : "center", flexWrap: "wrap", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
          {!isMobile && <div aria-hidden="true" style={{ width: 40, height: 40, borderRadius: 10, background: "#eff6ff", color: "#2563eb", border: "1px solid #dbeafe", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}><Ico n="carteira" s={20} /></div>}
          <div style={{ minWidth: 0 }}>
            <h1 style={{ color: "#0f172a", fontSize: isMobile ? 18 : 21, fontWeight: 700, margin: 0, letterSpacing: -0.3 }}>Cobrança — Acompanhamento de vendas</h1>
            <p style={{ color: "#64748b", fontSize: 13, margin: "3px 0 0" }}>
              Acompanhe a situação financeira e o ciclo de pagamento dos clientes.
              {ultimaAtualizacao && <span data-ultima-atualizacao="1" style={{ color: "#94a3b8", whiteSpace: "nowrap", display: isMobile ? "block" : "inline", marginTop: isMobile ? 2 : 0 }}>{isMobile ? "" : " · "}Planilha atualizada em {ultimaAtualizacao.toLocaleDateString("pt-BR")} às {ultimaAtualizacao.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span>}
            </p>
          </div>
        </div>
        <div style={isMobile ? { display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 6, width: "100%" } : { display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button className="acp-btn" onClick={() => setShowExportModal(true)} disabled={clientes.length === 0} style={isMobile ? { padding: "0 6px", justifyContent: "center", fontSize: 12.5 } : undefined}><Ico n="download" s={15} /> {isMobile ? "Excel" : "Exportar Excel"}</button>
          <button className="acp-btn" onClick={() => router.push("/crm/cobranca/dashboard")} style={isMobile ? { padding: "0 6px", justifyContent: "center", fontSize: 12.5 } : undefined}><Ico n="grafico" s={15} /> Dashboard</button>
          <button className="acp-btn acp-btn--pri" onClick={() => router.push("/crm/cobranca/atualizacao")} style={isMobile ? { padding: "0 6px", justifyContent: "center", fontSize: 12.5 } : undefined}><Ico n="upload" s={15} /> {isMobile ? "Planilha" : "Atualizar planilha"}</button>
        </div>
      </header>

      {/* BANNER TABELAS FALTANDO */}
      {tabelasFaltando.length > 0 && (
        <div style={{
          background: "linear-gradient(135deg, #fef3c7 0%, #fde68a 100%)",
          border: "1px solid #fcd34d", borderLeft: "4px solid #f59e0b",
          borderRadius: 12, padding: "12px 16px",
          display: "flex", gap: 12, alignItems: "flex-start",
        }}>
          <span style={{ fontSize: 22 }}>⚠️</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <p style={{ color: "#92400e", fontSize: 13, margin: 0, fontWeight: 700 }}>Algumas tabelas não foram encontradas no Supabase</p>
            <p style={{ color: "#78350f", fontSize: 12, margin: "4px 0 0", lineHeight: 1.5 }}>
              {tabelasFaltando.map(t => <code key={t} style={{ background: "#fef3c7", padding: "1px 6px", borderRadius: 4, fontFamily: "monospace", fontSize: 11.5, marginRight: 4 }}>{t}</code>)}
              <br/>Rode o SQL de setup correspondente pra liberar essa funcionalidade. {tabelasFaltando.includes("faturas_status") && <b>(faturas_status guarda quais faturas foram pagas)</b>}
            </p>
          </div>
        </div>
      )}

      {/* INDICADORES (respeitam pesquisa, safra, vencimento e filtros avançados; não o atalho de situação) */}
      {aba === "do_crm" && (
        <section aria-label="Resumo" data-kpis-acomp="1" style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr 1fr" : "repeat(4, minmax(0, 1fr))", gap: isMobile ? 10 : 12 }}>
          {([
            { k: "total", rotulo: "Total de vendas", valor: loading ? "—" : formatNum(resumoAcomp.total), sub: "últimos 10 meses", dica: "Vendas instaladas nos últimos 10 meses, conforme os filtros", icone: "users", cor: "#2563eb", bg: "#eff6ff" },
            { k: "adimplente", rotulo: "Adimplentes", valor: loading ? "—" : formatNum(contagemSituacao.adimplente), sub: resumoAcomp.total ? `${(contagemSituacao.adimplente / resumoAcomp.total * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}% das vendas` : "—", dica: "Pagaram M1, M2 e M3 (regra do Dashboard)", icone: "ok", cor: "#15803d", bg: "#f0fdf4" },
            { k: "andamento", rotulo: "Em andamento", valor: loading ? "—" : formatNum(contagemSituacao.andamento), sub: resumoAcomp.total ? `${(contagemSituacao.andamento / resumoAcomp.total * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}% das vendas` : "—", dica: "Ainda não pagaram M1–M3 e não têm fatura vencida há mais de 30 dias", icone: "ciclo", cor: "#1d4ed8", bg: "#eff6ff" },
            { k: "aberto", rotulo: "Valor em aberto", valor: loading ? "—" : formatBRL(resumoAcomp.valorAberto), sub: `${formatNum(resumoAcomp.comAberto)} venda${resumoAcomp.comAberto === 1 ? "" : "s"} com saldo`, dica: "Soma do valor em aberto de cada venda (todas as faturas não pagas do ciclo, inclusive as que ainda vão vencer)", icone: "carteira", cor: "#0f172a", bg: "#f1f5f9" },
          ]).map(k => (
            <div key={k.k} className="acp-card" data-kpi={k.k} title={k.dica} style={{ padding: isMobile ? "12px 14px" : "16px 20px", display: "flex", flexDirection: "column", gap: isMobile ? 4 : 6, minWidth: 0, position: "relative", overflow: "hidden" }}>
              <span aria-hidden="true" style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 3, background: k.cor, opacity: k.k === "aberto" ? 0.35 : 0.85 }} />
              <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                <span aria-hidden="true" style={{ width: 26, height: 26, borderRadius: 7, background: k.bg, color: k.cor, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}><Ico n={k.icone} s={15} /></span>
                <span style={{ color: "#475569", fontSize: 13, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{k.rotulo}</span>
              </div>
              <div className="acp-num acp-kpi-n" style={{ color: k.k === "aberto" ? "#0f172a" : k.cor, fontSize: isMobile ? (k.k === "aberto" ? 16 : 21) : undefined, overflow: "hidden", textOverflow: "ellipsis" }}>{k.valor}</div>
              <div style={{ color: "#64748b", fontSize: 12.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: isMobile ? "normal" : "nowrap" }}>{k.sub}</div>
            </div>
          ))}
        </section>
      )}

      {/* ABAS */}
      <div role="tablist" aria-label="Áreas da cobrança" style={{ display: "flex", borderBottom: "1px solid #e2e8f0", overflowX: "auto", marginTop: -4 }}>
        {([
          { key: "do_crm", label: "Do CRM", icone: "users" },
          { key: "campanhas", label: "Campanhas", icone: "enviar" },
          { key: "atendimentos", label: "Atendimentos", icone: "info" },
        ] as { key: AbaKey; label: string; icone: string }[]).map(t => (
          <button key={t.key} role="tab" className="acp-tab" aria-selected={aba === t.key} onClick={() => setAba(t.key)}>
            <Ico n={t.icone} s={15} />{t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="acp-card" data-carregando="1" role="status" style={{ padding: 0, overflow: "hidden" }}>
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} style={{ display: "flex", gap: 16, alignItems: "center", padding: "14px 16px", borderBottom: "1px solid #f1f5f9" }}>
              <div style={{ flex: 1, display: "grid", gap: 6 }}>
                <div style={{ height: 12, width: `${40 + (i * 13) % 30}%`, background: "#eef2f7", borderRadius: 6 }} />
                <div style={{ height: 10, width: "18%", background: "#f1f5f9", borderRadius: 6 }} />
              </div>
              <div style={{ height: 24, width: 180, background: "#f1f5f9", borderRadius: 7 }} />
              <div style={{ height: 14, width: 90, background: "#f1f5f9", borderRadius: 6 }} />
            </div>
          ))}
          <span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>Carregando vendas…</span>
        </div>
      ) : (
        <>
          {/* ════════════ ABA: ATENDIMENTOS (retornos do disparo) ════════════ */}
          {aba === "atendimentos" && (
            <>
            <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "minmax(340px, 430px) minmax(0, 1fr)", gap: 14, alignItems: "start" }}>
              <div style={{ ...cardStyle, padding: 0, overflow: "hidden", position: isMobile ? "relative" : "sticky", top: 12 }}>
                <div style={{ padding: "14px 16px", borderBottom: "1px solid #eef2f7", background: "#ffffff" }}>
                  <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 10 }}>
                    <div>
                      <h2 style={{ margin: 0, color: "#1f2937", fontSize: 15, fontWeight: 800 }}>Leads que responderam</h2>
                      <p style={{ margin: "4px 0 0", color: "#6b7280", fontSize: 12 }}>
                        {respostasCob.length} retorno(s) da cobranca
                        {buscaRespCob && <> · {respostasCobFiltradas.length} filtrado(s)</>}
                      </p>
                    </div>
                    <button onClick={fetchRespostasCobranca} disabled={carregandoResp}
                      style={{ background: "#f0fdf4", color: "#16a34a", border: "1px solid #bbf7d0", borderRadius: 10, padding: "8px 11px", fontSize: 12, fontWeight: 800, cursor: carregandoResp ? "wait" : "pointer", whiteSpace: "nowrap" }}>
                      {carregandoResp ? "Buscando..." : "Atualizar"}
                    </button>
                  </div>
                  <div style={{ marginTop: 12, display: "flex", gap: 8 }}>
                    <input
                      value={buscaRespCob}
                      onChange={e => setBuscaRespCob(e.target.value)}
                      placeholder="Buscar retorno, nome, numero..."
                      style={{ ...inputStyle, height: 38, fontSize: 12 }}
                    />
                    {buscaRespCob && (
                      <button onClick={() => setBuscaRespCob("")}
                        style={{ ...btnSecundario, padding: "8px 10px", fontSize: 12, borderRadius: 9 }}>
                        Limpar
                      </button>
                    )}
                  </div>
                </div>

                {carregandoResp ? (
                  <p style={{ color: "#6b7280", fontSize: 13, textAlign: "center", padding: 24 }}>Cruzando disparos com os atendimentos...</p>
                ) : respostasCob.length === 0 ? (
                  <p style={{ color: "#9ca3af", fontSize: 13, textAlign: "center", padding: 24 }}>Nenhum retorno ainda. Quando o cliente responder, ele aparece aqui.</p>
                ) : respostasCobFiltradas.length === 0 ? (
                  <p style={{ color: "#9ca3af", fontSize: 13, textAlign: "center", padding: 24 }}>Nenhum retorno nesse filtro.</p>
                ) : (
                  <div style={{ maxHeight: isMobile ? 360 : "calc(100vh - 310px)", minHeight: 260, overflowY: "auto", padding: 10, display: "flex", flexDirection: "column", gap: 8 }}>
                    {respostasCobFiltradas.map(({ a, cli }: any) => {
                      const ativo = convAberta === a.numero;
                      const tel = soDig(a.numero || cli.telefone1 || "");
                      const quando = a.updated_at ? new Date(a.updated_at).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
                      return (
                        <div key={`${a.id || a.numero}-${a.updated_at || ""}`}
                          onClick={() => abrirRetornoCobranca(a.numero)}
                          style={{
                            border: `1px solid ${ativo ? "#86efac" : "#e5e7eb"}`,
                            borderLeft: `4px solid ${ativo ? "#16a34a" : "#22c55e"}`,
                            borderRadius: 12,
                            background: ativo ? "#f0fdf4" : "#ffffff",
                            padding: 12,
                            cursor: "pointer",
                            boxShadow: ativo ? "0 6px 16px rgba(22,163,74,0.16)" : "none",
                          }}>
                          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 10 }}>
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <p style={{ margin: 0, color: "#111827", fontSize: 13, fontWeight: 900, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{cli.nome || a.nome || tel || "Cliente"}</p>
                              <p style={{ margin: "3px 0 0", color: "#6b7280", fontSize: 11, fontFamily: "monospace" }}>{tel || "sem numero"}</p>
                            </div>
                            <span style={{ background: ativo ? "#dcfce7" : "#f8fafc", color: ativo ? "#16a34a" : "#64748b", border: `1px solid ${ativo ? "#86efac" : "#e2e8f0"}`, borderRadius: 999, padding: "3px 8px", fontSize: 10, fontWeight: 800, whiteSpace: "nowrap" }}>
                              {quando || "agora"}
                            </span>
                          </div>
                          <p style={{ margin: "8px 0 0", color: "#374151", fontSize: 12, lineHeight: 1.35, maxHeight: 34, overflow: "hidden" }}>
                            {a.mensagem || "(sem previa)"}
                          </p>
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 10 }}>
                            <span style={{ color: "#64748b", fontSize: 10.5, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {cli.plano || "Plano nao informado"} {Number(cli.valor_plano || 0) > 0 ? `· ${formatBRL(Number(cli.valor_plano || 0))}` : ""}
                            </span>
                            <button type="button" onClick={(ev) => { ev.stopPropagation(); abrirRetornoCobranca(a.numero); }}
                              style={{ background: "#16a34a", color: "#ffffff", border: "none", borderRadius: 8, padding: "6px 10px", fontSize: 11, fontWeight: 900, cursor: "pointer", whiteSpace: "nowrap" }}>
                              Atender
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div ref={chatCobRef} style={{ ...cardStyle, padding: 0, overflow: "hidden", minHeight: isMobile ? 560 : "calc(100vh - 230px)" }}>
                <div style={{ padding: "14px 18px", borderBottom: "1px solid #eef2f7", display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                  <div>
                    <h2 style={{ margin: 0, color: "#1f2937", fontSize: 15, fontWeight: 800 }}>Atendimento da cobranca</h2>
                    <p style={{ margin: "3px 0 0", color: "#6b7280", fontSize: 12 }}>Lista de retornos e conversa ficam na mesma tela.</p>
                  </div>
                  {convAberta && (
                    <span style={{ background: "#f0fdf4", color: "#16a34a", border: "1px solid #bbf7d0", borderRadius: 999, padding: "5px 10px", fontSize: 11, fontWeight: 800 }}>
                      Retorno selecionado: {soDig(convAberta)}
                    </span>
                  )}
                </div>
                <div style={{ height: isMobile ? 620 : "calc(100vh - 305px)", minHeight: 520, position: "relative", overflow: "hidden", borderRadius: 0 }}>
                  <div style={{ position: "absolute", inset: 0, overflow: "auto" }}>
                    <ChatSection moduloFiltro="cobranca" numeroAbrir={convAberta} />
                  </div>
                </div>
              </div>
            </div>
            </>
          )}

          {/* ════════════ ABA: DO CRM = acompanhamento de vendas ════════════ */}
          {aba === "do_crm" && renderDoCrm()}

          {/* ════════════ ABA: CAMPANHAS ════════════ */}
          {aba === "campanhas" && (
            <div style={{ ...cardStyle, overflow: "hidden" }}>
              <div style={{ padding: "14px 18px", borderBottom: "1px solid #e5e7eb" }}>
                <h3 style={{ color: "#1f2937", fontSize: 14, fontWeight: 700, margin: 0 }}>Campanhas de cobrança</h3>
                <p style={{ color: "#9ca3af", fontSize: 11, margin: "2px 0 0" }}>Histórico das cobranças disparadas. Atualiza em tempo real conforme o backend processa.</p>
              </div>
              {campanhas.length === 0 ? (
                <div style={{ padding: 48, textAlign: "center" }}>
                  <div style={{ fontSize: 40, marginBottom: 8 }}>📊</div>
                  <p style={{ color: "#1f2937", fontSize: 14, fontWeight: 700, margin: "0 0 6px" }}>Nenhuma campanha ainda</p>
                  <p style={{ color: "#9ca3af", fontSize: 12, margin: 0 }}>
                    Dispare uma cobrança na aba Do CRM ou Planilha que ela aparece aqui.
                  </p>
                </div>
              ) : (
                <div style={{ overflowX: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse" }}>
                    <thead>
                      <tr style={{ background: "#f9fafb" }}>
                        {["Campanha", "Modo", "Status", "Contatos", "Enviados", "Falhas", "Detalhes", "Criada"].map(h => (
                          <th key={h} style={{ padding: "10px 12px", color: "#6b7280", fontSize: 11, textAlign: "left", textTransform: "uppercase", letterSpacing: 0.5, fontWeight: 700, borderBottom: "1px solid #e5e7eb", whiteSpace: "nowrap" }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {campanhas.map((c, i) => (
                        <tr key={c.id} style={{ borderTop: "1px solid #f3f4f6", background: i % 2 === 0 ? "#ffffff" : "#fafbfc" }}>
                          <td style={{ padding: "12px", color: "#1f2937", fontSize: 13, fontWeight: 700 }}>{c.nome}</td>
                          <td style={{ padding: "12px", color: "#6b7280", fontSize: 12 }}>{c.modo === "planilha" ? "📤 Planilha" : "📅 CRM"}</td>
                          <td style={{ padding: "12px" }}>
                            <span style={{ background: c.status === "concluida" ? "#f0fdf4" : c.status === "rodando" ? "#fffbeb" : "#fef2f2", color: c.status === "concluida" ? "#16a34a" : c.status === "rodando" ? "#f59e0b" : "#dc2626", border: "1px solid", borderRadius: 8, padding: "2px 8px", fontSize: 11, fontWeight: 700 }}>
                              {c.status}
                            </span>
                          </td>
                          <td style={{ padding: "12px", color: "#2563eb", fontSize: 12, fontWeight: 700 }}>{c.total_contatos}</td>
                          <td style={{ padding: "12px", color: "#16a34a", fontSize: 12, fontWeight: 700 }}>{c.total_enviados}</td>
                          <td style={{ padding: "12px" }}>
                            {c.total_falhas > 0 ? (
                              <button
                                onClick={() => abrirDetalhesCampanha(c)}
                                style={{
                                  background: "#fef2f2",
                                  color: "#dc2626",
                                  border: "1px solid #fecaca",
                                  borderRadius: 8,
                                  padding: "4px 9px",
                                  fontSize: 12,
                                  fontWeight: 800,
                                  cursor: "pointer",
                                }}
                              >
                                {c.total_falhas}
                              </button>
                            ) : (
                              <span style={{ color: "#16a34a", fontSize: 12, fontWeight: 700 }}>0</span>
                            )}
                          </td>
                          <td style={{ padding: "12px" }}>
                            <button
                              onClick={() => abrirDetalhesCampanha(c)}
                              style={{
                                background: c.total_falhas > 0 ? "#fff7ed" : "#f8fafc",
                                color: c.total_falhas > 0 ? "#ea580c" : "#64748b",
                                border: c.total_falhas > 0 ? "1px solid #fed7aa" : "1px solid #e2e8f0",
                                borderRadius: 8,
                                padding: "5px 10px",
                                fontSize: 11,
                                fontWeight: 800,
                                cursor: "pointer",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {c.total_falhas > 0 ? "Ver erros" : "Ver envio"}
                            </button>
                          </td>
                          <td style={{ padding: "12px", color: "#9ca3af", fontSize: 11 }}>{new Date(c.created_at).toLocaleString("pt-BR")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* MODAL DETALHES DAS FALHAS DO DISPARO */}
      {campanhaDetalhes && (
        <div
          onClick={() => !carregandoDetalhesDisparo && setCampanhaDetalhes(null)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15,23,42,0.55)",
            backdropFilter: "blur(4px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1150,
            padding: 16,
          }}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{
              background: "#ffffff",
              borderRadius: 16,
              maxWidth: 980,
              width: "100%",
              maxHeight: "88vh",
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
              boxShadow: "0 20px 50px rgba(0,0,0,0.25)",
            }}
          >
            <div style={{ padding: "18px 22px", borderBottom: "1px solid #e5e7eb", background: "linear-gradient(135deg, #fff7ed 0%, #ffffff 100%)", display: "flex", justifyContent: "space-between", gap: 12, alignItems: "flex-start" }}>
              <div style={{ minWidth: 0 }}>
                <h3 style={{ color: "#1f2937", fontSize: 16, fontWeight: 800, margin: 0 }}>
                  Verificação do disparo
                </h3>
                <p style={{ color: "#6b7280", fontSize: 12, margin: "4px 0 0", lineHeight: 1.45 }}>
                  {campanhaDetalhes.nome} · {campanhaDetalhes.total_contatos} contato(s) · {campanhaDetalhes.total_enviados} enviado(s) · {campanhaDetalhes.total_falhas} falha(s)
                </p>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
                <button
                  onClick={() => abrirDetalhesCampanha(campanhaDetalhes)}
                  disabled={carregandoDetalhesDisparo}
                  style={{ ...btnSecundario, padding: "8px 12px", fontSize: 12, opacity: carregandoDetalhesDisparo ? 0.6 : 1 }}
                >
                  Atualizar
                </button>
                <button
                  onClick={copiarDetalhesDisparo}
                  disabled={!detalhesDisparo.length}
                  style={{ ...btnSecundario, padding: "8px 12px", fontSize: 12, opacity: detalhesDisparo.length ? 1 : 0.5 }}
                >
                  Copiar erros
                </button>
                <button
                  onClick={() => setCampanhaDetalhes(null)}
                  disabled={carregandoDetalhesDisparo}
                  style={{ background: "#f3f4f6", color: "#6b7280", border: "none", borderRadius: 8, padding: "8px 12px", fontSize: 12, cursor: "pointer", fontWeight: 800 }}
                >
                  Fechar
                </button>
              </div>
            </div>

            <div style={{ padding: 18, overflowY: "auto", flex: 1 }}>
              {carregandoDetalhesDisparo ? (
                <div style={{ padding: 42, textAlign: "center", color: "#6b7280", fontSize: 13, fontWeight: 700 }}>
                  Buscando detalhes das falhas...
                </div>
              ) : detalhesDisparo.length === 0 ? (
                <div style={{ padding: 34, textAlign: "center", border: "1px dashed #fed7aa", borderRadius: 12, background: "#fff7ed" }}>
                  <div style={{ fontSize: 34, marginBottom: 8 }}>⚠️</div>
                  <p style={{ color: "#9a3412", fontSize: 14, fontWeight: 800, margin: "0 0 6px" }}>Nenhum detalhe individual encontrado</p>
                  <p style={{ color: "#9a3412", fontSize: 12, margin: 0, lineHeight: 1.5 }}>
                    {erroDetalhesDisparo || "O disparo não retornou falhas detalhadas."}
                  </p>
                </div>
              ) : (
                <div style={{ overflowX: "auto", border: "1px solid #e5e7eb", borderRadius: 12 }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 780 }}>
                    <thead>
                      <tr style={{ background: "#f9fafb" }}>
                        {["Cliente", "Número", "Status", "Erro encontrado", "Data", "Fonte"].map(h => (
                          <th key={h} style={{ padding: "10px 12px", color: "#6b7280", fontSize: 11, textAlign: "left", textTransform: "uppercase", letterSpacing: 0.4, fontWeight: 800, borderBottom: "1px solid #e5e7eb", whiteSpace: "nowrap" }}>
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {detalhesDisparo.map((d, i) => (
                        <tr key={d.id} style={{ background: i % 2 === 0 ? "#ffffff" : "#fafbfc", borderTop: "1px solid #f3f4f6" }}>
                          <td style={{ padding: "10px 12px", color: "#1f2937", fontSize: 12, fontWeight: 800, maxWidth: 220, whiteSpace: "normal" }}>{d.nome}</td>
                          <td style={{ padding: "10px 12px", color: "#334155", fontSize: 12, fontFamily: "monospace", whiteSpace: "nowrap" }}>{d.numero}</td>
                          <td style={{ padding: "10px 12px" }}>
                            <span style={{ background: "#fef2f2", color: "#dc2626", border: "1px solid #fecaca", borderRadius: 999, padding: "3px 8px", fontSize: 10, fontWeight: 800, textTransform: "uppercase" }}>
                              {d.status}
                            </span>
                          </td>
                          <td style={{ padding: "10px 12px", color: "#991b1b", fontSize: 12, lineHeight: 1.45, minWidth: 260, whiteSpace: "pre-wrap" }}>{d.erro}</td>
                          <td style={{ padding: "10px 12px", color: "#64748b", fontSize: 11, whiteSpace: "nowrap" }}>
                            {d.enviado_em ? new Date(d.enviado_em).toLocaleString("pt-BR") : "—"}
                          </td>
                          <td style={{ padding: "10px 12px", color: "#94a3b8", fontSize: 10, whiteSpace: "nowrap" }}>{d.fonte}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE ENVIO */}
      {showEnvio && (
        <div onClick={() => !envioEnviando && setShowEnvio(false)} style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.55)", backdropFilter: "blur(4px)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1100, padding: 16 }}>
          <div onClick={e => e.stopPropagation()} style={{ background: "#ffffff", borderRadius: 16, maxWidth: 720, width: "100%", maxHeight: "90vh", display: "flex", flexDirection: "column", overflow: "hidden", boxShadow: "0 20px 50px rgba(0,0,0,0.25)" }}>
            <div style={{ padding: "18px 22px", borderBottom: "1px solid #e5e7eb", background: "linear-gradient(135deg, #eff6ff 0%, #ffffff 100%)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <h3 style={{ color: "#1f2937", fontSize: 16, fontWeight: 800, margin: 0 }}>📤 Disparar cobrança</h3>
                <p style={{ color: "#6b7280", fontSize: 12, margin: "2px 0 0" }}>{envioContatos.length} contato(s) · fonte: {envioFonte === "crm" ? "📅 CRM" : "📤 Planilha"}</p>
              </div>
              <button onClick={() => setShowEnvio(false)} disabled={envioEnviando} style={{ background: "#f3f4f6", color: "#6b7280", border: "none", borderRadius: 8, padding: "6px 12px", fontSize: 12, cursor: "pointer", fontWeight: 700 }}>✕</button>
            </div>

            <div style={{ padding: 22, overflowY: "auto", flex: 1, display: "flex", flexDirection: "column", gap: 14 }}>
              <div>
                <label style={labelStyle}>Nome da campanha</label>
                <input value={envioNomeCampanha} onChange={e => setEnvioNomeCampanha(e.target.value)} style={inputStyle} placeholder="Ex: Cobrança Janeiro" />
              </div>

              {/* 🆕 MODO DE DISPARO — escolha na hora (só quando veio de seleção de clientes) */}
              {envioModoTrocavel && (
                <div>
                  <label style={labelStyle}>Como disparar</label>
                  <div style={{ display: "flex", gap: 8 }}>
                    {([
                      { v: "cliente", l: "👤 1 mensagem por cliente", sub: "resumo das faturas em aberto" },
                      { v: "fatura",  l: "📄 1 mensagem por fatura", sub: "uma msg para cada fatura em aberto" },
                    ] as { v: "cliente" | "fatura"; l: string; sub: string }[]).map(o => (
                      <button key={o.v} onClick={() => { setEnvioModo(o.v); setEnvioContatos(montarContatosClientes(envioOrigemClientes, o.v)); }}
                        style={{ flex: 1, padding: "10px 12px", borderRadius: 10, textAlign: "left", border: envioModo === o.v ? "2px solid #2563eb" : "1px solid #e5e7eb", background: envioModo === o.v ? "#eff6ff" : "#ffffff", color: envioModo === o.v ? "#2563eb" : "#6b7280", cursor: "pointer" }}>
                        <div style={{ fontSize: 12.5, fontWeight: 700 }}>{o.l}</div>
                        <div style={{ fontSize: 10.5, color: "#9ca3af", marginTop: 2 }}>{o.sub}</div>
                      </button>
                    ))}
                  </div>
                  <p style={{ color: "#9ca3af", fontSize: 11, margin: "6px 0 0" }}>
                    💡 No modo por cliente use <code>{"{{qtd_faturas}}"}</code> e <code>{"{{total_aberto}}"}</code> na mensagem.
                  </p>
                </div>
              )}

              <div>
                <label style={labelStyle}>Tipo de envio</label>
                <div style={{ display: "flex", gap: 8 }}>
                  {([
                    { v: "webjs", l: "📱 WhatsApp comum (texto livre)" },
                    { v: "waba",  l: "📨 WABA (template aprovado)" },
                  ] as { v: "webjs" | "waba"; l: string }[]).map(o => (
                    <button key={o.v} onClick={() => setEnvioTipo(o.v)}
                      style={{ flex: 1, padding: "10px 12px", borderRadius: 10, border: envioTipo === o.v ? "2px solid #2563eb" : "1px solid #e5e7eb", background: envioTipo === o.v ? "#eff6ff" : "#ffffff", color: envioTipo === o.v ? "#2563eb" : "#6b7280", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>
                      {o.l}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label style={labelStyle}>Canal WhatsApp</label>
                <select className="u-select" value={envioCanalId ?? ""} onChange={e => setEnvioCanalId(e.target.value ? parseInt(e.target.value) : null)} style={inputStyle}>
                  <option value="">Selecione um canal...</option>
                  {canais.filter(c => envioTipo === "waba" ? c.tipo === "waba" : c.tipo !== "waba").map(c => (
                    <option key={c.id} value={c.id}>{c.nome} ({c.tipo})</option>
                  ))}
                </select>
                {canais.length === 0 && (
                  <p style={{ color: "#f59e0b", fontSize: 11, margin: "4px 0 0" }}>⚠️ Nenhum canal cadastrado. Configure em Chatbot → Conexões.</p>
                )}
              </div>

              {envioTipo === "webjs" && (
                <>
                  <div>
                    <label style={labelStyle}>Mensagem (use {`{{nome}}, {{valor}}, {{vencimento}}, {{plano}}`})</label>
                    <textarea value={envioMensagem} onChange={e => setEnvioMensagem(e.target.value)} rows={6} style={{ ...inputStyle, resize: "vertical", fontFamily: "inherit" }} />
                  </div>
                  {envioContatos.length > 0 && (
                    <div style={{ background: "#f0fdf4", border: "1px solid #bbf7d0", borderRadius: 10, padding: 12 }}>
                      <p style={{ color: "#14532d", fontSize: 11, fontWeight: 700, margin: "0 0 6px", textTransform: "uppercase", letterSpacing: 0.4 }}>👁️ Preview (1º contato: {envioContatos[0].nome})</p>
                      <p style={{ color: "#374151", fontSize: 13, margin: 0, whiteSpace: "pre-wrap", lineHeight: 1.5 }}>{previewMensagem}</p>
                    </div>
                  )}
                </>
              )}

              {envioTipo === "waba" && (
                <div>
                  <label style={labelStyle}>Template aprovado</label>
                  <select className="u-select" value={envioTemplateId ?? ""} onChange={e => setEnvioTemplateId(e.target.value ? parseInt(e.target.value) : null)} style={inputStyle}>
                    <option value="">Selecione um template...</option>
                    {templates.filter(t => !envioCanalId || t.canal_id === envioCanalId).map(t => (
                      <option key={t.id} value={t.id}>{t.nome_amigavel || t.meta_template_name} ({t.idioma})</option>
                    ))}
                  </select>
                  {templates.length === 0 && (
                    <p style={{ color: "#f59e0b", fontSize: 11, margin: "4px 0 0" }}>⚠️ Nenhum template aprovado. Crie em Chatbot → Templates.</p>
                  )}
                </div>
              )}

              <div>
                <label style={labelStyle}>Delay entre envios (segundos)</label>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  <input type="number" min={envioTipo === "webjs" ? 45 : 1} max={300} value={envioDelayMin} onChange={e => setEnvioDelayMin(parseInt(e.target.value) || (envioTipo === "webjs" ? 45 : 1))} style={inputStyle} placeholder="Mínimo" />
                  <input type="number" min={envioTipo === "webjs" ? 45 : 1} max={300} value={envioDelayMax} onChange={e => setEnvioDelayMax(parseInt(e.target.value) || (envioTipo === "webjs" ? 120 : 60))} style={inputStyle} placeholder="Máximo" />
                </div>
                <p style={{ color: "#9ca3af", fontSize: 10, margin: "4px 0 0" }}>💡 Recomendo 30-60s pra WebJS evitar ban. WABA pode ser mais rápido (1-3s).</p>
              </div>
            </div>

            <div style={{ padding: "14px 22px", borderTop: "1px solid #e5e7eb", background: "#fafbfc", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <span style={{ color: "#6b7280", fontSize: 12 }}>Vão ser enviadas {envioContatos.length} mensagens.</span>
              <div style={{ display: "flex", gap: 8 }}>
                <button onClick={() => setShowEnvio(false)} disabled={envioEnviando} style={btnSecundario}>Cancelar</button>
                <button onClick={dispararCobranca} disabled={envioEnviando} style={{ ...btnPrimario, opacity: envioEnviando ? 0.7 : 1, cursor: envioEnviando ? "wait" : "pointer" }}>
                  {envioEnviando ? "⏳ Enviando..." : "🚀 Disparar agora"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: MUDAR STATUS DA FATURA */}
      {showStatus && (() => {
        const f = showStatus;
        const meta = STATUS_META[novoStatus];
        const mostraDataPag = meta?.recebido;
        const mostraValor = meta?.recebido;
        const mostraForma = meta?.recebido;
        const mostraPromessa = novoStatus === "promessa";
        return (
          <div onClick={() => setShowStatus(null)} style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.55)", backdropFilter: "blur(4px)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1100, padding: 16 }}>
            <div onClick={e => e.stopPropagation()} style={{ background: "#ffffff", borderRadius: 16, maxWidth: 560, width: "100%", maxHeight: "90vh", display: "flex", flexDirection: "column", overflow: "hidden", boxShadow: "0 20px 50px rgba(0,0,0,0.25)" }}>
              <div style={{ padding: "18px 22px", borderBottom: "1px solid #e5e7eb", background: `linear-gradient(135deg, ${meta.bg} 0%, #ffffff 100%)` }}>
                <h3 style={{ color: meta.color, fontSize: 16, fontWeight: 800, margin: 0 }}>{meta.icone} Mudar status da fatura</h3>
                <p style={{ color: "#6b7280", fontSize: 12, margin: "4px 0 0" }}>
                  {f.proposta.nome} · {formatMesExtenso(f.numero_referencia)} · {formatBRL(f.valor)} · venceu {formatData(f.data_vencimento)}
                </p>
              </div>
              <div style={{ padding: 22, display: "flex", flexDirection: "column", gap: 12, overflowY: "auto", flex: 1 }}>
                <div>
                  <label style={labelStyle}>Qual o status dessa fatura?</label>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))", gap: 6 }}>
                    {(["paga", "atrasada", "pendente", "negociacao"] as StatusFatura[])
                      .map(s => {
                        const m = STATUS_META[s];
                        const at = novoStatus === s;
                        return (
                          <button key={s} type="button" onClick={() => setNovoStatus(s)}
                            style={{
                              background: at ? m.bg : "#ffffff",
                              border: at ? `2px solid ${m.color}` : "1px solid #e5e7eb",
                              borderRadius: 10, padding: "8px 10px", textAlign: "left",
                              cursor: "pointer", fontWeight: at ? 700 : 600,
                              color: at ? m.color : "#374151", fontSize: 12,
                              transition: "all 0.15s",
                            }}
                            title={m.descricao}>
                            <div>{m.icone} {m.label}</div>
                            <div style={{ fontSize: 10, fontWeight: 500, color: at ? m.color : "#9ca3af", marginTop: 2 }}>{m.descricao}</div>
                          </button>
                        );
                      })}
                  </div>
                </div>

                {mostraDataPag && (
                  <div>
                    <label style={labelStyle}>Data do pagamento</label>
                    <input type="date" value={statusData} onChange={e => setStatusData(e.target.value)} style={inputStyle} />
                  </div>
                )}
                {(mostraValor || mostraForma) && (
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                    {mostraValor && (
                      <div>
                        <label style={labelStyle}>
                          {novoStatus === "paga_parcial" ? "Valor pago (parcial) *" : "Valor pago"}
                        </label>
                        <input type="text" value={statusValor} onChange={e => setStatusValor(e.target.value)} placeholder="0,00" style={inputStyle} />
                      </div>
                    )}
                    {mostraForma && (
                      <div>
                        <label style={labelStyle}>Forma de pagamento</label>
                        <select className="u-select" value={statusForma} onChange={e => setStatusForma(e.target.value)} style={inputStyle}>
                          <option value="">—</option>
                          <option value="PIX">PIX</option>
                          <option value="Boleto">Boleto</option>
                          <option value="Cartão de Crédito">Cartão de Crédito</option>
                          <option value="Cartão de Débito">Cartão de Débito</option>
                          <option value="Transferência">Transferência</option>
                          <option value="Dinheiro">Dinheiro</option>
                        </select>
                      </div>
                    )}
                  </div>
                )}
                {mostraPromessa && (
                  <div>
                    <label style={labelStyle}>Data prometida pelo cliente *</label>
                    <input type="date" value={statusPromessa} onChange={e => setStatusPromessa(e.target.value)} style={inputStyle} />
                    <p style={{ color: "#9ca3af", fontSize: 10, margin: "4px 0 0" }}>💡 Se passar dessa data sem pagar, a fatura volta a aparecer como atrasada.</p>
                  </div>
                )}
                <div>
                  <label style={labelStyle}>Observações (opcional)</label>
                  <textarea value={statusObs} onChange={e => setStatusObs(e.target.value)} rows={2} style={{ ...inputStyle, resize: "vertical", fontFamily: "inherit" }}
                    placeholder={
                      novoStatus === "negociacao"  ? "Ex: pediu pra renegociar valor pra R$ 80" :
                      novoStatus === "acordo"      ? "Ex: parcelado em 3x" :
                      novoStatus === "paga_parcial" ? "Ex: pagou metade, restante pra próxima semana" :
                      novoStatus === "nao_pagara"  ? "Ex: cliente disse que vai cancelar" :
                      novoStatus === "cancelada"   ? "Ex: cortesia / erro de cobrança" :
                      novoStatus === "juridico"    ? "Ex: enviado pro dr. Fulano" :
                      "Notas internas sobre essa fatura"
                    } />
                </div>
              </div>
              <div style={{ padding: "14px 22px", borderTop: "1px solid #e5e7eb", background: "#fafbfc", display: "flex", justifyContent: "flex-end", gap: 8 }}>
                <button onClick={() => setShowStatus(null)} style={btnSecundario}>Cancelar</button>
                <button onClick={confirmarStatus}
                  style={{ background: `linear-gradient(135deg, ${meta.color} 0%, ${meta.color}dd 100%)`, color: "#ffffff", border: "none", borderRadius: 10, padding: "10px 22px", fontSize: 13, cursor: "pointer", fontWeight: 700, boxShadow: `0 4px 12px ${meta.color}40` }}>
                  {meta.icone} Confirmar como {meta.label}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* MODAL - EXPORTAR EXCEL */}
      {showExportModal && (
        <div
          onClick={() => !exportandoExcel && setShowExportModal(false)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15, 23, 42, 0.45)",
            zIndex: 1150,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 20,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "min(780px, 96vw)",
              maxHeight: "92vh",
              overflow: "auto",
              background: "#fff",
              borderRadius: 18,
              boxShadow: "0 22px 70px rgba(15, 23, 42, 0.28)",
              border: "1px solid #dbeafe",
            }}
          >
            <div style={{ padding: "22px 24px 16px", borderBottom: "1px solid #e5e7eb", display: "flex", justifyContent: "space-between", gap: 16 }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 22, fontWeight: 900, color: "#0f172a" }}>Exportar Excel</h3>
                <p style={{ margin: "6px 0 0", color: "#64748b", fontSize: 13, fontWeight: 600 }}>
                  Marque exatamente o que deseja exportar: dados, datas, abas e campos.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowExportModal(false)}
                disabled={exportandoExcel}
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 12,
                  border: "1px solid #e5e7eb",
                  background: "#fff",
                  cursor: exportandoExcel ? "not-allowed" : "pointer",
                  fontWeight: 900,
                  color: "#64748b",
                }}
              >
                X
              </button>
            </div>

            <div style={{ padding: 24, display: "grid", gap: 22 }}>
              <div>
                <label style={{ display: "block", marginBottom: 10, color: "#334155", fontWeight: 900, fontSize: 13 }}>
                  Escopo da exportação
                </label>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 10 }}>
                  {([
                    ["filtros", "Tela atual"],
                    ["geral", "Geral"],
                    ["mes", "Mês de instalação"],
                    ["periodo", "Período específico"],
                  ] as [typeof exportEscopo, string][]).map(([valor, label]) => (
                    <button
                      key={valor}
                      type="button"
                      onClick={() => setExportEscopo(valor)}
                      style={{
                        padding: "12px 14px",
                        borderRadius: 14,
                        border: exportEscopo === valor ? "2px solid #2563eb" : "1px solid #dbeafe",
                        background: exportEscopo === valor ? "#eff6ff" : "#fff",
                        color: exportEscopo === valor ? "#1d4ed8" : "#334155",
                        cursor: "pointer",
                        fontWeight: 900,
                        textAlign: "left",
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {exportEscopo === "mes" && (
                <div style={{ display: "grid", gap: 8 }}>
                  <label style={{ color: "#334155", fontWeight: 900, fontSize: 13 }}>Mês de instalação</label>
                  <input
                    type="month"
                    value={exportMesInst}
                    onChange={(e) => setExportMesInst(e.target.value)}
                    // 16/11/2026: "inputBase" não existia (a tela quebrava ao escolher "Mês de instalação")
                    style={{ width: "100%", maxWidth: 240, boxSizing: "border-box", border: "1px solid #cbd5e1", borderRadius: 10, padding: "10px 12px", fontSize: 14, fontFamily: "inherit", color: "#0f172a", background: "#fff" }}
                  />
                </div>
              )}

              {exportEscopo === "periodo" && (
                <div style={{ display: "grid", gap: 8 }}>
                  <label style={{ color: "#334155", fontWeight: 900, fontSize: 13 }}>Período</label>
                  <IntervaloDatas de={exportDataInicio} ate={exportDataFim} larguraTotal ariaLabel="Período da exportação"
                    onChange={(a, b) => { setExportDataInicio(a); setExportDataFim(b); }} />
                </div>
              )}

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: 18 }}>
                <div style={{ border: "1px solid #e5e7eb", borderRadius: 16, padding: 16 }}>
                  <strong style={{ display: "block", color: "#0f172a", marginBottom: 12 }}>Abas do arquivo</strong>
                  {([
                    ["clientes", "Clientes"],
                    ["faturas", "Faturas"],
                    ["tabulacao", "Tabulação por mês"],
                    ["filtros", "Resumo dos filtros"],
                  ] as [keyof typeof exportAbas, string][]).map(([campo, label]) => (
                    <label key={campo} style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10, color: "#334155", fontWeight: 800 }}>
                      <input
                        type="checkbox"
                        checked={exportAbas[campo]}
                        onChange={(e) => setExportAbas((prev) => ({ ...prev, [campo]: e.target.checked }))}
                      />
                      {label}
                    </label>
                  ))}
                </div>

                <div style={{ border: "1px solid #e5e7eb", borderRadius: 16, padding: 16 }}>
                  <strong style={{ display: "block", color: "#0f172a", marginBottom: 12 }}>Campos</strong>
                  {([
                    ["cliente", "Dados do cliente"],
                    ["cobranca", "Cobrança e faturas"],
                    ["fpd", "Instalação / FPD"],
                  ] as [keyof typeof exportCampos, string][]).map(([campo, label]) => (
                    <label key={campo} style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10, color: "#334155", fontWeight: 800 }}>
                      <input
                        type="checkbox"
                        checked={exportCampos[campo]}
                        onChange={(e) => setExportCampos((prev) => ({ ...prev, [campo]: e.target.checked }))}
                      />
                      {label}
                    </label>
                  ))}
                </div>
              </div>

              <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 16, padding: 14, color: "#475569", fontSize: 13, fontWeight: 700 }}>
                Clientes encontrados para esta exportação:{" "}
                <span style={{ color: "#2563eb", fontWeight: 900 }}>{clientesParaExportar().length.toLocaleString("pt-BR")}</span>
              </div>
            </div>

            <div style={{ padding: "16px 24px 22px", borderTop: "1px solid #e5e7eb", display: "flex", justifyContent: "flex-end", gap: 10, flexWrap: "wrap" }}>
              <button type="button" onClick={() => setShowExportModal(false)} disabled={exportandoExcel} style={btnSecundario}>
                Cancelar
              </button>
              <button type="button" onClick={exportarExcel} disabled={exportandoExcel} style={{ ...btnPrimario, opacity: exportandoExcel ? 0.65 : 1 }}>
                {exportandoExcel ? "Gerando..." : "Gerar Excel"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE FEEDBACK */}
      {feedback && (() => {
        const cores = {
          erro:    { bg: "#fef2f2", border: "#fecaca", iconBg: "#fee2e2", icon: "#dc2626", titulo: "#991b1b", botao: "#dc2626", emoji: "⚠️" },
          aviso:   { bg: "#fffbeb", border: "#fde68a", iconBg: "#fef3c7", icon: "#d97706", titulo: "#92400e", botao: "#d97706", emoji: "🛡️" },
          sucesso: { bg: "#f0fdf4", border: "#bbf7d0", iconBg: "#dcfce7", icon: "#16a34a", titulo: "#14532d", botao: "#16a34a", emoji: "✅" },
          info:    { bg: "#eff6ff", border: "#bfdbfe", iconBg: "#dbeafe", icon: "#2563eb", titulo: "#1e3a8a", botao: "#2563eb", emoji: "ℹ️" },
        }[feedback.tipo];
        const ehConfirm = !!feedback.onConfirmar;
        return (
          <div onClick={() => !ehConfirm && setFeedback(null)} style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.55)", backdropFilter: "blur(4px)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1200, padding: 16 }}>
            <div onClick={e => e.stopPropagation()} style={{ background: "#ffffff", borderRadius: 16, maxWidth: 520, width: "100%", maxHeight: "85vh", display: "flex", flexDirection: "column", overflow: "hidden", boxShadow: "0 20px 50px rgba(0,0,0,0.25)" }}>
              <div style={{ background: cores.bg, borderBottom: `1px solid ${cores.border}`, padding: "22px 24px", display: "flex", gap: 14, alignItems: "flex-start" }}>
                <div style={{ width: 48, height: 48, borderRadius: 14, background: cores.iconBg, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 24, flexShrink: 0 }}>{cores.emoji}</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <h3 style={{ color: cores.titulo, fontSize: 16, fontWeight: 800, margin: "2px 0 6px" }}>{feedback.titulo}</h3>
                  <p style={{ color: "#374151", fontSize: 13, margin: 0, lineHeight: 1.55 }}>{feedback.mensagem}</p>
                </div>
              </div>
              {feedback.detalhes && feedback.detalhes.length > 0 && (
                <div style={{ padding: "16px 24px", overflowY: "auto", flex: 1, borderBottom: "1px solid #f3f4f6" }}>
                  <p style={{ color: "#6b7280", fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, margin: "0 0 10px" }}>Detalhes</p>
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {feedback.detalhes.map((d, i) => (
                      <div key={i} style={{ background: "#f9fafb", border: "1px solid #e5e7eb", borderRadius: 8, padding: "8px 12px", fontSize: 12, color: "#374151" }}>{d}</div>
                    ))}
                  </div>
                </div>
              )}
              <div style={{ padding: "14px 24px", background: "#fafbfc", display: "flex", justifyContent: "flex-end", gap: 8 }}>
                {ehConfirm && (
                  <button onClick={() => setFeedback(null)} style={btnSecundario}>Cancelar</button>
                )}
                <button onClick={() => { if (feedback.onConfirmar) feedback.onConfirmar(); else setFeedback(null); }}
                  style={{ background: cores.botao, color: "#ffffff", border: "none", borderRadius: 10, padding: "10px 22px", fontSize: 13, cursor: "pointer", fontWeight: 700, boxShadow: `0 4px 12px ${cores.botao}40` }}>
                  {ehConfirm ? (feedback.confirmarLabel || "Continuar") : "Entendi"}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* 10/12/2026 — PAINEL LATERAL: detalhes da venda (substitui o modal central de faturas) */}
      {modalCliente != null && (() => {
        const c = clientes.find(x => x.proposta.id === modalCliente);
        if (!c) return null;
        const iv = infoVenda.get(c.proposta.id);
        const hojeCc = new Date(); hojeCc.setHours(0, 0, 0, 0);
        // ⚠️ Central do cliente: o ciclo operacional é só M1–M3. M4–M10 continuam no banco e no resto do sistema.
        const todasCli: Fatura[] = [...(iv?.todas || c.faturas)];
        const doCiclo = (f: Fatura) => f.numero_fatura != null && f.numero_fatura >= 1 && f.numero_fatura <= CICLO_COBRANCA;
        const faturasCiclo: Fatura[] = todasCli.filter(doCiclo).sort((a, b) => (a.numero_fatura ?? 0) - (b.numero_fatura ?? 0));
        const etapas: { m: number; estado: EstadoM; fatura: Fatura | null }[] = Array.from({ length: CICLO_COBRANCA }, (_, i) => {
          const e = (c.ciclo || []).find((x: any) => x.m === i + 1);
          return e ? { m: e.m, estado: e.estado, fatura: e.fatura } : { m: i + 1, estado: "inexistente" as EstadoM, fatura: null };
        });
        const corCod = (cod: string | null | undefined): string => {
          const k = String(cod || "").replace(/\D/g, "").padStart(2, "0");
          return ({ "01": "Pagou no prazo", "02": "Pagou até 30 dias", "03": "Pagou até 60 dias", "04": "Pagou após 60 dias", "05": "Não pagou" } as Record<string, string>)[k] || "";
        };
        const precoce = faturasCiclo.some((f: Fatura) => f.codigo_status === "03" || f.codigo_status === "04");
        const sup = c.suporte || suporteDaProposta(c.proposta);
        const desc = c.desconto || descontoDaProposta(c.proposta);
        const chamados = chamadosSuportePorProposta.get(c.proposta.id) || [];
        const negociacoes = Array.from(statusMap.values())
          .filter(r => r.proposta_id === c.proposta.id && (STATUS_NEGOCIACAO.has(r.status) || !!r.promessa_data || (!!r.observacoes && !!r.atualizado_por)))
          .sort((a, b) => String(b.updated_at || "").localeCompare(String(a.updated_at || "")));
        const fechar = () => { setMenuFat(null); setModalCliente(null); };
        const telefones = [c.proposta.telefone1, c.proposta.telefone2, c.proposta.telefone3].map(t => formatarTelefone(t)).filter(Boolean) as string[];
        const uf = ufDe(c.proposta.estado);
        const copiar = async (chave: string, texto: string) => {
          try { await navigator.clipboard.writeText(texto); setCopiadoCc(chave); setTimeout(() => setCopiadoCc(v => (v === chave ? null : v)), 1500); } catch { /* sem área de transferência */ }
        };
        const botaoCopiar = (chave: string, texto: string, rotulo: string) => (
          <button type="button" className="cc-copiar" data-ok={copiadoCc === chave ? "1" : "0"} data-tip={copiadoCc === chave ? "Copiado!" : `Copiar ${rotulo}`} onClick={() => copiar(chave, texto)}
            aria-label={copiadoCc === chave ? `${rotulo} copiado` : `Copiar ${rotulo}`}>
            <Ico n={copiadoCc === chave ? "check" : "copiar"} s={13} />
          </button>
        );
        // resumo da cobrança — só M1–M3, mesmo grupo de status "em aberto" da coluna (pendente, atrasada, promessa)
        const prioritaria = faturaEmAbertoMaisAntiga(faturasCiclo, hojeCc);
        const abertasCiclo = faturasCiclo.filter(f => STATUS_ABERTOS.has(f.status_visual));
        const totalCiclo = abertasCiclo.reduce((s2, f) => s2 + (Number(f.valor) || 0), 0);
        const pagasCiclo = etapas.filter(e => e.estado === "paga").length;
        // seleção: só faturas M1–M3 deste cliente
        const chavesCiclo = new Set(faturasCiclo.map(chaveSelecao));
        const selCli = faturasCiclo.filter(f => selecionadasFat.has(chaveSelecao(f)));
        const valorSel = selCli.reduce((s2, f) => s2 + (Number(f.valor) || 0), 0);
        const limparSelCli = () => setSelecionadasFat(prev => { const n = new Set(prev); chavesCiclo.forEach(k => n.delete(k)); return n; });
        const clienteCiclo = { ...c, faturas: (c.faturas as Fatura[]).filter(doCiclo) };
        const diasAte = (d: Date) => Math.round((new Date(d).setHours(0, 0, 0, 0) - hojeCc.getTime()) / 86400000);

        const TOM: Record<string, { cor: string; fundo: string; borda: string; barra: string }> = {
          paga:     { cor: "#15803d", fundo: "#f0fdf4", borda: "#dcfce7", barra: "#22c55e" },
          vencida:  { cor: "#b91c1c", fundo: "#fef2f2", borda: "#fde2e2", barra: "#ef4444" },
          aberta:   { cor: "#b45309", fundo: "#fffbeb", borda: "#fdf0c8", barra: "#f59e0b" },
          neutro:   { cor: "#475569", fundo: "#f8fafc", borda: "#e2e8f0", barra: "#cbd5e1" },
        };
        const descreverEtapa = (e: { m: number; estado: EstadoM; fatura: Fatura | null }) => {
          const f = e.fatura;
          if (!f) return { tom: TOM.neutro, rotulo: "Não gerada", detalhe: "Fatura ainda não existe" };
          const sv = f.status_visual;
          const basico = sv === "pendente" || sv === "atrasada" || sv === "paga";
          const rotuloStatus = STATUS_META[sv]?.label || sv;
          if (sv === "cancelada") return { tom: TOM.neutro, rotulo: "Cancelada", detalhe: "" };
          if (e.estado === "paga") return { tom: TOM.paga, rotulo: sv === "paga_atraso" ? "Paga com atraso" : "Paga", detalhe: f.data_pagamento ? `Paga em ${dataCompleta(new Date(String(f.data_pagamento).slice(0, 10) + "T00:00:00"))}` : "Pagamento confirmado" };
          const promessa = statusMap.get(`${f.proposta.id}_${f.numero_referencia}`)?.promessa_data;
          const extra = sv === "promessa" && promessa ? `Promessa para ${formatData(promessa)}` : "";
          if (e.estado === "vencida") return { tom: TOM.vencida, rotulo: basico ? "Vencida" : rotuloStatus, detalhe: [`${f.dias_atraso} dia${f.dias_atraso === 1 ? "" : "s"} de atraso`, extra].filter(Boolean).join(" · ") };
          const d = diasAte(f.data_vencimento);
          return { tom: TOM.aberta, rotulo: basico ? (d === 0 ? "Vence hoje" : "A vencer") : rotuloStatus, detalhe: [d === 0 ? "Vencimento hoje" : d > 0 ? `Vence em ${d} dia${d === 1 ? "" : "s"}` : "", extra].filter(Boolean).join(" · ") };
        };

        const cartao = (e: { m: number; estado: EstadoM; fatura: Fatura | null }) => {
          const f = e.fatura;
          const info = descreverEtapa(e);
          const k = f ? chaveSelecao(f) : `sem_${e.m}`;
          const sel = !!f && selecionadasFat.has(k);
          const podePagar = !!f && (STATUS_META[f.status]?.pendencia !== false || f.status === "pendente");
          const menuAberto = menuFat === k;
          const prior = !!f && !!prioritaria?.fatura && chaveSelecao(prioritaria.fatura) === k;
          return (
            <article key={e.m} className="cc-fat" data-fatura={e.m} data-estado={e.estado} data-sel={sel ? "1" : "0"} data-prioritaria={prior ? "1" : undefined}
              aria-label={`Fatura M${e.m}: ${info.rotulo}${prior ? " · fatura prioritária" : ""}`}>
              <header className="cc-fat-top">
                <div className="cc-fat-id">
                  <span className="cc-fat-m">M{e.m}</span>
                  {prior && <span className="cc-prior" title="Fatura em aberto com vencimento mais antigo — cobrar primeiro"><Ico n="bandeira" s={12} w={2.4} />Fatura prioritária</span>}
                </div>
                <span className="cc-status" data-status={f?.status_visual || "inexistente"} style={{ color: info.tom.cor, background: info.tom.fundo, borderColor: info.tom.borda }}>
                  <Ico n={e.estado === "paga" ? "check" : e.estado === "vencida" ? "alert" : e.estado === "aberta" ? "clock" : "dash"} s={12} w={2.6} />{info.rotulo}
                </span>
              </header>
              <div className="cc-fat-valor acp-num" style={{ color: f ? "#0f172a" : "#94a3b8" }}>{f ? formatBRL(f.valor) : "—"}</div>
              <div className="cc-fat-linhas">
                <dl className="cc-fat-venc"><dt>Vencimento</dt><dd className="acp-num">{f ? dataCompleta(f.data_vencimento) : "—"}</dd></dl>
                {info.detalhe && <div className="cc-fat-det" style={{ color: e.estado === "vencida" ? "#b91c1c" : e.estado === "paga" ? "#15803d" : "#475569" }}>{info.detalhe}</div>}
              </div>
              <footer className="cc-fat-acoes">
                {podeDisparar && f ? (
                  <label className="cc-sel" title="Selecionar para cobrança">
                    <input type="checkbox" checked={sel} onChange={() => toggleSelFat(k)} aria-label={`Selecionar fatura M${e.m} para cobrança`} />
                    <span>Selecionar</span>
                  </label>
                ) : <span style={{ flex: 1 }} />}
                {!f ? <span className="cc-mudo">Sem ações</span>
                  : !podeMudarStatus ? <span className="cc-mudo">Somente leitura</span>
                  : (<>
                    {podePagar && <button type="button" className="cc-acao" onClick={() => abrirStatus(f, "paga")}><Ico n="check" s={14} /> Marcar paga</button>}
                    <div className="cc-menu-wrap">
                      <button type="button" className="cc-mais" aria-haspopup="menu" aria-expanded={menuAberto} aria-label={`Mais ações da fatura M${e.m}`} title="Mais ações"
                        onClick={() => setMenuFat(menuAberto ? null : k)}
                        onKeyDown={ev => { if (ev.key === "Escape" && menuAberto) { ev.stopPropagation(); setMenuFat(null); } }}>⋯</button>
                      {menuAberto && (
                        <div role="menu" className="cc-menu" onKeyDown={ev => { if (ev.key === "Escape") { ev.stopPropagation(); setMenuFat(null); } }}>
                          <button role="menuitem" type="button" onClick={() => { setMenuFat(null); abrirStatus(f, "promessa"); }}>Registrar promessa de pagamento</button>
                          <button role="menuitem" type="button" onClick={() => { setMenuFat(null); abrirStatus(f, "negociacao"); }}>Registrar negociação</button>
                          <button role="menuitem" type="button" onClick={() => { setMenuFat(null); abrirStatus(f, f.status_visual); }}>Alterar situação…</button>
                          {!podePagar && <button role="menuitem" type="button" onClick={() => { setMenuFat(null); marcarAPagar(f); }}>Desfazer pagamento (voltar para a pagar)</button>}
                          {podeDisparar && <button role="menuitem" type="button" onClick={() => { setMenuFat(null); abrirEnvioCrm(new Set([k])); }}>Cobrar só esta fatura</button>}
                          <button role="menuitem" type="button" onClick={() => { setMenuFat(null); setAbaPainel("info"); requestAnimationFrame(() => document.getElementById("cc-det-fats")?.scrollIntoView({ block: "nearest", behavior: "smooth" })); }}>Ver detalhes da fatura</button>
                        </div>
                      )}
                    </div>
                  </>)}
              </footer>
            </article>
          );
        };

        const abas: { k: "neg" | "hist" | "info"; t: string; n?: number }[] = [
          { k: "neg", t: "Negociações", n: negociacoes.length },
          { k: "hist", t: "Histórico de atendimento", n: chamados.length },
          { k: "info", t: "Informações complementares" },
        ];
        const dataHora = (v?: string | null) => (v ? new Date(v).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "");

        // navegação ‹ › — mesma lista e ordem da página exibida (busca, filtros, situação e ordenação atuais)
        const listaNav = clientesPagina.map(x => x.proposta.id);
        const idxNav = listaNav.indexOf(c.proposta.id);
        const anteriorId = idxNav > 0 ? listaNav[idxNav - 1] : null;
        const proximoId = idxNav >= 0 && idxNav < listaNav.length - 1 ? listaNav[idxNav + 1] : null;
        const bloqueadoNav = !!showStatus || !!showEnvio || !!editCliente || !!feedback;
        const executarNav = (id: number) => {
          limparSelCli();   // a seleção é deste cliente: nunca vai junto para o próximo
          setMenuFat(null); setNavPendente(null);
          setModalCliente(id);
          requestAnimationFrame(() => { const a = document.activeElement as HTMLButtonElement | null; if (!a || a.disabled || !painelRef.current?.contains(a)) fecharPainelRef.current?.focus(); });
        };
        const irPara = (id: number | null) => {
          if (!id || bloqueadoNav) return;
          if (selCli.length > 0) { setNavPendente(id); return; }   // há faturas marcadas e não cobradas: pede confirmação
          executarNav(id);
        };
        const nomeDe = (id: number | null) => (id ? (clientes.find(x => x.proposta.id === id)?.proposta.nome || "próximo cliente") : "");

        return (
          <div data-painel-venda="1" className="cc-raiz">
            <div className="cc-fundo" onClick={fechar} />
            <div role="dialog" aria-modal="true" aria-labelledby="acp-painel-titulo" ref={painelRef as any} className="cc-modal"
              onKeyDown={e => {
                if (e.key === "Escape" && !showStatus && !showEnvio && !editCliente && !feedback) { e.stopPropagation(); if (menuFat) setMenuFat(null); else if (navPendente) setNavPendente(null); else fechar(); }
                if (e.key === "Tab" && painelRef.current) {   // mantém o foco dentro do modal
                  const fs = Array.from(painelRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])')).filter(x => x.offsetParent !== null && x.tabIndex !== -1);
                  if (fs.length) {
                    const pri = fs[0], ult = fs[fs.length - 1];
                    if (e.shiftKey && document.activeElement === pri) { e.preventDefault(); ult.focus(); }
                    else if (!e.shiftKey && document.activeElement === ult) { e.preventDefault(); pri.focus(); }
                  }
                }
              }}
              onClick={e => { if (menuFat && !(e.target as HTMLElement).closest(".cc-menu-wrap")) setMenuFat(null); }}>

              {/* A. cabeçalho: identificação */}
              <header className="cc-cab">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <h2 id="acp-painel-titulo" className="cc-nome" title={c.proposta.nome || undefined}>{c.proposta.nome || "Cliente sem nome"}</h2>
                  <div className="cc-linha-sit">
                    {textoSituacao(c.situacaoVenda)}
                    {uf && <span>{uf}</span>}
                    {c.safra && <span>Safra {rotuloMesRef(c.safra)}</span>}
                    {c.temFraude && c.situacaoVenda !== "fraude" && <span className="cc-flag" style={{ color: "#be123c" }}>Sinalizado fraude</span>}
                    {c.temChurn && c.situacaoVenda !== "churn" && <span className="cc-flag" style={{ color: "#7e22ce" }}>Sinalizado churn</span>}
                    {precoce && <span className="cc-flag" style={{ color: "#b91c1c" }}>Inadimplência precoce</span>}
                  </div>
                </div>
                <div className="cc-cab-acoes">
                  <nav className="cc-nav" aria-label="Navegar entre os clientes desta página" data-nav-clientes="1">
                    <button type="button" className="cc-nav-btn" aria-label={anteriorId ? `Cliente anterior: ${nomeDe(anteriorId)}` : "Cliente anterior"} title="Cliente anterior" disabled={!anteriorId || bloqueadoNav} onClick={() => irPara(anteriorId)}><Ico n="voltar" s={16} w={2.4} /></button>
                    <span className="cc-nav-pos acp-num" aria-live="polite">{idxNav >= 0 ? <><b>{idxNav + 1}</b> de {listaNav.length}</> : "—"}</span>
                    <button type="button" className="cc-nav-btn" aria-label={proximoId ? `Próximo cliente: ${nomeDe(proximoId)}` : "Próximo cliente"} title="Próximo cliente" disabled={!proximoId || bloqueadoNav} onClick={() => irPara(proximoId)}><Ico n="chevron" s={16} w={2.4} /></button>
                  </nav>
                  <span className="cc-cab-sep" aria-hidden="true" />
                  <button type="button" className="acp-btn cc-editar" onClick={() => abrirEdicaoCliente(c.proposta)} aria-label="Editar cliente"><Ico n="editar" s={14} /><span>Editar</span></button>
                  <button ref={fecharPainelRef} className="acp-abrir cc-fechar" aria-label="Fechar central do cliente" title="Fechar (Esc)" onClick={fechar}><Ico n="x" s={18} /></button>
                </div>
              </header>

              <div className="cc-corpo" ref={corpoCcRef}>
                {/* B. dados do cliente · dados da contratação */}
                <div className="cc-dados">
                  <section className="cc-bloco" aria-labelledby="cc-t-cli">
                    <h3 id="cc-t-cli">Dados do cliente</h3>
                    <dl className="cc-ids">
                      <div className="cc-tel"><dt>Telefone</dt><dd>{telefones[0] ? <><span className="acp-num">{telefones[0]}</span>{botaoCopiar("tel1", telefones[0].replace(/\D/g, ""), "telefone")}</> : <span className="cc-vazio">Não informado</span>}</dd></div>
                      <div className="cc-tel" data-vazio={telefones[1] ? undefined : "1"}><dt>Telefone 2</dt><dd>{telefones[1] ? <><span className="acp-num">{telefones[1]}</span>{botaoCopiar("tel2", telefones[1].replace(/\D/g, ""), "telefone 2")}</> : <span className="cc-vazio">—</span>}</dd></div>
                      <div><dt>CPF</dt><dd>{c.proposta.cpf ? <><span className="acp-num">{c.proposta.cpf}</span>{botaoCopiar("cpf", String(c.proposta.cpf).replace(/\D/g, ""), "CPF")}</> : <span className="cc-vazio">Não informado</span>}</dd></div>
                      <div><dt>Custcode</dt><dd>{c.proposta.dados_customizados?.custcode ? <><span className="acp-num">{c.proposta.dados_customizados.custcode}</span>{botaoCopiar("cust", String(c.proposta.dados_customizados.custcode), "Custcode")}</> : <span className="cc-vazio">Não informado</span>}</dd></div>
                    </dl>
                  </section>
                  <section className="cc-bloco" aria-labelledby="cc-t-cont" data-painel-contratacao="1">
                    <h3 id="cc-t-cont">Dados da contratação</h3>
                    <dl className="cc-contrato">
                      <div className="cc-destaque"><dt>Plano</dt><dd title={c.proposta.plano || undefined}>{c.proposta.plano || <span className="cc-vazio">Não informado</span>}</dd></div>
                      <div className="cc-destaque"><dt>Mensalidade</dt><dd className="acp-num">{c.proposta.valor_plano != null ? formatBRL(Number(c.proposta.valor_plano)) : <span className="cc-vazio">—</span>}</dd></div>
                      <div><dt>Instalação</dt><dd className="acp-num">{dataInstalacaoBR(c.proposta.data_instalacao) || "—"}</dd></div>
                      <div><dt>Dia de vencimento</dt><dd className="acp-num">{c.proposta.vencimento ? `Dia ${c.proposta.vencimento}` : "—"}</dd></div>
                      <div><dt>Forma de pagamento</dt><dd>{c.proposta.forma_pagamento || "—"}</dd></div>
                      <div><dt>OS</dt><dd className="acp-num" title={c.proposta.dados_customizados?.os || undefined}>{c.proposta.dados_customizados?.os || "—"}</dd></div>
                      {sup.tipo !== "sem" && <div><dt>Suporte</dt><dd style={{ color: sup.meta.color }}>{sup.meta.label}</dd></div>}
                      {desc.ativo && <div><dt>Desconto</dt><dd style={{ color: "#15803d" }}>{desc.bruto != null ? String(desc.bruto) : "Ativo"}</dd></div>}
                    </dl>
                  </section>
                </div>

                {/* C. ciclo de pagamento M1–M3 */}
                <section className="cc-sec cc-ciclo" aria-labelledby="cc-t-ciclo" data-painel-faturas="1">
                  <div className="cc-ciclo-cab">
                    <h3 id="cc-t-ciclo">Ciclo de pagamento</h3>
                    <div className="cc-progresso" aria-label={`${pagasCiclo} de ${CICLO_COBRANCA} faturas pagas`}>
                      <span className="acp-num">{pagasCiclo} de {CICLO_COBRANCA} pagas</span>
                      <span className="cc-segs" aria-hidden="true">{etapas.map(e => <i key={e.m} style={{ background: (e.estado === "paga" ? TOM.paga : e.estado === "vencida" ? TOM.vencida : e.estado === "aberta" ? TOM.aberta : TOM.neutro).barra }} />)}</span>
                    </div>
                  </div>
                  <div className="cc-fats">{etapas.map(cartao)}</div>

                  {/* E. resumo da cobrança: o que cobrar primeiro × saldo do ciclo */}
                  <div className="cc-resumo" data-resumo-cobranca="1">
                    <div className="cc-res-item">
                      <span className="cc-rot"><Ico n="bandeira" s={13} w={2.4} />Fatura prioritária{prioritaria?.fatura?.numero_fatura ? ` · M${prioritaria.fatura.numero_fatura}` : ""}</span>
                      {prioritaria ? (<>
                        <b className="acp-num" style={{ color: prioritaria.tom === "vencido" ? "#b91c1c" : "#0f172a" }}>{prioritaria.valor != null ? formatBRL(prioritaria.valor) : "Valor desconhecido"}</b>
                        <span className="acp-num cc-res-sub" style={{ color: prioritaria.tom === "vencido" ? "#b91c1c" : prioritaria.tom === "hoje" ? "#b45309" : "#64748b" }}>{prioritaria.data ? `venc. ${dataCompleta(prioritaria.data)}` : "sem data de vencimento"}</span>
                      </>) : <span className="cc-res-sub" style={{ color: "#15803d", fontWeight: 600 }}>Nenhuma fatura em aberto no ciclo</span>}
                    </div>
                    <div className="cc-res-sep" aria-hidden="true" />
                    <div className="cc-res-item">
                      <span className="cc-rot">Total em aberto · somente M1 a M3</span>
                      <b className="acp-num" style={{ color: totalCiclo > 0 ? "#0f172a" : "#94a3b8" }}>{formatBRL(totalCiclo)}</b>
                      <span className="cc-res-sub">{abertasCiclo.length === 0 ? "nenhuma fatura" : abertasCiclo.length === 1 ? "1 fatura" : `soma de ${abertasCiclo.length} faturas`}</span>
                    </div>
                  </div>
                </section>

                {/* F. negociações · histórico · complementares */}
                <section className="cc-sec cc-abas-sec">
                  <div role="tablist" aria-label="Informações do atendimento" className="cc-abas">
                    {abas.map(a => (
                      <button key={a.k} role="tab" type="button" id={`cc-tab-${a.k}`} aria-selected={abaPainel === a.k} aria-controls={`cc-pan-${a.k}`} tabIndex={abaPainel === a.k ? 0 : -1} className="cc-aba"
                        onClick={() => setAbaPainel(a.k)}
                        onKeyDown={ev => { if (ev.key === "ArrowRight" || ev.key === "ArrowLeft") { const i = abas.findIndex(x => x.k === abaPainel); const n = abas[(i + (ev.key === "ArrowRight" ? 1 : abas.length - 1)) % abas.length]; setAbaPainel(n.k); document.getElementById(`cc-tab-${n.k}`)?.focus(); } }}>
                        {a.t}{a.n != null && <span className="acp-num cc-aba-n" data-zero={a.n === 0 ? "1" : undefined}>{a.n}</span>}
                      </button>
                    ))}
                  </div>
                  <div role="tabpanel" id={`cc-pan-${abaPainel}`} aria-labelledby={`cc-tab-${abaPainel}`} className="cc-pan"
                    data-painel-negociacoes={abaPainel === "neg" ? "1" : undefined} data-painel-historico={abaPainel === "hist" ? "1" : undefined}>
                    {abaPainel === "neg" && (negociacoes.length === 0 ? (
                      <p className="cc-vazio-bloco">Nenhuma negociação, promessa ou observação registrada.</p>
                    ) : (
                      <ol className="cc-lista">
                        {negociacoes.map(r => {
                          const st = STATUS_META[r.status] || STATUS_META.pendente;
                          return (
                            <li key={r.proposta_id + "_" + r.numero_referencia}>
                              <div className="cc-li-cab">
                                <b style={{ color: st.color }}>{st.label}</b>
                                <span>Fatura {formatMesExtenso(r.numero_referencia)}</span>
                                {r.promessa_data && <span style={{ color: "#1d4ed8" }}>Promessa para {formatData(r.promessa_data)}</span>}
                                <span className="acp-num cc-li-data">{dataHora(r.updated_at)}</span>
                              </div>
                              {r.observacoes && <p>{r.observacoes}</p>}
                              <div className="cc-li-pe">{r.atualizado_por || "Responsável não registrado"}</div>
                            </li>
                          );
                        })}
                      </ol>
                    ))}
                    {abaPainel === "hist" && (chamados.length === 0 ? (
                      <p className="cc-vazio-bloco">Nenhum atendimento registrado para esta venda.</p>
                    ) : (
                      <ol className="cc-lista">
                        {chamados.map(ch => {
                          const m = SUPORTE_CRM_META[classificarSuporteCrm(ch.status)];
                          return (
                            <li key={ch.id}>
                              <div className="cc-li-cab">
                                <b style={{ color: m.color }}>Suporte · {ch.status || m.label}</b>
                                <span className="acp-num cc-li-data">{dataHora(ch.created_at)}</span>
                              </div>
                              {ch.observacoes && <p>{ch.observacoes}</p>}
                              {ch.pendencia && <p style={{ color: "#7e22ce" }}>Pendência: {ch.pendencia}</p>}
                              {ch.solucao && <p style={{ color: "#15803d" }}>Resultado: {ch.solucao}</p>}
                              <div className="cc-li-pe">{ch.criado_por || "Responsável não registrado"}</div>
                            </li>
                          );
                        })}
                      </ol>
                    ))}
                    {abaPainel === "info" && (
                      <dl className="cc-contrato cc-contrato--info">
                        <div><dt>Operadora</dt><dd>{c.proposta.operadora || "—"}</dd></div>
                        <div><dt>Banco / opção</dt><dd>{[faturasCiclo.find(f => f.nome_banco)?.nome_banco, faturasCiclo.find(f => f.opcao_pagamento)?.opcao_pagamento].filter(Boolean).join(" · ") || "—"}</dd></div>
                        <div><dt>Telefone 3</dt><dd className="acp-num">{telefones[2] || "—"}</dd></div>
                        {faturasCiclo.filter(f => f.detalhamento).map(f => <div key={f.numero_referencia} style={{ gridColumn: "1 / -1" }}><dt>Detalhamento M{f.numero_fatura}</dt><dd style={{ fontWeight: 500 }}>{f.detalhamento}</dd></div>)}
                      </dl>
                    )}
                    {abaPainel === "info" && faturasCiclo.length > 0 && (
                      <div className="cc-det-fats" id="cc-det-fats" data-detalhes-faturas="1">
                        <h4>Detalhes das faturas</h4>
                        <table>
                          <thead><tr><th scope="col">Fatura</th><th scope="col">Situação na planilha</th><th scope="col">Sinalizações</th><th scope="col">Origem</th></tr></thead>
                          <tbody>
                            {faturasCiclo.map(f => {
                              const sinais = [f.suspensao_fraude === true && "Fraude", f.churn === true && "Churn", f.insucesso_dacc === true && "Insucesso DACC"].filter(Boolean).join(" · ");
                              return (
                                <tr key={f.numero_referencia}>
                                  <th scope="row">M{f.numero_fatura}</th>
                                  <td title={f.status_planilha || undefined}>{f.codigo_status ? `${f.codigo_status}${corCod(f.codigo_status) ? ` · ${corCod(f.codigo_status)}` : ""}` : "—"}</td>
                                  <td>{sinais || "—"}</td>
                                  <td>{f.daPlanilha ? "Planilha da operadora" : "Gerada pelo sistema"}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </section>
              </div>

              {/* G. rodapé operacional */}
              {navPendente && (
                <footer className="cc-rodape cc-rodape--aviso" role="alertdialog" aria-labelledby="cc-conf-t" aria-describedby="cc-conf-d" data-confirmar-nav="1">
                  <div className="cc-rod-info">
                    <b id="cc-conf-t">Descartar a seleção deste cliente?</b>
                    <span id="cc-conf-d" className="acp-num">{selCli.map(f => `M${f.numero_fatura}`).join(", ")} · {formatBRL(valorSel)} marcada{selCli.length === 1 ? "" : "s"} e não cobrada{selCli.length === 1 ? "" : "s"}.</span>
                  </div>
                  <button type="button" className="acp-btn" autoFocus onClick={() => setNavPendente(null)}>Continuar neste cliente</button>
                  <button type="button" className="acp-btn acp-btn--pri" onClick={() => executarNav(navPendente)}>Descartar e abrir {navPendente === proximoId ? "o próximo" : "o anterior"}</button>
                </footer>
              )}
              {podeDisparar && !navPendente && (
                <footer className="cc-rodape" data-rodape-cobranca="1">
                  {selCli.length > 0 ? (<>
                    <div className="cc-rod-info" aria-live="polite">
                      <b className="acp-num">{selCli.length} fatura{selCli.length === 1 ? "" : "s"} selecionada{selCli.length === 1 ? "" : "s"}</b>
                      <span className="acp-num">{selCli.map(f => `M${f.numero_fatura}`).join(", ")} · {formatBRL(valorSel)}</span>
                    </div>
                    <button type="button" className="acp-btn" onClick={limparSelCli}>Limpar</button>
                    <button type="button" className="acp-btn acp-btn--pri" onClick={() => abrirEnvioCrm(new Set(selCli.map(chaveSelecao)))}><Ico n="enviar" s={15} /> Cobrar {selCli.length === 1 ? "fatura" : "faturas"}</button>
                  </>) : (<>
                    <div className="cc-rod-info" aria-live="polite">
                      <span>{abertasCiclo.length === 0 ? "Nenhuma fatura em aberto entre M1 e M3." : "Marque “Selecionar” nas faturas para cobrar só elas."}</span>
                    </div>
                    <button type="button" className="acp-btn acp-btn--pri" onClick={() => abrirEnvioClientes([clienteCiclo], "cliente")} disabled={abertasCiclo.length === 0 && totalCiclo === 0 && faturasCiclo.every(f => STATUS_META[f.status_visual]?.recebido)}><Ico n="enviar" s={15} /> Cobrar cliente</button>
                  </>)}
                </footer>
              )}
            </div>
          </div>
        );
      })()}

      {/* ✏️ ADIÇÃO: MODAL — edição completa do cliente */}
      {editCliente && (
        <div onClick={() => setEditCliente(null)} style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.45)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000, padding: 16, overflowY: "auto" }}>
          <div onClick={ev => ev.stopPropagation()} style={{ ...cardStyle, width: "100%", maxWidth: 620, padding: 24, maxHeight: "92vh", overflowY: "auto" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 4 }}>
              <h3 style={{ color: "#1f2937", fontSize: 16, fontWeight: 800, margin: 0 }}>✏️ Editar cliente</h3>
              <button onClick={() => setEditCliente(null)} style={{ background: "transparent", border: "none", cursor: "pointer", fontSize: 18, color: "#9ca3af" }}>✕</button>
            </div>
            <p style={{ color: "#6b7280", fontSize: 12, margin: "0 0 16px" }}>Alterações salvam direto na venda do CRM.</p>
            <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap: 12 }}>
              <div style={{ gridColumn: isMobile ? "auto" : "1 / -1" }}>
                <label style={labelStyle}>👤 Nome do cliente</label>
                <input value={editForm.nome || ""} onChange={e => setEditForm(f => ({ ...f, nome: e.target.value }))} style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>🪪 CPF</label>
                <input value={editForm.cpf || ""} onChange={e => setEditForm(f => ({ ...f, cpf: e.target.value }))} style={{ ...inputStyle, fontFamily: "monospace" }} />
              </div>
              <div>
                <label style={labelStyle}>📱 Telefone</label>
                <input value={editForm.telefone1 || ""} onChange={e => setEditForm(f => ({ ...f, telefone1: e.target.value }))} style={{ ...inputStyle, fontFamily: "monospace" }} />
              </div>
              <div>
                <label style={labelStyle}>📦 Plano</label>
                <input value={editForm.plano || ""} onChange={e => setEditForm(f => ({ ...f, plano: e.target.value }))} style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>📡 Operadora</label>
                <input value={editForm.operadora || ""} onChange={e => setEditForm(f => ({ ...f, operadora: e.target.value }))} style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>💰 Valor do plano (R$)</label>
                <input value={editForm.valor_plano || ""} onChange={e => setEditForm(f => ({ ...f, valor_plano: e.target.value }))} placeholder="ex: 119,99" inputMode="decimal" data-campo-moeda="valor_plano" style={{ ...inputStyle, fontFamily: "monospace" }} />
              </div>
              <div>
                <label style={labelStyle}>📅 Vencimento (dia)</label>
                <input value={editForm.vencimento || ""} onChange={e => setEditForm(f => ({ ...f, vencimento: e.target.value }))} placeholder="ex: 10" style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>💳 Forma de pagamento</label>
                <input value={editForm.forma_pagamento || ""} onChange={e => setEditForm(f => ({ ...f, forma_pagamento: e.target.value }))} placeholder="BOLETO / DACC..." style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>🛠️ Data de instalação</label>
                <input type="date" value={editForm.data_instalacao || ""} onChange={e => setEditForm(f => ({ ...f, data_instalacao: e.target.value }))} style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>🔖 Ordem de serviço (OS)</label>
                <input value={editForm.os || ""} onChange={e => setEditForm(f => ({ ...f, os: e.target.value }))} placeholder="ex: 1-1688493179641" style={{ ...inputStyle, fontFamily: "monospace", borderColor: "#ddd6fe" }} />
              </div>
              <div>
                <label style={labelStyle}>🏷️ Custcode</label>
                <input value={editForm.custcode || ""} onChange={e => setEditForm(f => ({ ...f, custcode: e.target.value }))} placeholder="ex: 1.347330633" style={{ ...inputStyle, fontFamily: "monospace", borderColor: "#bfdbfe" }} />
              </div>
            </div>
            <p style={{ color: "#9ca3af", fontSize: 11, margin: "14px 0 0", lineHeight: 1.5 }}>💡 A <b>OS</b> é como a planilha de pagamento acha esse cliente. O <b>custcode</b> preenche sozinho quando você sobe a planilha na Atualização — aqui é só pra ajuste manual.</p>
            <div style={{ display: "flex", gap: 8, marginTop: 18, justifyContent: "flex-end" }}>
              <button onClick={() => setEditCliente(null)} style={btnSecundario}>Cancelar</button>
              <button onClick={salvarEdicaoCliente} disabled={salvandoEdit} style={{ ...btnPrimario, opacity: salvandoEdit ? 0.6 : 1 }}>{salvandoEdit ? "⏳ Salvando..." : "💾 Salvar alterações"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function KPI({ cor, bg, icone, label, valor, sub, isMobile }: {
  cor: string; bg: string; icone: string; label: string; valor: string; sub: string; isMobile: boolean;
}) {
  return (
    <div style={{ ...cardStyle, padding: isMobile ? 14 : 18, borderTop: `3px solid ${cor}` }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
        <div style={{ width: 30, height: 30, borderRadius: 8, background: bg, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14 }}>{icone}</div>
        <p style={{ color: "#6b7280", fontSize: 10, margin: 0, fontWeight: 600, textTransform: "uppercase", letterSpacing: 0.3 }}>{label}</p>
      </div>
      <p style={{ color: cor, fontSize: isMobile ? 19 : 25, fontWeight: 800, margin: 0, letterSpacing: -0.5 }}>{valor}</p>
      <p style={{ color: "#9ca3af", fontSize: 10, margin: "4px 0 0", fontWeight: 500 }}>{sub}</p>
    </div>
  );
}
