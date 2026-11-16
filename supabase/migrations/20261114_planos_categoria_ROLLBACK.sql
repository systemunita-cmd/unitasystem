-- DESFAZ a categoria dos planos: remove as funções. A tabela plano_categorias NÃO é apagada
-- (preserva as classificações já feitas). Nada mais no sistema depende dela nesta etapa.
begin;
drop function if exists public.salvar_plano_categoria(text, text);
drop function if exists public.categoria_plano_em(text, timestamptz);
commit;
