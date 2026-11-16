-- ═══════════════════════════════════════════════════════════════════════
-- PREENCHE o motivo da reprovação das vendas REPROVADAS antigas (14/11/2026)
-- ═══════════════════════════════════════════════════════════════════════
-- 69 vendas, classificadas a partir do texto das observações e revisadas uma a uma.
-- As outras 90 reprovadas ficam SEM motivo (observação vazia ou que não diz o motivo).
--   Cadastro negado pela operadora: 5
--   Cliente desistiu: 7
--   CPF reprovado na análise: 11
--   E-mail não validou: 7
--   Endereço sem viabilidade: 8
--   Erro no sistema da operadora: 2
--   Não aceitou a fidelidade: 2
--   Recompra no mesmo CPF: 2
--   Recusou a biometria: 1
--   Sem contato na auditoria: 20
--   Venda gerada errada (CPF/CNPJ): 4
--
-- Só acrescenta a chave dados_customizados.motivo_reprovacao — não muda status, valor, datas nem nada mais.
-- Só grava se a venda AINDA está REPROVADA e ainda NÃO tem motivo (não sobrescreve escolha feita na tela).
-- Os gatilhos da tabela proposta ficam desligados SÓ nesta transação (session_replication_role = replica):
--   sem isso, cada venda recalcularia a folha do mês, mudaria a "Última alteração" para hoje e
--   poderia preencher equipe/PDV — nada disso faz sentido para acrescentar o motivo.
-- Cada venda ganha uma linha no histórico (proposta_logs, ação "motivo_automatico").
-- Para desfazer: 20261114_preencher_motivos_reprovacao_ROLLBACK.sql

begin;
set local session_replication_role = replica;

create temporary table _motivos (id bigint primary key, motivo text not null) on commit drop;
insert into _motivos (id, motivo) values
  (51856, 'Cadastro negado pela operadora'),
  (53115, 'Cadastro negado pela operadora'),
  (53253, 'Cadastro negado pela operadora'),
  (53437, 'Cadastro negado pela operadora'),
  (53762, 'Cadastro negado pela operadora'),
  (51689, 'Cliente desistiu'),
  (51724, 'Cliente desistiu'),
  (51746, 'Cliente desistiu'),
  (51875, 'Cliente desistiu'),
  (51918, 'Cliente desistiu'),
  (53146, 'Cliente desistiu'),
  (53688, 'Cliente desistiu'),
  (51584, 'CPF reprovado na análise'),
  (51756, 'CPF reprovado na análise'),
  (51791, 'CPF reprovado na análise'),
  (53292, 'CPF reprovado na análise'),
  (53329, 'CPF reprovado na análise'),
  (53336, 'CPF reprovado na análise'),
  (53554, 'CPF reprovado na análise'),
  (53644, 'CPF reprovado na análise'),
  (53661, 'CPF reprovado na análise'),
  (53694, 'CPF reprovado na análise'),
  (53791, 'CPF reprovado na análise'),
  (52019, 'E-mail não validou'),
  (53000, 'E-mail não validou'),
  (53081, 'E-mail não validou'),
  (53172, 'E-mail não validou'),
  (53210, 'E-mail não validou'),
  (53252, 'E-mail não validou'),
  (53369, 'E-mail não validou'),
  (51686, 'Endereço sem viabilidade'),
  (51750, 'Endereço sem viabilidade'),
  (52028, 'Endereço sem viabilidade'),
  (52281, 'Endereço sem viabilidade'),
  (53365, 'Endereço sem viabilidade'),
  (53589, 'Endereço sem viabilidade'),
  (53590, 'Endereço sem viabilidade'),
  (53633, 'Endereço sem viabilidade'),
  (51437, 'Erro no sistema da operadora'),
  (53600, 'Erro no sistema da operadora'),
  (53127, 'Não aceitou a fidelidade'),
  (53570, 'Não aceitou a fidelidade'),
  (52288, 'Recompra no mesmo CPF'),
  (53702, 'Recompra no mesmo CPF'),
  (53254, 'Recusou a biometria'),
  (51790, 'Sem contato na auditoria'),
  (51815, 'Sem contato na auditoria'),
  (51818, 'Sem contato na auditoria'),
  (51821, 'Sem contato na auditoria'),
  (51823, 'Sem contato na auditoria'),
  (51831, 'Sem contato na auditoria'),
  (51917, 'Sem contato na auditoria'),
  (52075, 'Sem contato na auditoria'),
  (52077, 'Sem contato na auditoria'),
  (52662, 'Sem contato na auditoria'),
  (52746, 'Sem contato na auditoria'),
  (52756, 'Sem contato na auditoria'),
  (53206, 'Sem contato na auditoria'),
  (53227, 'Sem contato na auditoria'),
  (53232, 'Sem contato na auditoria'),
  (53236, 'Sem contato na auditoria'),
  (53261, 'Sem contato na auditoria'),
  (53289, 'Sem contato na auditoria'),
  (53418, 'Sem contato na auditoria'),
  (53499, 'Sem contato na auditoria'),
  (51432, 'Venda gerada errada (CPF/CNPJ)'),
  (51866, 'Venda gerada errada (CPF/CNPJ)'),
  (52065, 'Venda gerada errada (CPF/CNPJ)'),
  (52071, 'Venda gerada errada (CPF/CNPJ)');

with alteradas as (
  update public.proposta p
     set dados_customizados = coalesce(p.dados_customizados, '{}'::jsonb) || jsonb_build_object('motivo_reprovacao', m.motivo)
    from _motivos m
   where p.id = m.id
     and upper(trim(p.status_venda)) = 'REPROVADA'
     and not (coalesce(p.dados_customizados, '{}'::jsonb) ? 'motivo_reprovacao')
  returning p.id, m.motivo
)
insert into public.proposta_logs (proposta_id, usuario, acao, detalhes)
select id, 'sistema (classificação pelas observações)', 'motivo_automatico',
       jsonb_build_array(jsonb_build_object('campo', 'motivo_reprovacao', 'de', null, 'para', motivo))
  from alteradas;

-- conferência: deve mostrar 69 (ou menos, se alguma venda mudou de status/ganhou motivo antes)
select count(*) as vendas_com_motivo_automatico from public.proposta_logs where acao = 'motivo_automatico';
commit;
