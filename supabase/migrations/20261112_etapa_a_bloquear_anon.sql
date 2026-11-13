-- ETAPA A: bloquear o acesso sem login (chave anon) as tabelas que estavam com RLS desligado.
-- Para usuario logado o comportamento NAO muda (policy provisoria "authenticated = true").
-- As policies reais por permissao/escopo entram na etapa C.
-- O UnitaZAP usa a service role e nao e afetado. Triggers dessas tabelas sao security definer.
-- Para desfazer: 20261112_etapa_a_bloquear_anon_ROLLBACK.sql

begin;

-- 1) Retira todas as permissoes da chave publica (anon).
--    Necessario tambem em "proposta": a policy proposta_insert (role public) usa escopo_de(),
--    que devolve 'own' para quem nao esta logado, entao o anon ainda conseguiria inserir vendas.
revoke all on table
  public.faturas_status, public.grupo_permissoes, public.mensagens, public.permissoes,
  public.proposta, public.proposta_backup_20260611, public.proposta_backup_import_20260611,
  public.proposta_logs, public.ranking_publico, public.rh_regras_calculo, public.suporte_chamados
from anon;

-- 2) Policy provisoria para usuario logado nas tabelas que ainda nao tem policy.
--    "proposta" ja tem auth_select/auth_insert/auth_update/auth_delete (true) para authenticated.
--    As tabelas proposta_backup_* ficam sem policy: so a service role acessa (o CRM nao usa).
do $$
declare t text;
begin
  foreach t in array array[
    'faturas_status','grupo_permissoes','mensagens','permissoes',
    'proposta_logs','ranking_publico','rh_regras_calculo','suporte_chamados'
  ] loop
    execute format(
      'create policy etapa_a_autenticado on public.%I for all to authenticated using (true) with check (true)', t);
  end loop;
end $$;

-- 3) Liga o RLS.
alter table public.faturas_status                  enable row level security;
alter table public.grupo_permissoes                enable row level security;
alter table public.mensagens                       enable row level security;
alter table public.permissoes                      enable row level security;
alter table public.proposta                        enable row level security;
alter table public.proposta_backup_20260611        enable row level security;
alter table public.proposta_backup_import_20260611 enable row level security;
alter table public.proposta_logs                   enable row level security;
alter table public.ranking_publico                 enable row level security;
alter table public.rh_regras_calculo               enable row level security;
alter table public.suporte_chamados                enable row level security;

commit;
