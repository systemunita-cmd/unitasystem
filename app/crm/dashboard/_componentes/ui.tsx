"use client";
// ═══════════════════════════════════════════════════════════════════════════
// Painel Executivo Comercial — tokens, ícones e peças base
// Tema claro (único do Grupo Unita). Identidade institucional azul-escuro (15/12/2026):
//   azul-marinho = identidade (cabeçalho, ações, destaques institucionais) — tokens --marca/--acao
// Cores com significado (não trocar por azul):
//   verde = convertido/instalado/meta atingida · azul-céu = em andamento · vermelho = perdas/crítico · âmbar = atenção/desvio
// ═══════════════════════════════════════════════════════════════════════════
import type { CSSProperties, ReactNode } from "react";

export const ESTILOS = `
.pec {
  /* identidade Grupo Unita: azul institucional (tokens globais --u-* em app/globals.css) + superfícies em camadas */
  --fundo: var(--u-fundo); --card: #FFFFFF; --borda: #E2E8F0; --borda-forte: #CBD5E1; --linha: #EDF1F6;
  --texto: #0F172A; --texto2: #334155; --texto3: #556579; --texto4: #6B7A90; --suave: #F1F5F9; --suave2: #F7F9FC;
  --th: #F4F7FB; --th-borda: #E2E8F0; --inst-col: #F3F7FC;
  --marca: var(--u-marca); --marca-esc: var(--u-marca-profunda); --acao: var(--u-acao); --acao-h: var(--u-acao-hover);
  --marca-s: var(--u-marca-suave); --marca-s2: var(--u-marca-suave2); --marca-b: var(--u-marca-borda); --marca-m: var(--u-marca-media);
  /* verde = semântico (sucesso/positivo) — não é mais identidade */
  --verde: #15803D; --verde-m: #16A34A; --verde-g: #22C55E; --verde-c: #86EFAC; --verde-s: #F0FDF4; --verde-b: #BBF7D0;
  --azul: #0284C7; --azul-t: #0369A1; --azul-g: #38BDF8; --azul-s: #F0F9FF; --azul-b: #BAE6FD;
  --vermelho: #DC2626; --vermelho-s: #FEF2F2; --vermelho-b: #FECACA;
  --ambar: #B45309; --ambar-g: #F59E0B; --ambar-s: #FFFBEB; --ambar-b: #FDE68A;
  --violeta: #7C3AED; --violeta-s: #F5F3FF; --violeta-b: #DDD6FE; --indigo: #1E40AF; --indigo-s: #EFF4FF; --ciano: #0E7490; --cinza: #94A3B8;
  --sombra: 0 1px 2px rgba(16,24,40,0.06), 0 2px 8px -2px rgba(16,24,40,0.05);
  --sombra-forte: 0 1px 2px rgba(16,24,40,0.06), 0 8px 24px -8px rgba(0,51,102,0.16);
  --raio: 12px;
  background: var(--fundo); color: var(--texto); border-radius: 18px; padding: 14px;
  font-size: 14px; line-height: 1.45;
  -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility;
}
.pec *, .pec *::before, .pec *::after { box-sizing: border-box; }
.pec button, .pec input, .pec select { font-family: inherit; }
.pec .num { font-variant-numeric: tabular-nums; }
.pec :focus-visible { outline: 2px solid var(--acao); outline-offset: 2px; border-radius: 6px; }
.pec .sr { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0; }

/* Quebras pela LARGURA DO PAINEL (container query), não da janela: com o menu do CRM
   aberto o painel perde ~470px; recolhido (padrão do layout) usa quase toda a tela. */
.pec { container-type: inline-size; container-name: pec; }
.pec .grade { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 16px; align-items: stretch; }
.pec .c8 { grid-column: span 8; } .pec .c4 { grid-column: span 4; } .pec .c6 { grid-column: span 6; } .pec .c7 { grid-column: span 7; } .pec .c5 { grid-column: span 5; } .pec .c12 { grid-column: span 12; }
.pec .alinha-topo { align-self: start; }
/* equipes + ranking: lado a lado só quando a tabela de equipes cabe inteira; senão, ambos em largura total */
.pec .c-eq { grid-column: span 8; } .pec .c-rk { grid-column: span 4; }
@container pec (max-width: 1499px) {
  .pec .c-eq, .pec .c-rk { grid-column: span 12; }
  .pec .c-rk .rk-lista { grid-template-columns: repeat(2, minmax(0, 1fr)); grid-auto-flow: column; grid-template-rows: repeat(var(--rk-linhas, 5), auto); column-gap: 40px; }
}

/* topo: linha 1 = meta (larga) + pontos de atenção (mesma altura); linha 2 = 6 indicadores em toda a largura */
.pec .heroi { grid-column: span 12; display: grid; gap: 14px;
  grid-template-columns: minmax(0, 1fr) clamp(340px, 29%, 440px);
  grid-template-areas: "meta alertas" "kpis kpis"; }
.pec .a-meta { grid-area: meta; } .pec .a-alertas { grid-area: alertas; } .pec .a-kpis { grid-area: kpis; }
.pec .kpis { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 16px; }
/* rótulos que quebram em 2 linhas não podem desalinhar os números entre os cartões */
.pec .kpi-rot { padding-right: 40px; min-height: 30px; display: flex; align-items: center; }
.pec .kpi-rot-txt { font-size: 13px; font-weight: 650; color: var(--texto2); line-height: 1.3; }
@container pec (max-width: 1599px) { .pec .kpi-rot-txt { font-size: 12.5px; } .pec .kpi-rot { min-height: 33px; align-items: flex-start; } }
/* meta: [realizado + barra | leitura] em cima; três grupos de indicadores numa linha embaixo */
.pec .meta-corpo { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); column-gap: 24px; }
.pec .meta-lado { display: flex; min-width: 0; }
.pec .meta-ind { grid-column: 1 / -1; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); }
.pec .meta-ind .mg { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-content: start; gap: 8px 14px; min-width: 0; }
.pec .mg-tit { grid-column: 1 / -1; margin: 0; font-size: 11.5px; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; color: var(--texto4); }
.pec .ind-de { font-size: 15px; color: var(--texto4); font-weight: 500; letter-spacing: 0; }
.pec .meta-leitura { flex: 1; display: flex; flex-direction: column; gap: 6px; margin: 0; padding: 12px 16px; border: 1px solid; border-radius: 10px; font-size: 14px; line-height: 1.5; color: var(--texto); font-weight: 500; }
.pec .meta-leitura-tit { display: inline-flex; align-items: center; gap: 6px; font-size: 11.5px; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; color: var(--texto3); }
.pec .meta-leitura-sit { text-transform: none; letter-spacing: 0; font-size: 12.5px; font-weight: 650; }
.pec .meta-leitura-nota { margin-top: auto; font-size: 12px; font-weight: 400; color: var(--texto3); }
.pec .rk-lista { display: grid; }
.pec .cart-lista { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 24px; }
.pec .prod-corpo { display: flex; flex-direction: column; flex: 1; min-height: 0; }

@container pec (max-width: 1239px) {
  .pec .heroi { grid-template-columns: minmax(0, 1fr); grid-template-areas: "meta" "alertas" "kpis"; }
  .pec .c8, .pec .c4, .pec .c7, .pec .c5, .pec .c6 { grid-column: span 12; }
  .pec .alertas-lista { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(260px, 100%), 1fr)); gap: 10px; }
  .pec .cart-lista { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .pec .rk-lista { grid-template-columns: repeat(2, minmax(0, 1fr)); grid-auto-flow: column; grid-template-rows: repeat(var(--rk-linhas, 5), auto); column-gap: 32px; }
}
@container pec (max-width: 999px) {
  .pec .kpis { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .pec .meta-ind .mg { grid-template-columns: minmax(0, 1fr); }
}
@container pec (max-width: 899px) {
  .pec .rk-lista, .pec .c-rk .rk-lista { grid-template-columns: minmax(0, 1fr); grid-auto-flow: row; grid-template-rows: none; }
  .pec .cart-lista { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@container pec (max-width: 759px) {
  .pec .meta-corpo { grid-template-columns: minmax(0, 1fr); }
  .pec .meta-lado { margin-top: 14px; }
}
@container pec (max-width: 599px) {
  .pec .grade, .pec .heroi { gap: 12px; }
  .pec .kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
  .pec .meta-ind { grid-template-columns: minmax(0, 1fr); gap: 14px; }
  .pec .meta-ind .mg { grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 12px; }
  .pec .cart-lista { grid-template-columns: minmax(0, 1fr); }
  .pec .so-largo { display: none !important; }
}

.pec .card { background: var(--card); border: 1px solid var(--borda); border-radius: var(--raio); box-shadow: var(--sombra); min-width: 0; }
.pec .btn { display: inline-flex; align-items: center; justify-content: center; gap: 7px; height: 36px; padding: 0 14px; border-radius: 8px; border: 1px solid var(--borda); background: #fff; color: var(--texto2); font-size: 13.5px; font-weight: 600; cursor: pointer; white-space: nowrap; transition: background .12s, border-color .12s; }
.pec .btn:hover { background: var(--suave2); border-color: var(--borda-forte); }
.pec .btn:disabled { opacity: .55; cursor: not-allowed; }
.pec .btn-pri { background: var(--acao); border-color: var(--acao); color: #fff; }
.pec .btn-pri:hover { background: var(--acao-h); border-color: var(--acao-h); }
.pec .btn-pri:active { background: var(--marca); border-color: var(--marca); }
.pec .btn-ico { width: 36px; padding: 0; }
.pec .btn-link { all: unset; cursor: pointer; color: var(--acao); font-size: 13px; font-weight: 600; display: inline-flex; align-items: center; gap: 4px; }
.pec .btn-link:hover { text-decoration: underline; }
.pec .seg { display: inline-flex; flex-wrap: wrap; max-width: 100%; padding: 3px; gap: 2px; background: var(--suave); border: 1px solid var(--borda); border-radius: 9px; }
.pec .seg button { height: 30px; padding: 0 9px; border: 0; border-radius: 6px; background: transparent; color: var(--texto3); font-size: 13px; font-weight: 600; cursor: pointer; white-space: nowrap; }
.pec .seg button:hover { color: var(--texto); }
.pec .seg button[aria-pressed="true"] { background: #fff; color: var(--marca); box-shadow: 0 1px 2px rgba(16,24,40,.10), 0 0 0 1px var(--borda); }
.pec .sel { height: 36px; border: 1px solid var(--borda); border-radius: 8px; background-color: #fff; padding: 0 30px 0 12px; font-size: 13.5px; font-weight: 600; color: var(--texto2); max-width: 176px; }
.pec .sel:disabled { background-color: var(--suave2); color: var(--texto3); }
.pec .rotulo { font-size: 12.5px; font-weight: 500; color: var(--texto3); }

.pec .tab { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 13.5px; }
.pec .tab th { background: var(--th); color: #475569; font-size: 12px; font-weight: 650; letter-spacing: .01em; text-align: right; padding: 11px 9px; border-top: 1px solid var(--th-borda); border-bottom: 1px solid var(--th-borda); white-space: nowrap; }
.pec .tab th:first-child, .pec .tab td:first-child { text-align: left; padding-left: 20px; }
.pec .tab th:last-child, .pec .tab td:last-child { padding-right: 20px; }
.pec .tab td { padding: 12px 9px; border-bottom: 1px solid var(--linha); text-align: right; color: var(--texto); font-variant-numeric: tabular-nums; vertical-align: middle; }
.pec .tab tbody tr:last-child td { border-bottom: 0; }
.pec .tab tbody tr:hover td { background: #F7FAFD; }
.pec .tab .zero { color: var(--texto4); }
.pec .tab .col-destaque { background: var(--inst-col); }
.pec .tab tbody tr:hover td.col-destaque { background: #E9F1FA; }
.pec .tab th.col-destaque { background: #E6EFF9; color: var(--marca); }
.pec .tab th button { all: unset; cursor: pointer; display: inline-flex; align-items: center; gap: 4px; }
.pec .tab th button:focus-visible { outline: 2px solid var(--acao); outline-offset: 2px; border-radius: 4px; }
.pec .tab .grupo-th th { background: #fff; font-size: 11.5px; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; color: var(--texto4); padding-top: 4px; padding-bottom: 8px; border-top: 0; border-bottom: 0; }
/* Top 10: posição e nome fixos ao rolar a tabela na horizontal */
.pec .tab-fixa .f1 { position: sticky; left: 0; z-index: 2; width: 56px; min-width: 56px; max-width: 56px; }
.pec .tab-fixa .f2 { position: sticky; left: 56px; z-index: 2; box-shadow: inset -1px 0 0 var(--linha); }
.pec .tab-fixa td.f1, .pec .tab-fixa td.f2 { background: #fff; }
.pec .tab-fixa th.f1, .pec .tab-fixa th.f2 { background: var(--th); }
.pec .tab-fixa .grupo-th th.f1, .pec .tab-fixa .grupo-th th.f2 { background: #fff; }
.pec .tab-fixa tbody tr:hover td.f1, .pec .tab-fixa tbody tr:hover td.f2 { background: #F7FAFD; }
.pec .tab-fixa th.f1, .pec .tab-fixa th.f2 { z-index: 3; }
.pec .rolagem-x { overflow-x: auto; -webkit-overflow-scrolling: touch; }

.pec .esq { background: linear-gradient(90deg, #EEF2F6 25%, #F6F8FA 50%, #EEF2F6 75%); background-size: 200% 100%; animation: pecEsq 1.4s ease-in-out infinite; border-radius: 8px; }
@keyframes pecEsq { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }
@media (prefers-reduced-motion: reduce) { .pec .esq { animation: none; } .pec * { transition: none !important; } }
@media (max-width: 767px) { .pec { padding: 8px; border-radius: 12px; } }

/* ─── cabeçalho institucional (azul-marinho + marca oficial) ─── */
.pec .topo { position: relative; overflow: hidden; border-radius: 14px 14px 0 0; background: var(--marca); color: #fff;
  padding: 12px 24px; display: flex; align-items: center; justify-content: space-between; gap: 12px 24px; flex-wrap: wrap; }
.pec .topo::before { content: ""; position: absolute; inset: 0; pointer-events: none;
  background: radial-gradient(120% 140% at 100% 0%, rgba(58,127,194,.30) 0%, rgba(58,127,194,0) 55%), linear-gradient(90deg, var(--marca-esc), var(--marca) 45%); }
.pec .topo-arte { position: absolute; right: -40px; top: -60px; width: 520px; height: 260px; pointer-events: none; opacity: .55; }
.pec .topo > :not(.topo-arte) { position: relative; }
.pec .topo-marca { display: flex; align-items: center; gap: 18px; min-width: 0; }
.pec .topo-logo { height: 42px; width: auto; display: block; flex-shrink: 0; }
.pec .topo-sep { width: 1px; align-self: stretch; background: rgba(255,255,255,.22); }
.pec .topo h1 { margin: 0; font-size: clamp(24px, 2.6cqi, 30px); font-weight: 700; letter-spacing: -0.02em; line-height: 1.15; color: #fff; }
.pec .topo-sub { margin: 3px 0 0; font-size: 13.5px; color: rgba(234,242,250,.86); }
.pec .topo-info { display: flex; align-items: center; gap: 10px; font-size: 12.5px; color: rgba(234,242,250,.88); }
.pec .topo-info .btn { background: rgba(255,255,255,.08); border-color: rgba(255,255,255,.28); color: #fff; }
.pec .topo-info .btn:hover { background: rgba(255,255,255,.16); border-color: rgba(255,255,255,.4); }
.pec .filtros { background: #fff; border: 1px solid var(--borda); border-top: 0; border-radius: 0 0 14px 14px; box-shadow: var(--sombra);
  padding: 9px 24px; display: flex; align-items: center; gap: 10px 12px; flex-wrap: wrap; }
.pec .filtros-rot { font-size: 11.5px; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; color: var(--texto4); margin-right: 2px; }
@container pec (max-width: 599px) {
  .pec .topo { padding: 14px 16px; } .pec .filtros { padding: 10px 12px; }
  .pec .topo-logo { height: 34px; } .pec .topo-sep, .pec .topo-sub { display: none; }
  .pec .topo-info { width: 100%; justify-content: space-between; border-top: 1px solid rgba(255,255,255,.14); padding-top: 10px; }
  .pec .topo-info > span { text-align: left !important; }
  .pec .filtros .sel { flex: 1 1 100%; width: 100%; }
  .pec .filtros .seg { flex: 1 1 100%; overflow-x: auto; flex-wrap: nowrap; }
  .pec .filtros .seg button { flex: 1 0 auto; }
}

/* ─── cabeçalho das seções ─── */
.pec .sec-cab { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px 16px; padding: 14px 20px 13px; flex-wrap: wrap; border-bottom: 1px solid var(--linha); }
.pec .sec-ico { width: 32px; height: 32px; border-radius: 9px; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
.pec .sec-corpo { padding: 16px 20px 18px; flex: 1; min-width: 0; }
.pec .card-meta { border-color: var(--marca-b); box-shadow: var(--sombra-forte); }
.pec .card-meta .sec-cab { background: linear-gradient(180deg, #F2F7FC, #fff); border-radius: var(--raio) var(--raio) 0 0; }
.pec .card-meta::before { content: ""; display: block; height: 4px; background: linear-gradient(90deg, var(--marca), var(--acao)); border-radius: var(--raio) var(--raio) 0 0; margin: -1px -1px 0; }

/* ─── indicadores principais ─── */
.pec .kpi { position: relative; padding: 13px 16px 11px; display: flex; flex-direction: column; min-width: 0; overflow: hidden; }
.pec .kpi::before { content: ""; position: absolute; left: 0; top: 0; right: 0; height: 3px; background: var(--kpi-cor, var(--borda)); }
.pec .kpi-ico { position: absolute; top: 13px; right: 13px; width: 30px; height: 30px; border-radius: 8px; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; background: var(--kpi-fundo, var(--suave)); color: var(--kpi-cor, var(--texto3)); }

/* ─── grupos da meta ─── */
.pec .meta-ind .mg { border-radius: 10px; padding: 10px 14px 11px; border: 1px solid transparent; }
.pec .meta-ind { gap: 12px; border-top: 0; padding-top: 0; margin-top: 14px; }
.pec .card-meta .sec-corpo { padding-top: 14px; padding-bottom: 16px; display: flex; flex-direction: column; }
.pec .card-meta .meta-corpo { flex: 1; grid-template-rows: auto 1fr; }
.pec .card-meta .meta-ind { align-items: stretch; }
.pec .card-meta .meta-ind .mg { align-content: center; }
.pec .card-meta .sec-cab { padding-top: 12px; padding-bottom: 11px; }
.pec .meta-ind .mg:first-child, .pec .meta-ind .mg:last-child { padding: 10px 14px 11px; border-left: 1px solid transparent; }
.pec .mg-falta { background: #F6F8FA; border-color: var(--linha) !important; }
.pec .mg-ritmo { background: var(--azul-s); border-color: #DCEFFB !important; }
.pec .mg-fecho { background: var(--marca-s); border-color: var(--marca-b) !important; }
.pec .saiba { font-size: 12.5px; color: var(--texto3); line-height: 1.5; }
.pec .saiba > summary { list-style: none; display: inline-flex; align-items: center; gap: 6px; min-height: 28px; padding: 2px 8px 2px 4px; margin-left: -4px; border-radius: 6px; cursor: pointer; color: var(--texto2); font-weight: 600; }
.pec .saiba > summary::-webkit-details-marker { display: none; }
.pec .saiba > summary:hover { background: var(--suave2); }
.pec .saiba > summary:focus-visible { outline: 2px solid var(--acao); outline-offset: 1px; }
.pec .saiba-seta { font-size: 15px; line-height: 1; transition: transform .15s; color: var(--texto4); }
.pec .saiba[open] .saiba-seta { transform: rotate(90deg); }
.pec .saiba-corpo { margin: 4px 0 0; padding: 10px 12px; background: var(--suave2); border: 1px solid var(--linha); border-radius: 8px; }
.pec .saiba-corpo p { margin: 0; } .pec .saiba-corpo p + p { margin-top: 6px; }
/* indicador do tipo da meta */
.pec .kpi-foco { border-color: color-mix(in srgb, var(--kpi-cor) 45%, var(--borda)); background: linear-gradient(180deg, var(--kpi-fundo), #fff 70%); box-shadow: 0 0 0 1px color-mix(in srgb, var(--kpi-cor) 30%, transparent), var(--sombra); }
.pec .kpi-foco::before { height: 4px; }
.pec .kpi-tag { display: inline-flex; align-items: center; height: 20px; padding: 0 7px; margin-left: 6px; border-radius: 999px; font-size: 11px; font-weight: 700; letter-spacing: .02em; background: var(--kpi-cor); color: #fff; vertical-align: 1px; white-space: nowrap; }
/* cabeçalhos das seções: tom institucional muito suave */
.pec .sec-cab { background: linear-gradient(180deg, #F7F9FC, #FCFDFE); border-radius: var(--raio) var(--raio) 0 0; }
.pec { padding-top: 0 !important; }
.pec .meta-pct { display: block; font-size: 40px; font-weight: 800; letter-spacing: -0.03em; }
.pec .meta-barra > div[role="img"] { box-shadow: inset 0 1px 2px rgba(15,30,50,.08); }
.pec .meta-sem { flex: 1; display: grid; grid-template-columns: auto minmax(0, 1fr); column-gap: 12px; row-gap: 4px; align-content: center; padding: 14px 16px; border: 1px dashed var(--marca-b); border-radius: 12px; background: linear-gradient(135deg, #F2F7FC, #FAFCFE 70%); }
.pec .meta-sem-ico { width: 36px; height: 36px; border-radius: 10px; display: inline-flex; align-items: center; justify-content: center; background: #fff; color: var(--acao); border: 1px solid var(--marca-b); }
.pec .meta-sem-tit { grid-column: 2; margin: 0; font-size: 15px; font-weight: 700; color: var(--texto); }
.pec .meta-sem > .btn { grid-column: 2; justify-self: start; }
/* sem meta: realizado em cima, faixa "sem meta" na largura toda (botão à direita), grupos embaixo — sem coluna vazia */
.pec .card-meta .meta-corpo.sem-meta { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto auto 1fr; }
.pec .meta-corpo.sem-meta .meta-lado { margin-top: 14px; }
.pec .meta-corpo.sem-meta .meta-sem { grid-template-columns: auto minmax(0, 1fr) auto; }
.pec .meta-corpo.sem-meta .meta-sem > .btn { grid-column: 3; grid-row: 1 / span 2; align-self: center; }
.pec .meta-corpo.sem-meta .meta-sem-ico { grid-row: 1 / span 2; align-self: center; }
@container pec (max-width: 759px) { .pec .meta-corpo.sem-meta .meta-sem { grid-template-columns: auto minmax(0, 1fr); } .pec .meta-corpo.sem-meta .meta-sem > .btn { grid-column: 2; grid-row: auto; } }
.pec .meta-sem-ico { grid-row: 1 / span 3; align-self: start; }
.pec .meta-sem-txt { grid-column: 2; margin: 0; font-size: 13.5px; line-height: 1.5; color: var(--texto2); }
.pec .mg-ritmo .mg-tit { color: var(--azul-t); } .pec .mg-fecho .mg-tit { color: var(--marca); }
`;

