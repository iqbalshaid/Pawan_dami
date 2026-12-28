import { test } from 'node:test';
import assert from 'node:assert/strict';
import { containsLazyMedia, LAZY_MEDIA, matchesExceptLazyMedia, restoreLazyMedia } from '../src/lib/lazyMedia.js';

test('detects omitted documents anywhere in nested records', () => {
  assert.equal(containsLazyMedia({ arrival: { billPhoto: LAZY_MEDIA }, reweighs: [] }), true);
  assert.equal(containsLazyMedia({ dispatch: { photos: ['photo', LAZY_MEDIA] } }), true);
  assert.equal(containsLazyMedia({ arrival: { billPhoto: '' }, reweighs: [] }), false);
});

test('restores photos while keeping the current non-photo fields and array order', () => {
  const list = { id: '1', stage: 'OUT', arrival: { billNo: 'new', billPhoto: LAZY_MEDIA }, reweighs: [{ photo: LAZY_MEDIA }] };
  const detail = { id: '1', stage: 'CREATED', arrival: { billNo: 'old', billPhoto: 'data:image/jpeg;base64,abc' }, reweighs: [{ photo: 'data:image/png;base64,xyz' }] };
  assert.deepEqual(restoreLazyMedia(list, detail), {
    id: '1', stage: 'OUT', arrival: { billNo: 'new', billPhoto: 'data:image/jpeg;base64,abc' }, reweighs: [{ photo: 'data:image/png;base64,xyz' }],
  });
  assert.equal(list.arrival.billPhoto, LAZY_MEDIA);
});

test('missing or still-omitted detail stays marked and must not be saved', () => {
  const missing = restoreLazyMedia({ accounts: { billPhoto: LAZY_MEDIA } }, { accounts: {} });
  assert.equal(containsLazyMedia(missing), true);
  assert.equal(containsLazyMedia(restoreLazyMedia([LAZY_MEDIA], [LAZY_MEDIA])), true);
});

test('a concurrently changed or reordered record is not hydrated', () => {
  const list = { reweighs: [{ time: 'first', photo: LAZY_MEDIA }, { time: 'second', photo: LAZY_MEDIA }] };
  const full = { reweighs: [{ time: 'first', photo: 'data:image/jpeg;base64,a' }, { time: 'second', photo: 'data:image/jpeg;base64,b' }] };
  assert.equal(matchesExceptLazyMedia(list, full), true);
  assert.equal(matchesExceptLazyMedia(list, { reweighs: [...full.reweighs].reverse() }), false);
  assert.equal(matchesExceptLazyMedia(list, { reweighs: full.reweighs.slice(0, 1) }), false);
  assert.equal(matchesExceptLazyMedia(list, { reweighs: [{ time: 'first', photo: '' }, full.reweighs[1]] }), false);
});
