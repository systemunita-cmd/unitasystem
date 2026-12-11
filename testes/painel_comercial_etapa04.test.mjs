// Etapa 04 — leitura textual da meta, simulação, alertas de concentração e de fila antiga.
// Rodar: node --test testes/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { calcularMeta, interpretarMeta, indicadoresSimulacao, pontosDeAtencao, fmtInt } from "../app/lib/painel_comercial.ts";

const HOJE = "2026-12-10";
const meta = v => ({ competencia: "2026-12-01", pdv_id: null, equipe_comercial_id: null, tipo: "instalacoes", valor: v, dias_semana: [1, 2, 3, 4, 5, 6], dias_nao_produtivos: [] });
// 2 instalações por dia útil de 01 a 09/12 (8 dias produtivos encerrados) → 16
const dias = new Map(["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-07", "2026-12-08", "2026-12-09"].map(d => [d, 2]));
const calc = v => calcularMeta({ mes: "2026-12", hoje: HOJE, meta: meta(v), diasPorData: dias });
const semAlertasBase = { tipo: null, aguardandoInstalacao: null, cancelAtual: null, cancelAnterior: null, propostasAtual: null, propostasAnterior: null, equipesAbaixo: [], fmt: fmtInt };

test("leitura da meta: frase baseada na projeção real, sem prometer resultado", () => {
  const c = calc(100);
  const pct = Math.round((c.projecao / 100) * 100);
  const t = interpretarMeta(c, "instalacoes");
  assert.match(t, new RegExp(`aproximadamente ${pct}% da meta`));
  assert.match(t, /Mantendo o ritmo atual/);
  assert.equal(interpretarMeta(calcularMeta({ mes: "2026-12", hoje: HOJE, meta: null, diasPorData: dias }), "instalacoes"), null);
});

test("leitura da meta: meta atingida e mês encerrado", () => {
  assert.match(interpretarMeta(calc(10), "instalacoes"), /Meta já atingida/);
  const enc = calcularMeta({ mes: "2026-12", hoje: "2027-01-05", meta: meta(100), diasPorData: dias });
  assert.match(interpretarMeta(enc, "biometria_ok"), /fechou em 16% da meta, 84 aprovações abaixo/);
});

test("simulação: projeção não muda com a meta; atingimento e desvio projetados mudam", () => {
  const a = indicadoresSimulacao(calc(100)), b = indicadoresSimulacao(calc(200));
  assert.equal(a.projecao, b.projecao);
  assert.equal(a.desvioProjetado, a.projecao - 100);
  assert.equal(b.desvioProjetado, b.projecao - 200);
  assert.ok(b.atingimentoProjetado < a.atingimentoProjetado);
  assert.ok(b.restante > a.restante && b.ritmoNecessario > a.ritmoNecessario);
  assert.equal(indicadoresSimulacao(null), null);
});

test("concentração: informativa quando 1 ou 2 equipes passam da metade, com ≥ 3 equipes produzindo", () => {
  const c = calc(100);
  const al = pontosDeAtencao({ ...semAlertasBase, calc: c, instalacoesPorEquipe: [{ nome: "A", qtd: 30 }, { nome: "B", qtd: 5 }, { nome: "C", qtd: 5 }] });
  const x = al.find(a => a.id === "concentracao");
  assert.equal(x.nivel, "info");
  assert.match(x.impacto, /75%/);
  // distribuída: sem alerta
  const dist = pontosDeAtencao({ ...semAlertasBase, calc: c, instalacoesPorEquipe: [{ nome: "A", qtd: 10 }, { nome: "B", qtd: 10 }, { nome: "C", qtd: 10 }, { nome: "D", qtd: 10 }] });
  assert.equal(dist.find(a => a.id === "concentracao"), undefined);
  // só 2 equipes: não compara
  assert.equal(pontosDeAtencao({ ...semAlertasBase, calc: c, instalacoesPorEquipe: [{ nome: "A", qtd: 9 }, { nome: "B", qtd: 1 }] }).find(a => a.id === "concentracao"), undefined);
});

