"use client";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "../../lib/supabase";
import { useTemPermissao } from "../../hooks/useTemPermissao";
import { normalizarNome } from "../../lib/inicio_por_cargo";

// ═══════════════════════════════════════════════════════════════════════
// 🏠 INÍCIO DO VENDEDOR (feito primeiro para o celular)
//   14/11/2026: primeira versão.
//   15/11/2026: foco em 2 coisas (pedido do usuário):
//     1. Ponto eletrônico de hoje (+ saudação e botão "Nova Proposta")
//     2. Agendamentos da semana (domingo a sábado — 16/11: pedido do usuário): Hoje, Ontem e os outros dias embaixo;
//        nos dias que já passaram mostra quantas instalaram
//   Mural e demais grupos saíram por enquanto (cópia: scratchpad inicio_v1_com_mural.tsx;
//   a tabela "avisos" continua no banco).
//   "?demo=1" → dados de exemplo só na tela (nada vai ao banco).
// ═══════════════════════════════════════════════════════════════════════

type Venda = {
  id: number; nome: string | null; status_venda: string | null; telefone1: string | null;
  plano: string | null; vendedor: string | null; criado_por: string | null;
  data_agendamento: string | null; periodo_instalacao: string | null;
};
type Batida = { tipo: string; data_hora: string };

const C = { ink: "#0f172a", sub: "#64748b", line: "#e2e8f0", bg: "#f8fafc", card: "#fff", brand: "#005ca9", brandEsc: "#004a8c" };

// grupos da Visão Geral (classificação do Robert), MENOS a reprovada: aqui ela NÃO conta como cancelada (pedido do usuário, 15/11)
const GRUPO_STATUS: Record<string, string> = {
  "INSTALADA": "INSTALADA",
  "AGUARDANDO INSTALAÇÃO": "AGUARDANDO_INST",
  "AGUARDANDO BIOMETRIA": "BIOMETRIA",
  "CANCELADA": "CANCELADA", "CANCELADA INTERNAMENTE": "CANCELADA", "CANCELADA EXTERNAMENTE": "CANCELADA", "REPROVADA": "REPROVADA",
  "CHURN": "CHURN",
  "EXCLUÍDA": "EXCLUIDA", "EXCLUIDA": "EXCLUIDA",
  "GROSS A CANCELAR": "A_CANCELAR",
  "AUDITADA": "AUDITORIA", "AGUARDANDO AUDITORIA": "AUDITORIA",
};
const SEQUENCIA_PONTO =["Entrada", "Saída p/ almoço", "Retorno do almoço", "Saída"];
const DIA_SEM_TRABALHO = ["Folga", "Férias", "Atestado", "Falta", "Falta justificada"];
// venda excluída (lixeira) não entra na agenda; cancelada entra para o vendedor ver como ficou
const STATUS_FORA_DA_AGENDA = /exclu/;
/** Domingo 00:00 da semana da data (a semana vai de domingo a sábado). */
const inicioDaSemana = (d: Date) => { const s = new Date(d.getFullYear(), d.getMonth(), d.getDate()); s.setDate(s.getDate() - s.getDay()); return s; };
const ehInstalada = (status: string | null) => { const s = normalizarNome(status); return s.includes("instalada") && !s.includes("aguard"); };

