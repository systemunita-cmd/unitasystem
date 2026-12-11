"use client";
// ═══════════════════════════════════════════════════════════════════════════
// Gráficos em SVG puro (Recharts 3.8 quebra com React 19 — ver CHANGELOG).
// Ocupam toda a largura do cartão (medida com ResizeObserver), têm dica ao
// passar o mouse / focar com o teclado e uma tabela escondida para leitores de tela.
// ═══════════════════════════════════════════════════════════════════════════
import { useId, useState } from "react";
import { type Mes, taxaConsolidada } from "../../../../lib/cobranca_indicadores";
import { Icone, fmtMes, fmtNum, fmtPct, fmtR, fmtRk, useLargura } from "./ui";

const CORES_MES = { pagas: "var(--cb-pago-g)", ate30: "var(--cb-aberto-g)", mais30: "var(--cb-inad-g)" };
const ROTULO_SIT = { consolidado: "consolidado", parcial: "parcial (ainda não fechou 30 dias)", futuro: "a vencer" };

function passosEixo(max: number) {
  if (max <= 0) return [0, 1];
  const bruto = max / 4, pot = Math.pow(10, Math.floor(Math.log10(bruto)));
  const passo = [1, 2, 2.5, 5, 10].map(m => m * pot).find(p => p >= bruto) || bruto;
  const topo = Math.ceil(max / passo) * passo;
  return Array.from({ length: Math.round(topo / passo) + 1 }, (_, i) => i * passo);
}

function Balao({ x, largura, children }: { x: number; largura: number; children: React.ReactNode }) {
  const W = 220;
  const left = Math.min(Math.max(x - W / 2, 0), Math.max(0, largura - W));
  return (
    <div role="status" style={{ position: "absolute", top: 0, left, width: W, pointerEvents: "none", zIndex: 5, background: "#0f172a", color: "#f1f5f9", borderRadius: 10, padding: "10px 12px", fontSize: 12, lineHeight: 1.55, boxShadow: "0 10px 28px rgba(0,0,0,0.28)" }}>
      {children}
    </div>
  );
}

