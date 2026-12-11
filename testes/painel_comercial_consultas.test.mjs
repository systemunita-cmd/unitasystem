// Regressão do erro "invalid input syntax for type json" no /crm/dashboard (10/12/2026).
// Causa: supabase-js 2.x serializa .contains(col, ARRAY) como literal de ARRAY do Postgres
// (`cs.{[object Object]}`); a coluna proposta_logs.detalhes é jsonb → 22P02.
// Estes testes montam as consultas com o MESMO cliente usado no navegador e simulam o
// PostgREST (validando o JSON como o Postgres faz) para exercitar carregar.ts de ponta a ponta.
// Rodar: node --test testes/
import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

// imports relativos sem extensão (padrão do Next) → tenta ".ts"
register("data:text/javascript," + encodeURIComponent(`
export async function resolve(spec, ctx, next) {
  try { return await next(spec, ctx); }
  catch (e) { if (spec.startsWith(".") && !/\\.[cm]?[jt]s$/.test(spec)) return next(spec + ".ts", ctx); throw e; }
}`), import.meta.url);

process.env.NEXT_PUBLIC_SUPABASE_URL = "http://postgrest.falso";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "chave-de-teste";

const { PostgrestClient } = await import("@supabase/postgrest-js");
const { JSON_LOG_STATUS, filtroPropostasJanela, soLogsDeStatus } = await import("../app/crm/dashboard/_lib/consultas.ts");

const cliente = new PostgrestClient("http://postgrest.falso/rest/v1");

test("regressão: filtro de logs de status vai como JSON válido (não literal de array)", () => {
  const q = soLogsDeStatus(cliente.from("proposta_logs").select("id"));
  const v = q.url.searchParams.get("detalhes");
  assert.equal(v, 'cs.[{"campo":"status_venda"}]');
  assert.deepEqual(JSON.parse(v.slice(3)), [{ campo: "status_venda" }]);
  assert.equal(q.url.searchParams.get("acao"), "eq.editou");
});

test("documenta a causa: contains() com array gera literal inválido para jsonb", () => {
  const q = cliente.from("proposta_logs").select("id").contains("detalhes", [{ campo: "status_venda" }]);
  const v = q.url.searchParams.get("detalhes");
  assert.equal(v, "cs.{[object Object]}");
  assert.throws(() => JSON.parse(v.slice(3)));
  assert.equal(JSON_LOG_STATUS, '[{"campo":"status_venda"}]');
});

test("filtro de propostas da janela: datas validadas e fuso de Brasília", () => {
  const f = filtroPropostasJanela("2026-11-01", "2026-12-10", "2026-12-11T00:00:00-03:00");
  assert.match(f, /and\(data_proposta\.gte\.2026-11-01,data_proposta\.lte\.2026-12-10\)/);
  assert.match(f, /created_at\.gte\.2026-11-01T00:00:00-03:00,created_at\.lt\.2026-12-11T00:00:00-03:00/);
  assert.match(f, /and\(data_instalacao\.gte\.2026-11-01,data_instalacao\.lte\.2026-12-10\)/);
  assert.throws(() => filtroPropostasJanela("2026-11-01),id.gt.(0", "2026-12-10", "x"), /Período inválido/);
});

// ─── PostgREST simulado ───────────────────────────────────────────────────────
const PROPOSTAS = [
  { id: 1, created_at: "2026-12-02T13:00:00Z", updated_at: null, data_proposta: "2026-12-02", data_instalacao: "2026-12-05", vendedor: "A", status_venda: "INSTALADA", pdv_id: 1, equipe_id_criador: 1, equipe_comercial_id: 7 },
  { id: 2, created_at: "2026-12-03T13:00:00Z", updated_at: null, data_proposta: "2026-12-03", data_instalacao: null, vendedor: "B", status_venda: "AGUARDANDO INSTALAÇÃO", pdv_id: 1, equipe_id_criador: 1, equipe_comercial_id: 7 },
];
const LOGS = [
  { id: 10, proposta_id: 2, created_at: "2026-12-04T15:00:00Z", detalhes: [{ campo: "status_venda", de: "AGUARDANDO BIOMETRIA", para: "AGUARDANDO INSTALAÇÃO" }] },
];
const resposta = (status, corpo) => new Response(JSON.stringify(corpo), { status, headers: { "content-type": "application/json" } });

function servidor({ logsFalham = false } = {}) {
  const chamadas = [];
  globalThis.fetch = async (url) => {
    const u = new URL(String(url));
    chamadas.push(u);
    const tabela = u.pathname.split("/").pop();
    const det = u.searchParams.get("detalhes");
    if (det !== null) {
      try { JSON.parse(det.replace(/^cs\./, "")); }
      catch { return resposta(400, { code: "22P02", message: "invalid input syntax for type json" }); }
    }
    const gtId = Number((u.searchParams.get("id") || "gt.0").replace("gt.", ""));
    if (tabela === "proposta") return resposta(200, PROPOSTAS.filter(p => p.id > gtId));
    if (tabela === "proposta_logs") {
      if (logsFalham) return resposta(500, { code: "57014", message: "canceling statement due to statement timeout" });
      // lote por proposta_id: sem filtro de data = tempo na fila (todo o histórico); com created_at = "aprovada antes da janela"
      if (u.searchParams.has("proposta_id")) return resposta(200, u.searchParams.has("created_at") ? [] : LOGS.filter(l => l.id > gtId && u.searchParams.get("proposta_id").includes(String(l.proposta_id))));
      return resposta(200, LOGS.filter(l => l.id > gtId));
    }
    return resposta(404, { code: "PGRST205", message: "not found" });
  };
  return chamadas;
}

