"use client";
export const dynamic = "force-dynamic";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "../../../lib/supabase";
import { useTemPermissao } from "../../../hooks/useTemPermissao";
import { carregarFaturasStatus, carregarPropostas } from "../../../lib/cobranca_lib";
import {
  type FaturaBruta, type Indicador, type Periodo, type PropostaBase,
  PERIODOS, SEM_SAFRA, TODAS,
  classificarClientes, contarSaude, desempenhoCarteira, filtrarClientes, filtrarJanela, hojeISO, janelaDoPeriodo,
  normalizar, opcoesCidade, opcoesSafra, opcoesUf, pendenciasDe, porVencimento, serieMensal,
} from "../../../lib/cobranca_indicadores";
import { BarraConversao, BarraSegmentada, GraficoMensal, GraficoTaxa } from "./_componentes/graficos";
import { DetalheClientes, TabelaVencimentos } from "./_componentes/tabelas";
import {
  Cartao, Dica, ESTILOS, Esqueleto, Icone, botaoPri, botaoSec,
  fmtMes, fmtNum, fmtPct, fmtR, useLargura,
} from "./_componentes/ui";

// ═══════════════════════════════════════════════════════════════════════════
// 📊 COBRANÇA · VISÃO GERAL — Grupo Unita (v3.2: consulta rápida)
// Fórmulas em app/lib/cobranca_indicadores.ts (testes em testes/).
// Safra = mês de instalação do cliente · Período = mês de vencimento da fatura.
// Faixas: 1 cabeçalho+filtros · 2 desempenho+saúde · 3 histórico · 4 vencimentos
// ═══════════════════════════════════════════════════════════════════════════

// só as colunas usadas aqui (menos dados trafegados; a ordem das faturas não muda — ver CHANGELOG)
const COLS_FATURAS = "id, proposta_id, numero_referencia, numero_fatura, status, data_vencimento, mes_gross, suspensao_fraude, churn, status_planilha, updated_at";
const COLS_PROPOSTAS = "id, nome, valor_plano, vencimento, cidade, estado, created_at";

const INDICADORES: { key: Indicador; rotulo: string; desc: string; cor: string; fundo: string; icone: string }[] = [
  { key: "adimplente", rotulo: "Adimplentes", desc: "Pagaram M1, M2 e M3", cor: "var(--cb-pago)", fundo: "var(--cb-pago-s)", icone: "check" },
  { key: "andamento", rotulo: "Em andamento", desc: "Em aberto até 30 dias ou ainda sem M3", cor: "var(--cb-azul)", fundo: "var(--cb-azul-s)", icone: "relogio" },
  { key: "vencido", rotulo: "Vencidos", desc: "Fatura vencida há mais de 30 dias", cor: "var(--cb-inad)", fundo: "var(--cb-inad-s)", icone: "alerta" },
  { key: "churn", rotulo: "Churn", desc: "Marcados como churn na planilha", cor: "var(--cb-churn)", fundo: "var(--cb-churn-s)", icone: "churn" },
  { key: "fraude", rotulo: "Fraude", desc: "Suspeita de fraude na planilha", cor: "var(--cb-fraude)", fundo: "var(--cb-fraude-s)", icone: "escudo" },
];
const COR_GRAF: Record<Indicador, string> = {
  adimplente: "var(--cb-pago-g)", andamento: "var(--cb-azul-g)", vencido: "var(--cb-inad-g)", churn: "var(--cb-churn-g)", fraude: "var(--cb-fraude-g)",
};

const rotulo: React.CSSProperties = { display: "block", fontSize: 12, fontWeight: 600, color: "var(--cb-texto2)", marginBottom: 4 };
// aparência (seta, borda, hover, foco, desabilitado) vem da classe global .u-select (globals.css)
const select: React.CSSProperties = { width: "100%", fontSize: 13.5, fontWeight: 600, fontFamily: "inherit" };
const chip: React.CSSProperties = { display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12, fontWeight: 600, color: "var(--cb-texto2)", background: "var(--cb-suave)", border: "1px solid var(--cb-borda)", borderRadius: 999, padding: "2px 9px", whiteSpace: "nowrap" };
const cartaoDenso: React.CSSProperties = { padding: "16px 18px" };

