-- Apply once after access-codes.sql. Keep authentication and access keys private.
create table dinner_private.plan_versions (
 id uuid primary key default gen_random_uuid(),
 label text,
 saved_at timestamptz not null default clock_timestamp(),
 version integer not null,
 document jsonb not null
);
alter table dinner_private.plan_versions enable row level security;
revoke all on dinner_private.plan_versions from public, anon, authenticated;
alter table dinner_private.notes add column resolved boolean not null default false;

alter function dinner_private.handle(text,jsonb) rename to authenticated_action;
revoke all on function dinner_private.authenticated_action(text,jsonb) from public, anon, authenticated;

create function dinner_private.handle(action text, payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 response jsonb;
 current_plan dinner_private.plan;
 snapshot dinner_private.plan_versions;
 next_document jsonb;
begin
 if action = 'read' then
  response := dinner_private.authenticated_action('read',payload);
  if response->>'role' = 'reviewer' then
   -- Only send a serving marker. Private notes, restrictions and requirements stay on the server.
   next_document := (response->'plan') - 'separationGroups';
   next_document := jsonb_set(next_document,'{people}',coalesce((
    select jsonb_agg(jsonb_build_object('id',p->'id','name',p->'name','rank',p->'rank',
     'flight',p->'flight','area',p->'area','absent',p->'absent','avoid','[]'::jsonb,
     'specialService',p->>'area'='service' or length(trim(coalesce(p->>'allergy','')))>0) order by ord)
    from jsonb_array_elements(next_document->'people') with ordinality people(p,ord)
   ),'[]'::jsonb));
   response := jsonb_set(response,'{plan}',next_document);
  end if;
  return response;
 end if;
 if action not in ('save','versions','checkpoint','snapshot','finalise','resolve_note') then
  return dinner_private.authenticated_action(action,payload);
 end if;
 response := dinner_private.authenticated_action('read',payload);
 if response->>'role' is distinct from 'owner' then raise exception 'Organiser access required.'; end if;
 if action='resolve_note' then
  update dinner_private.notes set resolved=(payload->>'resolved')::boolean where id=(payload->>'id')::uuid;
  if not found then raise exception 'Note has been removed.'; end if;
  return '{}'::jsonb;
 elsif action='versions' then
  return jsonb_build_object('versions',coalesce((
   select jsonb_agg(jsonb_build_object('id',id,'label',label,'created',saved_at,'version',version,
    'guests',jsonb_array_length(document->'people'),'chairs',jsonb_array_length(document->'seats')) order by saved_at desc)
   from dinner_private.plan_versions
  ),'[]'::jsonb));
 elsif action='snapshot' then
  select * into snapshot from dinner_private.plan_versions where id=(payload->>'id')::uuid;
  if not found then raise exception 'This version is no longer available.'; end if;
  return jsonb_build_object('plan',snapshot.document);
 end if;
 select * into current_plan from dinner_private.plan for update;
 if current_plan.version is distinct from (payload->>'version')::integer then
  raise exception 'Another window saved changes. Reload before saving to avoid overwriting them.';
 end if;
 if action='checkpoint' then
  if coalesce(length(trim(payload->>'label')),0) not between 1 and 80 then raise exception 'Enter a version name.'; end if;
  insert into dinner_private.plan_versions(label,version,document)
   values(trim(payload->>'label'),current_plan.version,current_plan.document);
  return '{}'::jsonb;
 elsif action='finalise' then
  if jsonb_typeof(payload->'finalised') is distinct from 'boolean' then raise exception 'Invalid status.'; end if;
  next_document := jsonb_set(current_plan.document,'{finalised}',payload->'finalised');
 else
  if current_plan.document->>'finalised'='true' then raise exception 'Reopen seating before editing.'; end if;
  next_document := (payload->'plan') - 'finalised';
  perform dinner_private.validate_plan(next_document);
 end if;
 insert into dinner_private.plan_versions(version,document) values(current_plan.version,current_plan.document);
 delete from dinner_private.plan_versions where id in (
  select id from dinner_private.plan_versions where label is null order by saved_at desc offset 30
 );
 -- API sessions use safeupdate, even for the single-row dinner plan.
 update dinner_private.plan as p set document=next_document, version=p.version+1
  where p.id=current_plan.id and p.version=current_plan.version
  returning p.* into current_plan;
 if not found then raise exception 'The seating plan changed before the save completed.'; end if;
 return jsonb_build_object('version',current_plan.version);
end;
$$;
revoke all on function dinner_private.handle(text,jsonb) from public;
grant execute on function dinner_private.handle(text,jsonb) to anon,authenticated;
