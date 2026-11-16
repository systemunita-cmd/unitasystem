-- PLANOS COM VIGÊNCIA (comissão, preço DACC e preço boleto) — etapa 1 de 4 (banco)
-- Antes: um único valor de comissão por plano (fin_comissao_planos), sem data. Trocar o valor
-- recalculava a comissão de TODOS os meses não fechados com o valor novo.
-- Agora: cada alteração é um registro novo em plano_vigencias, com o instante em que passa a
-- valer. Registros nunca são alterados nem apagados. Cada venda usa o valor que valia no
-- INSTANTE EM QUE FOI LANÇADA (proposta.created_at).
-- Carga inicial: 1 registro por plano, com o MESMO valor que a regra antiga escolhia
-- (ativo desc, updated_at desc), valendo "desde sempre" (1900-01-01) → nenhuma comissão muda.
-- Prova antes de aplicar: 6.218 vendas instaladas, 0 diferenças (13/11/2026).
-- Para desfazer: 20261113_planos_vigencia_ROLLBACK.sql

begin;

-- 1) Histórico de vigências (somente acréscimo)
create table if not exists public.plano_vigencias (
  id bigserial primary key,
  plano text not null,                       -- nome como foi cadastrado
  plano_chave text not null,                 -- public.normalizar_plano_comissao(plano)
  comissao numeric(12,2) not null default 0 check (comissao >= 0),
  preco_dacc numeric(12,2) check (preco_dacc is null or preco_dacc >= 0),     -- Débito Automático
  preco_boleto numeric(12,2) check (preco_boleto is null or preco_boleto >= 0), -- Boleto / Boleto Bancário
  vigente_desde timestamptz not null default now(),
  criado_por text,
  criado_em timestamptz not null default now(),
  origem text not null default 'manual'      -- 'manual' | 'carga_inicial'
);
create index if not exists plano_vigencias_chave_desde_idx on public.plano_vigencias (plano_chave, vigente_desde desc, id desc);

alter table public.plano_vigencias enable row level security;
revoke all on table public.plano_vigencias from anon;
revoke insert, update, delete, truncate on table public.plano_vigencias from authenticated;
grant select on table public.plano_vigencias to authenticated;
revoke all on sequence public.plano_vigencias_id_seq from anon, authenticated;
drop policy if exists plano_vigencias_leitura on public.plano_vigencias;
create policy plano_vigencias_leitura on public.plano_vigencias for select to authenticated using (true);

-- Histórico não se altera nem se apaga (vale para qualquer usuário, inclusive service role).
create or replace function public.plano_vigencias_somente_acrescimo()
returns trigger language plpgsql as $$
begin
  raise exception 'O histórico de planos não pode ser alterado nem apagado. Lance um novo valor a partir de agora.';
end;
$$;
drop trigger if exists plano_vigencias_somente_acrescimo_trg on public.plano_vigencias;
create trigger plano_vigencias_somente_acrescimo_trg
  before update or delete on public.plano_vigencias
  for each row execute function public.plano_vigencias_somente_acrescimo();

-- 2) Carga inicial (só se ainda não houver carga)
insert into public.plano_vigencias (plano, plano_chave, comissao, preco_dacc, preco_boleto, vigente_desde, criado_por, origem)
select s.plano, s.chave, coalesce(s.valor_comissao, 0), null, null, timestamptz '1900-01-01 00:00:00+00', 'carga_inicial', 'carga_inicial'
from (
  select distinct on (public.normalizar_plano_comissao(plano))
    plano, public.normalizar_plano_comissao(plano) chave, valor_comissao
  from public.fin_comissao_planos
  order by public.normalizar_plano_comissao(plano), ativo desc, updated_at desc
) s
where not exists (select 1 from public.plano_vigencias where origem = 'carga_inicial');

-- 3) Valor vigente de um plano num instante
create or replace function public.vigencia_plano_em(p_plano text, p_momento timestamptz)
returns public.plano_vigencias language sql stable set search_path = public as $$
  select v.* from public.plano_vigencias v
  where v.plano_chave = public.normalizar_plano_comissao(p_plano)
    and v.vigente_desde <= coalesce(p_momento, now())
  order by v.vigente_desde desc, v.id desc
  limit 1;
