// ═══════════════════════════════════════════════════════════════════════════
// 📐 INDICADORES DA COBRANÇA — cálculo puro (sem React, sem Supabase)
// Usado por: crm/cobranca/dashboard. Testes: testes/cobranca_indicadores.test.mjs
//
// Conceitos (todas as datas em "YYYY-MM-DD", comparadas como texto):
//  • SAFRA = mês gross (mês de instalação) do cliente. Faturas lançadas à mão não
//    têm mês gross: herdam a safra das outras faturas do mesmo cliente.
//  • MÊS DE VENCIMENTO = mês da data de vencimento da fatura (≠ safra).
//  • Fatura PAGA = status "paga" ou "paga_atraso". ABERTA = "pendente", "atrasada"
//    ou "promessa". Qualquer outro status fica de fora das contas.
//  • VALOR = valor do plano da venda (a planilha não traz valor por fatura e o
//    valor pago só existe em parte das faturas — ver CB1/CB2 no CHANGELOG).
//  • DIAS DE ATRASO = hoje − vencimento, só para fatura aberta já vencida.
// ═══════════════════════════════════════════════════════════════════════════

export type FaturaBruta = {
  proposta_id: number;
  numero_referencia?: string | null;
  numero_fatura?: number | null;
  status: string;
  data_vencimento?: string | null;
  mes_gross?: string | null;
  suspensao_fraude?: unknown;
  churn?: unknown;
  status_planilha?: string | null;
  updated_at?: string | null;
  promessa_data?: string | null;
};

export type PropostaBase = {
  id: number;
  nome?: string | null;
  valor_plano?: number | string | null;
  vencimento?: string | null;
  cidade?: string | null;
  estado?: string | null;   // UF
};

export type FaturaN = {
  pid: number;
  nome: string;
  cidade: string;
  uf: string;                // UF da venda ("" se vazia)
  safra: string | null;      // "YYYY-MM" ou null (sem safra)
  ref: string;               // numero_referencia "YYYY-MM"
  mes: string;               // mês de VENCIMENTO "YYYY-MM"
  venc: string | null;       // data de vencimento
  m: number;                 // posição da fatura no ciclo (M1, M2...)
  status: "paga" | "aberta";
  comAtraso: boolean;        // paga com atraso (recuperada)
  promessa: boolean;         // status "promessa" (continua ABERTA: promessa não é pagamento)
  promessaData: string | null;
  valor: number;
  diasAtraso: number | null; // só aberta e já vencida
  fraude: boolean;
  churn: boolean;
};

export const SEM_SAFRA = "sem_safra";
// 🔁 CICLO DA COBRANÇA: acompanha só até a M3 (definição da operação, 08/12/2026).
//    Adimplente = pagou M1..M3; a matriz por safra vai até a M3.
export const CICLO = 3;
export const ETAPAS = Array.from({ length: CICLO }, (_, i) => i + 1); // [1, 2, 3]
export const TODAS = "todas";

const RE_ISO = /^\d{4}-\d{2}-\d{2}$/;
const RE_REF = /^\d{4}-\d{2}$/;

