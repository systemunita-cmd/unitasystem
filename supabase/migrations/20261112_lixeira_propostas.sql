-- ═══════════════════════════════════════════════════════════════════════
-- LIXEIRA DE VENDAS (14/11/2026)
-- ═══════════════════════════════════════════════════════════════════════
-- Antes: "Excluir" apagava DE VEZ a venda e, em cascata, as faturas (faturas_status),
-- os chamados de suporte (suporte_chamados) e a inadimplência (fin_inadimplencia).
-- 42 exclusões nos 90 dias anteriores a 14/11/2026.
--
-- Agora:
--  • Um gatilho ANTES de apagar copia a venda e tudo o que está ligado a ela para
--    public.proposta_lixeira (com quem excluiu e quando). Vale para QUALQUER caminho de
--    exclusão (tela, API, outro sistema). A venda continua saindo de "proposta", então
--    não conta em comissão, cobrança, relatórios etc. enquanto estiver na lixeira.
--  • listar_lixeira_propostas(): lista para a tela (só Administração Geral).
--  • restaurar_proposta_lixeira(id): devolve a venda com o MESMO id, faturas, suporte e
--    inadimplência (só Administração Geral). NÃO dispara a automação de status
--    (mensagem ao cliente): a venda não mudou de status, só voltou.
--  • lixeira_propostas_ativa(): a tela usa para saber se a lixeira já existe no banco.
-- Não há limpeza automática: o que vai para a lixeira fica guardado até alguém restaurar.
-- Para desfazer: 20261112_lixeira_propostas_ROLLBACK.sql (a tabela e o que foi guardado ficam).
-- Tabelas ligadas a proposta conferidas em 14/11: só essas 3 têm chave estrangeira
-- (todas ON DELETE CASCADE). proposta_logs guarda o proposta_id sem chave e não é apagado.

begin;

create table if not exists public.proposta_lixeira (
  id bigserial primary key,
  proposta_id bigint not null,
  excluida_em timestamptz not null default now(),
  excluida_por text,                        -- e-mail de quem excluiu (null = sistema/service role)
  proposta jsonb not null,                  -- a venda completa
  faturas jsonb not null default '[]',      -- linhas de faturas_status
  suporte jsonb not null default '[]',      -- linhas de suporte_chamados
  inadimplencia jsonb not null default '[]',-- linhas de fin_inadimplencia
  restaurada_em timestamptz,
  restaurada_por text
);
alter table public.proposta_lixeira add column if not exists restaurada_por text;
create index if not exists proposta_lixeira_proposta_id_idx on public.proposta_lixeira (proposta_id);
create index if not exists proposta_lixeira_excluida_em_idx on public.proposta_lixeira (excluida_em desc);

-- Ninguém do app lê ou mexe direto na tabela: só pelas funções abaixo.
alter table public.proposta_lixeira enable row level security;
revoke all on table public.proposta_lixeira from anon, authenticated;
revoke all on sequence public.proposta_lixeira_id_seq from anon, authenticated;

-- ── 1. Guardar ao excluir ──────────────────────────────────────────────
create or replace function public.proposta_para_lixeira()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.proposta_lixeira (proposta_id, excluida_por, proposta, faturas, suporte, inadimplencia)
  values (
    old.id,
    nullif(coalesce(auth.jwt() ->> 'email', ''), ''),
    to_jsonb(old),
    coalesce((select jsonb_agg(to_jsonb(f)) from public.faturas_status f where f.proposta_id = old.id), '[]'::jsonb),
    coalesce((select jsonb_agg(to_jsonb(s)) from public.suporte_chamados s where s.proposta_id = old.id), '[]'::jsonb),
    coalesce((select jsonb_agg(to_jsonb(i)) from public.fin_inadimplencia i where i.proposta_id = old.id), '[]'::jsonb)
  );
  return old;   -- segue com a exclusão normalmente
end;
$$;

drop trigger if exists proposta_para_lixeira_trg on public.proposta;
create trigger proposta_para_lixeira_trg
  before delete on public.proposta
  for each row execute function public.proposta_para_lixeira();

-- ── 2. Quem pode ver/restaurar: Administração Geral (mesma regra do Financeiro) ──
create or replace function public.usuario_pode_gerenciar_lixeira()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.usuario_pode_administrar_financeiro(), false);
$$;

create or replace function public.lixeira_propostas_ativa()
returns boolean language sql stable as $$ select true; $$;

