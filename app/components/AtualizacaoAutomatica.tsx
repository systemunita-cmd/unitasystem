"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useSoftphone } from "../hooks/useSoftphone";

// ═══════════════════════════════════════════════════════════════════════
// 🔄 ATUALIZAÇÃO AUTOMÁTICA (01/12/2026)
// Compara a versão desta página com a que está no ar. Mudou → recarrega sozinha,
// mas só com a pessoa parada e sem nada pela metade (texto digitado, janela aberta,
// ligação, ponto). Se não der, mostra o aviso e tenta de novo depois.
// ═══════════════════════════════════════════════════════════════════════
const VERSAO_DA_PAGINA = process.env.NEXT_PUBLIC_VERSAO || "local";
const VERIFICAR_MS = 3 * 60_000;
const PARADO_MS = 2 * 60_000;
const CHAVE = "unita_recarregou_para";

type Campo = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

// Campo de busca/filtro não é trabalho a perder
const ehBusca = (el: HTMLElement) =>
  (el as HTMLInputElement).type === "search" ||
  /busca|pesquis|filtr|procur/i.test(`${el.getAttribute("placeholder") || ""} ${el.getAttribute("aria-label") || ""}`);

const temConteudo = (el: HTMLElement) =>
  el.isContentEditable ? !!el.textContent?.trim()
    : ["checkbox", "radio"].includes((el as HTMLInputElement).type) ? true
      : !!String((el as Campo).value || "").trim();

// Janela (modal) cobrindo a tela: elemento fixo, com z-index de janela, do tamanho da tela
const janelaAberta = () => {
  const pontos: [number, number][] = [[0.5, 0.5], [0.5, 0.2], [0.03, 0.5]];
  for (const [fx, fy] of pontos) {
    let el = document.elementFromPoint(window.innerWidth * fx, window.innerHeight * fy) as HTMLElement | null;
    for (; el && el !== document.body; el = el.parentElement) {
      if (el.getAttribute("role") === "dialog") return true;
      const st = window.getComputedStyle(el);
      if (st.position !== "fixed" || (parseInt(st.zIndex, 10) || 0) < 40) continue;
      const r = el.getBoundingClientRect();
      if (r.width >= window.innerWidth * 0.9 && r.height >= window.innerHeight * 0.9) return true;
    }
  }
  return false;
};

export function AtualizacaoAutomatica() {
  const pathname = usePathname();
  const { chamada } = useSoftphone();
  const [nova, setNova] = useState<string | null>(null);
  const ultimaAcao = useRef(0);
  const mexidos = useRef<Set<HTMLElement>>(new Set());
  const emLigacao = useRef(false);
  const rota = useRef("");
  useEffect(() => { emLigacao.current = !!chamada && chamada.status !== "ocioso"; }, [chamada]);
  useEffect(() => { rota.current = pathname || ""; }, [pathname]);

  // Guarda a última ação da pessoa e os campos em que ela mexeu
  useEffect(() => {
    if (VERSAO_DA_PAGINA === "local") return;
    ultimaAcao.current = Date.now();
    const acao = () => { ultimaAcao.current = Date.now(); };
    const digitou = (e: Event) => {
      acao();
      const el = e.target as HTMLElement | null;
      if (el && e.isTrusted && !ehBusca(el)) mexidos.current.add(el);
    };
    const eventos = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart", "touchmove"];
    eventos.forEach(n => window.addEventListener(n, acao, { passive: true, capture: true }));
    document.addEventListener("input", digitou, true);
    document.addEventListener("change", digitou, true);
    return () => {
      eventos.forEach(n => window.removeEventListener(n, acao, { capture: true }));
      document.removeEventListener("input", digitou, true);
      document.removeEventListener("change", digitou, true);
    };
  }, []);

  // Pergunta ao site qual é a versão no ar
  useEffect(() => {
    if (VERSAO_DA_PAGINA === "local") return;
    let vivo = true;
    let ultima = 0;
    const verificar = async () => {
      if (Date.now() - ultima < 30_000) return;
      ultima = Date.now();
      try {
        const r = await fetch("/api/versao", { cache: "no-store" });
        if (!r.ok) return;
        const { versao } = await r.json();
        if (!vivo || !versao || versao === "local") return;
        setNova(versao !== VERSAO_DA_PAGINA ? versao : null);
      } catch { /* sem internet: tenta na próxima */ }
    };
    verificar();
    const t = window.setInterval(verificar, VERIFICAR_MS);
    const voltou = () => { if (document.visibilityState === "visible") verificar(); };
    document.addEventListener("visibilitychange", voltou);
    window.addEventListener("online", verificar);
    return () => {
      vivo = false;
      window.clearInterval(t);
      document.removeEventListener("visibilitychange", voltou);
      window.removeEventListener("online", verificar);
    };
  }, []);

  // Tem versão nova: recarrega assim que for seguro
  useEffect(() => {
    if (!nova) return;
    const tentar = () => {
      // já recarregou para esta versão e continuou na antiga → só o aviso (evita ficar recarregando)
      try { if (sessionStorage.getItem(CHAVE) === nova) return; } catch { return; }
      if (!navigator.onLine || emLigacao.current) return;
      if (Date.now() - ultimaAcao.current < PARADO_MS) return;
      if (rota.current.startsWith("/crm/ponto")) return;
      for (const el of Array.from(mexidos.current)) {
        if (!el.isConnected) { mexidos.current.delete(el); continue; }
        if (temConteudo(el)) return;
      }
      if (document.querySelector("video") || janelaAberta()) return;
      try { sessionStorage.setItem(CHAVE, nova); } catch { return; }
      window.location.reload();
    };
    const t = window.setInterval(tentar, 10_000);
    return () => window.clearInterval(t);
  }, [nova]);

  if (!nova) return null;
  return (
    <div role="status" data-nova-versao="1" style={{
      position: "fixed", left: 12, bottom: 12, zIndex: 3000, maxWidth: "calc(100vw - 24px)", boxSizing: "border-box",
      display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", background: "#1e3a8a", color: "white", borderRadius: 12,
      padding: "10px 14px", fontSize: 13, fontWeight: 600, boxShadow: "0 8px 24px rgba(15,23,42,0.3)",
    }}>
      <span>🔄 Há uma versão nova do sistema. Salve o que estiver fazendo.</span>
      <button type="button" onClick={() => window.location.reload()}
        style={{ background: "white", color: "#1e3a8a", border: "none", borderRadius: 8, padding: "6px 12px", fontSize: 12.5, fontWeight: 800, cursor: "pointer" }}>
        Atualizar agora
      </button>
    </div>
  );
}
