import { Order, OrderItem, ShippingBatch } from '../types';

const PAYMENT_CONFIRMED_STATUSES = new Set<Order['orderStatus']>([
  'procuring', 'ordered', 'shipped_kr', 'warehouse', 'flight_transit',
  'taiwan_customs_sorting', 'taiwan_sorting_completed', 'domestic_shipping', 'shipment_completed', 'completed', 'confirmed',
  'purchased_official', 'international_transit', 'domestic_sorting', 'shipped',
]);

export function isPaymentConfirmedByOrderStatus(status: Order['orderStatus']): boolean {
  return PAYMENT_CONFIRMED_STATUSES.has(status);
}

export function normalizeOrderPaymentStatus(order: Order): Order {
  let paymentStatus = order.paymentStatus;
  if (order.orderStatus === 'payment_verifying' || order.orderStatus === 'paid_verifying') {
    paymentStatus = 'verifying';
  } else if (order.orderStatus === 'order_created' || order.orderStatus === 'pending_payment') {
    // If an admin moves an order back from a paid stage, restore its payment
    // state from the submitted transfer details so the bank account is shown again.
    paymentStatus = order.bankLastFive ? 'verifying' : 'unpaid';
  } else if (isPaymentConfirmedByOrderStatus(order.orderStatus)) {
    paymentStatus = 'paid';
  }
  return paymentStatus === order.paymentStatus ? order : { ...order, paymentStatus };
}

export function isOrderInPaymentVerification(order: Order): boolean {
  return order.orderStatus === 'payment_verifying' || order.orderStatus === 'paid_verifying';
}

export function isOrderAwaitingPayment(order: Order): boolean {
  return order.orderStatus === 'order_created' || order.orderStatus === 'pending_payment';
}

export function getShippingMethodLabel(method: Order['shippingMethod'] | undefined, otherMethod?: string): string {
  switch (method) {
    case 'convenience_store': return '交貨便';
    case '7-11': return '賣貨便';
    case 'familymart': return '全家店到店';
    case 'home_delivery': return '宅配';
    case 'other': return otherMethod?.trim() || '其他';
    default: return '賣貨便';
  }
}

export function canChooseRefundForOrder(order: Order): boolean {
  if (order.refundEligibleAtCancellation !== true) return false;
  if (order.cancellationPreviousOrderStatus) {
    return order.cancellationPreviousOrderStatus === 'payment_verifying' || order.cancellationPreviousOrderStatus === 'paid_verifying';
  }
  const previousCampaignStatuses = Object.values(order.campaignStatuses || {});
  const allCampaignsWereUnpaid = previousCampaignStatuses.length > 0 && previousCampaignStatuses.every(status => status === 'order_created' || status === 'pending_payment');
  return !allCampaignsWereUnpaid;
}

export function getCampaignStatusKey(artist: string, campaign: string): string {
  return `${artist.trim().toLowerCase()}::${campaign.trim().toLowerCase()}`;
}

export function getCampaignSecondPaymentAmount(order: Order, artist: string, campaign: string): number {
  const key = getCampaignStatusKey(artist, campaign);
  const scopedAmount = order.campaignSecondPaymentAmounts?.[key];
  if (typeof scopedAmount === 'number') return scopedAmount;
  const groups = groupOrderItemsByCampaign(order.items, order.campaign);
  return groups.length === 1 ? order.secondPaymentAmount ?? 0 : 0;
}

export function withCampaignSecondPaymentAmount(order: Order, artist: string, campaign: string, amount: number): Order {
  const campaignSecondPaymentAmounts = { ...order.campaignSecondPaymentAmounts };
  campaignSecondPaymentAmounts[getCampaignStatusKey(artist, campaign)] = Math.max(0, Math.round(amount || 0));
  return { ...order, campaignSecondPaymentAmounts };
}

export function getOrderCampaignSubtotal(items: OrderItem[]): number {
  return items.reduce((sum, item) => sum + item.price * item.quantity, 0);
}

export function getOrderCampaignStatus(order: Order, artist: string, campaign: string, batches: ShippingBatch[] = []): Order['orderStatus'] {
  const savedStatus = order.campaignStatuses?.[getCampaignStatusKey(artist, campaign)];
  // A newly created order must not inherit the advanced logistics status of an older
  // batch that happens to share its batch code. Its own payment/cancellation state wins.
  if (['order_created', 'pending_payment', 'payment_verifying', 'paid_verifying', 'cancelled'].includes(order.orderStatus)) {
    return order.orderStatus;
  }
  const progression: Order['orderStatus'][] = [
    'order_created', 'payment_verifying', 'ordered', 'shipped_kr', 'warehouse',
    'flight_transit', 'taiwan_customs_sorting', 'taiwan_sorting_completed',
    'domestic_shipping', 'shipment_completed', 'completed',
  ];
  const matchingBatch = batches.filter(batch => batch.campaign === campaign && (batch.artist === artist || batch.artist === 'ALL'))
    .sort((left, right) => progression.indexOf(right.statusCode) - progression.indexOf(left.statusCode) || right.lastUpdated.localeCompare(left.lastUpdated))[0];
  const batchStatus = matchingBatch?.statusCode;
  if (savedStatus && batchStatus) {
    const savedIndex = progression.indexOf(savedStatus);
    const batchIndex = progression.indexOf(batchStatus);
    if (savedIndex >= 0 && batchIndex >= 0) return progression[Math.max(savedIndex, batchIndex)];
    return savedStatus;
  }
  return savedStatus || batchStatus || order.orderStatus;
}

