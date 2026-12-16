"use client";
// Painel Executivo Comercial — seções (apresentação; nenhuma regra de negócio aqui)
import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import {
  GRUPO_INFO, GRUPOS_ORDEM, ROTULO_METRICA, interpretarMeta, fmtDec, fmtInt, fmtPct, nomeMes, diaCurto,
  type Alerta, type CalculoMeta, type Distribuicao, type Envelhecimento, type LinhaCanal, type LinhaEquipe, type LinhaVendedor,
  type MetaComercial, type TipoMeta, type Grupo,
} from "../../../lib/painel_comercial";
import { Barra, Esqueleto, Icone, Saiba, Secao, Selo, TOM_GRUPO, Vazio } from "./ui";

const n = (v: number | null | undefined) => (v === null || v === undefined ? "—" : fmtInt(v));
/** Nome exibido da métrica de aprovação: o banco comprova a entrada em Aguardando instalação, não a biometria em si. */
export const ROTULO_APROVACAO = "Aprovadas para instalação";
const unidadeMeta = (t: TipoMeta, qtd = 2) => (t === "biometria_ok" ? (qtd === 1 ? "aprovação" : "aprovações") : (qtd === 1 ? "instalação" : "instalações"));

// ═══ 1. Meta comercial ══════════════════════════════════════════════════════
export type PropsMeta = {
  mes: string; escopo: string; tipo: TipoMeta; meta: MetaComercial | null; calc: CalculoMeta | null;
  metasDisponiveis: boolean; preview: boolean; podeEditar: boolean; aguardandoInstalacao: number | null;
  indisponivel: string | null; onConfigurar: () => void; onSimular: () => void; carregando: boolean; className?: string;
};

const SITUACAO: Record<string, { tom: "verde" | "azul" | "vermelho" | "ambar" | "neutro"; icone: string; texto: string }> = {
  atingida: { tom: "verde", icone: "ok", texto: "Meta atingida" },
  no_ritmo: { tom: "verde", icone: "sobe", texto: "No ritmo da meta" },
  abaixo: { tom: "ambar", icone: "desce", texto: "Abaixo do ritmo esperado" },
  inicio: { tom: "neutro", icone: "relogio", texto: "Primeiro dia produtivo" },
  nao_iniciado: { tom: "neutro", icone: "calendario", texto: "Mês ainda não iniciado" },
  nao_atingida: { tom: "vermelho", icone: "xcirc", texto: "Mês encerrado sem atingir a meta" },
  sem_dias: { tom: "ambar", icone: "alerta", texto: "Sem dias produtivos configurados" },
};

function Ind({ rotulo, valor, detalhe, cor }: { rotulo: string; valor: ReactNode; detalhe?: ReactNode; cor?: string }) {
  return (
    <div style={{ minWidth: 0 }}>
      <p className="rotulo" style={{ margin: 0 }}>{rotulo}</p>
      <p className="num" style={{ margin: "3px 0 0", fontSize: 26, fontWeight: 700, color: cor ?? "var(--texto)", lineHeight: 1.1, letterSpacing: "-0.015em" }}>{valor}</p>
      {detalhe && <p style={{ margin: "3px 0 0", fontSize: 12, color: "var(--texto3)", lineHeight: 1.35 }}>{detalhe}</p>}
    </div>
  );
}

