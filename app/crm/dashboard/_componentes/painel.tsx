"use client";
// ═══════════════════════════════════════════════════════════════════════════
// Painel Executivo Comercial — composição da tela
// Filtros → dados (fonte injetada) → regras (lib/painel_comercial) → seções.
// ═══════════════════════════════════════════════════════════════════════════
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  INICIO_HISTORICO_STATUS, agregarEquipes, calcularMeta, contarNoIntervalo, contarPorDia, criarIdentificador, distribuicao,
  eventosBiometria, eventosInstalacao, eventosPropostas, fimDoMes, fimEfetivo, fmtInt, fmtPct, grupoDe, hojeOperacional,
  inicioDoMes, linhasVendedores, metaDoEscopo, mesDe, nomeMes, noIntervalo, ordenarRanking, periodoAnterior, pontosDeAtencao,
  resolverPeriodo, serieDiaria, somaMeses, dataBR, envelhecimentoCarteira, responsaveisPorCanal, linhasRankingPublico,
  type RankingPublicoLinha,
  type Evento, type MetaComercial, type Metrica, type ModoPeriodo, type PropostaPainel, type TipoMeta,
} from "../../../lib/painel_comercial";
import type { Contexto, DadosJanela, EntradaMeta } from "../_lib/carregar";
import { ProducaoDiaria } from "./grafico";
import { ModalMeta, ModalVendedores } from "./modais";
import { Carteira, CartaoMeta, DesempenhoEquipes, FaixaKpis, PontosAtencao, ROTULO_APROVACAO, Ranking, Top10, type Kpi, type Verificacao } from "./secoes";
import { ESTILOS, Icone, Saiba } from "./ui";
import { IntervaloDatas } from "../../../components/IntervaloDatas";
import { vendaNoEscopo, type EscopoPainel } from "../../../lib/escopo_painel";

export type FontePainel = {
  carregarContexto: () => Promise<Contexto>;
  /** Recebe o escopo do usuário; nunca carrega sem ele (falha fechada). */
  carregarJanela: (de: string, ate: string, escopo: EscopoPainel) => Promise<DadosJanela>;
  salvarMeta: (m: EntradaMeta) => Promise<MetaComercial>;
  excluirMeta: (id: number) => Promise<void>;
  /** Ranking agregado do banco para quem não vê todas as vendas; null = função ainda não existe (ranking fica indisponível). */
  carregarRankingPublico?: (de: string, ate: string, pdvId: number | null) => Promise<RankingPublicoLinha[] | null>;
  agora?: () => Date;
  aviso?: string;                           // faixa de aviso fixa (ex.: dados de teste)
};

export type AcessoPainel = {
  pdvs: { id: number; nome: string }[];
  pdvSelecionado: string;                  // "" = todos
  setPdv: (id: string) => void;
  pdvTravado: boolean;
  veTudo: boolean;                         // admin/dono/super (critério de administração; o escopo de vendas está em `escopo`)
  adminLocal: boolean;                     // espelho da regra do banco (só para pré-visualização)
  carregandoAcesso: boolean;
  nomeUsuario: string;
  /** Escopo de vendas (app/lib/escopo_painel.ts). undefined = ainda carregando. */
  escopo?: EscopoPainel;
};

const CHAVE_PREVIEW = "painel_metas_preview_dev_v1";

