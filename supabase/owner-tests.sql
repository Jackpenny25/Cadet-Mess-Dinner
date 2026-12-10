begin;
do $$
declare uid uuid:=gen_random_uuid(); sid uuid:=gen_random_uuid(); result jsonb; rejected boolean;
begin
 insert into auth.users(id,email,email_confirmed_at) values(uid,'owner-test@example.invalid',now());
 insert into auth.sessions(id,user_id) values(sid,uid);
 update dinner_private.settings set owner_email='owner-test@example.invalid';
 perform set_config('request.jwt.claims',jsonb_build_object('sub',uid,'role','authenticated','session_id',sid)::text,true);
 result:=public.dinner_api('read','{}');if result->>'role'<>'owner' then raise exception 'Owner not recognised';end if;
 perform public.dinner_api('save',jsonb_build_object('plan',result->'plan','version',result->'version'));
 rejected:=false;begin perform public.dinner_api('save',jsonb_build_object('plan',result->'plan','version',result->'version'));exception when others then rejected:=true;end;if not rejected then raise exception 'Stale save overwrote plan';end if;
 result:=public.dinner_api('invite','{"label":"Disposable owner test","minutes":60}');if result->>'token' is null then raise exception 'Owner could not invite';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',uid,'role','authenticated','session_id',gen_random_uuid())::text,true);
 rejected:=false;begin perform public.dinner_api('read','{}');exception when others then rejected:=true;end;if not rejected then raise exception 'Revoked auth session accepted';end if;
end;$$;
rollback;