const pad = (n: number) => String(n).padStart(2, "0");
// 📅 a data de agendamento é gravada como meia-noite em UTC ("2026-11-16T00:00:00+00:00" = dia 16):
//    o dia é a parte da data do texto, igual à lista de Vendas. Converter para o horário local daria o dia anterior.
const diaDoAgendamento = (v: any) => String(v ?? "").slice(0, 10);
const isoDia = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hora = (iso: string) => { const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
// valor entre aspas para o filtro .or() do PostgREST (nome com vírgula, ponto, parênteses…)
const aspas = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
const primeiroNome = (s: string) => { const p = String(s || "").trim().split(/[\s@._]+/)[0] || ""; return p ? p.charAt(0).toUpperCase() + p.slice(1).toLowerCase() : ""; };
const maiuscula1 = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const ordemPeriodo = (p: string | null) => { const n = normalizarNome(p); return n.startsWith("manh") ? 0 : n.startsWith("tard") ? 1 : n.startsWith("noit") ? 2 : 3; };

function corStatus(status: string | null) {
  const s = normalizarNome(status);
  if (s.includes("instalada") && !s.includes("aguard")) return { cor: "#15803d", bg: "#f0fdf4" };
  if (/cancel|reprov|fraude|churn/.test(s)) return { cor: "#b91c1c", bg: "#fef2f2" };
  if (s.includes("biometria")) return { cor: "#4f46e5", bg: "#eef2ff" };
  if (s.includes("pend") || s.includes("tratativa")) return { cor: "#b45309", bg: "#fffbeb" };
  return { cor: "#0369a1", bg: "#f0f9ff" };
}

export default function InicioVendedorPage() {
  const router = useRouter();
  const perm = useTemPermissao();
  const [demo, setDemo] = useState(false);
  const [urlLida, setUrlLida] = useState(false);
  // 🧪 na demonstração, "&hoje=2026-11-17" simula outro dia (para ver como a semana fica numa terça, por ex.)
  const [diaSimulado, setDiaSimulado] = useState<Date | null>(null);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const ehDemo = q.get("demo") === "1";
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(q.get("hoje") || "");
    if (ehDemo && m) setDiaSimulado(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 10, 0));
    setDemo(ehDemo); setUrlLida(true);
  }, []);

  const [nome, setNome] = useState("");
  const [batidas, setBatidas] = useState<Batida[] | null>(null); // null = sem cadastro de funcionário
  const [vendasHoje, setVendasHoje] = useState(0);
  const [agenda, setAgenda] = useState<Venda[]>([]);
  const [statusDoMes, setStatusDoMes] = useState<string[]>([]); // status de cada venda lançada no mês
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [relogio, setRelogio] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setRelogio(new Date()), 60_000); return () => clearInterval(t); }, []);
  const agora = diaSimulado || relogio;

  useEffect(() => {
    if (perm.carregando || !urlLida) return;
    if (demo) {
      const d = dadosDemo(diaSimulado || new Date());
      setNome(d.nome); setBatidas(d.batidas); setVendasHoje(d.vendasHoje); setAgenda(d.agenda); setStatusDoMes(d.statusDoMes); setErro(""); setCarregando(false);
      return;
    }
    (async () => {
      setCarregando(true); setErro("");
      try {
        const email = String(perm.userEmail || "").trim().toLowerCase();
        if (!email) { setCarregando(false); return; }
        const { data: u } = await supabase.from("usuarios").select("nome").ilike("email", email).maybeSingle();
        const meuNome = String(u?.nome || "").trim();
        setNome(meuNome);

        // vendas que são MINHAS: vendedor = meu e-mail ou meu nome, ou fui eu que cadastrei
        const filtroMeu = [`vendedor.ilike.${aspas(email)}`, `criado_por.ilike.${aspas(email)}`]
          .concat(meuNome ? [`vendedor.ilike.${aspas(meuNome + "*")}`] : []).join(",");
        const ehMinha = (v: { vendedor: string | null; criado_por: string | null }) => {
          const vend = normalizarNome(v.vendedor), cri = normalizarNome(v.criado_por);
          return vend === email || cri === email || (!!meuNome && vend === normalizarNome(meuNome));
        };
        const inicioHoje = new Date(); inicioHoje.setHours(0, 0, 0, 0);
        const inicioAgenda = inicioDaSemana(inicioHoje);
        const fimAgenda = new Date(inicioAgenda); fimAgenda.setDate(fimAgenda.getDate() + 7);

        const inicioMes = new Date(inicioHoje.getFullYear(), inicioHoje.getMonth(), 1);
        const [rAgenda, rMes, rPonto] = await Promise.all([
          supabase.from("proposta")
            .select("id, nome, status_venda, telefone1, plano, vendedor, criado_por, data_agendamento, periodo_instalacao")
            .or(filtroMeu).gte("data_agendamento", isoDia(inicioAgenda)).lt("data_agendamento", isoDia(fimAgenda))
            .order("data_agendamento", { ascending: true }).limit(500),
          // vendas lançadas no mês (mesma base da Visão Geral: data do cadastro)
          supabase.from("proposta").select("id, vendedor, criado_por, status_venda, created_at").or(filtroMeu).gte("created_at", inicioMes.toISOString()).limit(3000),
          (async () => {
            const { data: f } = await supabase.from("funcionarios").select("nome")
              .or(`user_email.ilike.${aspas(email)},email.ilike.${aspas(email)}`).limit(1).maybeSingle();
            if (!f?.nome) return null;
            const { data } = await supabase.from("ponto_registros").select("tipo, data_hora")
              .eq("funcionario", f.nome).gte("data_hora", inicioHoje.toISOString()).order("data_hora", { ascending: true });
            return (data || []) as Batida[];
          })(),
        ]);
        if (rAgenda.error) throw rAgenda.error;
        setAgenda(((rAgenda.data || []) as Venda[]).filter(v => ehMinha(v) && !STATUS_FORA_DA_AGENDA.test(normalizarNome(v.status_venda))));
        const doMes = ((rMes.data || []) as any[]).filter(ehMinha);
        setStatusDoMes(doMes.map(v => String(v.status_venda || "")));
        setVendasHoje(doMes.filter(v => new Date(v.created_at).getTime() >= inicioHoje.getTime()).length);
        setBatidas(rPonto);
      } catch (e: any) {
        console.error("[inicio]", e);
        setErro("Não deu para carregar seus agendamentos agora. Tente de novo em instantes.");
      }
      setCarregando(false);
    })();
  }, [perm.carregando, perm.userEmail, urlLida, demo]);

  // ── agenda da semana (domingo a sábado): Hoje, Ontem e depois os outros dias em ordem ──
  const dias = useMemo(() => {
    const hojeChave = isoDia(agora);
    const ontemChave = isoDia(new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() - 1));
    const domingo = inicioDaSemana(agora);
    const lista: DiaDaAgenda[] = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(domingo.getFullYear(), domingo.getMonth(), domingo.getDate() + i);
      const chave = isoDia(d);
      const semana = d.toLocaleDateString("pt-BR", { weekday: "long" });
      const data = d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
      const titulo = chave === hojeChave ? `Hoje · ${data}` : chave === ontemChave ? `Ontem · ${data}` : `${maiuscula1(semana)} · ${data}`;
      const itens = agenda.filter(v => v.data_agendamento && diaDoAgendamento(v.data_agendamento) === chave)
        .sort((a, b) => ordemPeriodo(a.periodo_instalacao) - ordemPeriodo(b.periodo_instalacao) || String(a.data_agendamento).localeCompare(String(b.data_agendamento)));
      lista.push({ chave, titulo, ehHoje: chave === hojeChave, ehOntem: chave === ontemChave, passou: chave < hojeChave, itens });
    }
    const peso = (d: DiaDaAgenda) => (d.ehHoje ? 0 : d.ehOntem ? 1 : 2);
    return lista.sort((a, b) => peso(a) - peso(b) || a.chave.localeCompare(b.chave));
  }, [agenda, agora]);
  const totalSemana = dias.reduce((s, d) => s + d.itens.length, 0);
  const totalHoje = dias.find(d => d.ehHoje)?.itens.length || 0;
  const instaladasSemana = dias.reduce((s, d) => s + d.itens.filter(v => ehInstalada(v.status_venda)).length, 0);

  // ── resultado do mês (mesmos grupos de status da Visão Geral) ──
  const resumoMes = useMemo(() => {
    const c = { instaladas: 0, aguardInst: 0, biometria: 0, canceladas: 0, reprovadas: 0, outros: 0, excluidas: 0 };
    for (const s of statusDoMes) {
      const g = GRUPO_STATUS[String(s).trim().toUpperCase()];
      if (g === "INSTALADA") c.instaladas++;
      else if (g === "AGUARDANDO_INST") c.aguardInst++;
      else if (g === "BIOMETRIA") c.biometria++;
      else if (g === "CANCELADA") c.canceladas++;
      else if (g === "REPROVADA") c.reprovadas++;
      else if (g === "EXCLUIDA") c.excluidas++;
      else c.outros++; // pendente, auditoria, churn, a cancelar…
    }
    const total = statusDoMes.length - c.excluidas; // venda excluída (lixeira) não conta
    const pct = (n: number) => (total > 0 ? Math.round((n / total) * 100) : 0);
    return { ...c, total, taxaCancel: pct(c.canceladas), taxaInst: pct(c.instaladas) };
  }, [statusDoMes]);
  const nomeMes = maiuscula1(agora.toLocaleDateString("pt-BR", { month: "long" }));

  // ── ponto de hoje ──
  const resumoPonto = useMemo(() => {
    if (batidas === null) return null;
    const ausencia = batidas.find(b => DIA_SEM_TRABALHO.includes(b.tipo));
    const proxima = ausencia ? null : SEQUENCIA_PONTO.find(t => !batidas.some(b => b.tipo === t)) || null;
    return { ausencia: ausencia?.tipo || null, proxima };
  }, [batidas]);

  // 🖥️ computador: duas colunas (dia + ponto à esquerda, agenda à direita); celular: uma coluna
  const [largo, setLargo] = useState(false);
  useEffect(() => {
    const ck = () => setLargo(window.innerWidth >= 1024);
    ck(); window.addEventListener("resize", ck);
    return () => window.removeEventListener("resize", ck);
  }, []);

  const h = agora.getHours();
  const saudacao = h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
  const dataExtenso = maiuscula1(agora.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" }));
  const primeiro = primeiroNome(nome || perm.userEmail || "");
  const abrir = (id: number) => (demo
    ? setErro("No modo demonstração o \"Abrir\" não leva a lugar nenhum — numa venda de verdade ele abre os detalhes da venda.")
    : router.push(`/crm/vendas?abrir=${id}`));

  return (
    <div data-tela-inicio="1" data-layout={largo ? "computador" : "celular"} style={{ background: C.bg, minHeight: "100%", padding: largo ? "24px 28px 40px" : "16px 14px 40px", boxSizing: "border-box", fontFamily: "inherit" }}>
      <div style={{ maxWidth: largo ? 1360 : 760, margin: "0 auto", display: "grid", gap: largo ? 18 : 14 }}>

        {demo && (
          <div data-aviso-demo="1" style={{ background: "#f5f3ff", border: "1px solid #ddd6fe", color: "#5b21b6", borderRadius: 12, padding: "10px 12px", fontSize: 12.5, lineHeight: 1.4 }}>
            🧪 <b>Modo demonstração:</b> clientes de exemplo, só nesta tela. Nada é gravado no banco.{" "}
            <a href="/crm/inicio" style={{ color: "#5b21b6", fontWeight: 700 }}>Sair da demonstração</a>
          </div>
        )}

        <div style={largo
          ? { display: "grid", gridTemplateColumns: "minmax(320px, 380px) minmax(0, 1fr)", gap: 18, alignItems: "start" }
          : { display: "grid", gap: 14 }}>
        <div style={{ display: "grid", gap: 14 }}>
        {/* ── 1. MEU DIA + PONTO ─────────────────────────────────── */}
        <section data-secao-inicio="dia" style={{ background: "linear-gradient(135deg, #00254d 0%, #003366 100%)", color: "#fff", borderRadius: 18, padding: "18px 16px", boxShadow: "0 10px 24px rgba(0, 92, 169,0.25)" }}>
          <div style={{ fontSize: 12.5, opacity: 0.85 }}>{dataExtenso}</div>
          <h1 style={{ margin: "2px 0 0", fontSize: 24, fontWeight: 800, letterSpacing: -0.5 }}>{saudacao}{primeiro ? `, ${primeiro}` : ""} 👋</h1>
          <div style={{ fontSize: 13, opacity: 0.9, marginTop: 4 }}>
            {carregando ? "Carregando seu dia…" : vendasHoje === 0 ? "Nenhuma venda lançada hoje ainda." : `Você lançou ${vendasHoje} ${vendasHoje === 1 ? "venda" : "vendas"} hoje.`}
          </div>

          {resumoPonto && (
            <div data-ponto-hoje="1" style={{ marginTop: 14, background: "rgba(255,255,255,0.12)", borderRadius: 12, padding: "10px 12px" }}>
              <div style={{ fontSize: 11.5, fontWeight: 700, opacity: 0.85, marginBottom: 6 }}>🕐 PONTO DE HOJE</div>
              {resumoPonto.ausencia ? (
                <div style={{ fontSize: 14, fontWeight: 700 }}>{resumoPonto.ausencia} registrada hoje.</div>
              ) : (
                <>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 6 }}>
                    {SEQUENCIA_PONTO.map(t => {
                      const b = batidas!.find(x => x.tipo === t);
                      return (
                        <div key={t} style={{ background: b ? "rgba(255,255,255,0.2)" : "transparent", border: "1px solid rgba(255,255,255,0.35)", borderStyle: b ? "solid" : "dashed", borderRadius: 9, padding: "6px 4px", textAlign: "center" }}>
                          <div style={{ fontSize: 10, opacity: 0.85, lineHeight: 1.15 }}>{t === "Saída p/ almoço" ? "Almoço" : t === "Retorno do almoço" ? "Volta" : t}</div>
                          <div style={{ fontSize: 15, fontWeight: 800, marginTop: 2 }}>{b ? hora(b.data_hora) : "--:--"}</div>
                        </div>
                      );
                    })}
                  </div>
                  {resumoPonto.proxima && (
                    <button type="button" onClick={() => router.push("/crm/ponto")} data-bater-ponto="1"
                      style={{ marginTop: 8, width: "100%", background: "transparent", color: "#fff", border: "1px solid rgba(255,255,255,0.5)", borderRadius: 9, padding: "8px 10px", fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>
                      Próxima batida: {resumoPonto.proxima} →
                    </button>
                  )}
                </>
              )}
            </div>
          )}

          <button type="button" onClick={() => router.push("/crm/proposta")} data-nova-proposta="1"
            style={{ marginTop: 14, width: "100%", background: "#fff", color: C.brandEsc, border: "none", borderRadius: 12, padding: "14px 16px", fontSize: 16, fontWeight: 800, cursor: "pointer", boxShadow: "0 4px 12px rgba(15,23,42,0.18)", fontFamily: "inherit" }}>
            ＋ Nova Proposta
          </button>
        </section>

        {erro && <div style={{ background: "#fef2f2", border: "1px solid #fecaca", color: "#b91c1c", borderRadius: 12, padding: 12, fontSize: 13 }}>{erro}</div>}

        {/* ── MEU MÊS ─────────────────────────────────────────────── */}
        <section data-secao-inicio="mes" style={cartao}>
          <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
            <h2 style={tituloCartao}>📊 Meu mês · {nomeMes}</h2>
            {!carregando && <span data-total-mes={resumoMes.total} style={{ fontSize: 12, color: C.sub, fontWeight: 700 }}>{resumoMes.total} {resumoMes.total === 1 ? "venda" : "vendas"}</span>}
          </div>
          <div style={{ fontSize: 12, color: C.sub, marginTop: 2 }}>Vendas lançadas neste mês e como estão agora</div>
          {carregando ? <Esqueleto /> : (
            <>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8, marginTop: 12 }}>
                <Numero rotulo="Instaladas" valor={resumoMes.instaladas} detalhe={`${resumoMes.taxaInst}% das vendas`} cor="#15803d" bg="#f0fdf4" chave="instaladas" />
                <Numero rotulo="Aguardando instalação" valor={resumoMes.aguardInst} cor="#0369a1" bg="#f0f9ff" chave="aguardando" />
                <Numero rotulo="Aguardando biometria" valor={resumoMes.biometria} cor="#4f46e5" bg="#eef2ff" chave="biometria" />
                <Numero rotulo="Canceladas" valor={resumoMes.canceladas} cor="#b91c1c" bg="#fef2f2" chave="canceladas" />
              </div>
              <div data-taxa-cancelamento={resumoMes.taxaCancel} style={{ marginTop: 10, border: `1px solid ${C.line}`, borderRadius: 12, padding: "10px 12px" }}>
                <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between" }}>
                  <span style={{ fontSize: 12.5, fontWeight: 700, color: C.ink }}>Taxa de cancelamento</span>
                  <span style={{ fontSize: 18, fontWeight: 800, color: resumoMes.taxaCancel >= 20 ? "#b91c1c" : resumoMes.taxaCancel >= 10 ? "#b45309" : "#15803d" }}>{resumoMes.taxaCancel}%</span>
                </div>
                <div style={{ height: 8, borderRadius: 999, background: "#f1f5f9", marginTop: 6, overflow: "hidden", display: "flex" }}>
                  {/* barra das vendas do mês: instaladas | aguardando | biometria | outros | canceladas */}
                  {[
                    [resumoMes.instaladas, "#22c55e"], [resumoMes.aguardInst, "#38bdf8"], [resumoMes.biometria, "#818cf8"],
                    [resumoMes.outros, "#cbd5e1"], [resumoMes.reprovadas, "#f59e0b"], [resumoMes.canceladas, "#ef4444"],
                  ].map(([n, cor], i) => resumoMes.total > 0 && Number(n) > 0
                    ? <div key={i} style={{ width: `${(Number(n) / resumoMes.total) * 100}%`, background: String(cor) }} /> : null)}
                </div>
                <div style={{ fontSize: 11.5, color: C.sub, marginTop: 6 }}>
                  {resumoMes.canceladas} de {resumoMes.total} vendas do mês foram canceladas.
                  {resumoMes.reprovadas > 0 ? ` ${resumoMes.reprovadas} ${resumoMes.reprovadas === 1 ? "reprovada" : "reprovadas"} (não entram na taxa).` : ""}
                  {resumoMes.outros > 0 ? ` ${resumoMes.outros} em outras situações (pendência, auditoria…).` : ""}
                </div>
              </div>
            </>
          )}
        </section>
        </div>

        {/* ── 2. AGENDAMENTOS DA SEMANA ─────────────────────────── */}
        <section data-secao-inicio="agenda" style={largo ? { ...cartao, padding: "18px 18px 16px" } : cartao}>
          <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
            <h2 style={tituloCartao}>📅 Agendamentos da semana</h2>
            {!carregando && <span data-total-semana={totalSemana} style={{ fontSize: 12, color: C.sub, fontWeight: 700 }}>{totalSemana} {totalSemana === 1 ? "cliente" : "clientes"}</span>}
          </div>
          <div style={{ fontSize: 12, color: C.sub, marginTop: 2 }}>
            De domingo a sábado{!carregando && totalSemana > 0 ? <> · <b data-instaladas-semana={instaladasSemana} style={{ color: "#15803d" }}>✅ {instaladasSemana} {instaladasSemana === 1 ? "instalada" : "instaladas"}</b></> : null}
          </div>

          {carregando ? (
            <Esqueleto />
          ) : (
            <div style={largo
              ? { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", gap: 12, marginTop: 14, alignItems: "start" }
              : { display: "grid", gap: 10, marginTop: 12 }}>
              {/* HOJE sempre aparece, mesmo vazio (no computador ocupa a largura toda); os outros dias só quando têm cliente */}
              {dias.filter(d => d.ehHoje || d.itens.length > 0).map(d => (
                <div key={d.chave} style={largo && d.ehHoje ? { gridColumn: "1 / -1" } : undefined}>
                  <DiaAgenda dia={d} abrir={abrir} largo={largo && d.ehHoje} />
                </div>
              ))}
              {totalSemana === totalHoje && (
                <div style={{ fontSize: 12.5, color: C.sub, textAlign: "center", padding: "4px 0", gridColumn: "1 / -1" }}>
                  {totalSemana === 0 ? "Nenhum agendamento seu nesta semana." : "Nenhum outro agendamento nesta semana."}
                </div>
              )}
            </div>
          )}
        </section>
        </div>
      </div>
    </div>
  );
}

