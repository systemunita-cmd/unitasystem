"use client";
// ═══════════════════════════════════════════════════════════════════════════
// 💰 Central de recuperação financeira + 🤝 Negociações e recuperação
// Cálculos em app/lib/cobranca_indicadores.ts (agruparAberto, janelasVencimento,
// proximoVencimento, recuperacao). Total da central = "Total em aberto" do resumo.
// ═══════════════════════════════════════════════════════════════════════════
import { Fragment, useMemo, useState } from "react";
import {
  type Agrupamento, type FaturaN, type JanelaVenc,
  JANELAS_VENC, SEM_SAFRA, agruparAberto, janelasVencimento, naJanela, proximoVencimento, recuperacao,
} from "../../../../lib/cobranca_indicadores";
import { Dica, Icone, Selo, fmtData, fmtMes, fmtNum, fmtPct, fmtR, fmtR2 } from "./ui";

const ABAS: { k: Agrupamento; rotulo: string; curto: string }[] = [
  { k: "vencimento", rotulo: "Por vencimento", curto: "Vencimento" }, { k: "mes", rotulo: "Por mês", curto: "Mês" },
  { k: "safra", rotulo: "Por safra", curto: "Safra" }, { k: "uf", rotulo: "Por UF", curto: "UF" },
];
type Ordem = "valor" | "clientes" | "chave";
const th: React.CSSProperties = { textAlign: "right", fontSize: 12.5, fontWeight: 700, color: "var(--cb-texto3)", padding: "8px 8px", whiteSpace: "nowrap", borderBottom: "1px solid var(--cb-borda)" };
const td: React.CSSProperties = { textAlign: "right", padding: "10px 8px", fontSize: 14, fontVariantNumeric: "tabular-nums", borderBottom: "1px solid var(--cb-suave)", whiteSpace: "nowrap", color: "var(--cb-texto2)" };
const btnLink: React.CSSProperties = { background: "transparent", border: "1px solid var(--cb-borda)", color: "var(--cb-marca)", borderRadius: 9, padding: "7px 12px", fontSize: 12.5, fontWeight: 700, cursor: "pointer", minHeight: 36 };
const quando = (d: number) => d === 0 ? "Hoje" : d === 1 ? "Amanhã" : `Em ${d} dias`;

function rotuloGrupo(por: Agrupamento, chave: string) {
  if (por === "vencimento") return chave === "sem data" ? "Sem data" : fmtData(chave);
  if (por === "mes") return fmtMes(chave);
  if (por === "safra") return chave === SEM_SAFRA ? "Sem safra" : fmtMes(chave);
  return chave === "sem UF" ? "Sem UF" : chave;
}

