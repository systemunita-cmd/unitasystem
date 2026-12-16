"use client";
// Modais do Painel Executivo Comercial: configuração da meta e lista completa de vendedores
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  indicadoresSimulacao,
  diasProdutivos, fmtDec, fmtInt, inicioDoMes, nomeMes, dataBR, metaDoEscopo, diasEntre, fimDoMes,
  fmtPct, descreverAlteracao, type AlteracaoMeta, type CalculoMeta, type LinhaVendedor, type MetaComercial, type TipoMeta,
} from "../../../lib/painel_comercial";
import { carregarHistoricoMeta, type EntradaMeta } from "../_lib/carregar";
import { Icone } from "./ui";
import { ROTULO_APROVACAO, TabelaVendedores } from "./secoes";

function Dialogo({ titulo, sub, onFechar, children, rodape, largura = 560 }: { titulo: string; sub?: ReactNode; onFechar: () => void; children: ReactNode; rodape?: ReactNode; largura?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const anterior = document.activeElement as HTMLElement | null;
    const el = ref.current;
    const foco = el?.querySelector<HTMLElement>("input, select, button:not([data-fechar])");
    foco?.focus();
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); onFechar(); }
      if (e.key === "Tab" && el) {
        const f = [...el.querySelectorAll<HTMLElement>("button, input, select, [tabindex]:not([tabindex='-1'])")].filter(x => !x.hasAttribute("disabled"));
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      }
    };
    document.addEventListener("keydown", tecla);
    return () => { document.removeEventListener("keydown", tecla); anterior?.focus?.(); };
  }, [onFechar]);
  return (
    <div onMouseDown={e => { if (e.target === e.currentTarget) onFechar(); }}
      style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.42)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby="dlg-titulo" className="card"
        style={{ width: "100%", maxWidth: largura, maxHeight: "calc(100vh - 32px)", display: "flex", flexDirection: "column", boxShadow: "0 20px 50px rgba(15,23,42,0.22)" }}>
        <header style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "18px 20px 12px", borderBottom: "1px solid var(--linha)" }}>
          <div>
            <h2 id="dlg-titulo" style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>{titulo}</h2>
            {sub && <p style={{ margin: "3px 0 0", fontSize: 13, color: "var(--texto3)" }}>{sub}</p>}
          </div>
          <button type="button" data-fechar className="btn btn-ico" aria-label="Fechar" onClick={onFechar}><Icone nome="fechar" tam={16} /></button>
        </header>
        <div style={{ padding: "16px 20px", overflowY: "auto", flex: 1 }}>{children}</div>
        {rodape && <footer style={{ display: "flex", justifyContent: "flex-end", gap: 8, padding: "12px 20px", borderTop: "1px solid var(--linha)", flexWrap: "wrap" }}>{rodape}</footer>}
      </div>
    </div>
  );
}

const Rot = ({ htmlFor, children, dica }: { htmlFor?: string; children: ReactNode; dica?: string }) => (
  <label htmlFor={htmlFor} style={{ display: "block", fontSize: 13, fontWeight: 600, color: "var(--texto2)", marginBottom: 6 }}>
    {children}{dica && <span style={{ display: "block", fontWeight: 400, fontSize: 12, color: "var(--texto3)", marginTop: 1 }}>{dica}</span>}
  </label>
);
const campo: React.CSSProperties = { width: "100%", height: 38, border: "1px solid var(--borda)", borderRadius: 8, padding: "0 12px", fontSize: 14, color: "var(--texto)", background: "#fff" };
const SEMANA = [[1, "Seg"], [2, "Ter"], [3, "Qua"], [4, "Qui"], [5, "Sex"], [6, "Sáb"], [7, "Dom"]] as const;

const SIT_TEXTO: Record<string, string> = {
  atingida: "Meta atingida", no_ritmo: "No ritmo", abaixo: "Abaixo do ritmo", inicio: "1º dia produtivo", nao_iniciado: "Mês não iniciado",
  nao_atingida: "Encerrado sem atingir", sem_dias: "Sem dias produtivos", sem_meta: "Sem meta",
};

