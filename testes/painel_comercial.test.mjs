// Testes das regras do Painel Executivo Comercial.
// Rodar:  node --test testes/        (Node 22.6+ lê o .ts direto)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  diaOperacional, somaDias, diasProdutivos, faseDoMes, calcularMeta, metaDoEscopo, serieDiaria, contarPorDia,
  eventosPropostas, eventosInstalacao, eventosBiometria, grupoDe, distribuicao, conversaoCoorte,
  criarIdentificador, categoriaDaEquipe, linhasVendedores, ordenarRanking, agregarEquipes, pontosDeAtencao,
  resolverPeriodo, periodoAnterior, contarNoIntervalo, fmtInt,
} from "../app/lib/painel_comercial.ts";

const HOJE = "2026-12-10"; // quinta-feira
const META = (valor, tipo = "instalacoes", extra = {}) => ({ competencia: "2026-12-01", pdv_id: null, equipe_comercial_id: null, tipo, valor, dias_semana: [1, 2, 3, 4, 5, 6], dias_nao_produtivos: [], ...extra });
const P = (id, extra = {}) => ({ id, created_at: "2026-12-02T13:00:00Z", data_proposta: "2026-12-02", vendedor: "ana@x.com", status_venda: "AGUARDANDO AUDITORIA", equipe_comercial_id: 7, pdv_id: 1, ...extra });

// ─── equipes, usuários e parceiros de teste ───
const EQUIPES = [
  { id: 7, nome: "GO TEAM", ativo: true, responsavel_usuario_id: 20 },
  { id: 9, nome: "LIDERANÇA", ativo: true, responsavel_usuario_id: 22 },
  { id: 10, nome: "INDICADOR", ativo: true },
  { id: 17, nome: "PARCEIRO", ativo: true, responsavel_usuario_id: 56 },
  { id: 2, nome: "COBRANÇA", ativo: true },
];
const USUARIOS = [
  { id: 1, email: "ana@x.com", nome: "Ana Lima", fila_id: 7 },
  { id: 2, email: "bia@x.com", nome: "Bia Souza", fila_id: 9 },
  { id: 3, email: "caio@x.com", nome: "Caio Reis", fila_id: null },          // sem equipe = indicação
  { id: 56, email: "emerson@grupounita.net.br", nome: "Emerson Parceiro", fila_id: 17 },
  { id: 57, email: "zeca@x.com", nome: "Zeca Parceiro Novo", fila_id: 7 },   // parceiro cadastrado, mas em equipe
  { id: 20, email: "sup@x.com", nome: "Supervisor GO", fila_id: 7 },
  { id: 22, email: "sup2@x.com", nome: "Supervisor Lid", fila_id: 9 },
  { id: 4, email: "cob@x.com", nome: "Cobrança", fila_id: 2 },
];
const PARCEIROS = [{ usuario_id: 56, apelidos: ["emerson", "emerson parceiro"], ativo: true }, { usuario_id: 57, apelidos: [], ativo: true }];
const ctx = (parceiros = PARCEIROS) => criarIdentificador({ usuarios: USUARIOS, equipes: EQUIPES, parceiros });

// ─── datas e fuso ───
test("fuso: venda às 22h de Brasília no último dia do mês fica nesse dia (não no seguinte)", () => {
  assert.equal(diaOperacional("2026-12-01T01:30:00Z"), "2026-11-30"); // 22h30 de 30/11 em Brasília
  assert.equal(diaOperacional("2026-12-01T03:00:00Z"), "2026-12-01");
  assert.equal(somaDias("2026-12-31", 1), "2027-01-01");
});

test("dias produtivos: segunda a sábado, sem feriados configurados", () => {
  assert.equal(diasProdutivos("2026-12").length, 27); // dez/2026: 31 dias, 4 domingos
  assert.equal(diasProdutivos("2026-12", [1, 2, 3, 4, 5, 6], ["2026-12-25"]).length, 26);
  assert.equal(diasProdutivos("2026-12", [1, 2, 3, 4, 5]).length, 23);
});