export function CartaoMeta(p: PropsMeta) {
  const { calc, meta, tipo } = p;
  const tipoEfetivo = meta?.tipo ?? tipo;
  const titulo = "Meta comercial";
  const sub = <>{nomeMes(p.mes)} · {p.escopo} · {ROTULO_METRICA[tipoEfetivo]}</>;
  const podeConfigurar = p.podeEditar && (p.metasDisponiveis || p.preview);
  const acoes = (
    <>
      {calc && !p.indisponivel && <button type="button" className="btn" onClick={p.onSimular} title="Ver o impacto de outro valor de meta, sem gravar"><Icone nome="simular" tam={15} />Simular</button>}
      {podeConfigurar && (meta || p.indisponivel || p.carregando || !calc) && <button type="button" className="btn btn-pri" onClick={p.onConfigurar}><Icone nome="lapis" tam={15} />{meta ? "Alterar meta" : "Configurar meta"}</button>}
    </>
  );

  if (p.carregando || !calc) {
    return (
      <Secao id="sec-meta" titulo={titulo} icone="alvo" tom="institucional" sub={sub} className={`card-meta ${p.className ?? ""}`}>
        <div className="meta-corpo">
          <div style={{ paddingRight: 20 }}><Esqueleto h={46} w="55%" /><Esqueleto h={10} estilo={{ marginTop: 22 }} /><Esqueleto h={24} w="40%" estilo={{ marginTop: 16 }} /></div>
          <div className="meta-ind">{[0, 1, 2].map(i => <div key={i} className="mg"><Esqueleto h={14} w="50%" /><Esqueleto h={46} /><Esqueleto h={46} /></div>)}</div>
        </div>
      </Secao>
    );
  }

  const pct = calc.percentual;
  const sit = calc.situacao !== "sem_meta" ? SITUACAO[calc.situacao] : null;
  const corrente = calc.fase === "corrente";
  const esperadoPct = meta && calc.esperadoAteAData !== null && corrente && calc.diasDecorridos > 0 ? (calc.esperadoAteAData / meta.valor) * 100 : null;
  const potencial = tipoEfetivo === "instalacoes" && p.aguardandoInstalacao !== null && calc.fase !== "futuro" ? calc.realizado + p.aguardandoInstalacao : null;
  const acimaPlanejado = calc.ritmoNecessario !== null && calc.metaDiariaPlanejada !== null && calc.ritmoNecessario > calc.metaDiariaPlanejada;
  const leitura = interpretarMeta(calc, tipoEfetivo);

  return (
    <Secao id="sec-meta" titulo={titulo} icone="alvo" tom="institucional" sub={sub} className={`card-meta ${p.className ?? ""}`} acao={acoes}>
      {p.preview && (
        <p role="note" style={{ margin: "-4px 0 12px", fontSize: 12.5, color: "var(--ambar)", display: "flex", gap: 6, alignItems: "center" }}>
          <Icone nome="info" tam={14} />Configuração local de teste (ambiente de desenvolvimento): a meta fica só neste navegador, não no banco.
        </p>
      )}
      {p.indisponivel ? <Vazio icone="info" titulo="Indicador indisponível para este mês" texto={p.indisponivel} /> : (
        <div className={`meta-corpo${meta ? "" : " sem-meta"}`}>
          {/* realizado × meta */}
          <div style={{ minWidth: 0, display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
              <p className="num" style={{ margin: 0, lineHeight: 1, color: "var(--texto)", whiteSpace: "nowrap" }}>
                <span style={{ fontSize: 52, fontWeight: 800, letterSpacing: "-0.04em", color: "var(--marca)" }}>{fmtInt(calc.realizado)}</span>
                {meta && <span style={{ fontSize: 24, fontWeight: 550, color: "var(--texto3)", letterSpacing: "-0.01em" }}> / {fmtInt(meta.valor)}</span>}
              </p>
              {meta && pct !== null && (
                <p className="num" style={{ margin: 0, textAlign: "right", lineHeight: 1 }}>
                  <span className="meta-pct" style={{ color: pct >= 100 ? "var(--verde)" : "var(--marca)" }}>{fmtPct(pct)}</span>
                  <span style={{ fontSize: 12.5, color: "var(--texto3)" }}>da meta</span>
                </p>
              )}
            </div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
              <p style={{ margin: 0, fontSize: 13.5, color: "var(--texto3)" }}>
                {ROTULO_METRICA[tipoEfetivo]} em {nomeMes(p.mes)}{calc.hojeQtd > 0 && corrente ? <> · <b className="num" style={{ color: "var(--texto2)" }}>{fmtInt(calc.hojeQtd)}</b> hoje</> : null}
              </p>
              {meta && sit && !leitura && <Selo tom={sit.tom} icone={sit.icone}>{sit.texto}</Selo>}
            </div>

            {meta ? (
              <>
                <div className="meta-barra" style={{ position: "relative", marginTop: 18 }}>
                  <Barra pct={pct ?? 0} altura={14} cor={(pct ?? 0) >= 100 ? "linear-gradient(90deg, var(--verde-m), var(--verde))" : "linear-gradient(90deg, var(--marca-m), var(--acao))"} fundo="#E3EAF2" rotulo={`${fmtPct(pct)} da meta atingida`} />
                  {esperadoPct !== null && esperadoPct > 0 && esperadoPct < 100 && (
                    <span aria-hidden="true" style={{ position: "absolute", top: -5, left: `calc(${esperadoPct}% - 1.5px)`, width: 3, height: 24, background: "var(--texto)", borderRadius: 2, boxShadow: "0 0 0 2px #fff" }} />
                  )}
                </div>
                {esperadoPct !== null && (
                  <div className="num" style={{ display: "flex", justifyContent: "space-between", gap: "2px 12px", flexWrap: "wrap", marginTop: 8, fontSize: 13, color: "var(--texto3)" }}>
                    <span><span aria-hidden="true" style={{ display: "inline-block", width: 2, height: 11, background: "var(--texto)", marginRight: 6, verticalAlign: "-1px" }} />
                      Esperado até ontem: <b style={{ color: "var(--texto2)" }}>{fmtInt(Math.round(calc.esperadoAteAData ?? 0))}</b> ({fmtPct(esperadoPct, 0)})</span>
                    {calc.desvio !== null && (
                      <span>Desvio: <b style={{ color: calc.desvio < 0 ? "var(--ambar)" : "var(--verde)" }}>{calc.desvio > 0 ? "+" : calc.desvio < 0 ? "−" : ""}{fmtInt(Math.abs(Math.round(calc.desvio)))}</b> {calc.desvio < 0 ? "abaixo" : "acima"} do esperado</span>
                    )}
                  </div>
                )}
              </>
            ) : null}
          </div>

          {/* sem meta: o espaço da leitura explica o que falta configurar */}
          {!meta && (
            <div className="meta-lado">
              <div className="meta-sem" role="status">
                <span className="meta-sem-ico" aria-hidden="true"><Icone nome="alvo" tam={20} /></span>
                <p className="meta-sem-tit">{p.metasDisponiveis || p.preview ? `Sem meta para ${nomeMes(p.mes)}` : "Configuração de metas ainda não disponível"}</p>
                <p className="meta-sem-txt">{p.metasDisponiveis || p.preview
                  ? (p.podeEditar ? "Com a meta, aparecem percentual atingido, ritmo necessário e desvio." : "Somente os editores de metas autorizados definem a meta. O realizado é real; percentual e ritmo aparecem quando houver meta.")
                  : "Depende da migration do painel, ainda não aplicada no banco. O realizado e a projeção são reais."}</p>
                {podeConfigurar && <button type="button" className="btn btn-pri" onClick={p.onConfigurar} style={{ alignSelf: "flex-start", marginTop: 4 }}><Icone nome="lapis" tam={15} />Configurar meta</button>}
              </div>
            </div>
          )}

          {/* leitura da situação: frase curta derivada só dos cálculos */}
          {meta && leitura && (
            <div className="meta-lado">
              <p className="meta-leitura" style={{ borderColor: sit?.tom === "ambar" ? "var(--ambar-b)" : sit?.tom === "vermelho" ? "var(--vermelho-b)" : sit?.tom === "neutro" ? "var(--borda)" : "var(--verde-b)",
                background: sit?.tom === "ambar" ? "var(--ambar-s)" : sit?.tom === "vermelho" ? "var(--vermelho-s)" : sit?.tom === "neutro" ? "var(--suave2)" : "var(--verde-s)" }}>
                <span className="meta-leitura-tit">
                  <Icone nome={sit?.icone ?? "info"} tam={15} cor={sit?.tom === "ambar" ? "var(--ambar)" : sit?.tom === "vermelho" ? "var(--vermelho)" : sit?.tom === "neutro" ? "var(--texto3)" : "var(--verde)"} />
                  Leitura da meta
                  {sit && <span className="meta-leitura-sit" style={{ color: sit.tom === "ambar" ? "var(--ambar)" : sit.tom === "vermelho" ? "var(--vermelho)" : sit.tom === "neutro" ? "var(--texto2)" : "var(--verde)" }}>· {sit.texto}</span>}
                </span>
                <span>{leitura}</span>
                {calc.fase === "corrente" && calc.projecao !== null && <span className="meta-leitura-nota">Estimativa pelo ritmo dos dias encerrados; não é resultado garantido.</span>}
              </p>
            </div>
          )}

          {/* indicadores gerenciais em três grupos lógicos: o que falta · ritmo · fechamento */}
          <div className="meta-ind">
            <div className="mg mg-falta">
              <p className="mg-tit">O que falta</p>
              <Ind rotulo="Faltam" valor={meta ? n(calc.restante) : "—"} detalhe={meta ? (calc.restante === 0 ? "meta atingida" : unidadeMeta(tipoEfetivo)) : "sem meta"} />
              <Ind rotulo="Dias produtivos" valor={<>{fmtInt(calc.diasRestantes)}<span className="ind-de"> de {fmtInt(calc.diasTotal)}</span></>}
                detalhe={corrente ? "contando hoje" : calc.fase === "futuro" ? "mês não iniciado" : "mês encerrado"} />
            </div>
            <div className="mg mg-ritmo">
              <p className="mg-tit">Ritmo diário</p>
              <Ind rotulo="Média atual" valor={calc.mediaDiaria === null ? "—" : fmtDec(calc.mediaDiaria)}
                detalhe={calc.mediaDiaria === null ? "nenhum dia encerrado" : `em ${fmtInt(calc.diasDecorridos)} ${calc.diasDecorridos === 1 ? "dia encerrado" : "dias encerrados"}`} />
              <Ind rotulo="Necessário por dia" valor={calc.ritmoNecessario === null ? "—" : fmtInt(calc.ritmoNecessario)} cor={acimaPlanejado ? "var(--ambar)" : undefined}
                detalhe={!meta ? "sem meta" : calc.metaDiariaPlanejada !== null && calc.diasRestantes > 0 ? `planejado: ${fmtDec(calc.metaDiariaPlanejada)}/dia` : calc.diasRestantes > 0 ? `em ${fmtInt(calc.diasRestantes)} dias` : "mês encerrado"} />
            </div>
            <div className="mg mg-fecho">
              <p className="mg-tit">Fechamento do mês</p>
              <Ind rotulo={calc.fase === "encerrado" ? "Resultado final" : "Projeção"} valor={n(calc.projecao)}
                cor={meta && calc.projecao !== null && calc.fase !== "encerrado" ? (calc.projecao >= meta.valor ? "var(--verde)" : "var(--ambar)") : undefined}
                detalhe={calc.fase === "encerrado" ? "mês encerrado" : calc.projecao === null ? "após o 1º dia encerrado" : meta ? `≈ ${fmtPct((calc.projecao / meta.valor) * 100, 0)} da meta` : "no ritmo atual"} />
              {potencial !== null ? (
                <Ind rotulo="Potencial (teto)" valor={fmtInt(potencial)} cor="var(--azul)"
                  detalhe={<>{fmtInt(calc.realizado)} + {fmtInt(p.aguardandoInstalacao ?? 0)} aguardando · não é previsão</>} />
              ) : (
                <Ind rotulo="Meta diária planejada" valor={calc.metaDiariaPlanejada === null ? "—" : fmtDec(calc.metaDiariaPlanejada)} detalhe={meta ? "meta ÷ dias produtivos" : "sem meta"} />
              )}
            </div>
          </div>
        </div>
      )}
      {calc.eventosFuturos > 0 && !p.indisponivel && (
        <p style={{ margin: "12px 0 0", fontSize: 12.5, color: "var(--ambar)" }}>
          {fmtInt(calc.eventosFuturos)} {calc.eventosFuturos === 1 ? "venda tem" : "vendas têm"} data de instalação futura neste mês e só {calc.eventosFuturos === 1 ? "entra" : "entram"} no realizado quando a data chegar.
        </p>
      )}
    </Secao>
  );
}

// ═══ 2. Pontos de atenção (+ tempo na fila de instalação) ═══════════════════
export type Verificacao = { rotulo: string; estado: "ok" | "indisponivel"; detalhe?: string };
const NIVEL = {
  critico: { cor: "var(--vermelho)", fundo: "var(--vermelho-s)", icone: "xcirc", rotulo: "Crítico" },
  atencao: { cor: "var(--ambar)", fundo: "var(--ambar-s)", icone: "alerta", rotulo: "Atenção" },
  info: { cor: "var(--azul)", fundo: "#fff", icone: "info", rotulo: "Informação" },
};
const COR_FAIXA = ["#BAE6FD", "#7DD3FC", "#38BDF8", "#0284C7", "#075985"];

export function PontosAtencao({ alertas, carregando, verificacoes, className }: {
  alertas: Alerta[]; carregando: boolean; verificacoes: Verificacao[]; className?: string;
}) {
  const graves = alertas.filter(a => a.nivel !== "info").length;
  const indisp = verificacoes.filter(v => v.estado === "indisponivel");
  const resumo = graves > 0 ? { tom: "ambar" as const, icone: "alerta", texto: graves === 1 ? "1 ponto requer atenção" : `${graves} pontos requerem atenção` }
    : alertas.length > 0 ? { tom: "azul" as const, icone: "info", texto: "Informação operacional" }
    : indisp.length > 0 ? { tom: "neutro" as const, icone: "menos", texto: "Verificação parcial" }
    : { tom: "verde" as const, icone: "ok", texto: "Nenhum problema identificado" };
  return (
    <Secao id="sec-alertas" titulo="Pontos de atenção" icone="alerta" tom="ambar" className={className}
      sub={!carregando ? <span style={{ display: "inline-flex", marginTop: 4 }}><Selo tom={resumo.tom} icone={resumo.icone}>{resumo.texto}</Selo></span> : undefined}
      corpoEstilo={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {carregando ? <div style={{ display: "grid", gap: 10 }}>{[0, 1, 2].map(i => <Esqueleto key={i} h={64} />)}</div> : (
        <>
          {alertas.length > 0 ? (
            <ul className="alertas-lista" style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 8 }}>
              {alertas.map(a => {
                const s = NIVEL[a.nivel];
                return (
                  <li key={a.id} style={{ display: "flex", gap: 9, padding: "9px 11px", borderRadius: 10, background: s.fundo, border: "1px solid var(--linha)", boxShadow: `inset 3px 0 0 ${s.cor}` }}>
                    <span style={{ color: s.cor, marginTop: 1 }}><Icone nome={s.icone} tam={17} titulo={s.rotulo} /></span>
                    <div style={{ minWidth: 0 }}>
                      <p style={{ margin: 0, fontSize: 13.5, fontWeight: 650, color: "var(--texto)", lineHeight: 1.35 }}><span className="sr">{s.rotulo}: </span>{a.titulo}</p>
                      <p className="num" style={{ margin: "2px 0 0", fontSize: 12.5, color: "var(--texto2)", lineHeight: 1.45 }}>{a.impacto} <span style={{ color: "var(--texto3)" }}>{a.investigar}</span></p>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "12px 13px", borderRadius: 10, background: indisp.length > 0 ? "var(--suave2)" : "var(--verde-s)", border: `1px solid ${indisp.length > 0 ? "var(--linha)" : "var(--verde-b)"}` }}>
              <Icone nome={indisp.length > 0 ? "info" : "ok"} tam={17} cor={indisp.length > 0 ? "var(--texto3)" : "var(--verde)"} />
              <p style={{ margin: 0, fontSize: 13.5, color: "var(--texto2)", lineHeight: 1.5 }}>
                {indisp.length > 0
                  ? <><b style={{ fontWeight: 650, color: "var(--texto)" }}>Nenhum desvio no que foi possível avaliar.</b> Parte das verificações depende de dados ainda não disponíveis (abaixo).</>
                  : <><b style={{ fontWeight: 650, color: "var(--texto)" }}>Nada exige intervenção agora.</b> Projeção, carteira, cancelamentos e equipes com meta não indicam desvio.</>}
              </p>
            </div>
          )}
          {verificacoes.length > 0 && (alertas.length === 0 || indisp.length > 0) && <TextoVerificacoes verificacoes={verificacoes} />}
        </>
      )}
    </Secao>
  );
}

/** O que foi e o que não pôde ser avaliado, em linguagem corrente (sem checklist técnico). */
const VERIF_FRASE: Record<string, string> = {
  "Projeção × meta": "a projeção do mês", "Carteira × meta": "a cobertura da carteira",
  "Cancelamentos × mês anterior": "os cancelamentos frente ao mês anterior", "Equipes × meta": "o ritmo das equipes",
  "Histórico de status": "o histórico de status",
};
const juntar = (l: string[]) => (l.length <= 1 ? l.join("") : `${l.slice(0, -1).join(", ")} e ${l[l.length - 1]}`);
function TextoVerificacoes({ verificacoes }: { verificacoes: Verificacao[] }) {
  const ok = verificacoes.filter(v => v.estado === "ok").map(v => VERIF_FRASE[v.rotulo] ?? v.rotulo);
  const porMotivo = new Map<string, string[]>();
  for (const v of verificacoes.filter(x => x.estado !== "ok")) {
    const k = v.detalhe ?? "dado indisponível";
    porMotivo.set(k, [...(porMotivo.get(k) ?? []), VERIF_FRASE[v.rotulo] ?? v.rotulo]);
  }
  return (
    <div style={{ marginTop: "auto", paddingTop: 12, borderTop: "1px solid var(--linha)", display: "grid", gap: 4, fontSize: 12.5, lineHeight: 1.5, color: "var(--texto3)" }}>
      {/* o que NÃO pôde ser avaliado fica sempre visível: ausência de alerta não significa que está tudo bem */}
      {[...porMotivo].map(([motivo, itens]) => (
        <p key={motivo} style={{ margin: 0, display: "flex", gap: 6, color: "var(--texto2)" }}><Icone nome="menos" tam={14} cor="var(--texto4)" />
          <span>Não avaliado ({motivo}): {juntar(itens)}.</span></p>
      ))}
      {ok.length > 0 && <Saiba rotulo={`O que foi verificado (${ok.length})`}><p>{juntar(ok).replace(/^./, c => c.toUpperCase())}.</p></Saiba>}
    </div>
  );
}

function TempoNaFila({ e }: { e: Envelhecimento | null | undefined }) {
  const base: CSSProperties = { marginTop: 16, paddingTop: 14, borderTop: "1px solid var(--linha)" };
  const cab = (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
      <p style={{ margin: 0, fontSize: 13.5, fontWeight: 650, color: "var(--texto)", display: "flex", gap: 6, alignItems: "center" }}><Icone nome="ampulheta" tam={15} cor="var(--azul)" />Tempo na fila de instalação</p>
      {e && <span className="num" style={{ fontSize: 12.5, color: "var(--texto3)" }}>{fmtInt(e.total)} aguardando hoje</span>}
    </div>
  );
  if (e === undefined) return <div style={base}>{cab}<Esqueleto h={10} estilo={{ marginTop: 10 }} /></div>;
  if (e === null) return <div style={base}>{cab}<p style={{ margin: "6px 0 0", fontSize: 12.5, color: "var(--texto3)" }}>O histórico de status não carregou agora; o tempo de espera fica indisponível (não é zero).</p></div>;
  if (e.total === 0) return <div style={base}>{cab}<p style={{ margin: "6px 0 0", fontSize: 12.5, color: "var(--texto3)" }}>Nenhuma venda aguardando instalação no filtro.</p></div>;
  return (
    <div style={base}>
      {cab}
      {e.comData > 0 && (
        <div role="img" aria-label={`Tempo de espera: ${e.faixas.map(f => `${f.qtd} ${f.rotulo}`).join(", ")}`}
          style={{ display: "flex", height: 8, borderRadius: 999, overflow: "hidden", background: "var(--suave)", gap: 2, marginTop: 10 }}>
          {e.faixas.map((f, i) => f.qtd > 0 && <div key={f.rotulo} style={{ width: `${(f.qtd / e.comData) * 100}%`, background: COR_FAIXA[i], minWidth: 4 }} />)}
        </div>
      )}
      <ul style={{ listStyle: "none", margin: "8px 0 0", padding: 0, display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: 6 }}>
        {e.faixas.map((f, i) => (
          <li key={f.rotulo} style={{ minWidth: 0 }}>
            <span className="num" style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 15, fontWeight: 700, color: f.qtd === 0 ? "var(--texto4)" : "var(--texto)" }}>
              <span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: 2, background: COR_FAIXA[i], flexShrink: 0 }} />{fmtInt(f.qtd)}
            </span>
            <span style={{ display: "block", fontSize: 11.5, color: "var(--texto3)", whiteSpace: "nowrap" }}>{["até 7 d", "8–15 d", "16–30 d", "31–60 d", "+60 d"][i]}</span>
          </li>
        ))}
      </ul>
      <p className="num" style={{ margin: "8px 0 0", fontSize: 12, color: "var(--texto3)", lineHeight: 1.45 }}>
        Dias desde a entrada em Aguardando instalação{e.maisAntigoDias !== null ? ` · mais antiga: ${fmtInt(e.maisAntigoDias)} dias` : ""}
        {e.semData > 0 ? ` · ${fmtInt(e.semData)} sem data no histórico` : ""}. Faixas só informativas (sem prazo oficial).
      </p>
    </div>
  );
}

