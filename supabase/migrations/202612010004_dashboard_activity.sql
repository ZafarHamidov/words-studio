-- Keep dashboard activity bounded by study days, while preserving raw review history.
begin;
create table if not exists public.ws_daily_activity (
  class_id uuid not null,
  student_id uuid not null,
  study_day date not null,
  reviews integer not null check(reviews>0),
  remembered integer not null check(remembered>=0 and remembered<=reviews),
  learned integer not null check(learned>=0 and learned<=reviews),
  primary key(class_id,student_id,study_day),
  foreign key(class_id,student_id) references public.ws_members(class_id,student_id) on delete cascade
);
create index if not exists ws_daily_activity_class_day on public.ws_daily_activity(class_id,study_day);
alter table public.ws_daily_activity enable row level security;
revoke all on public.ws_daily_activity from public,anon,authenticated;

-- Serialize the backfill with review inserts; no records can fall between backfill and trigger creation.
lock table public.ws_reviews in share row exclusive mode;
insert into public.ws_daily_activity(class_id,student_id,study_day,reviews,remembered,learned)
  select class_id,student_id,(reviewed_at at time zone 'Europe/Berlin')::date,
    count(*)::integer,count(*) filter(where answer='remembered')::integer,count(*) filter(where learned)::integer
  from public.ws_reviews group by class_id,student_id,(reviewed_at at time zone 'Europe/Berlin')::date
  on conflict(class_id,student_id,study_day) do update set reviews=excluded.reviews,remembered=excluded.remembered,learned=excluded.learned;

create or replace function public.ws_save_review_day() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.ws_daily_activity(class_id,student_id,study_day,reviews,remembered,learned)
    values(new.class_id,new.student_id,(new.reviewed_at at time zone 'Europe/Berlin')::date,1,
      case when new.answer='remembered' then 1 else 0 end,case when new.learned then 1 else 0 end)
    on conflict(class_id,student_id,study_day) do update set
      reviews=ws_daily_activity.reviews+1,
      remembered=ws_daily_activity.remembered+excluded.remembered,
      learned=ws_daily_activity.learned+excluded.learned;
  return new;
end; $$;
revoke all on function public.ws_save_review_day() from public,anon,authenticated;
drop trigger if exists ws_review_day on public.ws_reviews;
create trigger ws_review_day after insert on public.ws_reviews for each row execute function public.ws_save_review_day();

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
      from (select a.study_day as d from public.ws_daily_activity a where a.class_id=chosen.id and a.student_id=s.student_id) days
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
    select a.study_day as date,sum(a.reviews) as reviews,sum(a.learned) as learned,sum(a.reviews-a.remembered) as again
    from public.ws_daily_activity a where a.class_id=chosen.id and (teacher or a.student_id=viewer)
      and a.study_day>=(now() at time zone 'Europe/Berlin')::date-30
    group by a.study_day
  ) daily;
  select coalesce(jsonb_agg(jsonb_build_object('word_index',w.word_index,'status',w.status,'due_at',w.due_at,'total_reviews',w.total_reviews,'correct_reviews',w.correct_reviews)),'[]'::jsonb)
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
