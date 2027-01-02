import test from 'node:test';
import assert from 'node:assert/strict';
import type { BonusCardGroup, Order } from '../types';
import { calculateBonusEntitlementEvents, isBonusOrderEligible, recalculateBonusEntitlementsAfterItemCancellation } from './bonusEntitlements';
import { allocateByPreference } from './smartAllocation';

const artist = 'TWICE';
const campaign = 'test-campaign';
const group: BonusCardGroup = {
  id: 'test-group', name: 'test', artist, campaign, triggerMode: 'spend', threshold: 10_000,
  thresholdCurrency: 'JPY', eligibleProductIds: ['eligible'], setSize: 9, reserveSets: 0, members: ['A', 'B'],
};
const makeOrder = (id: string, amount: number, createdAt: string, changes: Partial<Order> = {}): Order => ({
  id, createdAt, customerName: id, phone: '09000000000', socialNickname: id, email: 'member@example.com',
  campaign, items: [{ productId: 'eligible', title: 'eligible', artist, campaign, quantity: 1, price: 0, jpyPrice: amount, imageUrl: '' }],
  subtotal: amount, shippingFee: 200, totalAmount: amount + 200, isDepositOnly: false, depositAmountPaid: amount,
  remainingAmount: 0, paymentMethod: 'atm', paymentChoice: 'transfer', paymentStatus: 'unpaid',
  shippingMethod: 'other', orderStatus: 'order_created', batchCode: 'test', ...changes,
});

test('created orders count before payment verification and cross-order remainder is retained', () => {
  const events = calculateBonusEntitlementEvents([
    makeOrder('one', 15_400, '2027-01-01T10:00:00Z'),
    makeOrder('two', 17_800, '2027-01-01T11:00:00Z'),
  ], group, artist, campaign);
  assert.deepEqual(events.map(event => [event.cumulativeAmountSnapshot, event.earnedQuantitySnapshot, event.newlyEntitledQuantity]), [[15_400, 1, 1], [33_200, 3, 2]]);
});

test('threshold crossings remain incremental across multiple orders', () => {
  const fortyK = { ...group, threshold: 40_000 };
  const events = calculateBonusEntitlementEvents([
    makeOrder('one', 45_000, '2027-01-01T10:00:00Z'),
    makeOrder('two', 35_000, '2027-01-01T11:00:00Z'),
  ], fortyK, artist, campaign);
  assert.deepEqual(events.map(event => event.newlyEntitledQuantity), [1, 1]);
  const three = calculateBonusEntitlementEvents([
    makeOrder('one', 40_000, '2027-01-01T10:00:00Z'),
    makeOrder('two', 40_000, '2027-01-01T11:00:00Z'),
    makeOrder('three', 40_000, '2027-01-01T12:00:00Z'),
  ], fortyK, artist, campaign);
  assert.deepEqual(three.map(event => event.newlyEntitledQuantity), [1, 1, 1]);
});

test('cancelled orders do not count; other campaign and bonus-group products are isolated', () => {
  const cancelled = makeOrder('cancelled', 50_000, '2027-01-01T10:00:00Z', { orderStatus: 'cancelled' });
  assert.equal(isBonusOrderEligible(cancelled, artist, campaign), false);
  const unrelated = makeOrder('unrelated', 50_000, '2027-01-01T10:00:00Z', { items: [{ productId: 'other', title: 'other', artist, campaign, quantity: 1, price: 0, jpyPrice: 50_000, imageUrl: '' }] });
  assert.equal(calculateBonusEntitlementEvents([unrelated], group, artist, campaign).length, 0);
});