const cartao: CSSProperties = { background: C.card, border: `1px solid ${C.line}`, borderRadius: 16, padding: "14px 14px 12px", boxShadow: "0 1px 3px rgba(15,23,42,0.05)" };
const tituloCartao: CSSProperties = { margin: 0, fontSize: 16.5, fontWeight: 800, color: C.ink, letterSpacing: -0.2 };

function Numero({ rotulo, valor, detalhe, cor, bg, chave }: { rotulo: string; valor: number; detalhe?: string; cor: string; bg: string; chave: string }) {
  return (
    <div data-numero-mes={chave} style={{ background: bg, borderRadius: 12, padding: "10px 12px" }}>
      <div style={{ fontSize: 11.5, fontWeight: 700, color: C.sub, lineHeight: 1.2 }}>{rotulo}</div>
      <div style={{ fontSize: 24, fontWeight: 800, color: cor, marginTop: 2, letterSpacing: -0.5 }}>{valor}</div>
      {detalhe && <div style={{ fontSize: 10.5, color: C.sub }}>{detalhe}</div>}
    </div>
  );
}

function Esqueleto() {
  return (
    <div style={{ display: "grid", gap: 8, marginTop: 12 }}>
      {[0, 1, 2].map(i => <div key={i} style={{ height: 54, borderRadius: 10, background: "linear-gradient(90deg,#f1f5f9,#e2e8f0,#f1f5f9)" }} />)}
    </div>
  );
}

