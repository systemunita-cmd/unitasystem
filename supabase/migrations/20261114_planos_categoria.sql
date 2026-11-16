-- CATEGORIA DOS PLANOS (Fibra / Combo = fibra + pós-pago) — com vigência própria
-- Uso: separar Fibra e Combo em relatórios/filtros e, depois, filtrar os planos na proposta.
-- Separado de plano_vigencias de propósito: NÃO mexe em comissão nem em preço.
-- Regras:
--  • 1ª classificação de um plano vale para TODAS as vendas existentes dele (vigente desde 1900);
--  • depois disso, mudança de categoria vale só A PARTIR DE AGORA (vendas antigas mantêm a anterior);
--  • histórico somente acréscimo (UPDATE/DELETE bloqueados); só admin grava.
-- Para desfazer: 20261114_planos_categoria_ROLLBACK.sql

begin;

create table if not exists public.plano_categorias (
  id bigserial primary key,
  plano text not null,
  plano_chave text not null,                 -- public.normalizar_plano_comissao(plano)
  categoria text not null check (categoria in ('fibra', 'combo')),
  vigente_desde timestamptz not null default now(),
  criado_por text,
  criado_em timestamptz not null default now(),
  origem text not null default 'manual'      -- 'classificacao_inicial' | 'manual'
);
create index if not exists plano_categorias_chave_desde_idx on public.plano_categorias (plano_chave, vigente_desde desc, id desc);

alter table public.plano_categorias enable row level security;
revoke all on table public.plano_categorias from anon;
revoke insert, update, delete, truncate on table public.plano_categorias from authenticated;
grant select on table public.plano_categorias to authenticated;
revoke all on sequence public.plano_categorias_id_seq from anon, authenticated;
drop policy if exists plano_categorias_leitura on public.plano_categorias;
create policy plano_categorias_leitura on public.plano_categorias for select to authenticated using (true);

-- mesmo bloqueio do histórico de valores (função já existe desde 20261113_planos_vigencia.sql)
drop trigger if exists plano_categorias_somente_acrescimo_trg on public.plano_categorias;
create trigger plano_categorias_somente_acrescimo_trg
  before update or delete on public.plano_categorias
  for each row execute function public.plano_vigencias_somente_acrescimo();

-- categoria vigente de um plano num instante (null = ainda não classificado)
create or replace function public.categoria_plano_em(p_plano text, p_momento timestamptz)
returns text language sql stable set search_path = public as $$
  select c.categoria from public.plano_categorias c
  where c.plano_chave = public.normalizar_plano_comissao(p_plano)
    and c.vigente_desde <= coalesce(p_momento, now())
  order by c.vigente_desde desc, c.id desc
  limit 1;
$$;

-- classificar / reclassificar. Só admin.
create or replace function public.salvar_plano_categoria(p_plano text, p_categoria text)
returns public.plano_categorias language plpgsql security definer set search_path = public as $$
declare
  v_plano text := trim(coalesce(p_plano, ''));
  v_categoria text := lower(trim(coalesce(p_categoria, '')));
  v_chave text;
  v_atual text;
  v_ja_classificado boolean;
  v_email text;
  v_res public.plano_categorias;
begin
  if not coalesce(public.usuario_pode_administrar_financeiro(), false) then
    raise exception 'Somente administradores podem alterar a categoria dos planos.' using errcode = '42501';
  end if;
  if v_plano = '' then raise exception 'Informe o plano.'; end if;
  if v_categoria not in ('fibra', 'combo') then raise exception 'Categoria inválida. Use fibra ou combo.'; end if;
  v_chave := public.normalizar_plano_comissao(v_plano);
  select exists(select 1 from public.plano_categorias where plano_chave = v_chave) into v_ja_classificado;
  v_atual := public.categoria_plano_em(v_plano, now());
  if v_atual = v_categoria then raise exception 'O plano já está nessa categoria.'; end if;
  select lower(email) into v_email from public.usuarios where auth_user_id = auth.uid() limit 1;
  insert into public.plano_categorias (plano, plano_chave, categoria, vigente_desde, criado_por, origem)
  values (
    v_plano, v_chave, v_categoria,
    case when v_ja_classificado then now() else timestamptz '1900-01-01 00:00:00+00' end,  -- 1ª vez: todas as vendas
    coalesce(v_email, lower(coalesce(auth.jwt()->>'email', ''))),
    case when v_ja_classificado then 'manual' else 'classificacao_inicial' end
  )
  returning * into v_res;
  return v_res;
end;
$$;
revoke all on function public.salvar_plano_categoria(text, text) from anon;
grant execute on function public.salvar_plano_categoria(text, text) to authenticated;

commit;
