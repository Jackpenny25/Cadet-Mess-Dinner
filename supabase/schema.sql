-- Run only in the dedicated mess-dinner project. No personal data belongs in this file.
begin;
create schema if not exists dinner_private;
revoke all on schema dinner_private from public, anon, authenticated;
create table dinner_private.settings(id boolean primary key default true check(id),owner_email text not null);
create table dinner_private.plan(id boolean primary key default true check(id),document jsonb not null,version integer not null default 0);
create table dinner_private.invites(id uuid primary key default gen_random_uuid(),token_hash text not null unique,label text not null,minutes integer not null check(minutes between 1 and 240),valid_until timestamptz not null default now()+interval '7 days',revoked boolean not null default false,claimed_at timestamptz,session_hash text unique,author text,expires timestamptz);
create table dinner_private.notes(id uuid primary key default gen_random_uuid(),person text,body text not null check(length(body) between 1 and 2000),author text not null,created timestamptz not null default now());
alter table dinner_private.settings enable row level security;
alter table dinner_private.plan enable row level security;
alter table dinner_private.invites enable row level security;
alter table dinner_private.notes enable row level security;
revoke all on all tables in schema dinner_private from public,anon,authenticated;
create function dinner_private.validate_plan(doc jsonb) returns void language plpgsql set search_path='' as $$
declare p jsonb; s jsonb; pair record;
begin
 if jsonb_typeof(doc) is distinct from 'object' or pg_column_size(doc)>500000 or jsonb_typeof(doc->'people') is distinct from 'array' or jsonb_typeof(doc->'seats') is distinct from 'array' or jsonb_typeof(doc->'assignments') is distinct from 'object' or jsonb_typeof(doc->'avoidOpposite') is distinct from 'boolean' or coalesce(length(doc->>'title'),0) not between 1 and 120 then raise exception 'Invalid seating plan';end if;
 if jsonb_array_length(doc->'people')>200 or jsonb_array_length(doc->'seats') not between 1 and 200 then raise exception 'Maximum 200 guests and seats';end if;
 if (select count(*)<>count(distinct value->>'id') from jsonb_array_elements(doc->'people')) or (select count(*)<>count(distinct value->>'id') from jsonb_array_elements(doc->'seats')) then raise exception 'Duplicate IDs';end if;
 for p in select value from jsonb_array_elements(doc->'people') loop
 if coalesce(length(p->>'id'),0) not between 1 and 100 or coalesce(length(trim(p->>'name')),0) not between 1 and 120 or coalesce(p->>'rank','') not in ('Cdt','Cpl','Sgt','FS','Guest') or coalesce(p->>'flight','!') not in ('','1','2','3','4','HQ') or coalesce(p->>'area','') not in ('top','main','service') or jsonb_typeof(p->'avoid') is distinct from 'array' or length(coalesce(p->>'note',''))>2000 or length(coalesce(p->>'allergy',''))>500 then raise exception 'Invalid guest';end if;
 if exists(select 1 from jsonb_array_elements_text(p->'avoid') a where not exists(select 1 from jsonb_array_elements(doc->'people') b where b->>'id'=a.value) or a.value=p->>'id') then raise exception 'Invalid separation reference';end if;
 end loop;
 for s in select value from jsonb_array_elements(doc->'seats') loop
 if coalesce(length(s->>'id'),0) not between 1 and 100 or coalesce(s->>'zone','') not in ('top','main','service') or coalesce(s->>'table','') not in ('Top table','Prong 1','Prong 2','Prong 3') or coalesce(s->>'side','') not in ('top','left','right','end') or jsonb_typeof(s->'x') is distinct from 'number' or jsonb_typeof(s->'y') is distinct from 'number' or jsonb_typeof(s->'index') is distinct from 'number' or (s->>'x')::numeric not between 0 and 1000 or (s->>'y')::numeric not between 0 and 5000 or (s->>'index')::integer not between 0 and 100 then raise exception 'Invalid seat';end if;
 end loop;
 for pair in select * from jsonb_each_text(doc->'assignments') loop
 if not exists(select 1 from jsonb_array_elements(doc->'seats') as seat_row(value) where seat_row.value->>'id'=pair.key) or not exists(select 1 from jsonb_array_elements(doc->'people') as person_row(value) where person_row.value->>'id'=pair.value) then raise exception 'Invalid seat assignment';end if;
 end loop;
 if (select count(*)<>count(distinct value) from jsonb_each_text(doc->'assignments')) then raise exception 'Guest seated twice';end if;