// ─── ícones (traço 1.75, 24×24) ─────────────────────────────────────────────
const PATHS: Record<string, ReactNode> = {
  alvo: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1.2" /></>,
  alerta: <><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" /><path d="M12 9v4" /><path d="M12 17h.01" /></>,
  sobe: <><path d="m22 7-8.5 8.5-5-5L2 17" /><path d="M16 7h6v6" /></>,
  desce: <><path d="m22 17-8.5-8.5-5 5L2 7" /><path d="M16 17h6v-6" /></>,
  relogio: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  doc: <><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z" /><path d="M14 3v5h5" /><path d="M9 13h6M9 17h4" /></>,
  ok: <><circle cx="12" cy="12" r="9" /><path d="m8.5 12.5 2.5 2.5 4.5-5" /></>,
  digital: <><path d="M12 11v3a7 7 0 0 1-1 3.5" /><path d="M8.5 7.5A5 5 0 0 1 17 11v2" /><path d="M7 11v1a9 9 0 0 0 .8 3.7" /><path d="M16.5 16.5A12 12 0 0 1 15.4 20" /><path d="M4.5 8.5A9 9 0 0 1 20.5 11" /></>,
  xcirc: <><circle cx="12" cy="12" r="9" /><path d="m15 9-6 6M9 9l6 6" /></>,
  pessoas: <><path d="M16 20v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 18.5V20" /><circle cx="10" cy="8" r="3.5" /><path d="M20 20v-1.5a3.5 3.5 0 0 0-2.5-3.35" /><path d="M15.5 4.6a3.5 3.5 0 0 1 0 6.8" /></>,
  atualizar: <><path d="M20 11a8 8 0 0 0-14.3-4.9L4 8" /><path d="M4 4v4h4" /><path d="M4 13a8 8 0 0 0 14.3 4.9L20 16" /><path d="M20 20v-4h-4" /></>,
  esq: <path d="m15 18-6-6 6-6" />,
  dir: <path d="m9 18 6-6-6-6" />,
  calendario: <><rect x="3.5" y="5" width="17" height="15.5" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>,
  lapis: <><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16Z" /><path d="m13.5 6.5 4 4" /></>,
  cadeado: <><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></>,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5" /><path d="M12 8h.01" /></>,
  barras: <><path d="M4 20V10M10 20V4M16 20v-7M21 20H3" /></>,
  camadas: <><path d="m12 3 9 5-9 5-9-5Z" /><path d="m3 13 9 5 9-5" /></>,
  ranking: <><path d="M4 6h10M4 12h14M4 18h7" /></>,
  fechar: <path d="M18 6 6 18M6 6l12 12" />,
  lixo: <><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" /></>,
  seta_ord: <path d="m8 9 4-4 4 4M8 15l4 4 4-4" />,
  pin: <><path d="M12 21s-6-5.3-6-10a6 6 0 0 1 12 0c0 4.7-6 10-6 10Z" /><circle cx="12" cy="11" r="2" /></>,
  ampulheta: <><path d="M6 3h12M6 21h12M7 3v3a5 5 0 0 0 10 0V3M7 21v-3a5 5 0 0 1 10 0v3" /></>,
  simular: <><path d="M4 19h16" /><path d="M6 15l4-4 3 3 5-6" /><circle cx="18" cy="8" r="1.4" /></>,
  usuario: <><circle cx="12" cy="8" r="3.5" /><path d="M5 20a7 7 0 0 1 14 0" /></>,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  menos: <path d="M6 12h12" />,
  tabela: <><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><path d="M3.5 9.5h17M3.5 14.5h17M9.5 9.5v10" /></>,
};
export function Icone({ nome, tam = 18, cor = "currentColor", estilo, titulo }: { nome: keyof typeof PATHS | string; tam?: number; cor?: string; estilo?: CSSProperties; titulo?: string }) {
  return (
    <svg width={tam} height={tam} viewBox="0 0 24 24" fill="none" stroke={cor} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round"
      aria-hidden={titulo ? undefined : true} role={titulo ? "img" : undefined} style={{ flexShrink: 0, ...estilo }}>
      {titulo && <title>{titulo}</title>}
      {PATHS[nome]}
    </svg>
  );
}