const { carregarJanela } = await import("../app/crm/dashboard/_lib/carregar.ts");
const TUDO = { tipo: "tudo" };

test("carregarJanela (ponta a ponta) não gera mais 22P02 e traz a biometria", async () => {
  const chamadas = servidor();
  const d = await carregarJanela("2026-12-01", "2026-12-10", TUDO);
  assert.equal(d.erroHistorico, null);
  assert.deepEqual(d.propostas.map(p => p.id).sort(), [1, 2]);
  assert.equal(d.logs.length, 1);
  assert.equal(d.logs[0].para, "AGUARDANDO INSTALAÇÃO");
  const logsUrls = chamadas.filter(u => u.pathname.endsWith("proposta_logs"));
  assert.ok(logsUrls.length >= 1);
  for (const u of logsUrls) assert.equal(u.searchParams.get("detalhes"), 'cs.[{"campo":"status_venda"}]');
});

test("falha só no histórico: propostas carregam e Biometria fica INDISPONÍVEL (não zero)", async () => {
  servidor({ logsFalham: true });
  const d = await carregarJanela("2026-12-01", "2026-12-10", TUDO);
  assert.equal(d.propostas.length, 2);
  assert.equal(d.logs.length, 0);
  assert.match(d.erroHistorico, /timeout/);
});

test("falha nas propostas continua sendo erro (sem zeros falsos)", async () => {
  globalThis.fetch = async () => resposta(500, { code: "XX000", message: "falha simulada" });
  await assert.rejects(() => carregarJanela("2026-12-01", "2026-12-10", TUDO), e => e.message === "falha simulada");
});

test("tempo na fila: carrega a entrada em Aguardando instalação só da carteira aguardando (logs de status, JSON válido)", async () => {
  const chamadas = servidor();
  const d = await carregarJanela("2026-12-01", "2026-12-10", TUDO);
  assert.ok(d.entradaAguardando instanceof Map);
  assert.equal(d.entradaAguardando.get(2), "2026-12-04T15:00:00Z");
  assert.equal(d.entradaAguardando.has(1), false);                     // instalada não entra
  const lote = chamadas.find(u => u.pathname.endsWith("proposta_logs") && u.searchParams.has("proposta_id") && !u.searchParams.has("created_at"));
  assert.equal(lote.searchParams.get("proposta_id"), "in.(2)");
  assert.equal(lote.searchParams.get("detalhes"), 'cs.[{"campo":"status_venda"}]');
});

test("tempo na fila: falha nos logs deixa o indicador INDISPONÍVEL (null), sem derrubar o painel", async () => {
  servidor({ logsFalham: true });
  const d = await carregarJanela("2026-12-01", "2026-12-10", TUDO);
  assert.equal(d.entradaAguardando, null);
  assert.equal(d.propostas.length, 2);
});

// ─── etapa 06: escopo de acesso na carga ─────────────────────────────────────
test("escopo ausente ou vazio: carregarJanela recusa e não faz nenhuma consulta (falha fechada)", async () => {
  const chamadas = servidor();
  await assert.rejects(() => carregarJanela("2026-12-01", "2026-12-10"), /Escopo de acesso não informado/);
  await assert.rejects(() => carregarJanela("2026-12-01", "2026-12-10", { tipo: "nada", motivo: "Usuário inativo." }), /Sem acesso a vendas/);
  assert.equal(chamadas.length, 0);
});

test("escopo restrito: filtro vai na consulta e linhas de fora do escopo são descartadas (mesmo se o banco devolver)", async () => {
  const chamadas = servidor();   // o servidor simulado ignora filtros e devolve tudo (como a RLS aberta de hoje)
  const esc = { tipo: "restrito", identidades: ["b"], pdvs: [], filas: [] };
  const d = await carregarJanela("2026-12-01", "2026-12-10", esc);
  assert.deepEqual(d.propostas.map(p => p.id), [2], "só a venda do vendedor B");
  assert.ok(d.logs.every(l => l.proposta_id === 2));
  const q = chamadas.find(u => u.pathname.endsWith("/proposta") && u.searchParams.has("or"));
  assert.match(q.searchParams.get("or"), /^\(and\(or\(.*\),or\(criado_por\.ilike\."b",vendedor\.ilike\."b"\)\)\)$/);
  assert.match(q.searchParams.get("select"), /criado_por/);
});
