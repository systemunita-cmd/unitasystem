// Testes das fórmulas da Cobrança › Visão geral.
// Rodar:  node --test testes/        (Node 22.6+ lê o .ts direto)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalizar, classificarClientes, contarSaude, resumoFinanceiro, porVencimento, aging, faixaDe,
  serieMensal, situacaoDoMes, matrizSafra, destaques, janelaDoPeriodo, filtrarJanela, filtrarClientes,
  diasEntre, somaMeses, faturaEmAbertoMaisAntiga, fimDoMes, SEM_SAFRA, TODAS, CICLO, proximoVencimento, opcoesUf, opcoesCidade, taxaConsolidada, desempenhoCarteira, janelasVencimento, agruparAberto, recuperacao, fmtPctPago, pendenciasDe,
} from "../app/lib/cobranca_indicadores.ts";

const HOJE = "2026-12-01";
const P = (id, extra = {}) => ({ id, nome: `C${id}`, valor_plano: 100, vencimento: "10", cidade: "Norte", ...extra });
const F = (pid, n, ref, status, extra = {}) => ({
  proposta_id: pid, numero_fatura: n, numero_referencia: ref, status,
  data_vencimento: n === null ? null : `${ref}-10`, mes_gross: "2026-01-01", ...extra,
});

test("datas: diferença de dias, meses e fim do mês", () => {
  assert.equal(diasEntre("2026-11-01", "2026-12-01"), 30);
  assert.equal(somaMeses("2026-01", -1), "2025-12");
  assert.equal(somaMeses("2025-12", 2), "2026-02");
  assert.equal(fimDoMes("2026-02"), "2026-02-28");
});

test("normalizar: fatura lançada à mão herda safra, monta vencimento e posição M", () => {
  const fs = normalizar([
    F(1, 1, "2026-02", "paga"),
    F(1, null, "2026-03", "paga", { mes_gross: null }),      // à mão: sem nº, sem data, sem mês gross
    F(1, 3, "2026-04", "pendente"),
    F(1, 4, "2026-05", "cancelada"),                          // status desconhecido: fica de fora
  ], [P(1)], HOJE);
  assert.equal(fs.length, 3);
  const mao = fs.find(f => f.ref === "2026-03");
  assert.equal(mao.safra, "2026-01");
  assert.equal(mao.venc, "2026-03-10");
  assert.equal(mao.m, 2, "posição pela ordem das referências");
  assert.equal(fs.find(f => f.m === 3).diasAtraso, diasEntre("2026-04-10", HOJE));
});

test("normalizar: dia de vencimento 31 em mês curto vai para o último dia", () => {
  const [f] = normalizar([F(1, null, "2026-02", "paga")], [P(1, { vencimento: "31" })], HOJE);
  assert.equal(f.venc, "2026-02-28");
});

test("ciclo da cobrança vai até a M3", () => {
  assert.equal(CICLO, 3);
});

test("saúde: prioridade Fraude → Churn → Vencido → Adimplente → Em andamento, 1 por cliente", () => {
  const brutas = [
    // 1 adimplente: M1..M3 pagas (a M4 em aberto, dentro de 30 dias, não importa)
    ...[1, 2, 3].map(k => F(1, k, `2026-0${k + 1}`, "paga")), F(1, 4, "2026-11", "atrasada"),
    // 2 vencido (aberta vencida há +30)
    F(2, 1, "2026-02", "paga"), F(2, 2, "2026-03", "atrasada"),
    // 3 fraude E vencido → fraude
    F(3, 1, "2026-02", "atrasada", { suspensao_fraude: true }),
    // 4 churn E adimplente → churn
    ...[1, 2, 3].map(k => F(4, k, `2026-0${k + 1}`, "paga", { churn: k === 3 })),
    // 5 em andamento: só M1..M2 pagas, M3 vence no futuro
    ...[1, 2].map(k => F(5, k, `2026-${String(k + 9).padStart(2, "0")}`, "paga")), F(5, 3, "2026-12", "pendente"),
    // 6 em andamento: M2 em aberto há 21 dias (≤30), sem M3 paga
    F(6, 1, "2026-10", "paga"), F(6, 2, "2026-11", "atrasada"),
  ];
  const props = [1, 2, 3, 4, 5, 6].map(i => P(i));
  const cs = classificarClientes(normalizar(brutas, props, HOJE));
  const por = Object.fromEntries(cs.map(c => [c.pid, c.indicador]));
  assert.deepEqual(por, { 1: "adimplente", 2: "vencido", 3: "fraude", 4: "churn", 5: "andamento", 6: "andamento" });
  const { cont, total } = contarSaude(cs);
  assert.equal(total, 6);
  assert.equal(Object.values(cont).reduce((s, c) => s + c.clientes, 0), 6, "soma dos indicadores = total");
});