export function getOrderCampaignOrderedProgress(order: Order, artist: string, campaign: string, batches: ShippingBatch[] = []) {
  const group = groupOrderItemsByCampaign(order.items, order.campaign).find(itemGroup => itemGroup.artist === artist && itemGroup.campaign === campaign);
  const items = group?.items || [];
  const status = getOrderCampaignStatus(order, artist, campaign, batches);
  const legacyAlreadyOrdered = ['ordered', 'shipped_kr', 'warehouse', 'flight_transit', 'taiwan_customs_sorting', 'taiwan_sorting_completed', 'domestic_shipping', 'shipment_completed', 'completed', 'purchased_official', 'international_transit', 'domestic_sorting', 'shipped'].includes(status);
  const total = items.reduce((sum, item) => sum + item.quantity, 0);
  const ordered = items.reduce((sum, item) => {
    const itemOrdered = typeof item.orderedQuantity === 'number'
      ? Math.max(0, Math.min(item.quantity, item.orderedQuantity))
      : legacyAlreadyOrdered ? item.quantity : 0;
    return sum + itemOrdered;
  }, 0);
  return { total, ordered, isPartial: ordered > 0 && ordered < total };
}

export function getOrderGroupShipmentProgress(items: OrderItem[]) {
  const shipmentStatuses: Order['orderStatus'][] = [
    'shipped_kr', 'warehouse', 'flight_transit', 'taiwan_customs_sorting',
    'taiwan_sorting_completed', 'domestic_shipping', 'shipment_completed',
  ];
  const total = items.reduce((sum, item) => sum + item.quantity, 0);
  const quantitiesByStatus = new Map<Order['orderStatus'], number>();
  items.forEach(item => (item.shipmentProgress || []).forEach(progress => {
    if (progress.quantity > 0) quantitiesByStatus.set(progress.statusCode, (quantitiesByStatus.get(progress.statusCode) || 0) + progress.quantity);
  }));

  const currentShipmentStatus = [...shipmentStatuses].reverse().find(status => (quantitiesByStatus.get(status) || 0) > 0);
  const currentShipmentQuantity = currentShipmentStatus ? quantitiesByStatus.get(currentShipmentStatus) || 0 : 0;
  return {
    total,
    currentShipmentStatus,
    currentShipmentQuantity,
    isPartialShipment: Boolean(currentShipmentStatus && currentShipmentQuantity < total),
  };
}

export function withAllCampaignStatuses(order: Order, status: Order['orderStatus']): Order {
  const campaignStatuses = { ...order.campaignStatuses };
  for (const group of groupOrderItemsByCampaign(order.items, order.campaign)) {
    campaignStatuses[getCampaignStatusKey(group.artist, group.campaign)] = status;
  }
  return { ...order, orderStatus: status, campaignStatuses };
}

export function withCampaignStatus(order: Order, artist: string, campaign: string, status: Order['orderStatus']): Order {
  const groups = groupOrderItemsByCampaign(order.items, order.campaign);
  const campaignStatuses = { ...order.campaignStatuses };
  for (const group of groups) {
    const key = getCampaignStatusKey(group.artist, group.campaign);
    campaignStatuses[key] = campaignStatuses[key] || order.orderStatus;
  }
  campaignStatuses[getCampaignStatusKey(artist, campaign)] = status;
  const groupStatuses = groups.map(group => campaignStatuses[getCampaignStatusKey(group.artist, group.campaign)]);
  const sharedStatus = groupStatuses.length && groupStatuses.every(value => value === groupStatuses[0]) ? groupStatuses[0] : order.orderStatus;
  return { ...order, orderStatus: sharedStatus, campaignStatuses };
}

export interface OrderItemCampaignGroup {
  artist: string;
  campaign: string;
  items: OrderItem[];
}

export function groupOrderItemsByCampaign(items: OrderItem[], fallbackCampaign = 'Official_Campaign'): OrderItemCampaignGroup[] {
  const groups = new Map<string, OrderItemCampaignGroup>();
  for (const item of items) {
    const artist = item.artist || '其他團體';
    const campaign = item.campaign || fallbackCampaign;
    const key = JSON.stringify([artist, campaign]);
    const group = groups.get(key) || { artist, campaign, items: [] };
    // Keep the original order item references intact. Admin actions such as
    // cancelling a single item need the exact index and JSON value from the
    // persisted order; cloning or merging here makes that lookup impossible.
    group.items.push(item);
    groups.set(key, group);
  }
  return Array.from(groups.values());
}

/**
 * 團務後台特典小卡排卡順位 / 備註志願不顯示「自訂特典排卡順位 (請在下方備註詳細說明)」只顯示備註內容
 */
export function cleanPobDisplay(pob?: string): string {
  if (!pob) return '';
  let cleaned = pob
    .replace(/排志願序（一般分配）/g, '排志願序')
    .replace(/自訂特典排卡順位\s*\(請在下方備註詳細說明\)/g, '')
    .replace(/^★\s*自訂排卡志願\s*/, '')
    .replace(/^自訂\s*[:：]?\s*/, '')
    .replace(/^\(\s*/, '')
    .replace(/\s*\)$/, '')
    .trim();
  
  return cleaned || '不挑成員';
}