test("fase do mês", () => {
  assert.equal(faseDoMes("2026-12", HOJE), "corrente");
  assert.equal(faseDoMes("2026-11", HOJE), "encerrado");
  assert.equal(faseDoMes("2027-01", HOJE), "futuro");
});

// ─── meta ───
const dias = (obj) => new Map(Object.entries(obj));

test("meta de instalações: fórmulas com o dia atual fora da média", () => {
  // 01..09/dez: 8 dias produtivos encerrados (06 é domingo). 72 até ontem + 4 hoje.
  const c = calcularMeta({ mes: "2026-12", hoje: HOJE, meta: META(350), diasPorData: dias({ "2026-12-01": 10, "2026-12-05": 30, "2026-12-09": 32, "2026-12-10": 4 }) });
  assert.equal(c.realizado, 76);
  assert.equal(c.realizadoAteOntem, 72);
  assert.equal(c.hojeQtd, 4);
  assert.equal(c.diasTotal, 27);
  assert.equal(c.diasDecorridos, 8);
  assert.equal(c.diasRestantes, 19);
  assert.equal(c.mediaDiaria, 9);
  assert.equal(c.restante, 274);
  assert.ok(Math.abs(c.percentual - 21.714) < 0.01);
  assert.equal(c.ritmoNecessario, Math.ceil(274 / 19)); // 15 (arredonda para cima)
  assert.equal(c.projecao, 243);                          // 9 × 27
  assert.ok(Math.abs(c.esperadoAteAData - 350 * 8 / 27) < 1e-9);
  assert.ok(c.desvio < 0);
  assert.equal(c.situacao, "abaixo");
  assert.ok(Math.abs(c.metaDiariaPlanejada - 350 / 27) < 1e-9);
});

test("meta não configurada: nada de percentual fictício", () => {
  const c = calcularMeta({ mes: "2026-12", hoje: HOJE, meta: null, diasPorData: dias({ "2026-12-02": 5 }) });
  assert.equal(c.situacao, "sem_meta");
  assert.equal(c.percentual, null);
  assert.equal(c.ritmoNecessario, null);
  assert.equal(c.realizado, 5);
});

test("meta atingida e ultrapassada: percentual acima de 100 e restante zero", () => {
  const c = calcularMeta({ mes: "2026-12", hoje: HOJE, meta: META(50), diasPorData: dias({ "2026-12-02": 60 }) });
  assert.equal(c.situacao, "atingida");
  assert.equal(c.percentual, 120);
  assert.equal(c.restante, 0);
  assert.equal(c.ritmoNecessario, 0);
});

test("mês encerrado: dias restantes = 0, sem divisão por zero, projeção = realizado", () => {
  const c = calcularMeta({ mes: "2026-11", hoje: HOJE, meta: META(300, "instalacoes", { competencia: "2026-11-01" }), diasPorData: dias({ "2026-11-10": 287 }) });
  assert.equal(c.diasRestantes, 0);
  assert.equal(c.ritmoNecessario, null);
  assert.equal(c.projecao, 287);
  assert.equal(c.situacao, "nao_atingida");
});

test("mês futuro: não iniciado, ritmo = meta ÷ dias produtivos", () => {
  const c = calcularMeta({ mes: "2027-01", hoje: HOJE, meta: META(260, "instalacoes", { competencia: "2027-01-01" }), diasPorData: new Map() });
  assert.equal(c.situacao, "nao_iniciado");
  assert.equal(c.diasDecorridos, 0);
  assert.equal(c.mediaDiaria, null);
  assert.equal(c.projecao, null);
  assert.equal(c.ritmoNecessario, Math.ceil(260 / c.diasTotal));
});

test("meta sem dias produtivos: situação explícita, sem dividir por zero", () => {
  const c = calcularMeta({ mes: "2026-12", hoje: HOJE, meta: META(100, "instalacoes", { dias_semana: [7], dias_nao_produtivos: ["2026-12-06", "2026-12-13", "2026-12-20", "2026-12-27"] }), diasPorData: new Map() });
  assert.equal(c.situacao, "sem_dias");
  assert.equal(c.metaDiariaPlanejada, null);
});

