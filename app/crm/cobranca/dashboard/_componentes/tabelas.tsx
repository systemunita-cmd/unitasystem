"use client";
// Tabelas da Cobrança › Visão geral: vencimentos, aging, matriz por safra e
// lista de clientes de um indicador. Sem rolagem interna: "mostrar mais".
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { ClienteSaude, FaixaAging, LinhaSafra, LinhaVencimento, Pendencia } from "../../../../lib/cobranca_indicadores";
import { CICLO, ETAPAS, SEM_SAFRA } from "../../../../lib/cobranca_indicadores";
import { Dica, fmtData, fmtMes, fmtNum, fmtPct, fmtR, fmtR2, Selo } from "./ui";

const th: React.CSSProperties = { textAlign: "right", fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.3, color: "var(--cb-texto3)", padding: "10px 10px", whiteSpace: "nowrap", borderBottom: "1px solid var(--cb-borda)", background: "var(--cb-suave2)" };
const td: React.CSSProperties = { textAlign: "right", padding: "11px 10px", fontSize: 14, fontVariantNumeric: "tabular-nums", borderBottom: "1px solid var(--cb-suave)", whiteSpace: "nowrap", color: "var(--cb-texto2)" };
const btnMais: React.CSSProperties = { background: "transparent", border: "1px solid var(--cb-borda)", color: "var(--cb-marca)", borderRadius: 9, padding: "8px 14px", fontSize: 12.5, fontWeight: 700, cursor: "pointer", minHeight: 36 };

const TIPO = {
  passado: { rotulo: "Vencida", cor: "var(--cb-inad)", fundo: "var(--cb-inad-s)" },
  hoje: { rotulo: "Hoje", cor: "var(--cb-aberto)", fundo: "var(--cb-aberto-s)" },
  futuro: { rotulo: "A vencer", cor: "var(--cb-azul)", fundo: "var(--cb-azul-s)" },
} as const;

// cor da taxa: verde ≥ 85%, âmbar ≥ 70%, vermelho abaixo
const corTaxa = (p: number | null) => p === null ? "var(--cb-texto3)" : p >= 0.85 ? "var(--cb-pago)" : p >= 0.7 ? "var(--cb-aberto)" : "var(--cb-inad)";

export type SemData = { faturas: number; valor: number; recebido: number; aberto: number; clientes: number; itens: Pendencia[] };

