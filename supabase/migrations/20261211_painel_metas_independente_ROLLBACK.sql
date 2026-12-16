-- Desfaz 20261211_painel_metas_independente.sql.
-- Remove SOMENTE os objetos criados por ela. Antes de remover, COPIA metas, histórico e editores
-- para o schema backup_rollback (fora da API do app), com carimbo de data/hora — nada se perde.
-- Restaurar depois: reaplicar a migration e inserir de volta a partir dessas cópias.
-- Não usar se a migration completa do painel (20261210) já tiver sido aplicada por cima:
-- nesse caso use o rollback dela (que também remove as metas) — exporte antes.
begin;
set local lock_timeout = '5s';

create schema if not exists backup_rollback;
revoke all on schema backup_rollback from public, anon, authenticated;

do $$
declare v_sufixo text := to_char(clock_timestamp() at time zone 'America/Sao_Paulo', 'YYYYMMDD_HH24MISS_MS');
begin
  if to_regclass('public.comercial_metas') is not null then
    execute format('create table backup_rollback.%I as table public.comercial_metas', 'comercial_metas_' || v_sufixo);
  end if;
  if to_regclass('public.comercial_metas_historico') is not null then
    execute format('create table backup_rollback.%I as table public.comercial_metas_historico', 'comercial_metas_historico_' || v_sufixo);
  end if;
  if to_regclass('public.comercial_metas_editores') is not null then
    execute format('create table backup_rollback.%I as table public.comercial_metas_editores', 'comercial_metas_editores_' || v_sufixo);
  end if;
end $$;

drop function if exists public.salvar_meta_comercial(date, bigint, bigint, text, integer, smallint[], date[]);
drop function if exists public.excluir_meta_comercial(bigint);
drop table if exists public.comercial_metas_historico;   -- a policy dele usa comercial_pode_editar_metas()
drop trigger if exists comercial_metas_historico_trg on public.comercial_metas;
drop table if exists public.comercial_metas;
drop function if exists public.comercial_metas_registrar_historico();
drop function if exists public.comercial_pode_editar_metas();
drop table if exists public.comercial_metas_editores;
commit;