test('each item cancellation resolution keeps remaining order lines eligible, whole-order cancellation excludes all', () => {
  const resolutionStates = ['cancelled_unpaid', 'awaiting_choice', 'wallet_credited', 'refund_contact_requested', 'refund_completed'] as const;
  let baselineEventId = '';
  let previousSnapshot: ReturnType<typeof calculateBonusEntitlementEvents>[number]['snapshot'] | undefined;
  for (const cancellationStatus of resolutionStates) {
    const partial = makeOrder('partial-state-transition', 0, '2027-01-01T10:00:00Z', {
      cancellationStatus,
      ...(previousSnapshot ? { bonusCardGroupEntitlementSnapshots: { [group.id]: previousSnapshot } } : {}),
      items: [{ productId: 'eligible', title: 'remaining line', artist, campaign, quantity: 1, price: 0, jpyPrice: 10_000, imageUrl: '' }],
      cancelledItems: [{ requestId: cancellationStatus, item: { productId: 'eligible', title: 'cancelled line', artist, campaign, quantity: 1, price: 0, jpyPrice: 10_000, imageUrl: '' }, walletCreditAmount: 0, cancelledAt: '2027-01-01T09:00:00Z', cancelledBy: 'test', resolutionStatus: cancellationStatus }],
    });
    const partialEvent = calculateBonusEntitlementEvents([partial], group, artist, campaign)[0];
    assert.equal(partialEvent?.eligibleAmount, 10_000, `${cancellationStatus} partial`);
    assert.equal(partialEvent?.newlyEntitledQuantity, 1, `${cancellationStatus} partial award`);
    if (!baselineEventId) baselineEventId = partialEvent!.snapshot.eventId;
    else assert.equal(partialEvent?.snapshot.eventId, baselineEventId, `${cancellationStatus} state transition must not add a new award`);
    previousSnapshot = partialEvent!.snapshot;
    const whole = { ...partial, id: `whole-${cancellationStatus}`, orderStatus: 'cancelled' as const, items: [] };
    assert.equal(calculateBonusEntitlementEvents([whole], group, artist, campaign).length, 0, `${cancellationStatus} whole`);
  }
});

test('removed eligible line lowers entitlement; a below-next-threshold reduction preserves it', () => {
  const first = makeOrder('one', 25_000, '2027-01-01T10:00:00Z', { items: [{ productId: 'eligible', title: 'eligible', artist, campaign, quantity: 1, price: 0, jpyPrice: 19_000, imageUrl: '' }] });
  const second = makeOrder('two', 0, '2027-01-01T11:00:00Z', { items: [{ productId: 'eligible', title: 'eligible', artist, campaign, quantity: 1, price: 0, jpyPrice: 0, imageUrl: '' }] });
  const events = calculateBonusEntitlementEvents([first, second], group, artist, campaign);
  assert.equal(events[0].earnedQuantitySnapshot, 1);
  const unchanged = calculateBonusEntitlementEvents([
    makeOrder('one', 25_000, '2027-01-01T10:00:00Z', { items: [{ productId: 'eligible', title: 'eligible', artist, campaign, quantity: 1, price: 0, jpyPrice: 22_000, imageUrl: '' }] }),
  ], group, artist, campaign);
  assert.equal(unchanged[0].earnedQuantitySnapshot, 2);
});

test('same full preference softly avoids the member assigned on the earlier trigger', () => {
  const members = ['A', 'B', 'C', 'D', 'E'];
  const result = allocateByPreference(members, { A: 1, B: 1, C: 1, D: 1, E: 1 }, [
    { key: 'first', createdAt: '2027-01-01T10:00:00Z', quota: 1, preferences: members },
    { key: 'second', createdAt: '2027-01-01T11:00:00Z', quota: 1, preferences: members, avoidMembers: ['A'] },
  ], { setSize: 5 });
  assert.deepEqual(result.assigned, { first: ['A'], second: ['B'] });
});

test('recalculating unchanged inputs keeps the event id stable and never adds another entitlement', () => {
  const initial = makeOrder('same', 12_000, '2027-01-01T10:00:00Z');
  const first = calculateBonusEntitlementEvents([initial], group, artist, campaign)[0];
  const stored = { ...initial, bonusCardGroupEntitlementSnapshots: { [group.id]: first.snapshot } };
  const repeated = calculateBonusEntitlementEvents([stored], group, artist, campaign)[0];
  assert.equal(repeated.newlyEntitledQuantity, first.newlyEntitledQuantity);
  assert.equal(repeated.snapshot.eventId, first.snapshot.eventId);
});

test('quantity mode retains cross-order remainder and reclaims a cancelled unit', () => {
  const quantityGroup = { ...group, triggerMode: 'quantity' as const, quantityStep: 2, quantityAward: 1, threshold: undefined };
  const first = makeOrder('one', 0, '2027-01-01T10:00:00Z', { items: [{ productId: 'eligible', title: 'eligible', artist, campaign, quantity: 1, price: 0, imageUrl: '' }] });
  const second = makeOrder('two', 0, '2027-01-01T11:00:00Z', { items: [{ productId: 'eligible', title: 'eligible', artist, campaign, quantity: 1, price: 0, imageUrl: '' }] });
  const events = calculateBonusEntitlementEvents([first, second], quantityGroup, artist, campaign);
  assert.deepEqual(events.map(event => event.newlyEntitledQuantity), [0, 1]);
  const afterPartialCancellation = calculateBonusEntitlementEvents([first], quantityGroup, artist, campaign);
  assert.equal(afterPartialCancellation[0].cumulativeQuantitySnapshot, 1);
  assert.equal(afterPartialCancellation[0].earnedQuantitySnapshot, 0);
});