// ─── cartão de seção ────────────────────────────────────────────────────────
export type TomSecao = "verde" | "azul" | "ambar" | "roxo" | "neutro" | "institucional" | "marca";
const TOM_SECAO: Record<TomSecao, [string, string]> = {
  verde: ["var(--verde)", "var(--verde-s)"], azul: ["#0369A1", "var(--azul-s)"], ambar: ["var(--ambar)", "var(--ambar-s)"],
  roxo: ["var(--violeta)", "var(--violeta-s)"], neutro: ["var(--texto2)", "#EEF2F5"], institucional: ["#fff", "var(--marca)"],
  marca: ["var(--acao)", "var(--marca-s)"],
};
/** Cartão de seção: cabeçalho (ícone em selo colorido + título 18 px) separado do conteúdo por uma linha. */
export function Secao({ id, titulo, icone, sub, acao, children, className, estilo, corpoEstilo, tom = "neutro" }: {
  id: string; titulo: ReactNode; icone?: string; sub?: ReactNode; acao?: ReactNode; children: ReactNode;
  className?: string; estilo?: CSSProperties; corpoEstilo?: CSSProperties; tom?: TomSecao;
}) {
  const [cor, fundo] = TOM_SECAO[tom];
  return (
    <section aria-labelledby={id} className={`card ${className ?? ""}`} style={{ display: "flex", flexDirection: "column", ...estilo }}>
      <header className="sec-cab">
        <div style={{ display: "flex", gap: 12, minWidth: 0, alignItems: "flex-start", flex: "1 1 260px" }}>
          {icone && <span className="sec-ico" style={{ background: fundo, color: cor }}><Icone nome={icone} tam={17} /></span>}
          <div style={{ minWidth: 0 }}>
            <h2 id={id} style={{ margin: 0, fontSize: 18, fontWeight: 700, color: "var(--texto)", letterSpacing: "-0.015em", lineHeight: 1.3 }}>{titulo}</h2>
            {sub && <p style={{ margin: "2px 0 0", fontSize: 13, color: "var(--texto3)", lineHeight: 1.45 }}>{sub}</p>}
          </div>
        </div>
        {acao && <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>{acao}</div>}
      </header>
      <div className="sec-corpo" style={corpoEstilo}>{children}</div>
    </section>
  );
}

