"use client";
export const dynamic = "force-dynamic";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useTemPermissao } from "../../hooks/useTemPermissao";

// ═══════════════════════════════════════════════════════════════════════════
// 💰 COBRANÇA (entrada) — UnitaSystem
// Não tem tela própria: o submenu (Dashboard · Negociações) fica no menu lateral (crm/layout).
// Aqui só leva para a primeira tela que o usuário pode ver.
// ═══════════════════════════════════════════════════════════════════════════

const TELAS = [
  { rota: "/crm/cobranca/dashboard", slug: "cobranca_dashboard.acessar" },
  { rota: "/crm/cobranca/negociacoes", slug: "cobranca_negociacoes.acessar" },
  { rota: "/crm/cobranca/atualizacao", slug: "cobranca_planilha.acessar" },
];

export default function CobrancaEntrada() {
  const router = useRouter();
  const perm = useTemPermissao();
  const veTudo = perm.superAdmin || perm.grupoNome === "Administração Geral";
  const destino = perm.carregando
    ? null
    : TELAS.find((t) => veTudo || perm.escopo(t.slug as any) !== "none")?.rota ?? null;

  useEffect(() => {
    if (destino) router.replace(destino);
  }, [destino, router]);

  if (perm.carregando || destino) {
    return <div style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: "60vh", color: "#6b7280" }}>Carregando...</div>;
  }
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: "60vh", padding: 32 }}>
      <div style={{ background: "#fff", borderRadius: 14, border: "1px solid #e5e7eb", boxShadow: "0 1px 3px rgba(0,0,0,0.06), 0 1px 2px rgba(0,0,0,0.04)", padding: 48, textAlign: "center", maxWidth: 460 }}>
        <div style={{ fontSize: 40, marginBottom: 8 }}>🔒</div>
        <h1 style={{ color: "#1f2937", fontSize: 18, fontWeight: 700, margin: "0 0 8px" }}>Acesso restrito</h1>
        <p style={{ color: "#6b7280", fontSize: 13, margin: 0 }}>Nenhuma tela da Cobrança está liberada para o seu usuário.</p>
      </div>
    </div>
  );
}