test('partial cancellation keeps already allocated cards visible pending confirmation and recalculates later orders', () => {
  const threshold = { ...group, threshold: 10_000 };
  const first = makeOrder('first', 0, '2027-01-01T10:00:00Z', {
    items: [
      { productId: 'eligible', title: 'remaining', artist, campaign, quantity: 1, price: 0, jpyPrice: 19_000, imageUrl: '' },
      { productId: 'eligible', title: 'cancelled', artist, campaign, quantity: 1, price: 0, jpyPrice: 6_000, imageUrl: '' },
    ],
    bonusCardGroupChoices: { [threshold.id]: { groupName: threshold.name, artist, campaign, entitledQuantity: 2, mode: 'preference', memberOrder: ['A', 'B'], receivedMembers: ['A', 'B'], allocationAt: '2027-01-01T12:00:00Z' } },
  });
  const later = makeOrder('later', 5_000, '2027-01-01T11:00:00Z', { bonusCardGroupChoices: { [threshold.id]: { groupName: threshold.name, artist, campaign, entitledQuantity: 0, mode: 'preference', memberOrder: ['B', 'A'] } } });
  const savedEvents = calculateBonusEntitlementEvents([first, later], threshold, artist, campaign);
  const withSnapshots = [first, later].map(order => ({ ...order, bonusCardGroupEntitlementSnapshots: { [threshold.id]: savedEvents.find(event => event.orderId === order.id)!.snapshot } }));
  const reducedFirst = { ...withSnapshots[0], items: [withSnapshots[0].items[0]] };
  const result = recalculateBonusEntitlementsAfterItemCancellation(withSnapshots, [reducedFirst, withSnapshots[1]], [{ group: threshold, artist, campaign }], '2027-01-02T00:00:00Z');
  const recalculatedFirst = result.orders.find(order => order.id === 'first')!;
  const recalculatedLater = result.orders.find(order => order.id === 'later')!;
  assert.deepEqual(recalculatedFirst.bonusCardGroupChoices?.[threshold.id]?.receivedMembers, ['A', 'B']);
  assert.equal(recalculatedFirst.bonusCardGroupChoices?.[threshold.id]?.pendingEntitlementReview?.proposedEntitledQuantity, 1);
  assert.equal(recalculatedLater.bonusCardGroupChoices?.[threshold.id]?.entitledQuantity, 1);
  assert.equal(result.pendingReviewOrderIds.includes('first'), true);
});

test('cancelled full order recalculation reverses entitlement and repeated recalculation does not re-award', () => {
  const threshold = { ...group, threshold: 10_000 };
  const original = makeOrder('cancel-me', 12_000, '2027-01-01T10:00:00Z');
  const originalEvent = calculateBonusEntitlementEvents([original], threshold, artist, campaign)[0];
  const saved = { ...original, bonusCardGroupEntitlementSnapshots: { [threshold.id]: originalEvent.snapshot } };
  const cancelled = { ...saved, orderStatus: 'cancelled' as const, items: [] };
  const firstPass = recalculateBonusEntitlementsAfterItemCancellation([saved], [cancelled], [{ group: threshold, artist, campaign }], '2027-01-02T00:00:00Z').orders[0];
  const secondPass = recalculateBonusEntitlementsAfterItemCancellation([firstPass], [firstPass], [{ group: threshold, artist, campaign }], '2027-01-02T00:01:00Z').orders[0];
  assert.equal(firstPass.bonusCardGroupEntitlementReversals?.length, 1);
  assert.equal(secondPass.bonusCardGroupEntitlementReversals?.length, 1);
  assert.equal(secondPass.bonusCardGroupEntitlementSnapshots?.[threshold.id], undefined);
  assert.equal(calculateBonusEntitlementEvents([cancelled], threshold, artist, campaign).length, 0);
});