-- ── 3. Listar ──────────────────────────────────────────────────────────
create or replace function public.listar_lixeira_propostas()
returns table (
  id bigint, proposta_id bigint, excluida_em timestamptz, excluida_por text,
  restaurada_em timestamptz, restaurada_por text,
  nome text, cpf text, vendedor text, plano text, status_venda text,
  data_instalacao text, criada_em text,
  qtd_faturas int, qtd_suporte int, qtd_inadimplencia int, ja_existe boolean
)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.usuario_pode_gerenciar_lixeira() then
    raise exception 'Somente a Administração Geral pode ver a lixeira.' using errcode = '42501';
  end if;
  return query
  select l.id, l.proposta_id, l.excluida_em, l.excluida_por, l.restaurada_em, l.restaurada_por,
         l.proposta->>'nome', l.proposta->>'cpf', l.proposta->>'vendedor',
         coalesce(nullif(l.proposta->>'plano', ''), l.proposta->'dados_customizados'->>'plano_escolhido'),
         l.proposta->>'status_venda', l.proposta->>'data_instalacao', l.proposta->>'created_at',
         jsonb_array_length(l.faturas), jsonb_array_length(l.suporte), jsonb_array_length(l.inadimplencia),
         exists (select 1 from public.proposta p where p.id = l.proposta_id)
  from public.proposta_lixeira l
  order by l.excluida_em desc
  limit 1000;
end;
$$;

-- ── 4. Restaurar ───────────────────────────────────────────────────────
create or replace function public.restaurar_proposta_lixeira(p_lixeira_id bigint)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  l public.proposta_lixeira%rowtype;
begin
  if not public.usuario_pode_gerenciar_lixeira() then
    raise exception 'Somente a Administração Geral pode restaurar vendas.' using errcode = '42501';
  end if;
  select * into l from public.proposta_lixeira where id = p_lixeira_id for update;
  if not found then raise exception 'Item da lixeira não encontrado.'; end if;
  if l.restaurada_em is not null then raise exception 'Esta venda já foi restaurada.'; end if;
  if exists (select 1 from public.proposta where id = l.proposta_id) then
    raise exception 'Já existe uma venda com o número %. Nada foi alterado.', l.proposta_id;
  end if;

  -- Avisa o gatilho de automação para NÃO enfileirar mensagem/evento (vale só nesta transação).
  perform set_config('unita.restaurando_lixeira', 'on', true);

  insert into public.proposta
    select * from jsonb_populate_record(null::public.proposta, l.proposta);
  insert into public.faturas_status overriding system value
    select r.* from jsonb_populate_recordset(null::public.faturas_status, l.faturas) r;
  insert into public.suporte_chamados
    select r.* from jsonb_populate_recordset(null::public.suporte_chamados, l.suporte) r;
  insert into public.fin_inadimplencia
    select r.* from jsonb_populate_recordset(null::public.fin_inadimplencia, l.inadimplencia) r;

  perform set_config('unita.restaurando_lixeira', 'off', true);

  update public.proposta_lixeira
     set restaurada_em = now(), restaurada_por = nullif(coalesce(auth.jwt() ->> 'email', ''), '')
   where id = l.id;
  return l.proposta_id;
end;
$$;

revoke all on function public.listar_lixeira_propostas() from public, anon;
revoke all on function public.restaurar_proposta_lixeira(bigint) from public, anon;
grant execute on function public.listar_lixeira_propostas() to authenticated;
grant execute on function public.restaurar_proposta_lixeira(bigint) to authenticated;
grant execute on function public.usuario_pode_gerenciar_lixeira() to authenticated;
grant execute on function public.lixeira_propostas_ativa() to authenticated;

-- ── 5. Automação de status: não disparar durante a restauração ─────────
-- Igual à versão de 14/11/2026, só com a 1ª checagem nova.
create or replace function public.trg_automacao_status_proposta()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_status text := public.normalizar_status_automacao(new.status_venda);
  v_anterior text := case when tg_op = 'UPDATE' then public.normalizar_status_automacao(old.status_venda) else null end;
  v_telefone text := coalesce(nullif(new.telefone1, ''), nullif(new.telefone2, ''), nullif(new.telefone3, ''));
begin
  if coalesce(current_setting('unita.restaurando_lixeira', true), '') = 'on' then
    return new;   -- venda voltando da lixeira: não é mudança de status
  end if;
  if v_status = '' or (tg_op = 'UPDATE' and v_status is not distinct from v_anterior) then
    return new;
  end if;

  perform public.enfileirar_evento_automacao(
    'crm.venda.status_alterado',
    v_status,
    'proposta',
    new.id::text,
    format('crm.proposta:%s:%s:%s', new.id, txid_current(), v_status),
    v_telefone,
    jsonb_build_object(
      'proposta_id', new.id,
      'nome', coalesce(new.nome, ''),
      'telefone', coalesce(v_telefone, ''),
      'plano', coalesce(new.plano, ''),
      'valor_plano', coalesce(new.valor_plano, 0),
      'status_anterior', coalesce(v_anterior, ''),
      'status_novo', v_status,
      'data_instalacao', new.data_instalacao,
      'data_agendamento', new.data_agendamento,
      'periodo_instalacao', coalesce(new.periodo_instalacao, '')
    )
  );
  return new;
end;
$function$;

commit;