test("resumo: em aberto = a vencer + vencido; taxa só sobre o que já venceu", () => {
  const fs = normalizar([
    F(1, 1, "2026-10", "paga"),        // venceu, paga
    F(1, 2, "2026-11", "atrasada"),    // venceu há 21 dias
    F(1, 3, "2026-12", "pendente"),    // a vencer (10/12)
    F(2, 1, "2026-09", "atrasada"),    // venceu há 82 dias
  ], [P(1), P(2, { valor_plano: 50 })], HOJE);
  const r = resumoFinanceiro(fs, HOJE);
  assert.equal(r.faturado, 350);
  assert.equal(r.recebido, 100);
  assert.equal(r.aberto, 250);
  assert.equal(r.aVencer + r.vencido, r.aberto);
  assert.equal(r.aVencer, 100);
  assert.equal(r.vencido30, 50);
  assert.equal(r.vencidoAte30, 100);
  assert.equal(r.taxaRecebimento, 100 / 250, "base = 3 faturas já vencidas (R$ 250)");
  assert.equal(r.inadimplencia30, 50 / 150, "base = faturas vencidas há +30 dias (out e set)");
  assert.equal(r.clientesVencido30, 1);
});

test("vencimentos: tipo da data e taxa só no passado", () => {
  const fs = normalizar([F(1, 1, "2026-11", "paga"), F(2, 1, "2026-11", "atrasada"), F(1, 2, "2026-12", "pendente")],
    [P(1), P(2)], HOJE);
  const l = porVencimento(fs, HOJE);
  const nov = l.find(x => x.data === "2026-11-10");
  assert.equal(nov.tipo, "passado"); assert.equal(nov.clientes, 2); assert.equal(nov.taxa, 0.5);
  const dez = l.find(x => x.data === "2026-12-10");
  assert.equal(dez.tipo, "futuro"); assert.equal(dez.taxa, null);
  const [h] = porVencimento(normalizar([F(1, 1, "2026-12", "pendente", { data_vencimento: HOJE })], [P(1)], HOJE), HOJE);
  assert.equal(h.tipo, "hoje");
});

test("aging: limites das faixas", () => {
  assert.equal(faixaDe(null), "avencer"); assert.equal(faixaDe(0), "avencer");
  assert.equal(faixaDe(1), "1-7"); assert.equal(faixaDe(7), "1-7"); assert.equal(faixaDe(8), "8-15");
  assert.equal(faixaDe(30), "16-30"); assert.equal(faixaDe(31), "31-60"); assert.equal(faixaDe(90), "61-90");
  assert.equal(faixaDe(91), "90+"); assert.equal(faixaDe(400), "90+");
  const a = aging(normalizar([F(1, 1, "2026-11", "atrasada"), F(1, 2, "2026-12", "pendente"), F(2, 1, "2026-11", "paga")], [P(1), P(2)], HOJE));
  assert.equal(a.find(x => x.key === "16-30").faturas, 1);
  assert.equal(a.find(x => x.key === "avencer").faturas, 1);
  assert.equal(a.reduce((s, x) => s + x.faturas, 0), 2, "paga não entra no aging");
});

