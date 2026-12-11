"use client";
// ═══════════════════════════════════════════════════════════════════════════
// PAINEL EXECUTIVO COMERCIAL — Grupo Unita (/crm/dashboard)  · 10/12/2026
// Substitui o antigo "Painel de Vendas". Regras em app/lib/painel_comercial.ts;
// leitura em ./_lib/carregar.ts; telas em ./_componentes/.
// Documentação: documentacao/painel-executivo-comercial.md
// ═══════════════════════════════════════════════════════════════════════════
import { useEffect, useMemo, useState } from "react";
import { supabase } from "../../lib/supabase";
import { useEquipeFiltro } from "../../hooks/useEquipeFiltro";
import { usePermissao } from "../../hooks/usePermissao";
import { useTemPermissao } from "../../hooks/useTemPermissao";
import { carregarContexto, carregarJanela, carregarRankingPublico, excluirMeta, salvarMeta } from "./_lib/carregar";
import { montarEscopo, type EscopoPainel, type MeuRegistro } from "../../lib/escopo_painel";
import { Painel, type FontePainel } from "./_componentes/painel";

const FONTE: FontePainel = { carregarContexto, carregarJanela, salvarMeta, excluirMeta, carregarRankingPublico };

export default function PainelExecutivoComercial() {
  const { equipes, equipeId, setEquipeId, travado, carregandoPermissao } = useEquipeFiltro();
  const { isDono, isSuperAdmin, perfil, permissoes, loading } = usePermissao();
  const perm = useTemPermissao();
  const veTudo = isDono || isSuperAdmin || perfil === "Administrador";
  const [nomeUsuario, setNomeUsuario] = useState("");
  // registro do próprio usuário (escopo): undefined = carregando; null = não encontrado/erro (falha fechada)
  const [eu, setEu] = useState<{ email: string | null; registro: MeuRegistro } | undefined>(undefined);

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      const email = session?.user?.email ?? null;
      const cols = "email, nome, ativo, equipe_id, fila_id, equipes_acesso, filas_acesso";
      try {
        let reg: any = null;
        if (session?.user?.id) {
          const r = await supabase.from("usuarios").select(cols).eq("auth_user_id", session.user.id).maybeSingle();
          if (r.error) throw r.error;
          reg = r.data;
        }
        if (!reg && email) {
          const r = await supabase.from("usuarios").select(cols).ilike("email", email).maybeSingle();
          if (r.error) throw r.error;
          reg = r.data;
        }
        setEu({ email, registro: reg ?? null });
        if (email) setNomeUsuario(reg?.nome || email.split("@")[0]);
      } catch (e) {
        console.warn("[painel] perfil do usuário indisponível:", e);
        setEu({ email, registro: null });
      }
    });
  }, []);

  // Mesmo critério de "ver tudo" da tela de Vendas (admin/dono/super ou mapa vendas_todas).
  const escopo: EscopoPainel | undefined = useMemo(() => {
    if (loading || eu === undefined) return undefined;
    return montarEscopo({ adminOuDono: veTudo, mapa: permissoes as any, email: eu.email, registro: eu.registro });
  }, [loading, eu, veTudo, permissoes]);

  const acesso = useMemo(() => ({
    pdvs: equipes.map(e => ({ id: Number(e.id), nome: e.nome })),
    pdvSelecionado: equipeId,
    setPdv: setEquipeId,
    pdvTravado: travado,
    veTudo,
    adminLocal: isSuperAdmin || perm.superAdmin || perfil === "Administrador",
    carregandoAcesso: loading || carregandoPermissao || escopo === undefined,
    nomeUsuario,
    escopo,
  }), [equipes, equipeId, setEquipeId, travado, veTudo, isSuperAdmin, perm.superAdmin, perfil, loading, carregandoPermissao, nomeUsuario, escopo]);

  return (
    <Painel fonte={FONTE} acesso={acesso} />
  );
}
