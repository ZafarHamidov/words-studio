-- Keep a stable class ID across retries and share create/update validation.
begin;
create or replace function public.ws_save_class(p_name text,p_goal integer default 35,p_class_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare result public.ws_classes;
begin
  if auth.uid() is null or not exists(select 1 from public.ws_profiles where id=auth.uid() and role='teacher') then
    raise exception 'Only teachers can save classes' using errcode='42501';
  end if;
  if p_name is null or char_length(trim(p_name)) not between 2 and 60 then
    raise exception 'Enter a class name of 2 to 60 characters' using errcode='22023';
  end if;
  if p_goal is null or p_goal not between 5 and 100 then
    raise exception 'Choose a weekly goal from 5 to 100 words' using errcode='22023';
  end if;
  insert into public.ws_classes as target(id,teacher_id,name,weekly_goal)
    values(coalesce(p_class_id,gen_random_uuid()),auth.uid(),trim(p_name),p_goal)
    on conflict(id) do update set name=excluded.name,weekly_goal=excluded.weekly_goal
    where target.teacher_id=auth.uid() returning * into result;
  if result.id is null then raise exception 'Only the class teacher can change settings' using errcode='42501'; end if;
  return to_jsonb(result);
end; $$;
revoke all on function public.ws_save_class(text,integer,uuid) from public,anon;
grant execute on function public.ws_save_class(text,integer,uuid) to authenticated;

create or replace function public.ws_create_class(p_name text,p_goal integer default 35) returns jsonb
language sql security definer set search_path = '' as $$
  select public.ws_save_class(p_name,p_goal,null);
$$;
create or replace function public.ws_update_class(p_class_id uuid,p_name text,p_goal integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.ws_classes where id=p_class_id and teacher_id=auth.uid() for update;
  if not found then raise exception 'Only the class teacher can change settings' using errcode='42501'; end if;
  return public.ws_save_class(p_name,p_goal,p_class_id);
end; $$;
notify pgrst, 'reload schema';
commit;