$$;

-- 4) Lançar novo valor (a partir de AGORA). Só Administração Geral / admin.
create or replace function public.salvar_plano_vigencia(
  p_plano text, p_comissao numeric, p_preco_dacc numeric default null, p_preco_boleto numeric default null)
returns public.plano_vigencias language plpgsql security definer set search_path = public as $$
declare
  v_plano text := trim(coalesce(p_plano, ''));
  v_email text;
  v_res public.plano_vigencias;
begin
  if not coalesce(public.usuario_pode_administrar_financeiro(), false) then
    raise exception 'Somente administradores podem alterar comissão e preço dos planos.' using errcode = '42501';
  end if;
  if v_plano = '' then raise exception 'Informe o plano.'; end if;
  if coalesce(p_comissao, 0) < 0 or coalesce(p_preco_dacc, 0) < 0 or coalesce(p_preco_boleto, 0) < 0 then
    raise exception 'Valores não podem ser negativos.';
  end if;
  select lower(email) into v_email from public.usuarios where auth_user_id = auth.uid() limit 1;
  insert into public.plano_vigencias (plano, plano_chave, comissao, preco_dacc, preco_boleto, vigente_desde, criado_por, origem)
  values (v_plano, public.normalizar_plano_comissao(v_plano), coalesce(p_comissao, 0), p_preco_dacc, p_preco_boleto,
          now(), coalesce(v_email, lower(coalesce(auth.jwt()->>'email', ''))), 'manual')
  returning * into v_res;
  return v_res;
end;
$$;
revoke all on function public.salvar_plano_vigencia(text, numeric, numeric, numeric) from anon;
grant execute on function public.salvar_plano_vigencia(text, numeric, numeric, numeric) to authenticated;

