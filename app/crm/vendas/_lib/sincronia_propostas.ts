// ═══════════════════════════════════════════════════════════════════════
// Sincronia incremental da lista de propostas (tela de Vendas)
// ═══════════════════════════════════════════════════════════════════════
// 12/11/2026 — antes, CADA aviso do realtime (qualquer venda criada/editada/
// excluída por qualquer usuário) fazia a tela baixar as ~10 mil vendas de novo.
//
// Agora:
//  • aviso de criação/edição → busca SÓ aquela venda pelo id e troca na lista;
//  • aviso de exclusão        → tira da lista;
//  • rajada de avisos (ex.: importação) → uma CONFERÊNCIA (ver abaixo);
//  • CONFERÊNCIA = baixa só "id + updated_at" de todas as vendas (~0,4 MB),
//    compara com a lista da tela e busca apenas o que falta/mudou, e remove
//    o que não existe mais. Roda ao conectar/reconectar o realtime, ao voltar
//    para a aba, periodicamente e quando a rede volta → nada fica de fora,
//    mesmo que algum aviso se perca.
//
// Regras de segurança da sincronia:
//  • todas as operações rodam EM FILA (uma de cada vez): uma busca antiga
//    nunca sobrescreve uma mais nova;
//  • avisos que chegam durante uma operação esperam e são processados depois;
//  • se uma busca falhar, NADA é apagado da tela: os ids voltam para a fila
//    e há nova tentativa;
//  • depois de parar (tela fechada), nenhum resultado é aplicado.
//
// Este arquivo não usa React nem o Supabase diretamente (tudo é injetado),
// para poder ser testado isoladamente.

export type LinhaProposta = { id: number; created_at?: string | null; updated_at?: string | null; [k: string]: any };
export type ResumoProposta = { id: number; updated_at: string | null };

/** Mesma ordem que a tela sempre usou: created_at decrescente, depois id decrescente. */
export function ordenarPropostas<T extends LinhaProposta>(lista: T[]): T[] {
  return [...lista].sort((a, b) => {
    const ca = String(b.created_at || "").localeCompare(String(a.created_at || ""));
    return ca !== 0 ? ca : (b.id - a.id);
  });
}

/** Aplica linhas novas/atualizadas e remoções sobre a lista, mantendo a ordem. */
export function aplicarAlteracoes<T extends LinhaProposta>(lista: T[], atualizadas: T[], removidas: Iterable<number>): T[] {
  const remover = new Set<number>(removidas);
  const porId = new Map<number, T>();
  for (const r of atualizadas) porId.set(Number(r.id), r);
  const resultado: T[] = [];
  for (const p of lista) {
    const id = Number(p.id);
    if (remover.has(id)) continue;
    if (porId.has(id)) { resultado.push(porId.get(id)!); porId.delete(id); continue; }
    resultado.push(p);
  }
  for (const r of porId.values()) if (!remover.has(Number(r.id))) resultado.push(r);
  return ordenarPropostas(resultado);
}

/** Compara a lista da tela com o resumo do banco. */
export function compararComBanco(local: LinhaProposta[], banco: ResumoProposta[]) {
  const localPorId = new Map<number, LinhaProposta>();
  for (const p of local) localPorId.set(Number(p.id), p);
  const noBanco = new Set<number>();
  const faltando: number[] = [];
  const alteradas: number[] = [];
  for (const b of banco) {
    const id = Number(b.id);
    noBanco.add(id);
    const l = localPorId.get(id);
    if (!l) faltando.push(id);
    else if (String(l.updated_at ?? "") !== String(b.updated_at ?? "")) alteradas.push(id);
  }
  const sobrando: number[] = [];
  for (const id of localPorId.keys()) if (!noBanco.has(id)) sobrando.push(id);
  return { faltando, alteradas, sobrando };
}

export type DependenciasSincronia<T extends LinhaProposta> = {
  /** Busca as vendas completas desses ids (as que não vierem = não existem/sem acesso). Lança erro se falhar. */
  buscarPorIds: (ids: number[]) => Promise<T[]>;
  /** Busca id + updated_at de TODAS as vendas. Lança erro se falhar. */
  buscarResumo: () => Promise<ResumoProposta[]>;
  /** Busca TODAS as vendas completas. Lança erro se falhar. */
  buscarTudo: () => Promise<T[]>;
  /** Lista atual da tela (sempre a mais recente). */
  obterLista: () => T[];
  /** Substitui a lista da tela. */
  definirLista: (lista: T[]) => void;
  /** Registro opcional para diagnóstico. */
  registrar?: (evento: string, detalhe?: any) => void;
};

export type OpcoesSincronia = {
  esperaMs?: number;            // junta avisos que chegam em sequência (debounce)
  limiteIncremental?: number;   // acima disso, numa leva, faz conferência em vez de buscar id a id
  limiteDiferencas?: number;    // conferência com mais diferenças que isso → recarga completa
  tentativaMs?: number;         // espera antes de tentar de novo após falha
  idsPorBusca?: number;         // tamanho de cada lote no "id in (...)"
};