test("primeiro dia do mês: sem média (nenhum dia encerrado)", () => {
  const c = calcularMeta({ mes: "2026-12", hoje: "2026-12-01", meta: META(350), diasPorData: dias({ "2026-12-01": 3 }) });
  assert.equal(c.situacao, "inicio");
  assert.equal(c.mediaDiaria, null);
  assert.equal(c.realizado, 3);
});

test("evento com data futura fica fora do realizado e é sinalizado", () => {
  const c = calcularMeta({ mes: "2026-12", hoje: HOJE, meta: META(350), diasPorData: dias({ "2026-12-02": 5, "2026-12-20": 2 }) });
  assert.equal(c.realizado, 5);
  assert.equal(c.eventosFuturos, 2);
});

test("histórico de metas: meta de um mês não vale para outro, nem herda escopo", () => {
  const metas = [META(350), META(300, "biometria_ok", { competencia: "2026-11-01" }), META(120, "instalacoes", { pdv_id: 3 })];
  assert.equal(metaDoEscopo(metas, "2026-12", null, null).valor, 350);
  assert.equal(metaDoEscopo(metas, "2026-11", null, null).tipo, "biometria_ok");
  assert.equal(metaDoEscopo(metas, "2026-10", null, null), null);
  assert.equal(metaDoEscopo(metas, "2026-12", 3, null).valor, 120);
  assert.equal(metaDoEscopo(metas, "2026-12", 1, null), null, "PDV sem meta própria não herda a geral");
});

// ─── eventos ───
test("instalação: só INSTALADA/BACKLOG com data de instalação (regra oficial da comissão)", () => {
  const evs = eventosInstalacao([
    P(1, { status_venda: "INSTALADA", data_instalacao: "2026-12-03" }),
    P(2, { status_venda: "BACKLOG", data_instalacao: "2026-12-04" }),
    P(3, { status_venda: "CHURN", data_instalacao: "2026-12-04" }),         // churn posterior: sai
    P(4, { status_venda: "CANCELADA INTERNAMENTE", data_instalacao: "2026-12-05" }),
    P(5, { status_venda: "INSTALADA", data_instalacao: null }),            // sem data: sem competência
    P(6, { status_venda: "INSTALADA", data_instalacao: "2026-11-30", data_proposta: "2026-11-20" }),
  ]);
  assert.deepEqual(evs.map(e => e.proposta.id), [1, 2, 6]);
  assert.equal(contarNoIntervalo(evs, "2026-12-01", "2026-12-31"), 2, "instalação de 30/11 é de novembro, mesmo cadastrada em novembro");
});

test("instalação conta pela data de instalação, não pela data de cadastro", () => {
  const evs = eventosInstalacao([P(1, { status_venda: "INSTALADA", data_proposta: "2026-11-25", data_instalacao: "2026-12-01" })]);
  assert.equal(evs[0].dia, "2026-12-01");
});

test("propostas cadastradas: data da venda, sem excluídas", () => {
  const evs = eventosPropostas([P(1), P(2, { status_venda: "EXCLUÍDA" }), P(3, { data_proposta: null, created_at: "2026-12-01T02:00:00Z" })]);
  assert.deepEqual(evs.map(e => [e.proposta.id, e.dia]), [[1, "2026-12-02"], [3, "2026-11-30"]]);
});