export function Esqueleto({ h = 16, w = "100%", estilo }: { h?: number; w?: number | string; estilo?: CSSProperties }) {
  return <div className="esq" aria-hidden="true" style={{ height: h, width: w, ...estilo }} />;
}

/** Estado vazio compacto (não ocupa área grande). */
/** Explicação técnica recolhida: <details> nativo — abre com clique, toque, Enter ou Espaço; lido por leitores de tela. */
export function Saiba({ rotulo, children, estilo }: { rotulo: ReactNode; children: ReactNode; estilo?: CSSProperties }) {
  return (
    <details className="saiba" style={estilo}>
      <summary><Icone nome="info" tam={14} /><span>{rotulo}</span><span className="saiba-seta" aria-hidden="true">›</span></summary>
      <div className="saiba-corpo">{children}</div>
    </details>
  );
}

export function Vazio({ icone = "info", titulo, texto, acao }: { icone?: string; titulo: string; texto?: ReactNode; acao?: ReactNode }) {
  return (
    <div role="status" style={{ display: "flex", gap: 12, alignItems: "flex-start", padding: "12px 14px", background: "var(--suave2)", border: "1px solid var(--linha)", borderRadius: 10 }}>
      <span style={{ color: "var(--texto3)", marginTop: 1 }}><Icone nome={icone} tam={18} /></span>
      <div style={{ minWidth: 0 }}>
        <p style={{ margin: 0, fontSize: 13.5, fontWeight: 600, color: "var(--texto2)" }}>{titulo}</p>
        {texto && <p style={{ margin: "2px 0 0", fontSize: 13, color: "var(--texto3)" }}>{texto}</p>}
        {acao && <div style={{ marginTop: 10 }}>{acao}</div>}
      </div>
    </div>
  );
}

