"use client";
// ═══════════════════════════════════════════════════════════════════════
// 📅 IntervaloDatas — UM calendário para escolher início e fim (14/11/2026)
// ═══════════════════════════════════════════════════════════════════════
// Substitui os pares "De [data] / Até [data]" dos filtros.
//  • 1º toque = início, 2º toque = fim (se tocar antes do início, inverte). Tocar 2× no mesmo dia = só aquele dia.
//  • Atalhos: Hoje, Ontem, 7 dias, Este mês, Mês anterior. Botão Limpar.
//  • Valores no formato "AAAA-MM-DD" (igual aos <input type="date"> que ele substitui); "" = sem limite.
//  • O calendário abre em posição fixa (não é cortado por caixas com rolagem) e cabe no celular.
import { useEffect, useRef, useState } from "react";

type Props = {
  de: string;
  ate: string;
  onChange: (de: string, ate: string) => void;
  placeholder?: string;
  compacto?: boolean;      // botão menor (para filtros de coluna)
  larguraTotal?: boolean;  // botão ocupa a largura toda
  ariaLabel?: string;
};

const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const DIAS = ["D", "S", "T", "Q", "Q", "S", "S"];
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const paraData = (s: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ""); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };
const br = (s: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ""); return m ? `${m[3]}/${m[2]}/${m[1].slice(2)}` : ""; };

export function textoIntervalo(de: string, ate: string): string {
  if (!de && !ate) return "";
  if (de && ate && de === ate) return br(de);
  if (de && ate) return `${br(de)} – ${br(ate)}`;
  if (de) return `a partir de ${br(de)}`;
  return `até ${br(ate)}`;
}

