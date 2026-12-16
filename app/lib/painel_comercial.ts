// ═══════════════════════════════════════════════════════════════════════════
// Painel Executivo Comercial — regras de negócio (funções puras, sem Supabase)
// 10/12/2026
//
// Tudo o que o painel calcula sai daqui, para que as regras fiquem num lugar só
// e possam ser testadas (node --test testes/painel_comercial.test.mjs).
//
// REGRAS OFICIAIS ADOTADAS (ver relatório em documentacao/painel-executivo-comercial.md)
//  • Instalação concluída = status atual INSTALADA ou BACKLOG, contada no dia de
//    data_instalacao (mesma regra de comissão/metas: recalcular_comissoes e
//    statusContaComoInstalada). Venda que virou churn/cancelada depois sai da contagem.
//  • "Aprovada para instalação" (chave interna biometria_ok; antes exibida como
//    "Biometria OK") = PRIMEIRA vez que a venda entra na etapa aprovada (Aguardando
//    instalação / Instalada / Backlog) vinda de uma etapa anterior, segundo o
//    histórico de status (proposta_logs). Conta no dia do evento (fuso de Brasília)
//    e continua contada mesmo que a venda avance, seja cancelada ou volte de etapa.
//  • Proposta cadastrada = data_proposta ("Data da venda"; igual ao dia do lançamento),
//    sem as EXCLUÍDAS.
//  • Situação da carteira = propostas cadastradas no período, pelo status ATUAL.
//  • Datas operacionais no fuso America/Sao_Paulo.
// ═══════════════════════════════════════════════════════════════════════════

export const FUSO = "America/Sao_Paulo";

// ─── datas (sempre strings "AAAA-MM-DD") ────────────────────────────────────
const fmtDia = new Intl.DateTimeFormat("en-CA", { timeZone: FUSO, year: "numeric", month: "2-digit", day: "2-digit" });
/** Dia operacional (Brasília) de um instante. */
export function diaOperacional(instante: string | number | Date | null | undefined): string | null {
  if (instante === null || instante === undefined || instante === "") return null;
  const d = instante instanceof Date ? instante : new Date(instante);
  if (isNaN(d.getTime())) return null;
  return fmtDia.format(d);
}
export const hojeOperacional = (agora: Date = new Date()) => diaOperacional(agora) as string;
const paraUTC = (dia: string) => { const [a, m, d] = dia.split("-").map(Number); return Date.UTC(a, m - 1, d); };
const deUTC = (t: number) => new Date(t).toISOString().slice(0, 10);
export const somaDias = (dia: string, n: number) => deUTC(paraUTC(dia) + n * 86400000);
export const diasNoMes = (mes: string) => { const [a, m] = mes.split("-").map(Number); return new Date(Date.UTC(a, m, 0)).getUTCDate(); };
export const inicioDoMes = (mes: string) => `${mes}-01`;
export const fimDoMes = (mes: string) => `${mes}-${String(diasNoMes(mes)).padStart(2, "0")}`;
export const mesDe = (dia: string) => dia.slice(0, 7);
export function somaMeses(mes: string, n: number): string {
  const [a, m] = mes.split("-").map(Number);
  const t = a * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}
