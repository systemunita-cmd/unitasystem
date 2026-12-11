// ═══════════════════════════════════════════════════════════════════════════
// Escopo de acesso do Painel Executivo Comercial (etapa 06, 11/12/2026)
//
// QUEM VÊ O QUÊ nos indicadores executivos (KPIs, meta, gráfico, carteira, equipes):
//   a mesma regra da tela de Vendas e da policy seg_proposta_select (SEG-02):
//     • "ver tudo" (administrador, dono, super admin ou mapa vendas_todas) → todas as vendas;
//     • a venda é do usuário: criado_por ou vendedor = seu e-mail, ou vendedor = seu nome;
//     • mapa vendas_equipe: pdv_id ou equipe_id_criador ∈ {equipe_id} ∪ equipes_acesso;
//     • mapa vendas_fila:   equipe_comercial_id ∈ {fila_id} ∪ filas_acesso.
//   Usuário inativo, ou cujo perfil não pôde ser lido: NÃO vê nada (falha fechada).
//
// O ranking é OUTRO conceito: só vendedores elegíveis (ver painel_comercial.ts → criarIdentificador).
// Este escopo NÃO depende da lista do ranking público: parceiros e indicações entram nos totais
// sempre que a venda estiver no escopo do usuário. Antes da etapa 06 o painel recortava as vendas
// de quem não é administrador pela tabela ranking_publico — isso misturava os dois conceitos.
//
// A regra roda duas vezes: (1) como filtro PostgREST na consulta (reduz o que trafega, mesmo
// antes da SEG-02 fechar a RLS) e (2) no navegador, linha a linha (regra exata). A RLS da SEG-02
// é a garantia real; o front nunca amplia o que o banco devolve.
// Sem pacote de rede: testado em testes/painel_comercial_etapa06.test.mjs.
// ═══════════════════════════════════════════════════════════════════════════

export type MapaVendas = { vendas_todas?: boolean | null; vendas_equipe?: boolean | null; vendas_fila?: boolean | null } | null | undefined;

/** Registro do próprio usuário em `usuarios` (só os campos de escopo). */
export type MeuRegistro = {
  email?: string | null; nome?: string | null; ativo?: boolean | null;
  equipe_id?: number | string | null; fila_id?: number | string | null;
  equipes_acesso?: (number | string)[] | null; filas_acesso?: (number | string)[] | null;
} | null;

export type EscopoPainel =
  | { tipo: "tudo" }
  | { tipo: "nada"; motivo: string }
  | { tipo: "restrito"; identidades: string[]; pdvs: number[]; filas: number[] };

/** Campos da venda que a regra lê (todos internos, nenhum dado de cliente). */
export type VendaEscopo = {
  criado_por?: string | null; vendedor?: string | null;
  pdv_id?: number | string | null; equipe_id_criador?: number | string | null; equipe_comercial_id?: number | string | null;
};

const norm = (s: unknown) => String(s ?? "").trim().toLowerCase();
const ids = (xs: unknown[]) => [...new Set(xs.filter(x => x !== null && x !== undefined && String(x).trim() !== "").map(Number).filter(Number.isFinite))].sort((a, b) => a - b);

/**
 * Monta o escopo do usuário logado.
 * `adminOuDono`: administrador/dono/super admin (mesmo critério de veTudo da tela de Vendas).
 * `registro`: undefined = ainda carregando (quem chama não deve consultar); null = não encontrado.
 */