test("série mensal: consolidado / parcial / futuro e taxa nula no futuro", () => {
  assert.equal(situacaoDoMes("2026-09", HOJE), "consolidado");
  assert.equal(situacaoDoMes("2026-10", HOJE), "consolidado"); // 31/10 + 30 = 30/11 < 01/12
  assert.equal(situacaoDoMes("2026-11", HOJE), "parcial");
  assert.equal(situacaoDoMes("2026-12", HOJE), "parcial");     // começou hoje
  assert.equal(situacaoDoMes("2027-01", HOJE), "futuro");
  const s = serieMensal(normalizar([F(1, 1, "2027-01", "pendente"), F(1, 2, "2026-09", "atrasada")], [P(1)], HOJE), HOJE);
  assert.equal(s.find(m => m.mes === "2027-01").taxa, null);
  assert.equal(s.find(m => m.mes === "2026-09").mais30, 1);
});

test("matriz por safra: fatura que não venceu não entra no denominador", () => {
  const fs = normalizar([
    F(1, 1, "2026-10", "paga"), F(1, 2, "2026-11", "atrasada"), F(1, 3, "2026-12", "pendente"),
    F(2, 1, "2026-10", "paga"), F(2, 2, "2026-11", "paga"), F(2, 3, "2026-12", "paga"), // M3 paga antes de vencer: elegível
  ], [P(1), P(2)], HOJE);
  const [l] = matrizSafra(fs, HOJE);
  assert.equal(l.etapas.length, 3, "só M1, M2 e M3");
  assert.deepEqual(l.etapas.map(e => [e.elegiveis, e.pagas]), [[2, 2], [2, 1], [1, 1]]);
  assert.equal(l.cicloElegiveis, 1, "só o cliente 2 já tem a M3 elegível (paga antes de vencer)");
  assert.equal(l.pctCiclo, 1);
});

test("matriz por safra: ciclo concluído só com M1..M3 pagas (M4 é ignorada)", () => {
  const fs = normalizar([
    ...[1, 2, 3].map(k => F(1, k, `2026-0${k + 1}`, "paga")), F(1, 4, "2026-05", "atrasada"),
    ...[1, 2].map(k => F(2, k, `2026-0${k + 1}`, "paga")), F(2, 3, "2026-04", "atrasada"),
  ], [P(1), P(2)], HOJE);
  const [l] = matrizSafra(fs, HOJE);
  assert.equal(l.cicloElegiveis, 2); assert.equal(l.ciclo, 1); assert.equal(l.pctCiclo, 0.5);
});

test("filtros: período por mês de vencimento e período anterior", () => {
  assert.deepEqual(janelaDoPeriodo("3m", HOJE), { de: "2026-10", ate: "2026-12" });
  assert.deepEqual(janelaDoPeriodo("3m", HOJE, 1), { de: "2026-07", ate: "2026-09" });
  assert.equal(janelaDoPeriodo("tudo", HOJE), null);
  const fs = normalizar([F(1, 1, "2026-09", "paga"), F(1, 2, "2026-10", "paga")], [P(1)], HOJE);
  assert.equal(filtrarJanela(fs, janelaDoPeriodo("3m", HOJE)).length, 1);
  assert.equal(filtrarClientes(fs, SEM_SAFRA, TODAS).length, 0);
  assert.equal(filtrarClientes(fs, "2026-01", "Sul").length, 0);
  assert.equal(filtrarClientes(fs, "2026-01", "Norte").length, 2);
});

test("destaques: mês não consolidado nunca é melhor/pior mês", () => {
  const brutas = [];
  for (let i = 0; i < 25; i++) brutas.push(F(100 + i, 1, "2026-11", "paga"));      // nov: 100%, mas parcial
  for (let i = 0; i < 25; i++) brutas.push(F(200 + i, 1, "2026-08", i < 20 ? "paga" : "atrasada"));
  const props = brutas.map(f => P(f.proposta_id));
  const fs = normalizar(brutas, props, HOJE);
  const meses = serieMensal(fs, HOJE);
  const d = destaques(meses, matrizSafra(fs, HOJE), fs, resumoFinanceiro(fs, HOJE), HOJE);
  assert.equal(d.melhorMes.mes, "2026-08");
  assert.equal(d.piorMes.mes, "2026-08");
  assert.equal(d.tendencia, null, "só 1 mês consolidado");
});

