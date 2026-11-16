"use client";
import { useState, useEffect } from "react";
import type { ComponentType } from "react";
import { useTemPermissao } from "../../hooks/useTemPermissao";
import { DashboardSection } from "./_sections/dashboardsection";
import { IndicadoresSection } from "./_sections/indicadoressection";
import { FuncionariosSection } from "./_sections/funcionariossection";
import { DepartamentosSection } from "./_sections/departamentossection";
import { CargosSection } from "./_sections/cargossection";
import { FolhaSection } from "./_sections/folhasection";
import { HoleritesSection } from "./_sections/holeritessection";
import { EncargosSection } from "./_sections/encargossection";
import { PontoSection } from "./_sections/pontosection";
import { BaterPontoSection } from "./_sections/baterpontosection";
import { FeriasSection } from "./_sections/feriassection";
import { AfastamentosSection } from "./_sections/afastamentossection";
import { BancoHorasSection } from "./_sections/bancohorassection";
import { BeneficiosSection } from "./_sections/beneficiossection";
import { ValeTransporteSection } from "./_sections/valetransportesection";
import { ValeRefeicaoSection } from "./_sections/valerefeicaosection";
import { PlanoSaudeSection } from "./_sections/planosaudesection";
import { VagasSection } from "./_sections/vagassection";
import { CandidatosSection } from "./_sections/candidatossection";
import { SelecaoSection } from "./_sections/selecaosection";
import { TreinamentosSection } from "./_sections/treinamentossection";
import { AvaliacoesSection } from "./_sections/avaliacoessection";
import { DocumentosSection } from "./_sections/documentossection";
import { ContratosSection } from "./_sections/contratossection";
import { ConfigSection } from "./_sections/configsection";
import { IntegracaoFinanceiraSection } from "./_sections/integracaofinanceirasection";

// 🗂️ Registry de seções — cada key bate com a key do menu (GRUPOS).
// Pra ligar uma nova section: importe acima e adicione uma linha aqui.
const SECTIONS: Record<string, ComponentType> = {
  dashboard: DashboardSection,
  indicadores: IndicadoresSection,
  funcionarios: FuncionariosSection,
  departamentos: DepartamentosSection,
  cargos: CargosSection,
  folha: FolhaSection,
  holerites: HoleritesSection,
  encargos: EncargosSection,
  bater_ponto: BaterPontoSection,
  ponto: PontoSection,
  ferias: FeriasSection,
  afastamentos: AfastamentosSection,
  banco_horas: BancoHorasSection,
  beneficios: BeneficiosSection,
  vale_transporte: ValeTransporteSection,
  vale_refeicao: ValeRefeicaoSection,
  plano_saude: PlanoSaudeSection,
  vagas: VagasSection,
  candidatos: CandidatosSection,
  selecao: SelecaoSection,
  treinamentos: TreinamentosSection,
  avaliacoes: AvaliacoesSection,
  documentos: DocumentosSection,
  contratos: ContratosSection,
  config: ConfigSection,
  integracao_financeira: IntegracaoFinanceiraSection,
};

// ═══════════════════════════════════════════════════════════════════════
// 🧑‍💼 RH — Shell do módulo (UnitaSystem)
// ───────────────────────────────────────────────────────────────────────
// Sub-sidebar própria com TODAS as seções de um sistema de RH completo,
// agrupadas em menus expansíveis. Aba ativa controlada por estado local.
// Só o Dashboard está implementado; as demais mostram placeholder.
//
// Cor do módulo: ÍNDIGO (#6366f1 / #4338ca) — alinhado ao atalho.
// ═══════════════════════════════════════════════════════════════════════

const COR = "#4f46e5"; // índigo principal
const COR_TEXTO = "#4338ca"; // índigo escuro (texto)
const COR_BG = "#eef2ff"; // índigo bem claro (fundos)
const COR_BORDA = "#c7d2fe"; // índigo borda

type SubItem = { key: string; label: string };
type Grupo = { key: string; icon: string; label: string; itens: SubItem[] };