// ═══ 3. Indicadores principais ══════════════════════════════════════════════
export type Kpi = {
  chave: string; rotulo: string; icone: string; natureza: "Produção no período" | "Situação atual";
  valor: number | null; indisponivel?: string; complemento?: ReactNode;
  variacao?: { atual: number; anterior: number; rotulo: string; inverso?: boolean } | null; cor?: string;
};
function Variacao({ v }: { v: NonNullable<Kpi["variacao"]> }) {
  if (v.anterior === 0) return <span style={{ color: "var(--texto3)" }}>{v.atual === 0 ? "sem movimento" : "sem base"} {v.rotulo}</span>;
  const d = ((v.atual - v.anterior) / v.anterior) * 100;
  const igual = Math.abs(d) < 0.5;
  const bom = igual ? null : (d > 0) !== !!v.inverso;
  const cor = bom === null ? "var(--texto3)" : bom ? "var(--verde)" : v.inverso ? "var(--vermelho)" : "var(--ambar)";
  const fundo = bom === null ? "var(--suave)" : bom ? "var(--verde-s)" : v.inverso ? "var(--vermelho-s)" : "var(--ambar-s)";
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "var(--texto3)", flexWrap: "wrap" }}>
      <span style={{ display: "inline-flex", alignItems: "center", gap: 3, color: cor, background: fundo, fontWeight: 650, borderRadius: 6, padding: "1px 6px" }}>
        {!igual && <Icone nome={d > 0 ? "sobe" : "desce"} tam={12} />}{igual ? "=" : `${d > 0 ? "+" : "−"}${fmtDec(Math.abs(d), 0)}%`}
      </span>
      <span>{v.rotulo}</span>
    </span>
  );
}
/** Cor semântica por indicador: [cor, fundo do selo]. O cartão continua branco. */
const COR_KPI: Record<string, [string, string]> = {
  p: ["var(--acao)", "var(--marca-s)"], b: ["var(--violeta)", "var(--violeta-s)"], i: ["var(--verde)", "var(--verde-s)"],
  a: ["var(--azul)", "var(--azul-s)"], c: ["var(--vermelho)", "var(--vermelho-s)"], v: ["var(--marca)", "var(--marca-s)"],
};
export function FaixaKpis({ kpis, carregando, rotuloPeriodo, className, foco }: { kpis: Kpi[]; carregando: boolean; rotuloPeriodo: string; className?: string; foco?: string | null }) {
  return (
    <section aria-label={`Indicadores principais · ${rotuloPeriodo}`} className={`kpis ${className ?? ""}`}>
      {kpis.map(k => (
        <div key={k.chave} className={`card kpi${foco === k.chave ? " kpi-foco" : ""}`} title={k.natureza === "Situação atual" ? "Situação atual da carteira" : "Produção no período selecionado"}
          style={{ ["--kpi-cor" as any]: (COR_KPI[k.chave] ?? COR_KPI.v)[0], ["--kpi-fundo" as any]: (COR_KPI[k.chave] ?? COR_KPI.v)[1] }}>
          <span className="kpi-ico" aria-hidden="true"><Icone nome={k.icone} tam={16} /></span>
          <div className="kpi-rot"><span className="kpi-rot-txt">{k.rotulo}{foco === k.chave && <span className="kpi-tag" title="Métrica da meta comercial">Meta</span>}</span></div>
          {carregando ? <Esqueleto h={32} w="55%" estilo={{ marginTop: 6 }} /> : k.valor === null ? (
            <p style={{ margin: "6px 0 0", fontSize: 13, color: "var(--texto3)", lineHeight: 1.4 }}>{k.indisponivel ?? "Indisponível"}</p>
          ) : (
            <>
              <p className="num" style={{ margin: "8px 0 0", fontSize: 32, fontWeight: 750, lineHeight: 1.05, color: "var(--texto)", letterSpacing: "-0.03em" }}>{fmtInt(k.valor)}</p>
              <p className="num" style={{ margin: "6px 0 0", fontSize: 12, color: "var(--texto3)", lineHeight: 1.4, marginTop: "auto", paddingTop: 6 }}>
                {k.variacao ? <Variacao v={k.variacao} /> : k.complemento}
              </p>
            </>
          )}
        </div>
      ))}
    </section>
  );
}