export function montarEscopo(e: { adminOuDono: boolean; mapa: MapaVendas; email: string | null | undefined; registro: MeuRegistro }): EscopoPainel {
  if (e.adminOuDono || e.mapa?.vendas_todas) return { tipo: "tudo" };
  const email = norm(e.email);
  if (!email) return { tipo: "nada", motivo: "Sessão sem e-mail: não é possível identificar suas vendas." };
  if (!e.registro) return { tipo: "nada", motivo: "Seu cadastro de usuário não foi encontrado; o painel não mostra vendas sem identificar o seu escopo." };
  if (e.registro.ativo === false) return { tipo: "nada", motivo: "Usuário inativo." };
  const identidades = [...new Set([email, norm(e.registro.nome)].filter(Boolean))];
  const pdvs = e.mapa?.vendas_equipe ? ids([e.registro.equipe_id, ...(e.registro.equipes_acesso ?? [])]) : [];
  const filas = e.mapa?.vendas_fila ? ids([e.registro.fila_id, ...(e.registro.filas_acesso ?? [])]) : [];
  return { tipo: "restrito", identidades, pdvs, filas };
}

/** Regra exata (igual à policy seg_proposta_select, sem o atalho de cobrança). */
export function vendaNoEscopo(v: VendaEscopo, esc: EscopoPainel): boolean {
  if (esc.tipo === "tudo") return true;
  if (esc.tipo === "nada") return false;
  if (esc.identidades.includes(norm(v.criado_por)) || esc.identidades.includes(norm(v.vendedor))) return true;
  const n = (x: unknown) => (x === null || x === undefined || String(x).trim() === "" ? NaN : Number(x));
  if (esc.pdvs.includes(n(v.pdv_id)) || esc.pdvs.includes(n(v.equipe_id_criador))) return true;
  if (esc.filas.includes(n(v.equipe_comercial_id))) return true;
  return false;
}

/** Valor seguro dentro de um filtro PostgREST (entre aspas duplas; aspas e barras escapadas). */
const lit = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
/** Curingas do ilike escapados: e-mail com "_" não pode virar padrão. */
const semCuringa = (s: string) => s.replace(/[%_*\\]/g, c => `\\${c}`);

/**
 * Filtro PostgREST (sintaxe do `or`) que reduz a consulta ao escopo. null = sem restrição ("tudo").
 * Para "nada" não se consulta: lança erro para impedir uso acidental.
 * Usa ilike sem curinga (= igualdade sem diferenciar maiúsculas); espaços nas pontas são
 * resolvidos pela regra exata no navegador — a consulta pode trazer a mais, nunca a menos
 * do que a regra exata aceita, exceto espaços extras no campo (que a RLS também trataria).
 */
export function filtroEscopoPostgrest(esc: EscopoPainel): string | null {
  if (esc.tipo === "tudo") return null;
  if (esc.tipo === "nada") throw new Error("Escopo vazio: não consultar.");
  const partes: string[] = [];
  for (const i of esc.identidades) {
    partes.push(`criado_por.ilike.${lit(semCuringa(i))}`, `vendedor.ilike.${lit(semCuringa(i))}`);
  }
  if (esc.pdvs.length) partes.push(`pdv_id.in.(${esc.pdvs.join(",")})`, `equipe_id_criador.in.(${esc.pdvs.join(",")})`);
  if (esc.filas.length) partes.push(`equipe_comercial_id.in.(${esc.filas.join(",")})`);
  return partes.join(",");
}

/** Texto curto que descreve o escopo para o usuário (aviso no painel). */
export function descreverEscopo(esc: EscopoPainel, nomesPdv: (id: number) => string, nomesFila: (id: number) => string): string {
  if (esc.tipo === "tudo") return "toda a operação";
  if (esc.tipo === "nada") return "nenhuma venda";
  const p: string[] = ["suas vendas"];
  if (esc.pdvs.length) p.push(`${esc.pdvs.length === 1 ? "o PDV" : "os PDVs"} ${esc.pdvs.map(nomesPdv).join(", ")}`);
  if (esc.filas.length) p.push(`${esc.filas.length === 1 ? "a equipe" : "as equipes"} ${esc.filas.map(nomesFila).join(", ")}`);
  return p.length === 1 ? p[0] : `${p.slice(0, -1).join(", ")} e ${p[p.length - 1]}`;
}
