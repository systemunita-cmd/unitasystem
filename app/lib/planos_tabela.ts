// ═══════════════════════════════════════════════════════════════════════
// Tabela de planos com vigência — regras compartilhadas (13–14/11/2026)
// ═══════════════════════════════════════════════════════════════════════
// Usado por: Configurações → Vendas, Nova Proposta e edição de venda (Vendas).
// • plano_vigencias: comissão, preço DACC e preço boleto, cada registro valendo a partir de
//   vigente_desde (nunca alterado/apagado). A venda usa o que valia quando foi LANÇADA.
// • plano_categorias: Fibra / Combo, com a mesma lógica de vigência.
import { supabase } from "./supabase";

export type Categoria = "fibra" | "combo";
export type VigenciaPlano = {
  id: number; plano: string; plano_chave: string; comissao: number;
  preco_dacc: number | null; preco_boleto: number | null;
  vigente_desde: string; criado_por: string | null; origem: string;
};
export type CategoriaPlano = { id: number; plano: string; plano_chave: string; categoria: Categoria; vigente_desde: string; origem: string };

// MESMA normalização do banco (public.normalizar_plano_comissao). Conferida em 50 nomes reais.
export const normalizarPlano = (valor: string) => String(valor || "").trim().replace(/\s+/g, " ").toLocaleUpperCase("pt-BR")
  .replace(/GLOBO PLAY/g, "GLOBOPLAY").replace(/PARAMOUNT\+/g, "PARAMOUNT").replace(/ MEGAS/g, " MEGA")
  .replace(/ MB/g, " MEGA").replace(/ GB/g, " GIGA").replace(/ COM /g, " ").replace(/\s*\+\s*/g, " ")
  .replace(/\s*-\s*/g, "-").replace(/\s+/g, " ").trim();

// Lê valor em reais: "99,99", "1.299,90", "99.99", "1299", "R$ 109,99".
// (O código antigo apagava todo ponto: "89.99" virava 8999 — origem dos R$ 8.999 / 9.999 nas vendas.)
// Devolve null para vazio e NaN para texto que não é valor.
export const lerValorBR = (s: string | number | null | undefined): number | null => {
  if (typeof s === "number") return Number.isFinite(s) ? s : NaN;
  const t = String(s ?? "").trim().replace(/^R\$\s*/i, "");
  if (!t) return null;
  let normal: string;
  if (t.includes(",")) {
    if (!/^\d{1,3}(\.\d{3})*,\d{1,2}$|^\d+,\d{1,2}$/.test(t)) return NaN;
    normal = t.replace(/\./g, "").replace(",", ".");
  } else {
    if (!/^\d+(\.\d{1,2})?$|^\d{1,3}(\.\d{3})+$/.test(t)) return NaN;
    normal = /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, "") : t;
  }
  const n = Number(normal);
  return Number.isFinite(n) ? n : NaN;
};