// ═══ 5. Situação da carteira ════════════════════════════════════════════════
export function Carteira({ d, rotulo, carregando, className, envelhecimento }: { d: Distribuicao | null; rotulo: string; carregando: boolean; className?: string; envelhecimento: Envelhecimento | null | undefined }) {
  const titulo = "Situação da carteira";
  if (carregando || !d) return <Secao id="sec-carteira" titulo={titulo} icone="camadas" tom="azul" className={className}><Esqueleto h={58} /><Esqueleto h={10} estilo={{ marginTop: 16 }} /><div style={{ display: "grid", gap: 10, marginTop: 16 }}>{[0, 1, 2, 3, 4].map(i => <Esqueleto key={i} h={18} />)}</div></Secao>;
  const pct = (v: number) => (d.total > 0 ? (v / d.total) * 100 : 0);
  const conv = d.grupos.INSTALADA;
  const anda = d.grupos.AGUARDANDO_INST + d.grupos.BIOMETRIA + d.grupos.AUDITORIA + d.grupos.PENDENTE;
  const perd = d.grupos.A_CANCELAR + d.grupos.CANCELADA + d.grupos.CHURN;
  const grupos = GRUPOS_ORDEM.filter(g => g !== "OUTROS" || d.grupos.OUTROS > 0);
  return (
    <Secao id="sec-carteira" titulo={titulo} icone="camadas" tom="azul" className={className}
      sub={<>Status <b style={{ fontWeight: 600, color: "var(--texto2)" }}>atual</b> das {fmtInt(d.total)} propostas cadastradas em {rotulo}</>}>
      {d.total === 0 ? <Vazio titulo="Nenhuma proposta cadastrada no período" texto="A distribuição aparece quando houver propostas no filtro selecionado." /> : (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 0, border: "1px solid var(--linha)", borderRadius: 10, overflow: "hidden" }}>
            {([["Convertido", conv, "var(--verde)", "instaladas", "var(--verde-s)"], ["Em andamento", anda, "var(--azul)", "no funil", "var(--azul-s)"], ["Perdido", perd, "var(--vermelho)", "canceladas e churn", "var(--vermelho-s)"]] as [string, number, string, string, string][]).map(([r, v, c, x, f], i) => (
              <div key={r} style={{ padding: "10px 12px", borderLeft: i ? "1px solid var(--linha)" : 0, boxShadow: `inset 0 3px 0 ${c}`, background: f }}>
                <p style={{ margin: 0, fontSize: 12.5, color: "var(--texto2)", fontWeight: 650 }}>{r}</p>
                <p className="num" style={{ margin: "2px 0 0", fontSize: 22, fontWeight: 700, color: c, lineHeight: 1.15, letterSpacing: "-0.02em" }}>{fmtPct(pct(v), 0)}</p>
                <p className="num" style={{ margin: "1px 0 0", fontSize: 12, color: "var(--texto2)" }}>{fmtInt(v)} {x}</p>
              </div>
            ))}
          </div>
          <div role="img" aria-label={`Convertido ${fmtPct(pct(conv))}, em andamento ${fmtPct(pct(anda))}, perdido ${fmtPct(pct(perd))}`}
            style={{ display: "flex", height: 10, borderRadius: 999, overflow: "hidden", background: "var(--suave)", gap: 2, marginTop: 14 }}>
            {GRUPOS_ORDEM.map(g => d.grupos[g] > 0 && <div key={g} title={`${GRUPO_INFO[g].rotulo}: ${fmtInt(d.grupos[g])}`} style={{ width: `${pct(d.grupos[g])}%`, background: TOM_GRUPO[g], minWidth: 3 }} />)}
          </div>
          <ul className="cart-lista" style={{ listStyle: "none", margin: "10px 0 0", padding: 0 }}>
            {grupos.map(g => {
              const v = d.grupos[g];
              return (
                <li key={g} className="num" style={{ display: "grid", gridTemplateColumns: "10px minmax(0,1fr) auto 46px", gap: 8, alignItems: "center", padding: "7px 0", borderBottom: "1px solid var(--linha)", color: v === 0 ? "var(--texto4)" : undefined }}>
                  <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 2, background: v === 0 ? "#CBD5E1" : TOM_GRUPO[g] }} />
                  <span style={{ fontSize: 13, color: v === 0 ? "var(--texto4)" : "var(--texto2)", minWidth: 0 }}>
                    {GRUPO_INFO[g].rotulo}
                    {g === "OUTROS" && <span style={{ display: "block", fontSize: 11.5, color: "var(--texto3)" }}>{Object.entries(d.statusOutros).map(([s, q]) => `${s} (${q})`).join(", ")}</span>}
                  </span>
                  <span style={{ fontSize: 13.5, fontWeight: v === 0 ? 500 : 650 }}>{fmtInt(v)}</span>
                  <span style={{ fontSize: 12.5, color: "var(--texto3)", textAlign: "right" }}>{v === 0 ? "—" : fmtPct(pct(v), 0)}</span>
                </li>
              );
            })}
          </ul>
          {d.excluidas > 0 && <p className="num" style={{ margin: "10px 0 0", fontSize: 12.5, color: "var(--texto3)" }}>{fmtInt(d.excluidas)} excluída(s) não entram no total.</p>}
          <Saiba rotulo="Por que as instaladas aqui diferem da meta?" estilo={{ marginTop: 10 }}>
            <p>Esta seção mostra em que pé estão <b>hoje</b> as vendas <b>cadastradas</b> no período.</p>
            <p>A meta e o gráfico de produção contam a instalação no <b>dia em que ela aconteceu</b>, inclusive de vendas cadastradas em meses anteriores — por isso os dois totais de instaladas podem ser diferentes.</p>
          </Saiba>
        </>
      )}
      <TempoNaFila e={envelhecimento} />
    </Secao>
  );
}