// ─── 📊 barras empilhadas por mês de vencimento ──────────────────────────────
export function GraficoMensal({ meses, modo, altura }: { meses: Mes[]; modo: "qtd" | "valor"; altura?: number }) {
  const [ref, largura] = useLargura<HTMLDivElement>();
  const [foco, setFoco] = useState<number | null>(null);
  const H = altura ?? (largura < 560 ? 230 : 280), padL = modo === "valor" ? 68 : 48, padR = 8, padT = 12, padB = 44;
  const W = Math.max(largura, 280);
  const val = (m: Mes) => modo === "valor" ? [m.vPagas, m.vAte30, m.vMais30] : [m.pagas, m.ate30, m.mais30];
  const max = Math.max(1, ...meses.map(m => val(m).reduce((a, b) => a + b, 0)));
  const ticks = passosEixo(max), topo = ticks[ticks.length - 1] || 1;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const banda = meses.length ? plotW / meses.length : plotW;
  const barra = Math.max(4, Math.min(52, banda * 0.66));
  const y = (v: number) => padT + plotH * (1 - v / topo);
  const cadaRotulo = Math.max(1, Math.ceil(58 / banda));
  const fmtEixo = (v: number) => modo === "valor" ? fmtRk(v).replace("R$ ", "") : fmtNum(v);
  const mf = foco !== null ? meses[foco] : null;

  return (
    <div ref={ref} style={{ position: "relative", width: "100%" }}>
      {largura > 0 && (
        <svg width={W} height={H} role="img" aria-label={`Faturas por mês de vencimento, ${meses.length} meses, em ${modo === "valor" ? "valor" : "quantidade"}`} style={{ display: "block" }}
          onMouseLeave={() => setFoco(null)}>
          {ticks.map(t => (
            <g key={t}>
              <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} stroke="var(--cb-grade)" strokeDasharray={t === 0 ? undefined : "3 4"} />
              <text x={padL - 8} y={y(t) + 4} textAnchor="end" fontSize={12.5} fill="var(--cb-texto3)">{fmtEixo(t)}</text>
            </g>
          ))}
          {meses.map((m, i) => {
            const cx = padL + banda * i + banda / 2;
            const [a, b, c] = val(m);
            let acc = 0;
            const partes = ([["pagas", a], ["ate30", b], ["mais30", c]] as const).map(([k, v]) => {
              const y0 = y(acc), y1 = y(acc + v); acc += v;
              return v > 0 ? <rect key={k} x={cx - barra / 2} y={y1} width={barra} height={Math.max(0, y0 - y1)} fill={CORES_MES[k]} opacity={m.situacao === "futuro" ? 0.45 : 1} /> : null;
            });
            return (
              <g key={m.mes} tabIndex={0} role="button" aria-label={`${fmtMes(m.mes)}: ${fmtNum(m.pagas)} pagas, ${fmtNum(m.ate30)} em aberto até 30 dias, ${fmtNum(m.mais30)} inadimplentes; ${ROTULO_SIT[m.situacao]}`}
                onMouseEnter={() => setFoco(i)} onFocus={() => setFoco(i)} onBlur={() => setFoco(null)} style={{ outline: "none", cursor: "default" }}>
                <rect x={cx - banda / 2} y={padT} width={banda} height={plotH} fill={foco === i ? "var(--cb-suave)" : "transparent"} />
                {partes}
                {m.situacao !== "consolidado" && acc > 0 && (
                  <rect x={cx - barra / 2 - 2} y={y(acc) - 2} width={barra + 4} height={y(0) - y(acc) + 2} fill="none" stroke="var(--cb-texto3)" strokeDasharray="3 3" />
                )}
                {(meses.length - 1 - i) % cadaRotulo === 0 && (
                  <text x={cx} y={H - padB + 18} textAnchor="middle" fontSize={12.5} fontWeight={600} fill="var(--cb-texto2)">{fmtMes(m.mes)}</text>
                )}
                {m.situacao !== "consolidado" && (meses.length - 1 - i) % cadaRotulo === 0 && (
                  <text x={cx} y={H - padB + 34} textAnchor="middle" fontSize={11.5} fill="var(--cb-texto3)">{m.situacao === "futuro" ? "a vencer" : "parcial"}</text>
                )}
              </g>
            );
          })}
        </svg>
      )}
      {mf && foco !== null && (
        <Balao x={padL + banda * foco + banda / 2} largura={W}>
          <b style={{ fontSize: 12.5 }}>{fmtMes(mf.mes)}</b> <span style={{ opacity: 0.75 }}>· {ROTULO_SIT[mf.situacao]}</span><br />
          <span style={{ color: "#4ade80" }}>■</span> Pagas: {fmtNum(mf.pagas)} · {fmtR(mf.vPagas)}<br />
          <span style={{ color: "#fbbf24" }}>■</span> Em aberto até 30 dias: {fmtNum(mf.ate30)} · {fmtR(mf.vAte30)}<br />
          <span style={{ color: "#f87171" }}>■</span> Inadimplentes (+30 dias): {fmtNum(mf.mais30)} · {fmtR(mf.vMais30)}<br />
          <span style={{ opacity: 0.8 }}>Pagas: {fmtPct(mf.taxa)} de {fmtNum(mf.total)} faturas</span>
        </Balao>
      )}
      <div className="cb-sr"><table>
        <caption>Faturas por mês de vencimento</caption>
        <thead><tr><th>Mês</th><th>Situação</th><th>Pagas</th><th>Em aberto até 30 dias</th><th>Inadimplentes</th><th>Total</th></tr></thead>
        <tbody>{meses.map(m => <tr key={m.mes}><td>{fmtMes(m.mes)}</td><td>{ROTULO_SIT[m.situacao]}</td><td>{m.pagas}</td><td>{m.ate30}</td><td>{m.mais30}</td><td>{m.total}</td></tr>)}</tbody>
      </table></div>
    </div>
  );
}