/** Comparação meta atual × valor simulado. Só leitura: nada é gravado aqui. */
function Simulacao({ atual, simulada, tipo }: { atual: CalculoMeta | null; simulada: CalculoMeta | null; valorAtual: number | null; valorSimulado: number | null; tipo: TipoMeta }) {
  type Ind = ReturnType<typeof indicadoresSimulacao>;
  const sinal = (x: number) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${fmtInt(Math.abs(x))}`;
  const linhas: [string, (i: Ind) => string, string?][] = [
    ["Meta do mês", i => (i ? fmtInt(i.meta) : "—")],
    ["Percentual atingido", i => (i?.percentual == null ? "—" : fmtPct(i.percentual))],
    ["Faltam", i => (i?.restante == null ? "—" : fmtInt(i.restante))],
    ["Necessário por dia", i => (i?.ritmoNecessario == null ? "—" : fmtInt(i.ritmoNecessario))],
    ["Meta diária planejada", i => (i?.metaDiariaPlanejada == null ? "—" : fmtDec(i.metaDiariaPlanejada))],
    ["Projeção do mês", i => (i?.projecao == null ? "—" : fmtInt(i.projecao)), "estimativa pelo ritmo real; não muda com a meta"],
    ["Atingimento projetado", i => (i?.atingimentoProjetado == null ? "—" : fmtPct(i.atingimentoProjetado, 0))],
    ["Desvio projetado", i => (i?.desvioProjetado == null ? "—" : sinal(i.desvioProjetado)), "projeção − meta"],
    ["Situação", i => (i ? SIT_TEXTO[i.situacao] ?? "—" : "—")],
  ];
  const ia = indicadoresSimulacao(atual), ib = indicadoresSimulacao(simulada);
  return (
    <section aria-labelledby="sim-titulo" style={{ border: "1px solid var(--linha)", borderRadius: 12, background: "var(--suave2)", padding: "14px 16px" }}>
      <h3 id="sim-titulo" style={{ margin: 0, fontSize: 14, fontWeight: 650, display: "flex", alignItems: "center", gap: 6 }}><Icone nome="simular" tam={15} cor="var(--azul)" />Simulação do impacto</h3>
      <p style={{ margin: "3px 0 10px", fontSize: 12.5, color: "var(--texto3)" }}>Com a produção real do mês ({tipo === "biometria_ok" ? ROTULO_APROVACAO.toLowerCase() : "instalações concluídas"}). Nada é gravado até você salvar.</p>
      {!simulada ? (
        <p style={{ margin: 0, fontSize: 13, color: "var(--texto3)" }}>Simulação disponível para o mês e o escopo carregados no painel. Ajuste o valor para ver o impacto.</p>
      ) : (
        <table className="num" style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead>
            <tr style={{ color: "var(--texto3)", fontSize: 12 }}>
              <th scope="col" style={{ textAlign: "left", fontWeight: 600, padding: "0 0 6px" }} />
              <th scope="col" style={{ textAlign: "right", fontWeight: 600, padding: "0 0 6px" }}>Atual</th>
              <th scope="col" style={{ textAlign: "right", fontWeight: 700, padding: "0 0 6px", color: "var(--azul)" }}>Simulada</th>
            </tr>
          </thead>
          <tbody>
            {linhas.map(([r, f, nota]) => {
              const a = f(ia), b = f(ib);
              return (
                <tr key={r} style={{ borderTop: "1px solid var(--linha)" }}>
                  <th scope="row" style={{ textAlign: "left", fontWeight: 500, color: "var(--texto2)", padding: "6px 0" }}>{r}{nota && <span style={{ display: "block", fontSize: 11.5, fontWeight: 400, color: "var(--texto4)" }}>{nota}</span>}</th>
                  <td style={{ textAlign: "right", color: "var(--texto3)", padding: "6px 0" }}>{a}</td>
                  <td style={{ textAlign: "right", fontWeight: 700, color: a !== b ? "var(--texto)" : "var(--texto2)", padding: "6px 0" }}>{b}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}

const rotuloTipoMeta = (t?: string) => t === "instalacoes" ? "Instalações concluídas" : t === "biometria_ok" ? ROTULO_APROVACAO : "—";

/** Histórico de alterações da meta (somente quem pode editar; o banco libera a leitura só para eles). */
function HistoricoMeta({ metaId, versao }: { metaId: number; versao: string }) {
  const [itens, setItens] = useState<AlteracaoMeta[] | null | undefined>(undefined);
  useEffect(() => {
    let vivo = true;
    setItens(undefined);
    carregarHistoricoMeta(metaId).then(r => { if (vivo) setItens(r); });
    return () => { vivo = false; };
  }, [metaId, versao]);
  return (
    <section aria-labelledby="hist-titulo" style={{ borderTop: "1px solid var(--linha)", paddingTop: 12 }}>
      <h3 id="hist-titulo" style={{ margin: "0 0 8px", fontSize: 13, fontWeight: 650, color: "var(--texto2)" }}>Histórico de alterações</h3>
      {itens === undefined ? <p style={{ margin: 0, fontSize: 12.5, color: "var(--texto3)" }}>Carregando…</p>
        : itens === null ? <p style={{ margin: 0, fontSize: 12.5, color: "var(--texto3)" }}>Histórico indisponível no momento.</p>
        : itens.length === 0 ? <p style={{ margin: 0, fontSize: 12.5, color: "var(--texto3)" }}>Nenhuma alteração registrada.</p>
        : <ol style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 6 }}>
            {itens.map(h => (
              <li key={h.id} style={{ fontSize: 12.5, color: "var(--texto2)", lineHeight: 1.45 }}>
                <span className="num" style={{ color: "var(--texto3)" }}>{new Date(h.created_at).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</span>
                {" · "}{descreverAlteracao(h, rotuloTipoMeta)}{h.usuario ? <span style={{ color: "var(--texto3)" }}> · {h.usuario}</span> : null}
              </li>
            ))}
          </ol>}
    </section>
  );
}

export function ModalMeta({ mesInicial, pdvInicial, equipeInicial, pdvs, equipes, metas, tipoPadrao, onFechar, onSalvar, onExcluir, simular, podeSalvar, preview }: {
  mesInicial: string; pdvInicial: number | null; equipeInicial: number | null;
  pdvs: { id: number; nome: string }[]; equipes: { id: number; nome: string; pdvId: number | null }[];
  metas: MetaComercial[]; tipoPadrao: TipoMeta;
  onFechar: () => void; onSalvar: (m: EntradaMeta) => Promise<void>; onExcluir: (m: MetaComercial) => Promise<void>;
  simular: (m: EntradaMeta) => CalculoMeta | null; podeSalvar: boolean; preview: boolean;
}) {
  const [mes, setMes] = useState(mesInicial);
  const [pdv, setPdv] = useState<number | null>(pdvInicial);
  const [equipe, setEquipe] = useState<number | null>(equipeInicial);
  const existente = useMemo(() => metaDoEscopo(metas, mes, pdv, equipe), [metas, mes, pdv, equipe]);
  const [tipo, setTipo] = useState<TipoMeta>(existente?.tipo ?? tipoPadrao);
  const [valor, setValor] = useState<string>(existente ? String(existente.valor) : "");
  const [dias, setDias] = useState<number[]>(existente?.dias_semana ?? [1, 2, 3, 4, 5, 6]);
  const [folgas, setFolgas] = useState<string[]>(existente?.dias_nao_produtivos ?? []);
  const [novaFolga, setNovaFolga] = useState("");
  const [estado, setEstado] = useState<{ tipo: "ok" | "erro" | "salvando" | null; msg?: string }>({ tipo: null });
  const [confirmarExclusao, setConfirmarExclusao] = useState(false);

  // ao trocar o escopo/mês, carrega a meta daquele escopo (ou limpa). Depende só do escopo,
  // para a mensagem de "salva" não sumir quando a lista de metas é recarregada.
  const escopo = `${mes}|${pdv}|${equipe}`;
  const escopoAnterior = useRef(escopo);
  useEffect(() => {
    if (escopoAnterior.current === escopo) return;
    escopoAnterior.current = escopo;
    setTipo(existente?.tipo ?? tipoPadrao);
    setValor(existente ? String(existente.valor) : "");
    setDias(existente?.dias_semana ?? [1, 2, 3, 4, 5, 6]);
    setFolgas(existente?.dias_nao_produtivos ?? []);
    setEstado({ tipo: null }); setConfirmarExclusao(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [escopo]);

  const equipesDoPdv = equipes.filter(e => pdv === null || e.pdvId === pdv);
  const folgasDoMes = folgas.filter(f => f.startsWith(mes));
  const prod = diasProdutivos(mes, dias, folgasDoMes);
  const v = Number(valor);
  const valido = Number.isInteger(v) && v > 0 && dias.length > 0 && prod.length > 0;
  const erroValor = valor !== "" && !(Number.isInteger(v) && v > 0) ? "Informe um número inteiro maior que zero." : null;
  const entrada: EntradaMeta = { competencia: inicioDoMes(mes), pdv_id: pdv, equipe_comercial_id: equipe, tipo, valor: v, dias_semana: [...dias].sort(), dias_nao_produtivos: folgasDoMes };
  const calcSimulado = valido ? simular(entrada) : null;
  const calcAtual = existente ? simular({ ...existente, competencia: inicioDoMes(mes) }) : null;

  const salvar = async () => {
    if (!valido) return;
    setEstado({ tipo: "salvando" });
    try {
      await onSalvar(entrada);
      setEstado({ tipo: "ok", msg: `Meta de ${nomeMes(mes)} salva.` });
    } catch (e: any) {
      setEstado({ tipo: "erro", msg: e?.code === "42501" ? "Você não tem permissão para alterar metas." : `Não foi possível salvar: ${e?.message ?? "erro desconhecido"}` });
    }
  };
  const excluir = async () => {
    if (!existente) return;
    setEstado({ tipo: "salvando" });
    try { await onExcluir(existente); setConfirmarExclusao(false); setValor(""); setEstado({ tipo: "ok", msg: "Meta removida." }); }
    catch (e: any) { setEstado({ tipo: "erro", msg: `Não foi possível remover: ${e?.message ?? "erro desconhecido"}` }); }
  };

  return (
    <Dialogo titulo={podeSalvar ? "Configurar meta comercial" : "Simular meta comercial"} largura={940}
      sub={podeSalvar ? "Cada mês tem sua própria meta. Alterar este mês não muda os anteriores." : "Simulação com a produção real do mês. Nada é gravado: somente os editores de metas autorizados configuram a meta."} onFechar={onFechar}
      rodape={<>
        {podeSalvar && existente?.id !== undefined && (confirmarExclusao
          ? <><span style={{ fontSize: 13, color: "var(--vermelho)", alignSelf: "center", marginRight: "auto" }}>Remover a meta de {nomeMes(mes)}?</span>
            <button type="button" className="btn" onClick={() => setConfirmarExclusao(false)}>Não</button>
            <button type="button" className="btn" style={{ color: "var(--vermelho)", borderColor: "var(--vermelho-b)" }} onClick={excluir}>Sim, remover</button></>
          : <button type="button" className="btn" style={{ marginRight: "auto", color: "var(--vermelho)" }} onClick={() => setConfirmarExclusao(true)}><Icone nome="lixo" tam={15} />Remover meta</button>)}
        {!confirmarExclusao && <>
          <button type="button" className="btn" onClick={onFechar}>{estado.tipo === "ok" || !podeSalvar ? "Fechar" : "Cancelar"}</button>
          {podeSalvar && <button type="button" className="btn btn-pri" disabled={!valido || estado.tipo === "salvando"} onClick={salvar}>{estado.tipo === "salvando" ? "Salvando…" : preview ? "Salvar (só neste navegador)" : "Salvar meta"}</button>}
        </>}
      </>}>
      {preview && <p role="note" style={{ margin: "0 0 14px", padding: "8px 12px", borderRadius: 8, background: "var(--ambar-s)", border: "1px solid var(--ambar-b)", color: "var(--ambar)", fontSize: 12.5, fontWeight: 600 }}>
        Configuração local de teste: a tabela de metas ainda não existe no banco (migration não aplicada). O que for salvo aqui fica só neste navegador.</p>}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(380px, 100%), 1fr))", gap: 20, alignItems: "start" }}>
      <div style={{ display: "grid", gap: 16 }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))", gap: 12 }}>
          <div><Rot htmlFor="m-mes">Mês de referência</Rot><input id="m-mes" type="month" style={campo} value={mes} onChange={e => e.target.value && setMes(e.target.value)} /></div>
          <div><Rot htmlFor="m-pdv">Empresa/PDV</Rot>
            <select id="m-pdv" style={campo} value={pdv ?? ""} onChange={e => { const x = e.target.value ? Number(e.target.value) : null; setPdv(x); setEquipe(null); }}>
              <option value="">Todas as Empresas/PDVs</option>{pdvs.map(p => <option key={p.id} value={p.id}>{p.nome}</option>)}
            </select></div>
          <div><Rot htmlFor="m-eq">Equipe</Rot>
            <select id="m-eq" style={campo} value={equipe ?? ""} onChange={e => setEquipe(e.target.value ? Number(e.target.value) : null)}>
              <option value="">Toda a operação</option>{equipesDoPdv.map(q => <option key={q.id} value={q.id}>{q.nome}</option>)}
            </select></div>
        </div>

        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend style={{ fontSize: 13, fontWeight: 600, color: "var(--texto2)", marginBottom: 6 }}>Tipo de meta</legend>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10 }}>
            {([["biometria_ok", ROTULO_APROVACAO, "1ª entrada da venda em Aguardando instalação, no dia. Nome provisório até a operação confirmar se equivale a Biometria OK."],
              ["instalacoes", "Instalações concluídas", "Vendas Instaladas/Backlog, no dia da instalação (regra oficial de metas e comissão)."]] as [TipoMeta, string, string][]).map(([t, r, d]) => (
              <label key={t} style={{ display: "flex", gap: 10, padding: "10px 12px", borderRadius: 10, cursor: "pointer", border: `1px solid ${tipo === t ? "var(--verde)" : "var(--borda)"}`, background: tipo === t ? "var(--verde-s)" : "#fff", boxShadow: tipo === t ? "0 0 0 1px var(--verde)" : "none" }}>
                <input type="radio" name="m-tipo" value={t} checked={tipo === t} onChange={() => setTipo(t)} style={{ marginTop: 3 }} />
                <span><span style={{ display: "block", fontSize: 13.5, fontWeight: 650 }}>{r}</span><span style={{ fontSize: 12, color: "var(--texto3)" }}>{d}</span></span>
              </label>
            ))}
          </div>
        </fieldset>

        <div>
          <Rot htmlFor="m-valor">Meta do mês</Rot>
          <input id="m-valor" type="number" inputMode="numeric" min={1} step={1} style={{ ...campo, maxWidth: 200, fontSize: 16, fontWeight: 600 }} value={valor}
            onChange={e => setValor(e.target.value)} aria-invalid={!!erroValor} aria-describedby="m-valor-ajuda" />
          <p id="m-valor-ajuda" className="num" style={{ margin: "6px 0 0", fontSize: 12.5, color: erroValor ? "var(--vermelho)" : "var(--texto3)" }}>
            {erroValor ?? (valido ? `${fmtInt(prod.length)} dias produtivos · meta diária planejada de ${fmtDec(v / prod.length)}` : `${fmtInt(prod.length)} dias produtivos no mês`)}
          </p>
        </div>

        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend style={{ fontSize: 13, fontWeight: 600, color: "var(--texto2)", marginBottom: 6 }}>Dias produtivos da semana</legend>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {SEMANA.map(([d, r]) => {
              const on = dias.includes(d);
              return <button key={d} type="button" aria-pressed={on} onClick={() => setDias(x => on ? x.filter(y => y !== d) : [...x, d])}
                style={{ height: 34, minWidth: 48, borderRadius: 8, border: `1px solid ${on ? "var(--verde-esc)" : "var(--borda)"}`, background: on ? "var(--verde-esc)" : "#fff", color: on ? "#fff" : "var(--texto3)", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>{r}</button>;
            })}
          </div>
        </fieldset>

        <div>
          <Rot htmlFor="m-folga" dica="Feriados ou folgas que não contam nos cálculos de ritmo.">Dias não produtivos</Rot>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <input id="m-folga" type="date" style={{ ...campo, maxWidth: 180 }} min={inicioDoMes(mes)} max={fimDoMes(mes)} value={novaFolga} onChange={e => setNovaFolga(e.target.value)} />
            <button type="button" className="btn" disabled={!novaFolga || !diasEntre(inicioDoMes(mes), fimDoMes(mes)).includes(novaFolga) || folgas.includes(novaFolga)}
              onClick={() => { setFolgas(f => [...f, novaFolga].sort()); setNovaFolga(""); }}>Adicionar</button>
          </div>
          {folgasDoMes.length > 0 && (
            <ul style={{ listStyle: "none", padding: 0, margin: "8px 0 0", display: "flex", gap: 6, flexWrap: "wrap" }}>
              {folgasDoMes.map(f => <li key={f}><button type="button" className="btn" style={{ height: 28, fontSize: 12 }} aria-label={`Remover ${dataBR(f)}`} onClick={() => setFolgas(x => x.filter(y => y !== f))}>{dataBR(f)}<Icone nome="fechar" tam={12} /></button></li>)}
            </ul>
          )}
        </div>

        {existente?.updated_at && <p style={{ margin: 0, fontSize: 12, color: "var(--texto3)" }}>Última alteração{existente.atualizado_por ? ` por ${existente.atualizado_por}` : ""} em {new Date(existente.updated_at).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}.</p>}
        {estado.tipo === "erro" && <p role="alert" style={{ margin: 0, padding: "8px 12px", borderRadius: 8, background: "var(--vermelho-s)", border: "1px solid var(--vermelho-b)", color: "var(--vermelho)", fontSize: 13 }}>{estado.msg}</p>}
        {estado.tipo === "ok" && <p role="status" style={{ margin: 0, padding: "8px 12px", borderRadius: 8, background: "var(--verde-s)", border: "1px solid var(--verde-b)", color: "var(--verde)", fontSize: 13, fontWeight: 600 }}>{estado.msg}</p>}
        {podeSalvar && !preview && existente?.id != null && <HistoricoMeta metaId={Number(existente.id)} versao={String(existente.updated_at ?? "")} />}
      </div>
      <Simulacao atual={calcAtual} simulada={calcSimulado} valorAtual={existente?.valor ?? null} valorSimulado={valido ? v : null} tipo={tipo} />
      </div>
    </Dialogo>
  );
}

export function ModalVendedores({ linhas, metrica, nomeEquipe, bioDisponivel, rotulo, onFechar }: {
  linhas: LinhaVendedor[]; metrica: TipoMeta; nomeEquipe: (id: number | null) => string; bioDisponivel: boolean; rotulo: string; onFechar: () => void;
}) {
  return (
    <Dialogo titulo="Todos os vendedores elegíveis" largura={1180} onFechar={onFechar}
      sub={<>{fmtInt(linhas.length)} vendedores de equipes com atividade · {rotulo} · mesma ordem do ranking</>}>
      <div style={{ margin: "0 -20px" }}><TabelaVendedores linhas={linhas} metrica={metrica} nomeEquipe={nomeEquipe} bioDisponivel={bioDisponivel} /></div>
    </Dialogo>
  );
}