test("próximo vencimento: 1ª data futura com fatura em aberto (ignora pagas e vencidas)", () => {
  const fs = normalizar([
    F(1, 1, "2026-11", "atrasada"),                                  // já venceu
    F(2, 1, "2026-12", "paga", { data_vencimento: "2026-12-05" }),   // paga: fora
    F(3, 1, "2026-12", "pendente", { data_vencimento: "2026-12-10" }),
    F(4, 1, "2026-12", "pendente", { data_vencimento: "2026-12-10" }),
    F(5, 1, "2026-12", "pendente", { data_vencimento: "2026-12-15" }),
  ], [P(1), P(2), P(3), P(4, { valor_plano: 50 }), P(5)], HOJE);
  const p = proximoVencimento(fs, HOJE);
  assert.equal(p.data, "2026-12-10"); assert.equal(p.diasAte, 9);
  assert.equal(p.clientes, 2); assert.equal(p.valor, 150); assert.equal(p.datasDepois, 1);
  assert.equal(proximoVencimento(normalizar([F(1, 1, "2026-11", "atrasada")], [P(1)], HOJE), HOJE), null);
  const [h] = [proximoVencimento(normalizar([F(1, 1, "2026-12", "pendente", { data_vencimento: HOJE })], [P(1)], HOJE), HOJE)];
  assert.equal(h.diasAte, 0, "vence hoje conta como próximo");
});

test("filtro de UF: normaliza a UF, filtra e restringe as cidades", () => {
  const fs = normalizar([F(1, 1, "2026-11", "paga"), F(2, 1, "2026-11", "paga"), F(3, 1, "2026-11", "paga")],
    [P(1, { estado: " go", cidade: "Goiânia" }), P(2, { estado: "MT", cidade: "Cuiabá" }), P(3, { estado: null, cidade: "Sem UF" })], HOJE);
  assert.deepEqual(opcoesUf(fs), ["GO", "MT"], "UF vazia não vira opção");
  assert.deepEqual(filtrarClientes(fs, TODAS, TODAS, "GO").map(f => f.pid), [1]);
  assert.deepEqual(opcoesCidade(fs, "MT"), ["Cuiabá"]);
  assert.equal(filtrarClientes(fs, TODAS, TODAS).length, 3, "sem UF escolhida, tudo entra");
});

test("taxa consolidada: média só dos meses consolidados; parciais e futuros fora", () => {
  const M = (mes, situacao, taxa) => ({ mes, situacao, taxa, pagas: 0, ate30: 0, mais30: 0, total: 1, vPagas: 0, vAte30: 0, vMais30: 0, vTotal: 0 });
  const t = taxaConsolidada([M("2026-07", "consolidado", 0.8), M("2026-08", "consolidado", 0.9), M("2026-09", "consolidado", 0.7),
    M("2026-11", "parcial", 0.2), M("2026-12", "futuro", null)]);
  assert.ok(Math.abs(t.media - 0.8) < 1e-9);
  assert.equal(t.ultimo.mes, "2026-09"); assert.equal(t.melhor.mes, "2026-08"); assert.equal(t.pior.mes, "2026-09");
  assert.equal(t.consolidados, 3); assert.equal(t.parciais, 1);
  assert.equal(taxaConsolidada([M("2026-11", "parcial", 0.5)]).media, null, "sem mês consolidado não inventa média");
});

test("desempenho da carteira: conversão, máxima cesta e potencial em p.p.", () => {
  const d = desempenhoCarteira({ adimplente: { clientes: 57 }, andamento: { clientes: 12 }, vencido: { clientes: 20 }, churn: { clientes: 8 }, fraude: { clientes: 3 } });
  assert.equal(d.total, 100); assert.equal(d.conversao, 0.57); assert.equal(d.maxima, 0.69);
  assert.ok(Math.abs(d.potencialPP - 12) < 1e-9);
  assert.equal(desempenhoCarteira({ adimplente: { clientes: 0 }, andamento: { clientes: 0 }, vencido: { clientes: 0 }, churn: { clientes: 0 }, fraude: { clientes: 0 } }).conversao, null);
});

