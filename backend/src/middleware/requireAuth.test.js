import test from 'node:test';
import assert from 'node:assert/strict';
import requireAuth from './requireAuth.js';

function responseRecorder() {
  return {
    statusCode: 200,
    payload: null,
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.payload = payload; return this; }
  };
}

test('requireAuth rejects requests without an authenticated session', () => {
  const res = responseRecorder();
  let nextCalled = false;
  requireAuth({ session: {} }, res, () => { nextCalled = true; });
  assert.equal(res.statusCode, 401);
  assert.equal(res.payload.error, 'Authentication required');
  assert.equal(nextCalled, false);
});

test('requireAuth rejects requests with no session', () => {
  const res = responseRecorder();
  let nextCalled = false;
  requireAuth({}, res, () => { nextCalled = true; });
  assert.equal(res.statusCode, 401);
  assert.equal(nextCalled, false);
});

test('requireAuth allows an authenticated application session', () => {
  const res = responseRecorder();
  let nextCalled = false;
  requireAuth({ session: { userId: 'user-123' } }, res, () => { nextCalled = true; });
  assert.equal(nextCalled, true);
});
