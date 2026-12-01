-- Words Studio classroom data. All writes are authorized, narrow RPCs.
begin;
grant usage on schema public to authenticated;
create table if not exists public.ws_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  role text not null check (role in ('teacher','student')),
  created_at timestamptz not null default now()
);
create table if not exists public.ws_classes (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 60),
  weekly_goal integer not null default 35 check (weekly_goal between 5 and 100),
  join_code text not null unique default upper(substr(replace(gen_random_uuid()::text,'-',''),1,10)),
  created_at timestamptz not null default now()
);
create table if not exists public.ws_members (
  class_id uuid not null references public.ws_classes(id) on delete cascade,
  student_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (class_id,student_id)
);
create table if not exists public.ws_assignments (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.ws_classes(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 80),
  start_word smallint not null check (start_word between 1 and 570),
  word_count smallint not null check (word_count between 1 and 570),
  due_date date not null,
  created_at timestamptz not null default now(),
  check (start_word + word_count - 1 <= 570)
);
create table if not exists public.ws_word_progress (
  class_id uuid not null,
  student_id uuid not null,
  word_index smallint not null check (word_index between 1 and 570),
  status text not null default 'learning' check (status in ('learning','learned')),
  success_streak integer not null default 0 check (success_streak >= 0),
  total_reviews integer not null default 0 check (total_reviews >= 0),
  correct_reviews integer not null default 0 check (correct_reviews between 0 and total_reviews),
  last_reviewed_at timestamptz not null default now(),
  learned_at timestamptz,
  due_at timestamptz not null default now(),
  primary key (class_id,student_id,word_index),
  foreign key (class_id,student_id) references public.ws_members(class_id,student_id) on delete cascade
);
create table if not exists public.ws_reviews (
  id uuid primary key,
  class_id uuid not null,
  student_id uuid not null,
  word_index smallint not null check (word_index between 1 and 570),
  answer text not null check (answer in ('again','remembered')),
  learned boolean not null default false,
  reviewed_at timestamptz not null default now(),
  foreign key (class_id,student_id) references public.ws_members(class_id,student_id) on delete cascade
);
create index if not exists ws_classes_teacher on public.ws_classes(teacher_id);
create index if not exists ws_members_student on public.ws_members(student_id);
create index if not exists ws_assignments_class on public.ws_assignments(class_id);
create index if not exists ws_reviews_class_time on public.ws_reviews(class_id,reviewed_at);
create index if not exists ws_reviews_student_time on public.ws_reviews(student_id,class_id,reviewed_at);

create or replace function public.ws_new_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.ws_profiles(id,name,role) values (
    new.id,
    left(coalesce(nullif(trim(new.raw_user_meta_data->>'display_name'),''),nullif(split_part(new.email,'@',1),''),'Learner'),80),
    case when new.raw_user_meta_data->>'role'='teacher' then 'teacher' else 'student' end
  ) on conflict (id) do nothing;
  return new;
end; $$;
drop trigger if exists ws_auth_profile on auth.users;
create trigger ws_auth_profile after insert on auth.users for each row execute function public.ws_new_profile();
revoke all on function public.ws_new_profile() from public,anon,authenticated;

