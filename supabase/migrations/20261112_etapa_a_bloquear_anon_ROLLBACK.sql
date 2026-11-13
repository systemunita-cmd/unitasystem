-- DESFAZ a etapa A (volta exatamente ao estado de 12/11/2026, antes da mudanca).
-- So usar se o CRM quebrar depois da etapa A.

begin;

alter table public.faturas_status                  disable row level security;
alter table public.grupo_permissoes                disable row level security;
alter table public.mensagens                       disable row level security;
alter table public.permissoes                      disable row level security;
alter table public.proposta                        disable row level security;
alter table public.proposta_backup_20260611        disable row level security;
alter table public.proposta_backup_import_20260611 disable row level security;
alter table public.proposta_logs                   disable row level security;
alter table public.ranking_publico                 disable row level security;
alter table public.rh_regras_calculo               disable row level security;
alter table public.suporte_chamados                disable row level security;

do $$
declare t text;
begin
  foreach t in array array[
    'faturas_status','grupo_permissoes','mensagens','permissoes',
    'proposta_logs','ranking_publico','rh_regras_calculo','suporte_chamados'
  ] loop
    execute format('drop policy if exists etapa_a_autenticado on public.%I', t);
  end loop;
end $$;

-- Permissoes originais do anon
grant all on table
  public.faturas_status, public.grupo_permissoes, public.mensagens, public.permissoes,
  public.proposta, public.proposta_backup_20260611, public.proposta_backup_import_20260611,
  public.proposta_logs, public.ranking_publico, public.suporte_chamados
to anon;
grant select, references, trigger, truncate on table public.rh_regras_calculo to anon;

commit;
