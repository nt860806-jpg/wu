import { BonusCardGroup, BonusCardGroupEntitlementSnapshot, Order, OrderItem } from '../types';
import { getCampaignStatusKey } from './orderUtils';

/** Explicit allowlist: only created, non-void orders participate. Payment reconciliation
 * is an accounting workflow and must not change qualification order or totals. */
export const BONUS_COUNTING_ORDER_STATUSES = new Set<Order['orderStatus']>([
  'order_created', 'pending_payment', 'payment_verifying', 'paid_verifying',
  'procuring', 'ordered', 'shipped_kr', 'warehouse', 'flight_transit',
  'taiwan_customs_sorting', 'taiwan_sorting_completed', 'domestic_shipping',
  'shipment_completed', 'completed', 'confirmed', 'purchased_official',
  'international_transit', 'domestic_sorting', 'shipped',
]);
export const BONUS_EXCLUDED_CANCELLATION_STATES = new Set<NonNullable<Order['cancellationStatus']>>([
  'cancelled_unpaid', 'awaiting_choice', 'wallet_credited', 'refund_contact_requested', 'refund_completed',
]);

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
  return BONUS_COUNTING_ORDER_STATUSES.has(campaignStatus)
    && BONUS_COUNTING_ORDER_STATUSES.has(order.orderStatus)
    // Per-item cancellation states live under cancelledItems and do not void the
    // remaining lines. Top-level cancellation state only excludes the order once
    // its whole campaign/order has been cancelled (normally orderStatus=cancelled).
    && (!BONUS_EXCLUDED_CANCELLATION_STATES.has(order.cancellationStatus || 'none') || order.items.length > 0);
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

export interface BonusEntitlementDelta {
  orderId: string;
  previous?: BonusEntitlementEvent;
  proposed?: BonusEntitlementEvent;
  previousNewlyEntitledQuantity: number;
  proposedNewlyEntitledQuantity: number;
  changed: boolean;
}

