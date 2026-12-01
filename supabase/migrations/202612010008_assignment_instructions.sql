-- Teacher guidance and retry-safe assignment writes, with compatible old RPCs.
begin;
alter table public.ws_assignments add column if not exists instructions text not null default '' check(char_length(instructions)<=1200);

create or replace function public.ws_save_assignment(
  p_class_id uuid,p_title text,p_start integer,p_count integer,p_due date,
  p_instructions text default '',p_assignment_id uuid default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare result public.ws_assignments;
begin
  perform 1 from public.ws_classes where id=p_class_id and teacher_id=auth.uid() for share;
  if not found then raise exception 'Only the class teacher can save assignments' using errcode='42501'; end if;
  if p_title is null or char_length(trim(p_title)) not between 1 and 80 then
    raise exception 'Enter an assignment name of 1 to 80 characters' using errcode='22023';
  end if;
  if p_start is null or p_count is null or p_start not between 1 and 570 or p_count not between 1 and 570 or p_start::bigint+p_count>571 then
    raise exception 'Choose a word range within words 1 to 570' using errcode='22023';
  end if;
  if p_due is null then raise exception 'Choose a due date' using errcode='22023'; end if;
  if char_length(coalesce(p_instructions,''))>1200 then
    raise exception 'Keep assignment instructions within 1,200 characters' using errcode='22023';
  end if;
  insert into public.ws_assignments as target(id,class_id,title,start_word,word_count,due_date,instructions)
    values(coalesce(p_assignment_id,gen_random_uuid()),p_class_id,trim(p_title),p_start,p_count,p_due,trim(coalesce(p_instructions,'')))
    on conflict(id) do update set title=excluded.title,start_word=excluded.start_word,
      word_count=excluded.word_count,due_date=excluded.due_date,instructions=excluded.instructions
    where target.class_id=excluded.class_id returning * into result;
  if result.id is null then raise exception 'Assignment not found in this class' using errcode='42501'; end if;
  return to_jsonb(result);
end; $$;
revoke all on function public.ws_save_assignment(uuid,text,integer,integer,date,text,uuid) from public,anon;
grant execute on function public.ws_save_assignment(uuid,text,integer,integer,date,text,uuid) to authenticated;

create or replace function public.ws_create_assignment(p_class_id uuid,p_title text,p_start integer,p_count integer,p_due date) returns jsonb
language sql security definer set search_path = '' as $$
  select public.ws_save_assignment(p_class_id,p_title,p_start,p_count,p_due,'',null);
$$;
create or replace function public.ws_update_assignment(p_assignment_id uuid,p_title text,p_start integer,p_count integer,p_due date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare existing public.ws_assignments;
begin
  select * into existing from public.ws_assignments where id=p_assignment_id;
  if existing.id is null or not public.ws_is_teacher(existing.class_id) then
    raise exception 'Only the class teacher can edit assignments' using errcode='42501';
  end if;
  return public.ws_save_assignment(existing.class_id,p_title,p_start,p_count,p_due,existing.instructions,p_assignment_id);
end; $$;

create or replace function public.ws_dashboard(p_class_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  viewer uuid:=auth.uid(); profile public.ws_profiles; chosen public.ws_classes; teacher boolean;
  school_today date:=(now() at time zone 'Europe/Berlin')::date;
  week_start timestamptz:=date_trunc('week',now() at time zone 'Europe/Berlin') at time zone 'Europe/Berlin';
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
  ), progress as (
    select w.student_id,count(*) filter(where w.status='learned') as learned,
      count(*) filter(where w.status='learning') as learning,count(*) filter(where w.due_at<=now()) as due,
      sum(w.total_reviews) as attempts,sum(w.correct_reviews) as correct,max(w.last_reviewed_at) as last_at
    from public.ws_word_progress w where w.class_id=chosen.id and (teacher or w.student_id=viewer) group by w.student_id
  ), weekly as (
    select r.student_id,count(distinct r.word_index) as words from public.ws_reviews r
    where r.class_id=chosen.id and r.reviewed_at>=week_start and (teacher or r.student_id=viewer) group by r.student_id
  ), day_sequence as (
    select a.student_id,a.study_day,row_number() over(partition by a.student_id order by a.study_day desc)-1 as day_offset,
      max(a.study_day) over(partition by a.student_id) as last_day
    from public.ws_daily_activity a where a.class_id=chosen.id and (teacher or a.student_id=viewer)
  ), streaks as (
    select student_id,count(*) filter(where school_today-study_day=day_offset+case when last_day=school_today then 0 else 1 end) as days
    from day_sequence group by student_id
  ) select coalesce(jsonb_agg(jsonb_build_object(
    'id',m.student_id,'name',m.name,'learned',coalesce(p.learned,0),'learning',coalesce(p.learning,0),'due',coalesce(p.due,0),
    'attempts',coalesce(p.attempts,0),'correct',coalesce(p.correct,0),
    'accuracy',case when coalesce(p.attempts,0)=0 then 0 else round(p.correct*100.0/p.attempts) end,'last_at',p.last_at,
    'weekly',coalesce(w.words,0),'daysAgo',coalesce(school_today-(p.last_at at time zone 'Europe/Berlin')::date,3650),
    'streak',coalesce(s.days,0)) order by m.name,m.student_id),'[]'::jsonb)
    into student_rows from members m left join progress p on p.student_id=m.student_id
      left join weekly w on w.student_id=m.student_id left join streaks s on s.student_id=m.student_id;

  with assignments as (
    select a.* from public.ws_assignments a where a.class_id=chosen.id and (teacher or not a.archived)
  ), member_total as (
    select count(*) as total from public.ws_members m where m.class_id=chosen.id and (teacher or m.student_id=viewer)
  ), learned_counts as (
    select a.id,w.student_id,count(*) as learned from assignments a join public.ws_word_progress w
      on w.class_id=chosen.id and w.status='learned' and w.word_index between a.start_word and a.start_word+a.word_count-1
      and (teacher or w.student_id=viewer) group by a.id,w.student_id
  ), completion as (
    select a.id,count(*) filter(where l.learned=a.word_count) as completed
    from assignments a join learned_counts l on l.id=a.id group by a.id
  ) select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'title',a.title,'instructions',a.instructions,'start',a.start_word,'count',a.word_count,'due',a.due_date,
      'complete',coalesce(c.completed,0),'archived',a.archived,
      'type',case when a.archived then 'Archived' when t.total>0 and coalesce(c.completed,0)=t.total then 'Completed' when a.due_date<school_today then 'Closed' else 'Active' end)
      order by a.created_at desc),'[]'::jsonb) into assignment_rows
    from assignments a left join completion c on c.id=a.id cross join member_total t;

  select coalesce(jsonb_agg(to_jsonb(daily) order by daily.date),'[]'::jsonb) into activity_rows from (
    select a.study_day as date,sum(a.reviews) as reviews,sum(a.learned) as learned,sum(a.reviews-a.remembered) as again
    from public.ws_daily_activity a where a.class_id=chosen.id and (teacher or a.student_id=viewer) and a.study_day>=school_today-30 group by a.study_day
  ) daily;
  select coalesce(jsonb_agg(jsonb_build_object('word_index',w.word_index,'status',w.status,'due_at',w.due_at,'total_reviews',w.total_reviews,'correct_reviews',w.correct_reviews) order by w.word_index),'[]'::jsonb)
    into progress_rows from public.ws_word_progress w where w.class_id=chosen.id and w.student_id=viewer;
  select coalesce(jsonb_agg(to_jsonb(words)),'[]'::jsonb) into trouble from (
    select word_index,sum(total_reviews) as attempts,round(100.0*sum(total_reviews-correct_reviews)/sum(total_reviews)) as missed
      from public.ws_word_progress where class_id=chosen.id and (teacher or student_id=viewer)
      group by word_index having sum(total_reviews-correct_reviews)>0 order by sum(total_reviews-correct_reviews) desc,word_index limit 8
  ) words;
  return jsonb_build_object('profile',to_jsonb(profile),'classes',classes,'class',to_jsonb(chosen),'students',student_rows,
    'assignments',assignment_rows,'activity',activity_rows,'wordProgress',progress_rows,'troubleWords',trouble);
end; $$;


notify pgrst, 'reload schema';
commit;
