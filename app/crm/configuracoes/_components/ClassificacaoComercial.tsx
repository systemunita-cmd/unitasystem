"use client";
// ═══════════════════════════════════════════════════════════════════════════
// Classificação comercial (usada pelo Painel Executivo Comercial)
//  • Categoria de cada equipe comercial (fila): equipe / indicação / parceiro / não comercial
//  • Parceiros comerciais: usuários cujas vendas contam nos totais, mas não no ranking/Top 10
// NÃO altera perfil de acesso, grupo de permissão, PDV ou equipe do usuário: é só a
// classificação comercial (tabelas comercial_categorias_filas e comercial_parceiros).
// Edição restrita a administradores — a regra vale no banco (RLS da migration
// 20261210_painel_executivo_comercial.sql); a tela só espelha essa regra.
// ═══════════════════════════════════════════════════════════════════════════
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../../../lib/supabase";
import { categoriaDaEquipe, type CategoriaEquipe } from "../../../lib/painel_comercial";

type Fila = { id: number; nome: string; equipe_id?: number | null; ativo?: boolean | null };
type Usuario = { id?: number; nome: string; email: string; ativo?: boolean };
type Parceiro = { id: number; usuario_id: number | null; apelidos: string[] | null; ativo: boolean };
type Historico = { id: number; tabela: string; registro_id: number; acao: string; antes: any; depois: any; usuario: string | null; created_at: string };

const ROTULO: Record<CategoriaEquipe, string> = {
  equipe: "Equipe comercial (entra no ranking)",
  indicacao: "Indicação (fora do ranking)",
  parceiro: "Parceiro (fora do ranking)",
  nao_comercial: "Não comercial (cobrança, suporte…)",
};
function descreverHistorico(h: Historico, filas: Fila[], usuarios: Map<number, Usuario>): string {
  if (h.tabela === "comercial_categorias_filas") {
    const nome = filas.find(f => f.id === Number(h.registro_id))?.nome ?? `Equipe ${h.registro_id}`;
    const de = h.antes?.categoria ? ROTULO[h.antes.categoria as CategoriaEquipe]?.split(" (")[0] : null;
    const para = h.depois?.categoria ? ROTULO[h.depois.categoria as CategoriaEquipe]?.split(" (")[0] : null;
    return h.acao === "excluiu" ? `${nome}: classificação removida` : `${nome}: ${de ? `${de} → ` : ""}${para ?? "—"}`;
  }
  const uid = Number(h.depois?.usuario_id ?? h.antes?.usuario_id);
  const nome = usuarios.get(uid)?.nome ?? `Usuário ${uid}`;
  const ativo = h.depois?.ativo;
  return h.acao === "excluiu" ? `${nome}: parceiro excluído` : ativo === false ? `${nome}: deixou de ser parceiro` : `${nome}: marcado como parceiro`;
}
const ausente = (e: any) => !!e && (["42P01", "PGRST205", "PGRST202", "42883"].includes(String(e.code)) || /does not exist|could not find/i.test(String(e.message)));