type DiaDaAgenda = { chave: string; titulo: string; ehHoje: boolean; ehOntem: boolean; passou: boolean; itens: Venda[] };

function DiaAgenda({ dia, abrir, largo = false }: { dia: DiaDaAgenda; abrir: (id: number) => void; largo?: boolean }) {
  const hoje = dia.ehHoje;
  const instaladas = dia.itens.filter(v => ehInstalada(v.status_venda)).length;
  const cor = hoje ? "#005ca9" : "#94a3b8";
  return (
    <div data-dia-agenda={hoje ? "hoje" : dia.chave}
      style={{ border: `1px solid ${hoje ? "#c5d8ec" : C.line}`, borderLeft: `4px solid ${cor}`, borderRadius: 12, overflow: "hidden", boxShadow: hoje ? "0 4px 14px rgba(0, 92, 169,0.12)" : "none" }}>
      <div style={{ background: hoje ? "#eaf2fa" : "#f8fafc", padding: hoje ? "11px 12px" : "8px 12px", display: "flex", alignItems: "center", gap: 8 }}>
        <span style={{ fontWeight: 800, fontSize: hoje ? 15.5 : 13.5, color: hoje ? C.brandEsc : C.ink, flex: 1 }}>{hoje ? "⭐ " : ""}{dia.titulo}</span>
        {(dia.passou || hoje) && dia.itens.length > 0 && (
          <span data-instaladas-dia={instaladas} style={{ fontSize: 11.5, fontWeight: 700, color: instaladas === dia.itens.length ? "#15803d" : C.sub }}>
            ✅ {instaladas} de {dia.itens.length}
          </span>
        )}
        <span style={{ background: hoje ? cor : "#e2e8f0", color: hoje ? "#fff" : C.sub, borderRadius: 999, fontSize: 12, fontWeight: 800, padding: "1px 9px", minWidth: 22, textAlign: "center" }}>{dia.itens.length}</span>
      </div>
      {dia.itens.length === 0 && (
        <div style={{ padding: "12px", fontSize: 13, color: C.sub, borderTop: `1px solid ${C.line}` }}>Nenhuma instalação agendada para hoje.</div>
      )}
      {/* no computador, os clientes de HOJE ficam em colunas */}
      <div style={largo && dia.itens.length > 0
        ? { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", background: "#fff" }
        : undefined}>
      {dia.itens.map(v => {
        const st = corStatus(v.status_venda);
        return (
          <div key={v.id} data-agendamento={v.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: hoje ? "12px" : "10px 12px", borderTop: `1px solid ${C.line}`, borderRight: largo ? `1px solid ${C.line}` : "none", background: "#fff" }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: hoje ? 14 : 13.5, color: C.ink, lineHeight: 1.25, overflowWrap: "anywhere" }}>{v.nome || `Venda #${v.id}`}</div>
              <div style={{ fontSize: 12, color: C.sub, marginTop: 2, overflowWrap: "anywhere" }}>
                {v.periodo_instalacao && <b style={{ color: hoje ? C.brandEsc : C.ink }}>{v.periodo_instalacao}</b>}
                {v.periodo_instalacao && v.plano ? " · " : ""}{v.plano || ""}
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginTop: 3 }}>
                {v.telefone1 && <a href={`tel:${String(v.telefone1).replace(/\D/g, "")}`} style={{ fontSize: 12, color: C.brand, fontWeight: 600, textDecoration: "none" }}>📞 {v.telefone1}</a>}
                {v.status_venda && <span style={{ fontSize: 10.5, fontWeight: 800, color: st.cor, background: st.bg, borderRadius: 999, padding: "1px 7px", whiteSpace: "nowrap" }}>{maiuscula1(String(v.status_venda).toLowerCase())}</span>}
              </div>
            </div>
            <button type="button" onClick={() => abrir(v.id)} data-abrir-venda={v.id}
              style={{ flexShrink: 0, background: hoje ? C.brand : "#fff", color: hoje ? "#fff" : C.brand, border: `1px solid ${C.brand}`, borderRadius: 9, padding: "8px 12px", fontSize: 12.5, fontWeight: 800, cursor: "pointer", fontFamily: "inherit", minHeight: 38 }}>
              Abrir
            </button>
          </div>
        );
      })}
      </div>
    </div>
  );
}

