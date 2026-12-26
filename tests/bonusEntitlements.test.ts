import test from 'node:test';
import assert from 'node:assert/strict';
import { BonusCardGroup, Order } from '../src/types';
import { appendBonusEntitlementReversal, calculateBonusEntitlementEvents, getBonusCardAllocationMode, hasCompleteBonusCardRanking, isBonusOrderEligible } from '../src/utils/bonusEntitlements';
import { allocateByPreference } from '../src/utils/smartAllocation';

const group: BonusCardGroup = {
  id: 'fans', artist: 'TWICE', campaign: 'MOMO_BOOK', name: 'FANS', triggerMode: 'spend',
  threshold: 40_000, thresholdCurrency: 'KRW', eligibleProductIds: ['book'], setSize: 5,
  reserveSets: 0, members: ['A', 'B', 'C', 'D', 'E'], preferenceRequired: true,
};
const makeOrder = (id: string, createdAt: string, amount: number, overrides: Partial<Order> = {}): Order => ({
  id, createdAt, customerName: id, socialNickname: id, phone: '0912345678', email: 'fan@example.com',
  items: [{ productId: 'book', title: 'Book', artist: 'TWICE', campaign: 'MOMO_BOOK', price: amount, krwPrice: amount, jpyPrice: 0, quantity: 1, imageUrl: '' }],
  subtotal: amount, shippingFee: 0, totalAmount: amount, isDepositOnly: false, depositAmountPaid: amount,
  remainingAmount: 0, paymentMethod: 'atm', paymentStatus: 'paid', shippingMethod: 'other', orderStatus: 'ordered', batchCode: 'TWICE-A',
  ...overrides,
});

test('spend qualification floors 270,000 KRW at 40,000 KRW to six cards', () => {
  const event = calculateBonusEntitlementEvents([makeOrder('o1', '2026-12-24T01:00:00Z', 270_000)], group, 'TWICE', 'MOMO_BOOK')[0];
  assert.equal(event.newlyEntitledQuantity, 6);
  assert.equal(event.earnedQuantitySnapshot, 6);
});

test('cross-order qualification is attached to the later triggering order', () => {
  const yenGroup = { ...group, triggerMode: 'spend' as const, thresholdCurrency: 'JPY' as const, threshold: 10_000 };
  const first = makeOrder('first', '2026-12-20T01:00:00Z', 6_000, { items: [{ ...makeOrder('tmp', 'x', 0).items[0], jpyPrice: 6_000 }] });
  const second = makeOrder('second', '2026-12-21T01:00:00Z', 4_000, { items: [{ ...makeOrder('tmp', 'x', 0).items[0], jpyPrice: 4_000 }] });
  const events = calculateBonusEntitlementEvents([first, second], yenGroup, 'TWICE', 'MOMO_BOOK');
  assert.equal(events[0].newlyEntitledQuantity, 0);
  assert.equal(events[1].newlyEntitledQuantity, 1);
  assert.equal(events[1].orderId, 'second');
  assert.equal(events[1].snapshot.triggerOrderCreatedAt, second.createdAt);
});

test('FANS and MP groups calculate independently for products in the same campaign', () => {
  const fans = { ...group, id: 'fans', eligibleProductIds: ['fans-book'] };
  const mp = { ...group, id: 'mp', eligibleProductIds: ['mp-book'] };
  const order = makeOrder('two-series', '2026-12-22T01:00:00Z', 0, { items: [
    { productId: 'fans-book', title: 'FANS book', artist: 'TWICE', campaign: 'MOMO_BOOK', price: 1, krwPrice: 40_000, quantity: 1, imageUrl: '' },
    { productId: 'mp-book', title: 'MP book', artist: 'TWICE', campaign: 'MOMO_BOOK', price: 1, krwPrice: 40_000, quantity: 1, imageUrl: '' },
  ] });
  assert.equal(calculateBonusEntitlementEvents([order], fans, 'TWICE', 'MOMO_BOOK')[0].newlyEntitledQuantity, 1);
  assert.equal(calculateBonusEntitlementEvents([order], mp, 'TWICE', 'MOMO_BOOK')[0].newlyEntitledQuantity, 1);
});

