-- A scoped, on-demand assignment report. No raw review-history scans or new writes.
begin;
create or replace function public.ws_assignment_progress(p_assignment_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare task public.ws_assignments; student_rows jsonb;
begin
  select a.* into task from public.ws_assignments a join public.ws_classes c on c.id=a.class_id
    where a.id=p_assignment_id and c.teacher_id=auth.uid();
  if task.id is null then
    raise exception 'Only the class teacher can view assignment progress' using errcode='42501';
  end if;
  with members as (
    select m.student_id,p.name from public.ws_members m join public.ws_profiles p on p.id=m.student_id
      where m.class_id=task.class_id
  ), progress as (
    select w.student_id,
      count(*) filter(where w.status='learned') as learned,
      count(*) filter(where w.status='learning') as learning,
      count(*) filter(where w.due_at<=now()) as due,
      max(w.last_reviewed_at) as last_at
    from public.ws_word_progress w
    where w.class_id=task.class_id and w.word_index>=task.start_word and w.word_index<task.start_word+task.word_count
    group by w.student_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',m.student_id,'name',m.name,'learned',coalesce(p.learned,0),'learning',coalesce(p.learning,0),
    'due',coalesce(p.due,0),'last_at',p.last_at
  ) order by m.name,m.student_id),'[]'::jsonb) into student_rows
    from members m left join progress p on p.student_id=m.student_id;
  return jsonb_build_object('class_id',task.class_id,'assignment',jsonb_build_object(
    'id',task.id,'title',task.title,'start',task.start_word,'count',task.word_count,'due',task.due_date,
    'archived',task.archived,'instructions',task.instructions
  ),'students',student_rows,'generated_at',now());
end; $$;
revoke all on function public.ws_assignment_progress(uuid) from public,anon;
grant execute on function public.ws_assignment_progress(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