// ─── 🔎 detalhamento: tabela compacta, uma linha por fatura/cliente ─────────
// Recebe a lista JÁ filtrada (só quem tem saldo) — a paginação vem depois do filtro.
type ColD<T> = { k: string; rotulo: string; dir?: boolean; ord?: (x: T) => number | string; cel: (x: T) => React.ReactNode; larg?: number; esconderCel?: boolean };
const POR_PAGINA = 10;
function TabelaDetalhe<T extends { pid: number }>({ linhas, cols, chave, ordInicial, compacta, rotulo, rodape }: {
  linhas: T[]; cols: ColD<T>[]; chave: (x: T) => string; ordInicial: string; compacta: boolean; rotulo: string; rodape?: React.ReactNode;
}) {
  const [ord, setOrd] = useState<{ k: string; desc: boolean }>({ k: ordInicial, desc: true });
  const [qtd, setQtd] = useState(POR_PAGINA);
  const vis = compacta ? cols.filter(c => !c.esconderCel) : cols;
  const ordenadas = useMemo(() => {
    const c = cols.find(x => x.k === ord.k);
    if (!c?.ord) return linhas;
    const f = c.ord;
    return [...linhas].sort((a, b) => { const x = f(a), y = f(b); const r = x < y ? -1 : x > y ? 1 : 0; return ord.desc ? -r : r; });
  }, [linhas, cols, ord]);
  const pagina = ordenadas.slice(0, qtd);
  const thD: React.CSSProperties = { ...th, fontSize: 11.5, padding: "8px 10px", background: "var(--cb-card)", position: "sticky", top: 0 };
  const tdD: React.CSSProperties = { ...td, fontSize: 13, padding: compacta ? "7px 6px" : "7px 10px", borderBottom: "1px solid var(--cb-suave)" };
  return (
    <div data-detalhe="1">
      <div style={{ overflowX: "auto", border: "1px solid var(--cb-borda)", borderRadius: 10, background: "var(--cb-card)" }}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <caption className="cb-sr">{rotulo}</caption>
          <thead>
            <tr>
              {vis.map((c, i) => {
                const ativo = ord.k === c.k;
                return (
                  <th key={c.k} scope="col" aria-sort={c.ord ? (ativo ? (ord.desc ? "descending" : "ascending") : "none") : undefined}
                    style={{ ...thD, textAlign: c.dir ? "right" : "left", paddingLeft: i === 0 ? 14 : thD.padding as any, width: c.larg }}>
                    {c.ord ? (
                      <button onClick={() => { setOrd(o => ({ k: c.k, desc: o.k === c.k ? !o.desc : c.k !== "nome" })); setQtd(POR_PAGINA); }}
                        style={{ all: "unset", cursor: "pointer", color: ativo ? "var(--cb-texto)" : "inherit" }}>
                        {c.rotulo}{ativo ? (ord.desc ? " ↓" : " ↑") : ""}
                      </button>
                    ) : c.rotulo}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {pagina.map(x => (
              <tr key={chave(x)} className="cb-linha">
                {vis.map((c, i) => <td key={c.k} style={{ ...tdD, textAlign: c.dir ? "right" : "left", paddingLeft: i === 0 ? 14 : tdD.padding as any }}>{c.cel(x)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap", marginTop: 8 }}>
        <span style={{ fontSize: 12.5, color: "var(--cb-texto3)" }}>{rodape}{rodape ? " · " : ""}mostrando {fmtNum(pagina.length)} de {fmtNum(linhas.length)}</span>
        {linhas.length > POR_PAGINA && (
          <button style={{ ...btnMais, padding: "6px 12px", minHeight: 32 }} onClick={() => setQtd(q => (q >= linhas.length ? POR_PAGINA : q + 25))}>
            {qtd >= linhas.length ? "Mostrar menos" : `Mostrar mais ${fmtNum(Math.min(25, linhas.length - qtd))}`}
          </button>
        )}
      </div>
    </div>
  );
}

const vazioD: React.CSSProperties = { margin: 0, fontSize: 13, color: "var(--cb-texto3)", padding: "4px 2px" };
const nomeCel = (nome: string, compacta = false, extra?: string) => (
  <span title={nome} style={{ display: "inline-block", maxWidth: compacta ? 128 : 260, verticalAlign: "bottom" }}>
    <span style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", fontWeight: 650, color: "var(--cb-texto)" }}>{nome}</span>
    {extra ? <span style={{ display: "block", fontSize: 12, color: "var(--cb-texto3)" }}>{extra}</span> : null}
  </span>
);
const linkVenda = (pid: number, ok: boolean) => ok
  ? <a href={`/crm/vendas?abrir=${pid}`} aria-label={`Abrir a venda #${pid}`} style={{ color: "var(--cb-marca)", fontWeight: 700, textDecoration: "none" }}>#{pid}</a>
  : <span style={{ color: "var(--cb-texto3)" }}>#{pid}</span>;
// nome do cliente = link para o cadastro da venda (só para quem acessa o CRM)
const clienteLink = (x: { pid: number; nome: string }, ok: boolean, compacta: boolean) => ok
  ? <a href={`/crm/vendas?abrir=${x.pid}`} title={`${x.nome} — abrir a venda #${x.pid}`} style={{ display: "inline-block", maxWidth: compacta ? 140 : 320, overflow: "hidden", textOverflow: "ellipsis", verticalAlign: "bottom", fontWeight: 650, color: "var(--cb-marca)", textDecoration: "none" }}>{x.nome}</a>
  : nomeCel(x.nome, compacta);
const valorCel = (valor: number, semValor: boolean) => semValor
  ? <span title="A venda não tem valor do plano cadastrado: a fatura está em aberto, mas o saldo é desconhecido e não entra na soma." style={{ color: "var(--cb-aberto)", fontWeight: 700 }}>valor desconhecido</span>
  : <span style={{ fontWeight: 800, color: "var(--cb-texto)" }}>{fmtR2(valor)}</span>;

// situação de uma fatura em aberto — só texto + ponto de cor (sem selos)
function situacao(p: Pendencia, curto = false): { txt: string; prazo: string; cor: string } {
  if (!p.venc) return { txt: "Sem data", prazo: curto ? "sem data" : "—", cor: "var(--cb-texto3)" };
  if (p.diasAtraso !== null) return { txt: "Vencida", prazo: curto ? `${fmtNum(p.diasAtraso)} d atraso` : `${fmtNum(p.diasAtraso)} ${p.diasAtraso === 1 ? "dia" : "dias"} de atraso`, cor: "var(--cb-inad)" };
  if (p.diasAte === 0) return { txt: "Vence hoje", prazo: "hoje", cor: "var(--cb-aberto)" };
  return { txt: "A vencer", prazo: curto ? `em ${fmtNum(p.diasAte ?? 0)} d` : `em ${fmtNum(p.diasAte ?? 0)} ${p.diasAte === 1 ? "dia" : "dias"}`, cor: "var(--cb-azul)" };
}

// detalhamento de uma data (ou da linha "Sem data"): só as faturas com saldo em aberto
export function DetalheVencimento({ itens, aberto, compacta, podeAbrirVenda, rotulo }: { itens: Pendencia[]; aberto: number; compacta: boolean; podeAbrirVenda: boolean; rotulo: string }) {
  if (itens.length === 0) return <p style={vazioD}>Todas as faturas deste vencimento estão quitadas.</p>;
  const semValor = itens.filter(i => i.semValor).length;
  const cols: ColD<Pendencia>[] = [
    { k: "nome", rotulo: "Cliente", ord: x => x.nome.toLocaleLowerCase("pt-BR"), cel: x => <>{clienteLink(x, podeAbrirVenda, compacta)}{compacta && <span style={{ display: "block", fontSize: 12, color: "var(--cb-texto3)" }}>M{x.m}</span>}</> },
    { k: "m", rotulo: "Fatura", cel: x => <span style={{ color: "var(--cb-texto2)" }}>M{x.m}</span>, esconderCel: true },
    { k: "prazo", rotulo: compacta ? "Prazo" : "Atraso / prazo", dir: true, ord: x => x.diasAtraso ?? (x.diasAte !== null ? -x.diasAte - 1 : -100000),
      cel: x => { const s = situacao(x, compacta); return <span style={{ color: s.cor }}>{s.prazo}{x.promessa && !compacta ? <span style={{ color: "var(--cb-texto3)" }}> · promessa</span> : null}</span>; } },
    { k: "valor", rotulo: "Em aberto", dir: true, ord: x => (x.semValor ? -1 : x.valor), cel: x => valorCel(x.valor, x.semValor) },
  ];
  return <TabelaDetalhe linhas={itens} cols={cols} chave={x => `${x.pid}-${x.m}-${x.venc}`} ordInicial="valor" compacta={compacta} rotulo={rotulo}
    rodape={<><b className="cb-num" style={{ color: "var(--cb-texto)" }}>{fmtNum(itens.length)}</b> {itens.length === 1 ? "fatura em aberto" : "faturas em aberto"} · <b className="cb-num" style={{ color: "var(--cb-texto)" }}>{fmtR2(aberto)}</b>{semValor ? <span style={{ color: "var(--cb-aberto)" }}> · {fmtNum(semValor)} sem valor conhecido (fora da soma)</span> : null}</>} />;
}

// detalhamento de um grupo da saúde: só os clientes com fatura em aberto
export function DetalheClientes({ clientes, compacta, podeAbrirVenda, rotulo }: { clientes: ClienteSaude[]; compacta: boolean; podeAbrirVenda: boolean; rotulo: string }) {
  const comSaldo = useMemo(() => clientes.filter(c => c.faturasAbertas > 0), [clientes]);
  if (comSaldo.length === 0) return <p style={vazioD}>Nenhum cliente com saldo em aberto nesta classificação.</p>;
  const semValor = comSaldo.filter(c => c.semValor > 0).length;
  const cols: ColD<ClienteSaude>[] = [
    { k: "nome", rotulo: "Cliente", ord: x => x.nome.toLocaleLowerCase("pt-BR"), cel: x => nomeCel(x.nome, compacta, compacta ? `${fmtNum(x.faturasAbertas)} fat.` : undefined) },
    { k: "venda", rotulo: "Venda", cel: x => linkVenda(x.pid, podeAbrirVenda), esconderCel: true },
    { k: "safra", rotulo: "Safra", ord: x => x.safra || "", cel: x => <span style={{ color: "var(--cb-texto2)" }}>{x.safra ? fmtMes(x.safra) : "sem safra"}</span>, esconderCel: true },
    { k: "fat", rotulo: "Faturas em aberto", dir: true, ord: x => x.faturasAbertas, cel: x => <span style={{ color: "var(--cb-texto2)" }}>{fmtNum(x.faturasAbertas)}</span>, esconderCel: true },
    { k: "atraso", rotulo: compacta ? "Atraso" : "Atraso da mais antiga", dir: true, ord: x => x.maiorAtraso, cel: x => x.maiorAtraso > 0 ? <span style={{ color: "var(--cb-inad)" }}>{fmtNum(x.maiorAtraso)} {compacta ? "d" : x.maiorAtraso === 1 ? "dia" : "dias"}</span> : <span style={{ color: "var(--cb-azul)" }}>a vencer</span> },
    { k: "valor", rotulo: "Saldo", dir: true, ord: x => x.aberto, cel: x => x.aberto > 0 || !x.semValor ? <>{valorCel(x.aberto, false)}{x.semValor ? <span title="Tem fatura em aberto sem valor conhecido" style={{ color: "var(--cb-aberto)" }}> *</span> : null}</> : valorCel(0, true) },
  ];
  const total = comSaldo.reduce((s, c) => s + c.aberto, 0);
  return <TabelaDetalhe linhas={comSaldo} cols={cols} chave={x => String(x.pid)} ordInicial="valor" compacta={compacta} rotulo={rotulo}
    rodape={<><b className="cb-num" style={{ color: "var(--cb-texto)" }}>{fmtNum(comSaldo.length)}</b> de {fmtNum(clientes.length)} {clientes.length === 1 ? "cliente" : "clientes"} com saldo · <b className="cb-num" style={{ color: "var(--cb-texto)" }}>{fmtR2(total)}</b>{semValor ? <span style={{ color: "var(--cb-aberto)" }}> · * {fmtNum(semValor)} com fatura sem valor conhecido</span> : null}</>} />;
}

// ─── 📅 vencimentos (v3.5: só o que falta receber) ──────────────────────────
// Por data: clientes com saldo, faturas em aberto e valor em aberto. Padrão = só datas
// com algo em aberto (inclui fatura em aberto de valor desconhecido); "Todos" mostra as quitadas.
type ColV = "data" | "clientes" | "faturas" | "aberto";
const COLS_V: { k: ColV; rotulo: string; curto: string; esq?: boolean }[] = [
  { k: "data", rotulo: "Vencimento", curto: "Data", esq: true },
  { k: "clientes", rotulo: "Clientes com saldo", curto: "Cli." },
  { k: "faturas", rotulo: "Faturas em aberto", curto: "Fat." },
  { k: "aberto", rotulo: "Em aberto", curto: "Em aberto" },
];
const valorLinha = (l: LinhaVencimento, k: ColV) => k === "data" ? l.data : k === "clientes" ? l.clientesAbertos : k === "faturas" ? l.abertas : l.aberto;

function EmAberto({ aberto, abertas, cor }: { aberto: number; abertas: number; cor: string }) {
  if (abertas === 0) return <span style={{ color: "var(--cb-texto3)", fontWeight: 600 }}>quitada</span>;
  if (aberto <= 0) return <span title="Fatura em aberto de venda sem valor do plano cadastrado: o saldo é desconhecido." style={{ color: "var(--cb-aberto)", fontWeight: 700 }}>valor desconhecido</span>;
  return <span style={{ color: cor, fontWeight: 800 }}>{fmtR(aberto)}</span>;
}

export function TabelaVencimentos({ linhas, compacta, pedido, semData, podeAbrirVenda = false }: { linhas: LinhaVencimento[]; compacta: boolean; pedido?: { data: string; t: number } | null; semData?: SemData | null; podeAbrirVenda?: boolean }) {
  const [ord, setOrd] = useState<{ k: ColV; desc: boolean }>({ k: "data", desc: true });
  const [qtd, setQtd] = useState(8);
  const [aberta, setAberta] = useState<string | null>(null);
  const [mostrar, setMostrar] = useState<"aberto" | "todos">("aberto");
  const raiz = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!pedido || !linhas.some(l => l.data === pedido.data)) return;
    setAberta(pedido.data); setQtd(linhas.length);
    requestAnimationFrame(() => raiz.current?.querySelector(`[data-venc="${pedido.data}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" }));
  }, [pedido]); // eslint-disable-line react-hooks/exhaustive-deps

  const filtradas = useMemo(() => mostrar === "todos" ? linhas : linhas.filter(l => l.abertas > 0), [linhas, mostrar]);
  const ordenadas = useMemo(() => [...filtradas].sort((a, b) => { const x = valorLinha(a, ord.k), y = valorLinha(b, ord.k); const c = x < y ? -1 : x > y ? 1 : 0; return ord.desc ? -c : c; }), [filtradas, ord]);
  const sdItens = semData?.itens ?? [];
  const mostraSemData = !!semData && (sdItens.length > 0 || (mostrar === "todos" && semData.faturas > 0));
  // totais de TODAS as datas dos filtros (não só as visíveis) + sem data; clientes únicos
  const tot = useMemo(() => {
    const cli = new Set<number>(); let faturas = 0, aberto = 0, semValor = 0;
    for (const l of linhas) for (const it of l.itens) { cli.add(it.pid); faturas++; aberto += it.valor; if (it.semValor) semValor++; }
    for (const it of sdItens) { cli.add(it.pid); faturas++; aberto += it.valor; if (it.semValor) semValor++; }
    return { clientes: cli.size, faturas, aberto, semValor };
  }, [linhas, sdItens]);
  const visiveis = ordenadas.slice(0, qtd);
  const tdc: React.CSSProperties = compacta ? { ...td, padding: "9px 6px", fontSize: 13.5 } : { ...td, padding: "10px 14px" };
  const thc: React.CSSProperties = { ...th, padding: compacta ? "9px 6px" : "10px 14px" };
  const quitadas = linhas.length - linhas.filter(l => l.abertas > 0).length;

  const seletor = (
    <div role="group" aria-label="Quais datas mostrar" style={{ display: "inline-flex", border: "1px solid var(--cb-borda)", borderRadius: 9, padding: 2, gap: 2, background: "var(--cb-suave2)" }}>
      {([["aberto", "Em aberto"], ["todos", "Todos"]] as const).map(([k, r]) => (
        <button key={k} onClick={() => { setMostrar(k); setQtd(8); }} aria-pressed={mostrar === k}
          style={{ border: "none", borderRadius: 7, padding: "4px 10px", fontSize: 12.5, fontWeight: 700, cursor: "pointer", minHeight: 28, background: mostrar === k ? "var(--cb-card)" : "transparent", color: mostrar === k ? "var(--cb-texto)" : "var(--cb-texto3)", boxShadow: mostrar === k ? "0 1px 2px rgba(15,23,42,0.08)" : "none" }}>{r}</button>
      ))}
    </div>
  );

  if (linhas.length === 0 && !mostraSemData) return <p style={{ color: "var(--cb-texto3)", fontSize: 12.5, textAlign: "center", padding: 24, margin: 0 }}>Nenhuma fatura com data de vencimento nestes filtros.</p>;

  const celData = (data: string, tipo: LinhaVencimento["tipo"], ab: boolean, abrir: () => void) => {
    const t = TIPO[tipo];
    return (
      <button aria-expanded={ab} onClick={e => { e.stopPropagation(); abrir(); }}
        style={{ all: "unset", cursor: "pointer", fontWeight: 700, color: "var(--cb-texto)", display: "inline-flex", alignItems: "baseline", gap: 8 }}>
        {compacta ? fmtData(data).slice(0, 5) : fmtData(data)}
        <span style={{ fontSize: 12, fontWeight: 600, color: t.cor, display: "inline-flex", alignItems: "center", gap: 5 }}>
          <span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: 99, background: t.cor, alignSelf: "center" }} />{compacta ? <span className="cb-sr">{t.rotulo}</span> : t.rotulo.toLowerCase()}
        </span>
      </button>
    );
  };
  const corAberto = (tipo: LinhaVencimento["tipo"]) => tipo === "passado" ? "var(--cb-inad)" : "var(--cb-texto)";
  const detalheTd: React.CSSProperties = { padding: compacta ? "8px 8px 12px" : "8px 14px 14px", background: "var(--cb-suave2)", borderBottom: "1px solid var(--cb-borda)", whiteSpace: "normal" };

  return (
    <div ref={raiz}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
        <span style={{ fontSize: 13, color: "var(--cb-texto3)" }}>
          {mostrar === "aberto" ? <>{fmtNum(filtradas.length)} {filtradas.length === 1 ? "data com valor a receber" : "datas com valor a receber"}{quitadas > 0 ? ` · ${fmtNum(quitadas)} quitadas ocultas` : ""}</> : <>{fmtNum(linhas.length)} datas</>}
        </span>
        {seletor}
      </div>
      <div style={{ overflowX: "auto", margin: compacta ? "0 -18px" : 0, border: compacta ? "none" : "1px solid var(--cb-borda)", borderRadius: compacta ? 0 : 10 }}>
        <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: compacta ? "auto" : "fixed" }}>
          <caption className="cb-sr">Faturas em aberto por data de vencimento. Clique numa data para ver quem deve.</caption>
          {!compacta && <colgroup><col style={{ width: "34%" }} /><col /><col /><col /><col style={{ width: 44 }} /></colgroup>}
          <thead>
            <tr>
              {COLS_V.map((c, i) => {
                const ativo = ord.k === c.k;
                return (
                  <th key={c.k} scope="col" aria-sort={ativo ? (ord.desc ? "descending" : "ascending") : "none"}
                    style={{ ...thc, textAlign: c.esq ? "left" : "right", paddingLeft: i === 0 ? (compacta ? 18 : 16) : thc.padding as any }}>
                    <button onClick={() => { setOrd(o => ({ k: c.k, desc: o.k === c.k ? !o.desc : true })); setQtd(8); }}
                      style={{ all: "unset", cursor: "pointer", color: ativo ? "var(--cb-texto)" : "inherit" }}>
                      {compacta ? c.curto : c.rotulo}{ativo ? (ord.desc ? " ↓" : " ↑") : ""}
                    </button>
                  </th>
                );
              })}
              <th style={{ ...thc, width: compacta ? 14 : 44, paddingRight: compacta ? 12 : 16, paddingLeft: 4 }}><span className="cb-sr">Detalhes</span></th>
            </tr>
          </thead>
          <tbody>
            {visiveis.map(l => {
              const ab = aberta === l.data;
              const alternar = () => setAberta(ab ? null : l.data);
              return (
                <Fragment key={l.data}>
                  <tr className="cb-linha" data-venc={l.data} style={{ cursor: "pointer", background: ab ? "var(--cb-marca-suave)" : undefined }} onClick={alternar}>
                    <td style={{ ...tdc, textAlign: "left", paddingLeft: compacta ? 18 : 16 }}>{celData(l.data, l.tipo, ab, alternar)}</td>
                    <td style={tdc}>{l.abertas ? fmtNum(l.clientesAbertos) : "—"}</td>
                    <td style={tdc}>{l.abertas ? fmtNum(l.abertas) : "—"}</td>
                    <td style={tdc}><EmAberto aberto={l.aberto} abertas={l.abertas} cor={corAberto(l.tipo)} /></td>
                    <td style={{ ...tdc, paddingRight: compacta ? 12 : 16, paddingLeft: 4, color: "var(--cb-texto3)", fontSize: 11.5 }} aria-hidden="true">{ab ? "▲" : "▼"}</td>
                  </tr>
                  {ab && (
                    <tr>
                      <td colSpan={COLS_V.length + 1} style={detalheTd}>
                        <DetalheVencimento itens={l.itens} aberto={l.aberto} compacta={compacta} podeAbrirVenda={podeAbrirVenda} rotulo={`Faturas em aberto com vencimento em ${fmtData(l.data)}`} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
            {mostraSemData && semData && (<>
              <tr className="cb-linha" data-venc="sem-data" style={{ cursor: "pointer", background: aberta === "sem-data" ? "var(--cb-marca-suave)" : "var(--cb-suave2)" }} onClick={() => setAberta(aberta === "sem-data" ? null : "sem-data")}>
                <td style={{ ...tdc, textAlign: "left", paddingLeft: compacta ? 18 : 16, whiteSpace: "normal" }}>
                  <span style={{ fontWeight: 700, color: "var(--cb-texto2)", display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <button aria-expanded={aberta === "sem-data"} onClick={e => { e.stopPropagation(); setAberta(aberta === "sem-data" ? null : "sem-data"); }} style={{ all: "unset", cursor: "pointer" }}>Sem data de vencimento</button>
                    <Dica texto="Faturas lançadas à mão sem data de vencimento, em vendas que não têm o dia de vencimento cadastrado. Para corrigir, cadastre o dia de vencimento na venda." />
                  </span>
                </td>
                <td style={tdc}>{sdItens.length ? fmtNum(new Set(sdItens.map(i => i.pid)).size) : "—"}</td>
                <td style={tdc}>{sdItens.length ? fmtNum(sdItens.length) : "—"}</td>
                <td style={tdc}><EmAberto aberto={semData.aberto} abertas={sdItens.length} cor="var(--cb-texto)" /></td>
                <td style={{ ...tdc, paddingRight: compacta ? 12 : 16, paddingLeft: 4, color: "var(--cb-texto3)", fontSize: 11.5 }} aria-hidden="true">{aberta === "sem-data" ? "▲" : "▼"}</td>
              </tr>
              {aberta === "sem-data" && (
                <tr>
                  <td colSpan={COLS_V.length + 1} style={detalheTd}>
                    <DetalheVencimento itens={sdItens} aberto={semData.aberto} compacta={compacta} podeAbrirVenda={podeAbrirVenda} rotulo="Faturas em aberto sem data de vencimento" />
                  </td>
                </tr>
              )}
            </>)}
            {visiveis.length === 0 && !mostraSemData && (
              <tr><td colSpan={COLS_V.length + 1} style={{ ...tdc, textAlign: "center", color: "var(--cb-texto3)", whiteSpace: "normal" }}>Nenhum valor a receber nestes filtros.</td></tr>
            )}
          </tbody>
          <tfoot>
            <tr>
              {COLS_V.map((c, i) => {
                const v = c.k === "data" ? (compacta ? "Total" : "Total em aberto")
                  : c.k === "clientes" ? fmtNum(tot.clientes) : c.k === "faturas" ? fmtNum(tot.faturas) : fmtR(tot.aberto);
                const dica = c.k === "clientes" ? "Clientes diferentes com fatura em aberto (um cliente com faturas em várias datas conta uma vez)" : c.k === "aberto" ? "Soma do valor conhecido. Faturas sem valor cadastrado não entram." : undefined;
                return <td key={c.k} title={dica} style={{ ...tdc, textAlign: i === 0 ? "left" : "right", paddingLeft: i === 0 ? (compacta ? 18 : 16) : tdc.padding as any, fontWeight: 800, color: "var(--cb-texto)", borderBottom: "none", borderTop: "1px solid var(--cb-borda)", background: "var(--cb-suave2)" }}>{v}</td>;
              })}
              <td style={{ ...tdc, borderBottom: "none", borderTop: "1px solid var(--cb-borda)", background: "var(--cb-suave2)" }} />
            </tr>
          </tfoot>
        </table>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 10, justifyContent: "space-between", flexWrap: "wrap", marginTop: 10 }}>
        <span style={{ fontSize: 12.5, color: "var(--cb-texto3)" }}>
          Total de todas as datas destes filtros{mostraSemData ? " e das faturas sem data" : ""}; clientes contados uma vez.
          {tot.semValor > 0 && <span style={{ color: "var(--cb-aberto)" }}> {fmtNum(tot.semValor)} {tot.semValor === 1 ? "fatura sem valor conhecido está" : "faturas sem valor conhecido estão"} fora da soma.</span>}
        </span>
        {ordenadas.length > 8 && (
          <button style={btnMais} onClick={() => setQtd(q => (q >= ordenadas.length ? 8 : ordenadas.length))}>
            {qtd >= ordenadas.length ? "Mostrar menos" : `Mostrar todas as ${fmtNum(ordenadas.length)} datas`}
          </button>
        )}
      </div>
    </div>
  );
}

// ─── ⏳ aging ────────────────────────────────────────────────────────────────
const COR_FAIXA: Record<string, string> = {
  avencer: "var(--cb-azul-g)", "1-7": "#fbbf24", "8-15": "#f59e0b", "16-30": "#ea580c", "31-60": "#dc2626", "61-90": "#b91c1c", "90+": "#7f1d1d",
};
export function TabelaAging({ faixas }: { faixas: FaixaAging[] }) {
  const max = Math.max(1, ...faixas.map(f => f.valor));
  const total = faixas.reduce((s, f) => s + f.valor, 0);
  const vencido = faixas.filter(f => f.key !== "avencer").reduce((s, f) => s + f.valor, 0);
  if (total === 0) return <p style={{ color: "var(--cb-texto3)", fontSize: 12.5, textAlign: "center", padding: 20, margin: 0 }}>Nenhuma fatura em aberto nestes filtros. 🎉</p>;
  return (
    <div>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <caption className="cb-sr">Faturas em aberto por faixa de atraso</caption>
        <thead>
          <tr>
            <th scope="col" style={{ ...th, textAlign: "left", background: "transparent", paddingLeft: 0 }}>Faixa</th>
            <th scope="col" style={{ ...th, background: "transparent" }}>Clientes</th>
            <th scope="col" style={{ ...th, background: "transparent" }}>Faturas</th>
            <th scope="col" style={{ ...th, background: "transparent", paddingRight: 0 }}>Valor</th>
          </tr>
        </thead>
        <tbody>
          {faixas.map(f => (
            <tr key={f.key}>
              <td style={{ ...td, textAlign: "left", paddingLeft: 0, width: "44%" }}>
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <span style={{ fontWeight: 700, color: f.key === "avencer" ? "var(--cb-azul)" : "var(--cb-texto)" }}>{f.rotulo}</span>
                  <span aria-hidden="true" style={{ height: 6, borderRadius: 99, background: "var(--cb-suave)", overflow: "hidden" }}>
                    <span style={{ display: "block", height: "100%", width: `${(f.valor / max) * 100}%`, background: COR_FAIXA[f.key], borderRadius: 99 }} />
                  </span>
                </div>
              </td>
              <td style={td}>{fmtNum(f.clientes)}</td>
              <td style={td}>{fmtNum(f.faturas)}</td>
              <td style={{ ...td, paddingRight: 0, fontWeight: 700, color: "var(--cb-texto)" }}>{fmtR(f.valor)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p style={{ fontSize: 12.5, color: "var(--cb-texto3)", margin: "10px 0 0" }}>
        Vencido: <b style={{ color: "var(--cb-inad)" }}>{fmtR(vencido)}</b> ({fmtPct(vencido / total)} do que está em aberto). Prioridade: começar pelas faixas até 30 dias, que ainda recuperam mais fácil.
      </p>
    </div>
  );
}

// ─── 🌾 matriz por safra (heatmap) ───────────────────────────────────────────
function fundoCalor(p: number | null) {
  if (p === null) return { bg: "var(--cb-suave2)", cor: "var(--cb-texto3)" };
  // 50% → vermelho, 75% → âmbar, 95%+ → verde (escala contínua, texto sempre escuro/claro legível)
  const t = Math.max(0, Math.min(1, (p - 0.5) / 0.45));
  const hue = Math.round(t * 130); // 0 vermelho … 130 verde
  return { bg: `hsl(${hue} 75% 92%)`, cor: `hsl(${hue} 70% 22%)` };
}
export function MatrizSafra({ linhas, safraAtiva, aoEscolher, compacta }: { linhas: LinhaSafra[]; safraAtiva: string; aoEscolher: (s: string) => void; compacta: boolean }) {
  const [todas, setTodas] = useState(false);
  const vis = todas ? linhas : linhas.slice(0, 8);
  if (linhas.length === 0) return <p style={{ color: "var(--cb-texto3)", fontSize: 12.5, textAlign: "center", padding: 20, margin: 0 }}>Sem safras para mostrar.</p>;
  const cel: React.CSSProperties = { ...td, textAlign: "center", padding: compacta ? "6px 2px" : "7px 8px", fontSize: compacta ? 11.5 : 12.5, borderBottom: "2px solid var(--cb-card)", borderRight: "2px solid var(--cb-card)", fontWeight: 700 };
  return (
    <div>
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <caption className="cb-sr">Pagamento das primeiras faturas por safra de instalação</caption>
          <thead>
            <tr>
              <th scope="col" style={{ ...th, textAlign: "left", background: "transparent", paddingLeft: 0 }}>Safra</th>
              {!compacta && <th scope="col" style={{ ...th, background: "transparent" }}>Clientes</th>}
              {ETAPAS.map(k => `M${k}`).map(m => <th key={m} scope="col" style={{ ...th, textAlign: "center", background: "transparent", padding: compacta ? "8px 2px" : th.padding }}>{m}</th>)}
              <th scope="col" style={{ ...th, textAlign: "center", background: "transparent", padding: compacta ? "8px 2px" : th.padding }}>{compacta ? "Ciclo" : `Ciclo M1–M${CICLO}`}</th>
            </tr>
          </thead>
          <tbody>
            {vis.map(l => {
              const ativa = safraAtiva === l.safra;
              return (
                <tr key={l.safra} style={{ outline: ativa ? "2px solid var(--cb-marca)" : undefined, outlineOffset: -2 }}>
                  <th scope="row" style={{ ...td, textAlign: "left", paddingLeft: 0 }}>
                    <button onClick={() => aoEscolher(ativa ? "todas" : l.safra)} aria-pressed={ativa} title="Filtrar a página por esta safra"
                      style={{ all: "unset", cursor: "pointer", fontWeight: 800, color: ativa ? "var(--cb-marca)" : "var(--cb-texto)", textDecoration: "underline", textDecorationColor: "var(--cb-borda-forte)", textUnderlineOffset: 3 }}>
                      {l.safra === SEM_SAFRA ? "Sem safra" : fmtMes(l.safra)}
                    </button>
                  </th>
                  {!compacta && <td style={td}>{fmtNum(l.clientes)}</td>}
                  {l.etapas.map(e => {
                    const c = fundoCalor(e.pct);
                    return (
                      <td key={e.k} style={{ ...cel, background: c.bg, color: c.cor }}
                        title={e.pct === null ? `M${e.k}: nenhuma fatura vencida ainda` : `M${e.k}: ${e.pagas} de ${e.elegiveis} clientes pagaram (só conta quem já teve a M${e.k} vencida)`}>
                        {e.pct === null ? "—" : fmtPct(e.pct)}
                      </td>
                    );
                  })}
                  {(() => {
                    const c = fundoCalor(l.pctCiclo);
                    return (
                      <td style={{ ...cel, background: c.bg, color: c.cor, borderRight: "none" }}
                        title={l.pctCiclo === null ? `Nenhum cliente com a M${CICLO} vencida ainda` : `${l.ciclo} de ${l.cicloElegiveis} clientes pagaram M1 a M${CICLO}`}>
                        {l.pctCiclo === null ? "—" : fmtPct(l.pctCiclo)}
                      </td>
                    );
                  })()}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap", marginTop: 10 }}>
        <span style={{ fontSize: 12.5, color: "var(--cb-texto3)" }}>% = clientes que pagaram ÷ clientes com aquela fatura já vencida. "—" = ainda não venceu. Clique na safra para filtrar.</span>
        {linhas.length > 8 && <button style={btnMais} onClick={() => setTodas(v => !v)}>{todas ? "Mostrar menos" : `Mostrar todas as ${linhas.length} safras`}</button>}
      </div>
    </div>
  );
}