end;$$;
create function dinner_private.keep_prongs_joined() returns trigger language plpgsql set search_path='' as $$
declare
 head_edge numeric;
 reload_message constant text := 'Reload the planner before saving. The table prongs must stay joined to the top table.';
begin
 if old.document->'joinedTables' is distinct from 'true'::jsonb and
    new.document->'joinedTables' is distinct from 'true'::jsonb then
  return new;
 end if;
 if new.document->'joinedTables' is distinct from 'true'::jsonb or
    jsonb_typeof(new.document->'tables') is distinct from 'array' then
  raise exception '%', reload_message;
 end if;
 select (body->>'y')::numeric + (body->>'height')::numeric into head_edge
  from jsonb_array_elements(new.document->'tables') as body
  where body->>'group' = 'Top table' limit 1;
 if head_edge is null or exists (
  select 1 from (
   select (body->>'y')::numeric as edge,
    lag((body->>'y')::numeric + (body->>'height')::numeric)
     over (partition by body->>'group' order by (body->>'y')::numeric) as previous_edge
   from jsonb_array_elements(new.document->'tables') as body where body->>'group' <> 'Top table'
  ) as prongs where edge is distinct from coalesce(previous_edge, head_edge)
 ) or exists (
  select 1 from jsonb_array_elements(new.document->'seats') as seat
  where seat->>'table' <> 'Top table' and not exists (
   select 1 from jsonb_array_elements(new.document->'tables') as body where body->>'group' = seat->>'table'
  )
 ) then
  raise exception '%', reload_message;
 end if;
 return new;
end;$$;
revoke all on function dinner_private.keep_prongs_joined() from public,anon,authenticated;
create trigger keep_prongs_joined before update of document on dinner_private.plan
 for each row execute function dinner_private.keep_prongs_joined();
