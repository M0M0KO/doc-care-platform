-- Extend the existing authenticated demo snapshot in place. No changes to RLS, grants or rows.
begin;
set local lock_timeout = '5s';

create or replace function public.care_demo_settings_v80()
returns trigger language plpgsql set search_path = '' as $$
declare
  s jsonb;
  r jsonb;
  p jsonb;
  a jsonb;
  k text;
begin
  if tg_op = 'UPDATE' then
    foreach k in array array['sharedSettings','staffLeaves'] loop
      if old.payload ? k and not (new.payload ? k) then
        new.payload := jsonb_set(new.payload, array[k], old.payload->k);
      end if;
    end loop;
  end if;
  s := new.payload->'sharedSettings';
  if s is null then return new; end if;
  r := s->'careRules';
  p := s->'preferences';
  a := s->'apiDefaults';
  if jsonb_typeof(s) <> 'object' or s - array['careRules','preferences','apiDefaults'] <> '{}'::jsonb
    or (r is not null and not (
      jsonb_typeof(r) = 'object'
      and r - array['missingMinutes','removedMinutes','callMinutes','careIntervalMinutes'] = '{}'::jsonb
      and r ?& array['missingMinutes','removedMinutes','callMinutes','careIntervalMinutes']
      and not exists (select 1 from jsonb_each(r) where value::text !~ '^[1-9][0-9]{0,4}$' or value > '10080'::jsonb)
      and r->'callMinutes' >= r->'missingMinutes' and r->'callMinutes' >= r->'removedMinutes'))
    or (p is not null and not (
      jsonb_typeof(p) = 'object' and p - array['callback','shortcuts','waitHours'] = '{}'::jsonb
      and (not (p ? 'callback') or (p->'callback')::text ~ '^"([01][0-9]|2[0-3]):[0-5][0-9]"$')
      and (not (p ? 'shortcuts') or jsonb_typeof(p->'shortcuts') = 'boolean')
      and (not (p ? 'waitHours') or (
        jsonb_typeof(p->'waitHours') = 'object' and (p->'waitHours') - array['reply','review','handover'] = '{}'::jsonb
        and not exists (select 1 from jsonb_each(p->'waitHours') where value::text !~ '^[1-9][0-9]{0,2}$' or value > '720'::jsonb)))))
    or (a is not null and not coalesce((
      jsonb_typeof(a) = 'object' and a - array['provider','model','limit','maxTokens','effort'] = '{}'::jsonb
      and a->>'provider' in ('openai','deepseek')
      and a->>'effort' in ('auto','none','low','medium','high')
      and jsonb_typeof(a->'model') = 'string' and a->>'model' ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,95}$' and a->>'model' !~* '^sk-'
      and (a->'limit')::text ~ '^([1-9][0-9]?|100)$'
      and (a->'maxTokens')::text ~ '^[1-9][0-9]{2,3}$' and a->'maxTokens' between '128'::jsonb and '4096'::jsonb
    ),false))
  then raise exception 'Invalid shared demo settings' using errcode='23514'; end if;
  return new;
end;
$$;

create or replace trigger validate_demo_settings before insert or update of payload on public.care_demo
for each row execute function public.care_demo_settings_v80();

alter table public.care_demo add constraint bounded_demo_v80 check (
  (revision=0 and payload is null) or
  (revision>0 and payload is not null and jsonb_typeof(payload)='object'
   and octet_length(payload::text)<=2097152 and payload ? 'patients'
   and jsonb_typeof(payload->'patients')='array' and jsonb_array_length(payload->'patients')=24
   and (not (payload ? 'staffLeaves') or jsonb_typeof(payload->'staffLeaves')='array')
   and payload - array['patients','devices','careAlerts','assessments','outcomeRecords','serviceRequests','careEvents','visits','informationReports','informationDrafts','dailyCareRecords','personalCarePlans','reportUpdates','handledTasks','taskAssignments','staffLeaves','sharedSettings']='{}'::jsonb)
);
alter table public.care_demo drop constraint bounded_demo;
alter table public.care_demo rename constraint bounded_demo_v80 to bounded_demo;

-- Validate on a temporary table with an empty synthetic fixture, never on a user's workspace.
create temp table check_care80 (like public.care_demo including constraints) on commit drop;
create trigger check_settings before insert or update on check_care80 for each row execute function public.care_demo_settings_v80();
do $test$
declare
  s jsonb := '{"careRules":{"missingMinutes":15,"removedMinutes":30,"callMinutes":60,"careIntervalMinutes":120},"preferences":{"callback":"10:00","shortcuts":true,"waitHours":{"reply":24,"review":24,"handover":2}},"apiDefaults":{"provider":"openai","model":"demo","limit":10,"maxTokens":768,"effort":"auto"}}';
begin
  insert into check_care80(owner_id,revision,payload,updated_at) values(gen_random_uuid(),1,jsonb_build_object('patients',array_fill(0,array[24]),'sharedSettings',s,'staffLeaves','[]'::jsonb),now());
  update check_care80 set payload=payload-'sharedSettings'-'staffLeaves' where revision=1;
  if not exists(select from check_care80 where payload->'sharedSettings'=s and payload ? 'staffLeaves') then raise exception 'Legacy client lost settings'; end if;
  begin
    update check_care80 set payload=jsonb_set(payload,'{sharedSettings,apiDefaults,apiKey}','"invalid"'::jsonb) where revision=1;
    raise exception 'Unexpected API field accepted';
  exception when check_violation then null; end;
end;
$test$;
commit;
