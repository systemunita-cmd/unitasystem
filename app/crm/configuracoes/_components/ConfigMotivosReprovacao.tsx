"use client";
// ═══════════════════════════════════════════════════════════════════════
// ⛔ Configurações → Vendas → Motivos de reprovação (14/11/2026)
// ═══════════════════════════════════════════════════════════════════════
// Lista que aparece na venda quando o status é REPROVADA. A venda grava o TEXTO do motivo,
// então renomear/inativar aqui não muda as vendas antigas. Não existe apagar: só inativar.
// Gravação direta na tabela venda_motivos_reprovacao; o banco só deixa a Administração Geral alterar.
import { useEffect, useState } from "react";
import { supabase } from "../../../lib/supabase";

type Motivo = { id: number; nome: string; ativo: boolean; ordem: number };
type Props = { isMobile: boolean; cardStyle: React.CSSProperties; IS: React.CSSProperties; podeGerenciar: boolean };

const limpar = (s: string) => s.trim().replace(/\s+/g, " ");
const chave = (s: string) => limpar(s).toLocaleLowerCase("pt-BR");

export function ConfigMotivosReprovacao({ isMobile, cardStyle, IS, podeGerenciar }: Props) {
  const [motivos, setMotivos] = useState<Motivo[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [faltaTabela, setFaltaTabela] = useState(false);
  const [erro, setErro] = useState("");
  const [novo, setNovo] = useState("");
  const [editando, setEditando] = useState<{ id: number; nome: string } | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [usos, setUsos] = useState<Record<string, number>>({});

  const carregar = async () => {
    const { data, error } = await supabase.from("venda_motivos_reprovacao").select("id,nome,ativo,ordem").order("ordem").order("id");
    if (error) { if (error.code === "PGRST205" || /does not exist|schema cache/i.test(error.message)) setFaltaTabela(true); else setErro(error.message); }
    else setMotivos((data || []) as Motivo[]);
    setCarregando(false);
    // quantas vendas reprovadas usam cada motivo (só para informação)
    const r = await supabase.from("proposta").select("dados_customizados->>motivo_reprovacao").eq("status_venda", "REPROVADA").limit(5000);
    if (!r.error) {
      const c: Record<string, number> = {};
      for (const l of (r.data || []) as any[]) { const m = l.motivo_reprovacao; if (m) c[chave(m)] = (c[chave(m)] || 0) + 1; }
      setUsos(c);
    }
  };
  useEffect(() => { carregar(); }, []);

  const nomeValido = (nome: string, ignorarId?: number): string | null => {
    const n = limpar(nome);
    if (n.length < 2) return "Escreva o motivo (pelo menos 2 letras).";
    if (n.length > 60) return "Use no máximo 60 caracteres — o motivo precisa ser curto.";
    if (motivos.some(m => m.id !== ignorarId && chave(m.nome) === chave(n))) return "Já existe um motivo com esse nome.";
    return null;
  };

  const executar = async (acao: () => PromiseLike<{ error: any }>) => {
    setSalvando(true); setErro("");
    const { error } = await acao();
    setSalvando(false);
    if (error) { setErro(/row-level security|permission/i.test(error.message) ? "Só a Administração Geral pode alterar os motivos." : error.message); return false; }
    await carregar(); return true;
  };

  const adicionar = async () => {
    const problema = nomeValido(novo); if (problema) { setErro(problema); return; }
    const maior = motivos.filter(m => m.ordem < 999).reduce((a, m) => Math.max(a, m.ordem), 0);
    if (await executar(() => supabase.from("venda_motivos_reprovacao").insert({ nome: limpar(novo), ordem: maior + 10 }))) setNovo("");
  };
  const renomear = async () => {
    if (!editando) return;
    const problema = nomeValido(editando.nome, editando.id); if (problema) { setErro(problema); return; }
    const antigo = motivos.find(m => m.id === editando.id);
    if (antigo && limpar(antigo.nome) !== limpar(editando.nome) &&
      !confirm(`Renomear "${antigo.nome}" para "${limpar(editando.nome)}"?\n\nVale para as próximas reprovações. As vendas já reprovadas continuam com "${antigo.nome}".`)) return;
    if (await executar(() => supabase.from("venda_motivos_reprovacao").update({ nome: limpar(editando.nome) }).eq("id", editando.id))) setEditando(null);
  };
  const alternar = async (m: Motivo) => {
    if (m.ativo && !confirm(`Inativar "${m.nome}"?\n\nEle some da lista ao reprovar uma venda. As vendas que já usam esse motivo não mudam.`)) return;
    await executar(() => supabase.from("venda_motivos_reprovacao").update({ ativo: !m.ativo }).eq("id", m.id));
  };
  const mover = async (m: Motivo, dir: -1 | 1) => {
    const lista = motivos.filter(x => x.ativo === m.ativo);
    const i = lista.findIndex(x => x.id === m.id); const outro = lista[i + dir];
    if (!outro) return;
    setSalvando(true);
    const r1 = await supabase.from("venda_motivos_reprovacao").update({ ordem: outro.ordem }).eq("id", m.id);
    const r2 = r1.error ? r1 : await supabase.from("venda_motivos_reprovacao").update({ ordem: m.ordem === outro.ordem ? m.ordem + dir : m.ordem }).eq("id", outro.id);
    setSalvando(false);
    if (r2.error) setErro(r2.error.message);
    await carregar();
  };

  const btn = (cor: string, bg: string, borda: string): React.CSSProperties => ({ background: bg, color: cor, border: `1px solid ${borda}`, borderRadius: 8, padding: "5px 10px", fontSize: 11, fontWeight: 700, cursor: salvando ? "wait" : "pointer", whiteSpace: "nowrap" });
  const ativos = motivos.filter(m => m.ativo), inativos = motivos.filter(m => !m.ativo);

  const linha = (m: Motivo, i: number, lista: Motivo[]) => (
    <div key={m.id} data-motivo={m.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 10px", borderBottom: "1px solid #f1f5f9", flexWrap: isMobile ? "wrap" : "nowrap", opacity: m.ativo ? 1 : 0.6 }}>
      {editando?.id === m.id ? (
        <>
          <input autoFocus value={editando.nome} maxLength={60} onChange={e => setEditando({ id: m.id, nome: e.target.value })}
            onKeyDown={e => { if (e.key === "Enter") renomear(); if (e.key === "Escape") setEditando(null); }}
            aria-label="Novo nome do motivo" style={{ ...IS, flex: 1, minWidth: 180 }} />
          <button disabled={salvando} onClick={renomear} style={btn("#047857", "#ecfdf5", "#a7f3d0")}>Salvar</button>
          <button disabled={salvando} onClick={() => setEditando(null)} style={btn("#475569", "#f8fafc", "#e2e8f0")}>Cancelar</button>
        </>
      ) : (
        <>
          <span style={{ flex: 1, fontSize: 13, fontWeight: 600, color: "#1f2937" }}>{m.nome}</span>
          <span title="Vendas reprovadas com este motivo" style={{ fontSize: 11, color: "#64748b", whiteSpace: "nowrap" }}>{usos[chave(m.nome)] || 0} venda(s)</span>
          {!m.ativo && <span style={{ fontSize: 10, fontWeight: 800, color: "#b91c1c", background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 999, padding: "2px 8px" }}>Inativo</span>}
          {podeGerenciar && <>
            {m.ativo && <button disabled={salvando || i === 0} onClick={() => mover(m, -1)} title="Subir" aria-label={`Subir ${m.nome}`} style={btn("#475569", "#f8fafc", "#e2e8f0")}>↑</button>}
            {m.ativo && <button disabled={salvando || i === lista.length - 1} onClick={() => mover(m, 1)} title="Descer" aria-label={`Descer ${m.nome}`} style={btn("#475569", "#f8fafc", "#e2e8f0")}>↓</button>}
            <button disabled={salvando} onClick={() => setEditando({ id: m.id, nome: m.nome })} style={btn("#2563eb", "#eff6ff", "#bfdbfe")}>✏️ Renomear</button>
            <button disabled={salvando} onClick={() => alternar(m)} style={m.ativo ? btn("#dc2626", "#fef2f2", "#fecaca") : btn("#047857", "#ecfdf5", "#a7f3d0")}>{m.ativo ? "⛔ Inativar" : "✅ Reativar"}</button>
          </>}
        </>
      )}
    </div>
  );

  return (
    <div data-config-motivos="1" style={{ ...cardStyle, padding: 0, overflow: "hidden" }}>
      <div style={{ padding: "14px 16px", borderBottom: "1px solid #e5e7eb", background: "#fafafa" }}>
        <b style={{ fontSize: 15, color: "#1f2937" }}>⛔ Motivos de reprovação</b>
        <p style={{ margin: "4px 0 0", fontSize: 12, color: "#64748b" }}>
          Aparecem para escolher quando uma venda é marcada como <b>REPROVADA</b>. Use nomes curtos e claros.
          Renomear ou inativar não muda as vendas já reprovadas.
        </p>
      </div>
      {carregando ? <p style={{ padding: 16, fontSize: 13, color: "#64748b" }}>Carregando...</p>
        : faltaTabela ? <p style={{ padding: 16, fontSize: 13, color: "#92400e" }}>A tabela de motivos ainda não foi criada no banco (aplicar <code>20261114_motivos_reprovacao.sql</code>).</p>
        : <>
          {podeGerenciar && (
            <div style={{ display: "flex", gap: 8, padding: "12px 16px", borderBottom: "1px solid #f1f5f9", flexWrap: "wrap" }}>
              <input value={novo} maxLength={60} onChange={e => { setNovo(e.target.value); setErro(""); }} onKeyDown={e => e.key === "Enter" && adicionar()}
                placeholder="Novo motivo (ex.: Cliente sem documento)" aria-label="Novo motivo de reprovação" style={{ ...IS, flex: "1 1 260px" }} />
              <button disabled={salvando || !limpar(novo)} onClick={adicionar}
                style={{ background: "#16a34a", color: "#fff", border: "none", borderRadius: 10, padding: "9px 16px", fontSize: 13, fontWeight: 700, cursor: "pointer", opacity: !limpar(novo) ? 0.5 : 1 }}>＋ Adicionar</button>
            </div>
          )}
          {erro && <p data-erro-motivo="1" style={{ margin: 0, padding: "8px 16px", fontSize: 12, color: "#b91c1c", background: "#fef2f2" }}>{erro}</p>}
          {ativos.map((m, i) => linha(m, i, ativos))}
          {ativos.length === 0 && <p style={{ padding: 16, fontSize: 13, color: "#64748b" }}>Nenhum motivo ativo.</p>}
          {inativos.length > 0 && <>
            <div style={{ padding: "8px 16px", fontSize: 11, fontWeight: 800, color: "#94a3b8", textTransform: "uppercase", letterSpacing: 0.5, background: "#f8fafc" }}>Inativos</div>
            {inativos.map((m, i) => linha(m, i, inativos))}
          </>}
        </>}
    </div>
  );
}