test('cancelled and unpaid orders do not count toward entitlement', () => {
  const cancelled = makeOrder('cancelled', '2026-12-20T01:00:00Z', 40_000, { orderStatus: 'cancelled' });
  const unpaid = makeOrder('unpaid', '2026-12-21T01:00:00Z', 40_000, { paymentStatus: 'unpaid' });
  assert.equal(isBonusOrderEligible(cancelled, 'TWICE', 'MOMO_BOOK'), false);
  assert.equal(isBonusOrderEligible(unpaid, 'TWICE', 'MOMO_BOOK'), false);
  assert.equal(calculateBonusEntitlementEvents([cancelled, unpaid], group, 'TWICE', 'MOMO_BOOK').length, 0);
  const unconfirmedCod = makeOrder('cod-waiting', '2026-12-22T01:00:00Z', 40_000, { paymentChoice: 'cash_on_delivery', paymentMethod: 'cash_on_delivery', paymentStatus: 'unpaid', orderStatus: 'order_created' });
  const confirmedCod = makeOrder('cod-confirmed', '2026-12-23T01:00:00Z', 40_000, { paymentChoice: 'cash_on_delivery', paymentMethod: 'cash_on_delivery', paymentStatus: 'unpaid', orderStatus: 'ordered' });
  assert.equal(isBonusOrderEligible(unconfirmedCod, 'TWICE', 'MOMO_BOOK'), false);
  assert.equal(isBonusOrderEligible(confirmedCod, 'TWICE', 'MOMO_BOOK'), true);
});

test('cancellation keeps an idempotent reversal and invalidates any assigned cards', () => {
  const qualifying = makeOrder('cancel-me', '2026-12-20T01:00:00Z', 40_000, {
    bonusCardGroupChoices: { fans: { groupName: 'FANS', entitledQuantity: 1, mode: 'preference', memberOrder: ['A', 'B', 'C', 'D', 'E'], receivedMembers: ['A'], allocationAt: '2026-12-22T00:00:00Z' } },
  });
  const snapshot = calculateBonusEntitlementEvents([qualifying], group, 'TWICE', 'MOMO_BOOK')[0].snapshot;
  const withSnapshot = { ...qualifying, bonusCardGroupEntitlementSnapshots: { fans: snapshot } };
  const cancelled = appendBonusEntitlementReversal({ ...withSnapshot, orderStatus: 'cancelled' }, 'cancelled');
  const repeated = appendBonusEntitlementReversal(cancelled, 'cancelled');
  assert.equal(cancelled.bonusCardGroupEntitlementReversals?.length, 1);
  assert.equal(repeated.bonusCardGroupEntitlementReversals?.length, 1);
  assert.equal(cancelled.bonusCardGroupChoices?.fans.receivedMembers?.length, 0);
  assert.ok(cancelled.bonusCardGroupChoices?.fans.invalidatedAt);
  assert.equal(calculateBonusEntitlementEvents([cancelled], group, 'TWICE', 'MOMO_BOOK').length, 0);
});

test('cancelling an earlier order removes its amount from later cumulative snapshots', () => {
  const first = makeOrder('first-20k', '2026-12-20T01:00:00Z', 20_000);
  const trigger = makeOrder('trigger-20k', '2026-12-21T01:00:00Z', 20_000);
  const triggerEvent = calculateBonusEntitlementEvents([first, trigger], group, 'TWICE', 'MOMO_BOOK')[1];
  assert.equal(triggerEvent.newlyEntitledQuantity, 1);
  const savedTrigger = { ...trigger, bonusCardGroupEntitlementSnapshots: { fans: triggerEvent.snapshot } };
  const cancelledFirst = { ...first, orderStatus: 'cancelled' as const };
  const recalculated = calculateBonusEntitlementEvents([cancelledFirst, savedTrigger], group, 'TWICE', 'MOMO_BOOK');
  assert.equal(recalculated[0].orderId, 'trigger-20k');
  assert.equal(recalculated[0].newlyEntitledQuantity, 0);
});

