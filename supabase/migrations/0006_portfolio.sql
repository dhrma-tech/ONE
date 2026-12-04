-- Portfolio tables (dhrma-tech/DHARMA) in ONE's project, schema "portfolio" (Phase 19, 2026-12-04).
-- Same shape as the portfolio's own 20261015000000_init.sql, moved out of "public".
-- Access: the Postgres role portfolio_server (login via the Supabase pooler) has rights on this schema
-- ONLY. It cannot read ONE's tables. The schema is not exposed through the Data API (PostgREST).
-- Safe to re-run. The password is set by hand (docs/PORTFOLIO-DB.md), never in a migration.

create extension if not exists vector with schema extensions;
create schema if not exists portfolio;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'portfolio_server') then
    create role portfolio_server nologin noinherit;
  end if;
end $$;

-- contact form
create table if not exists portfolio.contact_messages (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 100),
  email text not null check (char_length(email) <= 200),
  message text not null check (char_length(message) between 10 and 4000),
  source text,                -- 'contact-form' | 'ask-dharma-handoff'
  ip_hash text,               -- sha256(ip + salt), never the raw IP
  created_at timestamptz not null default now()
);

-- view counter
create table if not exists portfolio.page_views (
  slug text primary key,
  views bigint not null default 0,
  updated_at timestamptz not null default now()
);

create or replace function portfolio.increment_view(p_slug text)
returns bigint
language sql
set search_path = portfolio
as $$
  insert into portfolio.page_views (slug, views) values (p_slug, 1)
  on conflict (slug) do update set views = page_views.views + 1, updated_at = now()
  returning views;
$$;

-- Ask Dharma knowledge base (vectors only; the portfolio does the embedding, ONE never calls an LLM)
create table if not exists portfolio.knowledge_chunks (
  id uuid primary key default gen_random_uuid(),
  source text not null,
  title text not null,
  content text not null,
  embedding extensions.vector(768) not null,
  updated_at timestamptz not null default now()
);
create index if not exists knowledge_chunks_source_idx on portfolio.knowledge_chunks (source);

create table if not exists portfolio.ai_queries (
  id uuid primary key default gen_random_uuid(),
  question text not null,
  answered boolean,
  ip_hash text,
  created_at timestamptz not null default now()
);

create or replace function portfolio.match_chunks(query_embedding extensions.vector(768), match_count int default 5)
returns table (id uuid, source text, title text, content text, similarity float)
language sql
stable
set search_path = portfolio, extensions
as $$
  select id, source, title, content, 1 - (embedding <=> query_embedding) as similarity
  from portfolio.knowledge_chunks
  order by embedding <=> query_embedding
  limit least(match_count, 20);
$$;

-- editable Now section
create table if not exists portfolio.now_items (
  id uuid primary key default gen_random_uuid(),
  text text not null,
  position int not null default 0,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists portfolio.site_settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);

create or replace function portfolio.touch_updated_at()
returns trigger
language plpgsql
set search_path = portfolio
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists now_items_touch on portfolio.now_items;
create trigger now_items_touch before update on portfolio.now_items
  for each row execute function portfolio.touch_updated_at();
drop trigger if exists site_settings_touch on portfolio.site_settings;
create trigger site_settings_touch before update on portfolio.site_settings
  for each row execute function portfolio.touch_updated_at();

-- RLS on every table; only portfolio_server gets policies (service_role bypasses RLS).
do $$
declare t text;
begin
  foreach t in array array['contact_messages','page_views','knowledge_chunks','ai_queries','now_items','site_settings'] loop
    execute format('alter table portfolio.%I enable row level security', t);
    execute format('drop policy if exists %I on portfolio.%I', t || '_server', t);
    execute format('create policy %I on portfolio.%I for all to portfolio_server using (true) with check (true)', t || '_server', t);
  end loop;
end $$;

-- Grants: nothing for anon/authenticated; portfolio_server on this schema only.
revoke all on schema portfolio from public, anon, authenticated;
revoke all on all tables in schema portfolio from public, anon, authenticated;
revoke all on all functions in schema portfolio from public, anon, authenticated;
grant usage on schema portfolio to portfolio_server, service_role;
grant usage on schema extensions to portfolio_server;
grant select, insert, update, delete on all tables in schema portfolio to portfolio_server, service_role;
grant execute on function portfolio.increment_view(text) to portfolio_server, service_role;
grant execute on function portfolio.match_chunks(extensions.vector, int) to portfolio_server, service_role;

-- Keep portfolio_server out of ONE's data even if a default privilege or PUBLIC grant changes later.
revoke all on schema public from portfolio_server;
revoke all on all tables in schema public from portfolio_server;
alter role portfolio_server set search_path = portfolio, extensions;
alter role portfolio_server set statement_timeout = '10s';

comment on schema portfolio is 'dhrma-tech/DHARMA portfolio data (views, Now, Ask chunks, contact). Role portfolio_server only.';
