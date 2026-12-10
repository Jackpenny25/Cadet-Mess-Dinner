-- Every fixture, session, comment and counter change is rolled back.
begin;
do $$
declare owner_session text; reviewer_session text; link_session text; key_id uuid; r jsonb; saved jsonb; rejected boolean; n integer;
begin
 update dinner_private.settings set owner_username='FixtureOwner',owner_password_hash=extensions.crypt('fixture-pass',extensions.gen_salt('bf',4));
 update dinner_private.login_limits set failures=0,locked_until=null,window_start=clock_timestamp();
 r:=public.dinner_api('owner_login','{"username":"FixtureOwner","password":"fixture-pass"}');owner_session:=r->>'session';if owner_session is null then raise exception 'Owner login failed: %',r;end if;
 saved:=public.dinner_api('read',jsonb_build_object('session',owner_session));if saved->>'role'<>'owner' then raise exception 'Wrong owner role';end if;
 perform public.dinner_api('save',jsonb_build_object('session',owner_session,'version',saved->'version','plan',saved->'plan'));
 rejected:=false;begin perform public.dinner_api('save',jsonb_build_object('session',owner_session,'version',saved->'version','plan',saved->'plan'));exception when others then rejected:=true;end;if not rejected then raise exception 'Stale save accepted';end if;
 perform public.dinner_api('create_code',jsonb_build_object('session',owner_session,'label','Fixture code','code','fixture-review','minutes',60));
 r:=public.dinner_api('code_login','{"name":"Reviewer fixture","code":"fixture-review"}');reviewer_session:=r->>'session';if reviewer_session is null then raise exception 'Code login failed';end if;
 r:=public.dinner_api('code_login','{"name":"Second name","code":"fixture-review"}');if r->>'error' is null then raise exception 'Single-use code replay accepted';end if;
 rejected:=false;begin perform public.dinner_api('save',jsonb_build_object('session',reviewer_session,'version',saved->'version','plan',saved->'plan'));exception when others then rejected:=true;end;if not rejected then raise exception 'Reviewer could save';end if;
 perform public.dinner_api('note',jsonb_build_object('session',reviewer_session,'name','Forged name','body','Fixture code note'));
 if not exists(select 1 from dinner_private.notes where body='Fixture code note' and author='Reviewer fixture') then raise exception 'Author spoof accepted';end if;
 update dinner_private.access_sessions set expires=now()-interval '1 second' where secret_hash=encode(sha256(convert_to(reviewer_session,'UTF8')),'hex');
 rejected:=false;begin perform public.dinner_api('read',jsonb_build_object('session',reviewer_session));exception when others then rejected:=true;end;if not rejected then raise exception 'Expired session accepted';end if;
 r:=public.dinner_api('create_link',jsonb_build_object('session',owner_session,'label','Fixture permanent link'));
 r:=public.dinner_api('link_login',jsonb_build_object('link',r->>'token','name','Permanent reviewer'));link_session:=r->>'session';
 if not exists(select 1 from dinner_private.access_sessions where secret_hash=encode(sha256(convert_to(link_session,'UTF8')),'hex') and expires is null) then raise exception 'Permanent session has expiry';end if;
 perform public.dinner_api('read',jsonb_build_object('session',link_session));
 select s.key_id into key_id from dinner_private.access_sessions s where secret_hash=encode(sha256(convert_to(link_session,'UTF8')),'hex');
 perform public.dinner_api('revoke',jsonb_build_object('session',owner_session,'id',key_id));
 rejected:=false;begin perform public.dinner_api('read',jsonb_build_object('session',link_session));exception when others then rejected:=true;end;if not rejected then raise exception 'Revoked permanent link session accepted';end if;
 perform public.dinner_api('logout',jsonb_build_object('session',owner_session));
 rejected:=false;begin perform public.dinner_api('read',jsonb_build_object('session',owner_session));exception when others then rejected:=true;end;if not rejected then raise exception 'Logged-out owner accepted';end if;
 for n in 1..5 loop r:=public.dinner_api('owner_login','{"username":"FixtureOwner","password":"wrong"}');end loop;
 r:=public.dinner_api('owner_login','{"username":"FixtureOwner","password":"fixture-pass"}');if r->>'error' not like 'Too many%' then raise exception 'Rate limit bypassed';end if;
 if has_table_privilege('anon','dinner_private.access_sessions','select') or has_table_privilege('anon','dinner_private.settings','select') then raise exception 'Private access exposed';end if;
end;$$;
rollback;
