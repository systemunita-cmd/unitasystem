// ═══════════════════════════════════════════════════════════════════════════
// Painel Executivo Comercial — leitura de dados (Supabase)
// Antes: a tela baixava TODAS as propostas (~11 mil linhas) a cada abertura.
// Agora: só as propostas que importam para a janela analisada (cadastradas ou
// instaladas na janela + carteira aguardando instalação + as que tiveram biometria
// aprovada na janela), só colunas operacionais (sem nome/CPF/telefone de clientes).
// ═══════════════════════════════════════════════════════════════════════════
import type { AlteracaoMeta } from "../../../lib/painel_comercial";
export type { AlteracaoMeta } from "../../../lib/painel_comercial";
import { filtroEscopoPostgrest, vendaNoEscopo, type EscopoPainel } from "../../../lib/escopo_painel";
import { supabase } from "../../../lib/supabase";
import { filtroPropostasJanela, inicioDiaBRT, soLogsDeStatus } from "./consultas";
import {
  etapaAprovada, grupoDe, somaDias, ultimaEntradaAguardando, type Equipe, type LogStatus, type MetaComercial, type Parceiro, type PropostaPainel, type Usuario, type RankingPublicoLinha,
} from "../../../lib/painel_comercial";

const COLS_PROPOSTA = "id, created_at, updated_at, data_proposta, data_instalacao, vendedor, criado_por, status_venda, pdv_id, equipe_id_criador, equipe_comercial_id";
const PAGINA = 1000;

/** Tabela/coluna/função que ainda não existe (migration não aplicada). */
export const ehAusente = (e: any) => !!e && (["42P01", "PGRST205", "PGRST202", "42883", "42703", "PGRST204"].includes(String(e.code)) || /does not exist|could not find/i.test(String(e.message)));

async function paginarPorId<T extends { id: number }>(montar: (ultimoId: number) => any): Promise<T[]> {
  const out: T[] = [];
  let ultimo = 0;
  for (let i = 0; i < 200; i++) {
    const { data, error } = await montar(ultimo).order("id", { ascending: true }).limit(PAGINA);
    if (error) throw error;
    const pg = (data as T[]) || [];
    out.push(...pg);
    if (pg.length < PAGINA) break;
    ultimo = pg[pg.length - 1].id;
  }
  return out;
}

function transicoesDeStatus(linhas: { id: number; proposta_id: number; created_at: string; detalhes: any }[]): LogStatus[] {
  const out: LogStatus[] = [];
  for (const l of linhas) {
    const lista = Array.isArray(l.detalhes) ? l.detalhes : [];
    for (const d of lista) {
      if (d && d.campo === "status_venda") out.push({ proposta_id: Number(l.proposta_id), created_at: l.created_at, de: d.de ?? null, para: d.para ?? null });
    }
  }
  return out;
}

export type Contexto = {
  usuarios: Usuario[];
  equipes: Equipe[];                  // filas (equipes comerciais)
  parceiros: Parceiro[] | null;       // null = tabela comercial_parceiros ainda não existe
  metas: MetaComercial[] | null;      // null = tabela comercial_metas ainda não existe
  podeEditarMetas: boolean | null;    // null = função do banco ainda não existe
};

