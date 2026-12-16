// ═══════════════════════════════════════════════════════════════════════════
// Design System Grupo Unita — identidade institucional azul-escuro (15/12/2026)
// ─────────────────────────────────────────────────────────────────────────
// Fonte única das cores para código TS/TSX. As mesmas cores existem como
// variáveis CSS em app/globals.css (--u-*) e como cores do Tailwind
// (bg-marca, text-acao, border-borda…). testes/tema_tokens.test.mjs garante que
// os dois lados continuam iguais e que os pares de texto passam no WCAG AA.
//
// Quando usar cada forma:
//   • CSS / <style> / Tailwind → var(--u-acao) ou classes do Tailwind.
//   • style={{…}} inline       → var(--u-acao) também funciona; use as constantes
//     daqui só quando a cor precisa ser concatenada (ex.: `${MARCA.acao}1a` para
//     transparência) ou passada a bibliotecas que não leem variáveis (Recharts).
//
// Regras de uso (resumo — detalhes em documentacao/design-review/identidade-azul):
//   • Azul conduz a identidade: navegação ativa, botões principais, links, foco,
//     cabeçalhos institucionais. Branco e neutros continuam predominantes.
//   • Verde NÃO é mais cor institucional. Só significa sucesso/positivo
//     (instalada, pago, adimplente, meta atingida, crescimento).
//   • Vermelho = erro/cancelamento/risco · âmbar = atenção/pendência ·
//     azul-céu (info) = informação/em andamento. Não trocar cor semântica por azul.
// ═══════════════════════════════════════════════════════════════════════════

/** Cores institucionais (identidade). */
export const MARCA = {
  primaria: "#003366",      // brand-primary — identidade principal
  profunda: "#00254D",      // brand-deep — cabeçalhos e contraste
  acao: "#005CA9",          // brand-action — botões, links e ações
  acaoHover: "#004A8C",     // hover/ativo dos botões de ação
  suave: "#EAF2FA",         // brand-soft — seleções e destaques
  suave2: "#DCE8F5",        // hover sobre o suave
  borda: "#C5D8EC",         // borda de elementos em azul suave
  media: "#3A7FC2",         // tom intermediário (séries secundárias de gráfico, ícones claros)
  clara: "#8FB6DE",         // tom claro (traços, barras de fundo de gráfico)
} as const;

/** Superfícies e texto (neutros predominantes). */
export const SUPERFICIE = {
  fundo: "#F6F8FB",         // surface-background
  card: "#FFFFFF",          // surface-card
  texto: "#0F172A",         // text-primary
  texto2: "#5B6B80",        // text-secondary (etapa 02: #64748B -> #5B6B80, AA sobre o fundo geral)
  borda: "#E2E8F0",         // border-default
  bordaForte: "#CBD5E1",
} as const;

/**
 * Cores semânticas. `cor` é a cor aprovada (ícones, barras, preenchimentos);
 * `texto` é o tom para TEXTO pequeno sobre branco/suave (WCAG AA ≥ 4,5:1) —
 * #0284C7 e #D97706 não alcançam 4,5:1 em texto pequeno sobre branco.
 */
export const SEMANTICA = {
  sucesso: { cor: "#15803D", texto: "#15803D", suave: "#F0FDF4", borda: "#BBF7D0" },
  info:    { cor: "#0284C7", texto: "#0369A1", suave: "#F0F9FF", borda: "#BAE6FD" },
  atencao: { cor: "#D97706", texto: "#B45309", suave: "#FFFBEB", borda: "#FDE68A" },
  erro:    { cor: "#DC2626", texto: "#B91C1C", suave: "#FEF2F2", borda: "#FECACA" },
  neutro:  { cor: "#64748B", texto: "#5B6B80", suave: "#F1F5F9", borda: "#E2E8F0" },
} as const;

/**
 * Paleta categórica para gráficos (séries sem significado de sucesso/erro).
 * Começa pelo azul institucional; tons bem distintos entre si.
 */
export const SERIES_GRAFICO = ["#005CA9", "#003366", "#3A7FC2", "#0891B2", "#7C3AED", "#64748B", "#8FB6DE"] as const;

/** Sombra/anel de foco padrão (alternativa visível ao outline nativo). */
export const FOCO_ANEL = "0 0 0 3px rgba(0, 92, 169, 0.28)";
