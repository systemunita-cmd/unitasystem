import { supabase } from "./supabase";

// ═══════════════════════════════════════════════════════════════════════
// Carrega TODAS as linhas com a MESMA consulta/ordem/páginas da paginação antiga por
// .range(), só que buscando as páginas ao mesmo tempo (em vez de uma após a outra).
// Use quando o resultado depende da ordem exata em que as linhas chegam (ex.: Map que
// fica com a ÚLTIMA linha de cada chave) e não se quer mudar esse comportamento.
// ═══════════════════════════════════════════════════════════════════════
export async function carregarPaginasEmParalelo<T = any>(
  tabela: string,
  colunas: string,
  ordem: { coluna: string; ascending: boolean },
  opcoes: { paralelo?: number } = {},
): Promise<T[]> {
  const PAGE = 1000;
  const PARALELO = opcoes.paralelo ?? 6;
  const { count, error } = await supabase.from(tabela).select("id", { count: "exact", head: true });
  if (error) throw error;
  const total = typeof count === "number" ? count : 0;
  if (total === 0) return [];
  // +1 página de folga: se entrar linha durante a busca, ela ainda é trazida.
  const paginas = Math.ceil(total / PAGE) + 1;
  const resultados: any[][] = new Array(paginas);
  let proxima = 0;
  const trabalhador = async () => {
    while (proxima < paginas) {
      const idx = proxima++;
      const off = idx * PAGE;
      const { data, error: e } = await supabase.from(tabela).select(colunas)
        .order(ordem.coluna, { ascending: ordem.ascending })
        .range(off, off + PAGE - 1);
      if (e) throw e;
      resultados[idx] = (data as any[]) || [];
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALELO, paginas) }, trabalhador));
  return resultados.flat() as T[];
}

// ═══════════════════════════════════════════════════════════════════════
// Carrega TODAS as linhas de uma tabela com chave "id" numérica, em paralelo.
// ═══════════════════════════════════════════════════════════════════════
// 12/11/2026 — antes as telas buscavam 1000 linhas por vez, UMA APÓS A OUTRA,
// e por .range() ordenado por coluna não única (created_at / proposta_id),
// o que além de lento podia repetir ou pular linhas nas bordas das páginas.
//
// Aqui o intervalo [menor id, maior id] é dividido em fatias buscadas em
// paralelo. Dentro de cada fatia usa keyset (id < último), então nenhuma linha
// se perde mesmo que a fatia tenha mais de 1000 registros.
// Devolve as linhas em ordem de id DECRESCENTE. Qualquer erro é relançado
// (o chamador mantém o tratamento de erro que já tinha).
// Mesma técnica usada em crm/vendas/page.tsx (fetchPropostas).
export async function carregarTudoEmFatias<T = any>(
  tabela: string,
  colunas: string = "*",
  opcoes: { linhasPorFatia?: number; paralelo?: number } = {},
): Promise<T[]> {
  const PAGE_SIZE = 1000;
  const MAX_PAGINAS = 60;                        // teto de segurança por fatia
  const LINHAS_POR_FATIA = opcoes.linhasPorFatia ?? 800; // alvo médio de linhas por fatia
  const PARALELO = opcoes.paralelo ?? 6;

  // garante que "id" venha no select (necessário para o keyset)
  const sel = colunas.trim() === "*" || /(^|,)\s*id\s*(,|$)/.test(colunas) ? colunas : `id, ${colunas}`;

  const [rMin, rMax, rQtd] = await Promise.all([
    supabase.from(tabela).select("id").order("id", { ascending: true }).limit(1),
    supabase.from(tabela).select("id").order("id", { ascending: false }).limit(1),
    supabase.from(tabela).select("id", { count: "exact", head: true }),
  ]);
  if (rMin.error) throw rMin.error;
  if (rMax.error) throw rMax.error;
  const menorId = Number((rMin.data as any)?.[0]?.id);
  const maiorId = Number((rMax.data as any)?.[0]?.id);
  if (!Number.isFinite(menorId) || !Number.isFinite(maiorId)) return [];

  // largura da fatia (em ids) proporcional à densidade real dos ids na tabela;
  // sem a contagem, cai para fatias de LINHAS_POR_FATIA ids.
  const qtd = !rQtd.error && typeof rQtd.count === "number" && rQtd.count > 0 ? rQtd.count : null;
  const faixa = maiorId - menorId + 1;
  const IDS_POR_FATIA = qtd
    ? Math.max(1, Math.ceil(faixa / Math.max(1, Math.ceil(qtd / LINHAS_POR_FATIA))))
    : LINHAS_POR_FATIA;

  const fatias: Array<[number, number]> = [];
  for (let ate = maiorId + 1; ate > menorId; ate -= IDS_POR_FATIA) {
    fatias.push([Math.max(menorId, ate - IDS_POR_FATIA), ate]);
  }

  const buscarFatia = async ([de, ate]: [number, number]) => {
    let linhas: any[] = [];
    let ultimoId: number | null = null;
    for (let i = 0; i < MAX_PAGINAS; i++) {
      const { data, error } = await supabase.from(tabela).select(sel)
        .gte("id", de).lt("id", ultimoId ?? ate)
        .order("id", { ascending: false })
        .limit(PAGE_SIZE);
      if (error) throw error;
      const pagina = (data as any[]) || [];
      linhas = linhas.concat(pagina);
      if (pagina.length < PAGE_SIZE) break;
      ultimoId = pagina[pagina.length - 1].id;
    }
    return linhas;
  };

  const resultados: any[][] = new Array(fatias.length);
  let proxima = 0;
  const trabalhador = async () => {
    while (proxima < fatias.length) {
      const idx = proxima++;
      resultados[idx] = await buscarFatia(fatias[idx]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALELO, fatias.length) }, trabalhador));
  return resultados.flat() as T[];
}
