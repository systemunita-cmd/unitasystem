// Testes do Design System (identidade azul — 15/12/2026).
// Rodar:  node --test testes/*.test.mjs
//  1) app/globals.css (--u-*) e app/lib/tema.ts têm as MESMAS cores (fonte única, dois formatos).
//  2) Os pares de texto/fundo usados no sistema passam no WCAG AA (4,5:1 texto normal; 3:1 texto grande/ícones).
//  3) Não voltou cor institucional antiga para os arquivos estruturais (menu, painel).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MARCA, SUPERFICIE, SEMANTICA } from "../app/lib/tema.ts";

const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
const varCss = (nome) => {
  const m = css.match(new RegExp(`--${nome}:\\s*(#[0-9A-Fa-f]{6})`));
  assert.ok(m, `variável --${nome} não encontrada em globals.css`);
  return m[1].toUpperCase();
};

const lum = (hex) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
export const contraste = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test("globals.css e tema.ts: cores institucionais iguais", () => {
  const pares = { "u-marca": MARCA.primaria, "u-marca-profunda": MARCA.profunda, "u-acao": MARCA.acao, "u-acao-hover": MARCA.acaoHover,
    "u-marca-suave": MARCA.suave, "u-marca-suave2": MARCA.suave2, "u-marca-borda": MARCA.borda, "u-marca-media": MARCA.media, "u-marca-clara": MARCA.clara };
  for (const [v, ts] of Object.entries(pares)) assert.equal(varCss(v), ts.toUpperCase(), v);
});

test("globals.css e tema.ts: superfícies, texto e semânticas iguais", () => {
  const pares = { "u-fundo": SUPERFICIE.fundo, "u-card": SUPERFICIE.card, "u-texto": SUPERFICIE.texto, "u-texto2": SUPERFICIE.texto2,
    "u-borda-padrao": SUPERFICIE.borda, "u-borda-forte": SUPERFICIE.bordaForte };
  for (const [nome, s] of Object.entries(SEMANTICA)) {
    pares[`u-${nome}`] = s.cor; pares[`u-${nome}-texto`] = s.texto; pares[`u-${nome}-suave`] = s.suave; pares[`u-${nome}-borda`] = s.borda;
  }
  for (const [v, ts] of Object.entries(pares)) assert.equal(varCss(v), ts.toUpperCase(), v);
});

test("paleta aprovada: valores exatos", () => {
  assert.equal(MARCA.primaria, "#003366"); assert.equal(MARCA.profunda, "#00254D"); assert.equal(MARCA.acao, "#005CA9");
  assert.equal(MARCA.suave, "#EAF2FA"); assert.equal(SUPERFICIE.fundo, "#F6F8FB"); assert.equal(SUPERFICIE.card, "#FFFFFF");
  assert.equal(SUPERFICIE.texto, "#0F172A"); assert.equal(SUPERFICIE.texto2, "#5B6B80"); assert.equal(SUPERFICIE.borda, "#E2E8F0");
  assert.equal(SEMANTICA.sucesso.cor, "#15803D"); assert.equal(SEMANTICA.info.cor, "#0284C7"); assert.equal(SEMANTICA.atencao.cor, "#D97706");
  assert.equal(SEMANTICA.erro.cor, "#DC2626"); assert.equal(SEMANTICA.neutro.cor, "#64748B");
  // tons de TEXTO aprovados na etapa 02 (as cores originais seguem nos elementos gráficos)
  assert.equal(SEMANTICA.info.texto, "#0369A1"); assert.equal(SEMANTICA.atencao.texto, "#B45309");
});

test("WCAG AA: texto normal (≥ 4,5:1)", () => {
  const AA = [
    ["texto principal / fundo", SUPERFICIE.texto, SUPERFICIE.fundo],
    ["texto secundário / branco", SUPERFICIE.texto2, SUPERFICIE.card],
    ["texto secundário / fundo geral", SUPERFICIE.texto2, SUPERFICIE.fundo],
    ["texto secundário / azul suave", SUPERFICIE.texto2, MARCA.suave],
    ["branco / botão de ação", "#FFFFFF", MARCA.acao],
    ["branco / ação hover", "#FFFFFF", MARCA.acaoHover],
    ["branco / cabeçalho institucional", "#FFFFFF", MARCA.primaria],
    ["branco / azul profundo", "#FFFFFF", MARCA.profunda],
    ["link (ação) / branco", MARCA.acao, SUPERFICIE.card],
    ["link (ação) / fundo", MARCA.acao, SUPERFICIE.fundo],
    ["item ativo do menu (marca) / azul suave", MARCA.primaria, MARCA.suave],
    ["ação / azul suave", MARCA.acao, MARCA.suave],
    ["ação / azul suave 2 (hover)", MARCA.acao, MARCA.suave2],
  ];
  for (const nome of Object.keys(SEMANTICA)) {
    const s = SEMANTICA[nome];
    AA.push([`${nome}: texto / branco`, s.texto, "#FFFFFF"], [`${nome}: texto / fundo suave`, s.texto, s.suave]);
  }
  for (const [nome, a, b] of AA) assert.ok(contraste(a, b) >= 4.5, `${nome}: ${contraste(a, b).toFixed(2)}:1`);
});

