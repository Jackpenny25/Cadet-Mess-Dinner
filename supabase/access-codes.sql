-- Upgrade the dedicated dinner project. Credentials are provisioned separately.
begin;
alter table dinner_private.settings add column owner_username text, add column owner_password_hash text;
alter table dinner_private.settings drop column owner_email;
create table dinner_private.access_keys(id uuid primary key default gen_random_uuid(),secret_hash text unique not null,label text not null,kind text not null check(kind in ('code','link')),minutes integer check(minutes between 1 and 10080),claimed_at timestamptz,revoked boolean not null default false,created timestamptz not null default now(),check((kind='code' and minutes is not null) or (kind='link' and minutes is null)));
create table dinner_private.access_sessions(secret_hash text primary key,key_id uuid references dinner_private.access_keys(id),role text not null check(role in ('owner','reviewer')),author text not null,expires timestamptz,created timestamptz not null default now());
create table dinner_private.login_limits(kind text primary key,failures integer not null default 0,window_start timestamptz not null default now(),locked_until timestamptz);
insert into dinner_private.login_limits(kind) values('owner'),('reviewer');
alter table dinner_private.access_keys enable row level security;
alter table dinner_private.access_sessions enable row level security;
alter table dinner_private.login_limits enable row level security;
revoke all on all tables in schema dinner_private from public,anon,authenticated;
create or replace function dinner_private.handle(action text,payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare owner_ok boolean:=false; current_plan dinner_private.plan; author_name text; secret text; now_time timestamptz:=clock_timestamp(); result jsonb; k dinner_private.access_keys; sess dinner_private.access_sessions; gate dinner_private.login_limits; settings dinner_private.settings; digest text;
begin
 if action in ('owner_login','code_login') then
 select * into gate from dinner_private.login_limits where kind=case when action='owner_login' then 'owner' else 'reviewer' end for update;
 if gate.locked_until>now_time then return jsonb_build_object('error','Too many attempts. Please wait 15 minutes.');end if;
 if gate.window_start<now_time-interval '15 minutes' then update dinner_private.login_limits set failures=0,window_start=now_time,locked_until=null where kind=gate.kind;gate.failures:=0;end if;
 if action='owner_login' then
 select * into settings from dinner_private.settings;
 if length(coalesce(payload->>'password','')) between 1 and 128 and lower(trim(payload->>'username'))=lower(settings.owner_username) and extensions.crypt(payload->>'password',settings.owner_password_hash)=settings.owner_password_hash then owner_ok:=true;author_name:=settings.owner_username;end if;
 else
 if coalesce(length(trim(payload->>'name')),0) not between 2 and 100 then return jsonb_build_object('error','Enter a name of 2 to 100 characters');end if;
 select * into k from dinner_private.access_keys where kind='code' and secret_hash=encode(sha256(convert_to(coalesce(payload->>'code',''),'UTF8')),'hex') for update;
 if k.id is not null and not k.revoked and k.claimed_at is null then author_name:=trim(payload->>'name');end if;
 end if;
 if author_name is null then update dinner_private.login_limits set failures=gate.failures+1,locked_until=case when gate.failures+1>=5 then now_time+interval '15 minutes' else null end where kind=gate.kind;return jsonb_build_object('error',case when action='owner_login' then 'Incorrect username or password' else 'Code incorrect, already used or revoked' end);end if;
 update dinner_private.login_limits set failures=0,window_start=now_time,locked_until=null where kind=gate.kind;
 if not owner_ok then update dinner_private.access_keys set claimed_at=now_time where id=k.id;end if;
 secret:=gen_random_uuid()::text||gen_random_uuid()::text;
 insert into dinner_private.access_sessions(secret_hash,key_id,role,author,expires) values(encode(sha256(convert_to(secret,'UTF8')),'hex'),k.id,case when owner_ok then 'owner' else 'reviewer' end,author_name,case when owner_ok then now_time+interval '12 hours' else now_time+make_interval(mins=>k.minutes) end);
 return jsonb_build_object('session',secret,'name',author_name);
 elsif action='link_login' then
 if coalesce(length(trim(payload->>'name')),0) not between 2 and 100 then raise exception 'Enter your name';end if;
 select * into k from dinner_private.access_keys where kind='link' and secret_hash=encode(sha256(convert_to(coalesce(payload->>'link',''),'UTF8')),'hex');
 if k.id is null or k.revoked then raise exception 'This review link has been revoked or is invalid';end if;
 secret:=gen_random_uuid()::text||gen_random_uuid()::text;
 insert into dinner_private.access_sessions(secret_hash,key_id,role,author) values(encode(sha256(convert_to(secret,'UTF8')),'hex'),k.id,'reviewer',trim(payload->>'name'));
 return jsonb_build_object('session',secret,'name',trim(payload->>'name'));
 end if;
 select * into sess from dinner_private.access_sessions where secret_hash=encode(sha256(convert_to(coalesce(payload->>'session',''),'UTF8')),'hex');
 if sess.secret_hash is null or (sess.expires is not null and sess.expires<=now_time) or (sess.key_id is not null and not exists(select 1 from dinner_private.access_keys where id=sess.key_id and not revoked)) then raise exception 'Session expired or revoked. Please sign in again.';end if;
 owner_ok:=sess.role='owner';author_name:=sess.author;
 if action='logout' then delete from dinner_private.access_sessions where secret_hash=sess.secret_hash;return '{}'::jsonb;end if;
 if not owner_ok and action not in ('read','note') then raise exception 'Only Jack can change seating or access';end if;
 if action='read' then
 select * into current_plan from dinner_private.plan;
 if current_plan.id is null then raise exception 'Dinner has not been configured';end if;
 return jsonb_build_object('role',case when owner_ok then 'owner' else 'reviewer' end,'plan',current_plan.document,'version',current_plan.version,'expires',sess.expires,'comments',coalesce((select jsonb_agg(to_jsonb(n) order by n.created) from dinner_private.notes n),'[]'::jsonb));
 elsif action='note' then
 if coalesce(length(trim(payload->>'body')),0) not between 1 and 2000 then raise exception 'Notes must contain 1 to 2000 characters';end if;
 if coalesce(length(author_name),0) not between 1 and 100 then raise exception 'Invalid author';end if;
 if (select count(*) from dinner_private.notes where author=author_name and created>now_time-interval '1 minute')>=10 then raise exception 'Please wait before adding more notes';end if;
 if payload->>'person' is not null and not exists(select 1 from dinner_private.plan, jsonb_array_elements(document->'people') p where p->>'id'=payload->>'person') then raise exception 'Guest no longer exists';end if;
 insert into dinner_private.notes(person,body,author) values(payload->>'person',trim(payload->>'body'),author_name);return '{}'::jsonb;
 elsif action='delete_note' and owner_ok then
 delete from dinner_private.notes where id=(payload->>'id')::uuid;return '{}'::jsonb;
 elsif action='save' and owner_ok then
 perform dinner_private.validate_plan(payload->'plan');
 update dinner_private.plan set document=payload->'plan',version=version+1 where version=(payload->>'version')::integer returning * into current_plan;
 if current_plan.id is null then raise exception 'Another window saved changes. Reload before saving to avoid overwriting them.';end if;
 return jsonb_build_object('version',current_plan.version);

 elsif action='create_code' and owner_ok then
 if coalesce(length(payload->>'code'),0) not between 4 and 64 or coalesce(length(trim(payload->>'label')),0) not between 1 and 100 or coalesce((payload->>'minutes')::integer,0) not between 1 and 10080 then raise exception 'Use a label, a code of 4 to 64 characters and 1 to 10080 minutes';end if;
 insert into dinner_private.access_keys(secret_hash,label,kind,minutes) values(encode(sha256(convert_to(payload->>'code','UTF8')),'hex'),trim(payload->>'label'),'code',(payload->>'minutes')::integer);
 return '{}'::jsonb;
 elsif action='create_link' and owner_ok then
 if coalesce(length(trim(payload->>'label')),0) not between 1 and 100 then raise exception 'Enter a link label';end if;
 secret:=gen_random_uuid()::text||gen_random_uuid()::text;
 insert into dinner_private.access_keys(secret_hash,label,kind) values(encode(sha256(convert_to(secret,'UTF8')),'hex'),trim(payload->>'label'),'link');return jsonb_build_object('token',secret);
 elsif action='access_list' and owner_ok then
 return jsonb_build_object('keys',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'label',a.label,'kind',a.kind,'minutes',a.minutes,'claimed_at',a.claimed_at,'revoked',a.revoked,'sessions',coalesce((select jsonb_agg(jsonb_build_object('name',s.author,'expires',s.expires)) from dinner_private.access_sessions s where s.key_id=a.id),'[]'::jsonb)) order by a.created desc) from dinner_private.access_keys a),'[]'::jsonb));
 elsif action='revoke' and owner_ok then update dinner_private.access_keys set revoked=true where id=(payload->>'id')::uuid;return '{}'::jsonb;
 end if;
 raise exception 'Unknown or forbidden action';
end;$$;
revoke all on function dinner_private.handle(text,jsonb) from public;
grant execute on function dinner_private.handle(text,jsonb) to anon,authenticated;
commit;
