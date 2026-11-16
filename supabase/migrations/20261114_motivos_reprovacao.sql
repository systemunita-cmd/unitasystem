-- ═══════════════════════════════════════════════════════════════════════
-- MOTIVOS DE REPROVAÇÃO DE VENDA (14/11/2026)
-- ═══════════════════════════════════════════════════════════════════════
-- Lista configurável em Configurações › Vendas. Na venda com status REPROVADA o motivo escolhido
-- é gravado como TEXTO em proposta.dados_customizados->>'motivo_reprovacao' — se o motivo for
-- renomeado ou inativado depois, as vendas antigas continuam com o texto da época.
-- Ninguém apaga motivo: só inativa (some da lista de escolha, continua nas vendas e nos filtros).
-- Leitura: qualquer usuário logado. Alteração: só Administração Geral (mesma regra do Financeiro).
-- Lista inicial montada a partir das observações das 159 vendas reprovadas (ordem = mais frequentes).
-- Para desfazer: 20261114_motivos_reprovacao_ROLLBACK.sql

begin;

create table if not exists public.venda_motivos_reprovacao (
  id bigserial primary key,
  nome text not null check (length(trim(nome)) between 2 and 60),
  ativo boolean not null default true,
  ordem integer not null default 0,
  criado_em timestamptz not null default now(),
  criado_por text default nullif(coalesce(auth.jwt() ->> 'email', ''), ''),
  atualizado_em timestamptz not null default now()
);
create unique index if not exists venda_motivos_reprovacao_nome_uk on public.venda_motivos_reprovacao (lower(trim(nome)));

alter table public.venda_motivos_reprovacao enable row level security;
revoke all on table public.venda_motivos_reprovacao from anon;
grant select, insert, update on table public.venda_motivos_reprovacao to authenticated;
grant usage on sequence public.venda_motivos_reprovacao_id_seq to authenticated;

drop policy if exists motivos_reprovacao_ler on public.venda_motivos_reprovacao;
create policy motivos_reprovacao_ler on public.venda_motivos_reprovacao
  for select to authenticated using (true);
drop policy if exists motivos_reprovacao_incluir on public.venda_motivos_reprovacao;
create policy motivos_reprovacao_incluir on public.venda_motivos_reprovacao
  for insert to authenticated with check (coalesce(public.usuario_pode_administrar_financeiro(), false));
drop policy if exists motivos_reprovacao_alterar on public.venda_motivos_reprovacao;
create policy motivos_reprovacao_alterar on public.venda_motivos_reprovacao
  for update to authenticated using (coalesce(public.usuario_pode_administrar_financeiro(), false))
  with check (coalesce(public.usuario_pode_administrar_financeiro(), false));
-- (sem política de DELETE: ninguém apaga pelo app)

create or replace function public.venda_motivos_reprovacao_atualizado()
returns trigger language plpgsql as $$
begin new.atualizado_em := now(); return new; end; $$;
drop trigger if exists venda_motivos_reprovacao_atualizado_trg on public.venda_motivos_reprovacao;
create trigger venda_motivos_reprovacao_atualizado_trg before update on public.venda_motivos_reprovacao
  for each row execute function public.venda_motivos_reprovacao_atualizado();

insert into public.venda_motivos_reprovacao (nome, ordem, criado_por) values
  ('Sem contato na auditoria',          10, 'carga_inicial'),
  ('CPF reprovado na análise',          20, 'carga_inicial'),
  ('Endereço sem viabilidade',          30, 'carga_inicial'),
  ('Cliente desistiu',                  40, 'carga_inicial'),
  ('E-mail não validou',                50, 'carga_inicial'),
  ('Venda gerada errada (CPF/CNPJ)',    60, 'carga_inicial'),
  ('Cadastro negado pela operadora',    70, 'carga_inicial'),
  ('Recompra no mesmo CPF',             80, 'carga_inicial'),
  ('Não aceitou a fidelidade',          90, 'carga_inicial'),
  -- 'Pendência na operadora' (ordem 100) foi criado na aplicação de 14/11 e INATIVADO pelo usuário no mesmo dia:
  -- é o mesmo que "CPF reprovado na análise". Não entra mais em carga nova.
  ('Recusou a biometria',              110, 'carga_inicial'),
  ('Erro no sistema da operadora',     120, 'carga_inicial'),
  ('Outro (explicar nas observações)', 999, 'carga_inicial')
on conflict do nothing;

commit;
