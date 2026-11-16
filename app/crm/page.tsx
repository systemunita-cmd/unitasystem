"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useTemPermissao } from "../hooks/useTemPermissao";
import { telaInicialDoGrupo } from "../lib/inicio_por_cargo";

// ═══════════════════════════════════════════════════════════════════════
// /crm — manda cada cargo para a sua tela de início
//   • Vendedor / PAP / VENDAS → /crm/inicio
//   • demais → /crm/dashboard (Visão Geral)
// ═══════════════════════════════════════════════════════════════════════

export default function CRMPage() {
  const router = useRouter();
  const perm = useTemPermissao();
  useEffect(() => {
    if (perm.carregando) return;
    router.replace(perm.superAdmin ? "/crm/dashboard" : telaInicialDoGrupo(perm.grupoNome));
  }, [router, perm.carregando, perm.superAdmin, perm.grupoNome]);
  return null;
}