export function criarSincronizador<T extends LinhaProposta>(dep: DependenciasSincronia<T>, opcoes: OpcoesSincronia = {}) {
  const ESPERA = opcoes.esperaMs ?? 400;
  const LIMITE_INCREMENTAL = opcoes.limiteIncremental ?? 300;
  const LIMITE_DIFERENCAS = opcoes.limiteDiferencas ?? 1500;
  const TENTATIVA = opcoes.tentativaMs ?? 5000;
  const LOTE = opcoes.idsPorBusca ?? 150;
  const log = dep.registrar ?? (() => {});

  // id → última operação pendente ("upsert" = buscar de novo; "delete" = remover)
  const pendentes = new Map<number, "upsert" | "delete">();
  let timerLeva: ReturnType<typeof setTimeout> | null = null;
  let timerTentativa: ReturnType<typeof setTimeout> | null = null;
  let conferenciaPendente = false;
  let parado = false;
  let fila: Promise<void> = Promise.resolve();

  /** Executa tarefas uma de cada vez, na ordem em que foram pedidas. */
  const emFila = (nome: string, tarefa: () => Promise<void>): Promise<void> => {
    const exec = fila.then(async () => {
      if (parado) return;
      try { await tarefa(); }
      catch (e) { log("erro", { tarefa: nome, erro: String((e as any)?.message || e) }); throw e; }
    });
    fila = exec.catch(() => {});
    return exec;
  };

  const agendarLeva = (ms = ESPERA) => {
    if (parado || timerLeva) return;
    timerLeva = setTimeout(() => { timerLeva = null; void processarLeva(); }, ms);
  };

  const agendarTentativa = () => {
    if (parado || timerTentativa) return;
    timerTentativa = setTimeout(() => {
      timerTentativa = null;
      if (conferenciaPendente) void conferir();
      if (pendentes.size) agendarLeva(0);
    }, TENTATIVA);
  };

  /** Devolve ids à fila sem atropelar avisos mais novos que chegaram nesse meio-tempo. */
  const devolver = (itens: Array<[number, "upsert" | "delete"]>) => {
    for (const [id, op] of itens) if (!pendentes.has(id)) pendentes.set(id, op);
  };

  const buscarEmLotes = async (ids: number[]): Promise<T[]> => {
    const saida: T[] = [];
    for (let i = 0; i < ids.length; i += LOTE) saida.push(...(await dep.buscarPorIds(ids.slice(i, i + LOTE))));
    return saida;
  };

  const processarLeva = () => emFila("leva", async () => {
    if (!pendentes.size) return;
    const itens = [...pendentes.entries()];
    pendentes.clear();
    if (itens.length > LIMITE_INCREMENTAL) {
      log("rajada", { avisos: itens.length });
      await conferirInterno();
      return;
    }
    const paraBuscar = itens.filter(([, op]) => op === "upsert").map(([id]) => id);
    const paraRemover = itens.filter(([, op]) => op === "delete").map(([id]) => id);
    let linhas: T[] = [];
    try {
      linhas = paraBuscar.length ? await buscarEmLotes(paraBuscar) : [];
    } catch (e) {
      devolver(itens);           // nada é apagado da tela; tenta de novo depois
      agendarTentativa();
      throw e;
    }
    if (parado) return;
    const vieram = new Set(linhas.map((l) => Number(l.id)));
    // pedidas e não devolvidas = foram excluídas logo depois do aviso (ou sem acesso)
    const sumiram = paraBuscar.filter((id) => !vieram.has(id));
    dep.definirLista(aplicarAlteracoes(dep.obterLista(), linhas, [...paraRemover, ...sumiram]));
    log("leva", { atualizadas: linhas.length, removidas: paraRemover.length + sumiram.length });
  }).catch(() => {});

  const conferirInterno = async () => {
    conferenciaPendente = false;
    let resumo: ResumoProposta[];
    try { resumo = await dep.buscarResumo(); }
    catch (e) { conferenciaPendente = true; agendarTentativa(); throw e; }
    if (parado) return;
    const { faltando, alteradas, sobrando } = compararComBanco(dep.obterLista(), resumo);
    const buscar = [...faltando, ...alteradas];
    log("conferencia", { faltando: faltando.length, alteradas: alteradas.length, sobrando: sobrando.length });
    if (!buscar.length && !sobrando.length) return;
    if (buscar.length > LIMITE_DIFERENCAS) {
      let tudo: T[];
      try { tudo = await dep.buscarTudo(); }
      catch (e) { conferenciaPendente = true; agendarTentativa(); throw e; }
      if (parado) return;
      dep.definirLista(ordenarPropostas(tudo));
      log("recarga_completa", { linhas: tudo.length });
      return;
    }
    let linhas: T[];
    try { linhas = buscar.length ? await buscarEmLotes(buscar) : []; }
    catch (e) { conferenciaPendente = true; agendarTentativa(); throw e; }
    if (parado) return;
    const vieram = new Set(linhas.map((l) => Number(l.id)));
    const sumiram = buscar.filter((id) => !vieram.has(id));
    dep.definirLista(aplicarAlteracoes(dep.obterLista(), linhas, [...sobrando, ...sumiram]));
  };

  /** Conferência completa (id + updated_at). Seguro chamar várias vezes: roda em fila. */
  const conferir = () => emFila("conferencia", conferirInterno).catch(() => {});

  return {
    /** Recebe um aviso do realtime. */
    notificar(tipo: string, id: any) {
      const n = Number(id);
      if (parado || !Number.isFinite(n)) return;
      pendentes.set(n, String(tipo).toUpperCase() === "DELETE" ? "delete" : "upsert");
      agendarLeva();
    },
    conferir,
    /** Roda uma tarefa externa (ex.: recarga completa após salvar) na mesma fila. */
    exclusivo(nome: string, tarefa: () => Promise<void>) { return emFila(nome, tarefa); },
    /** Espera a fila esvaziar (usado nos testes). */
    async ocioso() { while (true) { const f = fila; await f; if (f === fila && !timerLeva && !pendentes.size) return; await new Promise((r) => setTimeout(r, 10)); } },
    parar() {
      parado = true;
      if (timerLeva) clearTimeout(timerLeva);
      if (timerTentativa) clearTimeout(timerTentativa);
      timerLeva = timerTentativa = null;
      pendentes.clear();
    },
  };
}