-- Definer helpers avoid mutually recursive class/member RLS policies.
create or replace function public.ws_is_teacher(p_class_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.ws_classes where id=p_class_id and teacher_id=(select auth.uid()));
$$;
create or replace function public.ws_is_member(p_class_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.ws_members where class_id=p_class_id and student_id=(select auth.uid()));
$$;
create or replace function public.ws_can_read_profile(p_user_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_user_id=(select auth.uid()) or exists(
    select 1 from public.ws_members m join public.ws_classes c on c.id=m.class_id
    where m.student_id=p_user_id and c.teacher_id=(select auth.uid())
  );
$$;
revoke all on function public.ws_is_teacher(uuid),public.ws_is_member(uuid),public.ws_can_read_profile(uuid) from public,anon;
grant execute on function public.ws_is_teacher(uuid),public.ws_is_member(uuid),public.ws_can_read_profile(uuid) to authenticated;

alter table public.ws_profiles enable row level security;
alter table public.ws_classes enable row level security;
alter table public.ws_members enable row level security;
alter table public.ws_assignments enable row level security;
alter table public.ws_word_progress enable row level security;
alter table public.ws_reviews enable row level security;
revoke all on public.ws_profiles,public.ws_classes,public.ws_members,public.ws_assignments,public.ws_word_progress,public.ws_reviews from public,anon,authenticated;
grant select on public.ws_profiles,public.ws_classes,public.ws_members,public.ws_assignments,public.ws_word_progress,public.ws_reviews to authenticated;
drop policy if exists ws_profile_read on public.ws_profiles;
create policy ws_profile_read on public.ws_profiles for select to authenticated using (public.ws_can_read_profile(id));
drop policy if exists ws_class_read on public.ws_classes;
create policy ws_class_read on public.ws_classes for select to authenticated using (teacher_id=(select auth.uid()) or public.ws_is_member(id));
drop policy if exists ws_member_read on public.ws_members;
create policy ws_member_read on public.ws_members for select to authenticated using (student_id=(select auth.uid()) or public.ws_is_teacher(class_id));
drop policy if exists ws_assignment_read on public.ws_assignments;
create policy ws_assignment_read on public.ws_assignments for select to authenticated using (public.ws_is_teacher(class_id) or public.ws_is_member(class_id));
drop policy if exists ws_progress_read on public.ws_word_progress;
create policy ws_progress_read on public.ws_word_progress for select to authenticated using (student_id=(select auth.uid()) or public.ws_is_teacher(class_id));
drop policy if exists ws_reviews_read on public.ws_reviews;
create policy ws_reviews_read on public.ws_reviews for select to authenticated using (student_id=(select auth.uid()) or public.ws_is_teacher(class_id));

create or replace function public.ws_create_class(p_name text,p_goal integer default 35) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare result public.ws_classes;
begin
  if auth.uid() is null or not exists(select 1 from public.ws_profiles where id=auth.uid() and role='teacher') then
    raise exception 'Only teachers can create classes' using errcode='42501';
  end if;
  insert into public.ws_classes(teacher_id,name,weekly_goal) values(auth.uid(),trim(p_name),p_goal) returning * into result;
  return to_jsonb(result);
end; $$;
create or replace function public.ws_update_class(p_class_id uuid,p_name text,p_goal integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare result public.ws_classes;
begin
  update public.ws_classes set name=trim(p_name),weekly_goal=p_goal
    where id=p_class_id and teacher_id=auth.uid() returning * into result;
  if result.id is null then raise exception 'Class not found' using errcode='42501'; end if;
  return to_jsonb(result);
end; $$;
create or replace function public.ws_join_class(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare result public.ws_classes;
begin
  if auth.uid() is null or not exists(select 1 from public.ws_profiles where id=auth.uid() and role='student') then
    raise exception 'Use a student account to join a class' using errcode='42501';
  end if;
  select * into result from public.ws_classes where join_code=upper(regexp_replace(p_code,'[^a-zA-Z0-9]','','g'));
  if result.id is null then raise exception 'That class code was not found' using errcode='22023'; end if;
  insert into public.ws_members(class_id,student_id) values(result.id,auth.uid()) on conflict do nothing;
  return jsonb_build_object('id',result.id,'name',result.name);
end; $$;
create or replace function public.ws_create_assignment(p_class_id uuid,p_title text,p_start integer,p_count integer,p_due date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare result public.ws_assignments;
begin
  if not public.ws_is_teacher(p_class_id) then raise exception 'Only the class teacher can assign words' using errcode='42501'; end if;
  insert into public.ws_assignments(class_id,title,start_word,word_count,due_date)
    values(p_class_id,trim(p_title),p_start,p_count,p_due) returning * into result;
  return to_jsonb(result);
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
    from public.ws_assignments a where a.class_id=chosen.id
  ) select coalesce(jsonb_agg(jsonb_build_object('id',id,'title',title,'start',start_word,'count',word_count,'due',due_date,'complete',completed,
      'type',case when total>0 and completed=total then 'Completed' when due_date<(now() at time zone 'Europe/Berlin')::date then 'Closed' else 'Active' end) order by created_at desc),'[]'::jsonb)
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

revoke all on function public.ws_create_class(text,integer),public.ws_update_class(uuid,text,integer),public.ws_join_class(text),public.ws_create_assignment(uuid,text,integer,integer,date),public.ws_review(uuid,integer,text,uuid),public.ws_dashboard(uuid) from public,anon;
grant execute on function public.ws_create_class(text,integer),public.ws_update_class(uuid,text,integer),public.ws_join_class(text),public.ws_create_assignment(uuid,text,integer,integer,date),public.ws_review(uuid,integer,text,uuid),public.ws_dashboard(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
