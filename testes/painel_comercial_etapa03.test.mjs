// Etapa 03 — envelhecimento da carteira, vendedores por canal, nome da métrica de aprovação.
// Rodar: node --test testes/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  envelhecimentoCarteira, ultimaEntradaAguardando, responsaveisPorCanal, criarIdentificador, ROTULO_METRICA,
  calcularMeta, contarPorDia, eventosInstalacao, conversaoCoorte, distribuicao,
} from "../app/lib/painel_comercial.ts";

const HOJE = "2026-12-10";
const P = (id, extra = {}) => ({ id, created_at: "2026-12-02T13:00:00Z", data_proposta: "2026-12-02", vendedor: "ana@x.com", status_venda: "AGUARDANDO INSTALAÇÃO", equipe_comercial_id: 7, pdv_id: 1, ...extra });
const EQUIPES = [{ id: 7, nome: "GO TEAM", ativo: true }, { id: 10, nome: "INDICADOR", ativo: true }, { id: 17, nome: "PARCEIRO", ativo: true }];
const USUARIOS = [
  { id: 1, email: "ana@x.com", nome: "Ana", fila_id: 7 }, { id: 2, email: "bia@x.com", nome: "Bia", fila_id: 7 },
  { id: 3, email: "caio@x.com", nome: "Caio", fila_id: null }, { id: 56, email: "emerson@x.com", nome: "Emerson Parceiro", fila_id: 17 },
];
const id = criarIdentificador({ usuarios: USUARIOS, equipes: EQUIPES, parceiros: [{ usuario_id: 56, apelidos: [], ativo: true }] });

test("última entrada em Aguardando instalação: usa a mais recente e ignora permanência no mesmo status", () => {
  const m = ultimaEntradaAguardando([
    { proposta_id: 1, created_at: "2026-11-01T12:00:00Z", de: "AGUARDANDO AUDITORIA", para: "AGUARDANDO INSTALAÇÃO" },
    { proposta_id: 1, created_at: "2026-11-05T12:00:00Z", de: "AGUARDANDO INSTALAÇÃO", para: "PENDENTE" },
    { proposta_id: 1, created_at: "2026-12-01T12:00:00Z", de: "PENDENTE", para: "AGUARDANDO INSTALAÇÃO" },
    { proposta_id: 1, created_at: "2026-12-03T12:00:00Z", de: "AGUARDANDO INSTALAÇÃO", para: "AGUARDANDO INSTALACAO" },
    { proposta_id: 2, created_at: "2026-12-02T12:00:00Z", de: "AGUARDANDO BIOMETRIA", para: "AGUARDANDO BIOMETRIA" },
  ]);
  assert.equal(m.get(1), "2026-12-01T12:00:00Z");
  assert.equal(m.has(2), false);
});

test("envelhecimento: faixas informativas, sem data fica à parte (nunca estimada pelo cadastro)", () => {
  const ag = [P(1), P(2), P(3), P(4), P(5, { data_proposta: "2026-05-08" })];
  const entrada = new Map([[1, "2026-12-09T15:00:00Z"], [2, "2026-11-30T15:00:00Z"], [3, "2026-11-20T15:00:00Z"], [4, "2026-05-24T15:00:00Z"]]);
  const e = envelhecimentoCarteira(ag, entrada, HOJE);
  assert.deepEqual(e.faixas.map(f => f.qtd), [1, 1, 1, 0, 1]);   // 1d, 10d, 20d, —, 200d
  assert.equal(e.semData, 1);
  assert.equal(e.comData, 4);
  assert.equal(e.maisAntigoDias, 200);
  assert.equal(e.total, 5);
});

test("envelhecimento: limites das faixas (7 e 8 dias; 60 e 61 dias) e carteira vazia", () => {
  const e = envelhecimentoCarteira([P(1), P(2), P(3), P(4)], new Map([[1, "2026-12-03T12:00:00-03:00"], [2, "2026-12-02T12:00:00-03:00"], [3, "2026-10-11T12:00:00-03:00"], [4, "2026-10-10T12:00:00-03:00"]]), HOJE);
  assert.deepEqual(e.faixas.map(f => f.qtd), [1, 1, 0, 1, 1]);
  const v = envelhecimentoCarteira([], new Map(), HOJE);
  assert.equal(v.total, 0); assert.equal(v.maisAntigoDias, null);
});

test("vendedores ativos por canal: equipe × parceiro × indicação (excluídas não contam)", () => {
  const props = [P(1), P(2, { vendedor: "ana@x.com" }), P(3, { vendedor: "bia@x.com" }), P(4, { vendedor: "emerson@x.com" }),
    P(5, { vendedor: "caio@x.com" }), P(6, { vendedor: "INDICAÇÃO LIVRE" }), P(7, { vendedor: "zeca@x.com", status_venda: "EXCLUÍDA" })];
  assert.deepEqual(responsaveisPorCanal(props, id), { equipe: 2, parceiro: 1, indicacao: 2 });
});

test("nome exibido da métrica de aprovação não afirma biometria", () => {
  assert.equal(ROTULO_METRICA.biometria_ok, "Aprovadas para instalação");
  assert.notEqual(ROTULO_METRICA.biometria_ok, "Biometria OK");
});

test("simulação usa a mesma regra da meta: só o valor muda o percentual, o realizado não", () => {
  const props = [P(1, { status_venda: "INSTALADA", data_instalacao: "2026-12-02" }), P(2, { status_venda: "INSTALADA", data_instalacao: "2026-12-04" })];
  const dias = contarPorDia(eventosInstalacao(props));
  const meta = v => ({ competencia: "2026-12-01", pdv_id: null, equipe_comercial_id: null, tipo: "instalacoes", valor: v, dias_semana: [1, 2, 3, 4, 5, 6], dias_nao_produtivos: [] });
  const a = calcularMeta({ mes: "2026-12", hoje: HOJE, meta: meta(100), diasPorData: dias });
  const b = calcularMeta({ mes: "2026-12", hoje: HOJE, meta: meta(200), diasPorData: dias });
  assert.equal(a.realizado, b.realizado);
  assert.equal(a.percentual, 2); assert.equal(b.percentual, 1);
  assert.equal(a.projecao, b.projecao);                    // projeção não depende da meta
  assert.ok(b.ritmoNecessario > a.ritmoNecessario);
});

test("conversão é de coorte: instaladas hoje entre as propostas do período ÷ propostas do período", () => {
  const d = distribuicao([P(1, { status_venda: "INSTALADA" }), P(2), P(3, { status_venda: "CANCELADA" }), P(4, { status_venda: "EXCLUÍDA" })]);
  assert.equal(conversaoCoorte(d), 1 / 3);
});
