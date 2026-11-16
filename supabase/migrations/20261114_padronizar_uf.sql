-- 14/11/2026 — Padroniza a UF das vendas antigas (o campo Estado virou lista de siglas).
-- Afeta 7 vendas: "GOIAS"(2), "Go"(1), "GOAS"(1), "MATO GROSSO"(1), "MT" com espaço(2).
-- Estado vazio (78 vendas): preenche pela FAIXA DO CEP (cada UF tem a sua faixa nos Correios) — 12 vendas, todas GO
--   (simulado em 14/11: 13 vendas mudam no total, todas para GO).
--   Não preenche quando o CEP é de outro estado e a cidade é de Goiás (1 venda: CEP "15…" = SP + Aparecida de Goiânia).
--   + 1 venda sem CEP com cidade Aparecida de Goiânia → GO.
--   As outras 62 não têm CEP nem cidade: ficam vazias.
-- Não dispara gatilhos (não mexe em "última alteração", folha etc.).
begin;
set local session_replication_role = replica;

update proposta set estado = 'GO' where upper(trim(estado)) in ('GOIAS', 'GOIÁS', 'GOAS', 'GO') and estado <> 'GO';
update proposta set estado = 'MT' where upper(trim(estado)) in ('MATO GROSSO', 'MT') and estado <> 'MT';

-- Estado vazio: UF pela faixa do CEP
with base as (
  select id, upper(trim(coalesce(cidade, ''))) as cid, regexp_replace(coalesce(cep, ''), '\D', '', 'g') as c
  from proposta where trim(coalesce(estado, '')) = ''
), uf as (
  select id, cid, case
    when length(c) <> 8 then null
    when c::int between  1000000 and 19999999 then 'SP'
    when c::int between 20000000 and 28999999 then 'RJ'
    when c::int between 29000000 and 29999999 then 'ES'
    when c::int between 30000000 and 39999999 then 'MG'
    when c::int between 40000000 and 48999999 then 'BA'
    when c::int between 49000000 and 49999999 then 'SE'
    when c::int between 50000000 and 56999999 then 'PE'
    when c::int between 57000000 and 57999999 then 'AL'
    when c::int between 58000000 and 58999999 then 'PB'
    when c::int between 59000000 and 59999999 then 'RN'
    when c::int between 60000000 and 63999999 then 'CE'
    when c::int between 64000000 and 64999999 then 'PI'
    when c::int between 65000000 and 65999999 then 'MA'
    when c::int between 66000000 and 68899999 then 'PA'
    when c::int between 68900000 and 68999999 then 'AP'
    when c::int between 69300000 and 69399999 then 'RR'
    when c::int between 69900000 and 69999999 then 'AC'
    when c::int between 69000000 and 69899999 then 'AM'
    when c::int between 70000000 and 72799999 or c::int between 73000000 and 73699999 then 'DF'
    when c::int between 72800000 and 72999999 or c::int between 73700000 and 76799999 then 'GO'
    when c::int between 76800000 and 76999999 then 'RO'
    when c::int between 77000000 and 77999999 then 'TO'
    when c::int between 78000000 and 78899999 then 'MT'
    when c::int between 79000000 and 79999999 then 'MS'
    when c::int between 80000000 and 87999999 then 'PR'
    when c::int between 88000000 and 89999999 then 'SC'
    when c::int between 90000000 and 99999999 then 'RS'
  end as pelo_cep
  from base
), cidade_go as (
  select unnest(array['GOIANIA','APARECIDA DE GOIANIA','SENADOR CANEDO','TRINDADE','ANAPOLIS','GOIANIRA','HIDROLANDIA','NEROPOLIS']) as cid
)
update proposta p set estado = coalesce(u.pelo_cep, 'GO')
from uf u
where p.id = u.id
  and (
    (u.pelo_cep is not null and not (u.pelo_cep <> 'GO' and u.cid in (select cid from cidade_go)))   -- CEP válido e sem conflito com a cidade
    or (u.pelo_cep is null and u.cid in (select cid from cidade_go))                                     -- sem CEP, cidade de Goiás
  );

-- conferência: deve voltar só "(vazio)" = 65 (62 sem CEP/cidade + 2 com CEP "00000000" + 1 com CEP de SP em cidade de GO)
select coalesce(nullif(trim(estado), ''), '(vazio)') as estado, count(*)
from proposta
where upper(trim(coalesce(estado, ''))) not in ('AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO')
   or estado <> upper(trim(estado))
group by 1;

commit;