test("janelas de vencimento: atrasados, hoje, amanhã e próximos 7 dias (só em aberto)", () => {
  const fs = normalizar([
    F(1, 1, "2026-11", "atrasada"),                                   // venceu 10/11 → atrasado
    F(2, 1, "2026-12", "pendente", { data_vencimento: "2026-12-01" }), // hoje
    F(3, 1, "2026-12", "pendente", { data_vencimento: "2026-12-02" }), // amanhã
    F(4, 1, "2026-12", "pendente", { data_vencimento: "2026-12-08" }), // dentro de 7 dias
    F(5, 1, "2026-12", "pendente", { data_vencimento: "2026-12-09" }), // fora (8 dias)
    F(6, 1, "2026-12", "paga", { data_vencimento: "2026-12-01" }),     // paga: fora
  ], [1, 2, 3, 4, 5, 6].map(i => P(i)), HOJE);
  const j = janelasVencimento(fs, HOJE);
  assert.equal(j.atrasados.clientes, 1); assert.equal(j.hoje.clientes, 1); assert.equal(j.amanha.clientes, 1);
  assert.equal(j.prox7.clientes, 3, "hoje + amanhã + dia 08"); assert.equal(j.prox7.valor, 300);
});

test("agrupar em aberto: total bate com o em aberto do resumo e % soma 100", () => {
  const fs = normalizar([
    F(1, 1, "2026-10", "atrasada"), F(1, 2, "2026-11", "atrasada"), F(2, 1, "2026-11", "pendente"),
    F(3, 1, "2026-11", "paga"), F(4, 1, "2026-11", "promessa", { mes_gross: "2026-02-01" }),
  ], [P(1, { estado: "GO" }), P(2, { estado: "MT" }), P(3), P(4, { estado: "GO", valor_plano: 50 })], HOJE);
  const r = resumoFinanceiro(fs, HOJE);
  for (const por of ["vencimento", "mes", "safra", "uf"]) {
    const g = agruparAberto(fs, por);
    assert.equal(g.reduce((s, x) => s + x.valor, 0), r.aberto, `total por ${por}`);
    assert.ok(Math.abs(g.reduce((s, x) => s + x.pct, 0) - 1) < 1e-9);
  }
  const mes = agruparAberto(fs, "mes").find(x => x.chave === "2026-11");
  assert.equal(mes.clientes, 3); assert.equal(mes.faturas, 3);
  const cli1 = agruparAberto(fs, "uf").find(x => x.chave === "GO").itens.find(c => c.pid === 1);
  assert.equal(cli1.faturas, 2, "cliente com 2 faturas abertas aparece uma vez");
});

test("recuperação: só pago com atraso é recuperado; promessa não é pagamento", () => {
  const fs = normalizar([
    F(1, 1, "2026-10", "paga_atraso"), F(2, 1, "2026-10", "paga"),
    F(3, 1, "2026-11", "promessa", { promessa_data: "2026-11-20" }),   // promessa vencida
    F(4, 1, "2026-11", "promessa", { promessa_data: "2026-12-05" }),   // promessa ativa
  ], [P(1), P(2), P(3), P(4)], HOJE);
  const r = recuperacao(fs, HOJE);
  assert.equal(r.recuperadas.faturas, 1); assert.equal(r.recuperadas.valor, 100);
  assert.equal(r.promessasVencidas.faturas, 1); assert.equal(r.promessasAtivas.faturas, 1);
  assert.equal(resumoFinanceiro(fs, HOJE).recebido, 200, "promessa não entra no recebido");
});

test("fmtPctPago: com saldo em aberto nunca mostra 100%", () => {
  assert.equal(fmtPctPago(0.996, 119), "99,6%");   // caso 15/11: arredondaria para 100%
  assert.equal(fmtPctPago(0.9999, 0.5), "99,9%");
  assert.equal(fmtPctPago(1, 0), "100%");
  assert.equal(fmtPctPago(0.994, 10), "99%");
  assert.equal(fmtPctPago(0.5, 1), "50%");
  assert.equal(fmtPctPago(null, 0), "—");
});

// ─── v3.4: detalhamentos só com saldo em aberto ─────────────────────────────
const linhaDe = (fs, data) => porVencimento(fs, HOJE).find(l => l.data === data);
const soma = l => l.reduce((s, x) => s + x.valor, 0);

