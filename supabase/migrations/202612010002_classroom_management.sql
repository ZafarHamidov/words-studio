-- Complete classroom management without deleting students' learning history.
begin;
alter table public.ws_assignments add column if not exists archived boolean not null default false;

create or replace function public.ws_update_profile(p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare result public.ws_profiles;
begin
  if auth.uid() is null then raise exception 'Sign in to continue' using errcode='42501'; end if;
  update public.ws_profiles set name=trim(p_name) where id=auth.uid() returning * into result;
  return to_jsonb(result);
end; $$;

create or replace function public.ws_update_assignment(p_assignment_id uuid,p_title text,p_start integer,p_count integer,p_due date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare result public.ws_assignments;
begin
  select * into result from public.ws_assignments where id=p_assignment_id;
  if result.id is null or not public.ws_is_teacher(result.class_id) then
    raise exception 'Only the class teacher can edit assignments' using errcode='42501';
  end if;
  update public.ws_assignments set title=trim(p_title),start_word=p_start,word_count=p_count,due_date=p_due
    where id=p_assignment_id returning * into result;
  return to_jsonb(result);
end; $$;

create or replace function public.ws_archive_assignment(p_assignment_id uuid,p_archived boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare result public.ws_assignments;
begin
  select * into result from public.ws_assignments where id=p_assignment_id;
  if result.id is null or not public.ws_is_teacher(result.class_id) then
    raise exception 'Only the class teacher can archive assignments' using errcode='42501';
  end if;
  update public.ws_assignments set archived=p_archived where id=p_assignment_id returning * into result;
  return to_jsonb(result);
end; $$;

create or replace function public.ws_rotate_join_code(p_class_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare result public.ws_classes;
begin
  update public.ws_classes set join_code=upper(substr(replace(gen_random_uuid()::text,'-',''),1,10))
    where id=p_class_id and teacher_id=auth.uid() returning * into result;
  if result.id is null then raise exception 'Only the class teacher can change the code' using errcode='42501'; end if;
  return to_jsonb(result);
end; $$;

create or replace function public.ws_student_words(p_class_id uuid,p_student_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists(select 1 from public.ws_members where class_id=p_class_id and student_id=p_student_id)
    or not (public.ws_is_teacher(p_class_id) or (p_student_id=auth.uid() and public.ws_is_member(p_class_id)))
    or auth.uid() is null then
    raise exception 'These practice records are private' using errcode='42501';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('word_index',word_index,'status',status,'attempts',total_reviews,
      'correct',correct_reviews,'last_at',last_reviewed_at,'due_at',due_at) order by word_index),'[]'::jsonb)
    from public.ws_word_progress where class_id=p_class_id and student_id=p_student_id);
end; $$;

revoke all on function public.ws_update_profile(text),public.ws_update_assignment(uuid,text,integer,integer,date),
  public.ws_archive_assignment(uuid,boolean),public.ws_rotate_join_code(uuid),public.ws_student_words(uuid,uuid) from public,anon;
grant execute on function public.ws_update_profile(text),public.ws_update_assignment(uuid,text,integer,integer,date),
  public.ws_archive_assignment(uuid,boolean),public.ws_rotate_join_code(uuid),public.ws_student_words(uuid,uuid) to authenticated;

create or replace function public.ws_dashboard(p_class_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  viewer uuid:=auth.uid(); profile public.ws_profiles; chosen public.ws_classes; teacher boolean;
  student_rows jsonb; assignment_rows jsonb; activity_rows jsonb; progress_rows jsonb; classes jsonb; trouble jsonb;
begin
  if viewer is null then raise exception 'Sign in to continue' using errcode='42501'; end if;
  select * into profile from public.ws_profiles where id=viewer;
  if profile.id is null then raise exception 'Account profile missing' using errcode='22023'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.name) order by c.created_at),'[]'::jsonb) into classes
    from public.ws_classes c where c.teacher_id=viewer or exists(select 1 from public.ws_members m where m.class_id=c.id and m.student_id=viewer);
  if p_class_id is not null then select * into chosen from public.ws_classes where id=p_class_id;
  else select * into chosen from public.ws_classes c where c.teacher_id=viewer or exists(select 1 from public.ws_members m where m.class_id=c.id and m.student_id=viewer) order by c.created_at limit 1;
  end if;
  if chosen.id is null then
    if p_class_id is not null then raise exception 'Class not found' using errcode='42501'; end if;
    return jsonb_build_object('profile',to_jsonb(profile),'classes',classes,'class',null,'students','[]'::jsonb,'assignments','[]'::jsonb,'activity','[]'::jsonb,'wordProgress','[]'::jsonb,'troubleWords','[]'::jsonb);
  end if;
  teacher:=chosen.teacher_id=viewer;
  if not teacher and not public.ws_is_member(chosen.id) then raise exception 'Class not found' using errcode='42501'; end if;
  with members as (
    select m.student_id,p.name from public.ws_members m join public.ws_profiles p on p.id=m.student_id
      where m.class_id=chosen.id and (teacher or m.student_id=viewer)
  ), summary as (
    select m.student_id,m.name,
      count(w.word_index) filter(where w.status='learned') as learned,
      count(w.word_index) filter(where w.status='learning') as learning,
      coalesce(sum(w.total_reviews),0) as attempts,coalesce(sum(w.correct_reviews),0) as correct,
      max(w.last_reviewed_at) as last_at
    from members m left join public.ws_word_progress w on w.class_id=chosen.id and w.student_id=m.student_id group by m.student_id,m.name
  ) select coalesce(jsonb_agg(jsonb_build_object(
    'id',s.student_id,'name',s.name,'learned',s.learned,'learning',s.learning,'attempts',s.attempts,
    'accuracy',case when s.attempts=0 then 0 else round(s.correct*100.0/s.attempts) end,'last_at',s.last_at,
    'weekly',(select count(distinct r.word_index) from public.ws_reviews r where r.class_id=chosen.id and r.student_id=s.student_id and r.reviewed_at>=date_trunc('week',now() at time zone 'Europe/Berlin') at time zone 'Europe/Berlin'),
    'daysAgo',coalesce((now() at time zone 'Europe/Berlin')::date-(s.last_at at time zone 'Europe/Berlin')::date,3650),
    'streak',(select count(*) from (
      select d,(now() at time zone 'Europe/Berlin')::date-d as ago,row_number() over(order by d desc)-1 as rn,
        case when max(d) over()=(now() at time zone 'Europe/Berlin')::date then 0 else 1 end as shift
      from (select distinct (r.reviewed_at at time zone 'Europe/Berlin')::date as d from public.ws_reviews r where r.class_id=chosen.id and r.student_id=s.student_id) days
    ) consecutive where ago=rn+shift)
  ) order by s.name),'[]'::jsonb) into student_rows from summary s;

  with assignments as (
    select a.*,(select count(*) from public.ws_members m where m.class_id=chosen.id and (teacher or m.student_id=viewer) and
      (select count(*) from public.ws_word_progress w where w.class_id=chosen.id and w.student_id=m.student_id and w.status='learned' and w.word_index between a.start_word and a.start_word+a.word_count-1)=a.word_count) as completed,
      (select count(*) from public.ws_members m where m.class_id=chosen.id and (teacher or m.student_id=viewer)) as total
    from public.ws_assignments a where a.class_id=chosen.id and (teacher or not a.archived)
  ) select coalesce(jsonb_agg(jsonb_build_object('id',id,'title',title,'start',start_word,'count',word_count,'due',due_date,'complete',completed,'archived',archived,
      'type',case when archived then 'Archived' when total>0 and completed=total then 'Completed' when due_date<(now() at time zone 'Europe/Berlin')::date then 'Closed' else 'Active' end) order by created_at desc),'[]'::jsonb)
    into assignment_rows from assignments;
  select coalesce(jsonb_agg(to_jsonb(daily) order by daily.date),'[]'::jsonb) into activity_rows from (
    select (r.reviewed_at at time zone 'Europe/Berlin')::date as date,count(*) as reviews,count(*) filter(where r.learned) as learned,
      count(*) filter(where r.answer='again') as again
    from public.ws_reviews r where r.class_id=chosen.id and (teacher or r.student_id=viewer) and r.reviewed_at>=now()-interval '31 days'
    group by (r.reviewed_at at time zone 'Europe/Berlin')::date
  ) daily;
  select coalesce(jsonb_agg(jsonb_build_object('word_index',w.word_index,'status',w.status,'due_at',w.due_at,'total_reviews',w.total_reviews,'correct_reviews',w.correct_reviews)),'[]'::jsonb)
    into progress_rows from public.ws_word_progress w where w.class_id=chosen.id and w.student_id=viewer;
  select coalesce(jsonb_agg(to_jsonb(words)),'[]'::jsonb) into trouble from (
    select word_index,count(*) as attempts,round(100.0*count(*) filter(where answer='again')/count(*)) as missed
      from public.ws_reviews where class_id=chosen.id and (teacher or student_id=viewer)
      group by word_index having count(*) filter(where answer='again')>0 order by count(*) filter(where answer='again') desc,word_index limit 8
  ) words;
  return jsonb_build_object('profile',to_jsonb(profile),'classes',classes,'class',to_jsonb(chosen),'students',student_rows,
    'assignments',assignment_rows,'activity',activity_rows,'wordProgress',progress_rows,'troubleWords',trouble);
end; $$;


notify pgrst, 'reload schema';
commit;
