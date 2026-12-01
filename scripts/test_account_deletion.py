"""Verify self-deletion using disposable accounts; never send test email.

Requires SUPABASE_SERVICE_ROLE_KEY and SUPABASE_ACCESS_TOKEN in the process environment. Every created
fixture is recorded in memory and removed by exact ID/email in finally.
"""
import json
from datetime import date,timedelta
import os
from pathlib import Path
import secrets
import uuid

import requests

ROOT = Path(__file__).resolve().parents[1]
CONFIG = json.loads((ROOT / 'classroom/config.js').read_text(encoding='utf-8').split('Object.freeze(', 1)[1].rsplit(')', 1)[0].strip().rstrip(';'))
BASE = CONFIG['url']
PUBLIC = {'apikey': CONFIG['publishableKey']}


def main():
    service_key = os.environ.get('SUPABASE_SERVICE_ROLE_KEY')
    assert service_key, 'SUPABASE_SERVICE_ROLE_KEY must be supplied in the process environment.'
    management_token = os.environ.get('SUPABASE_ACCESS_TOKEN')
    assert management_token, 'SUPABASE_ACCESS_TOKEN is required for read-only cascade verification.'
    private = {'apikey': service_key, 'Authorization': 'Bearer ' + service_key}
    management = {'Authorization': 'Bearer ' + management_token}
    project_ref = BASE.split('://', 1)[1].split('.', 1)[0]
    fixtures = {}
    tag = secrets.token_hex(5)

    def checked(response, statuses=(200,)):
        assert response.status_code in statuses, (response.status_code, response.json().get('code'))
        return response.json()

    def rpc(actor, name, args=None, statuses=(200,)):
        headers = {**PUBLIC, 'Authorization': 'Bearer ' + fixtures[actor]['access_token']} if actor else PUBLIC
        return checked(requests.post(BASE + '/rest/v1/rpc/' + name, headers=headers, json=args or {}, timeout=30), statuses)

    def rows(table, **params):
        # Application tables deliberately do not grant unrestricted REST reads,
        # including the private daily summary. Inspect only our exact fixtures.
        assert table in ('ws_profiles','ws_members','ws_word_progress','ws_reviews','ws_daily_activity','ws_classes','ws_assignments')
        filters = []
        for field, value in params.items():
            assert field in ('id','student_id','class_id') and value.startswith('eq.')
            filters.append(f"{field} = '{uuid.UUID(value[3:])}'::uuid")
        assert filters
        query = 'select * from public.' + table + ' where ' + ' and '.join(filters)
        return checked(requests.post('https://api.supabase.com/v1/projects/' + project_ref + '/database/query', headers=management, json={'query':query,'read_only':True}, timeout=30), (200, 201))

    def login(actor):
        value = fixtures[actor]
        return requests.post(BASE + '/auth/v1/token?grant_type=password', headers=PUBLIC, json={'email': value['email'], 'password': value['password']}, timeout=30)

    try:
        for actor in ('teacher', 'other_teacher', 'student', 'other_student'):
            email = f'ws-delete-{actor}-{tag}@example.com'
            password = secrets.token_urlsafe(27)
            user = checked(requests.post(BASE + '/auth/v1/admin/users', headers=private, json={
                'email': email, 'password': password, 'email_confirm': True,
                'user_metadata': {'display_name': 'Account Deletion Test', 'role': 'teacher' if 'teacher' in actor else 'student'}}, timeout=30), (200, 201))
            fixtures[actor] = {'id': user['id'], 'email': email, 'password': password}
            fixtures[actor]['access_token'] = checked(login(actor))['access_token']

        classes = []
        for actor in ('teacher', 'teacher', 'other_teacher'):
            classroom = rpc(actor, 'ws_create_class', {'p_name': 'Deletion Test Class', 'p_goal': 35})
            classes.append(classroom)
            rpc(actor, 'ws_create_assignment', {'p_class_id': classroom['id'], 'p_title': 'Deletion Test Assignment', 'p_start': 1, 'p_count': 5, 'p_due': str(date.today()+timedelta(days=7))})
            for learner in ('student', 'other_student'):
                rpc(learner, 'ws_join_class', {'p_code': classroom['join_code']})
                rpc(learner, 'ws_review', {'p_class_id': classroom['id'], 'p_word_index': 1, 'p_answer': 'remembered', 'p_event_id': str(uuid.uuid4())})

        rpc(None, 'ws_delete_account', {'p_confirmation': 'DELETE'}, (401, 403))
        rpc('student', 'ws_delete_account', {'p_confirmation': 'delete'}, (400,))
        rpc('student', 'ws_delete_account', {'p_confirmation': 'DELETE', 'p_user_id': fixtures['other_student']['id']}, (400, 404))

        # A real recovery session cannot bypass the fresh-password requirement.
        recovery = checked(requests.post(BASE + '/auth/v1/admin/generate_link', headers=private, json={'type': 'recovery', 'email': fixtures['student']['email']}, timeout=30))
        session = checked(requests.post(BASE + '/auth/v1/verify', headers=PUBLIC, json={'type': 'recovery', 'token_hash': recovery['hashed_token']}, timeout=30))
        password_token = fixtures['student']['access_token']
        fixtures['student']['access_token'] = session['access_token']
        rpc('student', 'ws_delete_account', {'p_confirmation': 'DELETE'}, (403,))
        fixtures['student']['access_token'] = password_token
        assert len(rows('ws_profiles', id='eq.' + fixtures['student']['id'])) == 1
        print('PASS: anonymous, wrong-confirmation, other-user targeting, and recovery-only deletion are blocked.', flush=True)

        # Reauthenticate just before deletion, as the real UI does.
        signed_in = checked(login('student'))
        fixtures['student']['access_token'] = signed_in['access_token']
        assert rpc('student', 'ws_delete_account', {'p_confirmation': 'DELETE'})['deleted'] is True
        assert login('student').status_code == 400
        for table, field in (('ws_profiles', 'id'), ('ws_members', 'student_id'), ('ws_word_progress', 'student_id'), ('ws_reviews', 'student_id'), ('ws_daily_activity', 'student_id')):
            assert rows(table, **{field: 'eq.' + fixtures['student']['id']}) == [], table
        assert len(rows('ws_members', student_id='eq.' + fixtures['other_student']['id'])) == 3
        assert len(rows('ws_reviews', student_id='eq.' + fixtures['other_student']['id'])) == 3
        rpc('student', 'ws_dashboard', statuses=(400,))
        rpc('student', 'ws_join_class', {'p_code': classes[0]['join_code']}, (403,))
        refreshed = requests.post(BASE + '/auth/v1/token?grant_type=refresh_token', headers=PUBLIC, json={'refresh_token': signed_in['refresh_token']}, timeout=30)
        assert refreshed.status_code in (400, 401)
        assert rpc('student', 'ws_delete_account', {'p_confirmation': 'DELETE'})['deleted'] is True  # Safe retry after a lost response.
        print('PASS: student identity, learning records, and refresh access removed; other students and classes preserved.', flush=True)

        fixtures['teacher']['access_token'] = checked(login('teacher'))['access_token']
        assert rpc('teacher', 'ws_delete_account', {'p_confirmation': 'DELETE'})['deleted'] is True
        assert login('teacher').status_code == 400
        for classroom in classes[:2]:
            for table in ('ws_classes', 'ws_assignments', 'ws_members', 'ws_reviews', 'ws_word_progress', 'ws_daily_activity'):
                assert rows(table, **{('id' if table == 'ws_classes' else 'class_id'): 'eq.' + classroom['id']}) == [], table
        remaining = rpc('other_student', 'ws_dashboard', {'p_class_id': classes[2]['id']})
        assert len(remaining['classes']) == 1 and remaining['students'][0]['attempts'] == 1
        assert len(rows('ws_profiles', id='eq.' + fixtures['other_student']['id'])) == 1
        assert rpc('other_teacher', 'ws_dashboard', {'p_class_id': classes[2]['id']})['class']['id'] == classes[2]['id']
        rpc('teacher', 'ws_create_class', {'p_name': 'No longer allowed', 'p_goal': 35}, (403,))
        print('PASS: teacher deletion removes every owned class; student accounts and unrelated class progress survive.', flush=True)
    finally:
        for actor in fixtures.values():
            assert actor['email'].startswith('ws-delete-') and actor['email'].endswith('@example.com')
            url = BASE + '/auth/v1/admin/users/' + actor['id']
            response = requests.get(url, headers=private, timeout=30)
            if response.status_code == 404:
                continue
            user = checked(response)
            assert user['id'] == actor['id'] and user['email'] == actor['email']
            requests.delete(url, headers=private, timeout=30).raise_for_status()
        print('Cleaned up the exact disposable account-deletion fixtures.', flush=True)


if __name__ == '__main__':
    main()