export function IntervaloDatas({ de, ate, onChange, placeholder = "Escolher período", compacto, larguraTotal, ariaLabel }: Props) {
  const [aberto, setAberto] = useState(false);
  const [inicioTemp, setInicioTemp] = useState<string>("");   // 1º toque, esperando o 2º
  const [passando, setPassando] = useState<string>("");       // dia sob o mouse (pré-visualização)
  const [mesVisto, setMesVisto] = useState<Date>(() => { const d = paraData(de) || paraData(ate) || new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [pos, setPos] = useState<{ left: number; top: number; largura: number }>({ left: 0, top: 0, largura: 300 });
  const botaoRef = useRef<HTMLButtonElement>(null);
  const caixaRef = useRef<HTMLDivElement>(null);

  const posicionar = () => {
    const b = botaoRef.current; if (!b) return;
    const r = b.getBoundingClientRect();
    const vw = document.documentElement.clientWidth, vh = window.innerHeight;
    const largura = Math.min(300, vw - 16);
    const left = Math.max(8, Math.min(r.left, vw - largura - 8));
    const alturaEstimada = 400;
    const top = r.bottom + 6 + alturaEstimada > vh && r.top - alturaEstimada - 6 > 8 ? r.top - alturaEstimada - 6 : Math.min(r.bottom + 6, Math.max(8, vh - alturaEstimada - 8));
    setPos({ left, top, largura });
  };
  const abrir = () => {
    const d = paraData(de) || paraData(ate) || new Date();
    setMesVisto(new Date(d.getFullYear(), d.getMonth(), 1));
    setInicioTemp(""); setPassando("");
    posicionar(); setAberto(true);
  };

  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent | TouchEvent) => {
      const alvo = e.target as Node;
      if (caixaRef.current?.contains(alvo) || botaoRef.current?.contains(alvo)) return;
      setAberto(false);
    };
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setAberto(false); } };
    const repos = () => posicionar();
    document.addEventListener("mousedown", fora, true);
    document.addEventListener("touchstart", fora, true);
    document.addEventListener("keydown", tecla, true);
    window.addEventListener("resize", repos);
    window.addEventListener("scroll", repos, true);
    return () => {
      document.removeEventListener("mousedown", fora, true); document.removeEventListener("touchstart", fora, true);
      document.removeEventListener("keydown", tecla, true); window.removeEventListener("resize", repos); window.removeEventListener("scroll", repos, true);
    };
  }, [aberto]);

  const escolherDia = (dia: string) => {
    if (!inicioTemp) { setInicioTemp(dia); return; }
    const [a, b] = dia < inicioTemp ? [dia, inicioTemp] : [inicioTemp, dia];
    onChange(a, b); setInicioTemp(""); setAberto(false);
  };
  const atalho = (a: string, b: string) => { onChange(a, b); setInicioTemp(""); setAberto(false); };
  const hoje = new Date(); const hojeIso = iso(hoje);
  const ontem = new Date(hoje); ontem.setDate(hoje.getDate() - 1);
  const seteDias = new Date(hoje); seteDias.setDate(hoje.getDate() - 6);
  const iniMes = new Date(hoje.getFullYear(), hoje.getMonth(), 1);
  const iniMesAnt = new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1), fimMesAnt = new Date(hoje.getFullYear(), hoje.getMonth(), 0);

  // faixa marcada no calendário: escolha em andamento (início + dia sob o mouse) ou a já aplicada
  const [faixaA, faixaB] = inicioTemp
    ? (passando && passando !== inicioTemp ? (passando < inicioTemp ? [passando, inicioTemp] : [inicioTemp, passando]) : [inicioTemp, inicioTemp])
    : [de, ate];
  const dentro = (d: string) => !!faixaA && !!faixaB && d >= faixaA && d <= faixaB;

  const primeiro = new Date(mesVisto.getFullYear(), mesVisto.getMonth(), 1);
  const diasNoMes = new Date(mesVisto.getFullYear(), mesVisto.getMonth() + 1, 0).getDate();
  const celulas: (string | null)[] = [...Array(primeiro.getDay()).fill(null), ...Array.from({ length: diasNoMes }, (_, i) => iso(new Date(mesVisto.getFullYear(), mesVisto.getMonth(), i + 1)))];
  while (celulas.length % 7) celulas.push(null);

  const texto = textoIntervalo(de, ate);
  const ativo = !!(de || ate);
  const btnAtalho: React.CSSProperties = { border: "1px solid #e5e7eb", background: "#fff", color: "#374151", borderRadius: 999, padding: "6px 10px", fontSize: 12, fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap" };

  return (
    <>
      <button ref={botaoRef} type="button" data-intervalo-datas="1" aria-label={ariaLabel || "Escolher período"} aria-expanded={aberto}
        onClick={() => (aberto ? setAberto(false) : abrir())}
        style={{
          display: "inline-flex", alignItems: "center", gap: 6, width: larguraTotal ? "100%" : undefined, boxSizing: "border-box",
          border: `1px solid ${ativo ? "#93c5fd" : "#e5e7eb"}`, background: ativo ? "#eff6ff" : "#fff", color: ativo ? "#1d4ed8" : "#6b7280",
          borderRadius: compacto ? 7 : 10, padding: compacto ? "5px 8px" : "8px 12px", fontSize: compacto ? 11 : 13, fontWeight: ativo ? 700 : 500, cursor: "pointer", whiteSpace: "nowrap", textAlign: "left",
        }}>
        <span aria-hidden="true">📅</span>
        <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis" }}>{texto || placeholder}</span>
      </button>
      {aberto && (
        <div ref={caixaRef} role="dialog" aria-label="Calendário" data-calendario-intervalo="1" onClick={e => e.stopPropagation()}
          style={{ position: "fixed", left: pos.left, top: pos.top, width: pos.largura, boxSizing: "border-box", zIndex: 3000, background: "#fff", border: "1px solid #e5e7eb", borderRadius: 14, boxShadow: "0 16px 40px rgba(15,23,42,0.18)", padding: 12, display: "grid", gap: 10, textTransform: "none", letterSpacing: 0, fontWeight: 400 }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            <button type="button" style={btnAtalho} onClick={() => atalho(hojeIso, hojeIso)}>Hoje</button>
            <button type="button" style={btnAtalho} onClick={() => atalho(iso(ontem), iso(ontem))}>Ontem</button>
            <button type="button" style={btnAtalho} onClick={() => atalho(iso(seteDias), hojeIso)}>7 dias</button>
            <button type="button" style={btnAtalho} onClick={() => atalho(iso(iniMes), hojeIso)}>Este mês</button>
            <button type="button" style={btnAtalho} onClick={() => atalho(iso(iniMesAnt), iso(fimMesAnt))}>Mês anterior</button>
          </div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <button type="button" aria-label="Mês anterior" onClick={() => setMesVisto(new Date(mesVisto.getFullYear(), mesVisto.getMonth() - 1, 1))}
              style={{ border: "none", background: "#f3f4f6", borderRadius: 8, width: 34, height: 34, cursor: "pointer", fontSize: 16 }}>‹</button>
            <b style={{ fontSize: 14, color: "#1f2937" }}>{MESES[mesVisto.getMonth()]} {mesVisto.getFullYear()}</b>
            <button type="button" aria-label="Próximo mês" onClick={() => setMesVisto(new Date(mesVisto.getFullYear(), mesVisto.getMonth() + 1, 1))}
              style={{ border: "none", background: "#f3f4f6", borderRadius: 8, width: 34, height: 34, cursor: "pointer", fontSize: 16 }}>›</button>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 2 }} onMouseLeave={() => setPassando("")}>
            {DIAS.map((d, i) => <span key={i} style={{ textAlign: "center", fontSize: 11, fontWeight: 800, color: "#9ca3af", padding: "2px 0" }}>{d}</span>)}
            {celulas.map((d, i) => {
              if (!d) return <span key={i} />;
              const ponta = d === faixaA || d === faixaB;
              const meio = dentro(d) && !ponta;
              return (
                <button key={d} type="button" data-dia={d} onClick={() => escolherDia(d)} onMouseEnter={() => inicioTemp && setPassando(d)}
                  style={{
                    height: 36, border: d === hojeIso && !ponta ? "1px solid #93c5fd" : "1px solid transparent", borderRadius: 8, cursor: "pointer", fontSize: 13,
                    background: ponta ? "#2563eb" : meio ? "#dbeafe" : "transparent", color: ponta ? "#fff" : meio ? "#1e3a8a" : "#1f2937", fontWeight: ponta || d === hojeIso ? 800 : 500,
                  }}>{Number(d.slice(8))}</button>
              );
            })}
          </div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, borderTop: "1px solid #f1f5f9", paddingTop: 8 }}>
            <span style={{ fontSize: 11.5, color: "#6b7280" }}>
              {inicioTemp ? <>Início <b>{br(inicioTemp)}</b> · agora toque no dia final</> : texto ? <>Selecionado: <b>{texto}</b></> : "Toque no dia inicial"}
            </span>
            <button type="button" onClick={() => atalho("", "")} disabled={!ativo && !inicioTemp}
              style={{ border: "1px solid #fecaca", background: ativo || inicioTemp ? "#fef2f2" : "#f9fafb", color: ativo || inicioTemp ? "#dc2626" : "#cbd5e1", borderRadius: 8, padding: "6px 10px", fontSize: 12, fontWeight: 700, cursor: ativo || inicioTemp ? "pointer" : "default", whiteSpace: "nowrap" }}>Limpar</button>
          </div>
        </div>
      )}
    </>
  );
}