test("detalhe do vencimento: quitado → nenhuma pendência; totais preservados", () => {
  const fs = normalizar([F(1, 1, "2026-10", "paga"), F(2, 1, "2026-10", "paga_atraso")], [P(1), P(2)], HOJE);
  const l = linhaDe(fs, "2026-10-10");
  assert.equal(l.faturas, 2); assert.equal(l.valor, 200); assert.equal(l.aberto, 0);
  assert.deepEqual(l.itens, []);
});

test("detalhe do vencimento: uma pendência entre várias pagas; soma = em aberto", () => {
  const props = Array.from({ length: 300 }, (_, i) => P(i + 1, { valor_plano: 255.34 }));
  const fats = props.map(p => F(p.id, 1, "2026-10", p.id === 77 ? "pendente" : "paga"));
  props[76].valor_plano = 119;
  const l = linhaDe(normalizar(fats, props, HOJE), "2026-10-10");
  assert.equal(l.faturas, 300);
  assert.equal(l.itens.length, 1, "só a fatura com saldo");
  assert.equal(l.itens[0].pid, 77); assert.equal(l.itens[0].valor, 119);
  assert.equal(soma(l.itens), l.aberto);
});

test("detalhe do vencimento: várias pendências, vencidas e a vencer, ordenadas pelo maior saldo", () => {
  const fs = normalizar([
    F(1, 1, "2026-11", "pendente"), F(2, 1, "2026-11", "atrasada"), F(3, 1, "2026-11", "promessa"), F(4, 1, "2026-11", "paga"),
    F(5, 1, "2026-12", "pendente"),
  ], [P(1, { valor_plano: 50 }), P(2, { valor_plano: 300 }), P(3, { valor_plano: 120 }), P(4), P(5)], HOJE);
  const l = linhaDe(fs, "2026-11-10");
  assert.deepEqual(l.itens.map(i => i.pid), [2, 3, 1], "maior saldo primeiro; paga fora; promessa continua aberta");
  assert.equal(soma(l.itens), l.aberto);
  assert.equal(l.itens[0].diasAtraso, diasEntre("2026-11-10", HOJE)); assert.equal(l.itens[0].diasAte, null);
  assert.equal(l.itens.find(i => i.pid === 3).promessa, true);
  const futura = linhaDe(fs, "2026-12-10").itens[0];
  assert.equal(futura.diasAtraso, null); assert.equal(futura.diasAte, 9, "a vencer: dias até o vencimento");
});

test("detalhe: fatura sem data e fatura sem valor conhecido não viram 'quitadas'", () => {
  const fs = normalizar([
    F(1, null, "2026-11", "pendente", { data_vencimento: null }),   // venda sem dia de vencimento
    F(2, 1, "2026-11", "pendente"),                                  // venda sem valor do plano
  ], [P(1, { vencimento: null }), P(2, { valor_plano: null })], HOJE);
  const sem = fs.filter(f => !f.venc);
  assert.equal(sem.length, 1);
  const pd = pendenciasDe(sem, HOJE);
  assert.equal(pd.length, 1); assert.equal(pd[0].venc, null); assert.equal(pd[0].diasAte, null);
  const l = linhaDe(fs, "2026-11-10");
  assert.equal(l.aberto, 0, "valor desconhecido não soma");
  assert.equal(l.itens.length, 1, "mas a fatura continua listada");
  assert.equal(l.itens[0].semValor, true);
  assert.equal(l.abertas, 1, "a linha sabe que há fatura em aberto (não é quitada)");
});

