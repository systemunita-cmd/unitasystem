"use client";

// ═══════════════════════════════════════════════════════════════════════
// ⚙️ Configurações → Vendas → Planos (13/11/2026)
// ═══════════════════════════════════════════════════════════════════════
// Comissão, preço DACC (Débito Automático) e preço boleto de cada plano, COM VIGÊNCIA:
//  • toda alteração é um registro NOVO em plano_vigencias, valendo a partir de agora;
//    nada é sobrescrito nem apagado (o banco bloqueia UPDATE/DELETE);
//  • cada venda usa o valor que valia no instante em que foi lançada (created_at);
//  • inativar só tira o plano das propostas novas — não mexe em comissão nem em vendas.
// Catálogo = opções do campo personalizado "plano_escolhido" (o que o vendedor escolhe).
// Gravações: RPC salvar_plano_vigencia / salvar_proposta_plano_status (checam admin no banco).

import { useEffect, useMemo, useState } from "react";
import { supabase } from "../../../lib/supabase";

type Vigencia = {
  id: number; plano: string; plano_chave: string; comissao: number;
  preco_dacc: number | null; preco_boleto: number | null;
  vigente_desde: string; criado_por: string | null; criado_em: string; origem: string;
};
type Categoria = "fibra" | "combo";
type RegCategoria = { id: number; plano: string; plano_chave: string; categoria: Categoria; vigente_desde: string; criado_por: string | null; origem: string };
type LinhaPlano = {
  chave: string; nome: string; noCatalogo: boolean; ativo: boolean;
  atual: Vigencia | null; historico: Vigencia[];
  categoria: Categoria | null; historicoCategoria: RegCategoria[];
};

const ROTULO_CATEGORIA: Record<Categoria, string> = { fibra: "Fibra", combo: "Combo (fibra + pós)" };
// Sugestão para a 1ª classificação: combos levam "TIM BLACK" (pós-pago) no nome.
export const sugerirCategoria = (nome: string): Categoria => (/TIM\s*BLACK|\bP[ÓO]S\b|P[ÓO]S-?PAGO/i.test(nome) ? "combo" : "fibra");

const SLUG_CATALOGO = "plano_escolhido";

// MESMA normalização do banco (public.normalizar_plano_comissao) — chave de comparação de planos
export const normalizarPlano = (valor: string) => String(valor || "").trim().replace(/\s+/g, " ").toLocaleUpperCase("pt-BR")
  .replace(/GLOBO PLAY/g, "GLOBOPLAY").replace(/PARAMOUNT\+/g, "PARAMOUNT").replace(/ MEGAS/g, " MEGA")
  .replace(/ MB/g, " MEGA").replace(/ GB/g, " GIGA").replace(/ COM /g, " ").replace(/\s*\+\s*/g, " ")
  .replace(/\s*-\s*/g, "-").replace(/\s+/g, " ").trim();

