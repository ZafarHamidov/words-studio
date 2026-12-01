"""Exercise Supabase Auth and access rules using temporary, isolated test accounts.

Run with the public project configuration available. Synthetic credentials are
written only to the ignored .env.classroom-test for the browser check. Clean up
these exact accounts after the test session with the project admin helper.
"""
from datetime import date, timedelta
import json
import os
from pathlib import Path
import secrets
import sys
import uuid
import requests

ROOT = Path(__file__).resolve().parents[1]
CONFIG = json.loads((ROOT / 'classroom/config.js').read_text(encoding='utf-8').split('Object.freeze(', 1)[1].rsplit(')', 1)[0].strip().rstrip(';'))
BASE = CONFIG['url']
KEY = CONFIG['publishableKey']
actors = {}


def call(actor, name, args=None, expected=200):
    headers = {'apikey': KEY, 'Content-Type': 'application/json'}
    if actor:
        headers['Authorization'] = 'Bearer ' + actors[actor]['access_token']
    response = requests.post(BASE + '/rest/v1/rpc/' + name, headers=headers, json=args or {}, timeout=30)
    assert response.status_code == expected, (name, response.status_code, response.text[:600])
    return response.json()


def review(actor, class_id, word, answer='remembered', event=None):
    return call(actor, 'ws_review', {'p_class_id': class_id, 'p_word_index': word, 'p_answer': answer, 'p_event_id': event or str(uuid.uuid4())})


