import hashlib

from fastapi.testclient import TestClient

import app as backend
import db_persistence


def test_guest_sees_only_guest_plans(monkeypatch):
    monkeypatch.setattr(db_persistence, 'snapshot', lambda *_: None)
    monkeypatch.setattr(backend, 'SECRET', 'studio-test-secret')
    monkeypatch.setattr(backend, 'ADMIN_USER', 'admin')
    monkeypatch.setattr(backend, 'ADMIN_PASSWORD', 'admin-test-password')
    monkeypatch.setattr(backend, 'LOGIN_ATTEMPTS', {})
    salt = bytes(range(16))
    digest = hashlib.scrypt(b'test-guest-password', salt=salt, n=2**14, r=8, p=1, dklen=32)
    monkeypatch.setenv('OFFSET_STUDIO_GUEST_PASSWORD_HASH', f'{salt.hex()}:{digest.hex()}')
    origin = 'https://testserver'
    headers = {'Origin': origin}
    admin = TestClient(backend.app, base_url=origin)
    guest = TestClient(backend.app, base_url=origin)
    route = '/api/admin/planner'
    assert admin.post('/api/admin/login', json={'username':'admin','password':'admin-test-password'}).status_code == 200
    assert guest.post('/api/studio/login', headers=headers, json={'username':'gjest','password':'test-guest-password'}).status_code == 200
    assert guest.get('/planner/studio').status_code == 200
    assert guest.get('/planner').status_code == 401
    assert guest.get('/api/admin/me').status_code == 401
    assert guest.get('/api/admin/projects').status_code == 401
    own = admin.post(route, headers=headers, json={'name':'Private'}).json()['id']
    assigned = admin.post(route, headers=headers, json={'name':'Guest plan','for_guest':True}).json()['id']
    try:
        ids = {plan['id'] for plan in guest.get(route).json()['plans']}
        assert assigned in ids and own not in ids
        assert guest.get(f'{route}/{own}/pdf').status_code == 404
        assert guest.put(f'{route}/{own}', headers=headers, json={'name':'Denied'}).status_code == 404
        assert guest.delete(f'{route}/{own}', headers=headers).status_code == 404
        assert guest.put(f'{route}/{assigned}', json={'name':'Invalid origin'}).status_code == 403
        assert guest.put(f'{route}/{assigned}', headers=headers, json={'name':'Guest update'}).status_code == 200
        token_route = route + '/cesium-token'
        assert admin.put(token_route, headers=headers, json={'token':'test-shared-token'}).status_code == 200
        assert guest.get(token_route).json()['token'] == 'test-shared-token'
        assert guest.put(token_route, headers=headers, json={'token':'test-guest-token'}).status_code == 200
        assert guest.get(token_route).json()['token'] == 'test-guest-token'
        assert admin.get(token_route).json()['token'] == 'test-shared-token'
        assert guest.post('/api/studio/logout', headers=headers).status_code == 200
        assert guest.get(route).status_code == 401
    finally:
        for key in (own, assigned):
            admin.delete(f'{route}/{key}', headers=headers)