export function CentralRecuperacao({ fs, hoje, compacta, aoVerData }: { fs: FaturaN[]; hoje: string; compacta: boolean; aoVerData: (data: string) => void }) {
  const [por, setPor] = useState<Agrupamento>("vencimento");
  const [ordem, setOrdem] = useState<Ordem>("valor");
  const [janela, setJanela] = useState<JanelaVenc | null>(null);
  const [aberto, setAberto] = useState<string | null>(null);
  const [todos, setTodos] = useState(false);

  const prox = useMemo(() => proximoVencimento(fs, hoje), [fs, hoje]);
  const jan = useMemo(() => janelasVencimento(fs, hoje), [fs, hoje]);
  const base = useMemo(() => (janela ? fs.filter(f => naJanela(f, janela, hoje)) : fs), [fs, janela, hoje]);
  const grupos = useMemo(() => {
    const g = agruparAberto(base, por);
    return g.sort((a, b) => ordem === "valor" ? b.valor - a.valor : ordem === "clientes" ? b.clientes - a.clientes || b.valor - a.valor
      : por === "uf" ? a.chave.localeCompare(b.chave) : b.chave.localeCompare(a.chave));
  }, [base, por, ordem]);
  const totalAberto = grupos.reduce((s, g) => s + g.valor, 0);
  const maxPct = Math.max(0.0001, ...grupos.map(g => g.pct));
  const vis = todos ? grupos : grupos.slice(0, 6);
  const nomeJanela = janela ? JANELAS_VENC.find(j => j.k === janela)!.rotulo.toLowerCase() : null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {/* próximo vencimento */}
      <div style={{ display: "flex", alignItems: "center", gap: compacta ? 10 : 18, flexWrap: "wrap", background: "#f8fbff", border: "1px solid #dbeafe", borderLeft: "3px solid var(--cb-marca)", borderRadius: 12, padding: compacta ? "10px 12px" : "10px 14px" }}>
        <span aria-hidden="true" style={{ width: 40, height: 40, borderRadius: 10, background: "var(--cb-card)", color: "var(--cb-marca)", display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0, border: "1px solid #dbeafe" }}><Icone nome="calendario" tamanho={21} /></span>
        {prox ? (<>
          <div style={{ minWidth: 0 }}>
            <p style={{ margin: 0, fontSize: 12, fontWeight: 650, color: "var(--cb-texto2)", display: "flex", alignItems: "center", gap: 6 }}>Próximo vencimento <Dica texto="Primeira data, de hoje em diante, com fatura em aberto (pendente ou com promessa) nos filtros. Clientes, faturas e valor são só dessa data." /></p>
            <p className="cb-num" style={{ margin: 0, fontSize: 21, fontWeight: 800, color: "var(--cb-texto)", display: "flex", alignItems: "center", gap: 8 }}>
              {fmtData(prox.data).slice(0, 5)} <Selo cor="var(--cb-marca-forte)" fundo="var(--cb-card)">{quando(prox.diasAte)}</Selo>
            </p>
          </div>
          <div style={{ display: "flex", gap: compacta ? 14 : 22, flexWrap: "wrap" }}>
            {([["usuarios", "Clientes", fmtNum(prox.clientes)], ["faturado", "Faturas", fmtNum(prox.faturas)], ["aberto", "Em aberto", fmtR(prox.valor)]] as const).map(([ic, k, v]) => (
              <div key={k} style={{ display: "flex", alignItems: "center", gap: 7 }}>
                <span aria-hidden="true" style={{ color: "var(--cb-texto3)" }}><Icone nome={ic} tamanho={18} /></span>
                <div><p style={{ margin: 0, fontSize: 12.5, color: "var(--cb-texto3)" }}>{k}</p><p className="cb-num" style={{ margin: 0, fontSize: 15, fontWeight: 800, color: "var(--cb-texto)" }}>{v}</p></div>
              </div>
            ))}
          </div>
          <button onClick={() => aoVerData(prox.data)} style={{ ...btnLink, marginLeft: compacta ? 0 : "auto", background: "var(--cb-card)", display: "inline-flex", alignItems: "center", gap: 4 }}>
            Ver clientes <Icone nome="seta" tamanho={15} />
          </button>
        </>) : <p style={{ margin: 0, fontSize: 13, color: "var(--cb-texto2)" }}>Nenhuma fatura em aberto a vencer nestes filtros. Suba a planilha mais recente para ver os próximos vencimentos.</p>}
      </div>

      {/* janelas: atrasados / hoje / amanhã / 7 dias */}
      <div role="group" aria-label="Filtrar a lista por janela de vencimento" style={{ display: "grid", gridTemplateColumns: compacta ? "1fr 1fr" : "repeat(4, minmax(0,1fr))", gap: 8 }}>
        {JANELAS_VENC.map(j => {
          const v = jan[j.k], ativo = janela === j.k, atras = j.k === "atrasados";
          return (
            <button key={j.k} onClick={() => { setJanela(ativo ? null : j.k); setAberto(null); }} aria-pressed={ativo} className="cb-int"
              style={{ textAlign: "left", cursor: "pointer", borderRadius: 10, padding: "8px 11px", minWidth: 0, fontFamily: "inherit",
                border: `1px solid ${ativo ? (atras ? "var(--cb-inad)" : "var(--cb-marca)") : "var(--cb-borda)"}`, background: ativo ? (atras ? "var(--cb-inad-s)" : "var(--cb-marca-suave)") : "var(--cb-card)" }}>
              <span style={{ display: "block", fontSize: 12, fontWeight: 700, color: atras ? "var(--cb-inad)" : "var(--cb-texto2)" }}>{j.rotulo}</span>
              <span className="cb-num" style={{ display: "block", fontSize: 14.5, fontWeight: 800, color: "var(--cb-texto)", marginTop: 1 }}>{fmtR(v.valor)}</span>
              <span style={{ display: "block", fontSize: 12.5, color: "var(--cb-texto3)" }}>{fmtNum(v.clientes)} {v.clientes === 1 ? "cliente" : "clientes"} · {fmtNum(v.faturas)} fat.</span>
            </button>
          );
        })}
      </div>

      {/* abas + ordenação */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
        <div role="tablist" aria-label="Agrupar valores em aberto" style={{ display: "inline-flex", border: "1px solid var(--cb-borda)", borderRadius: 10, padding: 2, gap: 2, background: "var(--cb-suave2)", maxWidth: "100%", overflowX: "auto" }}>
          {ABAS.map(a => (
            <button key={a.k} role="tab" aria-selected={por === a.k} onClick={() => { setPor(a.k); setAberto(null); setTodos(false); setOrdem("valor"); }}
              style={{ border: "none", borderRadius: 8, padding: "6px 12px", fontSize: 12.5, fontWeight: 700, cursor: "pointer", minHeight: 32, whiteSpace: "nowrap", fontFamily: "inherit",
                background: por === a.k ? "var(--cb-botao)" : "transparent", color: por === a.k ? "#fff" : "var(--cb-texto2)" }}>
              {compacta ? a.curto : a.rotulo}
            </button>
          ))}
        </div>
        <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5, color: "var(--cb-texto3)" }}>
          Ordenar por
          <select className="u-select u-select--sm" value={ordem} onChange={e => setOrdem(e.target.value as Ordem)} style={{ border: "1px solid var(--cb-borda-forte)", borderRadius: 8, padding: "5px 8px", fontSize: 12.5, fontWeight: 600, color: "var(--cb-texto)", background: "var(--cb-card)", fontFamily: "inherit", minHeight: 32 }}>
            <option value="valor">Maior valor em aberto</option>
            <option value="clientes">Mais clientes</option>
            <option value="chave">{por === "uf" ? "UF (A–Z)" : por === "vencimento" ? "Data de vencimento" : por === "mes" ? "Mês (mais recente)" : "Safra (mais recente)"}</option>
          </select>
        </label>
      </div>

      {grupos.length === 0 ? (
        <p style={{ color: "var(--cb-texto3)", fontSize: 13, textAlign: "center", padding: 20, margin: 0 }}>Nenhum valor em aberto {nomeJanela ? `em "${nomeJanela}"` : "nestes filtros"}.</p>
      ) : (
        <div>
          <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed" }}>
            <caption className="cb-sr">Valores em aberto {ABAS.find(a => a.k === por)!.rotulo.toLowerCase()}. Clique numa linha para ver os clientes.</caption>
            <colgroup>
              <col style={{ width: compacta ? "34%" : "22%" }} /><col style={{ width: compacta ? "16%" : "11%" }} />{!compacta && <col style={{ width: "11%" }} />}
              <col style={{ width: compacta ? "30%" : "19%" }} />{!compacta && <col />}<col style={{ width: compacta ? "20%" : "9%" }} /><col style={{ width: 30 }} />
            </colgroup>
            <thead>
              <tr>
                <th scope="col" style={{ ...th, textAlign: "left", paddingLeft: 0 }}>{ABAS.find(a => a.k === por)!.curto}</th>
                <th scope="col" style={th}>Clientes</th>
                {!compacta && <th scope="col" style={th}>Faturas</th>}
                <th scope="col" style={th}>Em aberto</th>
                {!compacta && <th scope="col" style={{ ...th, textAlign: "left", paddingLeft: 16 }}>Concentração</th>}
                <th scope="col" style={th}>% total</th>
                <th scope="col" style={{ ...th, paddingRight: 0 }}><span className="cb-sr">Detalhes</span></th>
              </tr>
            </thead>
            <tbody>
              {vis.map(g => {
                const ab = aberto === g.chave;
                const atrasada = por === "vencimento" && g.chave < hoje;
                return (
                  <Fragment key={g.chave}>
                    <tr className="cb-linha" style={{ cursor: "pointer", background: ab ? "var(--cb-marca-suave)" : undefined }} onClick={() => setAberto(ab ? null : g.chave)}>
                      <td style={{ ...td, textAlign: "left", paddingLeft: 0, overflow: "hidden", textOverflow: "ellipsis" }}>
                        <button aria-expanded={ab} onClick={e => { e.stopPropagation(); setAberto(ab ? null : g.chave); }}
                          style={{ all: "unset", cursor: "pointer", fontWeight: 700, color: "var(--cb-texto)", display: "inline-flex", alignItems: "center", gap: 6 }}>
                          {rotuloGrupo(por, g.chave)}
                          {por === "vencimento" && !compacta && g.chave !== "sem data" && (atrasada
                            ? <Selo cor="var(--cb-inad)" fundo="var(--cb-inad-s)">Vencida</Selo>
                            : <Selo cor="var(--cb-marca-forte)" fundo="var(--cb-marca-suave)">A vencer</Selo>)}
                        </button>
                      </td>
                      <td className="cb-num" style={td}>{fmtNum(g.clientes)}</td>
                      {!compacta && <td className="cb-num" style={td}>{fmtNum(g.faturas)}</td>}
                      <td className="cb-num" style={{ ...td, fontWeight: 800, color: atrasada || (por !== "vencimento" && g.maiorAtraso > 30) ? "var(--cb-inad)" : "var(--cb-texto)" }}>{fmtR2(g.valor)}</td>
                      {!compacta && (
                        <td style={{ ...td, paddingLeft: 16 }} aria-hidden="true">
                          <span style={{ display: "block", height: 8, borderRadius: 99, background: "var(--cb-suave)", overflow: "hidden" }}>
                            <span style={{ display: "block", height: "100%", width: `${(g.pct / maxPct) * 100}%`, background: "var(--cb-marca)", borderRadius: 99 }} />
                          </span>
                        </td>
                      )}
                      <td className="cb-num" style={{ ...td, fontWeight: 700 }}>{fmtPct(g.pct)}</td>
                      <td style={{ ...td, paddingRight: 0, color: "var(--cb-texto3)", fontSize: 11.5 }} aria-hidden="true">{ab ? "▲" : "▼"}</td>
                    </tr>
                    {ab && (
                      <tr>
                        <td colSpan={compacta ? 5 : 7} style={{ padding: "6px 10px 10px", background: "var(--cb-suave2)", borderBottom: "1px solid var(--cb-borda)" }}>
                          <ListaAbertos itens={g.itens} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap", marginTop: 10 }}>
            <span style={{ fontSize: 12, color: "var(--cb-texto3)" }}>
              {nomeJanela ? <>Só <b style={{ color: "var(--cb-texto2)" }}>{nomeJanela}</b>: </> : <>Total em aberto do recorte: </>}
              <b className="cb-num" style={{ color: "var(--cb-texto)" }}>{fmtR(totalAberto)}</b>
              {!nomeJanela && " (igual ao card Total em aberto)"} · {fmtNum(grupos.length)} {grupos.length === 1 ? "grupo" : "grupos"}
            </span>
            {grupos.length > 6 && <button style={btnLink} onClick={() => setTodos(v => !v)}>{todos ? "Mostrar menos" : `Ver todos os ${fmtNum(grupos.length)}`}</button>}
          </div>
        </div>
      )}
    </div>
  );
}

function ListaAbertos({ itens }: { itens: { pid: number; nome: string; faturas: number; valor: number; maiorAtraso: number }[] }) {
  const [qtd, setQtd] = useState(20);
  return (
    <div>
      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", columnGap: 18 }}>
        {itens.slice(0, qtd).map(c => (
          <li key={c.pid} style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 0", borderBottom: "1px dashed var(--cb-borda)", fontSize: 12.5 }}>
            <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 99, flexShrink: 0, background: c.maiorAtraso > 30 ? "var(--cb-inad-g)" : c.maiorAtraso > 0 ? "var(--cb-aberto-g)" : "var(--cb-marca)" }} />
            <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "var(--cb-texto2)", fontWeight: 600 }}>{c.nome}</span>
            {c.faturas > 1 && <span style={{ color: "var(--cb-texto3)", fontSize: 12.5 }}>{c.faturas} fat.</span>}
            <span style={{ fontSize: 12.5, color: c.maiorAtraso > 30 ? "var(--cb-inad)" : "var(--cb-texto3)", minWidth: 58, textAlign: "right" }}>{c.maiorAtraso > 0 ? `${c.maiorAtraso} dias` : "a vencer"}</span>
            <span className="cb-num" style={{ fontWeight: 700, minWidth: 76, textAlign: "right", color: c.valor > 0 ? "var(--cb-texto)" : "var(--cb-texto3)" }}>{c.valor > 0 ? fmtR2(c.valor) : "sem valor"}</span>
          </li>
        ))}
      </ul>
      {itens.length > qtd && <button style={{ ...btnLink, marginTop: 8 }} onClick={() => setQtd(q => q + 40)}>Mostrar mais ({fmtNum(itens.length - qtd)} restantes)</button>}
    </div>
  );
}

