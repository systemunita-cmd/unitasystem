"use client";
// ═══════════════════════════════════════════════════════════════════════════
// Peças visuais da Cobrança › Visão geral (tokens, cartões, dicas, esqueleto)
// Cores por variável CSS. O Grupo Unita usa SÓ tema claro (decisão de 09/12/2026).
// ═══════════════════════════════════════════════════════════════════════════
import { useEffect, useId, useRef, useState } from "react";

export const ESTILOS = `
.cbx {
  --cb-fundo: transparent; --cb-card: #ffffff; --cb-borda: #e2e8f0; --cb-borda-forte: #cbd5e1;
  --cb-texto: #0f172a; --cb-texto2: #334155; --cb-texto3: #526075; --cb-suave: #f1f5f9; --cb-suave2: #f8fafc;
  --cb-marca: #005ca9; --cb-marca-forte: #004a8c; --cb-botao: #005ca9; --cb-marca-suave: #eaf2fa; --cb-grade: #e2e8f0;
  --cb-pago: #15803d; --cb-pago-g: #16a34a; --cb-pago-s: #f0fdf4;
  --cb-aberto: #b45309; --cb-aberto-g: #f59e0b; --cb-aberto-s: #fffbeb;
  --cb-inad: #b91c1c; --cb-inad-g: #dc2626; --cb-inad-s: #fef2f2;
  --cb-azul: #0369a1; --cb-azul-g: #0ea5e9; --cb-azul-s: #f0f9ff;
  --cb-churn: #7e22ce; --cb-churn-g: #9333ea; --cb-churn-s: #faf5ff;
  --cb-fraude: #9f1239; --cb-fraude-g: #be123c; --cb-fraude-s: #fff1f2;
  --cb-sombra: 0 1px 2px rgba(15,23,42,0.04), 0 2px 10px rgba(15,23,42,0.04);
  --cb-banner: linear-gradient(120deg, #003366 0%, #005ca9 100%);
  color: var(--cb-texto); background: var(--cb-fundo);
  font-variant-numeric: tabular-nums;
}
.cbx button { font-family: inherit; }
.cbx :focus-visible { outline: 2px solid var(--cb-marca); outline-offset: 2px; border-radius: 6px; }
.cbx .cb-sr { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0; }
.cbx button.cb-linha { background: transparent; }
.cbx .cb-linha:hover { background: var(--cb-suave2); }
.cbx .cb-int { transition: box-shadow .15s, border-color .15s, transform .15s; }
.cbx .cb-int:hover { box-shadow: 0 6px 18px rgba(15,23,42,0.08); border-color: var(--cb-borda-forte) !important; transform: translateY(-1px); }
.cbx .cb-banner-btn { transition: background .15s; }
.cbx .cb-banner-btn:hover { background: rgba(255,255,255,0.22) !important; }
.cbx .cb-num { font-variant-numeric: tabular-nums; letter-spacing: -0.02em; }
.cbx .cb-esq { background: linear-gradient(90deg, var(--cb-suave) 25%, var(--cb-suave2) 50%, var(--cb-suave) 75%); background-size: 200% 100%; animation: cbEsq 1.3s ease-in-out infinite; border-radius: 10px; }
@keyframes cbEsq { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }
@media (prefers-reduced-motion: reduce) { .cbx .cb-esq { animation: none; } .cbx * { transition: none !important; } }
`;

// ─── formatação ──────────────────────────────────────────────────────────────
export const fmtNum = (n: number) => (n || 0).toLocaleString("pt-BR");
export const fmtR = (v: number) => (v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
export const fmtR2 = (v: number) => (v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 2 });
export const fmtRk = (v: number) => (Math.abs(v) >= 1e6 ? `R$ ${(v / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mi`
  : Math.abs(v) >= 1e3 ? `R$ ${(v / 1e3).toLocaleString("pt-BR", { maximumFractionDigits: 0 })} mil` : fmtR(v));
export const fmtPct = (p: number | null, casas = 0) => (p === null || !isFinite(p) ? "—" : `${(p * 100).toLocaleString("pt-BR", { maximumFractionDigits: casas, minimumFractionDigits: casas })}%`);
const MESES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
export { fmtPctPago } from "../../../../lib/cobranca_indicadores";
export const fmtMes = (ref: string) => { const m = ref.match(/^(\d{4})-(\d{2})/); return m ? `${MESES[+m[2] - 1]}/${m[1].slice(2)}` : ref; };
export const fmtData = (iso: string) => { const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : iso; };

// ─── largura de um elemento (layout e gráficos responsivos) ─────────────────
export function useLargura<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(el);
    setW(Math.round(el.getBoundingClientRect().width));
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