// ─── 📈 taxa de pagamento (consolidado x parcial; meses futuros fora) ─────────
// Média, último, melhor e pior vêm de taxaConsolidada() — só meses consolidados.
export function GraficoTaxa({ meses, altura = 220, lateral = false }: { meses: Mes[]; altura?: number; lateral?: boolean }) {
  const [ref, largura] = useLargura<HTMLDivElement>();
  const [foco, setFoco] = useState<number | null>(null);
  const uid = useId().replace(/:/g, "");
  const dados = meses.filter(m => m.situacao !== "futuro" && m.taxa !== null);
  const tc = taxaConsolidada(meses);
  const H = altura, padL = 46, padR = 14, padT = 16, padB = 30;
  const W = Math.max(largura, 240), plotW = W - padL - padR, plotH = H - padT - padB;
  const x = (i: number) => padL + (dados.length <= 1 ? plotW / 2 : (plotW * i) / (dados.length - 1));
  const y = (v: number) => padT + plotH * (1 - v);
  const cadaRotulo = Math.max(1, Math.ceil(dados.length / Math.max(1, Math.floor(plotW / 56))));
  const iUlt = dados.map(d => d.situacao).lastIndexOf("consolidado");
  const pts = (de: number, ate: number) => dados.slice(de, ate + 1).map((d, k) => `${x(de + k)},${y(d.taxa!)}`).join(" ");
  const area = iUlt >= 1 ? `${x(0)},${y(0)} ${pts(0, iUlt)} ${x(iUlt)},${y(0)}` : "";
  const df = foco !== null ? dados[foco] : null;

  const grafico = (
    <div ref={ref} style={{ position: "relative", width: "100%", minWidth: 0 }}>
      {largura > 0 && dados.length > 0 && (
        <svg width={W} height={H} role="img" aria-label="Taxa de pagamento por mês de vencimento" style={{ display: "block" }} onMouseLeave={() => setFoco(null)}>
          <defs>
            <linearGradient id={`taxa-${uid}`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="var(--cb-marca)" stopOpacity={0.18} />
              <stop offset="100%" stopColor="var(--cb-marca)" stopOpacity={0.01} />
            </linearGradient>
          </defs>
          {[0, 0.25, 0.5, 0.75, 1].map(t => (
            <g key={t}>
              <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} stroke="var(--cb-grade)" strokeDasharray={t === 0 ? undefined : "3 4"} />
              <text x={padL - 8} y={y(t) + 4} textAnchor="end" fontSize={12.5} fill="var(--cb-texto3)">{t * 100}%</text>
            </g>
          ))}
          {area && <polygon points={area} fill={`url(#taxa-${uid})`} />}
          {tc.media !== null && <line x1={padL} x2={W - padR} y1={y(tc.media)} y2={y(tc.media)} stroke="var(--cb-texto3)" strokeDasharray="6 4" opacity={0.8} />}
          {iUlt >= 0 && <polyline points={pts(0, iUlt)} fill="none" stroke="var(--cb-marca)" strokeWidth={2.5} strokeLinejoin="round" />}
          {iUlt < dados.length - 1 && (
            <polyline points={pts(Math.max(0, iUlt), dados.length - 1)} fill="none" stroke="var(--cb-texto3)" strokeWidth={2} strokeDasharray="5 4" />
          )}
          {dados.map((d, i) => (
            <g key={d.mes} tabIndex={0} role="button" aria-label={`${fmtMes(d.mes)}: ${fmtPct(d.taxa, 1)} pagas, ${d.situacao === "consolidado" ? "consolidado" : "parcial"}`}
              onMouseEnter={() => setFoco(i)} onFocus={() => setFoco(i)} onBlur={() => setFoco(null)} style={{ outline: "none" }}>
              <rect x={x(i) - Math.max(8, plotW / dados.length / 2)} y={padT} width={Math.max(16, plotW / dados.length)} height={plotH} fill={foco === i ? "var(--cb-suave)" : "transparent"} opacity={0.6} />
              <circle cx={x(i)} cy={y(d.taxa!)} r={foco === i ? 5.5 : 3.5}
                fill={d.situacao === "consolidado" ? "var(--cb-marca)" : "var(--cb-card)"}
                stroke={d.situacao === "consolidado" ? "var(--cb-card)" : "var(--cb-texto3)"} strokeWidth={2} />
              {(i % cadaRotulo === 0 || i === dados.length - 1) && (i === dados.length - 1 || dados.length - 1 - i >= cadaRotulo) && (
                <text x={x(i)} y={H - 9} textAnchor={i === 0 ? "start" : i === dados.length - 1 ? "end" : "middle"} fontSize={12.5} fill="var(--cb-texto3)">{fmtMes(d.mes)}</text>
              )}
            </g>
          ))}
        </svg>
      )}
      {tc.media !== null && largura > 0 && dados.length > 0 && (
        <span style={{ position: "absolute", right: padR, top: Math.max(0, y(tc.media) - 26), background: "var(--cb-marca-suave)", color: "var(--cb-marca)", border: "1px solid var(--cb-borda)", borderRadius: 8, padding: "2px 8px", fontSize: 12.5, fontWeight: 700, pointerEvents: "none" }}>
          Média consolidada {fmtPct(tc.media, 1)}
        </span>
      )}
      {dados.length === 0 && <p style={{ color: "var(--cb-texto3)", fontSize: 13, margin: "30px 0", textAlign: "center" }}>Nenhum mês com faturas vencidas ainda.</p>}
      {df && foco !== null && (
        <Balao x={x(foco)} largura={W}>
          <b>{fmtMes(df.mes)}</b> · {df.situacao === "consolidado" ? "consolidado" : "parcial — ainda pode subir"}<br />
          {fmtPct(df.taxa, 1)} pagas ({fmtNum(df.pagas)} de {fmtNum(df.total)} faturas)
        </Balao>
      )}
    </div>
  );

  const item = (k: string, v: string) => (
    <div key={k} style={{ minWidth: 0 }}>
      <dt style={{ color: "var(--cb-texto3)", fontSize: 12 }}>{k}</dt>
      <dd style={{ margin: "1px 0 0", fontWeight: 800, color: "var(--cb-texto)", fontSize: 14 }}>{v}</dd>
    </div>
  );
  const cartao = (icone: string, cor: string, k: string, v: string) => (
    <div key={k} style={{ display: "flex", alignItems: "center", gap: 8, border: "1px solid var(--cb-borda)", borderRadius: 10, padding: "7px 10px", minWidth: 0, background: "var(--cb-suave2)" }}>
      <span aria-hidden="true" style={{ color: cor, flexShrink: 0 }}><Icone nome={icone} tamanho={17} /></span>
      <div style={{ minWidth: 0 }}>
        <dt style={{ color: "var(--cb-texto3)", fontSize: 12, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{k}</dt>
        <dd className="cb-num" style={{ margin: 0, fontWeight: 800, color: "var(--cb-texto)", fontSize: 14, whiteSpace: "nowrap" }}>{v}</dd>
      </div>
    </div>
  );
  const legenda = (
    <div style={{ display: "flex", gap: 14, flexWrap: "wrap", fontSize: 13, color: "var(--cb-texto3)" }}>
      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span style={{ width: 9, height: 9, borderRadius: 99, background: "var(--cb-marca)" }} />Consolidado</span>
      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }} title="Meses parciais ficam fora da média e do melhor/pior"><span style={{ width: 9, height: 9, borderRadius: 99, border: "2px solid var(--cb-texto3)" }} />Parcial (fora da média)</span>
    </div>
  );
  const resumo = tc.ultimo ? (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <dl style={{ display: "grid", gridTemplateColumns: lateral ? "1fr" : largura && largura < 400 ? "1fr" : "repeat(3, minmax(0,1fr))", gap: 8, margin: 0 }}>
        {cartao("trofeu", "var(--cb-marca)", "Último consolidado", `${fmtMes(tc.ultimo.mes)} · ${fmtPct(tc.ultimo.taxa, 1)}`)}
        {cartao("sobe", "var(--cb-pago)", "Melhor mês", `${fmtMes(tc.melhor!.mes)} · ${fmtPct(tc.melhor!.taxa, 1)}`)}
        {cartao("desce", "var(--cb-inad)", "Pior mês", `${fmtMes(tc.pior!.mes)} · ${fmtPct(tc.pior!.taxa, 1)}`)}
      </dl>
      {legenda}
    </div>
  ) : <div><p style={{ margin: "0 0 8px", fontSize: 12.5, color: "var(--cb-texto3)" }}>Ainda não há mês consolidado (30+ dias depois do fim do mês).</p>{legenda}</div>;

  return (
    <div>
      <div style={{ display: "grid", gridTemplateColumns: lateral ? "minmax(0,1fr) 220px" : "1fr", gap: lateral ? 20 : 12, alignItems: "start" }}>
        {grafico}
        <div style={lateral ? { borderLeft: "1px solid var(--cb-borda)", paddingLeft: 18 } : undefined}>{resumo}</div>
      </div>
      <div className="cb-sr"><table>
        <caption>Taxa de pagamento por mês de vencimento</caption>
        <thead><tr><th>Mês</th><th>Situação</th><th>% pagas</th></tr></thead>
        <tbody>{dados.map(d => <tr key={d.mes}><td>{fmtMes(d.mes)}</td><td>{d.situacao}</td><td>{fmtPct(d.taxa, 1)}</td></tr>)}</tbody>
      </table></div>
    </div>
  );
}