export interface BonusCancellationRecalculation {
  orders: Order[];
  changedOrderIds: string[];
  pendingReviewOrderIds: string[];
  frozenReviewOrderIds: string[];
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
      eventId: (() => {
        if (saved && snapshotInputsMatch) return saved.eventId;
        const reversalCount = order.bonusCardGroupEntitlementReversals?.filter(reversal => reversal.groupId === group.id).length || 0;
        const savedRevision = Number(saved?.eventId.match(/:earned:(\d+)$/)?.[1] || 0);
        const revision = saved ? Math.max(reversalCount + 1, savedRevision + 1, 2) : 1;
        return `${order.id}:${group.id}:earned:${revision}`;
      })(),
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

export const calculateBonusEntitlementDeltas = (
  previousOrders: Order[], proposedOrders: Order[], group: BonusCardGroup, artist: string, campaign: string,
): BonusEntitlementDelta[] => {
  const previousEvents = calculateBonusEntitlementEvents(previousOrders, group, artist, campaign);
  const proposedEvents = calculateBonusEntitlementEvents(proposedOrders, group, artist, campaign);
  const previousById = new Map(previousEvents.map(event => [event.orderId, event]));
  const proposedById = new Map(proposedEvents.map(event => [event.orderId, event]));
  return [...new Set([...previousById.keys(), ...proposedById.keys()])].map(orderId => {
    const previous = previousById.get(orderId);
    const proposed = proposedById.get(orderId);
    const previousNewlyEntitledQuantity = previous?.newlyEntitledQuantity || 0;
    const proposedNewlyEntitledQuantity = proposed?.newlyEntitledQuantity || 0;
    return { orderId, previous, proposed, previousNewlyEntitledQuantity, proposedNewlyEntitledQuantity,
      changed: previousNewlyEntitledQuantity !== proposedNewlyEntitledQuantity };
  });
};

/** Apply a read-only proposed item cancellation to each order's entitlement record.
 * Allocated cards are kept visible until an administrator confirms the proposed change. */
export const recalculateBonusEntitlementsAfterItemCancellation = (
  previousOrders: Order[], proposedOrders: Order[], groups: Array<{ group: BonusCardGroup; artist: string; campaign: string }>, now = new Date().toISOString(),
): BonusCancellationRecalculation => {
  const nextById = new Map(proposedOrders.map(order => [order.id, order]));
  const changedOrderIds = new Set<string>();
  const pendingReviewOrderIds = new Set<string>();
  const frozenReviewOrderIds = new Set<string>();
  for (const { group, artist, campaign } of groups) {
    const deltas = calculateBonusEntitlementDeltas(previousOrders, proposedOrders, group, artist, campaign);
    for (const delta of deltas) {
      const target = nextById.get(delta.orderId);
      if (!target) continue;
      const oldSnapshot = target.bonusCardGroupEntitlementSnapshots?.[group.id];
      const nextEvent = delta.proposed;
      const oldChoice = target.bonusCardGroupChoices?.[group.id];
      const allocationBuyer = group.allocation?.buyers?.[target.id]
        || Object.values(group.allocation?.buyers || {}).find(buyer => buyer.orderId === target.id);
      const oldReceived = oldChoice?.receivedMembers?.length ? oldChoice.receivedMembers : allocationBuyer?.received || [];
      const isAllocated = Boolean(oldChoice?.allocationAt || oldReceived.length || allocationBuyer?.received.length);
      const frozenStatus = target.campaignStatuses?.[getCampaignStatusKey(artist, campaign)] || target.orderStatus;
      const frozen = Boolean(oldChoice?.allocationLockedAt || allocationBuyer?.lockedAt || group.allocation?.lockedAt || ['taiwan_sorting_completed', 'domestic_shipping', 'shipment_completed', 'completed'].includes(frozenStatus));
      const snapshotChanged = JSON.stringify(oldSnapshot || null) !== JSON.stringify(nextEvent?.snapshot || null);
      const quantityChanged = delta.previousNewlyEntitledQuantity !== delta.proposedNewlyEntitledQuantity;
      let reversals = target.bonusCardGroupEntitlementReversals || [];
      if (oldSnapshot && snapshotChanged) {
        const reversalId = `${oldSnapshot.eventId}:reversal`;
        if (!reversals.some(reversal => reversal.eventId === reversalId)) reversals = [...reversals, {
          eventId: reversalId, groupId: group.id, sourceOrderId: target.id,
          reversedEntitlementQuantity: oldSnapshot.newlyEntitledQuantity,
          reversedAmount: oldSnapshot.eligibleAmount, reversedEligibleQuantity: oldSnapshot.eligibleQuantity,
          reason: target.orderStatus === 'cancelled' ? 'cancelled' : 'quantity_changed', createdAt: now,
        }];
      }
      const snapshots = { ...(target.bonusCardGroupEntitlementSnapshots || {}) };
      if (nextEvent) snapshots[group.id] = nextEvent.snapshot;
      else delete snapshots[group.id];
      let choices = target.bonusCardGroupChoices || {};
      if (oldChoice || quantityChanged) {
        if (!nextEvent && target.orderStatus === 'cancelled' && oldChoice) {
          choices = { ...choices, [group.id]: { ...oldChoice, receivedMembers: [], unassignedQuantity: 0, invalidatedAt: now, invalidationReason: 'cancelled', entitlementAnomaly: false, entitlementAnomalyReason: undefined } };
        } else if (quantityChanged && isAllocated) {
          const pendingEntitlementReview = {
            id: `item-cancel:${group.id}:${target.id}:${nextEvent?.snapshot.eventId || 'removed'}`,
            createdAt: now,
            previousEntitledQuantity: oldChoice?.entitledQuantity ?? delta.previousNewlyEntitledQuantity,
            proposedEntitledQuantity: delta.proposedNewlyEntitledQuantity,
            previousReceivedMembers: [...oldReceived],
            proposedSnapshot: nextEvent?.snapshot,
            requiresManualReview: frozen,
            reason: 'item_cancellation' as const,
          };
          const preservedChoice = oldChoice || { groupName: group.name, artist, campaign, entitledQuantity: allocationBuyer?.entitledQuota ?? allocationBuyer?.quota ?? delta.previousNewlyEntitledQuantity, mode: allocationBuyer?.mode || 'preference' as const, memberOrder: allocationBuyer?.memberOrder || [], receivedMembers: [...oldReceived], allocationAt: allocationBuyer?.lockedAt || group.allocation?.createdAt };
          choices = { ...choices, [group.id]: { ...preservedChoice, pendingEntitlementReview, entitlementAnomaly: true, entitlementAnomalyReason: frozen ? '已理貨／配送／出貨或鎖定；請人工處理特典調整。' : '品項取消後特典張數改變，等待管理員確認調整。' } };
          (frozen ? frozenReviewOrderIds : pendingReviewOrderIds).add(target.id);
        } else if (!isAllocated) {
          choices = { ...choices, [group.id]: { ...(oldChoice || { groupName: group.name, artist, campaign, mode: 'preference' as const, memberOrder: [] }), entitledQuantity: delta.proposedNewlyEntitledQuantity, accumulatedEntitledQuantity: nextEvent?.earnedQuantitySnapshot || 0, entitlementSnapshot: nextEvent?.snapshot, pendingEntitlementReview: undefined, entitlementAnomaly: false, entitlementAnomalyReason: undefined } };
        }
      }
      if (snapshotChanged || quantityChanged || (!nextEvent && target.orderStatus === 'cancelled' && Boolean(oldChoice))) changedOrderIds.add(target.id);
      nextById.set(target.id, {
        ...target,
        bonusCardGroupEntitlementSnapshots: snapshots,
        bonusCardGroupEntitlementReversals: reversals,
        bonusCardGroupChoices: choices,
      });
    }
  }
  return { orders: proposedOrders.map(order => nextById.get(order.id) || order), changedOrderIds: [...changedOrderIds], pendingReviewOrderIds: [...pendingReviewOrderIds], frozenReviewOrderIds: [...frozenReviewOrderIds] };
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
