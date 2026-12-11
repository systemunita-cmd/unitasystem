// ═══════════════════════════════════════════════════════════════════════════
// Painel Executivo Comercial — montagem dos filtros PostgREST (sem acesso a rede).
// Separado de carregar.ts para ser testado com o mesmo cliente usado no navegador.
//
// ATENÇÃO (causa do erro "invalid input syntax for type json", 10/12/2026):
// no supabase-js 2.x, .contains(coluna, ARRAY) gera literal de array do Postgres
// (`cs.{a,b}`), e objetos viram "[object Object]". Para colunas jsonb o valor
// precisa ir como TEXTO JSON: .contains("detalhes", '[{"campo":"status_venda"}]').
// ═══════════════════════════════════════════════════════════════════════════

/** Literal jsonb usado para achar logs que alteraram o status da venda. */
export const JSON_LOG_STATUS = JSON.stringify([{ campo: "status_venda" }]);

/** Início do dia operacional (Brasília, UTC−3 sem horário de verão) em ISO. */
export const inicioDiaBRT = (dia: string) => `${dia}T00:00:00-03:00`;

const DIA = /^\d{4}-\d{2}-\d{2}$/;

/** Filtro `or` das propostas relevantes para a janela [de, ate] (fimExcl = início do dia seguinte). */
export function filtroPropostasJanela(de: string, ate: string, fimExcl: string): string {
  if (!DIA.test(de) || !DIA.test(ate)) throw new Error(`Período inválido: ${de} – ${ate}`);
  return [
    `and(data_proposta.gte.${de},data_proposta.lte.${ate})`,
    `and(data_proposta.is.null,created_at.gte.${inicioDiaBRT(de)},created_at.lt.${fimExcl})`,
    `and(data_instalacao.gte.${de},data_instalacao.lte.${ate})`,
    `status_venda.ilike.*aguardando instala*`,
  ].join(",");
}

/** Aplica o filtro de "log de alteração de status" a uma consulta em proposta_logs. */
// (tipado como any de propósito: os genéricos do supabase-js estouram a inferência do TS aqui)
export function soLogsDeStatus(q: any): any {
  return q.eq("acao", "editou").contains("detalhes", JSON_LOG_STATUS);
}