export default function CobrancaDashboard() {
  const router = useRouter();
  const perm = useTemPermissao();
  const permitido = perm.carregando ? null : (perm.superAdmin || perm.escopo("cobranca.acessar") !== "none");
  // link "#venda" do detalhamento: só para quem vê o CRM (a tela de Vendas aplica o próprio recorte)
  const podeAbrirVenda = !perm.carregando && (perm.superAdmin || perm.escopo("mod_crm.acessar") !== "none");

  const [raizRef, largura] = useLargura<HTMLDivElement>();
  const [estado, setEstado] = useState<"carregando" | "pronto" | "erro">("carregando");
  const [erro, setErro] = useState("");
  const [faturasBrutas, setFaturasBrutas] = useState<FaturaBruta[]>([]);
  const [propostas, setPropostas] = useState<PropostaBase[]>([]);

  const [safra, setSafra] = useState<string>(TODAS);
  const [cidade, setCidade] = useState<string>(TODAS);
  const [uf, setUf] = useState<string>(TODAS);
  const [periodo, setPeriodo] = useState<Periodo>("tudo");
  const [statusCarteira, setStatusCarteira] = useState<string>(TODAS);
  const [maisFiltros, setMaisFiltros] = useState(false);
  const [indicadorAberto, setIndicadorAberto] = useState<Indicador | null>(null);
  const [modoMensal, setModoMensal] = useState<"qtd" | "valor">("qtd");

  const carregar = useCallback(async () => {
    setEstado("carregando"); setErro("");
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) { router.push("/login"); return; }
    const [rp, rf] = await Promise.all([carregarPropostas(COLS_PROPOSTAS), carregarFaturasStatus(COLS_FATURAS)]);
    if ((rf.erro && !rf.faltando) || rp.erro) {
      setErro(rf.erro || rp.erro || "Falha ao carregar."); setEstado("erro"); return;
    }
    setPropostas(rp.propostas as unknown as PropostaBase[]);
    setFaturasBrutas(Array.from(rf.statusMap.values()) as unknown as FaturaBruta[]);
    setEstado("pronto");
  }, [router]);
  useEffect(() => { carregar(); }, [carregar]);

  // ─── cálculos (tudo em memória, recalcula só quando dados/filtros mudam) ────
  const hoje = useMemo(() => hojeISO(), []);
  const todas = useMemo(() => normalizar(faturasBrutas, propostas, hoje), [faturasBrutas, propostas, hoje]);
  const opSafra = useMemo(() => opcoesSafra(todas), [todas]);
  const opUf = useMemo(() => opcoesUf(todas), [todas]);
  const opCidade = useMemo(() => opcoesCidade(todas, uf), [todas, uf]);
  const ultimaPlanilha = useMemo(() => {
    let m = "";
    for (const f of faturasBrutas) if (f.status_planilha && f.updated_at && f.updated_at > m) m = f.updated_at;
    return m ? new Date(m) : null;
  }, [faturasBrutas]);

  // safra + UF + cidade → carteira do recorte (saúde e desempenho usam TODAS as faturas do cliente)
  const doRecorte = useMemo(() => filtrarClientes(todas, safra, cidade, uf), [todas, safra, cidade, uf]);
  const clientes = useMemo(() => classificarClientes(doRecorte), [doRecorte]);
  const saude = useMemo(() => contarSaude(clientes), [clientes]);
  const desemp = useMemo(() => desempenhoCarteira(saude.cont), [saude]);

  // + status da carteira (filtro avançado) + período de vencimento → histórico e vencimentos
  const doStatus = useMemo(() => {
    if (statusCarteira === TODAS) return doRecorte;
    const pids = new Set(clientes.filter(c => c.indicador === statusCarteira).map(c => c.pid));
    return doRecorte.filter(f => pids.has(f.pid));
  }, [doRecorte, clientes, statusCarteira]);
  const janela = useMemo(() => janelaDoPeriodo(periodo, hoje), [periodo, hoje]);
  const noPeriodo = useMemo(() => filtrarJanela(doStatus, janela), [doStatus, janela]);

  const vencimentos = useMemo(() => porVencimento(noPeriodo, hoje), [noPeriodo, hoje]);
  // faturas sem data de vencimento (lançadas à mão em vendas sem dia de vencimento): não têm
  // data na tabela → mostradas numa linha própria para o total fechar com todas as faturas
  const semData = useMemo(() => {
    const l = noPeriodo.filter(f => !f.venc);
    const recebido = l.reduce((s, f) => s + (f.status === "paga" ? f.valor : 0), 0), valor = l.reduce((s, f) => s + f.valor, 0);
    return { faturas: l.length, valor, recebido, aberto: valor - recebido, clientes: new Set(l.map(f => f.pid)).size, itens: pendenciasDe(l, hoje) };
  }, [noPeriodo, hoje]);
  const meses = useMemo(() => serieMensal(noPeriodo, hoje), [noPeriodo, hoje]);

  // ─── layout pela largura real da área (não da janela) ──────────────────────
  const L = largura || 1200;
  const cel = L < 640, lado = L >= 980;
  const gap = cel ? 12 : 14;
  const filtrosAtivos = safra !== TODAS || uf !== TODAS || cidade !== TODAS || periodo !== "tudo" || statusCarteira !== TODAS;
  const limpar = () => { setSafra(TODAS); setUf(TODAS); setCidade(TODAS); setPeriodo("tudo"); setStatusCarteira(TODAS); };
  const nomePeriodo = PERIODOS.find(p => p.valor === periodo)!.rotulo;
  const textoPeriodo = `${nomePeriodo}${janela ? ` (${fmtMes(janela.de)} a ${fmtMes(janela.ate)})` : ""}`;

  // ─── permissões ──────────────────────────────────────────────────────────────
  if (permitido === false) return (
    <div className="cbx" style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: "60vh", padding: 32 }}>
      <style>{ESTILOS}</style>
      <Cartao style={{ padding: 48, textAlign: "center", maxWidth: 460 }}>
        <div style={{ fontSize: 40, marginBottom: 8 }} aria-hidden="true">🔒</div>
        <h1 style={{ fontSize: 18, fontWeight: 700, margin: "0 0 8px" }}>Acesso restrito</h1>
        <p style={{ color: "var(--cb-texto3)", fontSize: 13, margin: 0 }}>Você não tem permissão para ver a Cobrança.</p>
      </Cartao>
    </div>
  );

  const carregando = permitido === null || estado === "carregando";
  const semDados = estado === "pronto" && todas.length === 0;
  const recorteVazio = estado === "pronto" && !semDados && noPeriodo.length === 0 && doStatus.length === 0;

  return (
    <div ref={raizRef} className="cbx" style={{ display: "flex", flexDirection: "column", gap }}>
      <style>{ESTILOS}</style>

      {/* ═══ 1. CABEÇALHO ═══ */}
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
          <span aria-hidden="true" style={{ width: cel ? 40 : 44, height: cel ? 40 : 44, borderRadius: 12, background: "var(--cb-marca-suave)", color: "var(--cb-marca)", display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0, border: "1px solid #dce8f5" }}>
            <Icone nome="cobranca" tamanho={cel ? 21 : 23} />
          </span>
          <div style={{ minWidth: 0 }}>
            <h1 style={{ fontSize: cel ? 21 : 24, fontWeight: 800, margin: 0, letterSpacing: -0.4, lineHeight: 1.2 }}>Cobrança · Visão geral</h1>
            <p style={{ color: "var(--cb-texto3)", fontSize: 13, margin: "2px 0 0", display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              {ultimaPlanilha
                ? <>Planilha atualizada em <b style={{ color: "var(--cb-texto2)" }}>{ultimaPlanilha.toLocaleDateString("pt-BR")} às {ultimaPlanilha.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</b></>
                : "Desempenho da carteira, pagamentos e vencimentos"}
              <button onClick={carregar} disabled={carregando} aria-label="Recarregar os dados" title="Recarregar os dados"
                style={{ border: "1px solid var(--cb-borda)", background: "var(--cb-card)", color: "var(--cb-texto2)", borderRadius: 7, width: 26, height: 26, display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: carregando ? "default" : "pointer" }}>
                <Icone nome="atualizar" tamanho={13} />
              </button>
            </p>
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", width: cel ? "100%" : undefined }}>
          <button onClick={() => router.push("/crm/cobranca/negociacoes")} style={{ ...botaoSec, flex: cel ? 1 : undefined }}><Icone nome="negociacao" tamanho={17} />Negociações</button>
          <button onClick={() => router.push("/crm/cobranca/atualizacao")} style={{ ...botaoPri, flex: cel ? 1 : undefined }}><Icone nome="upload" tamanho={17} />Atualizar planilha</button>
        </div>
      </header>

      {/* ═══ FILTROS (uma linha) ═══ */}
      {!semDados && estado !== "erro" && (
        <div style={{ background: "var(--cb-card)", border: "1px solid var(--cb-borda)", borderRadius: 14, padding: cel ? 12 : "10px 14px", boxShadow: "var(--cb-sombra)" }}>
          <div role="group" aria-label="Filtros" style={{ display: "grid", gridTemplateColumns: cel ? "1fr 1fr" : "minmax(0,1.1fr) minmax(0,0.6fr) minmax(0,1.2fr) minmax(0,1.2fr) auto", gap: cel ? 10 : 12, alignItems: "end" }}>
            <div>
              <label htmlFor="filtro-safra" style={rotulo}>Safra (instalação)</label>
              <select id="filtro-safra" value={safra} onChange={e => setSafra(e.target.value)} className="u-select" style={select} disabled={carregando}>
                <option value={TODAS}>Todas</option>
                {opSafra.safras.map(s => <option key={s} value={s}>{fmtMes(s)}</option>)}
                {opSafra.temSemSafra && <option value={SEM_SAFRA}>Sem safra</option>}
              </select>
            </div>
            <div>
              <label htmlFor="filtro-uf" style={rotulo}>UF</label>
              <select id="filtro-uf" value={uf} onChange={e => { setUf(e.target.value); setCidade(TODAS); }} className="u-select" style={select} disabled={carregando || opUf.length === 0}>
                <option value={TODAS}>Todas</option>
                {opUf.map(u => <option key={u} value={u}>{u}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="filtro-cidade" style={rotulo}>Cidade</label>
              <select id="filtro-cidade" value={cidade} onChange={e => setCidade(e.target.value)} className="u-select" style={select} disabled={carregando || opCidade.length === 0}>
                <option value={TODAS}>Todas</option>
                {opCidade.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="filtro-periodo" style={rotulo}>Período (vencimento)</label>
              <select id="filtro-periodo" value={periodo} onChange={e => setPeriodo(e.target.value as Periodo)} className="u-select" style={select} disabled={carregando}>
                {PERIODOS.map(p => <option key={p.valor} value={p.valor}>{p.rotulo}</option>)}
              </select>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, justifyContent: "flex-end", gridColumn: cel ? "1 / -1" : undefined }}>
              <Dica texto="Safra, UF e cidade valem para a página toda. O período de vencimento e o status da carteira mudam os gráficos e a tabela de vencimentos, mas não o desempenho nem a saúde da carteira (que olham todas as faturas de cada cliente)." />
              {filtrosAtivos && <button onClick={limpar} style={{ ...botaoSec, padding: "5px 12px", minHeight: 36, fontSize: 13 }}>Limpar</button>}
              <button onClick={() => setMaisFiltros(v => !v)} aria-expanded={maisFiltros} aria-controls="filtros-avancados"
                style={{ ...botaoSec, padding: "5px 12px", minHeight: 36, fontSize: 13, borderColor: statusCarteira !== TODAS ? "var(--cb-marca)" : undefined, color: statusCarteira !== TODAS ? "var(--cb-marca)" : undefined }}>
                <Icone nome="ajustes" tamanho={15} />Mais filtros{statusCarteira !== TODAS ? " · 1" : ""}
              </button>
            </div>
          </div>
          {maisFiltros && (
            <div id="filtros-avancados" style={{ display: "flex", alignItems: "end", gap: 12, flexWrap: "wrap", marginTop: 10, paddingTop: 10, borderTop: "1px dashed var(--cb-borda)" }}>
              <div style={{ width: cel ? "100%" : 240 }}>
                <label htmlFor="filtro-status" style={{ ...rotulo, display: "flex", alignItems: "center", gap: 6 }}>Status da carteira
                  <Dica texto="Limita os gráficos e a tabela de vencimentos aos clientes daquele grupo. O desempenho e a saúde continuam mostrando a carteira inteira, para comparação. Empresa, regional, região e equipe não aparecem porque não estão cadastrados de forma confiável nas vendas." />
                </label>
                <select id="filtro-status" value={statusCarteira} onChange={e => setStatusCarteira(e.target.value)} className="u-select" style={select}>
                  <option value={TODAS}>Todos</option>
                  {INDICADORES.map(i => <option key={i.key} value={i.key}>{i.rotulo}</option>)}
                </select>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ═══ ESTADOS ═══ */}
      {carregando && <Esqueleto largura={L} />}

      {estado === "erro" && (
        <Cartao style={{ textAlign: "center", padding: 36 }}>
          <div style={{ fontSize: 34 }} aria-hidden="true">⚠️</div>
          <h2 style={{ fontSize: 16, margin: "8px 0 6px" }}>Não deu para carregar os dados da cobrança</h2>
          <p style={{ color: "var(--cb-texto3)", fontSize: 13, margin: "0 0 16px" }}>{erro}</p>
          <button onClick={carregar} style={botaoPri}>Tentar de novo</button>
        </Cartao>
      )}

      {semDados && (
        <Cartao style={{ textAlign: "center", padding: 40 }}>
          <div style={{ fontSize: 34 }} aria-hidden="true">📭</div>
          <h2 style={{ fontSize: 16, margin: "8px 0 6px" }}>Ainda não há faturas com status</h2>
          <p style={{ color: "var(--cb-texto3)", fontSize: 13, margin: "0 0 16px" }}>Suba a planilha de pagamento e o painel se monta sozinho.</p>
          <button onClick={() => router.push("/crm/cobranca/atualizacao")} style={botaoPri}><Icone nome="upload" tamanho={17} />Atualizar planilha</button>
        </Cartao>
      )}

      {recorteVazio && (
        <Cartao style={{ textAlign: "center", padding: 32 }}>
          <h2 style={{ fontSize: 15, margin: "0 0 10px" }}>Nenhuma fatura para estes filtros</h2>
          <button onClick={limpar} style={botaoSec}>Limpar filtros</button>
        </Cartao>
      )}

      {estado === "pronto" && !semDados && !recorteVazio && (<>

        {/* ═══ 2. DESEMPENHO + SAÚDE (carteira toda — não dependem do período) ═══ */}
        <div style={{ display: "grid", gridTemplateColumns: lado ? "minmax(0,1fr) minmax(0,1.3fr)" : "1fr", gap, alignItems: "stretch" }}>

          <Cartao titulo="Desempenho da carteira" id="tit-desemp" style={{ ...cartaoDenso, display: "flex", flexDirection: "column" }}
            acao={<span style={chip}><Icone nome="filtro" tamanho={12} />Não depende do período</span>}
            dica="Por cliente, com todas as faturas dele. Conversão atual = adimplentes (M1, M2 e M3 pagas) ÷ total de clientes. Máxima cesta = (adimplentes + em andamento) ÷ total: o teto se todos em andamento completarem M1–M3 (faixa listrada). Potencial = máxima cesta − conversão, em pontos percentuais. A máxima cesta é um teto teórico, não uma previsão.">
            <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "center", gap: cel ? 14 : 18 }}>
            <dl style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0,1fr))", gap: cel ? 8 : 12, margin: 0 }}>
              {([
                ["Total de clientes", fmtNum(desemp.total), "var(--cb-texto)", null],
                ["Conversão atual", fmtPct(desemp.conversao, 1), "var(--cb-pago)", "var(--cb-pago-g)"],
                ["Máxima cesta", fmtPct(desemp.maxima, 1), "var(--cb-azul)", "repeating-linear-gradient(135deg, #7dd3fc 0 3px, #bae6fd 3px 6px)"],
              ] as const).map(([k, v, cor, amostra]) => (
                <div key={k} style={{ minWidth: 0 }}>
                  <dt style={{ display: "flex", alignItems: cel ? "flex-start" : "center", gap: 6, fontSize: cel ? 12.5 : 13, fontWeight: 650, color: "var(--cb-texto2)", lineHeight: 1.25, minHeight: cel ? 32 : undefined, ...(cel ? {} : { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }) }}>
                    {amostra && <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 3, background: amostra, flexShrink: 0, marginTop: cel ? 3 : 0 }} />}{k}
                  </dt>
                  <dd className="cb-num" style={{ margin: "4px 0 0", fontSize: cel ? 26 : 36, fontWeight: 800, color: cor, lineHeight: 1.05, letterSpacing: -0.6, whiteSpace: "nowrap" }}>{v}</dd>
                </div>
              ))}
            </dl>
            <BarraConversao conversao={desemp.conversao ?? 0} maxima={desemp.maxima ?? 0} marcadores={false} />
            <p style={{ margin: 0, padding: "10px 14px", borderRadius: 10, background: "var(--cb-suave2)", border: "1px solid var(--cb-borda)", fontSize: 13.5, color: "var(--cb-texto2)", lineHeight: 1.5 }}>
              <b className="cb-num" style={{ color: "var(--cb-texto)", fontSize: 15 }}>{fmtNum(desemp.andamento)}</b> {desemp.andamento === 1 ? "cliente ainda pode converter" : "clientes ainda podem converter"}
              {desemp.potencialPP !== null && <><br />Potencial teórico de crescimento de <b className="cb-num" style={{ color: "var(--cb-marca)" }}>{desemp.potencialPP.toLocaleString("pt-BR", { maximumFractionDigits: 1, minimumFractionDigits: 1 })} p.p.</b></>}
            </p>
            </div>
          </Cartao>

          <Cartao titulo="Saúde da carteira" id="tit-saude" style={cartaoDenso}
            acao={<span style={{ fontSize: 12.5, color: "var(--cb-texto3)" }}>Clique num grupo para ver os clientes</span>}
            dica={`Cada cliente entra em um grupo só, nesta ordem: Fraude → Churn → Vencido (+30 dias) → Adimplente (M1 a M3 pagas) → Em andamento. ${INDICADORES.map(i => `${i.rotulo}: ${i.desc.toLowerCase()}.`).join(" ")} Usa todas as faturas do cliente, por isso não muda com o período de vencimento.`}>
            <BarraSegmentada partes={INDICADORES.map(c => ({ key: c.key, valor: saude.cont[c.key].clientes, cor: COR_GRAF[c.key], rotulo: c.rotulo }))}
              selecionado={indicadorAberto} aoSelecionar={k => setIndicadorAberto(indicadorAberto === k ? null : (k as Indicador))} />
            <div role="list" style={{ marginTop: 10 }}>
              {!cel && (
                <div aria-hidden="true" style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 80px 80px 116px 16px", gap: 12, padding: "0 10px 6px 13px", fontSize: 12, fontWeight: 700, color: "var(--cb-texto3)", borderBottom: "1px solid var(--cb-borda)" }}>
                  <span>Grupo</span><span style={{ textAlign: "right" }}>Clientes</span><span style={{ textAlign: "right" }}>% carteira</span><span style={{ textAlign: "right" }}>Em aberto</span><span />
                </div>
              )}
              {INDICADORES.map(c => {
                const v = saude.cont[c.key], ativo = indicadorAberto === c.key;
                const pct = saude.total ? v.clientes / saude.total : null;
                return (
                  <div role="listitem" key={c.key}>
                    <button className="cb-linha" onClick={() => setIndicadorAberto(ativo ? null : c.key)} aria-pressed={ativo} aria-controls="painel-indicador" title={c.desc}
                      aria-label={`${c.rotulo} (${c.desc}): ${fmtNum(v.clientes)} clientes, ${fmtPct(pct, 1)}, ${fmtR(v.aberto)} em aberto — ver clientes`}
                      style={{ width: "100%", textAlign: "left", fontFamily: "inherit", cursor: "pointer", borderTop: "none", borderRight: "none", borderBottom: "1px solid var(--cb-suave)", borderLeft: `3px solid ${ativo ? COR_GRAF[c.key] : "transparent"}`,
                        background: ativo ? c.fundo : undefined, padding: "7px 10px", display: "grid", alignItems: "center", gap: cel ? 8 : 12,
                        gridTemplateColumns: cel ? "minmax(0,1fr) auto" : "minmax(0,1fr) 80px 80px 116px 16px", color: "var(--cb-texto)" }}>
                      <span style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                        <span aria-hidden="true" style={{ width: 28, height: 28, borderRadius: 8, background: c.fundo, color: c.cor, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}><Icone nome={c.icone} tamanho={15} /></span>
                        <span style={{ fontSize: 14, fontWeight: 750, color: c.cor, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.rotulo}</span>
                      </span>
                      {cel ? (
                        <span style={{ textAlign: "right" }}>
                          <span className="cb-num" style={{ display: "block", fontSize: 18, fontWeight: 800 }}>{fmtNum(v.clientes)} <span style={{ fontSize: 13, color: c.cor }}>{fmtPct(pct, 1)}</span></span>
                          <span className="cb-num" style={{ display: "block", fontSize: 12.5, color: "var(--cb-texto3)" }}>{fmtR(v.aberto)} em aberto</span>
                        </span>
                      ) : (<>
                        <span className="cb-num" style={{ textAlign: "right", fontSize: 20, fontWeight: 800, color: "var(--cb-texto)" }}>{fmtNum(v.clientes)}</span>
                        <span className="cb-num" style={{ textAlign: "right", fontSize: 14, fontWeight: 700, color: c.cor }}>{fmtPct(pct, 1)}</span>
                        <span className="cb-num" style={{ textAlign: "right", fontSize: 14, fontWeight: 700, color: v.aberto > 0 ? "var(--cb-texto)" : "var(--cb-texto3)", whiteSpace: "nowrap" }}>{fmtR(v.aberto)}</span>
                        <span aria-hidden="true" style={{ color: "var(--cb-texto3)", display: "inline-flex", transform: ativo ? "rotate(90deg)" : undefined, transition: "transform .15s" }}><Icone nome="seta" tamanho={15} /></span>
                      </>)}
                    </button>
                  </div>
                );
              })}
            </div>
            {indicadorAberto && (() => {
              const c = INDICADORES.find(i => i.key === indicadorAberto)!;
              return (
                <div id="painel-indicador" style={{ marginTop: 12, borderTop: "1px solid var(--cb-borda)", borderRight: "1px solid var(--cb-borda)", borderBottom: "1px solid var(--cb-borda)", borderLeft: `3px solid ${c.cor}`, borderRadius: 11, padding: cel ? 8 : 12, background: "var(--cb-suave2)" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, marginBottom: 8, flexWrap: "wrap" }}>
                    <h3 style={{ fontSize: 14, margin: 0 }}><span style={{ color: c.cor }}>{c.rotulo}</span> · clientes com saldo em aberto</h3>
                    <button onClick={() => setIndicadorAberto(null)} style={{ ...botaoSec, padding: "5px 12px", minHeight: 32, fontSize: 13 }}>Fechar</button>
                  </div>
                  <DetalheClientes clientes={clientes.filter(x => x.indicador === c.key)} compacta={cel} podeAbrirVenda={podeAbrirVenda} rotulo={`${c.rotulo}: clientes com saldo em aberto`} />
                </div>
              );
            })()}
          </Cartao>
        </div>

        {/* ═══ 3. HISTÓRICO ═══ */}
        <div style={{ display: "grid", gridTemplateColumns: lado ? "minmax(0,1fr) minmax(0,1fr)" : "1fr", gap, alignItems: "stretch" }}>
          <Cartao titulo="Taxa de pagamento" id="tit-taxa" style={cartaoDenso}
            acao={<span style={chip}><Icone nome="calendario" tamanho={12} />{textoPeriodo}</span>}
            dica="% de faturas pagas por mês de vencimento (pagas ÷ total do mês, em quantidade). Meses com menos de 30 dias desde o fim do mês aparecem tracejados (parcial): ainda podem subir e ficam fora da média, do melhor e do pior mês. Meses que não venceram não aparecem.">
            <GraficoTaxa meses={meses} altura={cel ? 180 : 185} lateral={false} />
          </Cartao>
          <Cartao titulo="Evolução mês a mês" id="tit-evol" style={cartaoDenso}
            dica="Faturas por mês de vencimento, empilhadas: pagas, em aberto até 30 dias (inclui a vencer) e inadimplentes (+30 dias). Contorno tracejado = mês parcial ou a vencer."
            acao={
              <div role="group" aria-label="Unidade" style={{ display: "inline-flex", border: "1px solid var(--cb-borda)", borderRadius: 10, overflow: "hidden", flexShrink: 0, padding: 2, gap: 2, background: "var(--cb-suave2)" }}>
                {(["qtd", "valor"] as const).map(m => (
                  <button key={m} onClick={() => setModoMensal(m)} aria-pressed={modoMensal === m}
                    style={{ border: "none", borderRadius: 8, padding: "5px 12px", fontSize: 12.5, fontWeight: 700, cursor: "pointer", minHeight: 30, fontFamily: "inherit", background: modoMensal === m ? "var(--cb-botao)" : "transparent", color: modoMensal === m ? "#fff" : "var(--cb-texto2)" }}>
                    {m === "qtd" ? "Faturas" : "Valor (R$)"}
                  </button>
                ))}
              </div>
            }>
            <GraficoMensal meses={meses} modo={modoMensal} altura={cel ? 220 : 232} />
            <div style={{ display: "flex", gap: 14, flexWrap: "wrap", justifyContent: "center", marginTop: 6, fontSize: 12.5, color: "var(--cb-texto2)" }}>
              {([["Pagas", "var(--cb-pago-g)"], ["Em aberto até 30 dias", "var(--cb-aberto-g)"], ["Inadimplentes (+30 dias)", "var(--cb-inad-g)"]] as const).map(([l, c]) => (
                <span key={l} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span aria-hidden="true" style={{ width: 11, height: 11, borderRadius: 3, background: c }} />{l}</span>
              ))}
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "var(--cb-texto3)" }}><span aria-hidden="true" style={{ width: 11, height: 11, borderRadius: 3, border: "1.5px dashed var(--cb-texto3)" }} />Parcial / a vencer</span>
            </div>
          </Cartao>
        </div>

        {/* ═══ 4. VENCIMENTOS ═══ */}
        <Cartao titulo="Vencimentos" id="tit-venc" style={cartaoDenso}
          dica="O que falta receber, por data de vencimento. Clique numa data para ver quem deve. Valor = valor do plano da venda (a planilha não traz valor por fatura). Por padrão só aparecem as datas com algo em aberto; em Todos, também as quitadas. O total conta cada cliente uma vez.">
          <TabelaVencimentos linhas={vencimentos} compacta={cel} semData={semData} podeAbrirVenda={podeAbrirVenda} />
        </Cartao>
      </>)}
    </div>
  );
}
