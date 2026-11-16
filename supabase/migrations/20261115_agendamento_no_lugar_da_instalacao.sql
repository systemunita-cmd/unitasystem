-- 15/11/2026 — Vendas "AGUARDANDO…" com DATA DE INSTALAÇÃO preenchida (o pessoal confundia com o agendamento).
-- Simulado em 15/11: 18 vendas, todas "AGUARDANDO INSTALAÇÃO"; 16 delas sem data de agendamento.
--   • sem agendamento                    → a data de instalação vira o agendamento (gravado como a tela grava: meia-noite UTC)
--   • instalação DEPOIS do agendamento   → provável reagendamento: a data de instalação vira o novo agendamento (1 venda: #53778)
--   • instalação antes/igual ao agendamento → mantém o agendamento (2 vendas: #53811, #53802)
--   Em todas, a data de instalação fica vazia (ela volta sozinha quando o status virar "Instalada").
-- Não dispara gatilhos (não mexe em "última alteração", folha etc.).
begin;
set local session_replication_role = replica;

update proposta
set data_agendamento = case
      when data_agendamento is null
        or data_instalacao > (data_agendamento at time zone 'UTC')::date
      then data_instalacao::timestamp at time zone 'UTC'
      else data_agendamento
    end,
    data_instalacao = null
where upper(trim(status_venda)) like 'AGUARDANDO%'
  and data_instalacao is not null;

-- conferência: deve voltar 0
select count(*) as aguardando_com_data_instalacao
from proposta
where upper(trim(status_venda)) like 'AGUARDANDO%' and data_instalacao is not null;

commit;
