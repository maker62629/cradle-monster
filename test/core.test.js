import { test } from 'node:test';
import assert from 'node:assert/strict';
import { currentSeason, summarize } from '../worker/lib/stats.js';
import { validKey, newVideoKey } from '../worker/lib/storage.js';
import { localNow } from '../worker/lib/db.js';
import { hashPassword, checkPassword, validatePassword } from '../worker/lib/auth.js';

test('season rolls over in July', () => {
  assert.equal(currentSeason(new Date('2026-12-11')), '2026-27');
  assert.equal(currentSeason(new Date('2027-02-01')), '2026-27');
  assert.equal(currentSeason(new Date('2027-08-01')), '2027-28');
});

test('summarize counts wins, bonus rate, team points and streak', () => {
  const m = (id, result, method, d) => ({ id, result, method, match_date: d, score_for: 0, score_against: 0, takedowns: 1, takedowns_against: 0, escapes: 0, reversals: 0, near_falls: 0 });
  const s = summarize([m(1, 'W', 'FALL', '2026-12-01'), m(2, 'W', 'DEC', '2026-12-02'), m(3, 'L', 'DEC', '2026-12-03'), m(4, 'W', 'MD', '2026-12-04'), m(5, 'W', 'TF', '2026-12-05')]);
  assert.equal(s.wins, 4);
  assert.equal(s.losses, 1);
  assert.equal(s.pins, 1);
  assert.equal(s.bonusRate, 75);
  assert.equal(s.teamPoints, 6 + 3 + 4 + 5);
  assert.equal(s.streak, 'W2');
});

test('video storage keys are server-generated and validated', () => {
  const k = newVideoKey('Match Film.MOV');
  assert.ok(validKey(k));
  assert.match(k, /\.mov$/);
  assert.equal(validKey('../secrets'), false);
  assert.equal(validKey('videos/2026-12/not-a-uuid.mp4'), false);
});

test('localNow formats team wall-clock time', () => {
  assert.match(localNow('America/Chicago'), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
});

test('PBKDF2 passwords verify and reject', async () => {
  const h = await hashPassword('Hawks2026');
  assert.ok(await checkPassword('Hawks2026', h));
  assert.equal(await checkPassword('wrong', h), false);
  assert.equal(validatePassword('short1'), 'Password must be at least 8 characters.');
  assert.equal(validatePassword('longenough1'), null);
});
