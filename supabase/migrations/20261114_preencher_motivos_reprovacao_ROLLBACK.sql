-- DESFAZ o preenchimento automático dos motivos de reprovação.
-- Só tira o motivo das vendas em que ele AINDA é o que foi preenchido automaticamente
-- (se alguém trocou o motivo na tela depois, a escolha dessa pessoa é mantida).
begin;
set local session_replication_role = replica;
update public.proposta p
   set dados_customizados = p.dados_customizados - 'motivo_reprovacao'
  from public.proposta_logs l
 where l.acao = 'motivo_automatico' and l.proposta_id = p.id
   and p.dados_customizados->>'motivo_reprovacao' = l.detalhes->0->>'para';
delete from public.proposta_logs where acao = 'motivo_automatico';
commit;