// ── 🧪 Dados de exemplo do modo demonstração (?demo=1) ─────────────────
function dadosDemo(agora: Date) {
  const hojeIdx = agora.getDay(); // 0 = domingo … 6 = sábado
  const domingo = inicioDaSemana(agora);
  const naSemana = (i: number, hh = 9, mm = 0) => { const d = new Date(domingo); d.setDate(d.getDate() + i); d.setHours(hh, mm, 0, 0); return d; };
  const iso = (d: Date) => d.toISOString();
  const NOMES = ["UM", "DOIS", "TRÊS", "QUATRO", "CINCO", "SEIS", "SETE", "OITO", "NOVE", "DEZ", "ONZE", "DOZE", "TREZE", "QUATORZE"];
  let seq = 0;
  // dia que já passou → como ficou (instalada / cancelada / ainda aguardando); hoje e futuro → aguardando
  const venda = (i: number, periodo: string, comoFicou: string, plano = "Fibra 500 Mega"): Venda => ({
    id: -(++seq), nome: `CLIENTE EXEMPLO ${NOMES[seq - 1] || seq}`, status_venda: i < hojeIdx ? comoFicou : "AGUARDANDO INSTALAÇÃO",
    telefone1: `(62) 9 0000-00${String(seq).padStart(2, "0")}`, plano, vendedor: "demo", criado_por: "demo",
    data_agendamento: iso(naSemana(i, periodo === "Tarde" ? 14 : 9)), periodo_instalacao: periodo,
  });
  const batidas: Batida[] = [{ tipo: "Entrada", data_hora: iso(naSemana(hojeIdx, 8, 2)) }];
  if (agora.getHours() >= 12) batidas.push({ tipo: "Saída p/ almoço", data_hora: iso(naSemana(hojeIdx, 12, 1)) });
  if (agora.getHours() >= 13) batidas.push({ tipo: "Retorno do almoço", data_hora: iso(naSemana(hojeIdx, 13, 3)) });
  // domingo sem instalação; 2 clientes de segunda a sexta e 1 no sábado
  const agenda: Venda[] = [];
  for (let i = 1; i <= 6; i++) {
    agenda.push(venda(i, "Manhã", i % 3 === 2 ? "CANCELADA" : "INSTALADA", i % 2 ? "Fibra 1 Giga" : "Fibra 500 Mega"));
    if (i <= 5) agenda.push(venda(i, "Tarde", i % 2 ? "AGUARDANDO INSTALAÇÃO" : "INSTALADA"));
  }
  // mês de exemplo: 40 vendas
  const statusDoMes = [
    ...Array(24).fill("INSTALADA"), ...Array(6).fill("AGUARDANDO INSTALAÇÃO"), ...Array(2).fill("AGUARDANDO BIOMETRIA"),
    ...Array(3).fill("CANCELADA INTERNAMENTE"), ...Array(1).fill("CANCELADA EXTERNAMENTE"), "REPROVADA",
    ...Array(2).fill("EM TRATATIVA"), "AGUARDANDO AUDITORIA",
  ];
  return { nome: "Vendedor Exemplo", batidas, vendasHoje: 2, agenda, statusDoMes };
}
