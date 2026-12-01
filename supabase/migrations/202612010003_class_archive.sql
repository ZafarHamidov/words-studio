-- Reversible class archive preserves memberships and all learning records.
begin;
alter table public.ws_classes add column if not exists archived boolean not null default false;

create or replace function public.ws_archive_class(p_class_id uuid,p_archived boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare result public.ws_classes;
begin
  if p_archived is null then raise exception 'Choose archive or restore' using errcode='22023'; end if;
  update public.ws_classes set archived=p_archived where id=p_class_id and teacher_id=auth.uid() returning * into result;
  if result.id is null then raise exception 'Only the class teacher can archive this class' using errcode='42501'; end if;
  return to_jsonb(result);
end; $$;
revoke all on function public.ws_archive_class(uuid,boolean) from public,anon;
grant execute on function public.ws_archive_class(uuid,boolean) to authenticated;

create or replace function public.ws_join_class(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare result public.ws_classes;
begin
  if auth.uid() is null or not exists(select 1 from public.ws_profiles where id=auth.uid() and role='student') then
    raise exception 'Use a student account to join a class' using errcode='42501';
  end if;
  select * into result from public.ws_classes where join_code=upper(regexp_replace(p_code,'[^a-zA-Z0-9]','','g')) for share;
  if result.id is null then raise exception 'That class code was not found' using errcode='22023'; end if;
  if result.archived then raise exception 'This class is archived. Ask your teacher for an active class code.' using errcode='22023'; end if;
  insert into public.ws_members(class_id,student_id) values(result.id,auth.uid()) on conflict do nothing;
  return jsonb_build_object('id',result.id,'name',result.name);
end; $$;

create or replace function public.ws_review(p_class_id uuid,p_word_index integer,p_answer text,p_event_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  learner uuid := auth.uid(); old_progress public.ws_word_progress; previous_event public.ws_reviews;
  streak integer; new_status text; newly_learned boolean;
begin
  if learner is null or not public.ws_is_member(p_class_id) then raise exception 'Join this class before practicing' using errcode='42501'; end if;
  if p_word_index is null or p_word_index not between 1 and 570 or p_answer is null or p_answer not in ('again','remembered') or p_event_id is null then
    raise exception 'Invalid review' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtext(p_class_id::text),hashtext(learner::text));
  select * into previous_event from public.ws_reviews where id=p_event_id;
  if previous_event.id is not null then
    if previous_event.student_id<>learner or previous_event.class_id<>p_class_id or previous_event.word_index<>p_word_index or previous_event.answer<>p_answer then
      raise exception 'Review identifier already used' using errcode='22023';
    end if;
    return jsonb_build_object('saved',true,'duplicate',true);
  end if;
  perform 1 from public.ws_classes where id=p_class_id and not archived for share;
  if not found then raise exception 'This class is archived. Your saved progress is still available.' using errcode='42501'; end if;
  select * into old_progress from public.ws_word_progress where class_id=p_class_id and student_id=learner and word_index=p_word_index for update;
  streak := case when p_answer='remembered' then coalesce(old_progress.success_streak,0)+1 else 0 end;
  new_status := case when streak>=2 then 'learned' else 'learning' end;
  newly_learned := new_status='learned' and old_progress.status is distinct from 'learned';
  insert into public.ws_reviews(id,class_id,student_id,word_index,answer,learned)
    values(p_event_id,p_class_id,learner,p_word_index,p_answer,newly_learned);
  insert into public.ws_word_progress(class_id,student_id,word_index,status,success_streak,total_reviews,correct_reviews,last_reviewed_at,learned_at,due_at)
    values(p_class_id,learner,p_word_index,new_status,streak,coalesce(old_progress.total_reviews,0)+1,
      coalesce(old_progress.correct_reviews,0)+case when p_answer='remembered' then 1 else 0 end,now(),
      case when new_status='learned' then coalesce(old_progress.learned_at,now()) else null end,
      now()+case when new_status='learned' then make_interval(days=>least(30,greatest(1,streak-1))) else interval '10 minutes' end)
    on conflict(class_id,student_id,word_index) do update set status=excluded.status,success_streak=excluded.success_streak,
      total_reviews=excluded.total_reviews,correct_reviews=excluded.correct_reviews,last_reviewed_at=excluded.last_reviewed_at,
      learned_at=excluded.learned_at,due_at=excluded.due_at;
  return jsonb_build_object('saved',true,'duplicate',false,'status',new_status);
end; $$;

create or replace function public.ws_dashboard(p_class_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  viewer uuid:=auth.uid(); profile public.ws_profiles; chosen public.ws_classes; teacher boolean;
  student_rows jsonb; assignment_rows jsonb; activity_rows jsonb; progress_rows jsonb; classes jsonb; trouble jsonb;
begin
  if viewer is null then raise exception 'Sign in to continue' using errcode='42501'; end if;
  select * into profile from public.ws_profiles where id=viewer;
  if profile.id is null then raise exception 'Account profile missing' using errcode='22023'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'archived',c.archived) order by c.archived,c.created_at),'[]'::jsonb) into classes
    from public.ws_classes c where c.teacher_id=viewer or exists(select 1 from public.ws_members m where m.class_id=c.id and m.student_id=viewer);
  if p_class_id is not null then select * into chosen from public.ws_classes where id=p_class_id;
  else select * into chosen from public.ws_classes c where c.teacher_id=viewer or exists(select 1 from public.ws_members m where m.class_id=c.id and m.student_id=viewer) order by c.archived,c.created_at limit 1;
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
