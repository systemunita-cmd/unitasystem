"use client";
// Produção diária do mês — barras verticais (quantidades discretas, sem interpolação)
import { useEffect, useRef, useState } from "react";
import { Bar, BarChart, CartesianGrid, LabelList, ReferenceArea, ReferenceLine, Tooltip, XAxis, YAxis } from "recharts";
import { ROTULO_METRICA, dataPorExtenso, diaCurto, fmtDec, fmtInt, nomeMes, type Metrica, type SerieDiaria } from "../../../lib/painel_comercial";
import { Esqueleto, Secao, Vazio } from "./ui";

const UNIDADE: Record<Metrica, [string, string]> = { propostas: ["proposta", "propostas"], biometria_ok: ["aprovação para instalação", "aprovações para instalação"], instalacoes: ["instalação", "instalações"] };
const ROTULO_SELETOR: Record<Metrica, string> = { propostas: "Propostas", biometria_ok: "Aprovadas", instalacoes: "Instalações" };
const COR = { normal: "#005CA9", acima: "#15803D", hoje: "#DCE8F5", hojeBorda: "#003366", zero: "#CBD5E1", meta: "#D97706", ritmo: "#334155", futuro: "#FAFBFC" };
const LARGURA_MIN_DIA = 17;   // abaixo disso o gráfico ganha rolagem horizontal (celular)

/**
 * Tamanho real do contêiner (o gráfico só é desenhado com largura conhecida — evita o aviso
 * "width(-1)" do Recharts). O gráfico fica em posição absoluta: ocupa a altura que o cartão
 * tiver (acompanha a coluna vizinha) sem influenciar essa altura.
 */
function useTamanho<T extends HTMLElement>(ativo: boolean) {
  const ref = useRef<T>(null);
  const [t, setT] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const medir = () => setT({ w: Math.floor(el.clientWidth), h: Math.floor(el.clientHeight) });
    const ro = new ResizeObserver(medir);
    ro.observe(el); medir();
    return () => ro.disconnect();
  }, [ativo]);
  return [ref, t] as const;
}

function Dica({ active, payload, metrica, metaDiaria }: any) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  if (p.futuro) return (
    <div style={{ background: "#fff", border: "1px solid var(--borda)", borderRadius: 10, padding: "8px 12px", boxShadow: "0 8px 24px rgba(16,24,40,.12)", fontSize: 12.5 }}>
      <p style={{ margin: 0, color: "var(--texto3)", fontWeight: 500 }}>{dataPorExtenso(p.dia)}</p>
      <p style={{ margin: "2px 0 0", color: "var(--texto3)" }}>Dia ainda não realizado</p>
    </div>
  );
  const [s, pl] = UNIDADE[metrica as Metrica];
  const v = p.valor ?? 0;
  const dif = metaDiaria !== null && p.produtivo ? v - metaDiaria : null;
  return (
    <div style={{ background: "#fff", border: "1px solid var(--borda)", borderRadius: 10, padding: "10px 12px", boxShadow: "0 8px 24px rgba(16,24,40,.12)", fontSize: 12.5, minWidth: 180 }}>
      <p style={{ margin: 0, color: "var(--texto3)", fontWeight: 500 }}>{dataPorExtenso(p.dia)}</p>
      <p className="num" style={{ margin: "4px 0 0", fontWeight: 700, color: "var(--texto)", fontSize: 18, letterSpacing: "-0.01em" }}>{fmtInt(v)} <span style={{ fontSize: 13, fontWeight: 500, color: "var(--texto2)" }}>{v === 1 ? s : pl}</span></p>
      {dif !== null && <p className="num" style={{ margin: "3px 0 0", color: dif >= 0 ? "var(--verde)" : "var(--ambar)", fontWeight: 600 }}>{dif >= 0 ? "+" : "−"}{fmtDec(Math.abs(dif))} vs meta diária ({fmtDec(metaDiaria)})</p>}
      {p.hoje && <p style={{ margin: "3px 0 0", color: "var(--texto3)" }}>Hoje · dia em andamento (parcial)</p>}
      {!p.produtivo && <p style={{ margin: "3px 0 0", color: "var(--texto3)" }}>Dia não produtivo</p>}
    </div>
  );
}

/** Barra com marca mínima para dia passado sem produção (diferente de dia futuro, que fica vazio). */
function FormaBarra(props: any) {
  const { x, y, width, height, payload } = props;
  if (payload.futuro) return null;
  if (!payload.valor) return <rect x={x + width * 0.2} y={y - 2} width={width * 0.6} height={2} rx={1} fill={COR.zero} />;
  const fill = payload.hoje ? COR.hoje : payload.acimaDaMeta ? COR.acima : COR.normal;
  const r = Math.min(4, width / 2);
  const h = Math.max(height, 1);
  return (
    <path d={`M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + width - r} Q${x + width},${y} ${x + width},${y + r} V${y + h} Z`}
      fill={fill} stroke={payload.hoje ? COR.hojeBorda : "none"} strokeWidth={payload.hoje ? 1.2 : 0} strokeDasharray={payload.hoje ? "3 2" : undefined} />
  );
}