export async function carregarContexto(): Promise<Contexto> {
  const [us, fs, pc, mt, pe, cf] = await Promise.all([
    supabase.from("usuarios").select("id, email, nome, ativo, fila_id"),
    supabase.from("filas").select("*"),
    supabase.from("comercial_parceiros").select("usuario_id, apelidos, ativo"),
    supabase.from("comercial_metas").select("*").order("competencia", { ascending: false }),
    supabase.rpc("comercial_pode_editar_metas"),
    supabase.from("comercial_categorias_filas").select("fila_id, categoria"),
  ]);
  if (us.error) throw us.error;
  if (fs.error) throw fs.error;
  if (pc.error && !ehAusente(pc.error)) throw pc.error;
  if (mt.error && !ehAusente(mt.error)) throw mt.error;
  if (cf.error && !ehAusente(cf.error)) throw cf.error;
  // categoria persistida (tabela comercial_categorias_filas); sem linha → regra provisória pelo nome
  const catPorFila = new Map<number, Equipe["categoria_comercial"]>(((cf.data as any[]) || []).map(c => [Number(c.fila_id), c.categoria]));
  const equipes: Equipe[] = ((fs.data as any[]) || []).map(f => ({
    id: Number(f.id), nome: String(f.nome ?? ""), equipe_id: f.equipe_id ?? null, ativo: f.ativo,
    responsavel_usuario_id: f.responsavel_usuario_id ?? null, categoria_comercial: catPorFila.get(Number(f.id)) ?? null,
  }));
  const metas: MetaComercial[] | null = mt.error ? null : ((mt.data as any[]) || []).map(normalizarMeta);
  return {
    usuarios: (us.data as Usuario[]) || [],
    equipes,
    parceiros: pc.error ? null : ((pc.data as Parceiro[]) || []),
    metas,
    podeEditarMetas: pe.error ? null : !!pe.data,
  };
}

export const normalizarMeta = (m: any): MetaComercial => ({
  id: m.id, competencia: String(m.competencia).slice(0, 10), pdv_id: m.pdv_id ?? null, equipe_comercial_id: m.equipe_comercial_id ?? null,
  tipo: m.tipo, valor: Number(m.valor), dias_semana: (m.dias_semana || []).map(Number),
  dias_nao_produtivos: (m.dias_nao_produtivos || []).map((d: string) => String(d).slice(0, 10)),
  atualizado_por: m.atualizado_por ?? null, updated_at: m.updated_at ?? null,
});

export type DadosJanela = {
  de: string; ate: string;
  propostas: PropostaPainel[];        // únicas por id
  logs: LogStatus[];                  // transições de status na janela
  jaAprovadasAntes: Set<number>;      // tiveram Biometria OK antes da janela
  carregadoEm: Date;
  erroHistorico?: string | null;      // histórico de status não carregou → Biometria OK indisponível
  /** proposta_id → última entrada em Aguardando instalação (envelhecimento da carteira). null = não carregou. */
  entradaAguardando?: Map<number, string> | null;
};

/** Para a carteira aguardando instalação: quando cada venda entrou (pela última vez) nesse status. Só leitura de logs de status. */
async function carregarEntradaAguardando(props: PropostaPainel[]): Promise<Map<number, string> | null> {
  const ids = props.filter(p => grupoDe(p.status_venda) === "AGUARDANDO_INST").map(p => p.id);
  if (ids.length === 0) return new Map();
  try {
    const LOTE = 150;
    const partes = await Promise.all(Array.from({ length: Math.ceil(ids.length / LOTE) }, (_, i) =>
      paginarPorId<any>(ult => soLogsDeStatus(supabase.from("proposta_logs").select("id, proposta_id, created_at, detalhes"))
        .in("proposta_id", ids.slice(i * LOTE, (i + 1) * LOTE)).gt("id", ult))));
    return ultimaEntradaAguardando(transicoesDeStatus(partes.flat()));
  } catch (e) {
    console.warn("[painel] envelhecimento da carteira indisponível:", e);
    return null;
  }
}

type ResLogs = { ok: true; v: any[] } | { ok: false; e: any };

/** Carrega tudo o que o painel precisa para a janela [de, ate] (dias operacionais). */
/**
 * `escopo`: recorte de acesso do usuário (app/lib/escopo_painel.ts). "nada" não consulta;
 * "restrito" vai como filtro na consulta E é reaplicado linha a linha (regra exata);
 * sem escopo informado a função recusa (falha fechada — nunca carrega "tudo" por omissão).
 */