/** Dia da semana ISO: 1 = segunda … 7 = domingo. */
export const diaSemanaISO = (dia: string) => { const w = new Date(paraUTC(dia)).getUTCDay(); return w === 0 ? 7 : w; };
export function diasEntre(de: string, ate: string): string[] {
  const out: string[] = [];
  for (let d = de; d <= ate; d = somaDias(d, 1)) out.push(d);
  return out;
}
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const MESES_CURTOS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
export const nomeMes = (mes: string) => { const [a, m] = mes.split("-").map(Number); const n = MESES[m - 1]; return `${n.charAt(0).toUpperCase()}${n.slice(1)}/${a}`; };
export const diaCurto = (dia: string) => `${dia.slice(8, 10)}/${MESES_CURTOS[Number(dia.slice(5, 7)) - 1]}`;
export const dataBR = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}`;
const DIAS_SEMANA = ["segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado", "domingo"];
export const dataPorExtenso = (dia: string) => `${DIAS_SEMANA[diaSemanaISO(dia) - 1]}, ${Number(dia.slice(8, 10))} de ${MESES[Number(dia.slice(5, 7)) - 1]} de ${dia.slice(0, 4)}`;

// ─── status ─────────────────────────────────────────────────────────────────
export type Grupo =
  | "INSTALADA" | "AGUARDANDO_INST" | "BIOMETRIA" | "AUDITORIA" | "PENDENTE"
  | "A_CANCELAR" | "CANCELADA" | "CHURN" | "EXCLUIDA" | "OUTROS";

export const normStatus = (s: unknown) => String(s ?? "").trim().toUpperCase().replace(/\s+/g, " ");

const MAPA_STATUS: Record<string, Grupo> = {
  "INSTALADA": "INSTALADA", "BACKLOG": "INSTALADA",
  "AGUARDANDO INSTALAÇÃO": "AGUARDANDO_INST", "AGUARDANDO INSTALACAO": "AGUARDANDO_INST",
  "AGUARDANDO BIOMETRIA": "BIOMETRIA",
  "AGUARDANDO AUDITORIA": "AUDITORIA", "AUDITADA": "AUDITORIA",
  "EM TRATATIVA": "PENDENTE", "EM TRATATIVA INTERNAMENTE": "PENDENTE", "PENDENTE": "PENDENTE", "PENDENCIADA": "PENDENTE",
  "NOVA": "PENDENTE", "CADASTRO V.TAL": "PENDENTE", "ERRO ENVIO SERASA": "PENDENTE", "ANÁLISE DE RECOMPRA": "PENDENTE", "": "PENDENTE",
  "GROSS A CANCELAR": "A_CANCELAR",
  "CANCELADA": "CANCELADA", "CANCELADA INTERNAMENTE": "CANCELADA", "CANCELADA EXTERNAMENTE": "CANCELADA", "REPROVADA": "CANCELADA",
  "CHURN": "CHURN", "CHURN VOLUNTÁRIO": "CHURN", "CHURN INVOLUNTÁRIO": "CHURN",
  "EXCLUÍDA": "EXCLUIDA", "EXCLUIDA": "EXCLUIDA",
};
/** Grupo da carteira (mutuamente exclusivo). Status sem regra conhecida (ex.: "BACK LOG", "FRAUDE INST") ficam em OUTROS, visíveis. */
export const grupoDe = (status: unknown): Grupo => MAPA_STATUS[normStatus(status)] ?? "OUTROS";

/** Mesma regra de statusContaComoInstalada (inicio_por_cargo.ts) e de recalcular_comissoes. */
export const contaComoInstalada = (status: unknown) => { const s = normStatus(status); return s === "INSTALADA" || s === "BACKLOG"; };

/**
 * Etapa "aprovada" (venda liberada para instalação). Entrar nela pela 1ª vez = evento
 * "Aprovada para instalação" (chave interna biometria_ok). NÃO prova biometria realizada:
 * parte das vendas vai da auditoria direto para Aguardando instalação. A operação ainda
 * precisa confirmar se esse evento equivale a "Biometria OK".
 */
const ETAPA_APROVADA = new Set(["AGUARDANDO INSTALAÇÃO", "AGUARDANDO INSTALACAO", "INSTALADA", "INSTALADO", "BACKLOG", "BACK LOG"]);
export const etapaAprovada = (status: unknown) => ETAPA_APROVADA.has(normStatus(status));

export const GRUPOS_ORDEM: Grupo[] = ["INSTALADA", "AGUARDANDO_INST", "BIOMETRIA", "AUDITORIA", "PENDENTE", "A_CANCELAR", "CANCELADA", "CHURN", "OUTROS"];
export const GRUPO_INFO: Record<Grupo, { rotulo: string; natureza: "convertido" | "andamento" | "perdido" | "fora" | "revisar" }> = {
  INSTALADA: { rotulo: "Instaladas", natureza: "convertido" },
  AGUARDANDO_INST: { rotulo: "Aguardando instalação", natureza: "andamento" },
  BIOMETRIA: { rotulo: "Aguardando biometria", natureza: "andamento" },
  AUDITORIA: { rotulo: "Auditoria", natureza: "andamento" },
  PENDENTE: { rotulo: "Pendentes", natureza: "andamento" },
  A_CANCELAR: { rotulo: "A cancelar", natureza: "perdido" },
  CANCELADA: { rotulo: "Canceladas", natureza: "perdido" },
  CHURN: { rotulo: "Churn", natureza: "perdido" },
  EXCLUIDA: { rotulo: "Excluídas", natureza: "fora" },
  OUTROS: { rotulo: "Outros status", natureza: "revisar" },
};

// ─── dados de entrada ───────────────────────────────────────────────────────
export type PropostaPainel = {
  id: number;
  created_at: string;
  updated_at?: string | null;
  data_proposta?: string | null;
  data_instalacao?: string | null;
  vendedor?: string | null;
  criado_por?: string | null;          // e-mail interno de quem lançou (escopo de acesso)
  status_venda?: string | null;
  pdv_id?: number | null;
  equipe_id_criador?: number | null;
  equipe_comercial_id?: number | null;
};
export type LogStatus = { proposta_id: number; created_at: string; de: string | null; para: string | null };
export type Usuario = { id: number; email?: string | null; nome?: string | null; ativo?: boolean | null; fila_id?: number | null };
export type CategoriaEquipe = "equipe" | "indicacao" | "parceiro" | "nao_comercial";
export type Equipe = { id: number; nome: string; equipe_id?: number | null; ativo?: boolean | null; responsavel_usuario_id?: number | null; categoria_comercial?: CategoriaEquipe | null };
export type Parceiro = { usuario_id: number | null; apelidos?: string[] | null; ativo?: boolean | null };
export type TipoMeta = "biometria_ok" | "instalacoes";
export type Metrica = TipoMeta | "propostas";
export type MetaComercial = {
  id?: number;
  competencia: string;               // "AAAA-MM-01"
  pdv_id: number | null;
  equipe_comercial_id: number | null;
  tipo: TipoMeta;
  valor: number;
  dias_semana: number[];             // ISO 1..7
  dias_nao_produtivos: string[];     // "AAAA-MM-DD"
  atualizado_por?: string | null;
  updated_at?: string | null;
};
export const DIAS_SEMANA_PADRAO = [1, 2, 3, 4, 5, 6]; // segunda a sábado (domingo quase sem produção no histórico)

export const ROTULO_METRICA: Record<Metrica, string> = {
  propostas: "Propostas cadastradas", biometria_ok: "Aprovadas para instalação", instalacoes: "Instalações concluídas",
};

// ─── categoria das equipes (filas) ──────────────────────────────────────────
const semAcento = (s: unknown) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
/**
 * Categoria persistida na tabela comercial_categorias_filas (migration 20261210), trazida
 * para `categoria_comercial` pelo carregamento. Enquanto a migration não for aplicada (ou
 * para uma fila nova ainda sem categoria), usa a classificação provisória pelo nome da
 * fila. `provisoria` indica qual das duas foi usada.
 */
export function categoriaDaEquipe(e: Pick<Equipe, "nome" | "categoria_comercial">): { categoria: CategoriaEquipe; provisoria: boolean } {
  if (e.categoria_comercial) return { categoria: e.categoria_comercial, provisoria: false };
  const n = semAcento(e.nome);
  if (n.startsWith("indicador") || n.startsWith("indicac")) return { categoria: "indicacao", provisoria: true };
  if (n.startsWith("parceiro")) return { categoria: "parceiro", provisoria: true };
  if (["cobranca", "suporte", "instalacao", "rh", "back office", "backoffice"].includes(n)) return { categoria: "nao_comercial", provisoria: true };
  return { categoria: "equipe", provisoria: true };
}

// ─── identidade comercial (elegibilidade — regra central) ──────────────────
export type Canal = "equipe" | "parceiro" | "indicacao";
export type Pessoa = {
  chave: string;                 // "u:<id>" para usuário cadastrado; "t:<texto>" para nome livre
  usuarioId: number | null;
  nome: string;
  equipeId: number | null;       // equipe ATUAL do cadastro (para exibir no ranking)
  parceiro: boolean;
  elegivel: boolean;             // entra no ranking/Top 10
  motivo: "elegivel" | "parceiro" | "sem_equipe" | "sem_cadastro" | "equipe_nao_comercial";
};

export type Contexto = {
  usuarios: Usuario[];
  equipes: Equipe[];
  parceiros: Parceiro[] | null;   // null = tabela comercial_parceiros indisponível
};

export type Identificador = {
  pessoa: (vendedor: string | null | undefined) => Pessoa;
  canalDaProposta: (p: PropostaPainel) => { canal: Canal; equipeId: number | null };
  categoria: (equipeId: number | null | undefined) => CategoriaEquipe | null;
  classificacaoProvisoria: boolean;
};

/**
 * Regra ÚNICA de elegibilidade e de canal. Usada pelo ranking, pelo Top 10 e pela
 * tabela de equipes — não duplicar estas condições em componentes.
 *  • Vendedor identificado como no gatilho preencher_hierarquia_proposta: e-mail, depois nome.
 *  • Elegível ao ranking: usuário cadastrado, com equipe (fila) de categoria "equipe",
 *    e não cadastrado como parceiro.
 *  • Parceiro: comercial_parceiros (usuário + apelidos históricos). Sem a tabela, usa
 *    a categoria "parceiro" da fila do usuário.
 *  • Indicação: sem usuário cadastrado, sem equipe, ou em fila de indicação.
 */
export function criarIdentificador(ctx: Contexto): Identificador {
  const porEmail = new Map<string, Usuario>(), porNome = new Map<string, Usuario>();
  for (const u of ctx.usuarios) {
    const e = String(u.email ?? "").trim().toLowerCase(); if (e && !porEmail.has(e)) porEmail.set(e, u);
    const n = String(u.nome ?? "").trim().toLowerCase(); if (n && !porNome.has(n)) porNome.set(n, u);
  }
  const eqs = new Map<number, Equipe>(ctx.equipes.map(e => [Number(e.id), e]));
  let provisoria = false;
  const catCache = new Map<number, CategoriaEquipe>();
  const categoria = (id: number | null | undefined): CategoriaEquipe | null => {
    if (id === null || id === undefined) return null;
    const k = Number(id);
    if (catCache.has(k)) return catCache.get(k)!;
    const e = eqs.get(k);
    if (!e) return null;
    const c = categoriaDaEquipe(e);
    if (c.provisoria) provisoria = true;
    catCache.set(k, c.categoria);
    return c.categoria;
  };
  const parceiroIds = new Set<number>(), parceiroApelidos = new Set<string>();
  for (const p of ctx.parceiros ?? []) {
    if (p.ativo === false) continue;
    if (p.usuario_id !== null && p.usuario_id !== undefined) parceiroIds.add(Number(p.usuario_id));
    for (const a of p.apelidos ?? []) parceiroApelidos.add(String(a).trim().toLowerCase());
  }
  const cache = new Map<string, Pessoa>();
  const pessoa = (vendedor: string | null | undefined): Pessoa => {
    const bruto = String(vendedor ?? "").trim();
    const k = bruto.toLowerCase();
    const c = cache.get(k); if (c) return c;
    const u = porEmail.get(k) ?? porNome.get(k) ?? null;
    let r: Pessoa;
    if (!u) {
      const parceiro = parceiroApelidos.has(k);
      r = { chave: `t:${k}`, usuarioId: null, nome: bruto || "Sem vendedor", equipeId: null, parceiro, elegivel: false, motivo: parceiro ? "parceiro" : "sem_cadastro" };
    } else {
      const equipeId = u.fila_id === null || u.fila_id === undefined ? null : Number(u.fila_id);
      const cat = categoria(equipeId);
      const parceiro = ctx.parceiros !== null
        ? parceiroIds.has(Number(u.id)) || parceiroApelidos.has(String(u.email ?? "").trim().toLowerCase())
        : cat === "parceiro";
      const motivo: Pessoa["motivo"] = parceiro ? "parceiro"
        : equipeId === null || cat === null || cat === "indicacao" ? "sem_equipe"
        : cat !== "equipe" ? "equipe_nao_comercial" : "elegivel";
      r = { chave: `u:${u.id}`, usuarioId: Number(u.id), nome: String(u.nome || u.email || bruto), equipeId, parceiro, elegivel: motivo === "elegivel", motivo };
    }
    cache.set(k, r);
    return r;
  };
  const canalDaProposta = (p: PropostaPainel) => {
    const ps = pessoa(p.vendedor);
    if (ps.parceiro) return { canal: "parceiro" as Canal, equipeId: null };
    const eq = p.equipe_comercial_id ?? null;
    const cat = categoria(eq);
    if (eq !== null && cat === "equipe") return { canal: "equipe" as Canal, equipeId: Number(eq) };
    if (cat === "parceiro") return { canal: "parceiro" as Canal, equipeId: null };
    return { canal: "indicacao" as Canal, equipeId: null };
  };
  return { pessoa, canalDaProposta, categoria, get classificacaoProvisoria() { return provisoria; } };
}

// ─── eventos de produção ────────────────────────────────────────────────────
export type Evento = { proposta: PropostaPainel; dia: string };

/** Propostas cadastradas: data_proposta (ou dia do created_at), sem EXCLUÍDAS. */
export function eventosPropostas(props: PropostaPainel[]): Evento[] {
  const out: Evento[] = [];
  for (const p of props) {
    if (grupoDe(p.status_venda) === "EXCLUIDA") continue;
    const dia = (p.data_proposta && /^\d{4}-\d{2}-\d{2}/.test(p.data_proposta) ? p.data_proposta.slice(0, 10) : diaOperacional(p.created_at));
    if (dia) out.push({ proposta: p, dia });
  }
  return out;
}

/** Instalações concluídas: status INSTALADA/BACKLOG + data_instalacao. Sem data = sem competência (regra oficial). */
export function eventosInstalacao(props: PropostaPainel[]): Evento[] {
  const out: Evento[] = [];
  for (const p of props) {
    if (!contaComoInstalada(p.status_venda) || !p.data_instalacao) continue;
    out.push({ proposta: p, dia: String(p.data_instalacao).slice(0, 10) });
  }
  return out;
}

/**
 * Biometria OK: primeira transição para a etapa aprovada.
 * `logs` = transições de status_venda (de/para). `jaAprovadasAntes` = ids que tiveram
 * transição para a etapa aprovada ANTES da janela carregada (não são "primeira vez").
 * Vendas hoje EXCLUÍDAS não contam (exclusão = lançamento indevido/duplicado).
 */
export function eventosBiometria(logs: LogStatus[], props: Map<number, PropostaPainel>, jaAprovadasAntes: Set<number>): Evento[] {
  const primeiro = new Map<number, string>();
  const ordenados = [...logs].sort((a, b) => a.created_at.localeCompare(b.created_at));
  for (const l of ordenados) {
    if (!etapaAprovada(l.para) || etapaAprovada(l.de)) continue;
    if (jaAprovadasAntes.has(l.proposta_id) || primeiro.has(l.proposta_id)) continue;
    primeiro.set(l.proposta_id, l.created_at);
  }
  const out: Evento[] = [];
  for (const [id, quando] of primeiro) {
    const p = props.get(id);
    if (!p || grupoDe(p.status_venda) === "EXCLUIDA") continue;
    const dia = diaOperacional(quando);
    if (dia) out.push({ proposta: p, dia });
  }
  return out;
}

/** Primeiro mês com histórico de status completo (proposta_logs começa em 12/06/2026). */
export const INICIO_HISTORICO_STATUS = "2026-07-01";

export const noIntervalo = (dia: string, de: string, ate: string) => dia >= de && dia <= ate;

// ─── períodos ───────────────────────────────────────────────────────────────
export type ModoPeriodo = "hoje" | "semana" | "mes" | "trimestre" | "personalizado";
export type Periodo = { modo: ModoPeriodo; de: string; ate: string; mesReferencia: string; rotulo: string };

/**
 * Resolve o período escolhido. `ate` nunca passa de hoje quando o período inclui hoje
 * (dias futuros não têm produção). O mês de referência (meta e gráfico) é o mês em que
 * o período termina.
 */
export function resolverPeriodo(modo: ModoPeriodo, hoje: string, opcoes: { mes?: string; de?: string; ate?: string } = {}): Periodo {
  if (modo === "hoje") return { modo, de: hoje, ate: hoje, mesReferencia: mesDe(hoje), rotulo: "Hoje" };
  if (modo === "semana") {
    const de = somaDias(hoje, -(diaSemanaISO(hoje) - 1));
    return { modo, de, ate: hoje, mesReferencia: mesDe(hoje), rotulo: "Esta semana" };
  }
  if (modo === "trimestre") {
    const [a, m] = hoje.split("-").map(Number);
    const mi = Math.floor((m - 1) / 3) * 3 + 1;
    return { modo, de: `${a}-${String(mi).padStart(2, "0")}-01`, ate: hoje, mesReferencia: mesDe(hoje), rotulo: `${Math.floor((m - 1) / 3) + 1}º trimestre/${a}` };
  }
  if (modo === "personalizado" && opcoes.de && opcoes.ate) {
    const de = opcoes.de <= opcoes.ate ? opcoes.de : opcoes.ate;
    const ate = opcoes.de <= opcoes.ate ? opcoes.ate : opcoes.de;
    return { modo, de, ate, mesReferencia: mesDe(ate), rotulo: de === ate ? dataBR(de) : `${dataBR(de)} a ${dataBR(ate)}` };
  }
  const mes = opcoes.mes ?? mesDe(hoje);
  return { modo: "mes", de: inicioDoMes(mes), ate: fimDoMes(mes), mesReferencia: mes, rotulo: nomeMes(mes) };
}

/** Fim efetivo: não conta dias que ainda não aconteceram. */
export const fimEfetivo = (p: Periodo, hoje: string) => (p.ate > hoje ? hoje : p.ate);

/**
 * Mesmo período do mês anterior (mesmos números de dia, limitados ao tamanho do mês).
 * Período atual em andamento compara só até o mesmo dia (ex.: 01–10/dez × 01–10/nov).
 * null quando o período ainda não começou.
 */
export function periodoAnterior(p: Periodo, hoje: string): { de: string; ate: string } | null {
  if (p.de > hoje) return null;
  const ate = fimEfetivo(p, hoje);
  const desloca = (dia: string) => {
    const mes = somaMeses(mesDe(dia), -1);
    const d = Math.min(Number(dia.slice(8, 10)), diasNoMes(mes));
    return `${mes}-${String(d).padStart(2, "0")}`;
  };
  return { de: desloca(p.de), ate: desloca(ate) };
}

// ─── dias produtivos e meta ─────────────────────────────────────────────────
export function diasProdutivos(mes: string, diasSemana: number[] = DIAS_SEMANA_PADRAO, naoProdutivos: string[] = []): string[] {
  const ds = new Set(diasSemana), fora = new Set(naoProdutivos);
  return diasEntre(inicioDoMes(mes), fimDoMes(mes)).filter(d => ds.has(diaSemanaISO(d)) && !fora.has(d));
}

export type FaseMes = "futuro" | "corrente" | "encerrado";
export const faseDoMes = (mes: string, hoje: string): FaseMes => (hoje < inicioDoMes(mes) ? "futuro" : hoje > fimDoMes(mes) ? "encerrado" : "corrente");

export type SituacaoMeta = "sem_meta" | "sem_dias" | "nao_iniciado" | "inicio" | "atingida" | "no_ritmo" | "abaixo" | "nao_atingida";

export type CalculoMeta = {
  fase: FaseMes;
  meta: number | null;
  realizado: number;               // até hoje (inclui o dia de hoje)
  realizadoAteOntem: number;       // dias já encerrados (base da média e do desvio)
  hojeQtd: number;
  percentual: number | null;       // sem limite superior (pode passar de 100)
  restante: number | null;
  diasTotal: number;
  diasDecorridos: number;          // dias produtivos ENCERRADOS (hoje não conta: dia em andamento)
  diasRestantes: number;           // dias produtivos de hoje (inclusive) até o fim do mês
  mediaDiaria: number | null;
  metaDiariaPlanejada: number | null;
  ritmoNecessario: number | null;  // inteiro, arredondado para cima
  projecao: number | null;         // estimativa pelo ritmo atual — não é garantia
  esperadoAteAData: number | null;
  desvio: number | null;
  situacao: SituacaoMeta;
  eventosFuturos: number;          // eventos com data posterior a hoje (dado a revisar; fora do realizado)
};

/**
 * Fórmulas (spec §7):
 *  percentual = realizado ÷ meta × 100
 *  restante = máx(0, meta − realizado)
 *  média diária = realizado até ontem ÷ dias produtivos encerrados
 *  ritmo necessário = ⌈restante ÷ dias produtivos restantes (hoje inclusive)⌉
 *  projeção = máx(realizado, média × total de dias produtivos)
 *  esperado até a data = meta × dias encerrados ÷ total
 *  desvio = realizado até ontem − esperado
 * Tratamento do dia atual: hoje ainda está em andamento, então NÃO entra em "dias
 * decorridos" nem na média (evita derrubar a média de manhã); entra no realizado e
 * nos dias restantes.
 */
export function calcularMeta(args: { mes: string; hoje: string; diasPorData: Map<string, number>; meta: MetaComercial | null }): CalculoMeta {
  const { mes, hoje, diasPorData, meta } = args;
  const fase = faseDoMes(mes, hoje);
  const prod = diasProdutivos(mes, meta?.dias_semana?.length ? meta.dias_semana : DIAS_SEMANA_PADRAO, meta?.dias_nao_produtivos ?? []);
  let realizado = 0, realizadoAteOntem = 0, hojeQtd = 0, eventosFuturos = 0;
  for (const [dia, n] of diasPorData) {
    if (mesDe(dia) !== mes) continue;
    if (dia > hoje) { eventosFuturos += n; continue; }
    realizado += n;
    if (dia < hoje) realizadoAteOntem += n; else hojeQtd += n;
  }
  const diasTotal = prod.length;
  const diasDecorridos = fase === "encerrado" ? diasTotal : fase === "futuro" ? 0 : prod.filter(d => d < hoje).length;
  const diasRestantes = fase === "encerrado" ? 0 : fase === "futuro" ? diasTotal : prod.filter(d => d >= hoje).length;
  const baseMedia = fase === "encerrado" ? realizado : realizadoAteOntem;
  const mediaDiaria = diasDecorridos > 0 ? baseMedia / diasDecorridos : null;
  const valor = meta && meta.valor > 0 ? meta.valor : null;
  const projecao = fase === "encerrado" ? realizado
    : mediaDiaria === null ? null : Math.max(realizado, Math.round(mediaDiaria * diasTotal));
  const base = { fase, realizado, realizadoAteOntem, hojeQtd, diasTotal, diasDecorridos, diasRestantes, mediaDiaria, projecao, eventosFuturos };
  if (valor === null) {
    return { ...base, meta: null, percentual: null, restante: null, metaDiariaPlanejada: null, ritmoNecessario: null, esperadoAteAData: null, desvio: null, situacao: "sem_meta" };
  }
  const restante = Math.max(0, valor - realizado);
  const percentual = (realizado / valor) * 100;
  if (diasTotal === 0) {
    return { ...base, meta: valor, percentual, restante, metaDiariaPlanejada: null, ritmoNecessario: null, esperadoAteAData: null, desvio: null, situacao: "sem_dias" };
  }
  const metaDiariaPlanejada = valor / diasTotal;
  const ritmoNecessario = restante === 0 ? 0 : diasRestantes > 0 ? Math.ceil(restante / diasRestantes) : null;
  const esperadoAteAData = (valor * diasDecorridos) / diasTotal;
  const desvio = baseMedia - esperadoAteAData;
  const situacao: SituacaoMeta = realizado >= valor ? "atingida"
    : fase === "futuro" ? "nao_iniciado"
    : fase === "encerrado" ? "nao_atingida"
    : diasDecorridos === 0 ? "inicio"
    : desvio >= 0 ? "no_ritmo" : "abaixo";
  return { ...base, meta: valor, percentual, restante, metaDiariaPlanejada, ritmoNecessario, esperadoAteAData, desvio, situacao };
}

/** Meta do escopo exato (sem herdar nem dividir metas de outros escopos). */
export function metaDoEscopo(metas: MetaComercial[], mes: string, pdvId: number | null, equipeId: number | null): MetaComercial | null {
  const comp = inicioDoMes(mes);
  return metas.find(m => String(m.competencia).slice(0, 10) === comp && (m.pdv_id ?? null) === pdvId && (m.equipe_comercial_id ?? null) === equipeId) ?? null;
}

// ─── séries e agregações ────────────────────────────────────────────────────
export const contarPorDia = (evs: Evento[]) => {
  const m = new Map<string, number>();
  for (const e of evs) m.set(e.dia, (m.get(e.dia) ?? 0) + 1);
  return m;
};
export const contarNoIntervalo = (evs: Evento[], de: string, ate: string) => evs.reduce((n, e) => n + (noIntervalo(e.dia, de, ate) ? 1 : 0), 0);

export type PontoDia = { dia: string; valor: number | null; futuro: boolean; hoje: boolean; produtivo: boolean; acimaDaMeta: boolean };
export type SerieDiaria = {
  pontos: PontoDia[]; total: number; hoje: number | null; media: number | null;
  melhor: { dia: string; valor: number } | null; metaDiaria: number | null; diasDecorridos: number;
};

/** Um ponto por dia do mês; dias futuros ficam com valor null (não são "zero"). */
export function serieDiaria(mes: string, hoje: string, porDia: Map<string, number>, opcoes: { metaDiaria?: number | null; diasSemana?: number[]; naoProdutivos?: string[] } = {}): SerieDiaria {
  const prod = new Set(diasProdutivos(mes, opcoes.diasSemana ?? DIAS_SEMANA_PADRAO, opcoes.naoProdutivos ?? []));
  const metaDiaria = opcoes.metaDiaria ?? null;
  const pontos: PontoDia[] = diasEntre(inicioDoMes(mes), fimDoMes(mes)).map(dia => {
    const futuro = dia > hoje;
    const valor = futuro ? null : porDia.get(dia) ?? 0;
    return { dia, valor, futuro, hoje: dia === hoje, produtivo: prod.has(dia), acimaDaMeta: metaDiaria !== null && valor !== null && valor > metaDiaria };
  });
  const passados = pontos.filter(p => !p.futuro);
  const total = passados.reduce((s, p) => s + (p.valor ?? 0), 0);
  let melhor: SerieDiaria["melhor"] = null;
  for (const p of passados) if ((p.valor ?? 0) > 0 && (!melhor || (p.valor ?? 0) > melhor.valor)) melhor = { dia: p.dia, valor: p.valor ?? 0 };
  const encerrados = passados.filter(p => !p.hoje && p.produtivo);
  const somaEnc = passados.filter(p => !p.hoje).reduce((s, p) => s + (p.valor ?? 0), 0);
  const fase = faseDoMes(mes, hoje);
  return {
    pontos, total, melhor, metaDiaria,
    hoje: fase === "corrente" ? porDia.get(hoje) ?? 0 : null,
    media: encerrados.length > 0 ? somaEnc / encerrados.length : null,
    diasDecorridos: encerrados.length,
  };
}

export type Distribuicao = { total: number; excluidas: number; grupos: Record<Grupo, number>; statusOutros: Record<string, number> };
/** Carteira: status atual das propostas do conjunto. Excluídas ficam fora do total (informadas à parte). */
export function distribuicao(props: PropostaPainel[]): Distribuicao {
  const grupos = Object.fromEntries([...GRUPOS_ORDEM, "EXCLUIDA"].map(g => [g, 0])) as Record<Grupo, number>;
  const statusOutros: Record<string, number> = {};
  let total = 0;
  for (const p of props) {
    const g = grupoDe(p.status_venda);
    grupos[g]++;
    if (g === "EXCLUIDA") continue;
    total++;
    if (g === "OUTROS") { const s = normStatus(p.status_venda); statusOutros[s] = (statusOutros[s] ?? 0) + 1; }
  }
  return { total, excluidas: grupos.EXCLUIDA, grupos, statusOutros };
}

/** Conversão da coorte: propostas do conjunto hoje instaladas ÷ propostas do conjunto (mesma população). */
export const conversaoCoorte = (d: Distribuicao) => (d.total > 0 ? d.grupos.INSTALADA / d.total : null);

// ─── envelhecimento da carteira aguardando instalação ─────────────────────
/** Faixas INFORMATIVAS (dias desde a última entrada em Aguardando instalação). Não há regra aprovada de prazo: nenhuma faixa é "crítica". */
export const FAIXAS_ENVELHECIMENTO: { rotulo: string; ate: number | null }[] = [
  { rotulo: "até 7 dias", ate: 7 }, { rotulo: "8 a 15", ate: 15 }, { rotulo: "16 a 30", ate: 30 }, { rotulo: "31 a 60", ate: 60 }, { rotulo: "mais de 60", ate: null },
];
export type Envelhecimento = { faixas: { rotulo: string; qtd: number }[]; comData: number; semData: number; maisAntigoDias: number | null; total: number };
/**
 * `entrada` = proposta_id → instante da ÚLTIMA entrada no status Aguardando instalação (histórico de status).
 * Sem registro no histórico (vendas antigas, antes de jun/2026) a idade é desconhecida: conta em `semData`,
 * nunca é estimada pela data de cadastro.
 */
export function envelhecimentoCarteira(aguardando: PropostaPainel[], entrada: Map<number, string>, hoje: string): Envelhecimento {
  const faixas = FAIXAS_ENVELHECIMENTO.map(f => ({ rotulo: f.rotulo, qtd: 0 }));
  let semData = 0, maisAntigo: number | null = null;
  for (const p of aguardando) {
    const dia = diaOperacional(entrada.get(p.id) ?? null);
    if (!dia) { semData++; continue; }
    const idade = Math.max(0, Math.round((paraUTC(hoje) - paraUTC(dia)) / 86400000));
    const i = FAIXAS_ENVELHECIMENTO.findIndex(f => f.ate === null || idade <= f.ate);
    faixas[i].qtd++;
    if (maisAntigo === null || idade > maisAntigo) maisAntigo = idade;
  }
  return { faixas, comData: aguardando.length - semData, semData, maisAntigoDias: maisAntigo, total: aguardando.length };
}

/** Última entrada em Aguardando instalação por proposta (a partir das transições de status). */
export function ultimaEntradaAguardando(logs: LogStatus[]): Map<number, string> {
  const m = new Map<number, string>();
  for (const l of logs) {
    if (grupoDe(l.para) !== "AGUARDANDO_INST" || grupoDe(l.de) === "AGUARDANDO_INST") continue;
    const atual = m.get(l.proposta_id);
    if (!atual || l.created_at > atual) m.set(l.proposta_id, l.created_at);
  }
  return m;
}

/** Responsáveis com proposta no conjunto, separados por canal (vendedores de equipe × parceiros × indicações). */
export function responsaveisPorCanal(props: PropostaPainel[], id: Identificador): { equipe: number; parceiro: number; indicacao: number } {
  const vistos = { equipe: new Set<string>(), parceiro: new Set<string>(), indicacao: new Set<string>() };
  for (const p of props) {
    if (grupoDe(p.status_venda) === "EXCLUIDA") continue;
    const ps = id.pessoa(p.vendedor);
    // mesma regra do ranking: elegível = vendedor de equipe; parceiro; o resto (sem equipe/sem cadastro) = indicação
    vistos[ps.parceiro ? "parceiro" : ps.elegivel ? "equipe" : "indicacao"].add(ps.chave);
  }
  return { equipe: vistos.equipe.size, parceiro: vistos.parceiro.size, indicacao: vistos.indicacao.size };
}

// ─── ranking e Top 10 ───────────────────────────────────────────────────────
export type LinhaVendedor = {
  chave: string; usuarioId: number | null; nome: string; equipeId: number | null;
  biometria_ok: number; instalacoes: number; propostas: number; aguardandoInstalacao: number;
  carteira: Distribuicao; conversao: number | null;
  /** true = linha do ranking público agregado: só produção; carteira e conversão não são expostas. */
  soProducao?: boolean;
};

export type BaseVendedores = {
  propostasPeriodo: PropostaPainel[];   // coorte do período (para carteira/conversão)
  bioPeriodo: Evento[]; instPeriodo: Evento[];
  aguardandoAtual: PropostaPainel[];    // carteira atual aguardando instalação
};

/** Agrega por vendedor ELEGÍVEL. Parceiros e indicações são removidos ANTES de ordenar e limitar. */
export function linhasVendedores(base: BaseVendedores, id: Identificador): LinhaVendedor[] {
  const m = new Map<string, { p: Pessoa; bio: number; inst: number; aguard: number; props: PropostaPainel[] }>();
  const get = (vendedor: string | null | undefined) => {
    const p = id.pessoa(vendedor);
    if (!p.elegivel) return null;
    let r = m.get(p.chave);
    if (!r) { r = { p, bio: 0, inst: 0, aguard: 0, props: [] }; m.set(p.chave, r); }
    return r;
  };
  for (const e of base.bioPeriodo) { const r = get(e.proposta.vendedor); if (r) r.bio++; }
  for (const e of base.instPeriodo) { const r = get(e.proposta.vendedor); if (r) r.inst++; }
  for (const p of base.aguardandoAtual) { const r = get(p.vendedor); if (r) r.aguard++; }
  for (const p of base.propostasPeriodo) { const r = get(p.vendedor); if (r) r.props.push(p); }
  return [...m.values()].map(r => {
    const carteira = distribuicao(r.props);
    return {
      chave: r.p.chave, usuarioId: r.p.usuarioId, nome: r.p.nome, equipeId: r.p.equipeId,
      biometria_ok: r.bio, instalacoes: r.inst, propostas: carteira.total, aguardandoInstalacao: r.aguard,
      carteira, conversao: conversaoCoorte(carteira),
    };
  });
}

/** Linha devolvida por public.painel_ranking_publico (só agregados por vendedor, nenhum id de venda). */
export type RankingPublicoLinha = { usuario_id: number; instalacoes: number; aprovadas: number | null; aguardando: number };

/**
 * Ranking para quem não é admin: parte dos AGREGADOS da função do banco e aplica a MESMA regra de
 * elegibilidade (id.pessoa: equipe comercial, não parceiro, não indicação). Carteira e conversão ficam
 * vazias de propósito (soProducao) — o ranking público não dá acesso aos registros de origem.
 * `aprovadas` nulo (período sem histórico confiável) vira 0 e a métrica é marcada indisponível na tela.
 */
export function linhasRankingPublico(rows: RankingPublicoLinha[], usuarios: Usuario[], id: Identificador): LinhaVendedor[] {
  const porId = new Map(usuarios.map(u => [Number(u.id), u]));
  const out = new Map<string, LinhaVendedor>();
  for (const r of rows) {
    const u = porId.get(Number(r.usuario_id));
    if (!u) continue;
    const p = id.pessoa(u.email || u.nome);
    if (!p.elegivel) continue;
    const atual = out.get(p.chave);
    const vazia = distribuicao([]);
    out.set(p.chave, {
      chave: p.chave, usuarioId: p.usuarioId, nome: p.nome, equipeId: p.equipeId,
      instalacoes: (atual?.instalacoes ?? 0) + (r.instalacoes || 0),
      biometria_ok: (atual?.biometria_ok ?? 0) + (r.aprovadas || 0),
      aguardandoInstalacao: (atual?.aguardandoInstalacao ?? 0) + (r.aguardando || 0),
      propostas: 0, carteira: vazia, conversao: null, soProducao: true,
    });
  }
  return [...out.values()];
}

const colar = new Intl.Collator("pt-BR", { sensitivity: "base" });
/**
 * Ordem determinística: métrica principal ↓, a outra métrica de produção ↓,
 * propostas ↓, nome (A→Z), chave. Quem não produziu na métrica fica de fora.
 */
export function ordenarRanking(linhas: LinhaVendedor[], metrica: TipoMeta, limite = 10, incluirSemProducao = false): LinhaVendedor[] {
  const outra: TipoMeta = metrica === "instalacoes" ? "biometria_ok" : "instalacoes";
  return linhas
    .filter(l => incluirSemProducao || l[metrica] > 0)
    .sort((a, b) => b[metrica] - a[metrica] || b[outra] - a[outra] || b.propostas - a.propostas || colar.compare(a.nome, b.nome) || a.chave.localeCompare(b.chave))
    .slice(0, limite);
}

// ─── equipes ────────────────────────────────────────────────────────────────
export type LinhaEquipe = {
  equipeId: number; nome: string; supervisor: string | null; vendedoresAtivos: number;
  propostas: number; biometria_ok: number; instalacoes: number; aguardandoInstalacao: number; canceladas: number;
  conversao: number | null; produtividade: number | null;
  meta: MetaComercial | null; realizadoMeta: number | null; percentualMeta: number | null;
};
export type LinhaCanal = { canal: "parceiro" | "indicacao"; propostas: number; biometria_ok: number; instalacoes: number; aguardandoInstalacao: number };

export function agregarEquipes(args: {
  base: BaseVendedores; id: Identificador; equipes: Equipe[]; usuarios: Usuario[];
  metasEquipe: (equipeId: number) => MetaComercial | null;
  realizadoMesEquipe: (equipeId: number, tipo: TipoMeta) => number;
}): { equipes: LinhaEquipe[]; canais: LinhaCanal[] } {
  const { base, id } = args;
  type Acc = { props: PropostaPainel[]; bio: number; inst: number; aguard: number; vend: Set<string> };
  const acc = new Map<number, Acc>();
  const canais: Record<"parceiro" | "indicacao", LinhaCanal> = {
    parceiro: { canal: "parceiro", propostas: 0, biometria_ok: 0, instalacoes: 0, aguardandoInstalacao: 0 },
    indicacao: { canal: "indicacao", propostas: 0, biometria_ok: 0, instalacoes: 0, aguardandoInstalacao: 0 },
  };
  const alvo = (p: PropostaPainel) => {
    const c = id.canalDaProposta(p);
    if (c.canal !== "equipe" || c.equipeId === null) return { canal: canais[c.canal as "parceiro" | "indicacao"] };
    let a = acc.get(c.equipeId);
    if (!a) { a = { props: [], bio: 0, inst: 0, aguard: 0, vend: new Set() }; acc.set(c.equipeId, a); }
    return { equipe: a };
  };
  for (const p of base.propostasPeriodo) {
    const t = alvo(p);
    if (t.equipe) { t.equipe.props.push(p); if (grupoDe(p.status_venda) !== "EXCLUIDA") t.equipe.vend.add(id.pessoa(p.vendedor).chave); }
    else if (grupoDe(p.status_venda) !== "EXCLUIDA") t.canal!.propostas++;
  }
  for (const e of base.bioPeriodo) { const t = alvo(e.proposta); if (t.equipe) t.equipe.bio++; else t.canal!.biometria_ok++; }
  for (const e of base.instPeriodo) { const t = alvo(e.proposta); if (t.equipe) t.equipe.inst++; else t.canal!.instalacoes++; }
  for (const p of base.aguardandoAtual) { const t = alvo(p); if (t.equipe) t.equipe.aguard++; else t.canal!.aguardandoInstalacao++; }
  const nomeUsuario = new Map(args.usuarios.map(u => [Number(u.id), String(u.nome || u.email || "")]));
  const eqMap = new Map(args.equipes.map(e => [Number(e.id), e]));
  const linhas: LinhaEquipe[] = [];
  for (const [eid, a] of acc) {
    const e = eqMap.get(eid);
    const carteira = distribuicao(a.props);
    const meta = args.metasEquipe(eid);
    const realizadoMeta = meta ? args.realizadoMesEquipe(eid, meta.tipo) : null;
    linhas.push({
      equipeId: eid, nome: e?.nome ?? `Equipe ${eid}`,
      supervisor: e?.responsavel_usuario_id ? nomeUsuario.get(Number(e.responsavel_usuario_id)) ?? null : null,
      vendedoresAtivos: a.vend.size, propostas: carteira.total, biometria_ok: a.bio, instalacoes: a.inst,
      aguardandoInstalacao: a.aguard, canceladas: carteira.grupos.CANCELADA,
      conversao: conversaoCoorte(carteira),
      produtividade: a.vend.size > 0 ? carteira.total / a.vend.size : null,
      meta, realizadoMeta, percentualMeta: meta && realizadoMeta !== null ? (realizadoMeta / meta.valor) * 100 : null,
    });
  }
  // equipes ativas sem produção no período continuam visíveis (com zero real)
  for (const e of args.equipes) {
    if (acc.has(Number(e.id)) || e.ativo === false || id.categoria(e.id) !== "equipe") continue;
    const meta = args.metasEquipe(Number(e.id));
    const realizadoMeta = meta ? args.realizadoMesEquipe(Number(e.id), meta.tipo) : null;
    linhas.push({
      equipeId: Number(e.id), nome: e.nome, supervisor: e.responsavel_usuario_id ? nomeUsuario.get(Number(e.responsavel_usuario_id)) ?? null : null,
      vendedoresAtivos: 0, propostas: 0, biometria_ok: 0, instalacoes: 0, aguardandoInstalacao: 0, canceladas: 0,
      conversao: null, produtividade: null, meta, realizadoMeta, percentualMeta: meta && realizadoMeta !== null ? (realizadoMeta / meta.valor) * 100 : null,
    });
  }
  return { equipes: linhas, canais: [canais.parceiro, canais.indicacao] };
}

// ─── pontos de atenção ──────────────────────────────────────────────────────
export type Alerta = { id: string; nivel: "critico" | "atencao" | "info"; titulo: string; impacto: string; investigar: string };

/**
 * Só alertas sustentados por dados e sem limites arbitrários:
 *  1. Projeção abaixo da meta (comparação direta projeção × meta).
 *  2. Carteira aguardando instalação insuficiente/suficiente para a meta (meta de instalações).
 *  3. Cancelamentos acima do mesmo período do mês anterior (comparação, não limite fixo).
 *  4. Equipes com meta configurada abaixo do ritmo esperado.
 * Máximo de 3, por gravidade.
 */
export function pontosDeAtencao(args: {
  calc: CalculoMeta; tipo: TipoMeta | null; aguardandoInstalacao: number | null;
  cancelAtual: number | null; cancelAnterior: number | null; propostasAtual: number | null; propostasAnterior: number | null;
  equipesAbaixo: { nome: string; percentual: number }[];
  fmt: (n: number) => string;
  instalacoesPorEquipe?: { nome: string; qtd: number }[];
  envelhecimento?: Envelhecimento | null;
}): Alerta[] {
  const { calc, tipo, fmt } = args;
  const out: Alerta[] = [];
  const rot = tipo === "biometria_ok" ? "aprovações para instalação" : "instalações";
  if (calc.meta !== null && calc.fase === "corrente" && calc.situacao !== "atingida") {
    if (calc.projecao !== null && calc.projecao < calc.meta && calc.mediaDiaria !== null) {
      out.push({
        id: "projecao", nivel: calc.situacao === "abaixo" ? "atencao" : "info",
        titulo: "Produção abaixo do ritmo da meta",
        impacto: `No ritmo atual o mês fecha perto de ${fmt(calc.projecao)} ${rot}, ${fmt(calc.meta - calc.projecao)} abaixo da meta.`,
        investigar: calc.ritmoNecessario !== null ? `Necessário: ${fmt(calc.ritmoNecessario)} por dia produtivo.` : "Não restam dias produtivos no mês.",
      });
    }
    if (tipo === "instalacoes" && args.aguardandoInstalacao !== null && calc.restante !== null && calc.restante > 0) {
      const pot = calc.realizado + args.aguardandoInstalacao;
      out.push(args.aguardandoInstalacao < calc.restante ? {
        id: "carteira", nivel: "critico",
        titulo: "Carteira não cobre o que falta da meta",
        impacto: `Mesmo instalando as ${fmt(args.aguardandoInstalacao)} vendas aguardando, o mês chega a ${fmt(pot)} de ${fmt(calc.meta)}.`,
        investigar: `Faltariam ${fmt(calc.restante - args.aguardandoInstalacao)} vendas novas, aprovadas e instaladas no mês.`,
      } : {
        id: "carteira", nivel: "info",
        titulo: `${fmt(args.aguardandoInstalacao)} instalações em aberto`,
        impacto: `Concluir a carteira levaria o mês a até ${fmt(pot)} instalações (potencial, não previsão).`,
        investigar: "Acompanhe o ritmo de agendamento e execução das instalações.",
      });
    }
  }
  if (args.cancelAtual !== null && args.cancelAnterior !== null && args.propostasAtual && args.propostasAnterior) {
    const ta = args.cancelAtual / args.propostasAtual, tb = args.cancelAnterior / args.propostasAnterior;
    if (args.cancelAtual > 0 && ta > tb) {
      out.push({
        id: "cancelamentos", nivel: "atencao",
        titulo: `${fmt(args.cancelAtual)} propostas canceladas`,
        impacto: `${(ta * 100).toFixed(1).replace(".", ",")}% das propostas do período, contra ${(tb * 100).toFixed(1).replace(".", ",")}% no mesmo período do mês anterior.`,
        investigar: "Veja na carteira e no Top 10 onde os cancelamentos se concentram.",
      });
    }
  }
  if (args.equipesAbaixo.length > 0) {
    const nomes = args.equipesAbaixo.slice(0, 3).map(e => `${e.nome} (${e.percentual.toFixed(0)}%)`).join(", ");
    out.push({
      id: "equipes", nivel: "atencao",
      titulo: args.equipesAbaixo.length === 1 ? "Equipe abaixo do ritmo da meta" : `${args.equipesAbaixo.length} equipes abaixo do ritmo da meta`,
      impacto: `${nomes} da meta da equipe, abaixo do esperado para a data.`,
      investigar: "Vale conversar com os supervisores.",
    });
  }
  // Concentração: informação neutra, sem criticidade. Critério natural (não arbitrário):
  // uma ou duas equipes somam MAIS DA METADE das instalações do período, havendo ≥ 3 equipes produzindo.
  const prod = (args.instalacoesPorEquipe ?? []).filter(e => e.qtd > 0).sort((a, b) => b.qtd - a.qtd);
  const totalEq = prod.reduce((s, e) => s + e.qtd, 0);
  if (prod.length >= 3 && totalEq > 0) {
    const k = prod[0].qtd / totalEq > 0.5 ? 1 : (prod[0].qtd + prod[1].qtd) / totalEq > 0.5 ? 2 : 0;
    if (k > 0) {
      const top = prod.slice(0, k);
      const share = (top.reduce((s, e) => s + e.qtd, 0) / totalEq) * 100;
      out.push({
        id: "concentracao", nivel: "info",
        titulo: k === 1 ? `${top[0].nome} concentra a produção` : "Produção concentrada em duas equipes",
        impacto: `${top.map(e => e.nome).join(" e ")} ${k === 1 ? "respondeu" : "responderam"} por ${share.toFixed(0)}% das ${fmt(totalEq)} instalações das equipes no período.`,
        investigar: `As outras ${fmt(prod.length - k)} equipes com produção somam ${fmt(totalEq - top.reduce((s, e) => s + e.qtd, 0))}.`,
      });
    }
  }
  // Fila antiga: informativa. Não há prazo oficial; a venda NÃO é tratada como perdida.
  const env = args.envelhecimento;
  if (env && env.total > 0) {
    // faixas além de 30 dias (31–60 e +60), pela definição de FAIXAS_ENVELHECIMENTO
    const antigas = env.faixas.filter((_, i) => { const ant = FAIXAS_ENVELHECIMENTO[i - 1]; return i > 0 && ant.ate !== null && ant.ate >= 30; }).reduce((s, f) => s + f.qtd, 0);
    if (antigas > 0) {
      out.push({
        id: "fila", nivel: "info",
        titulo: `${fmt(antigas)} ${antigas === 1 ? "venda aguarda" : "vendas aguardam"} instalação há mais de 30 dias`,
        impacto: `De ${fmt(env.total)} na fila${env.maisAntigoDias !== null ? `; a mais antiga entrou há ${fmt(env.maisAntigoDias)} dias` : ""}. Não há prazo oficial definido.`,
        investigar: "Vale confirmar se seguem válidas (agenda, pendência técnica ou cliente).",
      });
    }
  }
  const peso = { critico: 0, atencao: 1, info: 2 } as const;
  return out.sort((a, b) => peso[a.nivel] - peso[b.nivel]).slice(0, 3);
}

/**
 * Indicadores comparados na simulação de meta (nada é gravado). A projeção não depende da
 * meta (é o ritmo real), então só o atingimento e o desvio projetados mudam com o valor.
 *  atingimento projetado = projeção ÷ meta × 100 · desvio projetado = projeção − meta
 */
export function indicadoresSimulacao(c: CalculoMeta | null) {
  if (!c || c.meta === null) return null;
  return {
    meta: c.meta, percentual: c.percentual, restante: c.restante, ritmoNecessario: c.ritmoNecessario,
    metaDiariaPlanejada: c.metaDiariaPlanejada, projecao: c.projecao,
    atingimentoProjetado: c.projecao === null ? null : (c.projecao / c.meta) * 100,
    desvioProjetado: c.projecao === null ? null : c.projecao - c.meta,
    situacao: c.situacao,
  };
}

/**
 * Leitura textual curta da meta, só com números calculados (nenhuma promessa).
 * Projeção = estimativa pelo ritmo atual; potencial da carteira NÃO entra aqui.
 */
export function interpretarMeta(calc: CalculoMeta, tipo: TipoMeta): string | null {
  if (calc.meta === null) return null;
  const pctProj = calc.projecao !== null ? Math.round((calc.projecao / calc.meta) * 100) : null;
  const un = tipo === "biometria_ok" ? "aprovações" : "instalações";
  switch (calc.situacao) {
    case "atingida": return calc.fase === "encerrado"
      ? `Meta atingida: o mês fechou com ${fmtInt(calc.realizado)} ${un} (${fmtPct(calc.percentual, 0)}).`
      : `Meta já atingida (${fmtPct(calc.percentual, 0)}). Cada nova ${tipo === "biometria_ok" ? "aprovação" : "instalação"} amplia o resultado do mês.`;
    case "nao_atingida": return `O mês fechou em ${fmtPct(calc.percentual, 0)} da meta, ${fmtInt(calc.restante ?? 0)} ${un} abaixo.`;
    case "nao_iniciado": return "O mês ainda não começou; o acompanhamento inicia no primeiro dia produtivo.";
    case "sem_dias": return "Não há dias produtivos no mês para calcular ritmo e projeção.";
    case "inicio": return calc.ritmoNecessario !== null
      ? `Primeiro dia produtivo: para atingir a meta são necessárias ${fmtInt(calc.ritmoNecessario)} ${un} por dia.`
      : null;
    default: {
      if (pctProj === null) return null;
      const ritmo = calc.ritmoNecessario !== null && calc.mediaDiaria !== null
        ? ` Para chegar a 100%, o ritmo precisa passar de ${fmtDec(calc.mediaDiaria)} para ${fmtInt(calc.ritmoNecessario)} por dia.`
        : "";
      return pctProj >= 100
        ? `Mantendo o ritmo atual, a operação deverá atingir aproximadamente ${pctProj}% da meta.`
        : `Mantendo o ritmo atual, a operação deverá atingir aproximadamente ${pctProj}% da meta.${ritmo}`;
    }
  }
}

// ─── formatação ─────────────────────────────────────────────────────────────
export const fmtInt = (n: number) => Math.round(n).toLocaleString("pt-BR");
export const fmtDec = (n: number, casas = 1) => n.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });
export const fmtPct = (p: number | null, casas = 1) => (p === null || !isFinite(p) ? "—" : `${fmtDec(p, casas)}%`);

// ─── histórico de metas (texto do que mudou; sem depender de cor) ───────────
/** Uma alteração registrada pelo banco (gatilho) em comercial_metas_historico. */
export type AlteracaoMeta = {
  id: number; acao: "criou" | "alterou" | "excluiu"; usuario: string | null; created_at: string;
  antes: { tipo?: string; valor?: number } | null; depois: { tipo?: string; valor?: number } | null;
};

/** Texto curto de uma alteração (sem depender de cor). */
export function descreverAlteracao(h: AlteracaoMeta, rotuloTipo: (t?: string) => string): string {
  if (h.acao === "criou") return `Criou: ${h.depois?.valor ?? "?"} (${rotuloTipo(h.depois?.tipo)})`;
  if (h.acao === "excluiu") return `Removeu a meta de ${h.antes?.valor ?? "?"} (${rotuloTipo(h.antes?.tipo)})`;
  const partes: string[] = [];
  if (h.antes?.valor !== h.depois?.valor) partes.push(`valor ${h.antes?.valor ?? "?"} → ${h.depois?.valor ?? "?"}`);
  if (h.antes?.tipo !== h.depois?.tipo) partes.push(`tipo ${rotuloTipo(h.antes?.tipo)} → ${rotuloTipo(h.depois?.tipo)}`);
  return partes.length ? `Alterou ${partes.join(" e ")}` : "Alterou dias produtivos";
}