-- 5) Comissão: ÚNICA mudança na função = de onde vem o valor do plano (bloco "cp").
--    Antes: fin_comissao_planos (valor atual, sem data). Agora: plano_vigencias no instante
--    em que a venda foi lançada (p.created_at). O resto da função é idêntico ao que estava ativo.
create or replace function public.recalcular_comissoes(p_competencia text)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_total integer := 0;
begin
  with vendas as (
    select
      f.id funcionario_id,
      count(*) quantidade,
      sum(
        coalesce(
          case
            when coalesce(r.valores_por_plano, '{}'::jsonb)
              ? public.normalizar_plano_comissao(public.plano_venda_resolvido(p.plano, p.dados_customizados))
              and (r.valores_por_plano->>public.normalizar_plano_comissao(public.plano_venda_resolvido(p.plano, p.dados_customizados))) ~ '^[0-9]+([.,][0-9]+)?$'
            then replace(r.valores_por_plano->>public.normalizar_plano_comissao(public.plano_venda_resolvido(p.plano, p.dados_customizados)), ',', '.')::numeric
          end,
          cp.valor_comissao,
          0
        )
      ) valor_por_plano,
      r.modo, r.valor_por_venda, r.valor_unico, r.faixas, r.valores_por_plano,
      jsonb_agg(
        jsonb_build_object(
          'proposta_id', p.id,
          'cliente', p.nome,
          'instalacao', p.data_instalacao,
          'plano', public.plano_venda_resolvido(p.plano, p.dados_customizados),
          'valor_plano_comissao',
          coalesce(
            case
              when coalesce(r.valores_por_plano, '{}'::jsonb)
                ? public.normalizar_plano_comissao(public.plano_venda_resolvido(p.plano, p.dados_customizados))
                and (r.valores_por_plano->>public.normalizar_plano_comissao(public.plano_venda_resolvido(p.plano, p.dados_customizados))) ~ '^[0-9]+([.,][0-9]+)?$'
              then replace(r.valores_por_plano->>public.normalizar_plano_comissao(public.plano_venda_resolvido(p.plano, p.dados_customizados)), ',', '.')::numeric
            end,
            cp.valor_comissao,
            0
          ),
          'valor_individual',
          coalesce(r.valores_por_plano, '{}'::jsonb)
            ? public.normalizar_plano_comissao(public.plano_venda_resolvido(p.plano, p.dados_customizados)),
          'plano_configurado', cp.id is not null,
          'vigencia_id', cp.id,
          'vigencia_desde', cp.vigente_desde
        )
        order by p.data_instalacao, p.id
      ) detalhes
    from public.funcionarios f
    join public.proposta p on (
      lower(trim(coalesce(p.vendedor, ''))) in (
        lower(trim(coalesce(f.nome, ''))), lower(trim(coalesce(f.email, ''))), lower(trim(coalesce(f.user_email, '')))
      )
      or (
        lower(trim(coalesce(f.email, ''))) = 'emerson@grupounita.net.br'
        and lower(trim(coalesce(p.vendedor, ''))) in ('emerson', 'emerson parceiro')
      )
    )
    left join lateral (
      -- valor vigente NO INSTANTE EM QUE A VENDA FOI LANÇADA
      select vg.id, vg.comissao valor_comissao, vg.vigente_desde
      from public.plano_vigencias vg
      where vg.plano_chave = public.normalizar_plano_comissao(public.plano_venda_resolvido(p.plano, p.dados_customizados))
        and vg.vigente_desde <= p.created_at
      order by vg.vigente_desde desc, vg.id desc
      limit 1
    ) cp on true
    left join lateral (
      select regra.*
      from public.fin_comissao_regras regra
      where regra.competencia = p_competencia
        and (
          lower(trim(regra.vendedor)) in (
            lower(trim(coalesce(f.nome, ''))), lower(trim(coalesce(f.email, ''))), lower(trim(coalesce(f.user_email, '')))
          )
          or (
            lower(trim(coalesce(f.email, ''))) = 'emerson@grupounita.net.br'
            and lower(trim(coalesce(regra.vendedor, ''))) in ('emerson', 'emerson parceiro')
          )
        )
      limit 1
    ) r on true
    where upper(trim(coalesce(p.status_venda, ''))) in ('INSTALADA', 'BACKLOG')
      and to_char(p.data_instalacao::date, 'YYYY-MM') = p_competencia
    group by f.id, r.modo, r.valor_por_venda, r.valor_unico, r.faixas, r.valores_por_plano
  )
  update public.folha_itens fi
  set
    comissao = case
      when v.quantidade < 20 then 0
      else case coalesce(v.modo, 'por_plano')
        when 'por_plano' then v.valor_por_plano
        when 'por_venda' then v.quantidade * coalesce(v.valor_por_venda, 0)
        when 'valor_unico' then coalesce(v.valor_unico, 0)
        when 'faixas' then v.quantidade * coalesce((
          select (fx->>'valor')::numeric
          from jsonb_array_elements(coalesce(v.faixas, '[]'::jsonb)) fx
          where v.quantidade >= coalesce((fx->>'de')::integer, 0)
            and (nullif(fx->>'ate', '') is null or v.quantidade <= (fx->>'ate')::integer)
          order by coalesce((fx->>'de')::integer, 0) desc
          limit 1
        ), 0)
        else v.valor_por_plano
      end
    end,
    comissao_detalhes = jsonb_build_object(
      'quantidade', v.quantidade,
      'meta', 20,
      'liberada', v.quantidade >= 20,
      'modo', coalesce(v.modo, 'por_plano'),
      'valor_por_plano', v.valor_por_plano,
      'valores_por_plano', coalesce(v.valores_por_plano, '{}'::jsonb),
      'valor_por_venda', coalesce(v.valor_por_venda, 0),
      'valor_unico', coalesce(v.valor_unico, 0),
      'faixas', coalesce(v.faixas, '[]'::jsonb),
      'vendas', v.detalhes
    ),
    updated_at = now()
  from vendas v
  where fi.funcionario_id = v.funcionario_id
    and fi.competencia = p_competencia
    and fi.status <> 'pago';

  get diagnostics v_total = row_count;
  return v_total;
end;
$$;

commit;