/** Selo de situação: ícone + texto (não depende só da cor). */
export function Selo({ tom, icone, children }: { tom: "verde" | "azul" | "vermelho" | "ambar" | "neutro"; icone?: string; children: ReactNode }) {
  const c = { verde: ["var(--verde)", "var(--verde-s)", "var(--verde-b)"], azul: ["var(--azul-t)", "var(--azul-s)", "#BAE6FD"], vermelho: ["var(--vermelho)", "var(--vermelho-s)", "var(--vermelho-b)"], ambar: ["var(--ambar)", "var(--ambar-s)", "var(--ambar-b)"], neutro: ["var(--texto2)", "var(--suave)", "var(--borda)"] }[tom];
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, height: 26, padding: "0 10px", borderRadius: 999, background: c[1], color: c[0], border: `1px solid ${c[2]}`, fontSize: 12.5, fontWeight: 600, whiteSpace: "nowrap" }}>
      {icone && <Icone nome={icone} tam={14} />}{children}
    </span>
  );
}

export function Barra({ pct, cor = "var(--acao)", altura = 8, fundo = "var(--suave)", rotulo }: { pct: number; cor?: string; altura?: number; fundo?: string; rotulo?: string }) {
  const w = Math.max(0, Math.min(100, pct));
  return (
    <div role={rotulo ? "img" : undefined} aria-label={rotulo} style={{ height: altura, background: fundo, borderRadius: 999, overflow: "hidden", width: "100%" }}>
      <div style={{ width: `${w}%`, height: "100%", background: cor, borderRadius: 999, transition: "width .5s ease" }} />
    </div>
  );
}

export const TOM_GRUPO: Record<string, string> = {
  INSTALADA: "#15803D", AGUARDANDO_INST: "#0284C7", BIOMETRIA: "#7C3AED", AUDITORIA: "#0E7490", PENDENTE: "#D97706",
  A_CANCELAR: "#EA580C", CANCELADA: "#DC2626", CHURN: "#9F1239", OUTROS: "#94A3B8", EXCLUIDA: "#94A3B8",
};