// ─── cartão e título de seção ────────────────────────────────────────────────
export function Cartao({ children, style, titulo, sub, acao, dica, id }: {
  children: React.ReactNode; style?: React.CSSProperties; titulo?: string; sub?: string; acao?: React.ReactNode; dica?: string; id?: string;
}) {
  return (
    <section aria-labelledby={titulo && id ? id : undefined} id={!titulo ? id : undefined}
      style={{ background: "var(--cb-card)", border: "1px solid var(--cb-borda)", borderRadius: 14, boxShadow: "var(--cb-sombra)", padding: 20, minWidth: 0, ...style }}>
      {titulo && (
        <header style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 10, marginBottom: 14, flexWrap: "wrap" }}>
          <div style={{ minWidth: 0 }}>
            <h2 id={id} style={{ fontSize: 16, fontWeight: 800, letterSpacing: -0.1, margin: 0, color: "var(--cb-texto)", display: "flex", alignItems: "center", gap: 6 }}>
              {titulo}{dica && <Dica texto={dica} />}
            </h2>
            {sub && <p style={{ fontSize: 13, color: "var(--cb-texto3)", margin: "3px 0 0" }}>{sub}</p>}
          </div>
          {acao}
        </header>
      )}
      {children}
    </section>
  );
}

// ─── ⓘ dica: abre no hover, no foco do teclado e no toque ───────────────────
export function Dica({ texto, claro }: { texto: string; claro?: boolean }) {
  const [aberta, setAberta] = useState(false);
  const id = useId();
  return (
    <span style={{ position: "relative", display: "inline-flex" }}
      onMouseEnter={() => setAberta(true)} onMouseLeave={() => setAberta(false)}>
      <button type="button" aria-label="Como é calculado" aria-describedby={aberta ? id : undefined}
        onFocus={() => setAberta(true)} onBlur={() => setAberta(false)} onClick={() => setAberta(v => !v)}
        onKeyDown={e => { if (e.key === "Escape") setAberta(false); }}
        style={{ width: 18, height: 18, borderRadius: 999, border: `1px solid ${claro ? "rgba(255,255,255,0.55)" : "var(--cb-borda-forte)"}`, background: "transparent", color: claro ? "#fff" : "var(--cb-texto3)", fontSize: 12, fontWeight: 800, cursor: "help", display: "inline-flex", alignItems: "center", justifyContent: "center", padding: 0, lineHeight: 1 }}>i</button>
      {aberta && (
        <span role="tooltip" id={id}
          style={{ position: "absolute", top: "calc(100% + 6px)", left: "50%", transform: "translateX(-50%)", zIndex: 30, width: 260, maxWidth: "70vw", background: "#0f172a", color: "#f1f5f9", fontSize: 12.5, fontWeight: 500, lineHeight: 1.5, padding: "9px 11px", borderRadius: 9, boxShadow: "0 8px 24px rgba(0,0,0,0.25)", textTransform: "none", letterSpacing: 0, whiteSpace: "normal", textAlign: "left" }}>
          {texto}
        </span>
      )}
    </span>
  );
}

// ─── selo de situação ────────────────────────────────────────────────────────
export function Selo({ cor, fundo, children, titulo }: { cor: string; fundo: string; children: React.ReactNode; titulo?: string }) {
  return <span title={titulo} style={{ display: "inline-flex", alignItems: "center", gap: 4, background: fundo, color: cor, fontSize: 11.5, fontWeight: 700, borderRadius: 999, padding: "2px 8px", whiteSpace: "nowrap" }}>{children}</span>;
}

// ─── variação em pontos percentuais (verde = melhor) ─────────────────────────
export function Variacao({ pp, melhorSeSobe, sufixo = "vs. período anterior" }: { pp: number | null; melhorSeSobe: boolean; sufixo?: string }) {
  if (pp === null || !isFinite(pp)) return null;
  const neutro = Math.abs(pp) < 0.05;
  const bom = neutro ? null : (pp > 0) === melhorSeSobe;
  const cor = bom === null ? "var(--cb-texto3)" : bom ? "var(--cb-pago)" : "var(--cb-inad)";
  const fundo = bom === null ? "var(--cb-suave)" : bom ? "var(--cb-pago-s)" : "var(--cb-inad-s)";
  const seta = neutro ? "=" : pp > 0 ? "▲" : "▼";
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 11.5, color: "var(--cb-texto3)", flexWrap: "wrap" }}>
      <span style={{ background: fundo, color: cor, fontWeight: 800, borderRadius: 999, padding: "1px 7px" }}>
        {seta} {Math.abs(pp).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} p.p.
      </span>
      {sufixo}
    </span>
  );
}