test("biometria OK: primeira entrada na etapa aprovada; continua contando após instalar ou cancelar", () => {
  const props = new Map([
    [1, P(1, { status_venda: "INSTALADA" })],
    [2, P(2, { status_venda: "CANCELADA EXTERNAMENTE" })],
    [3, P(3, { status_venda: "AGUARDANDO INSTALAÇÃO" })],
    [4, P(4, { status_venda: "AGUARDANDO INSTALAÇÃO" })],
    [5, P(5, { status_venda: "EXCLUÍDA" })],
  ]);
  const logs = [
    { proposta_id: 1, created_at: "2026-12-03T14:00:00Z", de: "AGUARDANDO BIOMETRIA", para: "AGUARDANDO INSTALAÇÃO" },
    { proposta_id: 1, created_at: "2026-12-06T14:00:00Z", de: "AGUARDANDO INSTALAÇÃO", para: "INSTALADA" },   // não é nova biometria
    { proposta_id: 2, created_at: "2026-12-04T14:00:00Z", de: "AGUARDANDO AUDITORIA", para: "AGUARDANDO INSTALAÇÃO" },
    { proposta_id: 2, created_at: "2026-12-05T14:00:00Z", de: "AGUARDANDO INSTALAÇÃO", para: "CANCELADA EXTERNAMENTE" },
    // vai e volta: conta só a primeira vez
    { proposta_id: 3, created_at: "2026-12-02T14:00:00Z", de: "AGUARDANDO BIOMETRIA", para: "AGUARDANDO INSTALAÇÃO" },
    { proposta_id: 3, created_at: "2026-12-03T14:00:00Z", de: "AGUARDANDO INSTALAÇÃO", para: "AGUARDANDO BIOMETRIA" },
    { proposta_id: 3, created_at: "2026-12-08T14:00:00Z", de: "AGUARDANDO BIOMETRIA", para: "AGUARDANDO INSTALAÇÃO" },
    // aprovada em novembro: retorno em dezembro não conta de novo
    { proposta_id: 4, created_at: "2026-12-09T14:00:00Z", de: "AGUARDANDO BIOMETRIA", para: "AGUARDANDO INSTALAÇÃO" },
    { proposta_id: 5, created_at: "2026-12-09T14:00:00Z", de: "AGUARDANDO BIOMETRIA", para: "AGUARDANDO INSTALAÇÃO" },
  ];
  const evs = eventosBiometria(logs, props, new Set([4]));
  assert.deepEqual(evs.map(e => [e.proposta.id, e.dia]).sort(), [[1, "2026-12-03"], [2, "2026-12-04"], [3, "2026-12-02"]]);
});

test("biometria OK na virada do mês: 23h de 30/11 em Brasília é novembro", () => {
  const props = new Map([[1, P(1, { status_venda: "AGUARDANDO INSTALAÇÃO" })]]);
  const evs = eventosBiometria([{ proposta_id: 1, created_at: "2026-12-01T02:10:00Z", de: "AGUARDANDO BIOMETRIA", para: "AGUARDANDO INSTALAÇÃO" }], props, new Set());
  assert.equal(evs[0].dia, "2026-11-30");
});

// ─── carteira ───
test("carteira: grupos mutuamente exclusivos, soma = total, excluídas fora do total", () => {
  const props = [
    P(1, { status_venda: "INSTALADA" }), P(2, { status_venda: "BACKLOG" }), P(3, { status_venda: "AGUARDANDO INSTALAÇÃO" }),
    P(4, { status_venda: "CHURN VOLUNTÁRIO" }), P(5, { status_venda: "REPROVADA" }), P(6, { status_venda: "EXCLUÍDA" }),
    P(7, { status_venda: "EM TRATATIVA" }), P(8, { status_venda: "FRAUDE INST" }), P(9, { status_venda: "AUDITADA" }),
  ];
  const d = distribuicao(props);
  assert.equal(d.total, 8);
  assert.equal(d.excluidas, 1);
  const soma = Object.entries(d.grupos).filter(([g]) => g !== "EXCLUIDA").reduce((s, [, n]) => s + n, 0);
  assert.equal(soma, d.total);
  assert.equal(d.grupos.INSTALADA, 2, "BACKLOG conta como instalada (regra oficial)");
  assert.equal(d.grupos.CHURN, 1, "churn voluntário é churn (antes caía em pendentes)");
  assert.deepEqual(d.statusOutros, { "FRAUDE INST": 1 });
  assert.equal(conversaoCoorte(d), 2 / 8);
  assert.equal(grupoDe("  aguardando   instalação "), "AGUARDANDO_INST");
});