test("detalhe da saúde: só clientes com fatura aberta; poucos entre centenas", () => {
  const props = Array.from({ length: 400 }, (_, i) => P(i + 1));
  const fats = [];
  for (const p of props) for (let m = 1; m <= 3; m++) fats.push(F(p.id, m, `2026-0${m + 6}`, "paga"));
  fats.push(F(10, 4, "2026-11", "pendente"), F(20, 4, "2026-11", "pendente"), F(20, 5, "2026-12", "pendente"));
  const cs = classificarClientes(normalizar(fats, props, HOJE));
  const adim = cs.filter(c => c.indicador === "adimplente");
  assert.equal(adim.length, 400, "classificação não muda");
  const comSaldo = adim.filter(c => c.faturasAbertas > 0);
  assert.deepEqual(comSaldo.map(c => c.pid).sort((a, b) => a - b), [10, 20]);
  assert.equal(comSaldo.find(c => c.pid === 20).faturasAbertas, 2);
  assert.equal(comSaldo.reduce((s, c) => s + c.aberto, 0), contarSaude(cs).cont.adimplente.aberto, "soma do detalhe = em aberto do grupo");
});

test("detalhe da saúde: grupo sem saldo em aberto fica vazio", () => {
  const cs = classificarClientes(normalizar([F(1, 1, "2026-07", "paga"), F(1, 2, "2026-08", "paga"), F(1, 3, "2026-09", "paga")], [P(1)], HOJE));
  assert.equal(cs.filter(c => c.indicador === "adimplente" && c.faturasAbertas > 0).length, 0);
});

// ─── Acompanhamento de vendas (Negociações › Do CRM) ─────────────────────────
import { situacaoDaVenda, cicloDaVenda, vencimentoEmAberto, contarSituacoes } from "../app/lib/cobranca_indicadores.ts";
const DA = (s) => new Date(s + "T00:00:00");
const HJ = DA("2026-12-10");
const FA = (n, status, venc, atraso = 0, extra = {}) => ({ numero_fatura: n, status_visual: status, data_vencimento: venc ? DA(venc) : null, dias_atraso: atraso, valor: 100, ...extra });

test("acompanhamento: situação da venda segue a regra do Dashboard", () => {
  assert.equal(situacaoDaVenda([FA(1, "paga"), FA(2, "paga_atraso"), FA(3, "paga"), FA(4, "pendente", "2027-01-10")]), "adimplente");
  assert.equal(situacaoDaVenda([FA(1, "paga"), FA(2, "atrasada", "2026-11-20", 20)]), "andamento"); // vencida há ≤30d
  assert.equal(situacaoDaVenda([FA(1, "paga"), FA(2, "atrasada", "2026-10-20", 51)]), "vencido");
  assert.equal(situacaoDaVenda([FA(1, "paga"), FA(2, "paga"), FA(3, "paga"), FA(4, "atrasada", "2026-10-01", 70)]), "vencido"); // vencida vence adimplente
  assert.equal(situacaoDaVenda([FA(1, "atrasada", "2026-01-01", 300, { churn: true })]), "churn");
  assert.equal(situacaoDaVenda([FA(1, "paga", null, 0, { churn: true, suspensao_fraude: true })]), "fraude");
  // status fora da regra (negociação, jurídico…) não contam como pagos nem como abertos
  assert.equal(situacaoDaVenda([FA(1, "negociacao", "2026-01-01", 300), FA(2, "paga"), FA(3, "paga")]), "andamento");
});

test("acompanhamento: ciclo M1–M3", () => {
  const c = cicloDaVenda([FA(1, "paga"), FA(2, "pendente", "2026-12-10"), FA(4, "pendente", "2027-02-10")], HJ);
  assert.deepEqual(c.map(e => e.estado), ["paga", "aberta", "inexistente"]); // vence hoje = em aberto
  const v = cicloDaVenda([FA(1, "atrasada", "2026-12-09", 1), FA(2, "pendente", "2027-01-10"), FA(3, "paga_atraso")], HJ);
  assert.deepEqual(v.map(e => e.estado), ["vencida", "aberta", "paga"]);
  assert.equal(cicloDaVenda([], HJ).length, 3);
});

test("acompanhamento: data embaixo do valor em aberto = a mais antiga, com tom", () => {
  assert.deepEqual(vencimentoEmAberto([], HJ), { data: null, tom: null, semData: false });
  assert.deepEqual(vencimentoEmAberto([{ data_vencimento: null }], HJ), { data: null, tom: null, semData: true });
  const r = vencimentoEmAberto([{ data_vencimento: DA("2027-01-10") }, { data_vencimento: DA("2026-11-10") }, { data_vencimento: null }], HJ);
  assert.equal(r.data.getDate(), 10); assert.equal(r.data.getMonth(), 10); assert.equal(r.tom, "vencido");
  assert.equal(vencimentoEmAberto([{ data_vencimento: DA("2026-12-10") }], HJ).tom, "hoje");
  assert.equal(vencimentoEmAberto([{ data_vencimento: DA("2026-12-15") }], HJ).tom, "futuro");
});