// ─── 🍩 rosca (segmentos clicáveis) ──────────────────────────────────────────
export function Rosca({ segmentos, centro, sub, selecionado, aoSelecionar, tamanho = 168 }: {
  segmentos: { key: string; valor: number; cor: string; rotulo: string }[];
  centro: string; sub: string; selecionado: string | null; aoSelecionar: (k: string) => void; tamanho?: number;
}) {
  const [foco, setFoco] = useState<string | null>(null);
  const R = tamanho / 2 - 14, sw = 22, C = 2 * Math.PI * R, cx = tamanho / 2;
  const total = segmentos.reduce((s, x) => s + x.valor, 0) || 1;
  let off = 0;
  const ativo = foco || selecionado;
  return (
    <svg width={tamanho} height={tamanho} viewBox={`0 0 ${tamanho} ${tamanho}`} role="img" aria-label={`Distribuição dos clientes: ${segmentos.map(s => `${s.rotulo} ${s.valor}`).join(", ")}`} style={{ flexShrink: 0 }}>
      <circle cx={cx} cy={cx} r={R} fill="none" stroke="var(--cb-suave)" strokeWidth={sw} />
      {segmentos.map(s => {
        const dash = (s.valor / total) * C;
        const el = s.valor > 0 ? (
          <circle key={s.key} cx={cx} cy={cx} r={R} fill="none" stroke={s.cor} strokeWidth={ativo === s.key ? sw + 6 : sw}
            strokeDasharray={`${Math.max(0, dash - 1.5)} ${C - Math.max(0, dash - 1.5)}`} strokeDashoffset={-off}
            transform={`rotate(-90 ${cx} ${cx})`} opacity={ativo && ativo !== s.key ? 0.35 : 1}
            style={{ cursor: "pointer", transition: "opacity .15s, stroke-width .15s" }}
            onMouseEnter={() => setFoco(s.key)} onMouseLeave={() => setFoco(null)} onClick={() => aoSelecionar(s.key)}>
            <title>{`${s.rotulo}: ${fmtNum(s.valor)} (${fmtPct(s.valor / total)})`}</title>
          </circle>
        ) : null;
        off += dash;
        return el;
      })}
      <text x={cx} y={cx - 2} textAnchor="middle" fontSize={tamanho > 150 ? 26 : 21} fontWeight={800} fill="var(--cb-texto)">{centro}</text>
      <text x={cx} y={cx + 17} textAnchor="middle" fontSize={12.5} fontWeight={600} fill="var(--cb-texto3)">{sub}</text>
    </svg>
  );
}