export function ProducaoDiaria({ mes, metrica, onMetrica, serie, carregando, mostrarMeta, ritmoNecessario, indisponivel, className }: {
  mes: string; metrica: Metrica; onMetrica: (m: Metrica) => void; serie: SerieDiaria | null; carregando: boolean;
  mostrarMeta: boolean; ritmoNecessario: number | null; indisponivel: string | null; className?: string;
}) {
  const temGrafico = !carregando && !!serie && !indisponivel && serie.total > 0;
  const [ref, { w: largura, h: alturaCaixa }] = useTamanho<HTMLDivElement>(temGrafico);
  const [, pl] = UNIDADE[metrica];
  const metaDiaria = mostrarMeta ? serie?.metaDiaria ?? null : null;
  const ritmo = metaDiaria !== null && ritmoNecessario !== null && Math.abs(ritmoNecessario - metaDiaria) >= 0.5 ? ritmoNecessario : null;
  const dados = (serie?.pontos ?? []).map(p => ({ ...p, rotulo: String(Number(p.dia.slice(8, 10))), barra: p.valor ?? 0, etiqueta: p.valor ? p.valor : null }));
  const hoje = dados.find(d => d.hoje);
  const primeiroFuturo = dados.find(d => d.futuro);
  const maxY = Math.max(4, metaDiaria ?? 0, ritmo ?? 0, ...dados.map(d => d.barra));
  const larguraGrafico = Math.max(largura, dados.length * LARGURA_MIN_DIA + 44);
  const rolar = largura > 0 && larguraGrafico > largura;
  const altura = Math.max(220, alturaCaixa - (rolar ? 14 : 0));
  const porDia = (larguraGrafico - 44) / Math.max(1, dados.length);
  const mostrarValores = porDia >= 18;

  const estat: [string, string, string][] = serie ? [
    ["Hoje", serie.hoje === null ? "—" : fmtInt(serie.hoje), serie.hoje === null ? "fora do mês" : "parcial"],
    ["Média diária", serie.media === null ? "—" : fmtDec(serie.media), "dias encerrados"],
    ["Melhor dia", serie.melhor ? fmtInt(serie.melhor.valor) : "—", serie.melhor ? diaCurto(serie.melhor.dia) : "sem produção"],
    ["Total no mês", fmtInt(serie.total), pl],
  ] : [];

  return (
    <Secao id="sec-producao" titulo="Produção diária do mês" icone="barras" tom="marca" className={className}
      sub={<>{ROTULO_METRICA[metrica]} por dia · {nomeMes(mes)}{metaDiaria === null && metrica !== "propostas" && serie ? " · sem meta configurada para esta métrica" : ""}</>}
      corpoEstilo={{ display: "flex", flexDirection: "column" }}
      acao={<div className="seg" role="group" aria-label="Métrica do gráfico">
        {(["instalacoes", "biometria_ok", "propostas"] as Metrica[]).map(m => <button key={m} type="button" aria-pressed={metrica === m} onClick={() => onMetrica(m)}>{ROTULO_SELETOR[m]}</button>)}
      </div>}>
      {carregando || !serie ? <><div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12 }}>{[0, 1, 2, 3].map(i => <Esqueleto key={i} h={40} />)}</div><Esqueleto h={230} estilo={{ marginTop: 16 }} /></>
        : indisponivel ? <Vazio titulo="Métrica indisponível neste mês" texto={indisponivel} />
        : (
          <div className="prod-corpo">
            {serie.total === 0 ? (
              <Vazio icone="barras" titulo={serie.pontos.every(p => p.futuro) ? `${nomeMes(mes)} ainda não começou` : `Nenhuma produção registrada em ${nomeMes(mes)}`}
                texto={`O gráfico aparece quando houver ${pl} para a métrica e o filtro selecionados.`} />
            ) : <>
              <div ref={ref} className="rolagem-x" style={{ flex: 1, minHeight: 236, position: "relative", overflowY: "hidden" }}
                role="img" aria-label={`${ROTULO_METRICA[metrica]} por dia em ${nomeMes(mes)}: total ${fmtInt(serie.total)}${serie.melhor ? `, melhor dia ${diaCurto(serie.melhor.dia)} com ${fmtInt(serie.melhor.valor)}` : ""}.`}>
                {largura > 0 && (
                  <div style={{ position: "absolute", top: 0, left: 0, width: larguraGrafico, height: altura }}>
                  <BarChart width={larguraGrafico} height={altura} data={dados} margin={{ top: 22, right: 6, left: -14, bottom: 0 }} barCategoryGap="22%">
                    <CartesianGrid vertical={false} stroke="#F0F3F7" />
                    <XAxis dataKey="rotulo" tickLine={false} axisLine={{ stroke: "#E2E8F0" }} interval={0} height={30}
                      tick={(t: any) => {
                        const d = dados[t.index];
                        if (!d) return <g />;
                        return (
                          <g>
                            {d.hoje && <rect x={t.x - 12} y={t.y + 1} width={24} height={18} rx={6} fill="#003366" />}
                            <text x={t.x} y={t.y + 14} textAnchor="middle" fontSize={11.5} fontWeight={d.hoje ? 700 : 500}
                              fill={d.hoje ? "#fff" : d.futuro || !d.produtivo ? "#B4BFCD" : "#5B6B80"}>{t.payload.value}</text>
                          </g>
                        );
                      }} />
                    <YAxis allowDecimals={false} tickLine={false} axisLine={false} fontSize={11.5} stroke="#7B8AA0" width={44} domain={[0, Math.ceil(maxY * 1.15)]} />
                    {/* dias futuros: fundo levíssimo, só para separar do realizado (não compete com as barras) */}
                    {primeiroFuturo && <ReferenceArea x1={primeiroFuturo.rotulo} x2={dados[dados.length - 1].rotulo} fill={COR.futuro} fillOpacity={1} ifOverflow="extendDomain"
                      label={{ value: "a realizar", position: "insideTop", fontSize: 11, fill: "#A3B0C2" }} />}
                    {metaDiaria !== null && <ReferenceLine y={metaDiaria} stroke={COR.meta} strokeDasharray="7 4" strokeWidth={2} ifOverflow="extendDomain" />}
                    {ritmo !== null && <ReferenceLine y={ritmo} stroke={COR.ritmo} strokeDasharray="2 3" strokeWidth={1.75} ifOverflow="extendDomain" />}
                    <Tooltip cursor={{ fill: "rgba(148,163,184,0.14)", radius: 4 } as any} content={<Dica metrica={metrica} metaDiaria={metaDiaria} />} isAnimationActive={false} />
                    <Bar dataKey="barra" shape={<FormaBarra />} isAnimationActive={false} maxBarSize={30}>
                      {mostrarValores && <LabelList dataKey="etiqueta" position="top" offset={5} fontSize={11.5} fontWeight={650} fill="#172033" />}
                    </Bar>
                  </BarChart>
                  </div>
                )}
              </div>
              <ul aria-label="Legenda" style={{ listStyle: "none", margin: "10px 0 0", padding: 0, display: "flex", flexWrap: "wrap", gap: "6px 18px", fontSize: 12.5, color: "var(--texto3)" }}>
                <li style={{ display: "flex", alignItems: "center", gap: 6 }}><span style={{ width: 10, height: 10, borderRadius: 3, background: COR.normal }} />{ROTULO_SELETOR[metrica]} no dia</li>
                {metaDiaria !== null && <li style={{ display: "flex", alignItems: "center", gap: 6 }}><span style={{ width: 10, height: 10, borderRadius: 3, background: COR.acima }} />Acima da meta diária</li>}
                {hoje && <li style={{ display: "flex", alignItems: "center", gap: 6 }}><span style={{ width: 10, height: 10, borderRadius: 3, background: COR.hoje, border: `1px dashed ${COR.hojeBorda}` }} />Hoje (parcial)</li>}
                {metaDiaria !== null && <li className="num" style={{ display: "flex", alignItems: "center", gap: 6 }}><span style={{ width: 16, borderTop: `2px dashed ${COR.meta}` }} />Meta diária planejada <b style={{ color: "var(--texto2)" }}>{fmtDec(metaDiaria)}</b></li>}
                {ritmo !== null && <li className="num" style={{ display: "flex", alignItems: "center", gap: 6 }}><span style={{ width: 16, borderTop: `2px dotted ${COR.ritmo}` }} />Necessário a partir de hoje <b style={{ color: "var(--texto2)" }}>{fmtInt(ritmo)}/dia</b></li>}
                {primeiroFuturo && <li style={{ display: "flex", alignItems: "center", gap: 6 }}><span style={{ width: 10, height: 10, borderRadius: 3, background: COR.futuro, border: "1px solid #E2E8F0" }} />Dias a realizar</li>}
                <li style={{ display: "flex", alignItems: "center", gap: 6 }}><span style={{ width: 10, height: 2, borderRadius: 1, background: COR.zero }} />Sem produção</li>
              </ul>
            </>}
            <dl style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(118px, 1fr))", margin: "12px 0 0", border: "1px solid var(--linha)", borderRadius: 10 }}>
              {estat.map(([r, v, d], i) => (
                <div key={r} style={{ padding: "8px 14px", borderLeft: i ? "1px solid var(--linha)" : 0 }}>
                  <dt className="rotulo">{r}</dt>
                  <dd className="num" style={{ margin: "2px 0 0", fontSize: 21, fontWeight: 700, letterSpacing: "-0.015em", lineHeight: 1.2 }}>{v}<span style={{ fontSize: 12, color: "var(--texto3)", fontWeight: 500, marginLeft: 6, letterSpacing: 0 }}>{d}</span></dd>
                </div>
              ))}
            </dl>
          </div>
        )}
    </Secao>
  );
}