// ═══ 6. Desempenho por equipe ═══════════════════════════════════════════════
type ColEquipe = "nome" | "vendedoresAtivos" | "propostas" | "biometria_ok" | "instalacoes" | "aguardandoInstalacao" | "canceladas" | "conversao" | "percentualMeta";
const temMovimento = (l: LinhaEquipe) => l.propostas + l.biometria_ok + l.instalacoes + l.aguardandoInstalacao + l.canceladas > 0;
/* Paleta categórica: tons bem distintos (não variações do mesmo verde). Evita vermelho e âmbar,
   que no painel significam perda e atenção. Acima de 6 equipes, o restante vira "Demais equipes". */
const CORES_PART = ["#003366", "#3A7FC2", "#7C3AED", "#0891B2", "#C026D3", "#65A30D"];
const COR_DEMAIS = "#64748B", COR_PARCEIROS = "#94A3B8", COR_INDICACOES = "#CBD5E1";

export function DesempenhoEquipes({ linhas, canais, carregando, rotulo, mesRef, provisoria, bioDisponivel, pdvDaEquipe, className }: {
  linhas: LinhaEquipe[]; canais: LinhaCanal[]; carregando: boolean; rotulo: string; mesRef: string; provisoria: boolean; bioDisponivel: boolean;
  pdvDaEquipe: (id: number) => string | null; className?: string;
}) {
  const [ord, setOrd] = useState<{ col: ColEquipe; desc: boolean }>({ col: "instalacoes", desc: true });
  const [verParadas, setVerParadas] = useState(false);
  const ordenadas = useMemo(() => {
    const val = (l: LinhaEquipe) => (ord.col === "nome" ? l.nome : (l[ord.col] as number | null) ?? -1);
    return [...linhas].sort((a, b) => {
      const va = val(a), vb = val(b);
      const c = typeof va === "string" ? va.localeCompare(vb as string, "pt-BR") : (va as number) - (vb as number);
      return (ord.desc ? -c : c) || a.nome.localeCompare(b.nome, "pt-BR");
    });
  }, [linhas, ord]);
  const ativas = ordenadas.filter(temMovimento);
  const paradas = ordenadas.filter(l => !temMovimento(l));
  const visiveis = verParadas ? ordenadas : ativas;
  const totalInst = [...linhas, ...canais].reduce((a, x) => a + x.instalacoes, 0);
  const part = useMemo(() => {
    const eq = linhas.filter(l => l.instalacoes > 0).sort((a, b) => b.instalacoes - a.instalacoes || a.nome.localeCompare(b.nome, "pt-BR"));
    const top = eq.slice(0, CORES_PART.length).map((l, i) => ({ nome: l.nome, v: l.instalacoes, cor: CORES_PART[i], canal: false }));
    const resto = eq.slice(CORES_PART.length);
    const demais = resto.length ? [{ nome: `Demais equipes (${resto.length})`, v: resto.reduce((a, l) => a + l.instalacoes, 0), cor: COR_DEMAIS, canal: false }] : [];
    const outros = canais.filter(c => c.instalacoes > 0).map(c => ({ nome: c.canal === "parceiro" ? "Parceiros" : "Indicações", v: c.instalacoes, cor: c.canal === "parceiro" ? COR_PARCEIROS : COR_INDICACOES, canal: true }));
    return [...top, ...demais, ...outros];
  }, [linhas, canais]);

  const Th = ({ col, children, titulo, destaque }: { col: ColEquipe; children: ReactNode; titulo: string; destaque?: boolean }) => (
    <th scope="col" className={destaque ? "col-destaque" : undefined} aria-sort={ord.col === col ? (ord.desc ? "descending" : "ascending") : "none"} style={col === "nome" ? { textAlign: "left" } : undefined}>
      <button type="button" title={`Ordenar por ${titulo}`} onClick={() => setOrd(o => ({ col, desc: o.col === col ? !o.desc : col !== "nome" }))}>
        {children}<Icone nome="seta_ord" tam={12} cor={ord.col === col ? "var(--texto)" : "#B8C2CF"} />
      </button>
    </th>
  );
  const z = (v: number | null) => <span className={v === 0 ? "zero" : undefined}>{n(v)}</span>;
  return (
    <Secao id="sec-equipes" titulo="Desempenho por equipe" icone="pessoas" tom="marca" className={className}
      sub={<>{rotulo} · vendas atribuídas à equipe registrada na venda · metas de {nomeMes(mesRef)}</>} corpoEstilo={{ padding: "16px 0 16px" }}>
      {carregando ? <div style={{ padding: "0 20px", display: "grid", gap: 10 }}>{[0, 1, 2, 3].map(i => <Esqueleto key={i} h={40} />)}</div>
        : linhas.length === 0 ? <div style={{ padding: "0 20px" }}><Vazio titulo="Nenhuma equipe comercial no filtro" texto="Não há equipes comerciais ativas ou com vendas para a Empresa/PDV selecionada." /></div> : (
          <>
            {totalInst > 0 && part.length > 1 && (
              <div style={{ padding: "0 20px 16px" }}>
                <p className="rotulo" style={{ margin: "0 0 8px", color: "var(--texto2)", fontWeight: 600 }}>Participação nas {fmtInt(totalInst)} instalações do período</p>
                <div aria-hidden="true" style={{ display: "flex", height: 14, borderRadius: 6, overflow: "hidden", gap: 2, background: "var(--suave)" }}>
                  {part.map(x => <div key={x.nome} title={`${x.nome}: ${fmtInt(x.v)} instalações (${fmtPct((x.v / totalInst) * 100, 0)})`} style={{ width: `${(x.v / totalInst) * 100}%`, minWidth: 4, background: x.cor }} />)}
                </div>
                <ul aria-label="Participação por equipe e canal" style={{ listStyle: "none", margin: "10px 0 0", padding: 0, display: "flex", flexWrap: "wrap", gap: "6px 18px" }}>
                  {part.map(x => (
                    <li key={x.nome} className="num" style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, color: x.canal ? "var(--texto3)" : "var(--texto2)" }}>
                      <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 3, background: x.cor }} />
                      {x.nome}<b style={{ color: "var(--texto)" }}>{fmtPct((x.v / totalInst) * 100, 0)}</b><span style={{ color: "var(--texto4)" }}>({fmtInt(x.v)})</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="rolagem-x">
              <table className="tab" style={{ minWidth: 820 }}>
                <thead>
                  <tr>
                    <Th col="nome" titulo="nome da equipe">Equipe e supervisor</Th>
                    <Th col="vendedoresAtivos" titulo="vendedores ativos">Vendedores</Th>
                    <Th col="instalacoes" titulo="instalações concluídas" destaque>Instaladas</Th>
                    <Th col="biometria_ok" titulo={ROTULO_APROVACAO}>Aprovadas</Th>
                    <Th col="conversao" titulo="conversão da coorte">Conversão</Th>
                    <Th col="percentualMeta" titulo="percentual da meta do mês">Meta do mês</Th>
                    <Th col="propostas" titulo="propostas">Propostas</Th>
                    <Th col="aguardandoInstalacao" titulo="aguardando instalação">Aguardando</Th>
                    <Th col="canceladas" titulo="canceladas">Canceladas</Th>
                  </tr>
                </thead>
                <tbody>
                  {visiveis.map(l => {
                    const pdv = pdvDaEquipe(l.equipeId);
                    return (
                      <tr key={l.equipeId} style={!temMovimento(l) ? { color: "var(--texto3)" } : undefined}>
                        <td style={{ minWidth: 200 }}>
                          <span style={{ display: "block", fontSize: 14, fontWeight: 650, color: temMovimento(l) ? "var(--texto)" : "var(--texto3)", lineHeight: 1.3, whiteSpace: "nowrap" }}>
                            {l.nome}{pdv && <span style={{ fontSize: 11, fontWeight: 600, color: "var(--texto3)", marginLeft: 6, padding: "1px 6px", borderRadius: 5, background: "var(--suave)", verticalAlign: "1px" }}>{pdv}</span>}
                          </span>
                          <span style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 12.5, color: l.supervisor ? "var(--texto3)" : "var(--texto4)", marginTop: 2, flexWrap: "wrap" }}>
                            <Icone nome="usuario" tam={12} />{l.supervisor ?? "Sem supervisor cadastrado"}
                          </span>
                        </td>
                        <td><span style={{ fontWeight: 600 }}>{z(l.vendedoresAtivos)}</span>{l.produtividade !== null && <span style={{ display: "block", fontSize: 11.5, color: "var(--texto3)" }}>{fmtDec(l.produtividade)} prop./vend.</span>}</td>
                        <td className="col-destaque" style={{ fontWeight: 700, fontSize: 15, color: l.instalacoes > 0 ? "var(--verde)" : undefined }}>{z(l.instalacoes)}</td>
                        <td style={{ fontWeight: 600 }}>{bioDisponivel ? z(l.biometria_ok) : <span className="zero">—</span>}</td>
                        <td style={{ fontWeight: 600 }}>{l.conversao === null ? <span className="zero">—</span> : fmtPct(l.conversao * 100, 0)}</td>
                        <td style={{ minWidth: 120 }}>
                          {l.meta && l.percentualMeta !== null ? (
                            <div style={{ display: "grid", gap: 4, justifyItems: "end" }}>
                              <span className="num"><b style={{ color: l.percentualMeta >= 100 ? "var(--verde)" : "var(--texto)" }}>{fmtPct(l.percentualMeta, 0)}</b><span style={{ fontSize: 12, color: "var(--texto3)" }}> de {fmtInt(l.meta.valor)}</span></span>
                              <div style={{ width: "100%", maxWidth: 110 }}><Barra pct={l.percentualMeta} altura={5} cor={l.percentualMeta >= 100 ? "var(--verde)" : "var(--acao)"} fundo="#E8EEF4" /></div>
                            </div>
                          ) : <span style={{ fontSize: 12.5, color: "var(--texto4)" }}>sem meta</span>}
                        </td>
                        <td style={{ color: "var(--texto2)" }}>{z(l.propostas)}</td>
                        <td style={{ color: "var(--texto2)" }}>{z(l.aguardandoInstalacao)}</td>
                        <td style={{ color: l.canceladas > 0 ? "var(--vermelho)" : "var(--texto2)" }}>{z(l.canceladas)}</td>
                      </tr>
                    );
                  })}
                  {paradas.length > 0 && (
                    <tr>
                      <td colSpan={9} style={{ textAlign: "left", padding: "8px 20px" }}>
                        <button type="button" className="btn-link" aria-expanded={verParadas} onClick={() => setVerParadas(v => !v)}>
                          <Icone nome={verParadas ? "menos" : "dir"} tam={13} />
                          {verParadas ? "Ocultar equipes sem movimento" : `Mostrar ${paradas.length} ${paradas.length === 1 ? "equipe" : "equipes"} sem movimento no período`}
                        </button>
                      </td>
                    </tr>
                  )}
                </tbody>
                {canais.length > 0 && (
                  <tbody>
                    <tr className="grupo-th"><th colSpan={9} scope="colgroup" style={{ textAlign: "left", background: "var(--suave2)", paddingTop: 8, paddingBottom: 8, borderTop: "1px solid var(--borda)", borderBottom: "1px solid var(--linha)" }}>Outros canais · fora do ranking</th></tr>
                    {canais.map(c => (
                      <tr key={c.canal} className="linha-canal" style={{ background: "var(--suave2)" }}>
                        <td style={{ background: "var(--suave2)", boxShadow: `inset 3px 0 0 ${c.canal === "parceiro" ? COR_PARCEIROS : COR_INDICACOES}` }}>
                          <span style={{ display: "block", fontSize: 13.5, fontWeight: 600, color: "var(--texto2)" }}>{c.canal === "parceiro" ? "Parceiros" : "Indicações e sem equipe"}</span>
                          <span style={{ fontSize: 12, color: "var(--texto3)" }}>{c.canal === "parceiro" ? "parceiros comerciais cadastrados" : "vendas de quem não tem equipe comercial"}</span>
                        </td>
                        <td style={{ background: "var(--suave2)" }} className="zero">—</td>
                        <td style={{ background: "var(--suave2)", fontWeight: 650 }}>{z(c.instalacoes)}</td>
                        <td style={{ background: "var(--suave2)" }}>{bioDisponivel ? z(c.biometria_ok) : <span className="zero">—</span>}</td>
                        <td style={{ background: "var(--suave2)" }} className="zero">—</td><td style={{ background: "var(--suave2)" }} className="zero">—</td>
                        <td style={{ background: "var(--suave2)" }}>{z(c.propostas)}</td>
                        <td style={{ background: "var(--suave2)" }}>{z(c.aguardandoInstalacao)}</td>
                        <td style={{ background: "var(--suave2)" }} className="zero">—</td>
                      </tr>
                    ))}
                  </tbody>
                )}
                <tfoot>
                  {(() => {
                    const todos = [...linhas, ...canais];
                    const soma = (k: "propostas" | "biometria_ok" | "instalacoes" | "aguardandoInstalacao") => todos.reduce((a, x) => a + x[k], 0);
                    const st = { borderTop: "2px solid var(--marca-b)", fontWeight: 700, background: "var(--th)", paddingTop: 12, paddingBottom: 12, color: "var(--texto)" } as const;
                    return (
                      <tr>
                        <td style={{ ...st, textAlign: "left" }}>Total da operação<span style={{ display: "block", fontSize: 12, fontWeight: 400, color: "var(--texto3)" }}>equipes + outros canais = indicadores gerais</span></td>
                        <td style={{ ...st, fontWeight: 400, color: "var(--texto4)" }}>—</td>
                        <td style={{ ...st, color: "var(--marca)", fontSize: 15.5, background: "#E6EFF9" }}>{fmtInt(soma("instalacoes"))}</td>
                        <td style={st}>{bioDisponivel ? fmtInt(soma("biometria_ok")) : "—"}</td>
                        <td style={{ ...st, fontWeight: 400, color: "var(--texto4)" }}>—</td>
                        <td style={{ ...st, fontWeight: 400, color: "var(--texto4)" }}>—</td>
                        <td style={st}>{fmtInt(soma("propostas"))}</td>
                        <td style={st}>{fmtInt(soma("aguardandoInstalacao"))}</td>
                        <td style={{ ...st, fontWeight: 400, color: "var(--texto4)" }}>—</td>
                      </tr>
                    );
                  })()}
                </tfoot>
              </table>
            </div>
            {provisoria && <p role="note" style={{ margin: "12px 20px 0", fontSize: 12.5, color: "var(--ambar)" }}>Classificação das equipes provisória (pelo nome) até a migration do painel ser aplicada.</p>}
            <Saiba rotulo="Como ler a tabela" estilo={{ margin: "10px 20px 0" }}>
              <p><b>Vendedores</b>: de equipe, com proposta no período. <b>Aprovadas</b>: {ROTULO_APROVACAO.toLowerCase()} no período. <b>Aguardando</b>: carteira atual.</p>
              <p><b>Conversão</b>: das propostas cadastradas no período, quantas hoje estão instaladas (mesma coorte). <b>Meta do mês</b>: só aparece quando a equipe tem meta própria configurada.</p>
            </Saiba>
          </>
        )}
    </Secao>
  );
}