const dinheiro = (v: number | null | undefined) =>
  v == null ? "—" : Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataHora = (iso: string) => {
  const d = new Date(iso);
  if (d.getFullYear() <= 1900) return "valor inicial";
  return d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
};
// Aceita "99,99", "1.299,90" (padrão BR) e "99.99" (ponto como decimal). Antes de 13/11 o código
// removia todo ponto — "99.99" virava 9999. Com vírgula presente, pontos são separador de milhar;
// sem vírgula, um único ponto seguido de 1–2 dígitos é decimal; qualquer outra coisa é inválida.
export const paraNumero = (s: string): number | null => {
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
const paraTexto = (n: number | null | undefined) => (n == null ? "" : String(n).replace(".", ","));

type Props = { isMobile: boolean; cardStyle: React.CSSProperties; IS: React.CSSProperties; podeGerenciar: boolean };

export function ConfigVendasPlanos({ isMobile, cardStyle, IS, podeGerenciar }: Props) {
  const [vigencias, setVigencias] = useState<Vigencia[]>([]);
  const [categorias, setCategorias] = useState<RegCategoria[]>([]);
  const [filtroCategoria, setFiltroCategoria] = useState<"todas" | Categoria | "sem">("todas");
  const [classificando, setClassificando] = useState(false);
  const [catalogo, setCatalogo] = useState<string[]>([]);
  const [campoCatalogoId, setCampoCatalogoId] = useState<number | null>(null);
  const [inativos, setInativos] = useState<Set<string>>(new Set());
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [historicoAberto, setHistoricoAberto] = useState<string | null>(null);
  // edição / inclusão
  const [editando, setEditando] = useState<{ modo: "alterar" | "novo"; nome: string; comissao: string; dacc: string; boleto: string } | null>(null);
  const [confirmando, setConfirmando] = useState(false);
  const [salvando, setSalvando] = useState(false);

  const carregar = async () => {
    // só mostra "Carregando..." na 1ª carga; depois de salvar, a tabela continua na tela
    if (vigencias.length === 0 && catalogo.length === 0) setCarregando(true);
    setErro(null);
    const [rv, rc, rs, rcat] = await Promise.all([
      supabase.from("plano_vigencias").select("*").order("vigente_desde", { ascending: false }).order("id", { ascending: false }),
      supabase.from("proposta_campos_customizados").select("id,slug,opcoes").eq("slug", SLUG_CATALOGO).maybeSingle(),
      supabase.from("proposta_planos_status").select("plano_chave,ativo"),
      supabase.from("plano_categorias").select("*").order("vigente_desde", { ascending: false }).order("id", { ascending: false }),
    ]);
    if (rcat.error) setErro("Não foi possível carregar as categorias: " + rcat.error.message);
    setCategorias((rcat.data || []) as RegCategoria[]);
    if (rv.error) setErro("Não foi possível carregar os planos: " + rv.error.message);
    setVigencias(((rv.data || []) as any[]).map(v => ({ ...v, comissao: Number(v.comissao) || 0,
      preco_dacc: v.preco_dacc == null ? null : Number(v.preco_dacc), preco_boleto: v.preco_boleto == null ? null : Number(v.preco_boleto) })));
    const opcoes = Array.isArray((rc.data as any)?.opcoes) ? ((rc.data as any).opcoes as any[]).map(String).filter(o => o.trim()) : [];
    setCatalogo(opcoes);
    setCampoCatalogoId((rc.data as any)?.id ?? null);
    setInativos(new Set(((rs.data || []) as any[]).filter(s => s.ativo === false).map(s => String(s.plano_chave || ""))));
    setCarregando(false);
  };
  useEffect(() => { carregar(); }, []);

  const linhas: LinhaPlano[] = useMemo(() => {
    const porChave = new Map<string, LinhaPlano>();
    for (const nome of catalogo) {
      const chave = normalizarPlano(nome);
      if (!porChave.has(chave)) porChave.set(chave, { chave, nome: nome.trim(), noCatalogo: true, ativo: !inativos.has(chave), atual: null, historico: [], categoria: null, historicoCategoria: [] });
    }
    for (const v of vigencias) {
      let l = porChave.get(v.plano_chave);
      if (!l) { l = { chave: v.plano_chave, nome: v.plano.trim(), noCatalogo: false, ativo: !inativos.has(v.plano_chave), atual: null, historico: [], categoria: null, historicoCategoria: [] }; porChave.set(v.plano_chave, l); }
      l.historico.push(v);
    }
    for (const c of categorias) {
      const l = porChave.get(c.plano_chave);
      if (l) l.historicoCategoria.push(c);
    }
    const agora = Date.now();
    for (const l of porChave.values()) {
      // já vem ordenado por vigente_desde desc, id desc: o 1º com vigente_desde <= agora é o atual
      l.atual = l.historico.find(v => new Date(v.vigente_desde).getTime() <= agora) || null;
      l.categoria = l.historicoCategoria.find(c => new Date(c.vigente_desde).getTime() <= agora)?.categoria ?? null;
    }
    const q = normalizarPlano(busca);
    return [...porChave.values()]
      .filter(l => !q || l.chave.includes(q))
      .filter(l => filtroCategoria === "todas" || (filtroCategoria === "sem" ? !l.categoria : l.categoria === filtroCategoria))
      .sort((a, b) => Number(b.noCatalogo) - Number(a.noCatalogo) || Number(b.ativo) - Number(a.ativo) || a.nome.localeCompare(b.nome, "pt-BR"));
  }, [catalogo, vigencias, inativos, busca, categorias, filtroCategoria]);

  // planos ainda sem categoria (independente da busca/filtro da tela)
  const semCategoria = useMemo(() => {
    const chavesComCategoria = new Set(categorias.map(c => c.plano_chave));
    const todos = new Map<string, string>();
    for (const nome of catalogo) { const k = normalizarPlano(nome); if (!todos.has(k)) todos.set(k, nome.trim()); }
    for (const v of vigencias) if (!todos.has(v.plano_chave)) todos.set(v.plano_chave, v.plano.trim());
    return [...todos.entries()].filter(([k]) => !chavesComCategoria.has(k)).map(([chave, nome]) => ({ chave, nome, sugestao: sugerirCategoria(nome) }));
  }, [catalogo, vigencias, categorias]);

  const salvarCategoria = async (nome: string, categoria: Categoria) => {
    const { error } = await supabase.rpc("salvar_plano_categoria", { p_plano: nome, p_categoria: categoria });
    return error ? error.message : null;
  };

  const trocarCategoria = async (l: LinhaPlano, nova: Categoria) => {
    if (!podeGerenciar || l.categoria === nova) return;
    const primeira = l.historicoCategoria.length === 0;
    const msg = primeira
      ? `Classificar "${l.nome}" como ${ROTULO_CATEGORIA[nova]}?\n\nPrimeira classificação: vale para TODAS as vendas desse plano, inclusive as já lançadas.`
      : `Mudar "${l.nome}" de ${ROTULO_CATEGORIA[l.categoria as Categoria] ?? "—"} para ${ROTULO_CATEGORIA[nova]}?\n\nVale A PARTIR DE AGORA. Vendas já lançadas continuam com a categoria anterior.`;
    if (!confirm(msg)) return;
    const e = await salvarCategoria(l.nome, nova);
    setAviso(e ? "Categoria não salva: " + e : `✅ "${l.nome}" agora é ${ROTULO_CATEGORIA[nova]}.`);
    await carregar();
  };

  const aplicarSugestao = async () => {
    if (!podeGerenciar || !semCategoria.length) return;
    const combos = semCategoria.filter(s => s.sugestao === "combo");
    const fibras = semCategoria.filter(s => s.sugestao === "fibra");
    const msg = `Classificar ${semCategoria.length} plano(s) ainda sem categoria?\n\n`
      + `COMBO (${combos.length}): ${combos.map(s => s.nome).join("; ") || "—"}\n\n`
      + `FIBRA (${fibras.length}): ${fibras.map(s => s.nome).join("; ") || "—"}\n\n`
      + `Primeira classificação: vale para TODAS as vendas desses planos. Depois dá para corrigir um a um (a correção vale a partir de agora).`;
    if (!confirm(msg)) return;
    setClassificando(true);
    const falhas: string[] = [];
    for (const s of semCategoria) {
      const e = await salvarCategoria(s.nome, s.sugestao);
      if (e) falhas.push(`${s.nome}: ${e}`);
    }
    setClassificando(false);
    setAviso(falhas.length ? `Classificados ${semCategoria.length - falhas.length}; falharam ${falhas.length}: ${falhas.join(" | ")}` : `✅ ${semCategoria.length} plano(s) classificados.`);
    await carregar();
  };

  const semComissao = linhas.filter(l => l.noCatalogo && l.ativo && (!l.atual || l.atual.comissao === 0)).length;
  const semPreco = linhas.filter(l => l.noCatalogo && l.ativo && (l.atual?.preco_dacc == null || l.atual?.preco_boleto == null)).length;

  const abrirAlterar = (l: LinhaPlano) => {
    setConfirmando(false); setAviso(null);
    setEditando({ modo: "alterar", nome: l.nome, comissao: paraTexto(l.atual?.comissao ?? 0), dacc: paraTexto(l.atual?.preco_dacc), boleto: paraTexto(l.atual?.preco_boleto) });
  };
  const abrirNovo = () => { setConfirmando(false); setAviso(null); setEditando({ modo: "novo", nome: "", comissao: "", dacc: "", boleto: "" }); };

  const validar = (): string | null => {
    if (!editando) return "Nada para salvar.";
    const nome = editando.nome.trim();
    if (!nome) return "Informe o nome do plano.";
    if (editando.modo === "novo" && linhas.some(l => l.chave === normalizarPlano(nome)))
      return `Já existe um plano equivalente a "${nome}". Use "Alterar valores" nele.`;
    for (const [rot, v] of [["Comissão", editando.comissao], ["Preço DACC", editando.dacc], ["Preço boleto", editando.boleto]] as const) {
      if (String(v ?? "").trim().startsWith("-")) return `${rot}: não pode ser negativo.`;
      const n = paraNumero(v);
      if (Number.isNaN(n)) return `${rot}: valor inválido (use, por exemplo, 99,99).`;
      if (n != null && n < 0) return `${rot}: não pode ser negativo.`;
    }
    if (paraNumero(editando.comissao) == null) return "Informe a comissão (use 0 se o plano não gera comissão).";
    return null;
  };

  const salvar = async () => {
    if (!editando || !podeGerenciar) return;
    const problema = validar();
    if (problema) { setAviso(problema); return; }
    setSalvando(true); setAviso(null);
    const nome = editando.nome.trim();
    // 1) novo valor (a partir de agora) — se falhar, nada mais é feito
    const { error } = await supabase.rpc("salvar_plano_vigencia", {
      p_plano: nome,
      p_comissao: paraNumero(editando.comissao) ?? 0,
      p_preco_dacc: paraNumero(editando.dacc),
      p_preco_boleto: paraNumero(editando.boleto),
    });
    if (error) { setAviso("Não foi salvo: " + error.message); setSalvando(false); return; }
    // 2) plano novo: entra no catálogo do "Plano Escolhido" (relê as opções na hora, para não sobrescrever outra edição)
    if (editando.modo === "novo" && campoCatalogoId != null) {
      const { data: atual, error: e1 } = await supabase.from("proposta_campos_customizados").select("opcoes").eq("id", campoCatalogoId).maybeSingle();
      const opcoes = Array.isArray((atual as any)?.opcoes) ? ((atual as any).opcoes as any[]).map(String) : [];
      if (!e1 && !opcoes.some(o => normalizarPlano(o) === normalizarPlano(nome))) {
        const { error: e2 } = await supabase.from("proposta_campos_customizados").update({ opcoes: [...opcoes, nome] }).eq("id", campoCatalogoId);
        if (e2) { setAviso("Valores salvos, mas o plano não entrou na lista da proposta: " + e2.message); setSalvando(false); await carregar(); return; }
      }
    }
    setSalvando(false); setEditando(null); setConfirmando(false);
    setAviso(editando.modo === "novo" ? `✅ Plano "${nome}" adicionado.` : `✅ Novos valores de "${nome}" valem a partir de agora.`);
    await carregar();
  };

  const alternarAtivo = async (l: LinhaPlano) => {
    if (!podeGerenciar) return;
    const novo = !l.ativo;
    const msg = novo
      ? `Reativar "${l.nome}"? Ele volta a aparecer nas propostas novas.`
      : `Inativar "${l.nome}"?\n\nEle deixa de aparecer nas propostas NOVAS.\nVendas já lançadas, comissões e preços NÃO mudam.`;
    if (!confirm(msg)) return;
    const { error } = await supabase.rpc("salvar_proposta_plano_status", { p_plano: l.nome, p_ativo: novo });
    setAviso(error ? "Não foi possível alterar: " + error.message : `✅ "${l.nome}" ${novo ? "reativado" : "inativado"}.`);
    await carregar();
  };

  const th: React.CSSProperties = { textAlign: "left", padding: "10px 12px", fontSize: 10.5, color: "#6b7280", fontWeight: 800, textTransform: "uppercase", letterSpacing: 0.4, borderBottom: "1px solid #e5e7eb", whiteSpace: "nowrap" };
  const td: React.CSSProperties = { padding: "10px 12px", fontSize: 12.5, color: "#1f2937", borderBottom: "1px solid #f1f5f9", verticalAlign: "top" };
  const btn = (cor: string, bg: string): React.CSSProperties => ({ background: bg, color: cor, border: `1px solid ${cor}33`, borderRadius: 8, padding: "6px 10px", fontSize: 11.5, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap" });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ ...cardStyle, padding: isMobile ? 14 : 18 }}>
        <div style={{ display: "flex", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
          <div style={{ flex: 1, minWidth: 240 }}>
            <h2 style={{ margin: 0, fontSize: 16, color: "#1f2937" }}>💳 Planos — comissão e preço</h2>
            <p style={{ margin: "4px 0 0", fontSize: 12, color: "#6b7280", lineHeight: 1.5 }}>
              Toda alteração vale <b>a partir do momento em que é salva</b>. Cada venda usa o valor que valia quando foi lançada — vendas anteriores <b>nunca mudam</b>.
              Inativar um plano só o tira das propostas novas.
            </p>
          </div>
          {podeGerenciar && <button onClick={abrirNovo} style={{ ...btn("#ffffff", "linear-gradient(135deg,#2563eb,#3b82f6)"), border: "none", padding: "10px 16px", fontSize: 13 }}>➕ Adicionar plano</button>}
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
          <input placeholder="🔍 Buscar plano..." value={busca} onChange={e => setBusca(e.target.value)} style={{ ...IS, maxWidth: 280 }} />
          {semComissao > 0 && <span style={{ background: "#fef2f2", color: "#b91c1c", border: "1px solid #fecaca", borderRadius: 999, padding: "6px 12px", fontSize: 11.5, fontWeight: 700 }}>⚠️ {semComissao} plano(s) ativo(s) sem comissão</span>}
          {semPreco > 0 && <span style={{ background: "#fffbeb", color: "#b45309", border: "1px solid #fde68a", borderRadius: 999, padding: "6px 12px", fontSize: 11.5, fontWeight: 700 }}>⚠️ {semPreco} plano(s) ativo(s) sem preço cadastrado</span>}
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 10, alignItems: "center" }}>
          <span style={{ fontSize: 11.5, color: "#6b7280", fontWeight: 700 }}>Categoria:</span>
          {([["todas", "Todas"], ["fibra", "Fibra"], ["combo", "Combo"], ["sem", "Sem categoria"]] as const).map(([k, rot]) => (
            <button key={k} onClick={() => setFiltroCategoria(k)} aria-pressed={filtroCategoria === k}
              style={{ ...btn(filtroCategoria === k ? "#ffffff" : "#475569", filtroCategoria === k ? "#2563eb" : "#f8fafc"), border: filtroCategoria === k ? "none" : "1px solid #e2e8f0" }}>{rot}</button>
          ))}
          {podeGerenciar && semCategoria.length > 0 && (
            <button onClick={aplicarSugestao} disabled={classificando} style={{ ...btn("#7c3aed", "#f5f3ff"), marginLeft: 6 }}>
              {classificando ? "Classificando..." : `🏷️ Aplicar classificação sugerida (${semCategoria.length} sem categoria)`}
            </button>
          )}
        </div>
        {aviso && !editando && <p style={{ margin: "10px 0 0", fontSize: 12.5, fontWeight: 700, color: aviso.startsWith("✅") ? "#15803d" : "#b91c1c" }}>{aviso}</p>}
        {erro && <p style={{ margin: "10px 0 0", fontSize: 12.5, fontWeight: 700, color: "#b91c1c" }}>{erro}</p>}
      </div>

      <div style={{ ...cardStyle, padding: 0, overflowX: "auto" }}>
        {carregando ? <p style={{ padding: 24, color: "#6b7280", textAlign: "center" }}>⏳ Carregando planos...</p> : (
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 780 }}>
            <thead><tr>
              <th style={th}>Plano</th><th style={th}>Categoria</th><th style={th}>Comissão</th><th style={th}>Preço DACC</th><th style={th}>Preço boleto</th><th style={th}>Vale desde</th><th style={th}></th>
            </tr></thead>
            <tbody>
              {linhas.map(l => {
                const aberto = historicoAberto === l.chave;
                const semValor = !l.atual;
                return (
                  <FragmentoLinha key={l.chave}>
                    <tr style={{ opacity: l.ativo ? 1 : 0.6, background: aberto ? "#f8fafc" : undefined }} data-plano={l.nome}>
                      <td style={td}>
                        <b>{l.nome}</b>
                        <div style={{ display: "flex", gap: 6, marginTop: 4, flexWrap: "wrap" }}>
                          {!l.ativo && <Selo cor="#6b7280" bg="#f3f4f6">Inativo</Selo>}
                          {!l.noCatalogo && <Selo cor="#7c3aed" bg="#f5f3ff">Fora do catálogo (histórico)</Selo>}
                          {semValor && <Selo cor="#b91c1c" bg="#fef2f2">Sem comissão cadastrada</Selo>}
                          {!semValor && l.atual!.comissao === 0 && <Selo cor="#b91c1c" bg="#fef2f2">Comissão R$ 0</Selo>}
                        </div>
                      </td>
                      <td style={td} data-col="categoria">
                        {podeGerenciar ? (
                          <select className="u-select u-select--cor u-select--sm" aria-label={`Categoria de ${l.nome}`} value={l.categoria ?? ""} onChange={e => e.target.value && trocarCategoria(l, e.target.value as Categoria)}
                            style={{ ...IS, padding: "5px 8px", fontSize: 12, width: "auto", minWidth: 150, borderColor: l.categoria ? "#e2e8f0" : "#fca5a5", background: l.categoria ? "#fff" : "#fef2f2" }}>
                            {!l.categoria && <option value="">Sem categoria</option>}
                            <option value="fibra">Fibra</option>
                            <option value="combo">Combo (fibra + pós)</option>
                          </select>
                        ) : (l.categoria ? ROTULO_CATEGORIA[l.categoria] : "Sem categoria")}
                      </td>
                      <td style={td} data-col="comissao">{semValor ? "—" : dinheiro(l.atual!.comissao)}</td>
                      <td style={td} data-col="dacc">{dinheiro(l.atual?.preco_dacc)}</td>
                      <td style={td} data-col="boleto">{dinheiro(l.atual?.preco_boleto)}</td>
                      <td style={{ ...td, color: "#6b7280", fontSize: 11.5 }}>{l.atual ? <>{dataHora(l.atual.vigente_desde)}{l.atual.criado_por && l.atual.origem !== "carga_inicial" ? <><br />por {l.atual.criado_por}</> : null}</> : "—"}</td>
                      <td style={{ ...td, textAlign: "right" }}>
                        <div style={{ display: "flex", gap: 6, justifyContent: "flex-end", flexWrap: "wrap" }}>
                          {podeGerenciar && <button onClick={() => abrirAlterar(l)} style={btn("#2563eb", "#eff6ff")}>✏️ Alterar valores</button>}
                          <button onClick={() => setHistoricoAberto(aberto ? null : l.chave)} style={btn("#475569", "#f8fafc")}>🕘 Histórico ({l.historico.length})</button>
                          {podeGerenciar && l.noCatalogo && <button onClick={() => alternarAtivo(l)} style={l.ativo ? btn("#b45309", "#fffbeb") : btn("#15803d", "#f0fdf4")}>{l.ativo ? "Inativar" : "Reativar"}</button>}
                        </div>
                      </td>
                    </tr>
                    {aberto && (
                      <tr><td colSpan={7} style={{ ...td, background: "#f8fafc", paddingTop: 0 }}>
                        {l.historicoCategoria.length > 0 && (
                          <p style={{ margin: "8px 0 4px", fontSize: 11.5, color: "#475569" }}>
                            <b>Categoria:</b>{" "}
                            {l.historicoCategoria.map((c, i) => (
                              <span key={c.id}>{i > 0 ? " ← " : ""}{ROTULO_CATEGORIA[c.categoria]} ({c.origem === "classificacao_inicial" ? "classificação inicial, vale para todas as vendas" : `desde ${dataHora(c.vigente_desde)}${c.criado_por ? ` por ${c.criado_por}` : ""}`})</span>
                            ))}
                          </p>
                        )}
                        {l.historico.length === 0 ? <p style={{ margin: "8px 0", color: "#6b7280", fontSize: 12 }}>Nenhum valor lançado ainda.</p> : (
                          <table style={{ width: "100%", borderCollapse: "collapse", marginTop: 4 }}>
                            <thead><tr>
                              <th style={{ ...th, fontSize: 10 }}>Vale desde</th><th style={{ ...th, fontSize: 10 }}>Comissão</th><th style={{ ...th, fontSize: 10 }}>DACC</th><th style={{ ...th, fontSize: 10 }}>Boleto</th><th style={{ ...th, fontSize: 10 }}>Lançado por</th>
                            </tr></thead>
                            <tbody>{l.historico.map(v => (
                              <tr key={v.id}>
                                <td style={{ ...td, fontSize: 11.5 }}>{dataHora(v.vigente_desde)}{v.id === l.atual?.id ? <b style={{ color: "#15803d" }}> · atual</b> : null}</td>
                                <td style={{ ...td, fontSize: 11.5 }}>{dinheiro(v.comissao)}</td>
                                <td style={{ ...td, fontSize: 11.5 }}>{dinheiro(v.preco_dacc)}</td>
                                <td style={{ ...td, fontSize: 11.5 }}>{dinheiro(v.preco_boleto)}</td>
                                <td style={{ ...td, fontSize: 11.5, color: "#6b7280" }}>{v.origem === "carga_inicial" ? "carga inicial (valor de antes de 13/11/2026)" : (v.criado_por || "—")}</td>
                              </tr>
                            ))}</tbody>
                          </table>
                        )}
                      </td></tr>
                    )}
                  </FragmentoLinha>
                );
              })}
              {linhas.length === 0 && <tr><td colSpan={7} style={{ ...td, textAlign: "center", color: "#6b7280" }}>Nenhum plano encontrado.</td></tr>}
            </tbody>
          </table>
        )}
      </div>

      {/* ═══ Modal de alteração / inclusão ═══ */}
      {editando && (
        <div onClick={() => !salvando && setEditando(null)} style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.5)", zIndex: 3000, display: "grid", placeItems: "center", padding: 16 }}>
          <div onClick={e => e.stopPropagation()} role="dialog" aria-label="Valores do plano" style={{ ...cardStyle, background: "#fff", width: "min(480px,100%)", padding: 20 }}>
            <h3 style={{ margin: 0, fontSize: 16 }}>{editando.modo === "novo" ? "➕ Adicionar plano" : `✏️ Alterar valores — ${editando.nome}`}</h3>
            <p style={{ margin: "6px 0 14px", fontSize: 12, color: "#6b7280", lineHeight: 1.5 }}>
              Os valores passam a valer <b>a partir do momento em que você salvar</b>, só para vendas lançadas depois disso.
            </p>
            {editando.modo === "novo" && (
              <label style={{ display: "block", marginBottom: 10 }}><span style={{ fontSize: 11.5, fontWeight: 700, color: "#374151" }}>Nome do plano</span>
                <input aria-label="Nome do plano" value={editando.nome} onChange={e => { setEditando({ ...editando, nome: e.target.value }); setConfirmando(false); }} style={IS} placeholder="Ex.: 700 MEGA + MAX" /></label>
            )}
            {([["comissao", "Comissão (R$)"], ["dacc", "Preço no Débito Automático — DACC (R$)"], ["boleto", "Preço no Boleto (R$)"]] as const).map(([k, rot]) => (
              <label key={k} style={{ display: "block", marginBottom: 10 }}><span style={{ fontSize: 11.5, fontWeight: 700, color: "#374151" }}>{rot}</span>
                <input aria-label={rot} inputMode="decimal" value={(editando as any)[k]} onChange={e => { setEditando({ ...editando, [k]: e.target.value } as any); setConfirmando(false); }} style={IS} placeholder={k === "comissao" ? "0,00" : "vazio = sem preço cadastrado"} /></label>
            ))}
            {aviso && !aviso.startsWith("✅") && <p style={{ margin: "4px 0 8px", fontSize: 12, fontWeight: 700, color: "#b91c1c" }}>{aviso}</p>}
            {confirmando && (
              <div style={{ background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 10, padding: 10, fontSize: 12, color: "#92400e", margin: "4px 0 10px", lineHeight: 1.5 }}>
                Confirma? Comissão <b>{dinheiro(paraNumero(editando.comissao))}</b> · DACC <b>{dinheiro(paraNumero(editando.dacc))}</b> · Boleto <b>{dinheiro(paraNumero(editando.boleto))}</b> valendo a partir de <b>agora</b>. Vendas já lançadas não mudam. Esta alteração fica registrada e não pode ser apagada.
              </div>
            )}
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 6 }}>
              <button disabled={salvando} onClick={() => setEditando(null)} style={btn("#475569", "#f8fafc")}>Cancelar</button>
              {!confirmando
                ? <button disabled={salvando} onClick={() => { const p = validar(); if (p) { setAviso(p); return; } setAviso(null); setConfirmando(true); }} style={{ ...btn("#ffffff", "#2563eb"), border: "none" }}>Continuar</button>
                : <button disabled={salvando} onClick={salvar} style={{ ...btn("#ffffff", "#16a34a"), border: "none" }}>{salvando ? "Salvando..." : "Confirmar e salvar"}</button>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function FragmentoLinha({ children }: { children: React.ReactNode }) { return <>{children}</>; }
function Selo({ children, cor, bg }: { children: React.ReactNode; cor: string; bg: string }) {
  return <span style={{ background: bg, color: cor, border: `1px solid ${cor}33`, borderRadius: 999, padding: "2px 8px", fontSize: 10.5, fontWeight: 800 }}>{children}</span>;
}