const GRUPOS: Grupo[] = [
  {
    key: "visao",
    icon: "📊",
    label: "Visão Geral",
    itens: [
      { key: "dashboard", label: "Dashboard" },
      { key: "indicadores", label: "Indicadores" },
    ],
  },
  {
    key: "pessoas",
    icon: "👥",
    label: "Pessoas",
    itens: [
      { key: "funcionarios", label: "Funcionários" },
      { key: "departamentos", label: "Departamentos" },
      { key: "cargos", label: "Cargos & Salários" },
    ],
  },
  {
    key: "folha",
    icon: "💰",
    label: "Folha de Pagamento",
    itens: [
      { key: "folha", label: "Folha do Mês" },
      { key: "holerites", label: "Holerites" },
      { key: "integracao_financeira", label: "Integração Financeira" },
      { key: "encargos", label: "Encargos & Impostos" },
    ],
  },
  {
    key: "tempo",
    icon: "⏰",
    label: "Jornada & Tempo",
    itens: [
      { key: "ponto", label: "Ponto / Frequência" },
      { key: "ferias", label: "Férias" },
      { key: "afastamentos", label: "Afastamentos" },
      { key: "banco_horas", label: "Banco de Horas" },
    ],
  },
  {
    key: "beneficios",
    icon: "🎁",
    label: "Benefícios",
    itens: [
      { key: "beneficios", label: "Benefícios" },
      { key: "vale_transporte", label: "Vale Transporte" },
      { key: "vale_refeicao", label: "Vale Refeição" },
      { key: "plano_saude", label: "Plano de Saúde" },
    ],
  },
  {
    key: "recrutamento",
    icon: "📢",
    label: "Recrutamento",
    itens: [
      { key: "vagas", label: "Vagas" },
      { key: "candidatos", label: "Candidatos" },
      { key: "selecao", label: "Processos Seletivos" },
    ],
  },
  {
    key: "desenvolvimento",
    icon: "🎓",
    label: "Desenvolvimento",
    itens: [
      { key: "treinamentos", label: "Treinamentos" },
      { key: "avaliacoes", label: "Avaliações de Desempenho" },
    ],
  },
  {
    key: "documentos",
    icon: "📁",
    label: "Documentos",
    itens: [
      { key: "documentos", label: "Documentos" },
      { key: "contratos", label: "Contratos" },
    ],
  },
  { key: "config", icon: "⚙️", label: "Configurações", itens: [{ key: "config", label: "Geral" }] },
];

const LABELS: Record<string, string> = Object.fromEntries(
  GRUPOS.flatMap((g) => g.itens.map((i) => [i.key, i.label]))
);

