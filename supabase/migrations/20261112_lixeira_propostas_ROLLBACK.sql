-- DESFAZ a lixeira de vendas (volta a apagar de vez).
-- ATENÇÃO: a tabela proposta_lixeira NÃO é apagada aqui, para não perder o que já foi guardado.
begin;
drop trigger if exists proposta_para_lixeira_trg on public.proposta;
drop function if exists public.proposta_para_lixeira();
drop function if exists public.restaurar_proposta_lixeira(bigint);
drop function if exists public.listar_lixeira_propostas();
drop function if exists public.lixeira_propostas_ativa();
drop function if exists public.usuario_pode_gerenciar_lixeira();

-- Automação de status: volta exatamente à versão anterior (sem a checagem da restauração).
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
