"use client";
import { useState, useEffect, Fragment } from "react";
import { useRouter, usePathname } from "next/navigation";
import { supabase } from "../lib/supabase";
import AuthGuard from "../components/AuthGuard";
import { useTemPermissao } from "../hooks/useTemPermissao";
import { usePermissao } from "../hooks/usePermissao";
import BaterPontoPage from "./ponto/page";
import { EVENTO_ENTRADA_REGISTRADA } from "../lib/ponto_eventos";
import { ehGrupoVendedor } from "../lib/inicio_por_cargo";
import { IconeNav, type NomeIcone } from "../components/IconeNav";

// ═══════════════════════════════════════════════════════════════════════
// CRM LAYOUT — Grupo Unita (single-tenant)
// ═══════════════════════════════════════════════════════════════════════
// Sidebar com menu + área de conteúdo.
// 🛡️ Agora respeita o GRUPO de permissão (não só o role legado):
//   - Mostra "Configurações" se o grupo tem QUALQUER permissão de config
//   - Mostra o NOME DO GRUPO abaixo do usuário (ex: "Diretor"), não o role
// ═══════════════════════════════════════════════════════════════════════

type Role = "admin" | "atendente" | "supervisor";

export default function CRMLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();

  const [userEmail, setUserEmail] = useState("");
  const [userNome, setUserNome] = useState("");
  const [role, setRole] = useState<Role>("admin"); // fallback admin se tabela não existir
  const [grupoIcone, setGrupoIcone] = useState<string>("");
  const [grupoId, setGrupoId] = useState<number | null>(null);

  // 🕐 Trava de ponto: null = checando; true = liberado; false = precisa bater
  const [pontoLiberado, setPontoLiberado] = useState<boolean | null>(null);

  // 🛡️ Sistema novo de permissões
  const perm = useTemPermissao();
  const { permissoes, isDono, isSuperAdmin } = usePermissao();

  const [isMobile, setIsMobile] = useState(false);
  const [menuMobileAberto, setMenuMobileAberto] = useState(false);
  const [secoesAberto, setSecoesAberto] = useState(false);

  // 💰 Submenu da Cobrança: já vem aberto quando se está numa tela da Cobrança
  const naCobranca = pathname === "/crm/cobranca" || !!pathname?.startsWith("/crm/cobranca/");
  const [cobrancaAberta, setCobrancaAberta] = useState(naCobranca);
  useEffect(() => { setCobrancaAberta(naCobranca); }, [naCobranca]);

  // 🖥️ Recolher menu no DESKTOP (tela cheia). So esconde as barras; o conteudo preenche pelo flex.
  const [menuColapsado, setMenuColapsado] = useState(true);
  useEffect(() => {
    try { const v = localStorage.getItem("unita_menu_colapsado"); if (v !== null) setMenuColapsado(v === "1"); } catch {}
  }, []);
  const colapsar = (v: boolean) => {
    setMenuColapsado(v);
    try { localStorage.setItem("unita_menu_colapsado", v ? "1" : "0"); } catch {}
  };

  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 768);
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);

  // Carrega dados do usuário (com fallback se tabela 'usuarios' não existir)
  useEffect(() => {
    const init = async () => {
      // ⚡ 12/11/2026: getSession() (sessão local) em vez de getUser() (ida ao servidor),
      //    para não enfileirar na trava de auth. O AuthGuard e o RLS validam o login.
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const user = session?.user ?? null;
      if (!user) {
        router.push("/login");
        return;
      }
      setUserEmail(user.email || "");

      try {
        const { data: usuario } = await supabase
          .from("usuarios")
          .select("nome, role, grupo_id")
          .eq("email", user.email)
          .maybeSingle();

        if (usuario) {
          if (usuario.nome) setUserNome(usuario.nome);
          if (usuario.role) setRole(usuario.role as Role);
          if (usuario.grupo_id) {
            setGrupoId(usuario.grupo_id);
            // Busca ícone do grupo pra mostrar no card do usuário
            const { data: g } = await supabase
              .from("grupos_permissao")
              .select("icone")
              .eq("id", usuario.grupo_id)
              .maybeSingle();
            if (g?.icone) setGrupoIcone(g.icone);
          }
        }
      } catch (e) {
        console.warn("Tabela 'usuarios' não encontrada — usando role 'admin' como fallback");
      }
    };
    init();
  }, [router]);

  // 🕐 TRAVA DE PONTO — checa UMA vez por sessão, quando as permissões resolvem.
  //    Regra: tem o módulo bater_ponto E não é super admin → precisa ter batido
  //    "Entrada" hoje (ponto_registros). Bateu → libera o dia. Super admin / sem
  //    o módulo → libera direto. Erro de rede → não trava.
  useEffect(() => {
    if (perm.carregando) return;
    if (pontoLiberado !== null) return;

    const checar = async () => {
      // Super admin / dono nunca travam
      if (isSuperAdmin || isDono || perm.superAdmin) { setPontoLiberado(true); return; }

      const { data: { session } } = await supabase.auth.getSession();
      const user = session?.user ?? null;
      if (!user) { setPontoLiberado(true); return; }

      // 🕐 Config por usuário: se exige_ponto = false, NÃO trava (acessa direto).
      //    Padrão (true / não configurado) mantém a regra normal abaixo.
      try {
        const { data: u } = await supabase
          .from("usuarios")
          .select("exige_ponto")
          .ilike("email", user.email || "")
          .maybeSingle();
        if (u && u.exige_ponto === false) { setPontoLiberado(true); return; }
      } catch { /* se falhar a leitura, segue a regra padrão abaixo */ }

      // Busca o cadastro de funcionário (o ponto é gravado por nome)
      let nomeFunc: string | null = null;
      try {
        const { data: f } = await supabase
          .from("funcionarios")
          .select("nome")
          .ilike("user_email", user.email || "")
          .maybeSingle();
        nomeFunc = f?.nome || null;
      } catch { nomeFunc = null; }

      // 🔒 Trava quem tem o MÓDULO de bater ponto OU tem CADASTRO de funcionário.
      //    Quem não tem nenhum dos dois → não bate ponto, libera.
      const deveBater = !!permissoes.bater_ponto || !!nomeFunc;
      if (!deveBater) { setPontoLiberado(true); return; }

      // Deve bater mas não tem cadastro de funcionário (sem nome pra casar o ponto)
      // → trava mesmo assim (só super admin/dono escapam, já tratados acima).
      if (!nomeFunc) { setPontoLiberado(false); return; }

      // Checa se bateu "Entrada" hoje
      const inicioDia = new Date(); inicioDia.setHours(0, 0, 0, 0);
      try {
        const { data: batidas } = await supabase
          .from("ponto_registros")
          .select("id, tipo")
          .eq("funcionario", nomeFunc)
          .eq("tipo", "Entrada")
          .gte("data_hora", inicioDia.toISOString())
          .limit(1);
        setPontoLiberado(!!(batidas && batidas.length > 0));
      } catch {
        setPontoLiberado(true);
      }
    };
    checar();
  }, [perm.carregando, perm.superAdmin, pontoLiberado, isSuperAdmin, isDono, permissoes.bater_ponto]);

  // 🔓 16/11/2026: bateu a entrada na tela de trava → confere de novo e libera sozinho (fica na tela em que estava, ex.: Início)
  useEffect(() => {
    if (pontoLiberado !== false) return;
    const liberar = () => setPontoLiberado(null);
    window.addEventListener(EVENTO_ENTRADA_REGISTRADA, liberar);
    return () => window.removeEventListener(EVENTO_ENTRADA_REGISTRADA, liberar);
  }, [pontoLiberado]);

  const navegarPara = (path: string) => {
    router.push(path);
    if (isMobile) { setMenuMobileAberto(false); setSecoesAberto(false); }
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    router.push("/login");
  };

  // 🛡️ Decide se mostra "Configurações" baseado no GRUPO (não só no role).
  // Mostra se: super admin OU grupo tem qualquer permissão de config OU
  //            (fallback) é admin legado sem grupo atribuído.
  const podeVerConfiguracoes =
    perm.superAdmin ||
    perm.escopo("cfg_usuarios.ver") !== "none" ||
    perm.escopo("cfg_equipes.ver") !== "none" ||
    perm.escopo("cfg_filas.gerenciar") !== "none" ||
    perm.tem("cfg_grupos.ver") ||
    perm.tem("cfg_grupos.crud") ||
    perm.tem("cfg_geral.acessar") ||
    (role === "admin" && !grupoId); // admin antigo sem grupo

  // 🧩 Gate de módulos por usuário (super admin/dono veem tudo; senão depende do grupo)
  const veTudo = isSuperAdmin || isDono;
  const podeVerCRM = veTudo || permissoes.crm_acessar;
  const podeBaterPonto = veTudo || permissoes.bater_ponto;
  const podeVerChatbot = veTudo || permissoes.chatbot_acessar;
  const podeVerTelefonia = veTudo || permissoes.telefonia_acessar;
  const podeVerCobranca = veTudo || permissoes.cobranca;
  // 🛠️ Suporte: permissão própria; cobranca mantém acesso (retrocompatível)
  const podeVerSuporte = veTudo || (permissoes as any).suporte || permissoes.cobranca;
  const podeVerFinanceiro = veTudo || permissoes.financeiro_acessar;
  const podeVerRH = veTudo || permissoes.rh;

  // Topo: só a Visão Geral fica solta (igual Wolf). As telas de CRM vão pra sub-barra.
  // 🏠 "Início" (tela do vendedor): vendedores (e o super admin, para conferir)
  const veInicio = podeVerCRM && (perm.superAdmin || ehGrupoVendedor(perm.grupoNome));
  const menuItems = [
    ...(veInicio ? [{ path: "/crm/inicio", icon: "inicio" as NomeIcone, label: "Início" }] : []),
    ...(podeVerCRM ? [{ path: "/crm/dashboard", icon: "visao" as NomeIcone, label: "Visão Geral" }] : []),
  ];
  const crmSubItens = [
    { path: "/crm/funil", icon: "funil" as NomeIcone, label: "Funil de Vendas" },
    { path: "/crm/vendas", icon: "vendas" as NomeIcone, label: "Vendas" },
    { path: "/crm/contatos", icon: "contatos" as NomeIcone, label: "Contatos" },
  ];
  const naCRM = crmSubItens.some((i) => pathname?.startsWith(i.path));

  const isActive = (path: string) => pathname === path || pathname?.startsWith(path + "/");

  // 💰 Submenu da Cobrança (abre embaixo do botão): cada item respeita a permissão da sua tela.
  //    A planilha é aberta pelo botão "Atualizar planilha" dentro das telas.
  const cobrancaVeTudo = perm.superAdmin || perm.grupoNome === "Administração Geral";
  const cobrancaSubItens = [
    { path: "/crm/cobranca/dashboard", icon: "dashboard" as NomeIcone, label: "Dashboard", slug: "cobranca_dashboard.acessar" },
    { path: "/crm/cobranca/negociacoes", icon: "negociacoes" as NomeIcone, label: "Negociações", slug: "cobranca_negociacoes.acessar" },
  ].filter((i) => cobrancaVeTudo || perm.escopo(i.slug as any) !== "none");

  // 🛡️ Label/ícone: prioriza o NOME DO GRUPO. Fallback pro role legado.
  const roleLabel =
    perm.grupoNome ||
    (role === "admin" ? "Administrador" : role === "supervisor" ? "Supervisor" : "Atendente");


  // Avatar = inicial do email
  const inicial = (userNome || userEmail || "?").charAt(0).toUpperCase();

  // 🕐 TELA DE BLOQUEIO — sem bater ponto, não libera o sistema.
  if (pontoLiberado === false) {
    return (
      <AuthGuard>
        <div style={{ position: "fixed", inset: 0, background: "var(--u-fundo)", overflowY: "auto", fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" }}>
          <div style={{ maxWidth: 760, margin: "0 auto", padding: "20px 16px 32px" }}>
            <div style={{ background: "linear-gradient(135deg, var(--u-marca-profunda) 0%, var(--u-marca) 100%)", borderRadius: 12, padding: "14px 20px", color: "#fff", marginBottom: 18, boxShadow: "0 6px 18px rgba(0,37,77,0.22)", display: "flex", alignItems: "center", gap: 12, justifyContent: "center", textAlign: "center", flexWrap: "wrap" }}>
              <span style={{ fontSize: 22 }}>🔒</span>
              <span style={{ fontSize: 14, fontWeight: 700 }}>Bata o ponto (entrada) para liberar o sistema.</span>
            </div>
            <BaterPontoPage />
            <div style={{ textAlign: "center", marginTop: 20, display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
              <button onClick={() => { setPontoLiberado(null); }}
                style={{ background: "var(--u-acao)", color: "#fff", border: "none", borderRadius: 10, padding: "12px 24px", fontSize: 14, fontWeight: 700, cursor: "pointer" }}>
                ✅ Já bati — atualizar e liberar
              </button>
              <button onClick={signOut}
                style={{ background: "#fef2f2", color: "#dc2626", border: "1px solid #fecaca", borderRadius: 10, padding: "12px 24px", fontSize: 14, fontWeight: 700, cursor: "pointer" }}>
                🚪 Sair
              </button>
            </div>
          </div>
        </div>
      </AuthGuard>
    );
  }

  return (
    <AuthGuard>
      <div
        style={{
          display: "flex",
          // 🔧 App-shell travado na viewport: fixed + inset 0 → a JANELA nunca rola.
          // (antes era height: 100vh dentro do body flex-col, o que gerava scroll duplo/gigante.)
          // O scroll fica 100% interno na área de conteúdo (overflowY: auto), como deve ser num dashboard.
          position: "fixed",
          inset: 0,
          // 📱 14/11/2026: no celular o conteúdo começa ABAIXO da barra do topo (☰ / Seções) — antes rolava por baixo
          //    dos botões soltos e eles cobriam títulos e cabeçalhos fixos (ex.: Nova Proposta).
          paddingTop: isMobile ? 56 : 0,
          boxSizing: "border-box",
          fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
          background: "var(--u-fundo)",
        }}
      >
        {/* 📱 barra do topo no celular: fundo para o ☰ e o "Seções" (que continuam fixos por cima dela) */}
        {isMobile && (
          <div aria-hidden="true" data-barra-topo-celular="1"
            style={{ position: "fixed", top: 0, left: 0, right: 0, height: 56, background: "rgba(255,255,255,0.97)", borderBottom: "1px solid #e5e7eb", boxShadow: "0 2px 8px rgba(15,23,42,0.05)", zIndex: 60 }} />
        )}
        {/* Estilos globais para hover/transições */}
        <style>{`
          @keyframes glow {
            0%, 100% { box-shadow: 0 6px 16px rgba(0, 92, 169, 0.35), 0 0 0 1px rgba(0, 92, 169, 0.2), inset 0 1px 0 rgba(255,255,255,0.25); }
            50% { box-shadow: 0 6px 18px rgba(0, 92, 169, 0.45), 0 0 0 1px rgba(0, 92, 169, 0.25), inset 0 1px 0 rgba(255,255,255,0.25); }
          }
          .menu-item {
            display: flex;
            align-items: center;
            gap: 10px;
            padding: 10px 14px;
            background: transparent;
            border: none;
            border-left: 3px solid transparent;
            border-radius: 8px;
            cursor: pointer;
            color: #475569;
            font-size: 13.5px;
            font-weight: 500;
            text-align: left;
            transition: all 0.15s ease;
            width: 100%;
            font-family: inherit;
          }
          .menu-item:hover {
            background: #f1f5f9;
            color: #0f172a;
          }
          .menu-item.active {
            background: #eaf2fa;
            border-left-color: #005ca9;
            color: #004a8c;
            font-weight: 700;
            margin-left: -3px;
            border-radius: 0 8px 8px 0;
          }
          .menu-item.active:hover {
            background: #dce8f5;
          }
          .shortcut-btn {
            display: flex;
            align-items: center;
            gap: 10px;
            padding: 11px 14px;
            border-radius: 10px;
            cursor: pointer;
            font-size: 13.5px;
            font-weight: 700;
            text-align: left;
            width: 100%;
            transition: all 0.15s ease;
            font-family: inherit;
          }
          .shortcut-ponto {
            background: #eaf2fa;
            border: 1px solid #c5d8ec;
            color: #004a8c;
          }
          .shortcut-ponto:hover {
            background: #dce8f5;
            border-color: #8fb6de;
            box-shadow: 0 2px 6px rgba(0, 92, 169, 0.15);
          }
          .shortcut-ponto.active {
            background: #dce8f5;
            border-color: #005ca9;
          }
          .shortcut-chatbot {
            background: #eaf2fa;
            border: 1px solid #c5d8ec;
            color: #004a8c;
          }
          .shortcut-chatbot:hover {
            background: #dce8f5;
            border-color: #8fb6de;
            box-shadow: 0 2px 6px rgba(0, 92, 169, 0.15);
          }
          .shortcut-telefonia {
            background: #f5f3ff;
            border: 1px solid #ddd6fe;
            color: #6d28d9;
          }
          .shortcut-telefonia:hover {
            background: #ede9fe;
            border-color: #c4b5fd;
            box-shadow: 0 2px 6px rgba(109, 40, 217, 0.15);
          }
          .shortcut-telefonia.active {
            background: #ede9fe;
            border-color: #8b5cf6;
          }
          .shortcut-cobranca {
            background: #ecfdf5;
            border: 1px solid #a7f3d0;
            color: #047857;
          }
          .shortcut-cobranca:hover {
            background: #d1fae5;
            border-color: #6ee7b7;
            box-shadow: 0 2px 6px rgba(5, 150, 105, 0.15);
          }
          .shortcut-cobranca.active {
            background: #d1fae5;
            border-color: #10b981;
          }
          .shortcut-financeiro {
            background: #fffbeb;
            border: 1px solid #fde68a;
            color: #b45309;
          }
          .shortcut-financeiro:hover {
            background: #fef3c7;
            border-color: #fcd34d;
            box-shadow: 0 2px 6px rgba(180, 83, 9, 0.15);
          }
          .shortcut-financeiro.active {
            background: #fef3c7;
            border-color: #f59e0b;
          }
          .shortcut-rh {
            background: #eef2ff;
            border: 1px solid #c7d2fe;
            color: #4338ca;
          }
          .shortcut-rh:hover {
            background: #e0e7ff;
            border-color: #a5b4fc;
            box-shadow: 0 2px 6px rgba(67, 56, 202, 0.15);
          }
          .shortcut-rh.active {
            background: #e0e7ff;
            border-color: #6366f1;
          }
          .shortcut-crm {
            background: #ecfeff;
            border: 1px solid #a5f3fc;
            color: #0e7490;
          }
          .shortcut-crm:hover {
            background: #cffafe;
            border-color: #67e8f9;
            box-shadow: 0 2px 6px rgba(14, 116, 144, 0.15);
          }
          .shortcut-crm.active {
            background: #cffafe;
            border-color: #06b6d4;
          }
          .shortcut-config {
            background: #f8fafc;
            border: 1px solid #e2e8f0;
            color: #475569;
          }
          .shortcut-config:hover {
            background: #f1f5f9;
            border-color: #cbd5e1;
            box-shadow: 0 2px 6px rgba(71, 85, 105, 0.12);
          }
          .shortcut-config.active {
            background: #f1f5f9;
            border-color: #94a3b8;
          }
        `}</style>

        {/* ═══ BOTÃO HAMBÚRGUER (mobile) ═══ */}
        {isMobile && !menuMobileAberto && (
          <button
            onClick={() => setMenuMobileAberto(true)}
            title="Abrir menu"
            style={{
              position: "fixed",
              top: 8,
              left: 8,
              zIndex: 70, // 📱 só acima da barra do topo (60) — antes 999 ficava por cima das janelas abertas
              background: "#ffffff",
              border: "1px solid #e2e8f0",
              color: "#0f172a",
              borderRadius: 10,
              padding: "8px 14px",
              fontSize: 18,
              cursor: "pointer",
              lineHeight: 1,
              boxShadow: "0 4px 12px rgba(0,0,0,0.08), 0 2px 4px rgba(0,0,0,0.04)",
              fontWeight: 700,
            }}
          >
            ☰
          </button>
        )}

        {/* ═══ OVERLAY (mobile) ═══ */}
        {isMobile && menuMobileAberto && (
          <div
            onClick={() => setMenuMobileAberto(false)}
            style={{
              position: "fixed",
              inset: 0,
              background: "rgba(15,23,42,0.5)",
              backdropFilter: "blur(4px)",
              zIndex: 999,
            }}
          />
        )}

        {/* ═══ BOTAO ABRIR MENU (desktop em tela cheia) ═══ */}
        {!isMobile && menuColapsado && (
          <button
            onClick={() => colapsar(false)}
            title="Mostrar menu"
            style={{ position: "fixed", top: 8, left: 8, zIndex: 999, background: "#ffffff", border: "1px solid #e2e8f0", color: "#0f172a", borderRadius: 10, padding: "8px 14px", fontSize: 18, cursor: "pointer", lineHeight: 1, boxShadow: "0 4px 12px rgba(0,0,0,0.08), 0 2px 4px rgba(0,0,0,0.04)", fontWeight: 700 }}
          >
            ☰
          </button>
        )}

        {/* ═══ SIDEBAR ═══ */}
        <nav
          aria-label="Menu principal"
          className="u-nav"
          style={{
            width: isMobile ? 280 : 240,
            background: "#ffffff",
            borderRight: "1px solid #e2e8f0",
            display: (!isMobile && menuColapsado) ? "none" : "flex",
            flexDirection: "column",
            padding: 16,
            gap: 6,
            flexShrink: 0,
            overflowY: "auto",
            position: isMobile ? "fixed" : "relative",
            top: isMobile ? 0 : "auto",
            left: isMobile ? 0 : "auto",
            bottom: isMobile ? 0 : "auto",
            height: isMobile ? "100vh" : "auto",
            zIndex: isMobile ? 1000 : "auto",
            transform: isMobile && !menuMobileAberto ? "translateX(-100%)" : "translateX(0)",
            transition: "transform 0.25s ease",
            boxShadow: isMobile ? "4px 0 16px rgba(0,0,0,0.08)" : "none",
          }}
        >
          {/* Logo + nome */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              marginBottom: 14,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 10, flex: 1, minWidth: 0 }}>
              {/* Logo "U" em gradiente azul */}
              <div
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 10,
                  background: "linear-gradient(135deg, var(--u-marca-profunda) 0%, var(--u-marca) 55%, var(--u-acao) 100%)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: "#ffffff",
                  fontWeight: 800,
                  fontSize: 17,
                  letterSpacing: -0.5,
                  flexShrink: 0,
                  boxShadow: "0 4px 12px rgba(0, 37, 77, 0.25)",
                }}
              >
                U
              </div>
              <div style={{ minWidth: 0 }}>
                <span
                  style={{
                    color: "#0f172a",
                    fontWeight: 800,
                    fontSize: 14,
                    display: "block",
                    letterSpacing: -0.3,
                    lineHeight: 1.2,
                  }}
                >
                  Grupo Unita
                </span>
                <span
                  style={{
                    color: "#5b6b80",
                    fontSize: 10,
                    display: "block",
                    fontWeight: 600,
                    letterSpacing: 1.5,
                    textTransform: "uppercase",
                    marginTop: 2,
                  }}
                >
                  Sistema Interno
                </span>
              </div>
            </div>
            {isMobile ? (
              <button
                onClick={() => setMenuMobileAberto(false)}
                title="Fechar menu"
                className="u-nav-icone"
              >
                ✕
              </button>
            ) : (
              <button
                onClick={() => colapsar(true)}
                title="Recolher menu (tela cheia)"
                className="u-nav-icone"
              >
                «
              </button>
            )}
          </div>

          {/* Card de usuário */}
          <div
            style={{
              borderTop: "1px solid var(--u-borda-padrao)",
              borderBottom: "1px solid var(--u-borda-padrao)",
              padding: "12px 4px",
              marginBottom: 10,
              display: "flex",
              alignItems: "center",
              gap: 10,
            }}
          >
            {/* Avatar com inicial */}
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: "50%",
                background: "linear-gradient(135deg, var(--u-marca) 0%, var(--u-acao) 100%)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "#ffffff",
                fontWeight: 700,
                fontSize: 15,
                flexShrink: 0,
              }}
            >
              {inicial}
            </div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <p
                style={{
                  color: "#0f172a",
                  fontSize: 12,
                  margin: 0,
                  fontWeight: 700,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {userNome || userEmail.split("@")[0]}
              </p>
              <p
                style={{
                  color: "var(--u-texto2)",
                  fontSize: 11,
                  margin: "2px 0 0",
                  fontWeight: 500,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {roleLabel}
              </p>
            </div>
          </div>

          {/* Topo: Visão Geral (item com destaque, igual Wolf) */}
          {menuItems.map((item) => {
            const ativo = isActive(item.path);
            return (
              <button key={item.path} onClick={() => navegarPara(item.path)} aria-current={ativo ? "page" : undefined} className="u-nav-item">
                <IconeNav nome={item.icon} /> {item.label}
              </button>
            );
          })}

          {/* Separador + módulos — identidade azul (15/12/2026): todos neutros; o azul marca só o módulo aberto */}
          <div style={{ borderTop: "1px solid var(--u-borda-padrao)", marginTop: 8, paddingTop: 8, display: "flex", flexDirection: "column", gap: 2 }}>
            {[
              { cond: podeVerCRM, path: "/crm/funil", crm: true, icon: "crm" as NomeIcone, label: "CRM" },
              { cond: podeVerChatbot, path: "/chatbot", icon: "chat" as NomeIcone, label: "Chatbot" },
              { cond: podeVerTelefonia, path: "/crm/telefonia", icon: "telefone" as NomeIcone, label: "Telefonia" },
              { cond: podeVerCobranca, path: "/crm/cobranca", icon: "cobranca" as NomeIcone, label: "Cobrança" },
              { cond: podeVerSuporte, path: "/crm/suporte", icon: "suporte" as NomeIcone, label: "Suporte" },
              { cond: podeVerRH, path: "/crm/rh", icon: "rh" as NomeIcone, label: "RH" },
              { cond: podeBaterPonto, path: "/crm/ponto", icon: "ponto" as NomeIcone, label: "Bater Ponto" },
              { cond: podeVerFinanceiro, path: "/crm/financeiro", icon: "financeiro" as NomeIcone, label: "Financeiro" },
              { cond: podeVerConfiguracoes, path: "/crm/configuracoes", icon: "configuracoes" as NomeIcone, label: "Configurações" },
            ].filter((m) => m.cond).map((m) => {
              const ativo = m.crm ? naCRM : isActive(m.path);
              const subItens = m.path === "/crm/cobranca" ? cobrancaSubItens : [];
              const temSub = subItens.length > 0;
              return (
                <Fragment key={m.path}>
                <button onClick={() => { if (temSub) setCobrancaAberta((v) => !v); else navegarPara(m.path); }}
                  aria-expanded={temSub ? cobrancaAberta : undefined}
                  aria-current={ativo && !temSub ? "page" : undefined}
                  className={`u-nav-item${ativo && temSub ? " grupo-ativo" : ""}`}>
                  <IconeNav nome={m.icon} /> {m.label}
                  {temSub && (
                    <span aria-hidden="true" className="u-nav-seta"><IconeNav nome="seta" tamanho={14} /></span>
                  )}
                </button>
                {temSub && cobrancaAberta && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                    {subItens.map((s) => {
                      const subAtivo = isActive(s.path);
                      return (
                        <button key={s.path} onClick={() => navegarPara(s.path)} aria-current={subAtivo ? "page" : undefined}
                          className="u-nav-item u-nav-item--sub" style={{ paddingLeft: 22 }}>
                          <IconeNav nome={s.icon} tamanho={16} /> {s.label}
                        </button>
                      );
                    })}
                  </div>
                )}
                </Fragment>
              );
            })}
          </div>

          {/* Botão Sair (fundo) */}
          <div
            style={{
              marginTop: "auto",
              borderTop: "1px solid #e2e8f0",
              paddingTop: 12,
            }}
          >
            <button onClick={signOut} className="u-nav-item u-nav-item--sair">
              <IconeNav nome="sair" /> Sair
            </button>
          </div>
        </nav>

        {/* ═══ SUB-BARRA CRM (igual Wolf) ═══ */}
        {podeVerCRM && naCRM && !isMobile && !menuColapsado && (
          <nav aria-label="Seções do CRM" className="u-nav" style={{ width: 230, background: "#ffffff", borderRight: "1px solid #e2e8f0", display: "flex", flexDirection: "column", padding: 16, gap: 2, flexShrink: 0, overflowY: "auto" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "4px 6px 14px" }}>
              <div style={{ width: 38, height: 38, borderRadius: 10, background: "linear-gradient(135deg, var(--u-marca) 0%, var(--u-acao) 100%)", display: "flex", alignItems: "center", justifyContent: "center", color: "#fff" }}><IconeNav nome="crm" tamanho={20} /></div>
              <div>
                <div style={{ fontSize: 14, fontWeight: 800, color: "#111827" }}>CRM</div>
                <div style={{ fontSize: 10, fontWeight: 700, color: "#5b6b80", letterSpacing: 0.8, textTransform: "uppercase" }}>Comercial & Vendas</div>
              </div>
            </div>
            {crmSubItens.map((item) => {
              const ativo = isActive(item.path);
              return (
                <button key={item.path} onClick={() => navegarPara(item.path)} aria-current={ativo ? "page" : undefined} className="u-nav-item">
                  <IconeNav nome={item.icon} /> {item.label}
                </button>
              );
            })}
          </nav>
        )}

        {/* ═══ "☰ Seções" — sub-barra CRM no MOBILE (igual Wolf (crm)/layout) ═══ */}
        {podeVerCRM && naCRM && isMobile && !secoesAberto && (
          <button onClick={() => setSecoesAberto(true)} title="Abrir seções"
            style={{ position: "fixed", top: 8, right: 8, zIndex: 65, background: "#ffffff", border: "1px solid #e5e7eb", color: "var(--u-marca)", borderRadius: 10, padding: "8px 14px", fontSize: 14, cursor: "pointer", lineHeight: 1, boxShadow: "0 4px 12px rgba(0,0,0,0.08), 0 2px 4px rgba(0,0,0,0.04)", fontWeight: 700, fontFamily: "inherit" }}>
            ☰ Seções
          </button>
        )}

        {podeVerCRM && naCRM && isMobile && secoesAberto && (
          <div onClick={() => setSecoesAberto(false)}
            style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.4)", backdropFilter: "blur(2px)", zIndex: 1090 }}
          />
        )}

        {podeVerCRM && naCRM && isMobile && (
          <div className="u-nav" style={{ width: 260, background: "#ffffff", borderRight: "1px solid #e2e8f0", display: "flex", flexDirection: "column", padding: 16, gap: 2, position: "fixed", top: 0, left: 0, bottom: 0, height: "100vh", zIndex: 1100, transform: secoesAberto ? "translateX(0)" : "translateX(-100%)", transition: "transform 0.25s ease", boxShadow: "4px 0 16px rgba(0,0,0,0.1)", overflowY: "auto" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "4px 6px 14px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <div style={{ width: 38, height: 38, borderRadius: 10, background: "linear-gradient(135deg, var(--u-marca) 0%, var(--u-acao) 100%)", display: "flex", alignItems: "center", justifyContent: "center", color: "#fff" }}><IconeNav nome="crm" tamanho={20} /></div>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 800, color: "#111827" }}>CRM</div>
                  <div style={{ fontSize: 10, fontWeight: 700, color: "#5b6b80", letterSpacing: 0.8, textTransform: "uppercase" }}>Comercial & Vendas</div>
                </div>
              </div>
              <button onClick={() => setSecoesAberto(false)} title="Fechar"
                className="u-nav-icone">
                ✕
              </button>
            </div>
            {crmSubItens.map((item) => {
              const ativo = isActive(item.path);
              return (
                <button key={item.path} onClick={() => navegarPara(item.path)} aria-current={ativo ? "page" : undefined} className="u-nav-item">
                  <IconeNav nome={item.icon} /> {item.label}
                </button>
              );
            })}
          </div>
        )}

        {/* ═══ CONTEÚDO ═══ */}
        <div
          style={{
            flex: 1,
            overflowY: "auto",
            // 📱 celular: sem padding em cima (o espaço de 12px vem de um bloco que rola junto) — assim cabeçalhos
            //    "grudados" (position: sticky; top: 0) encostam na barra do topo sem deixar fresta.
            padding: isMobile ? "0 12px 16px" : (menuColapsado ? "56px 24px 24px" : 32),
            width: isMobile ? "100%" : "auto",
            minWidth: 0,
          }}
        >
          {isMobile && <div aria-hidden="true" style={{ height: 12 }} />}
          {children}
        </div>
      </div>
    </AuthGuard>
  );
}