def main():
    tag = secrets.token_hex(5)
    private = ROOT / '.env.classroom-test'
    reuse = '--reuse' in sys.argv
    confirmed_fixtures = '--confirmed-fixtures' in sys.argv
    service_key = os.environ.get('SUPABASE_SERVICE_ROLE_KEY') if confirmed_fixtures else None
    assert not confirmed_fixtures or service_key, '--confirmed-fixtures requires SUPABASE_SERVICE_ROLE_KEY in the process environment.'
    assert reuse or confirmed_fixtures or not CONFIG.get('emailDeliveryReady'), 'Email confirmation is enabled. Use --confirmed-fixtures to avoid sending test mail.'
    assert reuse or not private.exists(), 'A prior test session exists. Use --reuse or clean it up first.'
    metadata = ROOT / '.tmp/supabase_ops/test-actors.json'
    metadata.parent.mkdir(parents=True, exist_ok=True)
    values = dict(line.split('=', 1) for line in private.read_text().splitlines() if '=' in line) if reuse else {}
    for role, name in [('teacher', 'Test Teacher'), ('student', 'Test Student'), ('student2', 'Other Student'), ('teacher2', 'Other Teacher')]:
        if reuse:
            response = requests.post(BASE + '/auth/v1/token?grant_type=password', headers={'apikey': KEY}, json={'email': values[role.upper() + '_EMAIL'], 'password': values[role.upper() + '_PASSWORD']}, timeout=30)
            assert response.status_code == 200, (role, response.status_code)
            result = response.json()
            actors[role] = {'id': result['user']['id'], 'access_token': result['access_token']}
            continue
        email = f'ws-{role}-{tag}@example.com'
        password = secrets.token_urlsafe(24)
        profile = {'display_name': name, 'role': 'teacher' if role.startswith('teacher') else 'student'}
        if confirmed_fixtures:
            response = requests.post(BASE + '/auth/v1/admin/users', headers={'apikey': service_key, 'Authorization': 'Bearer ' + service_key}, json={
                'email': email, 'password': password, 'email_confirm': True, 'user_metadata': profile}, timeout=30)
            assert response.status_code in (200, 201), (role, response.status_code)
            user = response.json()
            # Record each exact fixture before login so interrupted runs can be cleaned up.
            actors[role] = {'id': user['id'], 'email': email, 'password': password}
            metadata.write_text(json.dumps({key: {'id': value['id'], 'email': value['email']} for key, value in actors.items()}), encoding='utf-8')
            with private.open('a', encoding='utf-8') as output:
                output.write(f'{role.upper()}_EMAIL={email}\n{role.upper()}_PASSWORD={password}\n{role.upper()}_ID={user["id"]}\n')
            response = requests.post(BASE + '/auth/v1/token?grant_type=password', headers={'apikey': KEY}, json={'email': email, 'password': password}, timeout=30)
        else:
            response = requests.post(BASE + '/auth/v1/signup', headers={'apikey': KEY}, json={
                'email': email, 'password': password, 'data': profile}, timeout=30)
        assert response.status_code == 200, (role, response.status_code, response.text[:300])
        result = response.json()
        assert result.get('access_token'), 'Signup did not create an immediate password session'
        actors[role] = {'id': result['user']['id'], 'email': email, 'password': password, 'access_token': result['access_token']}
        if not confirmed_fixtures:
            with private.open('a', encoding='utf-8') as output:
                output.write(f'{role.upper()}_EMAIL={email}\n{role.upper()}_PASSWORD={password}\n{role.upper()}_ID={result["user"]["id"]}\n')
        metadata.write_text(json.dumps({key: {'id': value['id'], 'email': value['email']} for key, value in actors.items()}), encoding='utf-8')
    initial = call('teacher', 'ws_dashboard')
    assert initial['profile']['role'] == 'teacher'
    if not reuse:
        assert initial['class'] is None
    classroom = call('teacher', 'ws_create_class', {'p_name': 'Integration Test Class', 'p_goal': 35})
    class_id = classroom['id']
    call('student', 'ws_join_class', {'p_code': 'NOT-A-CLASS'}, expected=400)
    for actor in ('student', 'student2'):
        joined = call(actor, 'ws_join_class', {'p_code': classroom['join_code']})
        assert joined['id'] == class_id
    forbidden = {'p_class_id': class_id}
    call('teacher2', 'ws_dashboard', forbidden, expected=403)
    call(None, 'ws_dashboard', forbidden, expected=401)
    call('teacher', 'ws_review', {'p_class_id': class_id, 'p_word_index': 1, 'p_answer': 'remembered', 'p_event_id': str(uuid.uuid4())}, expected=403)
    assignment = {'p_class_id': class_id, 'p_title': 'First five words', 'p_start': 1, 'p_count': 5, 'p_due': str(date.today() + timedelta(days=7))}
    call('student', 'ws_create_assignment', assignment, expected=403)
    call('teacher', 'ws_create_assignment', {**assignment, 'p_start': 569}, expected=400)
    call('teacher', 'ws_create_assignment', assignment)
    event = str(uuid.uuid4())
    first = review('student', class_id, 1, event=event)
    assert first['status'] == 'learning'
    duplicate = review('student', class_id, 1, event=event)
    assert duplicate['duplicate'] is True
    assert review('student', class_id, 1)['status'] == 'learned'
    for word in range(2, 6):
        review('student', class_id, word)
        review('student', class_id, word)
    review('student2', class_id, 1, 'again')
    student_state = call('student', 'ws_dashboard', forbidden)
    assert len(student_state['students']) == 1
    assert student_state['students'][0]['id'] == actors['student']['id']
    assert student_state['students'][0]['learned'] == 5
    assert student_state['students'][0]['attempts'] == 10
    assert student_state['students'][0]['correct'] == 10
    assert student_state['students'][0]['weekly'] == 5
    assert student_state['students'][0]['streak'] == 1
    assert student_state['students'][0]['due'] == 0
    assert sum(day['reviews'] for day in student_state['activity']) == 10
    assert sum(day['learned'] for day in student_state['activity']) == 5
    assert sum(day['again'] for day in student_state['activity']) == 0
    assert student_state['assignments'][0]['complete'] == 1
    assert student_state['assignments'][0]['type'] == 'Completed'
    other_state = call('student2', 'ws_dashboard', forbidden)
    assert other_state['assignments'][0]['complete'] == 0
    assert other_state['assignments'][0]['type'] == 'Active'
    teacher_state = call('teacher', 'ws_dashboard', forbidden)
    assert len(teacher_state['students']) == 2
    assignment_report_id=teacher_state['assignments'][0]['id']
    report_args={'p_assignment_id':assignment_report_id}
    call(None,'ws_assignment_progress',report_args,expected=401)
    call('student','ws_assignment_progress',report_args,expected=403)
    call('teacher2','ws_assignment_progress',report_args,expected=403)
    call('teacher','ws_assignment_progress',{'p_assignment_id':str(uuid.uuid4())},expected=403)
    report=call('teacher','ws_assignment_progress',report_args)
    assert report['class_id']==class_id and report['assignment']['count']==5
    report_students={row['id']:row for row in report['students']}
    assert set(report_students)=={actors['student']['id'],actors['student2']['id']}
    assert report_students[actors['student']['id']]['learned']==5
    assert report_students[actors['student']['id']]['learning']==0
    assert report_students[actors['student2']['id']]['learned']==0
    assert report_students[actors['student2']['id']]['learning']==1
    boundary=call('teacher','ws_create_assignment',{**assignment,'p_start':2,'p_count':2,'p_title':'Range check'})
    scoped_report=call('teacher','ws_assignment_progress',{'p_assignment_id':boundary['id']})
    assert next(row for row in scoped_report['students'] if row['id']==actors['student']['id'])['learned']==2
    assert next(row for row in scoped_report['students'] if row['id']==actors['student2']['id'])['learning']==0
    call('teacher','ws_archive_assignment',{'p_assignment_id':boundary['id'],'p_archived':True})
    assert sum(student['correct'] for student in teacher_state['students']) == 10
    assert sum(day['reviews'] for day in teacher_state['activity']) == 11
    assert sum(day['again'] for day in teacher_state['activity']) == 1
    assert sum(s['learned'] for s in teacher_state['students']) == 5
    assert teacher_state['troubleWords'][0]['word_index'] == 1
    # Word-level teacher feedback is scoped to the class and the current learner.
    detail = {'p_class_id': class_id, 'p_student_id': actors['student']['id']}
    saved_words = call('teacher', 'ws_student_words', detail)
    assert len(saved_words) == 5 and all(w['status'] == 'learned' for w in saved_words)
    assert saved_words[0]['attempts'] == 2
    assert call('student', 'ws_student_words', detail) == saved_words
    call('student2', 'ws_student_words', detail, expected=403)
    call('teacher2', 'ws_student_words', detail, expected=403)
    call(None, 'ws_student_words', detail, expected=401)
    profile = call('student', 'ws_update_profile', {'p_name': '  Updated Learner  '})
    assert profile['name'] == 'Updated Learner' and profile['role'] == 'student'
    assert any(s['name'] == 'Updated Learner' for s in call('teacher', 'ws_dashboard', forbidden)['students'])
    call('student', 'ws_update_profile', {'p_name': 'Test Student'})
    assignment_id = teacher_state['assignments'][0]['id']
    edit = {'p_assignment_id': assignment_id, 'p_title': 'Edited first five', 'p_start': 1, 'p_count': 5, 'p_due': assignment['p_due']}
    call('student', 'ws_update_assignment', edit, expected=403)
    call('teacher2', 'ws_update_assignment', edit, expected=403)
    call('teacher', 'ws_update_assignment', {**edit, 'p_start': 569}, expected=400)
    assert call('teacher', 'ws_update_assignment', edit)['title'] == 'Edited first five'
    archive = {'p_assignment_id': assignment_id, 'p_archived': True}
    call('student', 'ws_archive_assignment', archive, expected=403)
    call('teacher2', 'ws_archive_assignment', archive, expected=403)
    call('teacher', 'ws_archive_assignment', archive)
    assert call('student', 'ws_dashboard', forbidden)['assignments'] == []
    archived_state = call('teacher', 'ws_dashboard', forbidden)
    assert archived_state['assignments'][0]['type'] == 'Archived'
    assert call('teacher','ws_assignment_progress',report_args)['assignment']['archived'] is True
    assert sum(s['learned'] for s in archived_state['students']) == 5
    call('teacher', 'ws_archive_assignment', {**archive, 'p_archived': False})
    assert call('student', 'ws_dashboard', forbidden)['assignments'][0]['type'] == 'Completed'
    call('student', 'ws_rotate_join_code', forbidden, expected=403)
    call('teacher2', 'ws_rotate_join_code', forbidden, expected=403)
    replacement = call('teacher', 'ws_rotate_join_code', forbidden)
    assert replacement['join_code'] != classroom['join_code']
    call('student', 'ws_join_class', {'p_code': classroom['join_code']}, expected=400)
    assert call('student', 'ws_join_class', {'p_code': replacement['join_code']})['id'] == class_id
    classroom = replacement
    # Archive is reversible, owner-only, and preserves all historical records.
    archive_class = {'p_class_id': class_id, 'p_archived': True}
    call('student', 'ws_archive_class', archive_class, expected=403)
    call('teacher2', 'ws_archive_class', archive_class, expected=403)
    call(None, 'ws_archive_class', archive_class, expected=401)
    assert call('teacher', 'ws_archive_class', archive_class)['archived'] is True
    archived = call('student', 'ws_dashboard', forbidden)
    assert archived['class']['archived'] is True
    assert next(item for item in archived['classes'] if item['id']==class_id)['archived'] is True
    assert archived['students'][0]['learned'] == 5
    assert len(call('teacher', 'ws_student_words', detail)) == 5
    call('student', 'ws_join_class', {'p_code': classroom['join_code']}, expected=400)
    call('student', 'ws_review', {'p_class_id': class_id, 'p_word_index': 6, 'p_answer': 'remembered', 'p_event_id': str(uuid.uuid4())}, expected=403)
    # A retry of an already saved event is still acknowledged after archiving.
    assert review('student', class_id, 1, event=event)['duplicate'] is True
    call('teacher', 'ws_archive_class', {**archive_class, 'p_archived': False})
    assert call('student', 'ws_dashboard', forbidden)['students'][0]['learned'] == 5
    assert call('student', 'ws_join_class', {'p_code': classroom['join_code']})['id'] == class_id
    assert review('student', class_id, 6)['status'] == 'learning'
    headers = {'apikey': KEY, 'Authorization': 'Bearer ' + actors['student']['access_token']}
    leaked = requests.get(BASE + '/rest/v1/ws_word_progress', headers=headers, params={'student_id': 'eq.' + actors['student2']['id'], 'select': '*'}, timeout=30)
    assert leaked.status_code == 200 and leaked.json() == []
    denied = requests.patch(BASE + '/rest/v1/ws_word_progress', headers=headers, params={'student_id': 'eq.' + actors['student']['id']}, json={'status': 'learned'}, timeout=30)
    assert denied.status_code == 403
    anonymous = requests.get(BASE + '/rest/v1/ws_classes?select=*', headers={'apikey': KEY}, timeout=30)
    assert anonymous.status_code in (401, 403)
    daily = requests.get(BASE + '/rest/v1/ws_daily_activity?select=*', headers=headers, timeout=30)
    assert daily.status_code == 403  # Derived totals are available only through the scoped dashboard.
    overdue = call('teacher', 'ws_create_assignment', {'p_class_id': class_id, 'p_title': 'Overdue words', 'p_start': 100, 'p_count': 5, 'p_due': str(date.today()-timedelta(days=1))})
    overdue_state = next(item for item in call('student', 'ws_dashboard', forbidden)['assignments'] if item['id']==overdue['id'])
    assert overdue_state['type']=='Closed' and overdue_state['complete']==0
    call('teacher', 'ws_archive_assignment', {'p_assignment_id':overdue['id'],'p_archived':True})
    # One stable ID makes a retry safe even if the first response was lost.
    write = {**assignment, 'p_assignment_id':str(uuid.uuid4()), 'p_title':'Teacher guidance', 'p_instructions':'Write five sentences.\nBring them to class.'}
    call(None, 'ws_save_assignment', write, expected=401)
    call('student', 'ws_save_assignment', write, expected=403)
    call('teacher2', 'ws_save_assignment', write, expected=403)
    saved=call('teacher', 'ws_save_assignment', write)
    assert call('teacher', 'ws_save_assignment', write)['id']==saved['id']
    notes=call('student', 'ws_dashboard', forbidden)['assignments']
    assert len([a for a in notes if a['id']==saved['id']])==1
    assert next(a for a in notes if a['id']==saved['id'])['instructions']==write['p_instructions']
    call('teacher', 'ws_save_assignment', {**write,'p_instructions':'x'*1201}, expected=400)
    call('teacher', 'ws_save_assignment', {**write,'p_start':570,'p_count':2}, expected=400)
    legacy={key:value for key,value in write.items() if key not in ('p_class_id','p_instructions')}
    assert call('teacher','ws_update_assignment',legacy)['instructions']==write['p_instructions']
    call('teacher','ws_archive_assignment',{'p_assignment_id':saved['id'],'p_archived':True})
    assert call('teacher','ws_save_assignment',write)['archived'] is True
    second_class=call('teacher','ws_create_class',{'p_name':'Assignment isolation','p_goal':35})
    empty_assignment=call('teacher','ws_create_assignment',{**assignment,'p_class_id':second_class['id'],'p_start':570,'p_count':1})
    assert call('teacher','ws_assignment_progress',{'p_assignment_id':empty_assignment['id']})['students']==[]
    class_write={'p_class_id':str(uuid.uuid4()),'p_name':'  Retry-safe class  ','p_goal':35}
    call(None,'ws_save_class',class_write,expected=401)
    call('student','ws_save_class',class_write,expected=403)
    saved_class=call('teacher','ws_save_class',class_write)
    repeated_class=call('teacher','ws_save_class',class_write)
    assert saved_class['id']==repeated_class['id'] and saved_class['join_code']==repeated_class['join_code']
    assert repeated_class['name']=='Retry-safe class'
    call('teacher2','ws_save_class',{**class_write,'p_name':'Other teacher'},expected=403)
    call('teacher','ws_save_class',{**class_write,'p_goal':101},expected=400)
    call('teacher','ws_save_class',{**class_write,'p_name':'x'},expected=400)
    call('teacher','ws_archive_class',{'p_class_id':saved_class['id'],'p_archived':True})
    assert call('teacher','ws_save_class',class_write)['archived'] is True
    legacy_class=call('teacher','ws_update_class',{'p_class_id':saved_class['id'],'p_name':'Updated archived class','p_goal':40})
    assert legacy_class['archived'] is True and legacy_class['join_code']==saved_class['join_code']
    call('teacher','ws_save_assignment',{**write,'p_class_id':second_class['id']},expected=403)
    call('teacher','ws_archive_class',{'p_class_id':second_class['id'],'p_archived':True})
    with private.open('a', encoding='utf-8') as output:
        output.write(f'CLASS_ID={class_id}\nCLASS_CODE={classroom["join_code"]}\n')
    print('PASS: scoped assignment reports and due counts, retry-safe class and assignment saves, preserved joining codes and archives, cross-user access rules, review summaries, teacher instructions, and legacy compatibility.')


if __name__ == '__main__':
    main()