// ─── elegibilidade ───
test("categoria das equipes: provisória pelo nome; definitiva pela coluna", () => {
  assert.deepEqual(categoriaDaEquipe({ nome: "INDICADOR" }), { categoria: "indicacao", provisoria: true });
  assert.deepEqual(categoriaDaEquipe({ nome: "COBRANÇA" }), { categoria: "nao_comercial", provisoria: true });
  assert.deepEqual(categoriaDaEquipe({ nome: "KAIRÓS TEAM" }), { categoria: "equipe", provisoria: true });
  assert.deepEqual(categoriaDaEquipe({ nome: "QUALQUER", categoria_comercial: "parceiro" }), { categoria: "parceiro", provisoria: false });
});

test("elegibilidade: Emerson (por id e por apelido), outro parceiro, indicação e sem equipe ficam fora", () => {
  const id = ctx();
  assert.equal(id.pessoa("ana@x.com").elegivel, true);
  assert.equal(id.pessoa("ANA LIMA").elegivel, true, "identifica também pelo nome, como o gatilho do banco");
  assert.equal(id.pessoa("emerson@grupounita.net.br").motivo, "parceiro");
  assert.equal(id.pessoa("Emerson Parceiro").motivo, "parceiro");
  assert.equal(id.pessoa("emerson").motivo, "parceiro", "apelido histórico do parceiro");
  assert.equal(id.pessoa("zeca@x.com").motivo, "parceiro", "parceiro cadastrado mesmo estando numa equipe");
  assert.equal(id.pessoa("caio@x.com").motivo, "sem_equipe");
  assert.equal(id.pessoa("FERNANDO ANAPOLIS").motivo, "sem_cadastro");
  assert.equal(id.pessoa("cob@x.com").motivo, "equipe_nao_comercial");
});

test("sem a tabela de parceiros: usa a categoria 'parceiro' da equipe (Emerson continua fora)", () => {
  const id = ctx(null);
  assert.equal(id.pessoa("emerson@grupounita.net.br").elegivel, false);
  assert.equal(id.pessoa("zeca@x.com").elegivel, true, "sem cadastro de parceiro, não há como saber");
});

// ─── ranking / Top 10 / equipes ───
function baseCom(lista) {
  const instPeriodo = eventosInstalacao(lista).filter(e => e.dia >= "2026-12-01");
  return { propostasPeriodo: lista, bioPeriodo: [], instPeriodo, aguardandoAtual: lista.filter(p => grupoDe(p.status_venda) === "AGUARDANDO_INST") };
}

test("ranking: exclui parceiros e indicações ANTES de limitar; vendas deles seguem nos totais", () => {
  const lista = [];
  let n = 1;
  const inst = (vend, qtd) => { for (let i = 0; i < qtd; i++) lista.push(P(n++, { vendedor: vend, status_venda: "INSTALADA", data_instalacao: "2026-12-03" })); };
  inst("emerson@grupounita.net.br", 30); inst("FERNANDO ANAPOLIS", 20); inst("caio@x.com", 15); inst("ana@x.com", 5); inst("bia@x.com", 7);
  const id = ctx();
  const r = ordenarRanking(linhasVendedores(baseCom(lista), id), "instalacoes");
  assert.deepEqual(r.map(l => l.nome), ["Bia Souza", "Ana Lima"]);
  assert.equal(eventosInstalacao(lista).length, 77, "totais gerais mantêm parceiros e indicações");
});

test("ranking: limite de 10, desempate determinístico e consistência com o Top 10", () => {
  const usuarios = [...USUARIOS];
  const lista = [];
  let n = 1;
  for (let v = 0; v < 14; v++) {
    usuarios.push({ id: 100 + v, email: `v${v}@x.com`, nome: `Vendedor ${String.fromCharCode(78 - (v % 5))}${v}`, fila_id: 7 });
    for (let i = 0; i < (v % 4) + 1; i++) lista.push(P(n++, { vendedor: `v${v}@x.com`, status_venda: "INSTALADA", data_instalacao: "2026-12-04" }));
  }
  const id = criarIdentificador({ usuarios, equipes: EQUIPES, parceiros: PARCEIROS });
  const linhas = linhasVendedores(baseCom(lista), id);
  const r1 = ordenarRanking(linhas, "instalacoes"), r2 = ordenarRanking([...linhas].reverse(), "instalacoes");
  assert.equal(r1.length, 10);
  assert.deepEqual(r1.map(l => l.chave), r2.map(l => l.chave), "mesma ordem independente da entrada");
  for (let i = 1; i < r1.length; i++) {
    assert.ok(r1[i - 1].instalacoes > r1[i].instalacoes || (r1[i - 1].instalacoes === r1[i].instalacoes && r1[i - 1].nome.localeCompare(r1[i].nome, "pt-BR") <= 0));
  }
  assert.equal(ordenarRanking(linhas.slice(0, 3), "instalacoes").length, 3, "menos de 10: mostra só os existentes");
});

