// Histórico de metas: texto de cada alteração (criou/alterou/excluiu), sem depender de cor.
// Rodar: node --test testes/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("data:text/javascript," + encodeURIComponent(`
export async function resolve(spec, ctx, next) {
  try { return await next(spec, ctx); }
  catch (e) { if (spec.startsWith(".") && !/\\.[cm]?[jt]s$/.test(spec)) return next(spec + ".ts", ctx); throw e; }
}`), import.meta.url);
const { descreverAlteracao } = await import("../app/lib/painel_comercial.ts");
const rot = (t) => t === "instalacoes" ? "Instalações" : t === "biometria_ok" ? "Aprovadas" : "—";
const h = (acao, antes, depois) => ({ id: 1, acao, usuario: "x@y", created_at: "2026-12-15T10:00:00Z", antes, depois });

test("criação mostra valor e tipo", () => {
  assert.equal(descreverAlteracao(h("criou", null, { tipo: "instalacoes", valor: 350 }), rot), "Criou: 350 (Instalações)");
});
test("alteração de valor", () => {
  assert.equal(descreverAlteracao(h("alterou", { tipo: "instalacoes", valor: 350 }, { tipo: "instalacoes", valor: 380 }), rot), "Alterou valor 350 → 380");
});
test("alteração de valor e tipo", () => {
  assert.equal(descreverAlteracao(h("alterou", { tipo: "instalacoes", valor: 350 }, { tipo: "biometria_ok", valor: 400 }), rot),
    "Alterou valor 350 → 400 e tipo Instalações → Aprovadas");
});
test("alteração só de dias produtivos", () => {
  assert.equal(descreverAlteracao(h("alterou", { tipo: "instalacoes", valor: 350 }, { tipo: "instalacoes", valor: 350 }), rot), "Alterou dias produtivos");
});
test("exclusão guarda o valor anterior", () => {
  assert.equal(descreverAlteracao(h("excluiu", { tipo: "biometria_ok", valor: 200 }, null), rot), "Removeu a meta de 200 (Aprovadas)");
});