// ─── 🎯 barra de conversão: convertido (cheio) + potencial (claro) + restante ──
export function BarraConversao({ conversao, maxima, marcadores = true }: { conversao: number; maxima: number; marcadores?: boolean }) {
  const c = Math.max(0, Math.min(1, conversao)), m = Math.max(c, Math.min(1, maxima));
  const marca = (v: number, rotulo: string, cor: string, alinhar: "start" | "end") => (
    <span style={{ position: "absolute", left: `${v * 100}%`, top: 0, transform: alinhar === "end" ? "translateX(-100%)" : undefined, display: "flex", flexDirection: "column", alignItems: alinhar === "end" ? "flex-end" : "flex-start", pointerEvents: "none" }}>
      <span aria-hidden="true" style={{ width: 2, height: 8, background: cor, alignSelf: alinhar === "end" ? "flex-end" : "flex-start" }} />
      <span style={{ fontSize: 12.5, fontWeight: 700, color: cor, whiteSpace: "nowrap", marginTop: 2 }}>{rotulo}</span>
    </span>
  );
  return (
    <div role="img" aria-label={`Conversão atual ${fmtPct(conversao, 1)}; máxima cesta ${fmtPct(maxima, 1)}`}>
      <div style={{ display: "flex", height: marcadores ? 18 : 22, borderRadius: 99, overflow: "hidden", background: "var(--cb-suave)", border: "1px solid var(--cb-borda)" }}>
        <span style={{ width: `${c * 100}%`, background: "var(--cb-pago-g)" }} />
        <span style={{ width: `${(m - c) * 100}%`, background: "repeating-linear-gradient(135deg, #7dd3fc 0 6px, #bae6fd 6px 12px)" }} />
      </div>
      {marcadores && <div style={{ position: "relative", height: 30 }}>
        {marca(c, `Conversão ${fmtPct(conversao, 1)}`, "var(--cb-pago)", c > 0.5 ? "end" : "start")}
        {m - c >= 0.12 || c <= 0.5 ? marca(m, `Máx. ${fmtPct(maxima, 1)}`, "var(--cb-azul)", m > 0.8 ? "end" : "start") : null}
      </div>}
    </div>
  );
}