test("acompanhamento: contagem por situação", () => {
  const n = contarSituacoes([{ situacaoVenda: "adimplente" }, { situacaoVenda: "vencido" }, { situacaoVenda: "vencido" }]);
  assert.deepEqual(n, { adimplente: 1, andamento: 0, vencido: 2, churn: 0, fraude: 0 });
});

test("acompanhamento v1.3: coluna Em aberto mostra só a fatura em aberto mais antiga", () => {
  // exemplo do pedido: M1 paga, M2/M3/M4 em aberto → M2 (R$ 109,99, 10/10/2026)
  const fs = [FA(1, "paga", "2026-09-10", 0, { valor: 99.99 }), FA(2, "atrasada", "2026-10-10", 61, { valor: 109.99 }),
              FA(3, "atrasada", "2026-11-10", 30, { valor: 119.99 }), FA(4, "pendente", "2026-12-10", 0, { valor: 119.99 })];
  let r = faturaEmAbertoMaisAntiga(fs, HJ);
  assert.equal(r.valor, 109.99); assert.equal(r.data.getTime(), DA("2026-10-10").getTime()); assert.equal(r.tom, "vencido");
  // M2 paga → passa para a M3
  fs[1] = FA(2, "paga_atraso", "2026-10-10", 0, { valor: 109.99 });
  r = faturaEmAbertoMaisAntiga(fs, HJ); assert.equal(r.valor, 119.99); assert.equal(r.fatura.numero_fatura, 3);
  // só a vencer → a de vencimento mais próximo; vence hoje = "hoje"
  r = faturaEmAbertoMaisAntiga([FA(5, "pendente", "2027-01-10", 0, { valor: 50 }), FA(4, "pendente", "2026-12-10", 0, { valor: 40 })], HJ);
  assert.equal(r.valor, 40); assert.equal(r.tom, "hoje");
  // tudo pago → null (R$ 0,00 sem data)
  assert.equal(faturaEmAbertoMaisAntiga([FA(1, "paga", "2026-09-10"), FA(2, "paga_atraso", "2026-10-10")], HJ), null);
  // canceladas, não pagará, negociação e acordo não contam; promessa conta
  assert.equal(faturaEmAbertoMaisAntiga([FA(1, "cancelada", "2026-08-10"), FA(2, "nao_pagara", "2026-09-10"), FA(3, "negociacao", "2026-09-15")], HJ), null);
  r = faturaEmAbertoMaisAntiga([FA(1, "cancelada", "2026-08-10"), FA(2, "promessa", "2026-11-10", 30, { valor: 70 })], HJ);
  assert.equal(r.valor, 70);
  // não soma: várias vencidas → só a mais antiga
  r = faturaEmAbertoMaisAntiga([FA(3, "atrasada", "2026-11-10", 30, { valor: 10 }), FA(2, "atrasada", "2026-10-10", 61, { valor: 20 }), FA(1, "atrasada", "2026-09-10", 91, { valor: 30 })], HJ);
  assert.equal(r.valor, 30);
  // sem data vai para o fim; só sem data → semData
  r = faturaEmAbertoMaisAntiga([FA(2, "pendente", null, 0, { valor: 5 }), FA(3, "pendente", "2027-01-10", 0, { valor: 6 })], HJ); assert.equal(r.valor, 6);
  r = faturaEmAbertoMaisAntiga([FA(2, "pendente", null, 0, { valor: 5 })], HJ); assert.equal(r.semData, true); assert.equal(r.data, null);
  // valor desconhecido é mantido como null (não vira zero)
  r = faturaEmAbertoMaisAntiga([FA(2, "atrasada", "2026-10-10", 61, { valor: null })], HJ); assert.equal(r.valor, null);
});