export default function RHLayolt() {
  const [aba, setAba] = useState("dashboard");
  const [grupoAberto, setGrupoAberto] = useState<string | null>("visao");
  const [isMobile, setIsMobile] = useState(false);
  const [menuMobileAberto, setMenuMobileAberto] = useState(false);

  // 🛡️ Gate por tela: super admin e "Administração Geral" veem tudo;
  // demais grupos só veem a tela se tiverem rh_<chave>.acessar ligado.
  const { tem, escopo, superAdmin, grupoNome } = useTemPermissao();
  // 🔓 "Ver tudo o RH" agora é SÓ super admin / Administração Geral.
  //    O checkbox "Acessar o RH" apenas ABRE a entrada do módulo — quais telas
  //    aparecem é decidido item por item (tem("rh_<key>.acessar")). Assim,
  //    marcar "Acessar o RH" sem marcar itens = entra mas não vê nenhuma tela.
  const veTudoRH = superAdmin || grupoNome === "Administração Geral";
  // Usa escopo() (reconhece "all" e "team"); tem() como reforço. Antes usava só
  //  tem() (toggle), que não reconhecia o valor de escopo e bloqueava o item.
  const podeItem = (key: string) =>
    veTudoRH
    || escopo(("rh_" + key + ".acessar") as any) !== "none"
    || tem(("rh_" + key + ".acessar") as any);
  const gruposVisiveis = GRUPOS
    .map((g) => ({ ...g, itens: g.itens.filter((i) => podeItem(i.key)) }))
    .filter((g) => g.itens.length > 0);
  const primeiraVisivel = gruposVisiveis[0]?.itens[0]?.key;

  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 768);
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);

  // Quando as permissões carregam, garante aba/grupo ativos visíveis
  useEffect(() => {
    if (!primeiraVisivel) return;
    const visiveis = gruposVisiveis.flatMap((g) => g.itens.map((i) => i.key));
    if (!visiveis.includes(aba)) setAba(primeiraVisivel);
    if (!gruposVisiveis.some((g) => g.key === grupoAberto)) setGrupoAberto(gruposVisiveis[0].key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [primeiraVisivel]);

  const selecionar = (key: string) => {
    setAba(key);
    if (isMobile) setMenuMobileAberto(false);
  };

  return (
    <div
      style={{
        display: "flex",
        height: "100%",
        minHeight: 0,
        fontFamily: "Arial, sans-serif",
        background: "#f8fafc",
        position: "relative",
      }}
    >
      {/* BOTÃO SEÇÕES DO MÓDULO (mobile) — canto DIREITO p/ não bater no menu do CRM (esquerdo) */}
      {isMobile && !menuMobileAberto && (
        <button
          onClick={() => setMenuMobileAberto(true)}
          title="Abrir seções do RH"
          style={{
            position: "fixed",
            top: 8,
            right: 8,
            zIndex: 65,
            background: "#eef2ff",
            border: "1px solid #c7d2fe",
            color: "#4338ca",
            borderRadius: 10,
            padding: "7px 14px",
            fontSize: 13,
            fontWeight: 700,
            cursor: "pointer",
            lineHeight: 1,
            display: "flex",
            alignItems: "center",
            gap: 6,
            boxShadow: "0 4px 12px rgba(67,56,202,0.18)",
          }}
        >
          ☰ Seções
        </button>
      )}
      {isMobile && menuMobileAberto && (
        <div
          onClick={() => setMenuMobileAberto(false)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15,23,42,0.4)",
            backdropFilter: "blur(2px)",
            zIndex: 1090,
          }}
        />
      )}

      {/* SUB-SIDEBAR DO MÓDULO */}
      <div
        style={{
          width: isMobile ? 260 : 224,
          background: "#ffffff",
          borderRight: "1px solid #e5e7eb",
          display: "flex",
          flexDirection: "column",
          overflowY: "auto",
          flexShrink: 0,
          position: isMobile ? "fixed" : "relative",
          top: isMobile ? 0 : "auto",
          left: isMobile ? 0 : "auto",
          bottom: isMobile ? 0 : "auto",
          height: isMobile ? "100vh" : "auto",
          zIndex: isMobile ? 1100 : "auto",
          transform: isMobile && !menuMobileAberto ? "translateX(-100%)" : "translateX(0)",
          transition: "transform 0.25s ease",
          boxShadow: isMobile ? "4px 0 16px rgba(0,0,0,0.1)" : "none",
        }}
      >
        {/* Header do módulo */}
        <div
          style={{
            padding: 16,
            borderBottom: "1px solid #e5e7eb",
            display: "flex",
            alignItems: "center",
            gap: 10,
          }}
        >
          <div
            style={{
              width: 36,
              height: 36,
              borderRadius: 10,
              background: `linear-gradient(135deg, ${COR} 0%, #6366f1 100%)`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 18,
              boxShadow: `0 4px 10px ${COR}40`,
              flexShrink: 0,
            }}
          >
            <span style={{ filter: "saturate(0) brightness(2)" }}>🧑‍💼</span>
          </div>
          <div style={{ minWidth: 0 }}>
            <span
              style={{
                color: "#1f2937",
                fontWeight: 800,
                fontSize: 14,
                display: "block",
                letterSpacing: -0.3,
              }}
            >
              Recursos Humanos
            </span>
            <span
              style={{
                color: COR_TEXTO,
                fontSize: 10,
                fontWeight: 600,
                letterSpacing: 0.5,
                textTransform: "uppercase",
              }}
            >
              Gestão de pessoas
            </span>
          </div>
        </div>

        {/* Menus agrupados */}
        <div style={{ padding: 10, flex: 1 }}>
          {gruposVisiveis.map((g) => {
            const aberto = grupoAberto === g.key;
            const temAtivo = g.itens.some((i) => i.key === aba);
            return (
              <div key={g.key} style={{ marginBottom: 4 }}>
                <button
                  onClick={() => setGrupoAberto(aberto ? null : g.key)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    width: "100%",
                    padding: "10px 12px",
                    background: aberto || temAtivo ? COR_BG : "transparent",
                    border: "none",
                    borderRadius: 10,
                    cursor: "pointer",
                    color: aberto || temAtivo ? COR_TEXTO : "#374151",
                    fontSize: 13,
                    fontWeight: aberto || temAtivo ? 700 : 600,
                    textAlign: "left",
                    transition: "background .15s",
                  }}
                  onMouseEnter={(e) => {
                    if (!aberto && !temAtivo) e.currentTarget.style.background = "#f3f4f6";
                  }}
                  onMouseLeave={(e) => {
                    if (!aberto && !temAtivo) e.currentTarget.style.background = "transparent";
                  }}
                >
                  <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        width: 26,
                        height: 26,
                        background: aberto || temAtivo ? COR : COR_BG,
                        borderRadius: 7,
                        fontSize: 13,
                        filter: aberto || temAtivo ? "saturate(0) brightness(2)" : "none",
                        boxShadow: aberto || temAtivo ? `0 2px 6px ${COR}40` : "none",
                      }}
                    >
                      {g.icon}
                    </span>
                    {g.label}
                  </span>
                  <span
                    style={{
                      fontSize: 9,
                      color: aberto || temAtivo ? COR : "#9ca3af",
                      transform: aberto ? "rotate(0)" : "rotate(-90deg)",
                      transition: "transform .2s",
                    }}
                  >
                    ▼
                  </span>
                </button>
                {aberto && (
                  <div
                    style={{
                      paddingLeft: 8,
                      marginTop: 2,
                      marginBottom: 4,
                      display: "flex",
                      flexDirection: "column",
                      gap: 2,
                    }}
                  >
                    {g.itens.map((sub) => {
                      const sel = aba === sub.key;
                      return (
                        <button
                          key={sub.key}
                          onClick={() => selecionar(sub.key)}
                          style={{
                            display: "block",
                            width: "100%",
                            padding: "8px 12px 8px 34px",
                            background: sel ? `${COR}18` : "transparent",
                            border: "none",
                            borderRadius: 8,
                            cursor: "pointer",
                            color: sel ? COR_TEXTO : "#6b7280",
                            fontSize: 12,
                            textAlign: "left",
                            fontWeight: sel ? 700 : 500,
                            position: "relative",
                            transition: "all .12s",
                          }}
                          onMouseEnter={(e) => {
                            if (!sel) {
                              e.currentTarget.style.background = "#f3f4f6";
                              e.currentTarget.style.color = "#1f2937";
                            }
                          }}
                          onMouseLeave={(e) => {
                            if (!sel) {
                              e.currentTarget.style.background = "transparent";
                              e.currentTarget.style.color = "#6b7280";
                            }
                          }}
                        >
                          {sel && (
                            <span
                              style={{
                                position: "absolute",
                                left: 16,
                                top: "50%",
                                transform: "translateY(-50%)",
                                width: 4,
                                height: 4,
                                borderRadius: "50%",
                                background: COR,
                              }}
                            />
                          )}
                          {sub.label}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* CONTEÚDO */}
      <div style={{ flex: 1, overflowY: "auto", minWidth: 0, padding: isMobile ? "12px 12px 16px" : 28 }}> {/* 📱 14/11/2026: era 56px em cima (espaço do "Seções"); a barra do topo do CRM já reserva esse espaço */}
        {(() => {
          if (!podeItem(aba)) return <SemAcesso />;
          const Comp = SECTIONS[aba];
          return Comp ? <Comp /> : <EmConstrucao titulo={LABELS[aba] || "Seção"} />;
        })()}
      </div>
    </div>
  );
}

function SemAcesso() {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 12, minHeight: 360, textAlign: "center" }}>
      <div style={{ fontSize: 48 }}>🔒</div>
      <p style={{ color: "#374151", fontSize: 16, fontWeight: 700, margin: 0 }}>Sem acesso a esta área</p>
      <p style={{ color: "#9ca3af", fontSize: 13, margin: 0 }}>Peça a um administrador para liberar esta tela do RH.</p>
    </div>
  );
}

// Placeholder pras seções ainda não implementadas
function EmConstrucao({ titulo }: { titulo: string }) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 14,
        minHeight: 360,
        textAlign: "center",
      }}
    >
      <div
        style={{
          width: 84,
          height: 84,
          borderRadius: 22,
          background: `linear-gradient(135deg, ${COR} 0%, #6366f1 100%)`,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: 40,
          boxShadow: `0 12px 24px ${COR}30`,
        }}
      >
        <span style={{ filter: "saturate(0) brightness(2)" }}>🚧</span>
      </div>
      <h2 style={{ color: "#1f2937", fontSize: 20, fontWeight: 800, margin: 0 }}>{titulo}</h2>
      <p style={{ color: "#6b7280", fontSize: 14, margin: 0, maxWidth: 360 }}>
        Esta seção faz parte do módulo de RH e será construída em seguida.
      </p>
      <span
        style={{
          background: COR_BG,
          color: COR_TEXTO,
          border: `1px solid ${COR_BORDA}`,
          fontSize: 11,
          fontWeight: 700,
          padding: "5px 12px",
          borderRadius: 20,
        }}
      >
        Em construção
      </span>
    </div>
  );
}