-- Videos from any platform, not only YouTube (2026-12-03).
-- youtube_id becomes optional; url + platform hold X, Instagram, Vimeo or any other link.
-- Safe to re-run. Existing YouTube rows are untouched.
alter table public.videos alter column youtube_id drop not null;
alter table public.videos add column if not exists url text;
alter table public.videos add column if not exists platform text;
alter table public.videos drop constraint if exists videos_has_link;
alter table public.videos add constraint videos_has_link check (youtube_id is not null or url is not null);
create unique index if not exists videos_uq_url on public.videos (user_id, url, section) where deleted_at is null and youtube_id is null;
comment on table public.videos is 'Curated videos from any platform (YouTube plays inside ONE; X, Instagram, Vimeo and other links open on their site). Only approved=true show outside the Inbox.';
comment on column public.videos.youtube_id is 'YouTube id. Set for YouTube videos, empty for other platforms';
comment on column public.videos.url is 'Link to the video. Required when youtube_id is empty (X, Instagram, Vimeo, any page)';
comment on column public.videos.platform is 'youtube | x | instagram | vimeo | tiktok | linkedin | other';