/** `cliente` só existe para a pré-visualização local (/dev/classificacao-comercial); na tela real é sempre o Supabase. */
export function ClassificacaoComercial({ filas, usuarios, cardStyle, isMobile, cliente }: { filas: Fila[]; usuarios: Usuario[]; cardStyle: React.CSSProperties; isMobile: boolean; cliente?: typeof supabase }) {
  const db = cliente ?? supabase;
  const [estado, setEstado] = useState<"carregando" | "ok" | "sem_migration" | "erro">("carregando");
  const [admin, setAdmin] = useState(false);
  const [categorias, setCategorias] = useState<Map<number, CategoriaEquipe>>(new Map());
  const [parceiros, setParceiros] = useState<Parceiro[]>([]);
  const [novoParceiro, setNovoParceiro] = useState("");
  const [msg, setMsg] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [historico, setHistorico] = useState<Historico[] | null>(null);  // null = sem leitura (não admin) ou indisponível

  const carregar = useCallback(async () => {
    const [pe, cf, pc] = await Promise.all([
      db.rpc("comercial_pode_editar_metas"),
      db.from("comercial_categorias_filas").select("fila_id, categoria"),
      db.from("comercial_parceiros").select("id, usuario_id, apelidos, ativo"),
    ]);
    if (ausente(cf.error) || ausente(pc.error)) { setEstado("sem_migration"); return; }
    if (cf.error || pc.error) { setEstado("erro"); setMsg({ tipo: "erro", texto: `Não foi possível carregar: ${(cf.error || pc.error)?.message}` }); return; }
    setAdmin(!pe.error && !!pe.data);
    setCategorias(new Map(((cf.data as any[]) || []).map(c => [Number(c.fila_id), c.categoria])));
    setParceiros(((pc.data as Parceiro[]) || []));
    // auditoria (leitura só para administradores no banco): últimas 8 alterações
    const h = await db.from("comercial_classificacao_historico").select("id, tabela, registro_id, acao, antes, depois, usuario, created_at").order("created_at", { ascending: false }).limit(8);
    setHistorico(h.error ? null : ((h.data as Historico[]) || []));
    setEstado("ok");
  }, [db]);
  useEffect(() => { carregar(); }, [carregar]);

  const usuarioPorId = useMemo(() => new Map(usuarios.filter(u => u.id).map(u => [Number(u.id), u])), [usuarios]);
  const ativos = parceiros.filter(p => p.ativo);
  const idsParceiros = new Set(ativos.map(p => Number(p.usuario_id)));
  const candidatos = usuarios.filter(u => u.id && u.ativo !== false && !idsParceiros.has(Number(u.id))).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));

  const executar = async (acao: () => PromiseLike<{ error: any }>, ok: string) => {
    setSalvando(true); setMsg(null);
    const { error } = await acao();
    setSalvando(false);
    if (error) { setMsg({ tipo: "erro", texto: error.code === "42501" ? "Sem permissão: somente administradores alteram a classificação comercial." : `Não foi possível salvar: ${error.message}` }); return; }
    setMsg({ tipo: "ok", texto: ok });
    await carregar();
  };
  const salvarCategoria = (filaId: number, categoria: CategoriaEquipe) =>
    executar(() => db.from("comercial_categorias_filas").upsert({ fila_id: filaId, categoria, updated_at: new Date().toISOString() }, { onConflict: "fila_id" }), "Categoria da equipe salva.");
  const marcarParceiro = (usuarioId: number) =>
    executar(() => db.from("comercial_parceiros").upsert({ usuario_id: usuarioId, ativo: true, updated_at: new Date().toISOString() }, { onConflict: "usuario_id" }), "Parceiro cadastrado. Ele sai do ranking e do Top 10; as vendas continuam nos totais.");
  const desmarcarParceiro = (p: Parceiro) =>
    executar(() => db.from("comercial_parceiros").update({ ativo: false, updated_at: new Date().toISOString() }).eq("id", p.id), "Parceiro removido da classificação (histórico mantido).");

  const titulo = (
    <div style={{ marginBottom: 12 }}>
      <p style={{ margin: 0, fontSize: 15, fontWeight: 700, color: "#0f172a" }}>Classificação comercial</p>
      <p style={{ margin: "3px 0 0", fontSize: 13, color: "#64748b", lineHeight: 1.5 }}>
        Define quem entra no ranking e no Top 10 do Painel Executivo Comercial. <b style={{ color: "#334155" }}>Não altera</b> perfil de acesso, grupo de permissão, PDV ou equipe do usuário.
      </p>
    </div>
  );
  const sel: React.CSSProperties = { height: 34, border: "1px solid #e2e8f0", borderRadius: 8, padding: "0 10px", fontSize: 13, background: "#fff", color: "#0f172a", maxWidth: "100%" };

  if (estado === "carregando") return <div style={{ ...cardStyle, padding: 20 }}>{titulo}<p style={{ margin: 0, fontSize: 13, color: "#64748b" }}>Carregando…</p></div>;
  if (estado === "sem_migration") {
    return (
      <div style={{ ...cardStyle, padding: 20 }}>
        {titulo}
        <p style={{ margin: "0 0 10px", padding: "8px 12px", borderRadius: 8, background: "#fffbeb", border: "1px solid #fde68a", color: "#92400e", fontSize: 13 }}>
          Disponível depois que a migration 20261210_painel_executivo_comercial.sql for aplicada. Até lá o painel usa a classificação provisória pelo nome da equipe, mostrada abaixo.
        </p>
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 4, fontSize: 13, color: "#334155" }}>
          {filas.map(f => <li key={f.id}>{f.nome} — <span style={{ color: "#64748b" }}>{ROTULO[categoriaDaEquipe({ nome: f.nome, categoria_comercial: null }).categoria]}</span></li>)}
        </ul>
      </div>
    );
  }
  return (
    <div style={{ ...cardStyle, padding: 20 }}>
      {titulo}
      {!admin && <p style={{ margin: "0 0 12px", fontSize: 13, color: "#64748b" }}>Somente administradores alteram esta classificação. Você está vendo em modo leitura.</p>}
      {msg && <p role={msg.tipo === "erro" ? "alert" : "status"} style={{ margin: "0 0 12px", padding: "8px 12px", borderRadius: 8, fontSize: 13, background: msg.tipo === "ok" ? "#ecfdf5" : "#fef2f2", border: `1px solid ${msg.tipo === "ok" ? "#a7f3d0" : "#fecaca"}`, color: msg.tipo === "ok" ? "#047857" : "#b91c1c" }}>{msg.texto}</p>}

      <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "minmax(0,1.2fr) minmax(0,1fr)", gap: 20 }}>
        <section aria-labelledby="cc-equipes">
          <p id="cc-equipes" style={{ margin: "0 0 8px", fontSize: 13, fontWeight: 700, color: "#334155" }}>Categoria das equipes</p>
          <div style={{ display: "grid", gap: 6 }}>
            {filas.map(f => {
              const atual = categorias.get(f.id) ?? null;
              const efetiva = atual ?? categoriaDaEquipe({ nome: f.nome, categoria_comercial: null }).categoria;
              return (
                <div key={f.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap", padding: "6px 0", borderBottom: "1px solid #f1f5f9" }}>
                  <span style={{ fontSize: 13.5, fontWeight: 600, color: "#0f172a" }}>{f.nome}{!atual && <span style={{ fontSize: 11.5, fontWeight: 500, color: "#b45309", marginLeft: 6 }}>provisória</span>}</span>
                  <select aria-label={`Categoria de ${f.nome}`} style={sel} value={efetiva} disabled={!admin || salvando} onChange={e => salvarCategoria(f.id, e.target.value as CategoriaEquipe)}>
                    {(Object.keys(ROTULO) as CategoriaEquipe[]).map(c => <option key={c} value={c}>{ROTULO[c]}</option>)}
                  </select>
                </div>
              );
            })}
          </div>
        </section>

        <section aria-labelledby="cc-parceiros">
          <p id="cc-parceiros" style={{ margin: "0 0 8px", fontSize: 13, fontWeight: 700, color: "#334155" }}>Parceiros comerciais</p>
          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 6 }}>
            {ativos.length === 0 && <li style={{ fontSize: 13, color: "#64748b" }}>Nenhum parceiro cadastrado.</li>}
            {ativos.map(p => {
              const u = p.usuario_id ? usuarioPorId.get(Number(p.usuario_id)) : null;
              return (
                <li key={p.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, padding: "6px 0", borderBottom: "1px solid #f1f5f9" }}>
                  <span style={{ fontSize: 13.5, color: "#0f172a", minWidth: 0 }}>
                    <b style={{ fontWeight: 600 }}>{u?.nome ?? (p.usuario_id ? `Usuário ${p.usuario_id}` : (p.apelidos ?? []).join(", "))}</b>
                    {u?.email && <span style={{ display: "block", fontSize: 12, color: "#64748b" }}>{u.email}</span>}
                  </span>
                  {admin && <button type="button" disabled={salvando} onClick={() => desmarcarParceiro(p)} style={{ height: 30, padding: "0 10px", borderRadius: 8, border: "1px solid #e2e8f0", background: "#fff", color: "#b91c1c", fontSize: 12.5, fontWeight: 600, cursor: "pointer" }}>Remover</button>}
                </li>
              );
            })}
          </ul>
          {admin && (
            <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
              <select aria-label="Usuário para marcar como parceiro" style={{ ...sel, flex: "1 1 200px" }} value={novoParceiro} onChange={e => setNovoParceiro(e.target.value)}>
                <option value="">Selecione um usuário…</option>
                {candidatos.map(u => <option key={u.id} value={u.id}>{u.nome} — {u.email}</option>)}
              </select>
              <button type="button" disabled={!novoParceiro || salvando} onClick={async () => { await marcarParceiro(Number(novoParceiro)); setNovoParceiro(""); }}
                style={{ height: 34, padding: "0 14px", borderRadius: 8, border: "1px solid #047857", background: "#047857", color: "#fff", fontSize: 13, fontWeight: 600, cursor: "pointer", opacity: !novoParceiro || salvando ? 0.55 : 1 }}>Marcar como parceiro</button>
            </div>
          )}
        </section>
      </div>

      {admin && historico && (
        <section aria-labelledby="cc-hist" style={{ marginTop: 18, paddingTop: 14, borderTop: "1px solid #f1f5f9" }}>
          <p id="cc-hist" style={{ margin: "0 0 8px", fontSize: 13, fontWeight: 700, color: "#334155" }}>Últimas alterações <span style={{ fontWeight: 500, color: "#64748b" }}>· registradas pelo banco (autor e data)</span></p>
          {historico.length === 0 ? <p style={{ margin: 0, fontSize: 13, color: "#64748b" }}>Nenhuma alteração registrada ainda.</p> : (
            <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 4 }}>
              {historico.map(h => <li key={h.id} style={{ fontSize: 12.5, color: "#334155", display: "flex", gap: 8, flexWrap: "wrap" }}>
                <span style={{ color: "#64748b", fontVariantNumeric: "tabular-nums" }}>{new Date(h.created_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</span>
                <span>{descreverHistorico(h, filas, usuarioPorId)}</span>
                <span style={{ color: "#64748b" }}>· {h.usuario ?? "autor não identificado"}</span>
              </li>)}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
