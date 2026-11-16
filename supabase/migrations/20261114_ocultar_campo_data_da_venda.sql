-- Esconde o campo personalizado "Data da venda" (slug data_da_venda, criado em 12/06/2026).
-- Motivo: ficou duplicado. A partir do deploy de 14/11/2026 a data fixa do sistema (data_proposta)
-- passa a se chamar "Data da venda" e é preenchida sozinha com o dia do lançamento (hora = created_at).
-- Em 1.876 de 1.897 vendas as duas datas eram iguais; as 21 diferentes eram quase todas erro de digitação.
--
-- ⚠️ APLICAR JUNTO COM O DEPLOY (antes dele, o sistema publicado ficaria sem nenhuma "Data da venda" visível
--    com esse nome, e depois do deploy, sem este SQL, apareceriam DUAS colunas "Data da venda").
-- Nada é apagado: o que foi digitado continua em proposta.dados_customizados->'data_da_venda'.
-- Para desfazer: update public.proposta_campos_customizados set ativo = true where slug = 'data_da_venda';
update public.proposta_campos_customizados set ativo = false where slug = 'data_da_venda';