test("WCAG AA: elementos gráficos e texto grande (≥ 3:1)", () => {
  for (const nome of Object.keys(SEMANTICA)) assert.ok(contraste(SEMANTICA[nome].cor, "#FFFFFF") >= 3, `${nome} / branco`);
  assert.ok(contraste(MARCA.media, "#FFFFFF") >= 3, "marca média / branco");
  assert.ok(contraste(MARCA.acao, SUPERFICIE.fundo) >= 3, "foco (ação) / fundo");
});

test("menu lateral e Painel Executivo não usam mais verde como identidade", () => {
  const layout = readFileSync(new URL("../app/crm/layout.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(layout, /#16a34a|#22c55e|#f0fdf4|#4f46e5/i, "menu lateral");
  const ui = readFileSync(new URL("../app/crm/dashboard/_componentes/ui.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(ui, /--verde-esc|#064E3B|#047857/i, "tokens do painel");
  assert.match(ui, /\.pec \.topo \{[^}]*background: var\(--marca\)/, "cabeçalho do painel em azul institucional");
  assert.match(ui, /\.pec \.btn-pri \{[^}]*var\(--acao\)/, "botão principal do painel em azul de ação");
});

// ── Etapa 02 ─────────────────────────────────────────────────────────────────
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
const RAIZ_APP = new URL("../app/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const tsxs = (dir) => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? tsxs(p) : p.endsWith(".tsx") ? [p] : [];
});

test("padrões de botão: primário, secundário, terciário, destrutivo e desabilitado neutro", () => {
  for (const cls of ["u-btn--primario", "u-btn--secundario", "u-btn--terciario", "u-btn--perigo"])
    assert.match(css, new RegExp(`\\.${cls}\\s*\\{`), cls);
  assert.match(css, /\.u-btn--primario \{[^}]*background: var\(--u-acao\)[^}]*color: #fff/, "primário sólido em azul de ação");
  assert.match(css, /\.u-btn--terciario \{[^}]*background: transparent/, "terciário sem preenchimento");
  assert.match(css, /\.u-btn:disabled[^{]*\{[^}]*#E2E8F0[^}]*#94A3B8/, "desabilitado em tons neutros");
  const bloco = css.slice(css.indexOf(".u-btn"), css.indexOf(".u-card"));
  assert.doesNotMatch(bloco, /gradient/i, "classes base de botão sem gradiente");
});

test("nenhum <button> usa gradiente (botões em cor sólida)", () => {
  const achados = [];
  for (const f of tsxs(RAIZ_APP)) {
    const s = readFileSync(f, "utf8");
    for (const m of s.matchAll(/<button\b/g)) {
      const trecho = s.slice(m.index, m.index + 1500);
      const fim = trecho.search(/\}\}>|[^=]>\s*\{|[^=]>\s*[^\s{<]/); // ignora "=>" de arrow functions
      const estilo = trecho.slice(0, fim > 0 ? fim : 600);
      if (/style=\{\{[\s\S]*linear-gradient/.test(estilo)) achados.push(`${f}:${s.slice(0, m.index).split("\n").length}`);
    }
  }
  assert.deepEqual(achados, []);
});

test("notificações (toast): texto branco legível em todos os tipos", () => {
  const toast = readFileSync(new URL("../app/hooks/useToast.tsx", import.meta.url), "utf8");
  for (const [, tipo, bg] of toast.matchAll(/(\w+):\s*\{ bg: "(#[0-9a-fA-F]{6})"/g))
    assert.ok(contraste("#FFFFFF", bg) >= 4.5, `toast ${tipo}: ${contraste("#FFFFFF", bg).toFixed(2)}:1`);
});

test("Chat: fundo cinza azulado, sem bege, balões distinguíveis", () => {
  const chat = readFileSync(new URL("../app/chatbot/_sections/ChatSection.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(chat, /#efeae2/i, "fundo bege removido");
  assert.match(chat, /chatBg:\s*"#eef2f7"/, "fundo cinza azulado");
  assert.match(chat, /background: isCliente \? "#ffffff" : "#dce8f5"/, "recebida branca × enviada azul");
  assert.doesNotMatch(chat, /#2a3942/i, "bordas do antigo tema escuro removidas");
  // metadados (horário, tipo de arquivo, tempo do áudio) legíveis nos dois balões
  for (const [, quem, x, y] of chat.matchAll(/color: is(Cliente|Own) \? "(#[0-9a-f]{6})" : "(#[0-9a-f]{6})"/gi)) {
    const [recebida, enviada] = quem === "Own" ? [y, x] : [x, y]; // isOwn = enviada no 1º ramo
    assert.ok(contraste(recebida, "#FFFFFF") >= 4.5, `metadado na recebida ${recebida}`);
    assert.ok(contraste(enviada, "#DCE8F5") >= 4.5, `metadado na enviada ${enviada}: ${contraste(enviada, "#DCE8F5").toFixed(2)}:1`);
  }
});

test("texto cinza-claro (#9CA3AF/#94A3B8, 2,5:1) só em estados desabilitados/inativos ou fundo escuro", () => {
  const isento = /disabled|desabilit|enviando|salvando|carregando|loading|bloquead|inativ|!pode|podeEditar|placeholder|background[^,;]*#(0f172a|111827|1f2937|1e293b|00254d|003366|005ca9|004a8c|334155|374151|0b141a|202c33|111b21|dc2626|15803d|16a34a)|rgba\(0,\s*0,\s*0,\s*0\.[5-9]/i;
  const achados = [];
  for (const f of tsxs(RAIZ_APP))
    readFileSync(f, "utf8").split("\n").forEach((l, i) => { if (/color: ?"#(9ca3af|94a3b8)"/i.test(l) && !isento.test(l)) achados.push(`${f}:${i + 1}`); });
  assert.deepEqual(achados, []);
  assert.ok(contraste(SUPERFICIE.texto2, "#F1F5F9") >= 4.5, "texto secundário também sobre #F1F5F9");
});

// ── Homologação (16/12/2026): menu lateral ───────────────────────────────────
test("seleção de texto sem cor personalizada e menus sem seleção acidental", () => {
  assert.doesNotMatch(css, /::selection\s*\{/, "sem ::selection azul-claro (parecia fundo atrás dos textos)");
  assert.match(css, /:where\(button, \[role="button"\], \[role="tab"\], \.u-nav\) \{[^}]*user-select: none/, "botões e menus não selecionam texto ao clicar");
});

test("navegação lateral: item ativo com preenchimento azul-claro, inativo transparente sem borda", () => {
  assert.match(css, /\.u-nav-item \{[^}]*border: 0;[^}]*background: transparent/, "inativo sem borda e sem fundo");
  assert.match(css, /\.u-nav-item\[aria-current="page"\] \{[^}]*background: var\(--u-marca-suave\)[^}]*color: var\(--u-marca\)/, "ativo");
  assert.ok(contraste(MARCA.primaria, MARCA.suave) >= 4.5 && contraste("#334155", "#F1F5F9") >= 4.5, "contraste ativo e hover");
  for (const arq of ["../app/crm/layout.tsx", "../app/chatbot/page.tsx", "../app/crm/rh/layolt.tsx", "../app/crm/financeiro/layolt.tsx"]) {
    const src = readFileSync(new URL(arq, import.meta.url), "utf8");
    assert.match(src, /className="(financeiro-sidebar )?u-nav"/, `${arq}: contêiner .u-nav`);
    assert.match(src, /u-nav-item/, `${arq}: itens .u-nav-item`);
    assert.doesNotMatch(src, /(^\s+|key: "[^"]+", |path: "[^"]+", )icon: "[^a-z"]/m, `${arq}: ícones do menu são IconeNav (sem emoji)`);
    assert.doesNotMatch(src, /logout-btn|\$\{menu\.cor\}/, `${arq}: sem caixa colorida por item`);
  }
});

test("nenhum estilo com fundo e texto na mesma cor no mesmo estado (texto invisível)", () => {
  const achados = [];
  for (const f of tsxs(RAIZ_APP)) {
    const src = readFileSync(f, "utf8");
    for (const m of src.matchAll(/style=\{\{/g)) {
      let bloco = src.slice(m.index, m.index + 1500); const fim = bloco.indexOf("}}"); bloco = bloco.slice(0, fim > 0 ? fim : 800);
      const bg = bloco.match(/background:\s*([\w.!?]+)\s*\?\s*[`"]?([^,`"]+)[`"]?\s*:/);
      const co = bloco.match(/(?<![-\w])color:\s*([\w.!?]+)\s*\?\s*[`"]?([^,`"]+)[`"]?\s*:/);
      if (bg && co && bg[1] === co[1] && bg[2].trim().toLowerCase() === co[2].trim().toLowerCase()) achados.push(`${f}:${src.slice(0, m.index).split("\n").length}`);
    }
  }
  assert.deepEqual(achados, []);
  const cfg = readFileSync(new URL("../app/crm/configuracoes/page.tsx", import.meta.url), "utf8");
  assert.match(cfg, /background: ativo \? "#eaf2fa" : "transparent",\s*color: ativo \? "#003366"/, "aba ativa de Configurações legível");
});
