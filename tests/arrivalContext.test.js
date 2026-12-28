import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openOrders } from '../src/data.js';
import { LAZY_MEDIA } from '../src/lib/lazyMedia.js';

test('arrival form order availability includes prior trucks from other tabs', () => {
  const orders = [{ type: 'sales', no: 'SO-1', party: 'Example', items: [{ qty: 10 }] }];
  const arrived = { type: 'sales', no: 'A-1', orderRef: 'SO-1', items: [{ planQty: 1 }], arrival: { time: '2026-01-02' } };
  const history = { type: 'sales', no: 'A-2', orderRef: 'SO-1', items: [{ planQty: 8, loadQty: 8 }], loading: { end: '2026-01-01', photo: LAZY_MEDIA }, gateOut: { time: '2026-01-01' } };
  const withContext = openOrders('sales', orders, [arrived, history]);
  assert.equal(withContext[0].toCome, 1);
  assert.equal(openOrders('sales', orders, [arrived])[0].toCome, 9);
});