// ═══ 7. Ranking de vendedores ═══════════════════════════════════════════════
export function Ranking({ linhas, metrica, onMetrica, nomeEquipe, carregando, rotulo, bioDisponivel, className, indisponivel }: {
  linhas: LinhaVendedor[]; metrica: TipoMeta; onMetrica: (m: TipoMeta) => void; nomeEquipe: (id: number | null) => string;
  carregando: boolean; rotulo: string; bioDisponivel: boolean; className?: string; indisponivel?: string | null;
}) {
  const max = Math.max(1, ...linhas.map(l => l[metrica]));
  return (
    <Secao id="sec-ranking" titulo="Ranking de vendedores" icone="ranking" tom="marca" className={className}
      sub={<>{rotulo} · só vendedores de equipes (sem parceiros e indicações)</>}
      acao={<div className="seg" role="group" aria-label="Classificar por">
        {(["instalacoes", "biometria_ok"] as TipoMeta[]).map(m => <button key={m} type="button" aria-pressed={metrica === m} onClick={() => onMetrica(m)}>{m === "biometria_ok" ? "Aprovadas" : "Instalações"}</button>)}
      </div>}>
      {carregando ? <div style={{ display: "grid", gap: 12 }}>{Array.from({ length: 6 }, (_, i) => <Esqueleto key={i} h={30} />)}</div>
        : indisponivel ? <Vazio icone="cadeado" titulo="Ranking indisponível" texto={indisponivel} />
        : metrica === "biometria_ok" && !bioDisponivel ? <Vazio titulo={`${ROTULO_APROVACAO}: indisponível neste período`} texto="Não há histórico de status confiável para este período (completo a partir de julho/2026) ou ele não pôde ser carregado agora." />
        : linhas.length === 0 ? <Vazio titulo="Nenhum vendedor elegível com produção" texto={`Sem ${metrica === "biometria_ok" ? "aprovações para instalação" : "instalações"} de vendedores de equipes no período.`} /> : (
          <ol className="rk-lista" style={{ listStyle: "none", margin: 0, padding: 0, ["--rk-linhas" as any]: Math.ceil(linhas.length / 2) }}>
            {linhas.map((l, i) => (
              <li key={l.chave} style={{ display: "grid", gridTemplateColumns: "28px minmax(0, 1fr) auto", gap: "4px 12px", alignItems: "center", padding: "10px 0", borderBottom: "1px solid var(--linha)" }}>
                <span className="num" aria-label={`${i + 1}º lugar`} style={{ gridColumn: 1, gridRow: "1 / span 2", width: 26, height: 26, borderRadius: 999, display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 12.5, fontWeight: 700, background: i === 0 ? "var(--marca)" : i < 3 ? "var(--marca-s)" : "var(--suave2)", color: i === 0 ? "#fff" : i < 3 ? "var(--marca)" : "var(--texto3)", border: `1px solid ${i === 0 ? "var(--marca)" : i < 3 ? "var(--marca-b)" : "var(--linha)"}` }}>{i + 1}</span>
                <div style={{ gridColumn: 2, gridRow: 1, minWidth: 0, lineHeight: 1.3, display: "flex", alignItems: "baseline", gap: "2px 8px", flexWrap: "wrap" }}>
                  <span style={{ fontSize: 14.5, fontWeight: i < 3 ? 700 : 600, color: "var(--texto)", overflowWrap: "anywhere" }}>{l.nome}</span>
                  <span style={{ fontSize: 12.5, color: "var(--texto3)" }}>{nomeEquipe(l.equipeId)}{metrica === "instalacoes" && l.aguardandoInstalacao > 0 && <span className="num" style={{ color: "var(--azul)" }}> · {fmtInt(l.aguardandoInstalacao)} aguardando</span>}</span>
                </div>
                <span className="num" style={{ gridColumn: 3, gridRow: "1 / span 2", fontSize: 20, fontWeight: 750, textAlign: "right", color: i < 3 ? "var(--marca)" : "var(--texto)", minWidth: 28 }}>{fmtInt(l[metrica])}</span>
                <div style={{ gridColumn: 2, gridRow: 2 }}><Barra pct={(l[metrica] / max) * 100} altura={9} cor={i < 3 ? "var(--acao)" : "var(--marca-m)"} fundo="#E6ECF3" /></div>
              </li>
            ))}
          </ol>
        )}
    </Secao>
  );
}

