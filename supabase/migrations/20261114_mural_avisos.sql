-- 14/11/2026 — Mural de avisos e campanhas (tela de Início do vendedor).
-- Quem publica: Supervisor, Gerente, Diretor e Administração Geral (controle na tela).
-- Quem vê: todos os logados; "equipe_id" vazio = todas as equipes.
begin;

create table if not exists public.avisos (
  id          bigint generated always as identity primary key,
  tipo        text not null default 'aviso' check (tipo in ('aviso', 'campanha')),
  titulo      text not null check (length(trim(titulo)) between 1 and 120),
  texto       text not null default '' check (length(texto) <= 2000),
  equipe_id   bigint null,                 -- null = todas as equipes
  fixado      boolean not null default false,
  inicio      date not null default current_date,
  fim         date null,                   -- null = sem data para sair
  ativo       boolean not null default true,
  criado_por  text null,                   -- e-mail de quem publicou
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists avisos_ativos_idx on public.avisos (ativo, inicio, fim);

alter table public.avisos enable row level security;

drop policy if exists avisos_select on public.avisos;
create policy avisos_select on public.avisos for select to authenticated using (true);

drop policy if exists avisos_escrita on public.avisos;
-- só gestores publicam, editam e tiram avisos (o vendedor só lê)
create policy avisos_escrita on public.avisos for all to authenticated
  using (
    lower(coalesce(auth.jwt() ->> 'email', '')) = 'admin@grupounita.net.br'
    or exists (
      select 1 from public.usuarios u join public.grupos_permissao g on g.id = u.grupo_id
      where u.auth_user_id = auth.uid()
        and g.nome in ('Supervisor', 'Gerente', 'Diretor', 'Administração Geral')
    )
  )
  with check (
    lower(coalesce(auth.jwt() ->> 'email', '')) = 'admin@grupounita.net.br'
    or exists (
      select 1 from public.usuarios u join public.grupos_permissao g on g.id = u.grupo_id
      where u.auth_user_id = auth.uid()
        and g.nome in ('Supervisor', 'Gerente', 'Diretor', 'Administração Geral')
    )
  );

commit;

-- conferência: deve voltar 0
select count(*) from public.avisos;