export const formatarValorBR = (n: number) => n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Forma de pagamento da proposta → qual preço vale. "Débito Automático" = DACC; "Boleto"/"Boleto Bancário" = boleto.
export const tipoPrecoDaForma = (forma: string | null | undefined): "dacc" | "boleto" | null => {
  const f = String(forma || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
  if (/DEBITO|DACC/.test(f)) return "dacc";
  if (/BOLETO/.test(f)) return "boleto";
  return null;
};

// ⚠️ Conversão explícita: no banco "comissao/preco_*" são numeric → chegam como texto.
const paraVigencia = (v: any): VigenciaPlano => ({
  ...v,
  comissao: Number(v.comissao) || 0,
  preco_dacc: v.preco_dacc == null ? null : Number(v.preco_dacc),
  preco_boleto: v.preco_boleto == null ? null : Number(v.preco_boleto),
});

export type TabelaPlanos = {
  vigenciaEm: (plano: string, instante?: string | Date | null) => VigenciaPlano | null;
  categoriaEm: (plano: string, instante?: string | Date | null) => Categoria | null;
  precoEm: (plano: string, forma: string | null | undefined, instante?: string | Date | null) => { valor: number; vigencia: VigenciaPlano } | null;
  /** Preço para trocar o valor de uma venda já lançada: o que valia em `instante`; se naquela data o plano
   *  ainda não tinha preço cadastrado, o 1º preço cadastrado depois dela. null = plano sem preço para essa forma. */
  precoParaVenda: (plano: string, forma: string | null | undefined, instante?: string | Date | null) => { valor: number; vigencia: VigenciaPlano } | null;
  /** Comissão do plano para uma venda lançada em `instante` (0 se o plano não tem valor cadastrado). */
  comissaoEm: (plano: string, instante?: string | Date | null) => number;
  /** Valor vigente agora de cada plano (um por chave), para listagens. */
  atuais: () => VigenciaPlano[];
  algumaCategoria: boolean;
};

export function montarTabelaPlanos(vigencias: any[], categorias: any[]): TabelaPlanos {
  const vig = new Map<string, VigenciaPlano[]>();
  for (const v of vigencias.map(paraVigencia)) { const l = vig.get(v.plano_chave) || []; l.push(v); vig.set(v.plano_chave, l); }
  const cat = new Map<string, CategoriaPlano[]>();
  for (const c of categorias as CategoriaPlano[]) { const l = cat.get(c.plano_chave) || []; l.push(c); cat.set(c.plano_chave, l); }
  const ordenar = (a: { vigente_desde: string; id: number }, b: { vigente_desde: string; id: number }) =>
    new Date(b.vigente_desde).getTime() - new Date(a.vigente_desde).getTime() || b.id - a.id;
  for (const l of vig.values()) l.sort(ordenar);
  for (const l of cat.values()) l.sort(ordenar);
  const ms = (i?: string | Date | null) => (i == null ? Date.now() : new Date(i).getTime());
  const vigenciaEm = (plano: string, instante?: string | Date | null) =>
    (vig.get(normalizarPlano(plano)) || []).find(v => new Date(v.vigente_desde).getTime() <= ms(instante)) || null;
  const categoriaEm = (plano: string, instante?: string | Date | null) =>
    (cat.get(normalizarPlano(plano)) || []).find(c => new Date(c.vigente_desde).getTime() <= ms(instante))?.categoria ?? null;
  const precoEm = (plano: string, forma: string | null | undefined, instante?: string | Date | null) => {
    const tipo = tipoPrecoDaForma(forma);
    if (!plano || !tipo) return null;
    const v = vigenciaEm(plano, instante);
    const valor = v ? (tipo === "dacc" ? v.preco_dacc : v.preco_boleto) : null;
    return v && valor != null ? { valor, vigencia: v } : null;
  };
  // 16/11/2026: os preços só começaram a ser cadastrados depois que a tabela foi criada (a carga inicial,
  //   "desde 1900", veio sem preço). Venda lançada antes do 1º preço → usa o 1º preço cadastrado depois dela.
  const precoParaVenda = (plano: string, forma: string | null | undefined, instante?: string | Date | null) => {
    const exato = precoEm(plano, forma, instante);
    if (exato) return exato;
    const tipo = tipoPrecoDaForma(forma);
    if (!plano || !tipo) return null;
    const depois = (vig.get(normalizarPlano(plano)) || [])
      .filter(v => new Date(v.vigente_desde).getTime() > ms(instante) && (tipo === "dacc" ? v.preco_dacc : v.preco_boleto) != null)
      .sort((a, b) => new Date(a.vigente_desde).getTime() - new Date(b.vigente_desde).getTime())[0];
    if (!depois) return null;
    return { valor: (tipo === "dacc" ? depois.preco_dacc : depois.preco_boleto) as number, vigencia: depois };
  };
  const comissaoEm = (plano: string, instante?: string | Date | null) => vigenciaEm(plano, instante)?.comissao ?? 0;
  const atuais = () => [...vig.keys()].map(k => (vig.get(k) || []).find(v => new Date(v.vigente_desde).getTime() <= Date.now())).filter(Boolean)
    .sort((a, b) => a!.plano.localeCompare(b!.plano, "pt-BR")) as VigenciaPlano[];
  return { vigenciaEm, categoriaEm, precoEm, precoParaVenda, comissaoEm, atuais, algumaCategoria: categorias.length > 0 };
}

export async function carregarTabelaPlanos(): Promise<TabelaPlanos> {
  const [rv, rc] = await Promise.all([
    supabase.from("plano_vigencias").select("*"),
    supabase.from("plano_categorias").select("*"),
  ]);
  if (rv.error) throw rv.error;
  return montarTabelaPlanos(rv.data || [], rc.error ? [] : (rc.data || []));
}
