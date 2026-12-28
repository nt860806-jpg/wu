import { BonusCardGroup, BonusCardGroupEntitlementSnapshot, Order, OrderItem } from '../types';
import { getCampaignStatusKey } from './orderUtils';

const CONFIRMED_STATUSES = new Set<Order['orderStatus']>([
  'procuring', 'ordered', 'shipped_kr', 'warehouse', 'flight_transit',
  'taiwan_customs_sorting', 'taiwan_sorting_completed', 'domestic_shipping',
  'shipment_completed', 'completed', 'confirmed', 'purchased_official',
  'international_transit', 'domestic_sorting', 'shipped',
]);
const TERMINAL_CANCELLATIONS = new Set(['cancelled_unpaid', 'wallet_credited', 'refund_completed']);

export const getBonusBuyerIdentity = (order: Order) =>
  order.email?.trim().toLocaleLowerCase() || order.phone.replace(/\D/g, '') || order.id;

export const hasCompleteBonusCardRanking = (ranking: string[], members: string[]) => {
  const ranked = new Set(ranking);
  return ranking.length === members.length && ranked.size === members.length && members.every(member => ranked.has(member));
};

export const getBonusCardAllocationMode = (choiceMode: 'preference' | 'all_members' | 'sealed', visibility: 'visible' | 'opaque' = 'opaque') =>
  choiceMode === 'sealed' && visibility === 'visible' ? 'preference' : choiceMode;

export const isBonusOrderEligible = (order: Order, artist: string, campaign: string) => {
  const campaignStatus = order.campaignStatuses?.[getCampaignStatusKey(artist, campaign)] || order.orderStatus;
  const paymentConfirmed = order.paymentStatus === 'paid'
    || ((order.paymentChoice === 'cash_on_delivery' || order.paymentMethod === 'cash_on_delivery') && CONFIRMED_STATUSES.has(campaignStatus));
  return CONFIRMED_STATUSES.has(campaignStatus)
    && paymentConfirmed
    && campaignStatus !== 'cancelled'
    && order.orderStatus !== 'cancelled'
    && !TERMINAL_CANCELLATIONS.has(order.cancellationStatus || 'none');
};

export const getEligibleBonusItems = (order: Order, group: BonusCardGroup, artist: string, campaign: string) =>
  order.items.filter(item => item.artist === artist && item.campaign === campaign && group.eligibleProductIds.includes(item.productId));

export interface BonusEntitlementEvent {
  groupId: string;
  buyerId: string;
  orderId: string;
  triggerOrderCreatedAt: string;
  eligibleAmount: number;
  eligibleQuantity: number;
  cumulativeAmountSnapshot: number;
  cumulativeQuantitySnapshot: number;
  previousEarnedQuantitySnapshot: number;
  earnedQuantitySnapshot: number;
  newlyEntitledQuantity: number;
  snapshot: BonusCardGroupEntitlementSnapshot;
}

const qualifyingValue = (items: OrderItem[], group: BonusCardGroup) => {
  if (group.triggerMode === 'quantity') {
    return { eligibleAmount: 0, eligibleQuantity: items.reduce((sum, item) => sum + Math.max(0, item.quantity), 0) };
  }
  const eligibleAmount = items.reduce((sum, item) => {
    const unitPrice = group.thresholdCurrency === 'KRW' ? item.krwPrice : group.thresholdCurrency === 'JPY' ? item.jpyPrice : item.price;
    return sum + Math.max(0, unitPrice || 0) * Math.max(0, item.quantity);
  }, 0);
  return { eligibleAmount, eligibleQuantity: 0 };
};

/** Calculate each threshold crossing against the order that caused it. Existing snapshots
 * are retained when their input and historical rule match, so later rule edits do not
 * rewrite already-recorded entitlement totals. */