test('partial quantity changes create a reversal and recompute the affected trigger order', () => {
  const original = makeOrder('partial', '2026-12-22T01:00:00Z', 40_000, { bonusCardGroupChoices: { fans: { groupName: 'FANS', entitledQuantity: 1, mode: 'preference', memberOrder: ['A', 'B', 'C', 'D', 'E'], receivedMembers: ['A'], allocationAt: '2026-12-23T00:00:00Z' } } });
  const snapshot = calculateBonusEntitlementEvents([original], group, 'TWICE', 'MOMO_BOOK')[0].snapshot;
  const reduced = { ...original, items: [{ ...original.items[0], krwPrice: 20_000 }], bonusCardGroupEntitlementSnapshots: { fans: snapshot } };
  const adjusted = appendBonusEntitlementReversal(reduced, 'quantity_changed');
  assert.equal(adjusted.bonusCardGroupEntitlementReversals?.[0].reason, 'quantity_changed');
  assert.equal(calculateBonusEntitlementEvents([adjusted], group, 'TWICE', 'MOMO_BOOK')[0].newlyEntitledQuantity, 0);
});

test('quantity trigger accumulates only selected products and floors by item step', () => {
  const quantityGroup = { ...group, triggerMode: 'quantity' as const, threshold: undefined, quantityStep: 3, quantityAward: 2, eligibleProductIds: ['book'] };
  const first = makeOrder('q1', '2026-12-20T01:00:00Z', 1, { items: [{ ...makeOrder('tmp', 'x', 0).items[0], quantity: 2 }] });
  const second = makeOrder('q2', '2026-12-21T01:00:00Z', 1, { items: [{ ...makeOrder('tmp', 'x', 0).items[0], quantity: 1 }] });
  const events = calculateBonusEntitlementEvents([first, second], quantityGroup, 'TWICE', 'MOMO_BOOK');
  assert.equal(events[0].newlyEntitledQuantity, 0);
  assert.equal(events[1].newlyEntitledQuantity, 2);
  assert.equal(events[1].orderId, 'q2');
});

test('full ranking requires every member once, independent of entitled quantity', () => {
  assert.equal(hasCompleteBonusCardRanking(['A', 'B', 'C', 'D', 'E'], group.members), true);
  assert.equal(hasCompleteBonusCardRanking(['A'], group.members), false);
  assert.equal(hasCompleteBonusCardRanking(['A', 'A', 'C', 'D', 'E'], group.members), false);
});

test('transparent sealed packages join the same chronological allocation queue; opaque packages stay random', () => {
  assert.equal(getBonusCardAllocationMode('sealed', 'visible'), 'preference');
  assert.equal(getBonusCardAllocationMode('sealed', 'opaque'), 'sealed');
  const result = allocateByPreference(['A', 'B'], { A: 1, B: 1 }, [
    { key: 'open-earlier', createdAt: '2026-12-20T00:00:00Z', quota: 1, preferences: ['A', 'B'], mode: 'preference' },
    { key: 'sealed-visible-later', createdAt: '2026-12-21T00:00:00Z', quota: 1, preferences: ['A', 'B'], mode: getBonusCardAllocationMode('sealed', 'visible') },
  ]);
  assert.deepEqual(result.assigned, { 'open-earlier': ['A'], 'sealed-visible-later': ['B'] });
});

test('post-set extra cards return to chronological single-card rounds', () => {
  const result = allocateByPreference(['A', 'B', 'C', 'D', 'E'], { A: 2, B: 2, C: 1, D: 1, E: 1 }, [
    { key: 'early', createdAt: '2026-12-20T00:00:00Z', quota: 7, preferences: ['A', 'B', 'C', 'D', 'E'], mode: 'preference' },
    { key: 'later', createdAt: '2026-12-21T00:00:00Z', quota: 1, preferences: ['A', 'B', 'C', 'D', 'E'], mode: 'preference' },
  ], { setSize: 5, prioritizeCompleteSet: true });
  assert.equal(result.assigned.early.length, 6);
  assert.equal(result.assigned.later.length, 1);
  assert.equal(result.assigned.later[0], 'B');
});

test('trying a set does not guarantee a complete set when one member is out of stock', () => {
  const result = allocateByPreference(['A', 'B', 'C', 'D', 'E'], { A: 1, B: 1, C: 1, D: 1, E: 0 }, [
    { key: 'try-set', createdAt: '2026-12-20T00:00:00Z', quota: 5, preferences: ['A', 'B', 'C', 'D', 'E'], preferSet: true, mode: 'preference' },
  ], { setSize: 5, attemptPartialSet: true });
  assert.equal(result.assigned['try-set'].length, 4);
  assert.deepEqual(result.incompleteSets, ['try-set']);
  assert.equal(result.shortfall['try-set'], 1);
});
