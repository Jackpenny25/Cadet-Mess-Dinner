-- All fixtures and test notes roll back. Run against the dedicated project.
begin;
do $$
declare tok text:=gen_random_uuid()::text||gen_random_uuid()::text; sid text; result jsonb; invite_id uuid; rejected boolean;
begin
 if has_table_privilege('anon','dinner_private.plan','select') or has_table_privilege('authenticated','dinner_private.plan','select') then raise exception 'Direct plan access must be denied';end if;
 rejected:=false;begin perform public.dinner_api('read','{}');exception when others then rejected:=true;end;if not rejected then raise exception 'Unauthorised read accepted';end if;
 insert into dinner_private.invites(token_hash,label,minutes) values(encode(sha256(convert_to(tok,'UTF8')),'hex'),'Disposable security test',60) returning id into invite_id;
 result:=public.dinner_api('claim',jsonb_build_object('invite',tok,'name','Security tester'));sid:=result->>'session';
 if sid is null then raise exception 'Claim did not return a session';end if;
 rejected:=false;begin perform public.dinner_api('claim',jsonb_build_object('invite',tok,'name','Second browser'));exception when others then rejected:=true;end;if not rejected then raise exception 'Link replay accepted';end if;
 result:=public.dinner_api('read',jsonb_build_object('session',sid));if result->>'role'<>'reviewer' then raise exception 'Wrong reviewer role';end if;
 rejected:=false;begin perform public.dinner_api('save',jsonb_build_object('session',sid,'version',0,'plan',result->'plan'));exception when others then rejected:=true;end;if not rejected then raise exception 'Reviewer could save';end if;
 rejected:=false;begin perform public.dinner_api('invite',jsonb_build_object('session',sid,'label','Bad','minutes',60));exception when others then rejected:=true;end;if not rejected then raise exception 'Reviewer could invite';end if;
 perform public.dinner_api('note',jsonb_build_object('session',sid,'name','Forged name','body','Disposable test note'));
 if not exists(select 1 from dinner_private.notes where body='Disposable test note' and author='Security tester') then raise exception 'Note attribution not pinned to session';end if;
 update dinner_private.invites set expires=clock_timestamp()-interval '1 second' where id=invite_id;
 rejected:=false;begin perform public.dinner_api('read',jsonb_build_object('session',sid));exception when others then rejected:=true;end;if not rejected then raise exception 'Expired read accepted';end if;
 rejected:=false;begin perform public.dinner_api('note',jsonb_build_object('session',sid,'body','Expired'));exception when others then rejected:=true;end;if not rejected then raise exception 'Expired note accepted';end if;
 update dinner_private.invites set expires=clock_timestamp()+interval '1 hour',revoked=true where id=invite_id;
 rejected:=false;begin perform public.dinner_api('read',jsonb_build_object('session',sid));exception when others then rejected:=true;end;if not rejected then raise exception 'Revoked read accepted';end if;
end;$$;
rollback;