// ─── datas ───────────────────────────────────────────────────────────────────
export const hojeISO = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const utc = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return Date.UTC(y, m - 1, d); };
export const diasEntre = (de: string, ate: string) => Math.round((utc(ate) - utc(de)) / 86400000);
export const somaDias = (iso: string, n: number) => {
  const d = new Date(utc(iso) + n * 86400000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
};
export const somaMeses = (ref: string, n: number) => {
  const [y, m] = ref.split("-").map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
};
const ultimoDia = (ref: string) => { const [y, m] = ref.split("-").map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
export const fimDoMes = (ref: string) => `${ref}-${String(ultimoDia(ref)).padStart(2, "0")}`;

export const simSN = (v: unknown) => {
  if (v === true) return true;
  const s = String(v ?? "").trim().toLowerCase();
  return s === "sim" || s === "s" || s === "true" || s === "1";
};
const pct = (a: number, b: number) => (b > 0 ? a / b : null);

// ─── normalização ────────────────────────────────────────────────────────────
export function normalizar(faturas: FaturaBruta[], propostas: PropostaBase[], hoje: string): FaturaN[] {
  const prop = new Map<number, PropostaBase>();
  for (const p of propostas) prop.set(p.id, p);

  const porCliente = new Map<number, FaturaBruta[]>();
  for (const f of faturas) {
    if (!porCliente.has(f.proposta_id)) porCliente.set(f.proposta_id, []);
    porCliente.get(f.proposta_id)!.push(f);
  }

  const out: FaturaN[] = [];
  for (const [pid, fs] of porCliente) {
    const p = prop.get(pid);
    let safra: string | null = null;
    for (const f of fs) {
      const mg = String(f.mes_gross || "").slice(0, 7);
      if (RE_REF.test(mg)) { safra = mg; break; }
    }
    const fraude = fs.some(f => simSN(f.suspensao_fraude));
    const churn = fs.some(f => simSN(f.churn));
    const diaVenda = parseInt(String(p?.vencimento || ""), 10);
    const valor = Number(p?.valor_plano || 0) || 0;
    // posição no ciclo: NÚMERO FATURA da planilha; sem ele (lançada à mão), a ordem pela referência
    const ordenadas = [...fs].sort((a, b) => String(a.numero_referencia || "").localeCompare(String(b.numero_referencia || "")));
    ordenadas.forEach((f, i) => {
      const st = f.status;
      const status = st === "paga" || st === "paga_atraso" ? "paga" : st === "pendente" || st === "atrasada" || st === "promessa" ? "aberta" : null;
      if (!status) return;
      const ref = String(f.numero_referencia || "").slice(0, 7);
      let venc: string | null = String(f.data_vencimento || "").slice(0, 10);
      if (!RE_ISO.test(venc)) {
        venc = RE_REF.test(ref) && diaVenda >= 1 && diaVenda <= 31
          ? `${ref}-${String(Math.min(diaVenda, ultimoDia(ref))).padStart(2, "0")}`
          : null;
      }
      const mes = venc ? venc.slice(0, 7) : ref;
      if (!RE_REF.test(mes)) return; // sem mês nenhum: não dá pra posicionar
      out.push({
        pid, nome: p?.nome || "—", cidade: String(p?.cidade || "").trim(), uf: String(p?.estado || "").trim().toUpperCase(), safra,
        ref: RE_REF.test(ref) ? ref : mes, mes, venc,
        m: Number(f.numero_fatura) || i + 1,
        status, comAtraso: st === "paga_atraso", promessa: st === "promessa",
        promessaData: st === "promessa" && RE_ISO.test(String(f.promessa_data || "").slice(0, 10)) ? String(f.promessa_data).slice(0, 10) : null, valor,
        diasAtraso: status === "aberta" && venc && venc < hoje ? diasEntre(venc, hoje) : null,
        fraude, churn,
      });
    });
  }
  return out;
}

// ─── filtros ─────────────────────────────────────────────────────────────────
export type Periodo = "tudo" | "3m" | "6m" | "12m";
export const PERIODOS: { valor: Periodo; rotulo: string; meses: number }[] = [
  { valor: "tudo", rotulo: "Todo o histórico", meses: 0 },
  { valor: "3m", rotulo: "Últimos 3 meses", meses: 3 },
  { valor: "6m", rotulo: "Últimos 6 meses", meses: 6 },
  { valor: "12m", rotulo: "Últimos 12 meses", meses: 12 },
];
export type Janela = { de: string; ate: string }; // meses "YYYY-MM", inclusive

export function janelaDoPeriodo(periodo: Periodo, hoje: string, deslocar = 0): Janela | null {
  const n = PERIODOS.find(p => p.valor === periodo)?.meses || 0;
  if (!n) return null;
  const ate = somaMeses(hoje.slice(0, 7), -n * deslocar);
  return { de: somaMeses(ate, -(n - 1)), ate };
}

export const filtrarClientes = (fs: FaturaN[], safra: string, cidade: string, uf: string = TODAS) =>
  fs.filter(f =>
    (safra === TODAS || (safra === SEM_SAFRA ? f.safra === null : f.safra === safra)) &&
    (uf === TODAS || f.uf === uf) &&
    (cidade === TODAS || f.cidade === cidade));

export const filtrarJanela = (fs: FaturaN[], j: Janela | null) =>
  j ? fs.filter(f => f.mes >= j.de && f.mes <= j.ate) : fs;

// ─── 💰 resumo financeiro ───────────────────────────────────────────────────
export type Resumo = {
  faturas: number; faturado: number; ticket: number;
  pagas: number; recebido: number;
  abertas: number; aberto: number; clientesAberto: number;
  aVencer: number; vencido: number; vencidoAte30: number; vencido30: number; clientesVencido30: number;
  baseVencida: number; recebidoDaBaseVencida: number; taxaRecebimento: number | null;   // faturas já vencidas
  base30: number; inadimplencia30: number | null;                                        // faturas vencidas há +30 dias
  nBaseVencida: number; nBase30: number;
  recuperadas: number; valorRecuperado: number;
};

export function resumoFinanceiro(fs: FaturaN[], hoje: string): Resumo {
  const r: Resumo = {
    faturas: 0, faturado: 0, ticket: 0, pagas: 0, recebido: 0, abertas: 0, aberto: 0, clientesAberto: 0,
    aVencer: 0, vencido: 0, vencidoAte30: 0, vencido30: 0, clientesVencido30: 0,
    baseVencida: 0, recebidoDaBaseVencida: 0, taxaRecebimento: null, base30: 0, inadimplencia30: null,
    nBaseVencida: 0, nBase30: 0, recuperadas: 0, valorRecuperado: 0,
  };
  const cliAberto = new Set<number>(), cli30 = new Set<number>();
  const corte30 = somaDias(hoje, -30);
  for (const f of fs) {
    r.faturas++; r.faturado += f.valor;
    const jaVenceu = !!f.venc && f.venc < hoje;
    if (jaVenceu) { r.nBaseVencida++; r.baseVencida += f.valor; }
    if (f.venc && f.venc < corte30) { r.nBase30++; r.base30 += f.valor; }
    if (f.status === "paga") {
      r.pagas++; r.recebido += f.valor;
      if (jaVenceu) r.recebidoDaBaseVencida += f.valor;
      if (f.comAtraso) { r.recuperadas++; r.valorRecuperado += f.valor; }
    } else {
      r.abertas++; r.aberto += f.valor; cliAberto.add(f.pid);
      if (f.diasAtraso === null) r.aVencer += f.valor;
      else {
        r.vencido += f.valor;
        if (f.diasAtraso > 30) { r.vencido30 += f.valor; cli30.add(f.pid); } else r.vencidoAte30 += f.valor;
      }
    }
  }
  r.ticket = r.faturas ? r.faturado / r.faturas : 0;
  r.taxaRecebimento = pct(r.recebidoDaBaseVencida, r.baseVencida);
  r.inadimplencia30 = pct(r.vencido30, r.base30);
  r.clientesAberto = cliAberto.size; r.clientesVencido30 = cli30.size;
  return r;
}

// ─── 🎯 saúde da carteira (cada cliente em UM indicador) ────────────────────
export type Indicador = "adimplente" | "andamento" | "vencido" | "churn" | "fraude";
// ordem de prioridade da classificação (a 1ª que se aplica ganha)
export const PRIORIDADE: Indicador[] = ["fraude", "churn", "vencido", "adimplente", "andamento"];

// faturasAbertas / semValor: só para o detalhamento (quem tem saldo); não entram na classificação
export type ClienteSaude = { pid: number; nome: string; safra: string | null; valor: number; aberto: number; maiorAtraso: number; indicador: Indicador; faturasAbertas: number; semValor: number };

// Regra única da situação do cliente (Dashboard e Negociações usam a mesma):
//   fraude → churn → alguma fatura em aberto vencida há +30 dias → pagou M1..M3 → em andamento
export function indicadorDe(o: { fraude: boolean; churn: boolean; maiorAtraso: number; pagasNoCiclo: number }): Indicador {
  return o.fraude ? "fraude" : o.churn ? "churn" : o.maiorAtraso > 30 ? "vencido" : o.pagasNoCiclo === CICLO ? "adimplente" : "andamento";
}

export function classificarClientes(fs: FaturaN[]): ClienteSaude[] {
  const porCliente = new Map<number, FaturaN[]>();
  for (const f of fs) {
    if (!porCliente.has(f.pid)) porCliente.set(f.pid, []);
    porCliente.get(f.pid)!.push(f);
  }
  const out: ClienteSaude[] = [];
  for (const [pid, l] of porCliente) {
    const f0 = l[0];
    const maiorAtraso = Math.max(0, ...l.map(f => f.diasAtraso ?? 0));
    const pagasM = new Set(l.filter(f => f.status === "paga" && f.m >= 1 && f.m <= CICLO).map(f => f.m));
    const indicador = indicadorDe({ fraude: f0.fraude, churn: f0.churn, maiorAtraso, pagasNoCiclo: pagasM.size });
    out.push({
      pid, nome: f0.nome, safra: f0.safra, valor: f0.valor, maiorAtraso, indicador,
      aberto: l.reduce((s, f) => s + (f.status === "aberta" ? f.valor : 0), 0),
      faturasAbertas: l.filter(f => f.status === "aberta").length,
      semValor: l.filter(f => f.status === "aberta" && !(f.valor > 0)).length,
    });
  }
  return out;
}

export function contarSaude(cs: ClienteSaude[]) {
  const cont: Record<Indicador, { clientes: number; aberto: number }> = {
    adimplente: { clientes: 0, aberto: 0 }, andamento: { clientes: 0, aberto: 0 }, vencido: { clientes: 0, aberto: 0 },
    churn: { clientes: 0, aberto: 0 }, fraude: { clientes: 0, aberto: 0 },
  };
  for (const c of cs) { cont[c.indicador].clientes++; cont[c.indicador].aberto += c.aberto; }
  return { cont, total: cs.length };
}

// ─── 📅 vencimentos por data ────────────────────────────────────────────────
// ─── 🔎 pendências: só faturas com saldo em aberto (status aberta) ──────────
// "Saldo" = valor da fatura enquanto ela não está paga (a base não tem pagamento parcial).
// Fatura aberta sem valor conhecido (venda sem valor do plano) continua na lista, marcada
// como semValor — nunca é tratada como quitada. Ordem: maior saldo, maior atraso, nome.
export type Pendencia = { pid: number; nome: string; m: number; venc: string | null; diasAtraso: number | null; diasAte: number | null; valor: number; semValor: boolean; promessa: boolean };
export function pendenciasDe(fs: FaturaN[], hoje: string): Pendencia[] {
  return fs.filter(f => f.status === "aberta").map(f => ({
    pid: f.pid, nome: f.nome, m: f.m, venc: f.venc, diasAtraso: f.diasAtraso,
    diasAte: f.venc && f.venc >= hoje ? diasEntre(hoje, f.venc) : null,
    valor: f.valor, semValor: !(f.valor > 0), promessa: f.promessa,
  })).sort((a, b) => b.valor - a.valor || (b.diasAtraso ?? -1) - (a.diasAtraso ?? -1) || a.nome.localeCompare(b.nome, "pt-BR"));
}
export type LinhaVencimento = {
  data: string; tipo: "passado" | "hoje" | "futuro";
  clientes: number; faturas: number; valor: number; recebido: number; aberto: number;
  abertas: number;      // faturas ainda não pagas (inclui as de valor desconhecido)
  clientesAbertos: number; // clientes com alguma fatura em aberto nesta data
  taxa: number | null; // recebido ÷ valor — só datas que já venceram
  itens: Pendencia[];   // SÓ as faturas com saldo em aberto (as quitadas não entram)
};

export function porVencimento(fs: FaturaN[], hoje: string): LinhaVencimento[] {
  const m = new Map<string, FaturaN[]>();
  for (const f of fs) {
    if (!f.venc) continue;
    if (!m.has(f.venc)) m.set(f.venc, []);
    m.get(f.venc)!.push(f);
  }
  return Array.from(m.entries()).map(([data, l]) => {
    const recebido = l.reduce((s, f) => s + (f.status === "paga" ? f.valor : 0), 0);
    const valor = l.reduce((s, f) => s + f.valor, 0);
    const tipo = data < hoje ? "passado" : data === hoje ? "hoje" : "futuro";
    return {
      data, tipo, clientes: new Set(l.map(f => f.pid)).size, faturas: l.length, valor, recebido,
      aberto: valor - recebido, abertas: l.filter(f => f.status === "aberta").length, clientesAbertos: new Set(l.filter(f => f.status === "aberta").map(f => f.pid)).size, taxa: tipo === "passado" ? pct(recebido, valor) : null,
      itens: pendenciasDe(l, hoje),
    } as LinhaVencimento;
  });
}

// ─── 🔜 próximo vencimento: a 1ª data (hoje ou depois) com fatura em aberto ──
export type ProximoVencimento = { data: string; diasAte: number; clientes: number; faturas: number; valor: number; datasDepois: number };

export function proximoVencimento(fs: FaturaN[], hoje: string): ProximoVencimento | null {
  const futuras = fs.filter(f => f.status === "aberta" && f.venc && f.venc >= hoje);
  if (futuras.length === 0) return null;
  const data = futuras.reduce((m, f) => (f.venc! < m ? f.venc! : m), futuras[0].venc!);
  const doDia = futuras.filter(f => f.venc === data);
  return {
    data, diasAte: diasEntre(hoje, data),
    clientes: new Set(doDia.map(f => f.pid)).size, faturas: doDia.length,
    valor: doDia.reduce((s, f) => s + f.valor, 0),
    datasDepois: new Set(futuras.filter(f => f.venc! > data).map(f => f.venc)).size,
  };
}

// ─── ⏳ aging das faturas em aberto ──────────────────────────────────────────
export const FAIXAS_AGING = [
  { key: "avencer", rotulo: "A vencer", de: null as number | null, ate: null as number | null },
  { key: "1-7", rotulo: "1 a 7 dias", de: 1, ate: 7 },
  { key: "8-15", rotulo: "8 a 15 dias", de: 8, ate: 15 },
  { key: "16-30", rotulo: "16 a 30 dias", de: 16, ate: 30 },
  { key: "31-60", rotulo: "31 a 60 dias", de: 31, ate: 60 },
  { key: "61-90", rotulo: "61 a 90 dias", de: 61, ate: 90 },
  { key: "90+", rotulo: "Mais de 90 dias", de: 91, ate: Infinity },
] as const;
export type FaixaAging = { key: string; rotulo: string; clientes: number; faturas: number; valor: number };

export const faixaDe = (diasAtraso: number | null) =>
  diasAtraso === null || diasAtraso <= 0 ? "avencer"
    : (FAIXAS_AGING.find(fx => fx.de !== null && diasAtraso >= fx.de && diasAtraso <= (fx.ate as number))?.key || "90+");

export function aging(fs: FaturaN[]): FaixaAging[] {
  const acc = new Map<string, { cli: Set<number>; faturas: number; valor: number }>();
  for (const fx of FAIXAS_AGING) acc.set(fx.key, { cli: new Set(), faturas: 0, valor: 0 });
  for (const f of fs) {
    if (f.status !== "aberta") continue;
    const a = acc.get(faixaDe(f.diasAtraso))!;
    a.cli.add(f.pid); a.faturas++; a.valor += f.valor;
  }
  return FAIXAS_AGING.map(fx => { const a = acc.get(fx.key)!; return { key: fx.key, rotulo: fx.rotulo, clientes: a.cli.size, faturas: a.faturas, valor: a.valor }; });
}

// ─── 📈 série mensal (por MÊS DE VENCIMENTO) ────────────────────────────────
//  consolidado = todas as faturas do mês já passaram 30 dias do vencimento
//  parcial     = o mês já começou a vencer, mas ainda não consolidou
//  futuro      = nenhuma fatura do mês venceu ainda
export type Situacao = "consolidado" | "parcial" | "futuro";
export type Mes = {
  mes: string; situacao: Situacao;
  pagas: number; ate30: number; mais30: number; total: number;        // quantidade de faturas
  vPagas: number; vAte30: number; vMais30: number; vTotal: number;    // valores
  taxa: number | null; // pagas ÷ total (quantidade)
};

// 📈 taxa de pagamento consolidada: média simples das taxas (pagas ÷ total, em quantidade)
// dos meses CONSOLIDADOS (30+ dias depois do fim do mês). Parciais e futuros ficam fora
// da média, do melhor e do pior mês. É a mesma conta do gráfico "Taxa de pagamento".
export type TaxaConsolidada = { media: number | null; ultimo: Mes | null; melhor: Mes | null; pior: Mes | null; consolidados: number; parciais: number };
export function taxaConsolidada(meses: Mes[]): TaxaConsolidada {
  const consol = meses.filter(m => m.situacao === "consolidado" && m.taxa !== null);
  const parciais = meses.filter(m => m.situacao === "parcial" && m.taxa !== null).length;
  if (consol.length === 0) return { media: null, ultimo: null, melhor: null, pior: null, consolidados: 0, parciais };
  return {
    media: consol.reduce((s, m) => s + (m.taxa as number), 0) / consol.length,
    ultimo: consol[consol.length - 1],
    melhor: consol.reduce((a, b) => ((b.taxa as number) > (a.taxa as number) ? b : a)),
    pior: consol.reduce((a, b) => ((b.taxa as number) < (a.taxa as number) ? b : a)),
    consolidados: consol.length, parciais,
  };
}

export const situacaoDoMes = (mes: string, hoje: string): Situacao =>
  `${mes}-01` > hoje ? "futuro" : somaDias(fimDoMes(mes), 30) < hoje ? "consolidado" : "parcial";

export function serieMensal(fs: FaturaN[], hoje: string): Mes[] {
  const m = new Map<string, Mes>();
  for (const f of fs) {
    let r = m.get(f.mes);
    if (!r) {
      r = { mes: f.mes, situacao: situacaoDoMes(f.mes, hoje), pagas: 0, ate30: 0, mais30: 0, total: 0, vPagas: 0, vAte30: 0, vMais30: 0, vTotal: 0, taxa: null };
      m.set(f.mes, r);
    }
    r.total++; r.vTotal += f.valor;
    if (f.status === "paga") { r.pagas++; r.vPagas += f.valor; }
    else if ((f.diasAtraso ?? 0) > 30) { r.mais30++; r.vMais30 += f.valor; }
    else { r.ate30++; r.vAte30 += f.valor; }
  }
  const lista = Array.from(m.values()).sort((a, b) => a.mes.localeCompare(b.mes));
  for (const r of lista) r.taxa = r.situacao === "futuro" ? null : pct(r.pagas, r.total);
  return lista;
}

// ─── 🌾 desempenho por safra (M1..M3 = CICLO) ───────────────────────────────
//  Elegível para Mk = tem a fatura Mk e ela já venceu (ou já foi paga).
//  % da etapa = pagas ÷ elegíveis. Fatura que ainda não venceu NÃO conta como falha.
//  Ciclo concluído = M1..M3 pagas ÷ clientes elegíveis para a M3 (última do ciclo).
export type EtapaSafra = { k: number; elegiveis: number; pagas: number; pct: number | null };
export type LinhaSafra = { safra: string; clientes: number; etapas: EtapaSafra[]; cicloElegiveis: number; ciclo: number; pctCiclo: number | null };

export function matrizSafra(fs: FaturaN[], hoje: string): LinhaSafra[] {
  const porSafra = new Map<string, Map<number, FaturaN[]>>();
  for (const f of fs) {
    const s = f.safra ?? SEM_SAFRA;
    if (!porSafra.has(s)) porSafra.set(s, new Map());
    const c = porSafra.get(s)!;
    if (!c.has(f.pid)) c.set(f.pid, []);
    c.get(f.pid)!.push(f);
  }
  const linhas: LinhaSafra[] = [];
  for (const [safra, clientes] of porSafra) {
    const etapas: EtapaSafra[] = ETAPAS.map(k => ({ k, elegiveis: 0, pagas: 0, pct: null }));
    let cicloElegiveis = 0, ciclo = 0;
    for (const l of clientes.values()) {
      const pagasM = new Set<number>();
      let elegivelUltima = false;
      for (const e of etapas) {
        const f = l.find(x => x.m === e.k);
        if (!f) continue;
        const elegivel = f.status === "paga" || (!!f.venc && f.venc < hoje);
        if (!elegivel) continue;
        e.elegiveis++;
        if (f.status === "paga") { e.pagas++; pagasM.add(e.k); }
        if (e.k === CICLO) elegivelUltima = true;
      }
      if (elegivelUltima) { cicloElegiveis++; if (pagasM.size === CICLO) ciclo++; }
    }
    for (const e of etapas) e.pct = pct(e.pagas, e.elegiveis);
    linhas.push({ safra, clientes: clientes.size, etapas, cicloElegiveis, ciclo, pctCiclo: pct(ciclo, cicloElegiveis) });
  }
  // mais nova primeiro; "sem safra" no fim
  return linhas.sort((a, b) => (a.safra === SEM_SAFRA ? 1 : b.safra === SEM_SAFRA ? -1 : b.safra.localeCompare(a.safra)));
}

// ─── ⭐ destaques (só o que dá pra calcular com segurança) ───────────────────
export function destaques(meses: Mes[], safras: LinhaSafra[], fs: FaturaN[], resumo: Resumo, hoje: string) {
  const consol = meses.filter(m => m.situacao === "consolidado" && m.total >= 20);
  const melhorMes = consol.length ? consol.reduce((a, b) => ((b.taxa ?? 0) > (a.taxa ?? 0) ? b : a)) : null;
  const comInad = consol.filter(m => m.vMais30 > 0);
  const piorMes = comInad.length ? comInad.reduce((a, b) => (b.vMais30 > a.vMais30 ? b : a)) : null;
  const safrasOk = safras.filter(s => s.safra !== SEM_SAFRA && s.cicloElegiveis >= 20 && s.pctCiclo !== null);
  const melhorSafra = safrasOk.length ? safrasOk.reduce((a, b) => ((b.pctCiclo ?? 0) > (a.pctCiclo ?? 0) ? b : a)) : null;
  const ate7 = somaDias(hoje, 7);
  const prox = fs.filter(f => f.status === "aberta" && f.venc && f.venc >= hoje && f.venc <= ate7);
  const ultimos = meses.filter(m => m.situacao === "consolidado" && m.total >= 20).slice(-2);
  const tendencia = ultimos.length === 2 && ultimos[0].taxa !== null && ultimos[1].taxa !== null
    ? { de: ultimos[0], para: ultimos[1], pp: (ultimos[1].taxa! - ultimos[0].taxa!) * 100 } : null;
  return {
    melhorMes, piorMes, melhorSafra, tendencia,
    vence7: { valor: prox.reduce((s, f) => s + f.valor, 0), clientes: new Set(prox.map(f => f.pid)).size, faturas: prox.length },
    atraso30: { valor: resumo.vencido30, clientes: resumo.clientesVencido30 },
    recuperacao: { faturas: resumo.recuperadas, valor: resumo.valorRecuperado, pctDasPagas: pct(resumo.recuperadas, resumo.pagas) },
  };
}

// ─── safras disponíveis (filtro) ────────────────────────────────────────────
export function opcoesSafra(fs: FaturaN[]) {
  const s = new Set<string>();
  let sem = false;
  for (const f of fs) { if (f.safra) s.add(f.safra); else sem = true; }
  return { safras: Array.from(s).sort((a, b) => b.localeCompare(a)), temSemSafra: sem };
}
export function opcoesUf(fs: FaturaN[]) {
  const u = new Set<string>();
  for (const f of fs) if (f.uf) u.add(f.uf);
  return Array.from(u).sort((a, b) => a.localeCompare(b, "pt-BR"));
}
export function opcoesCidade(fs: FaturaN[], uf: string = TODAS) {
  if (uf !== TODAS) fs = fs.filter(f => f.uf === uf);
  const c = new Map<string, Set<number>>();
  for (const f of fs) { if (!f.cidade) continue; if (!c.has(f.cidade)) c.set(f.cidade, new Set()); c.get(f.cidade)!.add(f.pid); }
  return Array.from(c.entries()).sort((a, b) => a[0].localeCompare(b[0], "pt-BR")).map(([nome]) => nome);
}


// ═══════════════════════════════════════════════════════════════════════════
// 🧭 CENTRAL DE COBRANÇA (v3) — desempenho, recuperação e vencimentos próximos
// ═══════════════════════════════════════════════════════════════════════════

// 🎯 desempenho da carteira (definições propostas — validar com a operação):
//   conversão  = adimplentes ÷ total de clientes classificados
//   máx. cesta = (adimplentes + em andamento) ÷ total  → teto teórico, NÃO previsão
//   potencial  = máx. cesta − conversão, em pontos percentuais
export function desempenhoCarteira(cont: Record<Indicador, { clientes: number }>) {
  const total = (Object.values(cont) as { clientes: number }[]).reduce((s, c) => s + c.clientes, 0);
  const adimplentes = cont.adimplente.clientes, andamento = cont.andamento.clientes;
  const conversao = total ? adimplentes / total : null;
  const maxima = total ? (adimplentes + andamento) / total : null;
  return { total, adimplentes, andamento, conversao, maxima, potencialPP: conversao === null || maxima === null ? null : (maxima - conversao) * 100 };
}

// 📅 janelas de vencimento das faturas EM ABERTO (planejamento do dia)
export type JanelaVenc = "hoje" | "amanha" | "prox7" | "atrasados";
export const JANELAS_VENC: { k: JanelaVenc; rotulo: string }[] = [
  { k: "atrasados", rotulo: "Atrasados" }, { k: "hoje", rotulo: "Hoje" }, { k: "amanha", rotulo: "Amanhã" }, { k: "prox7", rotulo: "Próximos 7 dias" },
];
export function naJanela(f: FaturaN, j: JanelaVenc, hoje: string) {
  if (f.status !== "aberta" || !f.venc) return false;
  if (j === "atrasados") return f.venc < hoje;
  if (j === "hoje") return f.venc === hoje;
  if (j === "amanha") return f.venc === somaDias(hoje, 1);
  return f.venc >= hoje && f.venc <= somaDias(hoje, 7); // hoje + 7 dias corridos
}
type Soma = { clientes: number; faturas: number; valor: number };
const somar = (fs: FaturaN[]): Soma => ({ clientes: new Set(fs.map(f => f.pid)).size, faturas: fs.length, valor: fs.reduce((s, f) => s + f.valor, 0) });
export function janelasVencimento(fs: FaturaN[], hoje: string): Record<JanelaVenc, Soma> {
  const out = {} as Record<JanelaVenc, Soma>;
  for (const { k } of JANELAS_VENC) out[k] = somar(fs.filter(f => naJanela(f, k, hoje)));
  return out;
}

// 💰 valores EM ABERTO agrupados (central de recuperação). Total = "Em aberto" do resumo.
export type Agrupamento = "vencimento" | "mes" | "safra" | "uf";
export type ClienteAberto = { pid: number; nome: string; faturas: number; valor: number; maiorAtraso: number };
export type GrupoAberto = { chave: string; clientes: number; faturas: number; valor: number; pct: number; maiorAtraso: number; itens: ClienteAberto[] };
export function agruparAberto(fs: FaturaN[], por: Agrupamento): GrupoAberto[] {
  const abertas = fs.filter(f => f.status === "aberta");
  const total = abertas.reduce((s, f) => s + f.valor, 0);
  const g = new Map<string, FaturaN[]>();
  for (const f of abertas) {
    const k = por === "vencimento" ? (f.venc || "sem data") : por === "mes" ? f.mes : por === "safra" ? (f.safra || SEM_SAFRA) : (f.uf || "sem UF");
    if (!g.has(k)) g.set(k, []);
    g.get(k)!.push(f);
  }
  return Array.from(g.entries()).map(([chave, l]) => {
    const pc = new Map<number, ClienteAberto>();
    for (const f of l) {
      const c = pc.get(f.pid) || { pid: f.pid, nome: f.nome, faturas: 0, valor: 0, maiorAtraso: 0 };
      c.faturas++; c.valor += f.valor; c.maiorAtraso = Math.max(c.maiorAtraso, f.diasAtraso ?? 0);
      pc.set(f.pid, c);
    }
    const soma = somar(l);
    return { chave, ...soma, pct: total ? soma.valor / total : 0, maiorAtraso: Math.max(0, ...l.map(f => f.diasAtraso ?? 0)),
      itens: Array.from(pc.values()).sort((a, b) => b.valor - a.valor || a.nome.localeCompare(b.nome, "pt-BR")) };
  });
}

// 🤝 recuperação: só o que é CONFIRMADO conta como recuperado. Promessa ≠ pagamento.
export function recuperacao(fs: FaturaN[], hoje: string) {
  const recuperadas = fs.filter(f => f.status === "paga" && f.comAtraso);
  const promessas = fs.filter(f => f.status === "aberta" && f.promessa);
  const vencidas = promessas.filter(f => f.promessaData !== null && f.promessaData < hoje);
  return { recuperadas: somar(recuperadas), promessasAtivas: somar(promessas.filter(f => !vencidas.includes(f))), promessasVencidas: somar(vencidas),
    listas: { recuperadas, promessasAtivas: promessas.filter(f => !vencidas.includes(f)), promessasVencidas: vencidas } };
}

// ─── % pago para exibir ─────────────────────────────────────────────────────
// Com saldo em aberto nunca aparece "100%": ganha 1 casa quando arredondaria para 100 e,
// se ainda assim der 100,0, mostra "99,9%". Só muda a apresentação; o valor calculado é o mesmo.
export function fmtPctPago(p: number | null, aberto: number): string {
  if (p === null || !isFinite(p)) return "—";
  const f = (v: number, c: number) => `${(v * 100).toLocaleString("pt-BR", { maximumFractionDigits: c, minimumFractionDigits: c })}%`;
  if (aberto <= 0 || p * 100 < 99.5) return f(p, 0);
  return p * 100 < 99.95 ? f(p, 1) : "99,9%";
}

// ═══════════════════════════════════════════════════════════════════════════
// Cobrança › Acompanhamento de vendas (aba "Do CRM" de Negociações) — regras puras
// ───────────────────────────────────────────────────────────────────────────
// 10/12/2026 (v1): a situação da venda usa a MESMA regra do Dashboard (indicadorDe):
//   fraude → churn → fatura em aberto vencida há +30 dias ("Inadimplente") →
//   pagou M1..M3 ("Adimplente") → "Em andamento".
// Aplicada às faturas que esta tela já monta (planilha + faturas geradas pelo ciclo).
// Nada aqui muda o valor em aberto: ele continua vindo da regra da própria tela.
// ═══════════════════════════════════════════════════════════════════════════
export type SituacaoVenda = Indicador; // "adimplente" | "andamento" | "vencido" | "churn" | "fraude"

// status que a regra do Dashboard considera pago / em aberto (os demais não entram na classificação)
export const STATUS_PAGOS = new Set(["paga", "paga_atraso"]);
export const STATUS_ABERTOS = new Set(["pendente", "atrasada", "promessa"]);

export type FaturaAcomp = {
  numero_fatura?: number | null;
  data_vencimento: Date | null;
  status_visual: string;
  dias_atraso: number;
  valor: number;
  suspensao_fraude?: boolean | null;
  churn?: boolean | null;
};

export const SITUACOES: { k: SituacaoVenda; rotulo: string }[] = [
  { k: "adimplente", rotulo: "Adimplente" },
  { k: "andamento", rotulo: "Em andamento" },
  { k: "vencido", rotulo: "Inadimplente" },
  { k: "churn", rotulo: "Churn" },
  { k: "fraude", rotulo: "Fraude" },
];
export const rotuloSituacao = (s: SituacaoVenda) => SITUACOES.find(x => x.k === s)?.rotulo || s;

export const inicioDoDia = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };

export function situacaoDaVenda(fs: FaturaAcomp[]): SituacaoVenda {
  const fraude = fs.some(f => simSN(f.suspensao_fraude));
  const churn = fs.some(f => simSN(f.churn));
  let maiorAtraso = 0;
  const pagas = new Set<number>();
  for (const f of fs) {
    if (STATUS_ABERTOS.has(f.status_visual) && f.dias_atraso > maiorAtraso) maiorAtraso = f.dias_atraso;
    const m = Number(f.numero_fatura);
    if (STATUS_PAGOS.has(f.status_visual) && m >= 1 && m <= CICLO) pagas.add(m);
  }
  return indicadorDe({ fraude, churn, maiorAtraso, pagasNoCiclo: pagas.size });
}

export type EstadoM = "paga" | "aberta" | "vencida" | "inexistente";
export type EtapaCiclo<F> = { m: number; estado: EstadoM; fatura: F | null };

// M1..M3: paga (verde) · em aberto e ainda não venceu, inclusive hoje (âmbar) · vencida (vermelho) · não existe (cinza)
export function cicloDaVenda<F extends FaturaAcomp>(fs: F[], hoje: Date): EtapaCiclo<F>[] {
  const h = inicioDoDia(hoje).getTime();
  return Array.from({ length: CICLO }, (_, i) => {
    const m = i + 1;
    const f = fs.find(x => Number(x.numero_fatura) === m) || null;
    if (!f) return { m, estado: "inexistente" as EstadoM, fatura: null };
    if (STATUS_PAGOS.has(f.status_visual)) return { m, estado: "paga" as EstadoM, fatura: f };
    const v = f.data_vencimento ? inicioDoDia(f.data_vencimento).getTime() : null;
    return { m, estado: (v != null && v < h ? "vencida" : "aberta") as EstadoM, fatura: f };
  });
}

export type TomData = "futuro" | "hoje" | "vencido";
// Data mostrada embaixo do valor em aberto: a MAIS ANTIGA entre as faturas em aberto.
// semData = há débito mas nenhuma das faturas em aberto tem data.
export function vencimentoEmAberto(abertas: { data_vencimento: Date | null }[], hoje: Date): { data: Date | null; tom: TomData | null; semData: boolean } {
  if (abertas.length === 0) return { data: null, tom: null, semData: false };
  const datas = abertas.map(f => f.data_vencimento).filter((d): d is Date => !!d && !isNaN(d.getTime()));
  if (datas.length === 0) return { data: null, tom: null, semData: true };
  const data = datas.reduce((a, b) => (b.getTime() < a.getTime() ? b : a));
  const d = inicioDoDia(data).getTime(), h = inicioDoDia(hoje).getTime();
  return { data, tom: d < h ? "vencido" : d === h ? "hoje" : "futuro", semData: false };
}

// Coluna "Em aberto" do Acompanhamento: só a fatura em aberto (pendente, atrasada ou promessa)
// com vencimento mais antigo. Não soma. Sem data vai para o fim; empate de data → menor nº de fatura.
export function faturaEmAbertoMaisAntiga<F extends { status_visual: string; data_vencimento: Date | null; valor: number | null; numero_fatura?: number | null }>(
  faturas: F[], hoje: Date,
): { fatura: F; valor: number | null; data: Date | null; tom: TomData | null; semData: boolean } | null {
  const ok = (d: Date | null) => !!d && !isNaN(d.getTime());
  const abertas = faturas.filter(f => STATUS_ABERTOS.has(f.status_visual));
  if (abertas.length === 0) return null;
  const ord = [...abertas].sort((a, b) => {
    const da = ok(a.data_vencimento) ? a.data_vencimento!.getTime() : Infinity;
    const db = ok(b.data_vencimento) ? b.data_vencimento!.getTime() : Infinity;
    return da !== db ? da - db : (a.numero_fatura ?? 99) - (b.numero_fatura ?? 99);
  });
  const f = ord[0];
  if (!ok(f.data_vencimento)) return { fatura: f, valor: f.valor, data: null, tom: null, semData: true };
  const d = inicioDoDia(f.data_vencimento!).getTime(), h = inicioDoDia(hoje).getTime();
  return { fatura: f, valor: f.valor, data: f.data_vencimento, tom: d < h ? "vencido" : d === h ? "hoje" : "futuro", semData: false };
}

export const contarSituacoes = (lista: { situacaoVenda: SituacaoVenda }[]) => {
  const n: Record<SituacaoVenda, number> = { adimplente: 0, andamento: 0, vencido: 0, churn: 0, fraude: 0 };
  for (const c of lista) n[c.situacaoVenda]++;
  return n;
};
