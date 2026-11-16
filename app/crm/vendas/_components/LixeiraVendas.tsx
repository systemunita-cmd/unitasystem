"use client";
// ═══════════════════════════════════════════════════════════════════════
// 🗑️ Lixeira de vendas (14/11/2026)
// ═══════════════════════════════════════════════════════════════════════
// Vendas excluídas ficam guardadas em proposta_lixeira (gatilho no banco) junto com
// faturas, suporte e inadimplência. Aqui a Administração Geral vê e restaura.
// Tudo passa pelas funções do banco (listar_lixeira_propostas / restaurar_proposta_lixeira),
// que conferem a permissão de novo — esconder o botão é só conforto.
import { useEffect, useMemo, useState } from "react";
import { supabase } from "../../../lib/supabase";

type ItemLixeira = {
  id: number; proposta_id: number; excluida_em: string; excluida_por: string | null;
  restaurada_em: string | null; restaurada_por: string | null;
  nome: string | null; cpf: string | null; vendedor: string | null; plano: string | null; status_venda: string | null;
  data_instalacao: string | null; criada_em: string | null;
  qtd_faturas: number; qtd_suporte: number; qtd_inadimplencia: number; ja_existe: boolean;
};

const dataHora = (v?: string | null) => v ? new Date(v).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";
const data = (v?: string | null) => v ? new Date(`${String(v).slice(0, 10)}T00:00:00`).toLocaleDateString("pt-BR") : "—";
const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function LixeiraVendas({ onFechar, onRestaurada }: { onFechar: () => void; onRestaurada: (propostaId: number, nome: string) => Promise<void> | void }) {
  const [itens, setItens] = useState<ItemLixeira[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [busca, setBusca] = useState("");
  const [mostrarRestauradas, setMostrarRestauradas] = useState(false);
  const [restaurando, setRestaurando] = useState<number | null>(null);

  const carregar = async () => {
    setErro("");
    const { data: linhas, error } = await supabase.rpc("listar_lixeira_propostas");
    if (error) setErro(error.message); else setItens((linhas || []) as ItemLixeira[]);
    setCarregando(false);
  };
  useEffect(() => { carregar(); }, []);

  const visiveis = useMemo(() => {
    const q = semAcento(busca.trim());
    const digitos = busca.replace(/\D/g, "");
    return itens.filter(i => (mostrarRestauradas || !i.restaurada_em) && (!q
      || semAcento(`${i.nome || ""} ${i.vendedor || ""} ${i.plano || ""} ${i.excluida_por || ""} ${i.proposta_id}`).includes(q)
      || (digitos.length >= 3 && String(i.cpf || "").replace(/\D/g, "").includes(digitos))));
  }, [itens, busca, mostrarRestauradas]);
  const naLixeira = itens.filter(i => !i.restaurada_em).length;

  const restaurar = async (i: ItemLixeira) => {
    const ligados = [i.qtd_faturas && `${i.qtd_faturas} fatura(s)`, i.qtd_suporte && `${i.qtd_suporte} chamado(s) de suporte`, i.qtd_inadimplencia && `${i.qtd_inadimplencia} registro(s) de inadimplência`].filter(Boolean).join(", ");
    if (!confirm(`Restaurar a venda de ${i.nome || "cliente sem nome"} (nº ${i.proposta_id})?\n\nEla volta para a lista de Vendas exatamente como estava${ligados ? `, junto com ${ligados}` : ""}.\nNenhuma mensagem é enviada ao cliente.`)) return;
    setRestaurando(i.id);
    const { error } = await supabase.rpc("restaurar_proposta_lixeira", { p_lixeira_id: i.id });
    if (error) { alert("Não foi possível restaurar: " + error.message); setRestaurando(null); return; }
    await onRestaurada(i.proposta_id, i.nome || "");
    await carregar();
    setRestaurando(null);
    alert("✅ Venda restaurada!");
  };

  const th: React.CSSProperties = { textAlign: "left", padding: "9px 10px", fontSize: 10, fontWeight: 800, color: "#64748b", textTransform: "uppercase", letterSpacing: ".04em", borderBottom: "1px solid #e5e7eb", whiteSpace: "nowrap", background: "#f8fafc", position: "sticky", top: 0 };
  const td: React.CSSProperties = { padding: "9px 10px", fontSize: 12, color: "#1f2937", borderBottom: "1px solid #f1f5f9", verticalAlign: "top" };

  return (
    <div onClick={() => restaurando == null && onFechar()} data-lixeira="1"
      style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.5)", backdropFilter: "blur(4px)", zIndex: 2100, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div onClick={e => e.stopPropagation()} role="dialog" aria-label="Lixeira de vendas"
        style={{ background: "#fff", borderRadius: 14, width: "100%", maxWidth: 1100, maxHeight: "88vh", display: "flex", flexDirection: "column", overflow: "hidden", boxShadow: "0 20px 50px rgba(0,0,0,0.15)" }}>
        <div style={{ padding: "16px 20px", borderBottom: "1px solid #e5e7eb", display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: "#1f2937" }}>🗑️ Lixeira de vendas</h2>
            <p style={{ margin: "4px 0 0", fontSize: 12, color: "#64748b" }}>
              Vendas excluídas ficam guardadas aqui com faturas, suporte e inadimplência. Enquanto estão na lixeira não contam em comissão, cobrança nem relatórios.
            </p>
          </div>
          <button onClick={onFechar} disabled={restaurando != null} aria-label="Fechar" style={{ border: "none", background: "transparent", fontSize: 22, cursor: "pointer", color: "#64748b" }}>×</button>
        </div>
        <div style={{ padding: "12px 20px", display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", borderBottom: "1px solid #f1f5f9" }}>
          <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="🔍 Buscar por cliente, CPF, vendedor, plano ou nº" aria-label="Buscar na lixeira"
            style={{ flex: "1 1 260px", border: "1px solid #e5e7eb", borderRadius: 20, padding: "8px 14px", fontSize: 13 }} />
          <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12, color: "#475569", cursor: "pointer" }}>
            <input type="checkbox" checked={mostrarRestauradas} onChange={e => setMostrarRestauradas(e.target.checked)} /> Mostrar também as já restauradas
          </label>
          <span style={{ fontSize: 12, fontWeight: 700, color: "#b91c1c", background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 999, padding: "4px 10px" }}>{naLixeira} na lixeira</span>
        </div>
        <div style={{ overflow: "auto", flex: 1 }}>
          {carregando ? <p style={{ padding: 24, color: "#64748b", fontSize: 13 }}>Carregando...</p>
            : erro ? <p style={{ padding: 24, color: "#b91c1c", fontSize: 13 }}>Erro ao abrir a lixeira: {erro}</p>
            : visiveis.length === 0 ? <p style={{ padding: 24, color: "#64748b", fontSize: 13 }}>{itens.length === 0 ? "A lixeira está vazia. As vendas excluídas a partir de agora aparecem aqui." : "Nenhuma venda encontrada com esse filtro."}</p>
            : <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead><tr>{["Nº", "Cliente", "Vendedor", "Plano", "Status", "Lançada", "Excluída", "Junto", ""].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
              <tbody>{visiveis.map(i => <tr key={i.id} data-item-lixeira={i.id} style={{ background: i.restaurada_em ? "#f8fafc" : undefined }}>
                <td style={{ ...td, color: "#64748b" }}>{i.proposta_id}</td>
                <td style={td}><b>{i.nome || "—"}</b>{i.cpf && <div style={{ color: "#64748b", fontSize: 11 }}>{i.cpf}</div>}</td>
                <td style={td}>{i.vendedor || "—"}</td>
                <td style={td}>{i.plano || "—"}</td>
                <td style={td}>{i.status_venda || "—"}{i.data_instalacao && <div style={{ color: "#64748b", fontSize: 11 }}>Inst. {data(i.data_instalacao)}</div>}</td>
                <td style={td}>{data(i.criada_em)}</td>
                <td style={td}>{dataHora(i.excluida_em)}<div style={{ color: "#64748b", fontSize: 11 }}>{i.excluida_por || "sistema"}</div></td>
                <td style={{ ...td, fontSize: 11, color: "#475569" }}>{[i.qtd_faturas ? `${i.qtd_faturas} fatura(s)` : "", i.qtd_suporte ? `${i.qtd_suporte} suporte` : "", i.qtd_inadimplencia ? `${i.qtd_inadimplencia} inadimpl.` : ""].filter(Boolean).join(" · ") || "—"}</td>
                <td style={{ ...td, whiteSpace: "nowrap" }}>
                  {i.restaurada_em
                    ? <span style={{ fontSize: 11, color: "#047857" }}>✅ Restaurada {dataHora(i.restaurada_em)}{i.restaurada_por ? <><br />por {i.restaurada_por}</> : null}</span>
                    : i.ja_existe
                      ? <span title="Já existe uma venda com esse número na lista" style={{ fontSize: 11, color: "#92400e" }}>⚠️ Nº já em uso</span>
                      : <button onClick={() => restaurar(i)} disabled={restaurando != null}
                          style={{ background: "#ecfdf5", color: "#047857", border: "1px solid #a7f3d0", borderRadius: 8, padding: "6px 12px", fontSize: 12, fontWeight: 700, cursor: restaurando != null ? "wait" : "pointer" }}>
                          {restaurando === i.id ? "Restaurando..." : "↩️ Restaurar"}
                        </button>}
                </td>
              </tr>)}</tbody>
            </table>}
        </div>
      </div>
    </div>
  );
}