test("ranking por biometria OK usa os eventos de biometria", () => {
  const p1 = P(1, { vendedor: "ana@x.com", status_venda: "AGUARDANDO INSTALAÇÃO" });
  const p2 = P(2, { vendedor: "bia@x.com", status_venda: "INSTALADA", data_instalacao: "2026-12-05" });
  const base = { propostasPeriodo: [p1, p2], bioPeriodo: [{ proposta: p1, dia: "2026-12-03" }], instPeriodo: [{ proposta: p2, dia: "2026-12-05" }], aguardandoAtual: [p1] };
  const linhas = linhasVendedores(base, ctx());
  assert.deepEqual(ordenarRanking(linhas, "biometria_ok").map(l => l.nome), ["Ana Lima"]);
  assert.deepEqual(ordenarRanking(linhas, "instalacoes").map(l => l.nome), ["Bia Souza"]);
  assert.equal(linhas.find(l => l.nome === "Ana Lima").aguardandoInstalacao, 1);
});

test("equipes: venda atribuída à equipe gravada na proposta; parceiros e indicações em canais separados; sem meta = sem percentual", () => {
  const lista = [
    P(1, { vendedor: "ana@x.com", equipe_comercial_id: 9, status_venda: "INSTALADA", data_instalacao: "2026-12-03" }), // vendedora transferida depois: venda fica na equipe da época
    P(2, { vendedor: "bia@x.com", equipe_comercial_id: 9, status_venda: "CANCELADA" }),
    P(3, { vendedor: "emerson", equipe_comercial_id: 10, status_venda: "INSTALADA", data_instalacao: "2026-12-03" }),
    P(4, { vendedor: "FERNANDO", equipe_comercial_id: 10, status_venda: "AGUARDANDO INSTALAÇÃO" }),
    P(5, { vendedor: "ana@x.com", equipe_comercial_id: 7, status_venda: "INSTALADA", data_instalacao: "2026-12-04" }),
  ];
  const metas = [META(10, "instalacoes", { equipe_comercial_id: 7 })];
  const r = agregarEquipes({
    base: baseCom(lista), id: ctx(), equipes: EQUIPES, usuarios: USUARIOS,
    metasEquipe: (eid) => metaDoEscopo(metas, "2026-12", null, eid),
    realizadoMesEquipe: () => 1,
  });
  const lid = r.equipes.find(e => e.equipeId === 9), go = r.equipes.find(e => e.equipeId === 7);
  assert.equal(lid.propostas, 2);
  assert.equal(lid.instalacoes, 1);
  assert.equal(lid.canceladas, 1);
  assert.equal(lid.supervisor, "Supervisor Lid");
  assert.equal(lid.meta, null);
  assert.equal(lid.percentualMeta, null, "sem meta: sem percentual fictício");
  assert.equal(go.percentualMeta, 10);
  assert.equal(r.canais.find(c => c.canal === "parceiro").instalacoes, 1);
  assert.equal(r.canais.find(c => c.canal === "indicacao").aguardandoInstalacao, 1);
  const somaInst = r.equipes.reduce((s, e) => s + e.instalacoes, 0) + r.canais.reduce((s, c) => s + c.instalacoes, 0);
  assert.equal(somaInst, 3, "equipes + canais conciliam com o total geral");
  assert.ok(!r.equipes.some(e => e.equipeId === 10 || e.equipeId === 17 || e.equipeId === 2), "só equipes comerciais");
});

