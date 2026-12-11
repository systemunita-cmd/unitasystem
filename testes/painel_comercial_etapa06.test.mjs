// Etapa 06 — escopo de acesso do painel, independência entre indicadores executivos e ranking,
// e falha fechada quando o escopo ou a função de ranking agregado não existem.
// Rodar: node --test testes/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("data:text/javascript," + encodeURIComponent(`
export async function resolve(spec, ctx, next) {
  try { return await next(spec, ctx); }
  catch (e) { if (spec.startsWith(".") && !/\\.[cm]?[jt]s$/.test(spec)) return next(spec + ".ts", ctx); throw e; }
}`), import.meta.url);

process.env.NEXT_PUBLIC_SUPABASE_URL = "http://postgrest.falso";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "chave-de-teste";

const { montarEscopo, vendaNoEscopo, filtroEscopoPostgrest, descreverEscopo } = await import("../app/lib/escopo_painel.ts");
const { criarIdentificador, eventosInstalacao, linhasVendedores, ordenarRanking, agregarEquipes, distribuicao } = await import("../app/lib/painel_comercial.ts");
const { PostgrestClient } = await import("@supabase/postgrest-js");
const { filtroPropostasJanela } = await import("../app/crm/dashboard/_lib/consultas.ts");

// ─── cadastro de teste ───────────────────────────────────────────────────────
const EQUIPES = [
  { id: 7, nome: "GO TEAM", ativo: true, equipe_id: 1 },
  { id: 9, nome: "LIDERANÇA", ativo: true, equipe_id: 3 },
  { id: 17, nome: "PARCEIRO", ativo: true, equipe_id: 1 },
];
const USUARIOS = [
  { id: 1, email: "ana@x.com", nome: "Ana Lima", fila_id: 7 },
  { id: 2, email: "bia@x.com", nome: "Bia Souza", fila_id: 9 },
  { id: 3, email: "caio@x.com", nome: "Caio Reis", fila_id: null },              // sem equipe = indicação
  { id: 56, email: "emerson@grupounita.net.br", nome: "Emerson Parceiro", fila_id: 17 },
];
const PARCEIROS = [{ usuario_id: 56, apelidos: ["emerson"], ativo: true }];
const id = criarIdentificador({ usuarios: USUARIOS, equipes: EQUIPES, parceiros: PARCEIROS });

let seq = 0;
const venda = (v, pdv, extra = {}) => ({ id: ++seq, created_at: "2026-12-02T12:00:00Z", data_proposta: "2026-12-02", data_instalacao: "2026-12-05",
  status_venda: "INSTALADA", vendedor: v, criado_por: v, pdv_id: pdv, equipe_id_criador: pdv, equipe_comercial_id: null, ...extra });
// PDV 1: Ana (equipe), Emerson (parceiro), Caio (indicação). PDV 3: Bia (equipe).
// equipe_comercial_id = fila registrada na venda (é por ela que o painel atribui equipe/canal)
const VENDAS = [
  venda("ana@x.com", 1, { equipe_comercial_id: 7 }), venda("ana@x.com", 1, { equipe_comercial_id: 7 }),
  venda("emerson@grupounita.net.br", 1, { equipe_comercial_id: 17 }), venda("emerson@grupounita.net.br", 1, { equipe_comercial_id: 17 }), venda("emerson@grupounita.net.br", 1, { equipe_comercial_id: 17 }),
  venda("caio@x.com", 1),
  venda("bia@x.com", 3, { equipe_comercial_id: 9 }), venda("bia@x.com", 3, { equipe_comercial_id: 9 }),
];

const ESC_GERENTE_PDV1 = montarEscopo({ adminOuDono: false, mapa: { vendas_equipe: true }, email: "gerente@x.com",
  registro: { email: "gerente@x.com", nome: "Gerente Um", ativo: true, equipe_id: 1, equipes_acesso: [] } });

// ─── montarEscopo ────────────────────────────────────────────────────────────
test("escopo: admin/dono e mapa vendas_todas veem tudo", () => {
  assert.deepEqual(montarEscopo({ adminOuDono: true, mapa: null, email: "x@x.com", registro: null }), { tipo: "tudo" });
  assert.deepEqual(montarEscopo({ adminOuDono: false, mapa: { vendas_todas: true }, email: "x@x.com", registro: null }), { tipo: "tudo" });
});

test("escopo: falha fechada sem e-mail, sem cadastro ou com usuário inativo", () => {
  assert.equal(montarEscopo({ adminOuDono: false, mapa: { vendas_equipe: true }, email: "", registro: { equipe_id: 1 } }).tipo, "nada");
  assert.equal(montarEscopo({ adminOuDono: false, mapa: { vendas_equipe: true }, email: "a@x.com", registro: null }).tipo, "nada");
  assert.equal(montarEscopo({ adminOuDono: false, mapa: { vendas_equipe: true }, email: "a@x.com", registro: { ativo: false, equipe_id: 1 } }).tipo, "nada");
});

test("escopo: PDV só com vendas_equipe, fila só com vendas_fila (cadastro não amplia sem a permissão)", () => {
  const reg = { email: "S@X.com ", nome: " Sup ", ativo: true, equipe_id: "1", equipes_acesso: [3, "3", null], fila_id: 7, filas_acesso: ["9"] };
  assert.deepEqual(montarEscopo({ adminOuDono: false, mapa: {}, email: "S@X.com", registro: reg }), { tipo: "restrito", identidades: ["s@x.com", "sup"], pdvs: [], filas: [] });
  assert.deepEqual(montarEscopo({ adminOuDono: false, mapa: { vendas_equipe: true, vendas_fila: true }, email: "s@x.com", registro: reg }),
    { tipo: "restrito", identidades: ["s@x.com", "sup"], pdvs: [1, 3], filas: [7, 9] });
});

test("escopo: regra igual à policy seg_proposta_select (dono, PDV, fila; maiúsculas e espaços ignorados)", () => {
  const esc = { tipo: "restrito", identidades: ["eu@x.com", "eu nome"], pdvs: [1], filas: [9] };
  assert.equal(vendaNoEscopo({ vendedor: " EU@x.com " }, esc), true, "vendedor = e-mail");
  assert.equal(vendaNoEscopo({ vendedor: "Eu Nome" }, esc), true, "vendedor = nome");
  assert.equal(vendaNoEscopo({ vendedor: "outro", criado_por: "eu@x.com" }, esc), true, "lançada por mim");
  assert.equal(vendaNoEscopo({ vendedor: "outro", pdv_id: 1 }, esc), true);
  assert.equal(vendaNoEscopo({ vendedor: "outro", pdv_id: null, equipe_id_criador: "1" }, esc), true);
  assert.equal(vendaNoEscopo({ vendedor: "outro", equipe_comercial_id: 9 }, esc), true);
  assert.equal(vendaNoEscopo({ vendedor: "outro", pdv_id: 3, equipe_comercial_id: 7 }, esc), false, "outro PDV e outra fila");
  assert.equal(vendaNoEscopo({ vendedor: "outro", pdv_id: null, equipe_id_criador: null }, esc), false, "nulos não casam com nada");
  assert.equal(vendaNoEscopo({ vendedor: "eu@x.com" }, { tipo: "nada", motivo: "x" }), false);
});

// ─── filtro da consulta (mesmo cliente do navegador) ─────────────────────────
const cliente = new PostgrestClient("http://postgrest.falso/rest/v1");

test("consulta: escopo vai junto com a janela num único or; tudo = sem filtro; nada = não consulta", () => {
  assert.equal(filtroEscopoPostgrest({ tipo: "tudo" }), null);
  assert.throws(() => filtroEscopoPostgrest({ tipo: "nada", motivo: "x" }), /não consultar/);
  const f = filtroEscopoPostgrest(ESC_GERENTE_PDV1);
  const janela = filtroPropostasJanela("2026-12-01", "2026-12-31", "2027-01-01T00:00:00-03:00");
  const q = cliente.from("proposta").select("id").or(`and(or(${janela}),or(${f}))`);
  const or = q.url.searchParams.getAll("or");
  assert.equal(or.length, 1, "um só parâmetro or (dois .or() não se combinam com segurança)");
  assert.match(or[0], /^\(and\(or\(.*data_proposta.*\),or\(criado_por\.ilike\."gerente@x\.com".*pdv_id\.in\.\(1\),equipe_id_criador\.in\.\(1\)\)\)\)$/);
});

test("consulta: curingas e aspas do e-mail/nome são escapados (ilike não vira padrão)", () => {
  const f = filtroEscopoPostgrest({ tipo: "restrito", identidades: ["a_b%c@x.com", 'nome "aspas"'], pdvs: [], filas: [] });
  assert.ok(f.includes('criado_por.ilike."a\\\\_b\\\\%c@x.com"'), f);
  assert.ok(f.includes('vendedor.ilike."nome \\"aspas\\""'), f);
  assert.ok(!/pdv_id|equipe_comercial_id/.test(f), "sem permissão de PDV/fila não filtra por eles");
});

// ─── independência: operação × ranking ───────────────────────────────────────
const base = props => ({ propostasPeriodo: props, bioPeriodo: [], instPeriodo: eventosInstalacao(props), aguardandoAtual: [] });

test("independência: indicadores somam parceiros e indicações; ranking só vendedores de equipe", () => {
  const noEscopo = VENDAS.filter(v => vendaNoEscopo(v, { tipo: "tudo" }));
  const b = base(noEscopo);
  assert.equal(b.instPeriodo.length, 8, "KPI de instalações: todas as vendas da operação");
  assert.equal(distribuicao(b.propostasPeriodo).total, 8, "carteira: todas as vendas");
  const rank = ordenarRanking(linhasVendedores(b, id), "instalacoes", 10);
  assert.deepEqual(rank.map(l => l.nome).sort(), ["Ana Lima", "Bia Souza"], "Emerson (parceiro) e Caio (indicação) fora do ranking");
  assert.equal(rank.reduce((a, l) => a + l.instalacoes, 0), 4, "ranking soma só a produção dos elegíveis");
  const eq = agregarEquipes({ base: b, id, equipes: EQUIPES.filter(e => e.id !== 17), usuarios: USUARIOS, metasEquipe: () => null, realizadoMesEquipe: () => 0 });
  const somaEquipes = eq.equipes.reduce((a, e) => a + e.instalacoes, 0);
  const somaCanais = eq.canais.reduce((a, c) => a + c.instalacoes, 0);
  assert.equal(somaEquipes + somaCanais, 8, "equipes + canais = total da operação");
  assert.equal(eq.canais.find(c => c.canal === "parceiro").instalacoes, 3);
  assert.equal(eq.canais.find(c => c.canal === "indicacao").instalacoes, 1);
});

test("independência: tirar um vendedor do ranking (virar parceiro) não muda os totais da operação", () => {
  const idSemAna = criarIdentificador({ usuarios: USUARIOS, equipes: EQUIPES, parceiros: [...PARCEIROS, { usuario_id: 1, apelidos: [], ativo: true }] });
  const b = base(VENDAS);
  assert.equal(b.instPeriodo.length, 8, "o total não depende do identificador de ranking");
  assert.equal(ordenarRanking(linhasVendedores(b, idSemAna), "instalacoes", 10).some(l => l.nome === "Ana Lima"), false);
  assert.equal(ordenarRanking(linhasVendedores(b, id), "instalacoes", 10).some(l => l.nome === "Ana Lima"), true);
});

test("independência: escopo restrito inclui parceiro e indicação do próprio PDV e exclui outro PDV", () => {
  const vis = VENDAS.filter(v => vendaNoEscopo(v, ESC_GERENTE_PDV1));
  assert.equal(vis.length, 6, "PDV 1: Ana 2 + Emerson 3 + Caio 1");
  assert.ok(vis.every(v => v.pdv_id === 1));
  assert.equal(eventosInstalacao(vis).length, 6, "indicadores do gerente incluem os canais do PDV dele");
  // a regra NÃO recebe a lista do ranking público: mesma resposta qualquer que seja ela
  assert.equal(vendaNoEscopo.length, 2);
});

test("descrição do escopo para o aviso da tela", () => {
  assert.equal(descreverEscopo({ tipo: "tudo" }, String, String), "toda a operação");
  assert.equal(descreverEscopo(ESC_GERENTE_PDV1, n => `PDV ${n}`, String), "suas vendas e o PDV PDV 1");
});