// ─── ▬ barra segmentada (distribuição da carteira) ──────────────────────────
export function BarraSegmentada({ partes, selecionado, aoSelecionar }: {
  partes: { key: string; valor: number; cor: string; rotulo: string }[]; selecionado: string | null; aoSelecionar: (k: string) => void;
}) {
  const total = partes.reduce((s, p) => s + p.valor, 0) || 1;
  return (
    <div role="group" aria-label="Distribuição da carteira" style={{ display: "flex", height: 30, borderRadius: 9, overflow: "hidden", gap: 2, background: "var(--cb-suave)" }}>
      {partes.filter(p => p.valor > 0).map(p => {
        const pct = p.valor / total;
        return (
          <button key={p.key} onClick={() => aoSelecionar(p.key)} aria-pressed={selecionado === p.key}
            aria-label={`${p.rotulo}: ${fmtNum(p.valor)} (${fmtPct(pct)}) — ver clientes`} title={`${p.rotulo}: ${fmtNum(p.valor)} · ${fmtPct(pct, 1)}`}
            style={{ all: "unset", cursor: "pointer", flex: `${pct} 1 0`, minWidth: 6, background: p.cor, color: "#fff", fontSize: 14, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center",
              opacity: selecionado && selecionado !== p.key ? 0.45 : 1, transition: "opacity .15s", textShadow: "0 1px 1px rgba(0,0,0,0.25)" }}>
            {pct >= 0.06 ? fmtPct(pct) : ""}
          </button>
        );
      })}
    </div>
  );
}