create function dinner_private.handle(action text,payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare owner_ok boolean:=false; email text; i dinner_private.invites; current_plan dinner_private.plan; author_name text; secret text; now_time timestamptz:=clock_timestamp(); result jsonb;
begin
 if auth.uid() is not null then
 select lower(u.email) into email from auth.users u where u.id=auth.uid() and u.email_confirmed_at is not null and exists(select 1 from auth.sessions s where s.user_id=u.id and s.id::text=auth.jwt()->>'session_id');
 select exists(select 1 from dinner_private.settings where lower(owner_email)=email) into owner_ok;
 end if;
 if owner_ok then author_name:=coalesce(nullif(trim(payload->>'name'),''),'Organiser');
 elsif action='claim' then
 if coalesce(length(trim(payload->>'name')),0) not between 2 and 100 then raise exception 'Enter your name';end if;
 select * into i from dinner_private.invites where token_hash=encode(sha256(convert_to(coalesce(payload->>'invite',''),'UTF8')),'hex') for update;
 if i.id is null or i.revoked or i.valid_until<=now_time or i.claimed_at is not null then raise exception 'Link used, expired or revoked. Ask for a fresh link.';end if;
 secret:=gen_random_uuid()::text||gen_random_uuid()::text;
 update dinner_private.invites set claimed_at=now_time,author=trim(payload->>'name'),session_hash=encode(sha256(convert_to(secret,'UTF8')),'hex'),expires=now_time+make_interval(mins=>i.minutes) where id=i.id;
 return jsonb_build_object('session',secret);
 else
 select * into i from dinner_private.invites where session_hash=encode(sha256(convert_to(coalesce(payload->>'session',''),'UTF8')),'hex');
 if i.id is null or i.revoked or i.expires is null or i.expires<=now_time then raise exception 'Review access expired or revoked';end if;
 author_name:=i.author;
 if action not in ('read','note') then raise exception 'Only the organiser can change seating or share access';end if;
 end if;
 if action='read' then
 select * into current_plan from dinner_private.plan;
 if current_plan.id is null then raise exception 'Dinner has not been configured';end if;
 return jsonb_build_object('role',case when owner_ok then 'owner' else 'reviewer' end,'plan',current_plan.document,'version',current_plan.version,'expires',case when owner_ok then null else i.expires end,'comments',coalesce((select jsonb_agg(to_jsonb(n) order by n.created) from dinner_private.notes n),'[]'::jsonb));
 elsif action='note' then
 if coalesce(length(trim(payload->>'body')),0) not between 1 and 2000 then raise exception 'Notes must contain 1 to 2000 characters';end if;
 if coalesce(length(author_name),0) not between 1 and 100 then raise exception 'Invalid author';end if;
 if (select count(*) from dinner_private.notes where author=author_name and created>now_time-interval '1 minute')>=10 then raise exception 'Please wait before adding more notes';end if;
 if payload->>'person' is not null and not exists(select 1 from dinner_private.plan, jsonb_array_elements(document->'people') p where p->>'id'=payload->>'person') then raise exception 'Guest no longer exists';end if;
 insert into dinner_private.notes(person,body,author) values(payload->>'person',trim(payload->>'body'),author_name);return '{}'::jsonb;
 elsif action='save' and owner_ok then
 perform dinner_private.validate_plan(payload->'plan');
 update dinner_private.plan set document=payload->'plan',version=version+1 where version=(payload->>'version')::integer returning * into current_plan;
 if current_plan.id is null then raise exception 'Another window saved changes. Reload before saving to avoid overwriting them.';end if;
 return jsonb_build_object('version',current_plan.version);
 elsif action='invite' and owner_ok then
 if coalesce(length(trim(payload->>'label')),0) not between 1 and 100 or coalesce((payload->>'minutes')::integer,0) not between 1 and 240 then raise exception 'Set a reviewer label and session duration';end if;
 secret:=gen_random_uuid()::text||gen_random_uuid()::text;
 insert into dinner_private.invites(token_hash,label,minutes) values(encode(sha256(convert_to(secret,'UTF8')),'hex'),trim(payload->>'label'),(payload->>'minutes')::integer);
 return jsonb_build_object('token',secret);
 elsif action='invites' and owner_ok then
 return jsonb_build_object('invites',coalesce((select jsonb_agg(jsonb_build_object('id',id,'label',label,'valid_until',valid_until,'revoked',revoked,'claimed_at',claimed_at,'author',author,'expires',expires)) from dinner_private.invites),'[]'::jsonb));
 elsif action='revoke' and owner_ok then update dinner_private.invites set revoked=true where id=(payload->>'id')::uuid;return '{}'::jsonb;
 end if;
 raise exception 'Unknown or forbidden action';
end;$$;
create function public.dinner_api(action text,payload jsonb default '{}'::jsonb) returns jsonb language sql security invoker set search_path='' as $$select dinner_private.handle(action,payload)$$;
revoke all on all functions in schema dinner_private from public,anon,authenticated;
revoke all on function public.dinner_api(text,jsonb) from public,anon,authenticated;
grant usage on schema dinner_private to anon,authenticated;
grant execute on function dinner_private.handle(text,jsonb) to anon,authenticated;
grant execute on function public.dinner_api(text,jsonb) to anon,authenticated;
commit;