// ═══ 8. Desempenho individual — Top 10 ══════════════════════════════════════
const COLS_CART: { g: Grupo; r: string }[] = [
  { g: "AGUARDANDO_INST", r: "Aguard. instalação" }, { g: "BIOMETRIA", r: "Aguard. biometria" }, { g: "AUDITORIA", r: "Auditoria" },
  { g: "PENDENTE", r: "Pendentes" }, { g: "CANCELADA", r: "Canceladas" }, { g: "CHURN", r: "Churn" },
];
export type ModoTabela = "resumida" | "detalhada";
/**
 * Mesmas linhas (mesmos vendedores, mesma ordem) nas duas visões: a alternância só muda as colunas.
 * Produção por evento (aprovadas/instaladas no período) fica separada da situação atual da coorte.
 */
export function TabelaVendedores({ linhas, metrica, nomeEquipe, bioDisponivel, inicio = 0, modo = "detalhada" }: { linhas: LinhaVendedor[]; metrica: TipoMeta; nomeEquipe: (id: number | null) => string; bioDisponivel: boolean; inicio?: number; modo?: ModoTabela }) {
  const z = (v: number) => <span className={v === 0 ? "zero" : undefined}>{fmtInt(v)}</span>;
  const sep = { borderLeft: "1px solid var(--linha)" } as const;
  const det = modo === "detalhada";
  const cols = det ? COLS_CART : COLS_CART.filter(c => c.g === "AGUARDANDO_INST" || c.g === "CANCELADA");
  return (
    <div className="rolagem-x">
      <table className="tab tab-fixa" style={{ minWidth: det ? 1120 : 820 }}>
        <thead>
          <tr className="grupo-th">
            <th scope="colgroup" colSpan={3} style={{ textAlign: "left" }}>Vendedor</th>
            <th scope="colgroup" colSpan={2} style={{ textAlign: "center", ...sep, color: "var(--marca)" }}>Produção no período</th>
            <th scope="colgroup" colSpan={1 + cols.length} style={{ textAlign: "center", ...sep }}>Propostas do período · situação atual</th>
            <th scope="colgroup" colSpan={det ? 2 : 1} style={{ textAlign: "center", ...sep }}>{det ? "Conversão da coorte" : "Coorte"}</th>
          </tr>
          <tr>
            <th scope="col" className="f1">#</th>
            <th scope="col" className="f2" style={{ textAlign: "left" }}>Nome</th>
            <th scope="col" style={{ textAlign: "left" }}>Equipe</th>
            <th scope="col" className={metrica === "biometria_ok" ? "col-destaque" : undefined} style={sep} title={ROTULO_APROVACAO}>Aprovadas</th>
            <th scope="col" className={metrica === "instalacoes" ? "col-destaque" : undefined}>Instaladas</th>
            <th scope="col" style={sep}>Propostas</th>
            {cols.map(c => <th key={c.g} scope="col">{c.r}</th>)}
            {det && <th scope="col" style={sep} title="Propostas do período que hoje estão instaladas">Convertidas</th>}
            <th scope="col" style={det ? undefined : sep} title="Propostas do período que hoje estão instaladas ÷ propostas do período">Conversão</th>
          </tr>
        </thead>
        <tbody>
          {linhas.map((l, i) => (
            <tr key={l.chave}>
              <td className="num f1" style={{ color: "var(--texto3)", fontWeight: 650 }}>{inicio + i + 1}</td>
              <td className="f2" style={{ textAlign: "left", fontWeight: 600, minWidth: 210 }}>{l.nome}</td>
              <td style={{ textAlign: "left", color: "var(--texto3)", whiteSpace: "nowrap" }}>{nomeEquipe(l.equipeId)}</td>
              <td className={metrica === "biometria_ok" ? "col-destaque" : undefined} style={{ ...sep, fontWeight: metrica === "biometria_ok" ? 700 : 500 }}>{bioDisponivel ? z(l.biometria_ok) : <span className="zero">—</span>}</td>
              <td className={metrica === "instalacoes" ? "col-destaque" : undefined} style={{ fontWeight: metrica === "instalacoes" ? 700 : 500, color: l.instalacoes > 0 ? "var(--verde)" : undefined }}>{z(l.instalacoes)}</td>
              {l.soProducao ? <>
                <td style={sep} className="zero" title="Ranking público: só totais de produção">—</td>
                {cols.map(c => <td key={c.g} className="zero">—</td>)}
                {det && <td style={sep} className="zero">—</td>}
                <td className="zero" style={det ? undefined : sep}>—</td>
              </> : <>
              <td style={{ ...sep, fontWeight: 600 }}>{z(l.propostas)}</td>
              {cols.map(c => <td key={c.g} style={c.g === "CANCELADA" && l.carteira.grupos[c.g] > 0 ? { color: "var(--vermelho)" } : c.g === "AGUARDANDO_INST" && l.carteira.grupos[c.g] > 0 ? { color: "var(--azul)" } : undefined}>{z(l.carteira.grupos[c.g])}</td>)}
              {det && <td style={sep}>{z(l.carteira.grupos.INSTALADA)}</td>}
              <td style={{ fontWeight: 650, ...(det ? {} : sep) }}>{l.conversao === null ? <span className="zero">—</span> : fmtPct(l.conversao * 100, 0)}</td>
              </>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Top10({ linhas, metrica, nomeEquipe, carregando, rotulo, bioDisponivel, totalElegiveis, onVerTodos, className, indisponivel }: {
  linhas: LinhaVendedor[]; metrica: TipoMeta; nomeEquipe: (id: number | null) => string; carregando: boolean; rotulo: string;
  bioDisponivel: boolean; totalElegiveis: number; onVerTodos: () => void; className?: string; indisponivel?: string | null;
}) {
  const [modo, setModo] = useState<ModoTabela>("resumida");
  return (
    <Secao id="sec-top10" titulo="Desempenho individual — Top 10" icone="tabela" tom="neutro" className={className} corpoEstilo={{ padding: "8px 0 12px" }}
      sub={<>Os mesmos vendedores do ranking, por {metrica === "biometria_ok" ? ROTULO_APROVACAO.toLowerCase() : "instalações concluídas"} · {rotulo}</>}
      acao={<>
        <div className="seg" role="group" aria-label="Colunas da tabela">
          {(["resumida", "detalhada"] as ModoTabela[]).map(m => <button key={m} type="button" aria-pressed={modo === m} onClick={() => setModo(m)}>{m === "resumida" ? "Resumida" : "Detalhada"}</button>)}
        </div>
        {totalElegiveis > linhas.length ? <button type="button" className="btn" onClick={onVerTodos}><Icone nome="pessoas" tam={15} />Ver todos ({fmtInt(totalElegiveis)})</button> : null}
      </>}>
      {carregando ? <div style={{ padding: "0 20px", display: "grid", gap: 10 }}>{Array.from({ length: 5 }, (_, i) => <Esqueleto key={i} h={30} />)}</div>
        : indisponivel ? <div style={{ padding: "0 20px 10px" }}><Vazio icone="cadeado" titulo="Top 10 indisponível" texto={indisponivel} /></div>
        : linhas.length === 0 ? <div style={{ padding: "0 20px 10px" }}><Vazio titulo="Nenhum vendedor elegível com produção no período" /></div>
        : <>
          <TabelaVendedores linhas={linhas} metrica={metrica} nomeEquipe={nomeEquipe} bioDisponivel={bioDisponivel} modo={modo} />
          {linhas.some(l => l.soProducao) && <p role="note" style={{ margin: "10px 20px 0", fontSize: 12.5, color: "var(--texto2)" }}>Ranking público: para o seu perfil aparecem só os totais de produção por vendedor. Propostas, situação e conversão (—) dependem de acesso às vendas individuais.</p>}
          <Saiba rotulo="Como é calculada a conversão" estilo={{ margin: "8px 20px 0" }}>
            <p>Conversão = propostas cadastradas no período que hoje estão instaladas ÷ propostas cadastradas no período (mesma coorte).</p>
            <p>Não é a divisão das instalações do período pelas propostas do período: uma instalação deste mês pode ser de uma venda de meses anteriores.</p>
          </Saiba>
        </>}
    </Secao>
  );
}

export { diaCurto };