test("fila antiga: informativa (nunca crítica nem 'perdida'), só para faixas acima de 30 dias", () => {
  const c = calc(100);
  const env = { faixas: [{ rotulo: "até 7 dias", qtd: 5 }, { rotulo: "8 a 15", qtd: 1 }, { rotulo: "16 a 30", qtd: 2 }, { rotulo: "31 a 60", qtd: 1 }, { rotulo: "mais de 60", qtd: 2 }], comData: 11, semData: 2, maisAntigoDias: 141, total: 13 };
  const f = pontosDeAtencao({ ...semAlertasBase, calc: c, envelhecimento: env }).find(a => a.id === "fila");
  assert.equal(f.nivel, "info");
  assert.match(f.titulo, /^3 vendas aguardam/);
  assert.doesNotMatch(`${f.titulo} ${f.impacto} ${f.investigar}`, /perdid/i);
  const recente = { ...env, faixas: env.faixas.map((x, i) => ({ ...x, qtd: i < 3 ? x.qtd : 0 })) };
  assert.equal(pontosDeAtencao({ ...semAlertasBase, calc: c, envelhecimento: recente }).find(a => a.id === "fila"), undefined);
});

test("alertas continuam limitados a 3, críticos e de atenção antes dos informativos", () => {
  const c = calc(400);
  const env = { faixas: [{ rotulo: "a", qtd: 0 }, { rotulo: "b", qtd: 0 }, { rotulo: "c", qtd: 0 }, { rotulo: "d", qtd: 4 }, { rotulo: "e", qtd: 0 }], comData: 4, semData: 0, maisAntigoDias: 40, total: 4 };
  const al = pontosDeAtencao({ ...semAlertasBase, calc: c, tipo: "instalacoes", aguardandoInstalacao: 4,
    equipesAbaixo: [{ nome: "X", percentual: 3 }], instalacoesPorEquipe: [{ nome: "A", qtd: 30 }, { nome: "B", qtd: 1 }, { nome: "C", qtd: 1 }], envelhecimento: env });
  assert.equal(al.length, 3);
  assert.deepEqual(al.map(a => a.nivel), ["critico", "atencao", "atencao"]);
});

test("ranking público: só agregados, mesma elegibilidade (sem parceiros e indicações), sem carteira", async () => {
  const { linhasRankingPublico, criarIdentificador, ordenarRanking } = await import("../app/lib/painel_comercial.ts");
  const equipes = [{ id: 7, nome: "GO TEAM", ativo: true }, { id: 10, nome: "INDICADOR", ativo: true }, { id: 17, nome: "PARCEIRO", ativo: true }];
  const usuarios = [{ id: 1, email: "ana@x.com", nome: "Ana", fila_id: 7 }, { id: 2, email: "bia@x.com", nome: "Bia", fila_id: 7 },
    { id: 3, email: "caio@x.com", nome: "Caio", fila_id: null }, { id: 56, email: "emerson@x.com", nome: "Parceiro", fila_id: 17 }];
  const id = criarIdentificador({ usuarios, equipes, parceiros: [{ usuario_id: 56, apelidos: [], ativo: true }] });
  const rows = [
    { usuario_id: 1, instalacoes: 3, aprovadas: 4, aguardando: 1 }, { usuario_id: 2, instalacoes: 5, aprovadas: null, aguardando: 0 },
    { usuario_id: 3, instalacoes: 9, aprovadas: 9, aguardando: 9 }, { usuario_id: 56, instalacoes: 20, aprovadas: 20, aguardando: 2 },
    { usuario_id: 999, instalacoes: 7, aprovadas: 7, aguardando: 0 },
  ];
  const l = linhasRankingPublico(rows, usuarios, id);
  assert.deepEqual(l.map(x => x.usuarioId).sort(), [1, 2]);         // indicação (3), parceiro (56) e desconhecido (999) fora
  assert.ok(l.every(x => x.soProducao && x.propostas === 0 && x.conversao === null && x.carteira.total === 0));
  assert.equal(l.find(x => x.usuarioId === 2).biometria_ok, 0);     // aprovadas nulo não vira número inventado na tela (métrica marcada indisponível)
  assert.deepEqual(ordenarRanking(l, "instalacoes", 10).map(x => x.nome), ["Bia", "Ana"]);
});