// ─── períodos e filtros ───
test("períodos: mês, semana, trimestre, personalizado e mesmo período do mês anterior", () => {
  const mes = resolverPeriodo("mes", HOJE, { mes: "2026-12" });
  assert.deepEqual([mes.de, mes.ate, mes.mesReferencia], ["2026-12-01", "2026-12-31", "2026-12"]);
  assert.deepEqual(periodoAnterior(mes, HOJE), { de: "2026-11-01", ate: "2026-11-10" }, "mês em andamento compara até o mesmo dia");
  const nov = resolverPeriodo("mes", HOJE, { mes: "2026-11" });
  assert.deepEqual(periodoAnterior(nov, HOJE), { de: "2026-10-01", ate: "2026-10-30" });
  const mar = resolverPeriodo("mes", "2027-03-31", { mes: "2027-03" });
  assert.deepEqual(periodoAnterior(mar, "2027-03-31"), { de: "2027-02-01", ate: "2027-02-28" }, "fevereiro mais curto");
  assert.equal(resolverPeriodo("semana", HOJE).de, "2026-12-07");
  assert.equal(resolverPeriodo("trimestre", HOJE).de, "2026-10-01");
  const pers = resolverPeriodo("personalizado", HOJE, { de: "2026-11-20", ate: "2026-11-05" });
  assert.deepEqual([pers.de, pers.ate, pers.mesReferencia], ["2026-11-05", "2026-11-20", "2026-11"]);
  assert.equal(periodoAnterior(resolverPeriodo("mes", HOJE, { mes: "2027-01" }), HOJE), null, "período futuro não compara");
});

// ─── gráfico ───
test("produção diária: um ponto por dia; futuro ≠ zero; média sem o dia de hoje; melhor dia", () => {
  const s = serieDiaria("2026-12", HOJE, dias({ "2026-12-01": 5, "2026-12-02": 0, "2026-12-08": 14, "2026-12-10": 2 }), { metaDiaria: 11 });
  assert.equal(s.pontos.length, 31);
  assert.equal(s.pontos.find(p => p.dia === "2026-12-15").valor, null);
  assert.equal(s.pontos.find(p => p.dia === "2026-12-15").futuro, true);
  assert.equal(s.pontos.find(p => p.dia === "2026-12-03").valor, 0);
  assert.equal(s.total, 21);
  assert.equal(s.hoje, 2);
  assert.deepEqual(s.melhor, { dia: "2026-12-08", valor: 14 });
  assert.equal(s.pontos.find(p => p.dia === "2026-12-08").acimaDaMeta, true);
  assert.equal(s.media, 19 / 8);
  const nov = serieDiaria("2026-11", HOJE, dias({ "2026-11-30": 3 }));
  assert.equal(nov.hoje, null, "mês encerrado não tem 'hoje'");
  assert.ok(nov.pontos.every(p => !p.futuro));
  assert.equal(contarPorDia([{ dia: "2026-12-01" }, { dia: "2026-12-01" }]).get("2026-12-01"), 2);
});

// ─── pontos de atenção ───
test("pontos de atenção: só com dados, no máximo 3, críticos primeiro", () => {
  const calc = calcularMeta({ mes: "2026-12", hoje: HOJE, meta: META(350), diasPorData: dias({ "2026-12-05": 72, "2026-12-10": 4 }) });
  const a = pontosDeAtencao({
    calc, tipo: "instalacoes", aguardandoInstalacao: 36, cancelAtual: 44, cancelAnterior: 30, propostasAtual: 164, propostasAnterior: 170,
    equipesAbaixo: [{ nome: "GO TEAM", percentual: 10 }], fmt: fmtInt,
  });
  assert.equal(a.length, 3);
  assert.equal(a[0].id, "carteira");
  assert.equal(a[0].nivel, "critico");
  const semMeta = pontosDeAtencao({ calc: calcularMeta({ mes: "2026-12", hoje: HOJE, meta: null, diasPorData: new Map() }), tipo: null, aguardandoInstalacao: 36, cancelAtual: 10, cancelAnterior: 20, propostasAtual: 100, propostasAnterior: 100, equipesAbaixo: [], fmt: fmtInt });
  assert.deepEqual(semMeta, [], "sem meta e cancelamentos menores: nenhum alerta inventado");
});