export async function carregarJanela(de: string, ate: string, escopo?: EscopoPainel): Promise<DadosJanela> {
  if (!escopo) throw new Error("Escopo de acesso não informado.");
  if (escopo.tipo === "nada") throw new Error(`Sem acesso a vendas: ${escopo.motivo}`);
  const fEscopo = filtroEscopoPostgrest(escopo);
  const comEscopo = (q: any) => (fEscopo ? q.or(fEscopo) : q);
  const noEscopo = (p: PropostaPainel) => vendaNoEscopo(p, escopo);
  const fimExcl = inicioDiaBRT(somaDias(ate, 1));
  const iniTs = inicioDiaBRT(de);
  const filtro = filtroPropostasJanela(de, ate, fimExcl);

  // Propostas são obrigatórias (sem elas nada é confiável → erro na tela).
  // O histórico de status só alimenta Biometria OK: se falhar, o resto do painel
  // continua e Biometria OK aparece como INDISPONÍVEL (nunca como zero).
  // escopo e janela combinados num só "or" (and(or(janela),or(escopo))): o supabase-js não junta dois .or()
  const filtroFinal = fEscopo ? `and(or(${filtro}),or(${fEscopo}))` : filtro;
  const propsP = paginarPorId<PropostaPainel>(ult => supabase.from("proposta").select(COLS_PROPOSTA).or(filtroFinal).gt("id", ult))
    .then(ps => ps.filter(noEscopo));
  const entradaP = propsP.then(carregarEntradaAguardando, () => null);
  const [props, logsRes] = await Promise.all([
    propsP,
    paginarPorId<any>(ult => soLogsDeStatus(supabase.from("proposta_logs").select("id, proposta_id, created_at, detalhes"))
      .gte("created_at", iniTs).lt("created_at", fimExcl).gt("id", ult))
      .then((v): ResLogs => ({ ok: true, v }), (e: any): ResLogs => ({ ok: false, e })),
  ]);
  if (logsRes.ok === false) {
    console.warn("[painel] histórico de status indisponível:", logsRes.e);
    return { de, ate, propostas: props, logs: [], jaAprovadasAntes: new Set(), carregadoEm: new Date(),
      erroHistorico: String(logsRes.e?.message || logsRes.e || "erro desconhecido"), entradaAguardando: await entradaP };
  }
  const logs = transicoesDeStatus(logsRes.v);
  // (logs de vendas fora do escopo são descartados abaixo: só ficam os das vendas carregadas no escopo)

  // vendas aprovadas na janela: já tinham sido aprovadas antes? (Biometria OK conta 1 vez)
  const aprovadasJanela = [...new Set(logs.filter(l => etapaAprovada(l.para) && !etapaAprovada(l.de)).map(l => l.proposta_id))];
  const porId = new Map<number, PropostaPainel>(props.map(p => [p.id, p]));
  const LOTE = 150;
  // 1º) vendas aprovadas na janela que não vieram na consulta principal (cadastradas antes): lidas COM o escopo
  const faltando = aprovadasJanela.filter(id => !porId.has(id));
  await Promise.all(Array.from({ length: Math.ceil(faltando.length / LOTE) }, async (_, i) => {
    const { data, error } = await comEscopo(supabase.from("proposta").select(COLS_PROPOSTA).in("id", faltando.slice(i * LOTE, (i + 1) * LOTE)));
    if (error) throw error;
    for (const p of (data as PropostaPainel[]) || []) if (noEscopo(p)) porId.set(p.id, p);
  }));
  // 2º) histórico anterior só das vendas do escopo (nada de ler logs de vendas que o usuário não vê)
  const aprovadas = aprovadasJanela.filter(id => porId.has(id));
  const jaAprovadasAntes = new Set<number>();
  let erroAntes: string | null = null;
  await Promise.all(Array.from({ length: Math.ceil(aprovadas.length / LOTE) }, async (_, i) => {
    try {
      const antes = await paginarPorId<any>(ult => soLogsDeStatus(supabase.from("proposta_logs").select("id, proposta_id, created_at, detalhes"))
        .in("proposta_id", aprovadas.slice(i * LOTE, (i + 1) * LOTE)).lt("created_at", iniTs).gt("id", ult));
      for (const t of transicoesDeStatus(antes)) if (etapaAprovada(t.para) && !etapaAprovada(t.de)) jaAprovadasAntes.add(t.proposta_id);
    } catch (e: any) { erroAntes = String(e?.message || e); console.warn("[painel] histórico anterior indisponível:", e); }
  }));
  const logsNoEscopo = fEscopo ? logs.filter(l => porId.has(l.proposta_id)) : logs;
  return { de, ate, propostas: [...porId.values()], logs: logsNoEscopo, jaAprovadasAntes, carregadoEm: new Date(), erroHistorico: erroAntes, entradaAguardando: await entradaP };
}

