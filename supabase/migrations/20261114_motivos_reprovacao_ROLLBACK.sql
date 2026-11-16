-- DESFAZ os motivos de reprovação. O que já foi gravado nas vendas (dados_customizados->>'motivo_reprovacao')
-- NÃO é apagado. Rode só se tiver certeza: a lista configurada é perdida.
begin;
drop table if exists public.venda_motivos_reprovacao;
drop function if exists public.venda_motivos_reprovacao_atualizado();
commit;