export const calculateBonusEntitlementEvents = (
  orders: Order[], group: BonusCardGroup, artist: string, campaign: string,
): BonusEntitlementEvent[] => {
  const eligibleOrders = orders.filter(order => isBonusOrderEligible(order, artist, campaign))
    .map(order => ({ order, items: getEligibleBonusItems(order, group, artist, campaign) }))
    .filter(entry => entry.items.length > 0)
    .sort((a, b) => a.order.createdAt.localeCompare(b.order.createdAt) || a.order.id.localeCompare(b.order.id));
  const state = new Map<string, { amount: number; quantity: number; earned: number }>();
  const events: BonusEntitlementEvent[] = [];
  eligibleOrders.forEach(({ order, items }) => {
    const buyerId = getBonusBuyerIdentity(order);
    const previous = state.get(buyerId) || { amount: 0, quantity: 0, earned: 0 };
    const saved = order.bonusCardGroupEntitlementSnapshots?.[group.id];
    const eventRule = saved?.ruleSnapshot || { threshold: group.threshold, thresholdCurrency: group.thresholdCurrency, quantityStep: group.quantityStep, quantityAward: group.quantityAward };
    const effectiveGroup: BonusCardGroup = { ...group, ...eventRule };
    const current = qualifyingValue(items, effectiveGroup);
    const cumulativeAmount = previous.amount + current.eligibleAmount;
    const cumulativeQuantity = previous.quantity + current.eligibleQuantity;
    const savedWasReversed = Boolean(saved && order.bonusCardGroupEntitlementReversals?.some(reversal => reversal.groupId === group.id && reversal.eventId === `${saved.eventId}:reversal`));
    const snapshotInputsMatch = saved
      && !savedWasReversed
      && saved.groupId === group.id
      && saved.triggerMode === group.triggerMode
      && saved.eligibleAmount === current.eligibleAmount
      && saved.eligibleQuantity === current.eligibleQuantity
      && saved.cumulativeAmountSnapshot === cumulativeAmount
      && saved.cumulativeQuantitySnapshot === cumulativeQuantity
      && saved.previousEarnedQuantitySnapshot === previous.earned;
    const divisor = group.triggerMode === 'quantity' ? Math.max(1, eventRule.quantityStep || 1) : Math.max(1, eventRule.threshold || 0);
    const award = group.triggerMode === 'quantity' ? Math.max(1, eventRule.quantityAward || 1) : 1;
    const earnedAtCurrent = group.triggerMode === 'quantity'
      ? Math.floor(cumulativeQuantity / divisor) * award
      : Math.floor(cumulativeAmount / divisor);
    const newlyEntitled = snapshotInputsMatch ? saved.newlyEntitledQuantity : Math.max(0, earnedAtCurrent - previous.earned);
    const earnedTotal = snapshotInputsMatch ? saved.earnedQuantitySnapshot : previous.earned + newlyEntitled;
    const eventSnapshot: BonusCardGroupEntitlementSnapshot = snapshotInputsMatch ? saved : {
      eventId: savedWasReversed ? `${order.id}:${group.id}:earned:${Date.now()}` : `${order.id}:${group.id}:earned`,
      groupId: group.id,
      groupName: group.name,
      fulfillmentMode: group.fulfillmentMode ?? 'preference',
      triggerOrderCreatedAt: order.createdAt,
      triggerMode: group.triggerMode,
      eligibleAmount: current.eligibleAmount,
      eligibleQuantity: current.eligibleQuantity,
      cumulativeAmountSnapshot: cumulativeAmount,
      cumulativeQuantitySnapshot: cumulativeQuantity,
      previousEarnedQuantitySnapshot: previous.earned,
      earnedQuantitySnapshot: earnedTotal,
      newlyEntitledQuantity: newlyEntitled,
      ruleSnapshot: eventRule,
    };
    events.push({ groupId: group.id, buyerId, orderId: order.id, triggerOrderCreatedAt: order.createdAt,
      eligibleAmount: current.eligibleAmount, eligibleQuantity: current.eligibleQuantity,
      cumulativeAmountSnapshot: eventSnapshot.cumulativeAmountSnapshot,
      cumulativeQuantitySnapshot: eventSnapshot.cumulativeQuantitySnapshot,
      previousEarnedQuantitySnapshot: eventSnapshot.previousEarnedQuantitySnapshot,
      earnedQuantitySnapshot: eventSnapshot.earnedQuantitySnapshot,
      newlyEntitledQuantity: eventSnapshot.newlyEntitledQuantity, snapshot: eventSnapshot });
    state.set(buyerId, { amount: cumulativeAmount, quantity: cumulativeQuantity, earned: earnedTotal });
  });
  return events;
};

export const appendBonusEntitlementReversal = (
  order: Order,
  reason: 'cancelled' | 'refund' | 'return' | 'quantity_changed',
  now = new Date().toISOString(),
): Order => {
  const snapshots = Object.values(order.bonusCardGroupEntitlementSnapshots || {});
  if (!snapshots.length) return order;
  const prior = order.bonusCardGroupEntitlementReversals || [];
  const additions = snapshots.filter(snapshot => !prior.some(event => event.eventId === `${snapshot.eventId}:reversal`))
    .map(snapshot => ({
      eventId: `${snapshot.eventId}:reversal`, groupId: snapshot.groupId, sourceOrderId: order.id,
      reversedEntitlementQuantity: snapshot.newlyEntitledQuantity,
      reversedAmount: snapshot.eligibleAmount,
      reversedEligibleQuantity: snapshot.eligibleQuantity,
      reason, createdAt: now,
    }));
  if (!additions.length) return order;
  const bonusCardGroupChoices = Object.fromEntries(Object.entries(order.bonusCardGroupChoices || {}).map(([groupId, choice]) => [groupId,
    choice.allocationAt ? { ...choice, invalidatedAt: now, invalidationReason: reason, entitlementAnomaly: true, entitlementAnomalyReason: '取消／退款後累計資格可能低於門檻；保留原配卡結果供人工覆核。' } : choice]));
  return { ...order, bonusCardGroupEntitlementReversals: [...prior, ...additions], bonusCardGroupChoices };
};