// ─── esqueleto de carregamento ───────────────────────────────────────────────
export function Esqueleto({ largura }: { largura: number }) {
  const cel = largura < 640, larga = largura >= 980;
  const bloco = (h: number, k: string) => <div key={k} className="cb-esq" style={{ height: h }} />;
  const linha = (n: number, h: number, p: string) => (
    <div style={{ display: "grid", gridTemplateColumns: `repeat(${n}, minmax(0,1fr))`, gap: 14 }}>{Array.from({ length: n }).map((_, i) => bloco(h, `${p}${i}`))}</div>
  );
  return (
    <div aria-busy="true" aria-live="polite" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <span className="cb-sr">Carregando os indicadores da cobrança…</span>
      <div style={{ display: "grid", gridTemplateColumns: larga ? "1fr 1.3fr" : "1fr", gap: 14 }}>{bloco(330, "a1")}{larga && bloco(330, "a2")}</div>
      <div style={{ display: "grid", gridTemplateColumns: larga ? "1fr 1fr" : "1fr", gap: 14 }}>{bloco(300, "b1")}{larga && bloco(300, "b2")}</div>
      {bloco(260, "c")}
      {!larga && <>{bloco(300, "a2")}{bloco(300, "b2")}</>}
    </div>
  );
}

// ─── ícones (traço, 24×24, herdam a cor do texto) ───────────────────────────
const CAMINHOS: Record<string, string> = {
  cobranca: "M3 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v1M3 7v10a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2H5a2 2 0 0 1-2-1zM16 13.5h.01",
  calendario: "M8 3v3M16 3v3M4 8h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM8 12h2M14 12h2M8 16h2",
  usuarios: "M16 20v-1.5A3.5 3.5 0 0 0 12.5 15h-5A3.5 3.5 0 0 0 4 18.5V20M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM20 20v-1.5a3.5 3.5 0 0 0-2.5-3.35M15.5 4.15a3.5 3.5 0 0 1 0 6.7",
  faturado: "M7 3h10a1 1 0 0 1 1 1v17l-3-2-3 2-3-2-3 2V4a1 1 0 0 1 1-1zM9 8h6M9 12h6M9 16h3",
  recebido: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8.5 12.5l2.5 2.5 4.5-5",
  aberto: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2",
  taxa: "M4 19l5-6 4 3 7-9M15 7h5v5",
  check: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8.5 12.5l2.5 2.5 4.5-5",
  relogio: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2",
  alerta: "M12 4l9 16H3l9-16zM12 10v4M12 17h.01",
  churn: "M15 20v-1.5A3.5 3.5 0 0 0 11.5 15h-5A3.5 3.5 0 0 0 3 18.5V20M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM16 11h6",
  escudo: "M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6l8-3zM9.5 9.5l5 5M14.5 9.5l-5 5",
  seta: "M9 6l6 6-6 6",
  upload: "M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3",
  negociacao: "M4 6h11a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H9l-4 3v-3H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zM19 9h1a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-1v2.5L16 17",
  filtro: "M4 5h16l-6 7.5V19l-4-2v-4.5L4 5z",
  camadas: "M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5M3 17.5l9 5 9-5",
  alvo: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 12h.01",
  barras: "M5 20V11M12 20V5M19 20v-7",
  trofeu: "M8 4h8v5a4 4 0 0 1-8 0V4zM8 6H5v1a3 3 0 0 0 3 3M16 6h3v1a3 3 0 0 1-3 3M12 13v4M8 20h8M10 17h4",
  sobe: "M4 17l6-6 4 4 6-7M15 8h5v5",
  desce: "M4 7l6 6 4-4 6 7M15 16h5v-5",
  atualizar: "M20 11a8 8 0 0 0-14.5-4.5L4 8M4 4v4h4M4 13a8 8 0 0 0 14.5 4.5L20 16M20 20v-4h-4",
  ajustes: "M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M8 10v4M16 16v4",
  promessa: "M9 11l3 3 8-8M20 12v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9",
};
export function Icone({ nome, tamanho = 18, espessura = 1.9 }: { nome: keyof typeof CAMINHOS | string; tamanho?: number; espessura?: number }) {
  return (
    <svg width={tamanho} height={tamanho} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={espessura} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" style={{ flexShrink: 0, display: "block" }}>
      <path d={CAMINHOS[nome] || ""} />
    </svg>
  );
}

export const botaoSec: React.CSSProperties = {
  background: "var(--cb-card)", color: "var(--cb-texto2)", border: "1px solid var(--cb-borda-forte)", borderRadius: 10,
  padding: "9px 16px", fontSize: 13.5, cursor: "pointer", fontWeight: 650, minHeight: 40,
  display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8,
};
export const botaoPri: React.CSSProperties = {
  ...botaoSec, background: "var(--cb-botao)", color: "#fff", border: "1px solid var(--cb-botao)",
};