export function Painel({ fonte, acesso }: { fonte: FontePainel; acesso: AcessoPainel }) {
  const agora = fonte.agora ?? (() => new Date());
  const [hoje, setHoje] = useState(() => hojeOperacional(agora()));
  const [modo, setModo] = useState<ModoPeriodo>("mes");
  const [mes, setMes] = useState(() => mesDe(hojeOperacional(agora())));
  const [pers, setPers] = useState<{ de: string; ate: string }>({ de: "", ate: "" });
  const [equipeSel, setEquipeSel] = useState<number | null>(null);
  const [metricaGrafico, setMetricaGrafico] = useState<Metrica | null>(null);
  const [metricaRanking, setMetricaRanking] = useState<TipoMeta | null>(null);
  const [ctx, setCtx] = useState<Contexto | null>(null);
  const [dados, setDados] = useState<DadosJanela | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [modalMeta, setModalMeta] = useState(false);
  const [montado, setMontado] = useState(false);
  // renderiza só no navegador: data/hora, saudação e pré-visualização local dependem do cliente (evita divergência de hidratação)
  useEffect(() => setMontado(true), []);
  const [modalTodos, setModalTodos] = useState(false);
  const [metasPreview, setMetasPreview] = useState<MetaComercial[]>([]);
  const [versao, setVersao] = useState(0);
  const [rankPub, setRankPub] = useState<RankingPublicoLinha[] | null | undefined>(undefined);  // undefined = carregando
  const [erroRankPub, setErroRankPub] = useState<string | null>(null);

  const periodo = useMemo(() => resolverPeriodo(modo, hoje, { mes, de: pers.de, ate: pers.ate }), [modo, hoje, mes, pers]);
  const mesRef = periodo.mesReferencia;
  const anterior = useMemo(() => periodoAnterior(periodo, hoje), [periodo, hoje]);
  const ate = fimEfetivo(periodo, hoje);

  // janela de dados: período + mês de referência inteiro + mesmo período do mês anterior
  const janela = useMemo(() => {
    const ini = [periodo.de, inicioDoMes(mesRef), anterior?.de ?? periodo.de].sort()[0];
    const fimMes = fimDoMes(mesRef);
    const fim = [ate, fimMes > hoje ? hoje : fimMes].sort().reverse()[0];
    return { de: ini, ate: fim < ini ? ini : fim };
  }, [periodo.de, mesRef, anterior, ate, hoje]);

  useEffect(() => {
    let vivo = true;
    fonte.carregarContexto().then(c => { if (vivo) setCtx(c); }).catch(e => { if (vivo) setErro(`Não foi possível carregar equipes e metas: ${e?.message ?? e}`); });
    return () => { vivo = false; };
  }, [fonte, versao]);

  useEffect(() => {
    let vivo = true;
    const esc = acesso.escopo;
    if (!esc) return () => { vivo = false; };
    if (esc.tipo === "nada") { setDados(null); setCarregando(false); setErro(null); return () => { vivo = false; }; }
    setCarregando(true); setErro(null);
    fonte.carregarJanela(janela.de, janela.ate, esc)
      .then(d => { if (vivo) { setDados(d); setCarregando(false); } })
      .catch(e => { if (vivo) { setErro(`Não foi possível carregar as vendas: ${e?.message ?? e}`); setCarregando(false); } });
    return () => { vivo = false; };
  }, [fonte, janela.de, janela.ate, versao, acesso.escopo]);

  const pdvRank = acesso.pdvSelecionado ? Number(acesso.pdvSelecionado) : null;
  useEffect(() => {
    // quem vê todas as vendas calcula o ranking com elas; os demais só recebem agregados do banco
    if (!acesso.escopo || acesso.escopo.tipo === "tudo") { setRankPub(null); return; }
    if (!fonte.carregarRankingPublico) { setRankPub(null); return; }
    let vivo = true;
    setRankPub(undefined); setErroRankPub(null);
    fonte.carregarRankingPublico(periodo.de, ate, pdvRank)
      .then(r => { if (vivo) setRankPub(r); })
      .catch(e => { if (vivo) { setRankPub(null); setErroRankPub(String(e?.message ?? e)); } });
    return () => { vivo = false; };
  }, [fonte, acesso.escopo, periodo.de, ate, pdvRank, versao]);

  useEffect(() => {
    if (ctx?.metas !== null || process.env.NODE_ENV !== "development") return;
    try { setMetasPreview(JSON.parse(localStorage.getItem(CHAVE_PREVIEW) || "[]")); } catch { /* sem pré-visualização */ }
  }, [ctx]);

  const atualizar = useCallback(() => { setHoje(hojeOperacional(agora())); setVersao(v => v + 1); }, [agora]);

  // ─── escopo (filtros + permissões) ────────────────────────────────────────
  const pdvId = acesso.pdvSelecionado ? Number(acesso.pdvSelecionado) : null;
  const preview = !!ctx && ctx.metas === null && process.env.NODE_ENV === "development";
  const metas = ctx?.metas ?? (preview ? metasPreview : []);
  const podeEditar = ctx ? (ctx.podeEditarMetas ?? (preview && acesso.adminLocal)) : false;

  const id = useMemo(() => ctx ? criarIdentificador({ usuarios: ctx.usuarios, equipes: ctx.equipes, parceiros: ctx.parceiros }) : null, [ctx]);
  const equipesComerciais = useMemo(() => (ctx && id ? ctx.equipes.filter(e => id.categoria(e.id) === "equipe") : []), [ctx, id]);
  const equipesDoPdv = useMemo(() => equipesComerciais.filter(e => e.ativo !== false && (pdvId === null || Number(e.equipe_id) === pdvId)), [equipesComerciais, pdvId]);
  useEffect(() => { if (equipeSel !== null && !equipesDoPdv.some(e => e.id === equipeSel)) setEquipeSel(null); }, [equipesDoPdv, equipeSel]);

  const emEscopoPdv = useCallback((p: PropostaPainel) => {
    if (pdvId !== null && Number(p.pdv_id ?? p.equipe_id_criador ?? -1) !== pdvId) return false;
    // escopo de acesso (mesma regra da carga; aqui só como defesa extra). NÃO depende do ranking.
    if (!acesso.escopo || !vendaNoEscopo(p, acesso.escopo)) return false;
    return true;
  }, [pdvId, acesso.escopo]);
  const emEscopo = useCallback((p: PropostaPainel) => emEscopoPdv(p) && (equipeSel === null || Number(p.equipe_comercial_id) === equipeSel), [emEscopoPdv, equipeSel]);

  // ─── eventos ──────────────────────────────────────────────────────────────
  const ev = useMemo(() => {
    if (!dados) return null;
    const porId = new Map(dados.propostas.map(p => [p.id, p]));
    const bioTodos = eventosBiometria(dados.logs, porId, dados.jaAprovadasAntes);
    const pdvProps = dados.propostas.filter(emEscopoPdv);
    const pdvBio = bioTodos.filter(e => emEscopoPdv(e.proposta));
    const filtra = (evs: Evento[]) => evs.filter(e => emEscopo(e.proposta));
    const props = pdvProps.filter(emEscopo);
    const ultimaAlteracao = dados.propostas.reduce((m, p) => (p.updated_at && p.updated_at > m ? p.updated_at : m), "");
    return {
      props, propostas: eventosPropostas(props), instalacoes: eventosInstalacao(props), biometria: filtra(pdvBio),
      pdv: { propostas: eventosPropostas(pdvProps), instalacoes: eventosInstalacao(pdvProps), biometria: pdvBio },
      aguardando: props.filter(p => grupoDe(p.status_venda) === "AGUARDANDO_INST"),
      ultimaAlteracao,
    };
  }, [dados, emEscopo, emEscopoPdv]);

  // Biometria OK exige histórico de status: completo a partir de jul/2026 e carregado sem erro.
  const erroHist = dados?.erroHistorico ?? null;
  const bioDisponivel = (de: string) => !erroHist && de >= INICIO_HISTORICO_STATUS;
  const motivoBio = erroHist
    ? `O histórico de status não pôde ser carregado agora. "${ROTULO_APROVACAO}" fica indisponível (não é zero); os demais indicadores estão corretos.`
    : `"${ROTULO_APROVACAO}" depende do histórico de status, completo só a partir de julho/2026.`;
  const bioPeriodoOk = bioDisponivel(periodo.de);

  // ─── meta ─────────────────────────────────────────────────────────────────
  // meta de equipe: a equipe pertence a uma só Empresa/PDV, então vale a meta dela no mês
  // (preferindo a gravada com o mesmo PDV do filtro). Nunca divide nem herda a meta geral.
  const metaDaEquipe = useCallback((eid: number) => {
    const doMes = metas.filter(m => m.competencia.slice(0, 7) === mesRef && m.equipe_comercial_id === eid);
    return doMes.find(m => m.pdv_id === pdvId) ?? doMes[0] ?? null;
  }, [metas, mesRef, pdvId]);
  const meta = equipeSel !== null ? metaDaEquipe(equipeSel) : metaDoEscopo(metas, mesRef, pdvId, null);
  const tipoMeta: TipoMeta = meta?.tipo ?? "instalacoes";
  const eventosDe = (m: Metrica, fonteEv = ev) => (!fonteEv ? [] : m === "propostas" ? fonteEv.propostas : m === "biometria_ok" ? fonteEv.biometria : fonteEv.instalacoes);
  const calc = useMemo(() => ev ? calcularMeta({ mes: mesRef, hoje, meta, diasPorData: contarPorDia(eventosDe(tipoMeta)) }) : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ev, mesRef, hoje, meta, tipoMeta]);
  const metaIndisponivel = tipoMeta === "biometria_ok" && !bioDisponivel(inicioDoMes(mesRef)) ? motivoBio : null;

  // simulação de meta (modal): mesma regra de cálculo, com a produção real já carregada; não grava nada
  const bioTodos = useMemo(() => dados ? eventosBiometria(dados.logs, new Map(dados.propostas.map(p => [p.id, p])), dados.jaAprovadasAntes) : [], [dados]);
  const simular = useCallback((m: EntradaMeta) => {
    if (!dados || mesDe(m.competencia) !== mesRef) return null;
    if (m.tipo === "biometria_ok" && !bioDisponivel(inicioDoMes(mesRef))) return null;
    const ok = (p: PropostaPainel) => (m.pdv_id === null || Number(p.pdv_id ?? p.equipe_id_criador ?? -1) === m.pdv_id)
      && (m.equipe_comercial_id === null || Number(p.equipe_comercial_id) === m.equipe_comercial_id)
      && !!acesso.escopo && vendaNoEscopo(p, acesso.escopo);
    const evs = m.tipo === "instalacoes" ? eventosInstalacao(dados.propostas.filter(ok)) : bioTodos.filter(e => ok(e.proposta));
    return calcularMeta({ mes: mesRef, hoje, meta: { ...m }, diasPorData: contarPorDia(evs) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dados, mesRef, hoje, bioTodos, acesso.escopo, erroHist]);

  // ─── gráfico ──────────────────────────────────────────────────────────────
  const metrica: Metrica = metricaGrafico ?? tipoMeta;
  const serie = useMemo(() => ev ? serieDiaria(mesRef, hoje, contarPorDia(eventosDe(metrica)), {
    metaDiaria: meta && metrica === meta.tipo ? calc?.metaDiariaPlanejada ?? null : null,
    diasSemana: meta?.dias_semana, naoProdutivos: meta?.dias_nao_produtivos,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }) : null, [ev, mesRef, hoje, metrica, meta, calc]);

  // ─── período: KPIs, carteira, equipes, ranking ───────────────────────────
  const noPer = (e: Evento) => noIntervalo(e.dia, periodo.de, ate);
  const base = useMemo(() => ev ? {
    propostasPeriodo: ev.propostas.filter(noPer).map(e => e.proposta),
    bioPeriodo: bioPeriodoOk ? ev.biometria.filter(noPer) : [],
    instPeriodo: ev.instalacoes.filter(noPer),
    aguardandoAtual: ev.aguardando,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  } : null, [ev, periodo.de, ate, bioPeriodoOk]);
  const carteira = useMemo(() => base ? distribuicao(base.propostasPeriodo) : null, [base]);
  const carteiraAnt = useMemo(() => ev && anterior ? distribuicao(ev.propostas.filter(e => noIntervalo(e.dia, anterior.de, anterior.ate)).map(e => e.proposta)) : null, [ev, anterior]);

  const nomeEquipe = useCallback((eid: number | null) => (eid === null ? "Sem equipe" : ctx?.equipes.find(e => e.id === eid)?.nome ?? `Equipe ${eid}`), [ctx]);

  const equipesAgg = useMemo(() => {
    if (!base || !ctx || !id || !ev) return null;
    const lista = equipeSel !== null ? equipesDoPdv.filter(e => e.id === equipeSel) : equipesDoPdv;
    const instMes = ev.pdv.instalacoes.filter(e => mesDe(e.dia) === mesRef && e.dia <= hoje);
    const bioMes = ev.pdv.biometria.filter(e => mesDe(e.dia) === mesRef && e.dia <= hoje);
    const r = agregarEquipes({
      base, id, equipes: lista, usuarios: ctx.usuarios,
      metasEquipe: metaDaEquipe,
      realizadoMesEquipe: (eid, tipo) => (tipo === "instalacoes" ? instMes : bioMes).filter(e => id.canalDaProposta(e.proposta).equipeId === eid).length,
    });
    const visiveis = new Set(lista.map(e => e.id));
    return { ...r, equipes: r.equipes.filter(e => visiveis.has(e.equipeId)) };
  }, [base, ctx, id, ev, equipesDoPdv, equipeSel, metaDaEquipe, mesRef, hoje]);

  const equipesAbaixo = useMemo(() => {
    if (!equipesAgg || !ev || !id) return [];
    const bioMesOk = bioDisponivel(inicioDoMes(mesRef));
    // meta de biometria sem histórico confiável: não dá para afirmar que a equipe está abaixo
    return equipesAgg.equipes.filter(e => e.meta && (e.meta.tipo === "instalacoes" || bioMesOk)).flatMap(e => {
      const evs = (e.meta!.tipo === "instalacoes" ? ev.pdv.instalacoes : ev.pdv.biometria).filter(x => id.canalDaProposta(x.proposta).equipeId === e.equipeId);
      const c = calcularMeta({ mes: mesRef, hoje, meta: e.meta, diasPorData: contarPorDia(evs) });
      return c.situacao === "abaixo" ? [{ nome: e.nome, percentual: c.percentual ?? 0 }] : [];
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [equipesAgg, ev, id, mesRef, hoje, erroHist]);

  const metricaRank: TipoMeta = metricaRanking ?? tipoMeta;
  // Quem não é admin: ranking/Top 10 vêm só de agregados do banco (nenhuma venda individual).
  // Admin: calculado das vendas carregadas (com carteira e conversão).
  const rankingSoAgregado = !!acesso.escopo && acesso.escopo.tipo !== "tudo";
  const usaRankingPublico = rankingSoAgregado && rankPub !== null && rankPub !== undefined;
  // sem a função agregada: ranking INDISPONÍVEL (nunca calculado com vendas de fora do escopo nem com o escopo parcial)
  const rankingIndisponivel = rankingSoAgregado && rankPub === null
    ? (erroRankPub ? `Não foi possível carregar o ranking agora (${erroRankPub}). Use Atualizar para tentar de novo.` : "Depende da função de ranking agregado do banco (migration de segurança ainda não aplicada). Por segurança, o ranking não é calculado com vendas de fora do seu escopo.")
    : null;
  const linhasVend = useMemo(() => {
    if (!id || !ctx) return [];
    if (rankingIndisponivel) return [];
    if (usaRankingPublico) {
      const l = linhasRankingPublico(rankPub!, ctx.usuarios, id);
      return equipeSel === null ? l : l.filter(x => x.equipeId === equipeSel);
    }
    return base ? linhasVendedores(base, id) : [];
  }, [base, id, ctx, usaRankingPublico, rankPub, equipeSel, rankingIndisponivel]);
  const top10 = useMemo(() => ordenarRanking(linhasVend, metricaRank, 10), [linhasVend, metricaRank]);
  const todos = useMemo(() => ordenarRanking(linhasVend, metricaRank, Infinity, true), [linhasVend, metricaRank]);

  // ─── KPIs ─────────────────────────────────────────────────────────────────
  const rotuloAnt = anterior ? (anterior.de === anterior.ate ? `vs ${dataBR(anterior.de).slice(0, 5)}` : `vs ${dataBR(anterior.de).slice(0, 5)}–${dataBR(anterior.ate).slice(0, 5)}`) : "";
  const kpis: Kpi[] = useMemo(() => {
    if (!ev || !base || !carteira) return [
      { chave: "p", rotulo: "Propostas cadastradas", icone: "doc", natureza: "Produção no período", valor: 0 },
      { chave: "b", rotulo: ROTULO_APROVACAO, icone: "digital", natureza: "Produção no período", valor: 0 },
      { chave: "i", rotulo: "Instalações concluídas", icone: "ok", natureza: "Produção no período", valor: 0 },
      { chave: "a", rotulo: "Aguardando instalação", icone: "relogio", natureza: "Situação atual", valor: 0 },
      { chave: "c", rotulo: "Canceladas", icone: "xcirc", natureza: "Situação atual", valor: 0 },
      { chave: "v", rotulo: "Vendedores ativos", icone: "pessoas", natureza: "Produção no período", valor: 0 },
    ];
    const comp = (evs: Evento[], atual: number) => (anterior ? { atual, anterior: contarNoIntervalo(evs, anterior.de, anterior.ate), rotulo: rotuloAnt } : null);
    const resp = id ? responsaveisPorCanal(base.propostasPeriodo, id) : { equipe: 0, parceiro: 0, indicacao: 0 };
    const outros = [resp.parceiro ? `${fmtInt(resp.parceiro)} parc.` : "", resp.indicacao ? `${fmtInt(resp.indicacao)} indic.` : ""].filter(Boolean).join(" · ");
    return [
      { chave: "p", rotulo: "Propostas cadastradas", icone: "doc", natureza: "Produção no período", valor: carteira.total, variacao: comp(ev.propostas, carteira.total) },
      bioPeriodoOk
        ? { chave: "b", rotulo: ROTULO_APROVACAO, icone: "digital", natureza: "Produção no período", valor: base.bioPeriodo.length, cor: "var(--violeta)",
          variacao: anterior && bioDisponivel(anterior.de) ? comp(ev.biometria, base.bioPeriodo.length) : null,
          complemento: anterior && !bioDisponivel(anterior.de) ? "sem histórico para comparar" : undefined }
        : { chave: "b", rotulo: ROTULO_APROVACAO, icone: "digital", natureza: "Produção no período", valor: null, indisponivel: erroHist ? "Histórico de status indisponível agora" : "Sem histórico confiável antes de jul/2026" },
      { chave: "i", rotulo: "Instalações concluídas", icone: "ok", natureza: "Produção no período", valor: base.instPeriodo.length, cor: "var(--verde)", variacao: comp(ev.instalacoes, base.instPeriodo.length) },
      { chave: "a", rotulo: "Aguardando instalação", icone: "relogio", natureza: "Situação atual", valor: ev.aguardando.length, cor: "var(--azul)", complemento: "de qualquer data de venda" },
      { chave: "c", rotulo: "Canceladas", icone: "xcirc", natureza: "Situação atual", valor: carteira.grupos.CANCELADA, cor: "var(--vermelho)",
        complemento: carteira.total > 0 ? `${fmtPct((carteira.grupos.CANCELADA / carteira.total) * 100, 0)} das propostas` : "sem propostas no período" },
      { chave: "v", rotulo: "Vendedores ativos", icone: "pessoas", natureza: "Produção no período", valor: resp.equipe,
        complemento: outros ? `de equipes · + ${outros}` : "de equipes, com proposta" },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ev, base, carteira, anterior, bioPeriodoOk, id, rotuloAnt]);

  // sem histórico de biometria, a meta de biometria não gera alerta (seria zero falso)

  // o que de fato foi verificado (para não afirmar "nada a corrigir" quando faltou dado ou meta)
  const verificacoes: Verificacao[] = useMemo(() => {
    if (!calc) return [];
    const v: Verificacao[] = [];
    if (calc.fase === "corrente") {
      v.push(!meta ? { rotulo: "Projeção × meta", estado: "indisponivel", detalhe: "sem meta configurada" }
        : metaIndisponivel ? { rotulo: "Projeção × meta", estado: "indisponivel", detalhe: "sem histórico de status" }
        : { rotulo: "Projeção × meta", estado: "ok" });
      if (!meta || meta.tipo === "instalacoes") v.push(meta ? { rotulo: "Carteira × meta", estado: "ok" } : { rotulo: "Carteira × meta", estado: "indisponivel", detalhe: "sem meta configurada" });
    }
    v.push(carteiraAnt && carteiraAnt.total > 0 ? { rotulo: "Cancelamentos × mês anterior", estado: "ok" } : { rotulo: "Cancelamentos × mês anterior", estado: "indisponivel", detalhe: "sem período anterior comparável" });
    v.push((equipesAgg?.equipes ?? []).some(e => e.meta) ? { rotulo: "Equipes × meta", estado: "ok" } : { rotulo: "Equipes × meta", estado: "indisponivel", detalhe: "nenhuma equipe com meta" });
    if (erroHist) v.push({ rotulo: "Histórico de status", estado: "indisponivel", detalhe: "não carregou" });
    return v;
  }, [calc, meta, metaIndisponivel, carteiraAnt, equipesAgg, erroHist]);

  const envelhecimento = useMemo(() => {
    if (!dados || !ev || carregando) return undefined;
    if (!dados.entradaAguardando) return null;   // não carregou: indisponível (nunca zero)
    return envelhecimentoCarteira(ev.aguardando, dados.entradaAguardando, hoje);
  }, [dados, ev, carregando, hoje]);

  // sem histórico de biometria, a meta de biometria não gera alerta (seria zero falso)
  const alertas = useMemo(() => calc && !metaIndisponivel ? pontosDeAtencao({
    calc, tipo: meta ? meta.tipo : null, aguardandoInstalacao: ev ? ev.aguardando.length : null,
    cancelAtual: carteira?.grupos.CANCELADA ?? null, cancelAnterior: carteiraAnt?.grupos.CANCELADA ?? null,
    propostasAtual: carteira?.total ?? null, propostasAnterior: carteiraAnt?.total ?? null,
    equipesAbaixo, fmt: fmtInt,
    instalacoesPorEquipe: (equipesAgg?.equipes ?? []).map(e => ({ nome: e.nome, qtd: e.instalacoes })),
    envelhecimento: envelhecimento ?? null,
  }) : [], [calc, metaIndisponivel, meta, ev, carteira, carteiraAnt, equipesAbaixo, equipesAgg, envelhecimento]);

  // ─── ações da meta ────────────────────────────────────────────────────────
  const salvarMeta = async (m: EntradaMeta) => {
    if (preview) {
      const nova: MetaComercial = { ...m, id: Date.now(), atualizado_por: "pré-visualização local", updated_at: new Date().toISOString() };
      const lista = [...metasPreview.filter(x => !(x.competencia === m.competencia && x.pdv_id === m.pdv_id && x.equipe_comercial_id === m.equipe_comercial_id)), nova];
      localStorage.setItem(CHAVE_PREVIEW, JSON.stringify(lista)); setMetasPreview(lista); return;
    }
    const salva = await fonte.salvarMeta(m);
    setCtx(c => c ? { ...c, metas: [...(c.metas ?? []).filter(x => x.id !== salva.id), salva] } : c);
  };
  const excluirMeta = async (m: MetaComercial) => {
    if (preview) { const lista = metasPreview.filter(x => x.id !== m.id); localStorage.setItem(CHAVE_PREVIEW, JSON.stringify(lista)); setMetasPreview(lista); return; }
    await fonte.excluirMeta(m.id!);
    setCtx(c => c ? { ...c, metas: (c.metas ?? []).filter(x => x.id !== m.id) } : c);
  };

  // ─── rótulos ──────────────────────────────────────────────────────────────
  const nomePdv = pdvId === null ? "Todas as empresas" : acesso.pdvs.find(p => p.id === pdvId)?.nome ?? "PDV";
  const escopo = equipeSel !== null ? `${nomePdv} · ${nomeEquipe(equipeSel)}` : nomePdv;
  const rotuloPeriodo = periodo.modo === "mes" ? nomeMes(periodo.mesReferencia) : periodo.rotulo;
  const saudacao = (() => { const h = Number(new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", hour12: false, timeZone: "America/Sao_Paulo" }).format(agora())); return h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite"; })();
  const limiteFuturo = somaMeses(mesDe(hoje), 3);
  const carregandoTudo = carregando || !ctx || acesso.carregandoAcesso;
  const carregandoRank = carregandoTudo || (rankingSoAgregado && !!fonte.carregarRankingPublico && rankPub === undefined);
  const pdvDaEquipe = useCallback((eid: number) => {
    if (pdvId !== null || acesso.pdvs.length < 2) return null;
    const e = ctx?.equipes.find(x => x.id === eid);
    return e?.equipe_id ? acesso.pdvs.find(p => p.id === Number(e.equipe_id))?.nome ?? null : null;
  }, [pdvId, acesso.pdvs, ctx]);
  // avisos só quando há limitação real NESTA carga (nada de faixa técnica permanente)
  const avisos: string[] = [];
  if (acesso.escopo?.tipo === "restrito") avisos.push(usaRankingPublico
    ? "Indicadores: só as vendas do seu escopo de acesso (as mesmas da tela de Vendas). Ranking e Top 10: totais por vendedor do ranking público, sem vendas individuais."
    : "Indicadores: só as vendas do seu escopo de acesso (as mesmas da tela de Vendas).");
  if (erroHist) avisos.push(`Histórico de status indisponível nesta carga: "${ROTULO_APROVACAO}" não exibida. Use Atualizar para tentar de novo.`);

  if (!montado) return <div className="pec" style={{ minHeight: "100%", background: "transparent" }}><style>{ESTILOS}</style></div>;

  return (
    <div className="pec" style={{ minHeight: "100%", background: "transparent" }}>
      <style>{ESTILOS}</style>
      <div style={{ maxWidth: 1880, margin: "0 auto", display: "grid", gap: 16 }}>
        {fonte.aviso && <p role="note" style={{ margin: 0, padding: "7px 12px", borderRadius: 8, background: "var(--ambar-s)", border: "1px solid var(--ambar-b)", color: "var(--ambar)", fontWeight: 700, fontSize: 12.5 }}>{fonte.aviso}</p>}

        {/* ═══ cabeçalho e filtros ═══ */}
        <header>
          <div className="topo">
            <svg className="topo-arte" viewBox="0 0 520 260" aria-hidden="true" fill="none">
              {[60, 100, 140, 180, 220].map(r => <circle key={r} cx="400" cy="120" r={r} stroke="rgba(255,255,255,.10)" strokeWidth="1" />)}
              <path d="M40 250 C 180 160, 300 230, 520 90" stroke="rgba(110,231,183,.28)" strokeWidth="1.5" />
              <path d="M90 260 C 220 190, 330 250, 520 140" stroke="rgba(255,255,255,.10)" strokeWidth="1" />
            </svg>
            <div className="topo-marca">
              {/* marca oficial (public/logo-unita-group.png, só com as margens transparentes recortadas) */}
              <img className="topo-logo" src="/logo-unita-group-recorte.png" alt="Grupo Unità" width={94} height={46} />
              <span className="topo-sep" aria-hidden="true" />
              <div style={{ minWidth: 0 }}>
                <h1>Painel Executivo Comercial</h1>
                <p className="topo-sub">Acompanhe os resultados, metas e desempenho da operação comercial.</p>
              </div>
            </div>
            <div className="topo-info">
              <span className="num" aria-live="polite" style={{ textAlign: "right", lineHeight: 1.45 }}>
                {saudacao}{acesso.nomeUsuario ? `, ${acesso.nomeUsuario.split(" ")[0]}` : ""}<br />
                {carregando ? "atualizando…" : dados ? <>dados de {dados.carregadoEm.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}{ev?.ultimaAlteracao ? ` · última venda alterada em ${new Date(ev.ultimaAlteracao).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}` : ""}</> : null}
              </span>
              <button type="button" className="btn btn-ico" aria-label="Atualizar dados" title="Atualizar dados" onClick={atualizar} disabled={carregando}><Icone nome="atualizar" tam={16} /></button>
            </div>
          </div>
          <div className="filtros" role="group" aria-label="Filtros do painel">
            <span className="filtros-rot so-largo">Filtros</span>
              {acesso.pdvTravado ? (
                <span className="sel" style={{ display: "inline-flex", alignItems: "center", gap: 6, paddingRight: 12 }} title="Seu acesso é restrito a esta Empresa/PDV"><Icone nome="pin" tam={15} />{nomePdv}</span>
              ) : (
                <select className="sel u-select" aria-label="Empresa/PDV" value={acesso.pdvSelecionado} onChange={e => acesso.setPdv(e.target.value)}>
                  <option value="">Todas as empresas</option>
                  {acesso.pdvs.map(p => <option key={p.id} value={p.id}>{p.nome}</option>)}
                </select>
              )}
              <select className="sel u-select" aria-label="Equipe" value={equipeSel ?? ""} onChange={e => setEquipeSel(e.target.value ? Number(e.target.value) : null)} disabled={equipesDoPdv.length === 0}>
                <option value="">Todas as equipes</option>
                {equipesDoPdv.map(e => <option key={e.id} value={e.id}>{e.nome}{pdvId === null && acesso.pdvs.length > 1 && e.equipe_id ? ` · ${acesso.pdvs.find(p => p.id === Number(e.equipe_id))?.nome ?? ""}` : ""}</option>)}
              </select>
              <div className="seg" role="group" aria-label="Período">
                {([["hoje", "Hoje"], ["semana", "Semana"], ["mes", "Mês"], ["trimestre", "Trimestre"], ["personalizado", "Personalizado"]] as [ModoPeriodo, string][]).map(([m, r]) => (
                  <button key={m} type="button" aria-pressed={modo === m} onClick={() => {
                    if (m === "personalizado" && !pers.de) setPers({ de: inicioDoMes(mesDe(hoje)), ate: hoje });
                    setModo(m);
                  }}>{r}</button>
                ))}
              </div>
              {modo === "mes" && (
                <div style={{ display: "inline-flex", alignItems: "center", border: "1px solid var(--borda)", borderRadius: 8, background: "#fff", height: 36 }}>
                  <button type="button" className="btn btn-ico" style={{ border: 0, height: 34, width: 32 }} aria-label="Mês anterior" onClick={() => setMes(m => somaMeses(m, -1))}><Icone nome="esq" tam={16} /></button>
                  <span className="num" aria-live="polite" style={{ minWidth: 108, textAlign: "center", fontSize: 13.5, fontWeight: 650, color: "var(--texto)" }}>{nomeMes(mes)}</span>
                  <button type="button" className="btn btn-ico" style={{ border: 0, height: 34, width: 32 }} aria-label="Próximo mês" disabled={mes >= limiteFuturo} onClick={() => setMes(m => somaMeses(m, 1))}><Icone nome="dir" tam={16} /></button>
                </div>
              )}
              {modo === "personalizado" && <IntervaloDatas de={pers.de} ate={pers.ate} onChange={(de, a) => setPers({ de: de || a, ate: a || de })} ariaLabel="Período personalizado" />}
            {periodo.modo !== "mes" && <span className="num" style={{ fontSize: 12.5, color: "var(--texto3)" }}>Meta e gráfico de <b style={{ color: "var(--texto2)" }}>{nomeMes(mesRef)}</b></span>}
          </div>
          {avisos.length > 0 && (
            <ul role="note" style={{ listStyle: "none", margin: "10px 0 0", padding: 0, display: "flex", flexWrap: "wrap", gap: "4px 16px", fontSize: 12.5, color: "var(--texto2)" }}>
              {avisos.map(a => <li key={a} style={{ display: "inline-flex", gap: 6, alignItems: "center" }}><Icone nome="info" tam={14} cor="var(--azul)" />{a}</li>)}
            </ul>
          )}
        </header>

        {acesso.escopo?.tipo === "nada" ? (
          <div role="alert" className="card" style={{ padding: 20, display: "flex", gap: 14, alignItems: "flex-start", borderColor: "var(--ambar-b)" }}>
            <span style={{ color: "var(--ambar)" }}><Icone nome="cadeado" tam={20} /></span>
            <div>
              <p style={{ margin: 0, fontWeight: 700 }}>Não foi possível identificar o seu escopo de acesso</p>
              <p style={{ margin: "4px 0 12px", fontSize: 13, color: "var(--texto3)" }}>{acesso.escopo.motivo} Por segurança, o painel não exibe vendas nesse caso. Procure um administrador para revisar o seu cadastro.</p>
              <button type="button" className="btn" onClick={atualizar}><Icone nome="atualizar" tam={15} />Tentar novamente</button>
            </div>
          </div>
        ) : erro ? (
          <div role="alert" className="card" style={{ padding: 20, display: "flex", gap: 14, alignItems: "flex-start", borderColor: "var(--vermelho-b)" }}>
            <span style={{ color: "var(--vermelho)" }}><Icone nome="alerta" tam={20} /></span>
            <div>
              <p style={{ margin: 0, fontWeight: 700 }}>Os dados do painel não foram carregados</p>
              <p style={{ margin: "4px 0 12px", fontSize: 13, color: "var(--texto3)" }}>{erro}. Nenhum número foi exibido para não mostrar resultados incompletos.</p>
              <button type="button" className="btn" onClick={atualizar}><Icone nome="atualizar" tam={15} />Tentar novamente</button>
            </div>
          </div>
        ) : (
          <div className="grade">
            <div className="heroi">
              <CartaoMeta className="a-meta" mes={mesRef} escopo={escopo} tipo={tipoMeta} meta={meta} calc={calc} metasDisponiveis={!!ctx && ctx.metas !== null} preview={preview}
                podeEditar={!!podeEditar} aguardandoInstalacao={ev ? ev.aguardando.length : null} indisponivel={metaIndisponivel}
                onConfigurar={() => setModalMeta(true)} onSimular={() => setModalMeta(true)} carregando={carregandoTudo} />
              <PontosAtencao className="a-alertas" alertas={alertas} carregando={carregandoTudo} verificacoes={verificacoes} />
              <FaixaKpis className="a-kpis" kpis={kpis} carregando={carregandoTudo} rotuloPeriodo={rotuloPeriodo} foco={tipoMeta === "instalacoes" ? "i" : "b"} />
            </div>
            <ProducaoDiaria className="c7" mes={mesRef} metrica={metrica} onMetrica={setMetricaGrafico} serie={serie} carregando={carregandoTudo}
              mostrarMeta={!!meta && metrica === meta.tipo} ritmoNecessario={calc?.ritmoNecessario ?? null}
              indisponivel={metrica === "biometria_ok" && !bioDisponivel(inicioDoMes(mesRef)) ? motivoBio : null} />
            <Carteira className="c5" d={carteira} rotulo={rotuloPeriodo} carregando={carregandoTudo} envelhecimento={envelhecimento} />
            <DesempenhoEquipes className="c-eq alinha-topo" linhas={equipesAgg?.equipes ?? []} canais={equipeSel === null ? equipesAgg?.canais ?? [] : []} carregando={carregandoTudo}
              rotulo={rotuloPeriodo} mesRef={mesRef} provisoria={!!id?.classificacaoProvisoria} bioDisponivel={bioPeriodoOk} pdvDaEquipe={pdvDaEquipe} />
            <Ranking className="c-rk alinha-topo" linhas={top10} metrica={metricaRank} onMetrica={setMetricaRanking} nomeEquipe={nomeEquipe} carregando={carregandoRank} rotulo={rotuloPeriodo} bioDisponivel={bioPeriodoOk} indisponivel={rankingIndisponivel} />
            <Top10 className="c12" linhas={top10} metrica={metricaRank} nomeEquipe={nomeEquipe} carregando={carregandoRank} rotulo={rotuloPeriodo} bioDisponivel={bioPeriodoOk} indisponivel={rankingIndisponivel}
              totalElegiveis={todos.length} onVerTodos={() => setModalTodos(true)} />
          </div>
        )}

        <footer style={{ paddingBottom: 8 }}>
          <Saiba rotulo="Como os números são contados">
            <p><b>Instalações</b>: vendas Instaladas/Backlog no dia da instalação (mesma regra do cálculo oficial de metas e comissão).</p>
            <p><b>{ROTULO_APROVACAO}</b>: primeira entrada da venda em Aguardando instalação, pelo histórico de status — nome provisório, até a operação confirmar se equivale a Biometria OK. Histórico completo só a partir de julho/2026.</p>
            <p><b>Propostas</b>: data da venda, sem excluídas. Horário de Brasília. Projeções são estimativas pelo ritmo atual, não resultado garantido.</p>
            <p><b>Escopo</b>: os indicadores usam as vendas que você pode ver (as mesmas da tela de Vendas), incluindo parceiros e indicações. O ranking e o Top 10 mostram só vendedores de equipes comerciais.</p>
          </Saiba>
        </footer>
      </div>

      {modalMeta && ctx && (
        <ModalMeta mesInicial={mesRef} pdvInicial={pdvId} equipeInicial={equipeSel} metas={metas} tipoPadrao={tipoMeta}
          pdvs={acesso.pdvTravado ? acesso.pdvs.filter(p => p.id === pdvId) : acesso.pdvs}
          equipes={equipesComerciais.filter(e => e.ativo !== false).map(e => ({ id: e.id, nome: e.nome, pdvId: e.equipe_id ?? null }))}
          simular={simular} podeSalvar={!!podeEditar && (!!ctx.metas || preview)} preview={preview}
          onFechar={() => setModalMeta(false)} onSalvar={salvarMeta} onExcluir={excluirMeta} />
      )}
      {modalTodos && <ModalVendedores linhas={todos} metrica={metricaRank} nomeEquipe={nomeEquipe} bioDisponivel={bioPeriodoOk} rotulo={rotuloPeriodo} onFechar={() => setModalTodos(false)} />}
    </div>
  );
}