export type EntradaMeta = {
  competencia: string; pdv_id: number | null; equipe_comercial_id: number | null;
  tipo: MetaComercial["tipo"]; valor: number; dias_semana: number[]; dias_nao_produtivos: string[];
};

export async function salvarMeta(m: EntradaMeta): Promise<MetaComercial> {
  const { data, error } = await supabase.rpc("salvar_meta_comercial", {
    p_competencia: m.competencia, p_pdv_id: m.pdv_id, p_equipe_comercial_id: m.equipe_comercial_id,
    p_tipo: m.tipo, p_valor: m.valor, p_dias_semana: m.dias_semana, p_dias_nao_produtivos: m.dias_nao_produtivos,
  });
  if (error) throw error;
  return normalizarMeta(data);
}

export async function excluirMeta(id: number): Promise<void> {
  const { error } = await supabase.rpc("excluir_meta_comercial", { p_id: id });
  if (error) throw error;
}

/**
 * Histórico de uma meta (mais recente primeiro). A leitura é liberada pelo banco só para quem
 * pode editar metas; para os demais a RLS devolve lista vazia. null = histórico indisponível.
 */
export async function carregarHistoricoMeta(metaId: number, limite = 12): Promise<AlteracaoMeta[] | null> {
  const { data, error } = await supabase.from("comercial_metas_historico")
    .select("id, acao, usuario, created_at, antes, depois")
    .eq("meta_id", metaId).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(limite);
  if (error) return null;
  return ((data as any[]) || []).map(h => ({
    id: Number(h.id), acao: h.acao, usuario: h.usuario ?? null, created_at: String(h.created_at),
    antes: h.antes ? { tipo: h.antes.tipo, valor: h.antes.valor != null ? Number(h.antes.valor) : undefined } : null,
    depois: h.depois ? { tipo: h.depois.tipo, valor: h.depois.valor != null ? Number(h.depois.valor) : undefined } : null,
  }));
}

/**
 * Ranking público (quem não é admin): só agregados por vendedor, via public.painel_ranking_publico
 * (SECURITY DEFINER, preparada na SEG-02). Retorna null quando a função ainda não existe no banco —
 * o painel mantém o comportamento anterior. Qualquer outro erro é propagado (não vira zero).
 */
export async function carregarRankingPublico(de: string, ate: string, pdvId: number | null): Promise<RankingPublicoLinha[] | null> {
  const { data, error } = await supabase.rpc("painel_ranking_publico", { p_de: de, p_ate: ate, p_pdv_id: pdvId });
  if (error) {
    if (error.code === "PGRST202" || error.code === "42883") return null;
    throw new Error(error.message);
  }
  return ((data as any[]) || []).map(r => ({ usuario_id: Number(r.usuario_id), instalacoes: Number(r.instalacoes) || 0, aprovadas: r.aprovadas === null ? null : Number(r.aprovadas), aguardando: Number(r.aguardando) || 0 }));
}