// ─── 🤝 negociações e recuperação (só o que existe no sistema) ───────────────
type ChaveRec = "recuperadas" | "promessasAtivas" | "promessasVencidas";
export function NegociacoesRecuperacao({ fs, hoje, colunas = 3 }: { fs: FaturaN[]; hoje: string; colunas?: 1 | 3 }) {
  const r = useMemo(() => recuperacao(fs, hoje), [fs, hoje]);
  const [aberto, setAberto] = useState<ChaveRec | null>(null);
  const linhas: { k: ChaveRec; icone: string; cor: string; fundo: string; titulo: string; desc: string }[] = [
    { k: "recuperadas", icone: "recebido", cor: "var(--cb-pago)", fundo: "var(--cb-pago-s)", titulo: "Recuperado", desc: "Faturas pagas depois do vencimento (pagamento confirmado na planilha)" },
    { k: "promessasAtivas", icone: "promessa", cor: "var(--cb-marca)", fundo: "var(--cb-marca-suave)", titulo: "Promessas em dia", desc: "Promessa de pagamento ainda no prazo — não conta como recebido" },
    { k: "promessasVencidas", icone: "alerta", cor: "var(--cb-inad)", fundo: "var(--cb-inad-s)", titulo: "Promessas vencidas", desc: "A data prometida passou e a fatura continua em aberto" },
  ];
  const itensDe = (k: ChaveRec) => {
    const m = new Map<number, { pid: number; nome: string; faturas: number; valor: number; maiorAtraso: number }>();
    for (const f of r.listas[k]) {
      const c = m.get(f.pid) || { pid: f.pid, nome: f.nome, faturas: 0, valor: 0, maiorAtraso: 0 };
      c.faturas++; c.valor += f.valor; c.maiorAtraso = Math.max(c.maiorAtraso, f.diasAtraso ?? 0); m.set(f.pid, c);
    }
    return Array.from(m.values()).sort((a, b) => b.valor - a.valor);
  };
  const ab = aberto ? linhas.find(l => l.k === aberto)! : null;
  return (
    <div>
      <div role="group" aria-label="Recuperação e promessas" style={{ display: "grid", gridTemplateColumns: colunas === 1 ? "1fr" : "repeat(3, minmax(0,1fr))", gap: 10 }}>
        {linhas.map(l => {
          const v = r[l.k], ativo = aberto === l.k;
          return (
            <button key={l.k} onClick={() => setAberto(ativo ? null : l.k)} aria-expanded={ativo} aria-controls="painel-recuperacao" disabled={v.faturas === 0} className="cb-int"
              style={{ textAlign: "left", fontFamily: "inherit", display: "flex", alignItems: "center", gap: 12, padding: "12px 14px", borderRadius: 12, minWidth: 0,
                cursor: v.faturas ? "pointer" : "default", background: ativo ? l.fundo : "var(--cb-card)", border: `1px solid ${ativo ? l.cor : "var(--cb-borda)"}` }}>
              <span aria-hidden="true" style={{ width: 38, height: 38, borderRadius: 10, background: ativo ? "var(--cb-card)" : l.fundo, color: l.cor, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}><Icone nome={l.icone} tamanho={19} /></span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
                  <span style={{ fontSize: 14, fontWeight: 750, color: "var(--cb-texto)" }}>{l.titulo}</span>
                  <span className="cb-num" style={{ fontSize: 18, fontWeight: 800, color: l.cor, whiteSpace: "nowrap" }}>{fmtR(v.valor)}</span>
                </span>
                <span style={{ display: "flex", justifyContent: "space-between", gap: 8, marginTop: 2 }}>
                  <span style={{ fontSize: 12.5, color: "var(--cb-texto3)", lineHeight: 1.35 }}>{l.desc}</span>
                  <span className="cb-num" style={{ fontSize: 12.5, color: "var(--cb-texto3)", whiteSpace: "nowrap" }}>{fmtNum(v.faturas)} fat. · {fmtNum(v.clientes)} cli.</span>
                </span>
              </span>
            </button>
          );
        })}
      </div>
      {ab && (
        <div id="painel-recuperacao" style={{ marginTop: 10, border: `1px solid ${ab.cor}`, borderRadius: 12, padding: "8px 14px 12px", background: "var(--cb-suave2)" }}>
          <p style={{ margin: "4px 0 6px", fontSize: 13.5, fontWeight: 700 }}><span style={{ color: ab.cor }}>{ab.titulo}</span> · clientes, do maior valor para o menor</p>
          <ListaAbertos itens={itensDe(ab.k)} />
        </div>
      )}
      <p style={{ margin: "10px 0 0", fontSize: 12.5, color: "var(--cb-texto3)", display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
        Parcelamentos, ajustes, negociações e valor negociado ainda não são registrados no sistema
        <Dica texto="Não existe hoje tabela nem campo para parcelamentos, ajustes, negociações (em andamento/concluídas) ou valor negociado. A tela de Negociações registra disparos e mensagens, não acordos. Para mostrar esses números é preciso primeiro criar esse registro." />
      </p>
    </div>
  );
}
