import React, { useMemo, useState } from 'react';
import { Download, LockKeyhole, Sparkles } from 'lucide-react';
import { BonusCardGroup, Order, OrderItem, Product } from '../types';
import { allocateByPreference, AllocationBuyer } from '../utils/smartAllocation';
import { getBonusCardChoice, getBonusCardGroups } from '../utils/bonusCards';
import { calculateBonusEntitlementEvents, getBonusCardAllocationMode, hasCompleteBonusCardRanking } from '../utils/bonusEntitlements';

interface SmartAllocationPanelProps {
  products: Product[];
  orders: Order[];
  artist: string;
  campaign: string;
  isAdmin: boolean;
  onUpdateProduct: (product: Product) => Promise<boolean>;
  onUpdateOrderDetails: (orderId: string, updates: Partial<Order>) => Promise<boolean> | boolean;
}

const buyerIdentity = (order: Order) => order.email?.trim().toLocaleLowerCase() || order.phone.replace(/\D/g, '') || order.id;
const cardPreferenceList = (value?: string) => (value || '').replace(/^滿額卡順序：\s*/, '').split(/\s*>\s*/).map(item => item.trim()).filter(Boolean);
const csvCell = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`;
type SavedBonusBuyer = NonNullable<NonNullable<BonusCardGroup['allocation']>['buyers'][string]>;
const eligibleSpend = (item: OrderItem, currency: NonNullable<Product['bonusCardThresholdCurrency']>) =>
  (currency === 'KRW' ? item.krwPrice : currency === 'JPY' ? item.jpyPrice : item.price) || 0;

const BonusGroupAllocation: React.FC<{ product: Product; group: BonusCardGroup; legacy: boolean; orders: Order[]; artist: string; campaign: string; isAdmin: boolean; onUpdateProduct: (product: Product) => Promise<boolean>; onUpdateOrderDetails: (orderId: string, updates: Partial<Order>) => Promise<boolean> | boolean }> = ({ product, group, legacy, orders, artist, campaign, isAdmin, onUpdateProduct, onUpdateOrderDetails }) => {
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [working, setWorking] = useState(false);
  const identity = (order: Order) => order.email?.trim().toLocaleLowerCase() || order.phone.replace(/\D/g, '') || order.id;
  const events = useMemo(() => calculateBonusEntitlementEvents(orders, group, artist, campaign), [orders, artist, campaign, group]);
  const automaticGiftQuantity = group.fulfillmentMode && group.fulfillmentMode !== 'preference' ? events.reduce((sum, event) => sum + event.newlyEntitledQuantity, 0) : 0;
  const buyers = useMemo(() => {
    const now = Date.now();
    const hasDeadline = Boolean(group.preferenceDeadlineAt);
    const deadlinePassed = hasDeadline && now >= (Date.parse(group.preferenceDeadlineAt || '') || Infinity);
    const rows = events.filter(event => group.fulfillmentMode !== 'random' && group.fulfillmentMode !== 'fixed' && event.newlyEntitledQuantity > 0).map(event => {
      const order = orders.find(item => item.id === event.orderId)!;
      const savedChoice = order.bonusCardGroupChoices?.[group.id];
      const legacyChoice = getBonusCardChoice(order);
      const choice = savedChoice || (legacy ? { entitledQuantity: event.newlyEntitledQuantity, mode: legacyChoice.mode, memberOrder: legacyChoice.memberOrder } : undefined);
      const mode = choice?.mode || 'preference';
      const memberOrder = choice?.memberOrder || [];
      const completeChoice = hasCompleteBonusCardRanking(memberOrder, group.members);
      const pendingBackfill = !completeChoice && (!hasDeadline || !deadlinePassed);
      const randomFallback = !completeChoice && deadlinePassed;
      const isSealed = mode === 'sealed';
      const sealedOpaque = isSealed && group.sealedCardVisibility !== 'visible';
      const sealedQuantity = isSealed ? event.newlyEntitledQuantity : 0;
      const queueCreatedAt = randomFallback
        ? `${events.reduce((latest, current) => current.triggerOrderCreatedAt > latest ? current.triggerOrderCreatedAt : latest, event.triggerOrderCreatedAt)}~${event.orderId}`
        : event.triggerOrderCreatedAt;
      return {
        key: event.orderId, orderId: event.orderId,
        email: order.email || '', nickname: order.socialNickname || order.customerName,
        createdAt: queueCreatedAt, triggerCreatedAt: event.triggerOrderCreatedAt,
        quota: pendingBackfill || (isSealed && sealedOpaque) ? 0 : event.newlyEntitledQuantity,
        entitledQuota: event.newlyEntitledQuantity, sealedQuantity,
        sealedVisibleQuantity: isSealed && !sealedOpaque ? event.newlyEntitledQuantity : 0,
        sealedOpaqueQuantity: sealedOpaque ? event.newlyEntitledQuantity : 0,
        preferences: memberOrder, mode: getBonusCardAllocationMode(mode, group.sealedCardVisibility || 'opaque'), choiceMode: mode, randomFallback, pendingBackfill,
        entitlementSnapshot: { ...event.snapshot, triggerOrderId: event.orderId },
      };
    });
    return rows;
  }, [orders, events, group, legacy]);
  const inventoryValue = (member: string) => draft[member] ?? String(group.inventory?.[member] ?? '');
  const allocate = async () => {
    const inventory = Object.fromEntries(group.members.map(member => [member, Number(inventoryValue(member))]));
    if (group.members.some(member => !Number.isInteger(inventory[member]) || inventory[member] < 0)) { window.alert('每位成員的滿額卡到貨數量請輸入 0 或正整數。'); return; }
    const reservedSets = group.reserveReleasedAt ? 0 : Math.max(0, group.reserveSets || 0);
    const available = Object.fromEntries(group.members.map(member => [member, Math.max(0, inventory[member] - reservedSets)]));
    const quotaTotal = buyers.reduce((sum, buyer) => sum + buyer.quota, 0);
    const stockTotal = Object.values(available).reduce((sum, quantity) => sum + quantity, 0);
    if (stockTotal < quotaTotal) { window.alert(`「${group.name}」扣除預留套數後庫存不足，尚未執行分配。`); return; }
    setWorking(true);
    const result = allocateByPreference(group.members, available, buyers, { setSize: group.setSize || group.members.length, prioritizeCompleteSet: true });
    const createdAt = new Date().toISOString();
    const savedAllocation = { createdAt, buyers: Object.fromEntries(buyers.map(buyer => [buyer.key, { email: buyer.email, nickname: buyer.nickname, orderId: buyer.orderId, quota: buyer.quota, entitledQuota: buyer.entitledQuota, mode: buyer.choiceMode, memberOrder: buyer.preferences, sealedQuantity: buyer.sealedQuantity, sealedVisibleQuantity: buyer.sealedVisibleQuantity, sealedOpaqueQuantity: buyer.sealedOpaqueQuantity, randomFallback: buyer.randomFallback, received: result.assigned[buyer.key] || [] }])), remaining: result.remaining, shortfall: Object.values(result.shortfall).some(value => value > 0) ? '庫存有配發缺額，請檢查此特典組的成員庫存。' : undefined, accounting: { entitled: buyers.reduce((sum, buyer) => sum + buyer.entitledQuota, 0) + automaticGiftQuantity, assignedOpen: buyers.filter(buyer => buyer.choiceMode !== 'sealed').reduce((sum, buyer) => sum + (result.assigned[buyer.key]?.length || 0), 0), assignedSealedVisible: buyers.reduce((sum, buyer) => sum + (buyer.sealedVisibleQuantity ? (result.assigned[buyer.key]?.length || 0) : 0), 0), sealedOpaqueRandom: buyers.reduce((sum, buyer) => sum + (buyer.sealedOpaqueQuantity || 0), 0), randomOrFixedGift: automaticGiftQuantity, unassigned: buyers.reduce((sum, buyer) => sum + Math.max(0, buyer.entitledQuota - (result.assigned[buyer.key]?.length || 0) - (buyer.sealedOpaqueQuantity || 0)), 0), invalidated: (Object.values(group.allocation?.buyers || {}) as SavedBonusBuyer[]).filter(buyer => buyer.invalidatedAt).reduce((sum, buyer) => sum + (buyer.entitledQuota ?? buyer.quota), 0) } };
    const groups = product.bonusCardGroups?.length ? product.bonusCardGroups : getBonusCardGroups([product], artist, campaign);
    const updatedGroups = groups.map(item => item.id === group.id ? { ...item, updatedAt: savedAllocation.createdAt, inventory, allocation: savedAllocation } : item);
    const saved = await onUpdateProduct({ ...product, bonusCardGroups: updatedGroups, ...(legacy ? { bonusCardInventory: inventory, bonusCardAllocation: savedAllocation } : {}) });
    const orderResults = await Promise.all(buyers.map(buyer => {
      const order = orders.find(item => item.id === buyer.orderId);
      if (!order) return Promise.resolve(false);
      const current = order.bonusCardGroupChoices?.[group.id] || { groupName: group.name, artist, campaign, entitledQuantity: buyer.entitledQuota, mode: buyer.choiceMode || 'preference', memberOrder: buyer.preferences, notes: '' };
      const receivedMembers = result.assigned[buyer.key] || [];
      return onUpdateOrderDetails(order.id, { bonusCardGroupEntitlementSnapshots: { ...(order.bonusCardGroupEntitlementSnapshots || {}), [group.id]: buyer.entitlementSnapshot }, bonusCardGroupChoices: { ...(order.bonusCardGroupChoices || {}), [group.id]: { ...current, groupName: group.name, artist, campaign, entitledQuantity: buyer.entitledQuota, receivedMembers, unassignedQuantity: Math.max(0, buyer.quota - receivedMembers.length), allocationAt: createdAt, backfillStatus: buyer.randomFallback ? 'expired_random' : buyer.pendingBackfill ? 'pending' : 'submitted' } } });
    }));
    setWorking(false);
    if (!saved || orderResults.some(result => !result)) window.alert(`「${group.name}」分配${saved ? '已儲存，但部分訂單配卡紀錄未更新' : '設定儲存失敗'}，請重新整理後檢查。`);
  };
  const toggleLock = async () => {
    const lock = !group.allocation?.lockedAt;
    if (lock && !window.confirm(`確認鎖定「${group.name}」分配結果？鎖定後買家無法修改此組志願。`)) return;
    setWorking(true);
    const groups = product.bonusCardGroups?.length ? product.bonusCardGroups : getBonusCardGroups([product], artist, campaign);
    const updatedAt = new Date().toISOString();
    const updatedGroups = groups.map(item => item.id === group.id && item.allocation
      ? { ...item, updatedAt, allocation: { ...item.allocation, lockedAt: lock ? updatedAt : undefined } }
      : item);
    const updatedLegacy = legacy && product.bonusCardAllocation
      ? { ...product.bonusCardAllocation, lockedAt: lock ? new Date().toISOString() : undefined }
      : product.bonusCardAllocation;
    const saved = await onUpdateProduct({ ...product, bonusCardGroups: updatedGroups, ...(legacy ? { bonusCardAllocation: updatedLegacy } : {}) });
    setWorking(false);
    if (!saved) window.alert(`「${group.name}」鎖定狀態儲存失敗。`);
  };
  const releaseReservedStock = async () => {
    if (!isAdmin || working || group.reserveReleasedAt) return;
    if (!window.confirm(`確認釋放「${group.name}」尚未售出的 ${group.reserveSets || 0} 套預留庫存？釋放後下一次分配會把這些庫存納入可配數量。`)) return;
    setWorking(true);
    const releasedAt = new Date().toISOString();
    const groups = product.bonusCardGroups?.length ? product.bonusCardGroups : getBonusCardGroups([product], artist, campaign);
    const saved = await onUpdateProduct({ ...product, bonusCardGroups: groups.map(item => item.id === group.id ? { ...item, reserveReleasedAt: releasedAt, updatedAt: releasedAt } : item) });
    setWorking(false);
    if (!saved) window.alert(`「${group.name}」預留庫存釋放失敗。`);
  };
  const allocation = group.allocation;
  return <section className="space-y-2 rounded-2xl border border-amber-200 bg-amber-50/60 p-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><div><h4 className="text-xs font-bold text-amber-950">官方特典／滿額贈卡分配・{group.name}</h4><p className="mt-1 text-[10px] text-slate-600">{group.triggerMode === 'quantity' ? `本組商品每滿 ${group.quantityStep || 1} 件送 ${group.quantityAward || 1} 張` : `本組商品每滿 ${group.thresholdCurrency === 'KRW' ? '₩' : group.thresholdCurrency === 'JPY' ? '¥' : 'NT$'} ${(group.threshold || 0).toLocaleString()}`}・應得 {buyers.reduce((sum, buyer) => sum + buyer.entitledQuota, 0) + automaticGiftQuantity} 張・拆卡分配 {buyers.filter(buyer => buyer.choiceMode !== 'sealed').reduce((sum, buyer) => sum + buyer.entitledQuota, 0)} 張・透明未拆 {buyers.reduce((sum, buyer) => sum + (buyer.sealedVisibleQuantity || 0), 0)} 張・不透明隨機 {buyers.reduce((sum, buyer) => sum + (buyer.sealedOpaqueQuantity || 0), 0)} 張・隨機／固定贈送 {automaticGiftQuantity} 張・預留 {group.reserveReleasedAt ? '已釋放' : `${group.reserveSets || 0} 套`}</p></div><div className="flex flex-wrap gap-1.5"><button type="button" disabled={!isAdmin || working || Boolean(group.reserveReleasedAt) || Boolean(allocation?.lockedAt) || !(group.reserveSets || 0) || group.fulfillmentMode === 'random' || group.fulfillmentMode === 'fixed'} onClick={() => void releaseReservedStock()} className="rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-[10px] font-bold text-amber-900 disabled:opacity-50">釋放未售預留</button><button type="button" disabled={!isAdmin || working || !allocation} onClick={() => void toggleLock()} className="rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-[10px] font-bold text-amber-900 disabled:opacity-50">{allocation?.lockedAt ? '解除鎖定' : '鎖定分配'}</button><button type="button" disabled={!isAdmin || working || Boolean(allocation?.lockedAt) || group.fulfillmentMode === 'random' || group.fulfillmentMode === 'fixed'} onClick={() => void allocate()} className="rounded-lg bg-violet-700 px-2.5 py-1.5 text-[10px] font-bold text-white disabled:opacity-50">{working ? '分配中…' : allocation?.lockedAt ? '已鎖定' : '執行／重算分配'}</button></div></div>
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">{group.members.map(member => <label key={member} className="text-[10px] font-semibold text-slate-600">{member}<input type="number" min={0} step={1} disabled={!isAdmin || Boolean(allocation?.lockedAt)} value={inventoryValue(member)} onChange={event => setDraft(current => ({ ...current, [member]: event.target.value }))} placeholder="到貨數" className="mt-1 w-full rounded-lg border border-amber-300 bg-white px-2 py-1.5 text-xs" /></label>)}</div>
    {allocation && <div className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">{(Object.entries(allocation.buyers) as [string, SavedBonusBuyer][]).map(([key, buyer]) => <div key={key} className={`rounded-lg bg-white p-2 text-[10px] text-slate-700 ${buyer.invalidatedAt ? 'opacity-60' : ''}`}><strong>{buyer.nickname || buyer.email}</strong>{buyer.orderId ? `・訂單 ${buyer.orderId}` : ''}・應得 {buyer.entitledQuota ?? buyer.quota}／拆卡分配 {buyer.mode === 'sealed' && buyer.sealedOpaqueQuantity ? 0 : buyer.received.length}／透明未拆 {buyer.sealedVisibleQuantity || 0}／不透明隨機 {buyer.sealedOpaqueQuantity || 0}{buyer.randomFallback ? '・逾期隨機' : ''}{buyer.invalidatedAt ? '・分配已失效' : ''}<div className="mt-0.5 break-words text-amber-800">{buyer.invalidatedAt ? `失效：${buyer.invalidationReason || '取消／退款'}（庫存已釋回）` : buyer.received.length ? (buyer.mode === 'sealed' ? `未拆封・卡面：${buyer.received.join(' ＞ ')}` : buyer.received.join(' ＞ ')) : (buyer.sealedQuantity ? '不拆配；依透明／不透明包裝規則處理' : '尚未配發')}</div></div>)}</div>}
    {allocation && <div className="flex flex-wrap gap-2 text-[10px] font-semibold text-slate-600">{Object.entries(allocation.remaining).map(([member, count]) => <span key={member} className="rounded bg-white px-2 py-1">{member} 剩 {count}</span>)}</div>}
  </section>;
};

export const SmartAllocationPanel: React.FC<SmartAllocationPanelProps> = ({ products, orders, artist, campaign, isAdmin, onUpdateProduct, onUpdateOrderDetails }) => {
  const [inventoryDrafts, setInventoryDrafts] = useState<Record<string, Record<string, string>>>({});
  const [workingKey, setWorkingKey] = useState('');
  const scopedProducts = products.filter(product => product.artist === artist && product.campaign === campaign && !product.archived);
  const bonusProduct = scopedProducts.find(product => (product.bonusCardTriggerMode ? product.bonusCardTriggerMode !== 'none' : (product.bonusCardThreshold || 0) > 0) && product.bonusCardMembers?.length);
  const bonusGroupProduct = scopedProducts.find(product => product.bonusCardGroups?.length) || bonusProduct;
  const bonusGroups = bonusGroupProduct ? getBonusCardGroups(scopedProducts, artist, campaign) : [];
  const randomProducts = scopedProducts.filter(product => product.is_random_item && product.memberOptions?.length);
  const allocationOrders = orders.filter(order => order.orderStatus !== 'cancelled');

  const bonusBuyers = useMemo(() => {
    if (!bonusProduct?.bonusCardThreshold) return [] as AllocationBuyer[];
    const grouped = new Map<string, { key: string; email: string; nickname: string; createdAt: string; amount: number; qualifyingQuantity: number; preferences: string[]; mode: 'preference' | 'all_members' | 'sealed' }>();
    orders.filter(order => order.orderStatus !== 'cancelled').forEach(order => {
      const campaignItems = order.items.filter(item => item.artist === artist && item.campaign === campaign);
      if (!campaignItems.length) return;
      const key = buyerIdentity(order);
      const choice = getBonusCardChoice(order);
      const buyer = grouped.get(key) || { key, email: order.email || '', nickname: order.socialNickname || order.customerName, createdAt: order.createdAt, amount: 0, qualifyingQuantity: 0, preferences: choice.memberOrder, mode: choice.mode };
      if (order.createdAt < buyer.createdAt) buyer.createdAt = order.createdAt;
      if (!buyer.preferences.length) buyer.preferences = choice.memberOrder;
      if (order.bonusCardMode || order.bonusCardPreference || order.pobPreference) buyer.mode = choice.mode;
      if (order.paymentStatus === 'paid') {
        if ((bonusProduct.bonusCardTriggerMode || 'spend') === 'quantity') {
          buyer.qualifyingQuantity += campaignItems.filter(item => (bonusProduct.bonusCardRewardProductIds || []).includes(item.productId)).reduce((sum, item) => sum + item.quantity, 0);
        } else {
          buyer.amount += campaignItems.filter(item => item.bonusCardEligible !== false).reduce((sum, item) => sum + eligibleSpend(item, bonusProduct.bonusCardThresholdCurrency || 'TWD') * item.quantity, 0);
        }
      }
      grouped.set(key, buyer);
    });
    return Array.from(grouped.values()).map(buyer => {
      const entitledQuota = (bonusProduct.bonusCardTriggerMode || 'spend') === 'quantity'
        ? Math.floor(buyer.qualifyingQuantity / Math.max(1, bonusProduct.bonusCardQuantityStep || 1)) * Math.max(1, bonusProduct.bonusCardQuantityAward || 1)
        : Math.floor(buyer.amount / Math.max(1, bonusProduct.bonusCardThreshold || 0));
      return { ...buyer, entitledQuota, sealedQuantity: buyer.mode === 'sealed' ? entitledQuota : 0, quota: buyer.mode === 'sealed' ? 0 : entitledQuota };
    })
      // Keep sealed-only buyers in the saved allocation too. Their assignable
      // quota is zero, but their earned and sealed quantities still belong in
      // the campaign totals and packing records.
      .filter(buyer => (buyer.entitledQuota || 0) > 0).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }, [bonusProduct, orders, artist, campaign]);
  const packingRows = useMemo(() => {
    const grouped = new Map<string, { key: string; name: string; details: string[]; sealed: number; bonusCards: string[] }>();
    allocationOrders.forEach(order => {
      const items = order.items.filter(item => item.artist === artist && item.campaign === campaign);
      if (!items.length) return;
      const key = buyerIdentity(order);
      const row = grouped.get(key) || { key, name: order.socialNickname || order.customerName, details: [], sealed: 0, bonusCards: [] };
      items.forEach(item => {
        const randomProduct = randomProducts.find(product => product.id === item.productId);
        const variant = item.selectedMember ? `（${item.selectedMember}）` : '';
        if (randomProduct && item.randomOpenChoice === 'sealed') {
          row.sealed += item.quantity;
          row.details.push(`${item.title}${variant}：原封 ${item.quantity} 件`);
        } else if (randomProduct && item.randomOpenChoice === 'open') {
          row.details.push(`${item.title}${variant}：代拆配得 ${item.randomAssignedMembers?.join('、') || '待分配'}${item.randomUnassignedQuantity ? `，尚缺 ${item.randomUnassignedQuantity}` : ''}`);
        } else {
          row.details.push(`${item.title}${variant} × ${item.quantity}`);
        }
      });
      (Object.values(order.bonusCardGroupChoices || {}) as NonNullable<Order['bonusCardGroupChoices']>[string][]).forEach(choice => row.bonusCards.push(...(choice.receivedMembers || [])));
      grouped.set(key, row);
    });
    const bonusAllocation = bonusProduct?.bonusCardAllocation?.buyers || {};
    grouped.forEach(row => { if (!row.bonusCards.length) row.bonusCards = bonusAllocation[row.key]?.received || []; });
    return Array.from(grouped.values()).sort((a, b) => a.name.localeCompare(b.name, 'zh-TW'));
  }, [allocationOrders, artist, campaign, randomProducts, bonusProduct]);
  const getInventoryValue = (product: Product, member: string) => inventoryDrafts[product.id]?.[member] ?? String(product.bonusCardInventory?.[member] ?? product.randomMemberInventory?.[member] ?? '');
  const setInventory = (productId: string, member: string, value: string) => setInventoryDrafts(current => ({ ...current, [productId]: { ...(current[productId] || {}), [member]: value } }));
  const readInventory = (product: Product, members: string[]) => {
    const inventory: Record<string, number> = {};
    for (const member of members) {
      const rawValue = getInventoryValue(product, member).trim();
      if (!rawValue) return null;
      const value = Number(rawValue);
      if (!Number.isInteger(value) || value < 0) return null;
      inventory[member] = value;
    }
    return inventory;
  };
  const bonusRemainingAfterReserve = bonusProduct
    ? (bonusProduct.bonusCardMembers || []).reduce((sum, member) => sum + Math.max(0, Number(getInventoryValue(bonusProduct, member)) - (bonusProduct.bonusCardReserveSets || 0)), 0)
    : 0;
  const bonusQuotaTotal = bonusBuyers.reduce((sum, buyer) => sum + (buyer.entitledQuota || buyer.quota), 0);
  const bonusAssignableTotal = bonusBuyers.reduce((sum, buyer) => sum + buyer.quota, 0);
  const bonusSealedTotal = bonusBuyers.reduce((sum, buyer) => sum + (buyer.sealedQuantity || 0), 0);

  const allocateBonusCards = async () => {
    if (!bonusProduct || !bonusProduct.bonusCardThreshold) return;
    const members = bonusProduct.bonusCardMembers || [];
    const inventory = readInventory(bonusProduct, members);
    if (!inventory) { window.alert('每位成員的滿額卡到貨數量請輸入 0 或正整數。'); return; }
    const reserve = Math.max(0, bonusProduct.bonusCardReserveSets || 0);
    const available = Object.fromEntries(members.map(member => [member, Math.max(0, inventory[member] - reserve)]));
    const quotaTotal = bonusAssignableTotal;
    const stockTotal = Object.values(available).reduce((sum, quantity) => sum + quantity, 0);
    if (stockTotal < quotaTotal) { window.alert(`扣除預留 ${reserve} 套後僅剩 ${stockTotal} 張，但買家應得 ${quotaTotal} 張，庫存不足，尚未執行分配。`); return; }
    const result = allocateByPreference(members, available, bonusBuyers, { setSize: bonusProduct.bonusCardSetSize || members.length, prioritizeCompleteSet: true });
    const buyerResults = Object.fromEntries(bonusBuyers.map(buyer => [buyer.key, {
      email: buyer.email,
      nickname: buyer.nickname,
      quota: buyer.quota,
      entitledQuota: buyer.entitledQuota || buyer.quota,
      mode: buyer.mode,
      memberOrder: buyer.preferences,
      sealedQuantity: buyer.sealedQuantity || 0,
      received: result.assigned[buyer.key] || [],
    }]));
    const saved = await onUpdateProduct({ ...bonusProduct, bonusCardInventory: inventory, bonusCardAllocation: {
      createdAt: new Date().toISOString(), buyers: buyerResults, remaining: result.remaining,
      shortfall: Object.values(result.shortfall).some(value => value > 0) ? '總庫存檢核通過但仍有配發缺額，請檢查重複志願或成員庫存設定。' : undefined,
    } });
    if (!saved) { window.alert('滿額卡分配儲存失敗，請重新整理後再試。'); return; }
  };

  const allocateRandomProduct = async (product: Product) => {
    const members = product.memberOptions || [];
    const inventory = readInventory(product, members);
    if (!inventory) { window.alert(`「${product.title}」各成員到貨數量請輸入 0 或正整數。`); return; }
    const buyers: AllocationBuyer[] = [];
    const targets: { order: Order; itemIndex: number; key: string }[] = [];
    let sealedCount = 0;
    allocationOrders.forEach(order => order.items.forEach((item, itemIndex) => {
      if (item.productId !== product.id || item.artist !== artist || item.campaign !== campaign) return;
      if (item.randomOpenChoice === 'sealed') { sealedCount += item.quantity; return; }
      if (item.randomOpenChoice !== 'open') return;
      const key = `${order.id}:${itemIndex}`;
      buyers.push({ key, createdAt: order.createdAt, quota: item.quantity, preferences: item.randomPreferenceOrder || [], preferSet: Boolean(item.randomTryFullSet) });
      targets.push({ order, itemIndex, key });
    }));
    const result = allocateByPreference(members, inventory, buyers, { setSize: product.set_size || members.length, attemptPartialSet: true });
    const updatedById = new Map<string, { order: Order; items: Order['items'] }>();
    targets.forEach(target => {
      const current = updatedById.get(target.order.id) || { order: target.order, items: [...target.order.items] };
      current.items[target.itemIndex] = {
        ...current.items[target.itemIndex],
        randomAssignedMembers: result.assigned[target.key] || [],
        randomUnassignedQuantity: result.shortfall[target.key] || 0,
        randomSetIncomplete: result.incompleteSets.includes(target.key),
      };
      updatedById.set(target.order.id, current);
    });
    setWorkingKey(product.id);
    const orderUpdates = await Promise.all(Array.from(updatedById.values(), update => onUpdateOrderDetails(update.order.id, { items: update.items })));
    if (orderUpdates.some(saved => !saved)) { setWorkingKey(''); return; }
    const saved = await onUpdateProduct({ ...product, randomMemberInventory: inventory, randomAllocationLockedAt: undefined });
    setWorkingKey('');
    if (!saved) { window.alert(`「${product.title}」分配庫存儲存失敗。`); return; }
    if (result.incompleteSets.length) window.alert(`「${product.title}」有 ${result.incompleteSets.length} 筆整套訂單因成員缺貨，已盡力補齊。`);
    if (Object.values(result.shortfall).some(value => value > 0)) window.alert(`「${product.title}」庫存不足，仍有部分代拆數量尚未分配。`);
    void sealedCount;
  };

  const lockProduct = async (product: Product, kind: 'bonus' | 'random') => {
    if (!window.confirm('確認鎖定分配結果？鎖定後請先解鎖才能調整庫存或重新分配。')) return;
    setWorkingKey(product.id);
    const updated = kind === 'bonus'
      ? { ...product, bonusCardAllocation: product.bonusCardAllocation ? { ...product.bonusCardAllocation, lockedAt: new Date().toISOString() } : undefined }
      : { ...product, randomAllocationLockedAt: new Date().toISOString() };
    const saved = await onUpdateProduct(updated);
    setWorkingKey('');
    if (!saved) window.alert('鎖定狀態儲存失敗。');
  };

  const unlockProduct = async (product: Product, kind: 'bonus' | 'random') => {
    if (!window.confirm('解除鎖定後可重新輸入庫存並重算分配，確定解除？')) return;
    const updated = kind === 'bonus'
      ? { ...product, bonusCardAllocation: product.bonusCardAllocation ? { ...product.bonusCardAllocation, lockedAt: undefined } : undefined }
      : { ...product, randomAllocationLockedAt: undefined };
    if (!(await onUpdateProduct(updated))) window.alert('解除鎖定失敗。');
  };

  const exportCsv = () => {
    const rows: string[][] = [['類型', '買家', '品項', '應得數', '已分配', '成員明細', '未分配', '不代拆數', '剩餘庫存']];
    bonusGroups.forEach(group => {
      const allocation = group.allocation;
      if (!allocation) return;
      (Object.entries(allocation.buyers) as [string, SavedBonusBuyer][]).forEach(([email, buyer]) => rows.push(['滿額卡', buyer.nickname || email, `${artist} ${campaign}・${group.name}`, String(buyer.entitledQuota ?? buyer.quota), String(buyer.received.length), `${buyer.mode || 'preference'}：${buyer.received.join('、')}`, String(Math.max(0, buyer.quota - buyer.received.length)), String(buyer.sealedQuantity || 0), '']));
      Object.entries(allocation.remaining).forEach(([member, count]) => rows.push(['滿額卡庫存', '', group.name, '', '', member, '', '', String(count)]));
    });
    randomProducts.forEach(product => {
      allocationOrders.forEach(order => order.items.forEach(item => {
        if (item.productId !== product.id || item.artist !== artist || item.campaign !== campaign) return;
        rows.push(['隨機代拆', order.socialNickname || order.customerName, product.title, String(item.randomOpenChoice === 'open' ? item.quantity : 0), String(item.randomAssignedMembers?.length || 0), (item.randomAssignedMembers || []).join('、'), String(item.randomOpenChoice === 'open' ? Math.max(0, item.quantity - (item.randomAssignedMembers?.length || 0)) : 0), String(item.randomOpenChoice === 'sealed' ? item.quantity : 0), '']);
      }));
      (Object.entries(product.randomMemberInventory || {}) as [string, number][]).forEach(([member, count]) => rows.push(['隨機庫存', '', product.title, '', '', member, '', '', String(Math.max(0, count - allocationOrders.reduce((sum, order) => sum + order.items.filter(item => item.productId === product.id).reduce((value, item) => value + (item.randomAssignedMembers || []).filter(name => name === member).length, 0), 0)))]));
    });
    allocationOrders.forEach(order => order.items.forEach(item => {
      if (item.artist !== artist || item.campaign !== campaign || randomProducts.some(product => product.id === item.productId)) return;
      rows.push(['一般訂購', order.socialNickname || order.customerName, item.title, String(item.quantity), String(item.quantity), item.selectedMember || '通版', '', '', '']);
    }));
    const csv = `\uFEFF${rows.map(row => row.map(csvCell).join(',')).join('\r\n')}`;
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = `${artist}-${campaign}-智慧分配.csv`; link.click(); URL.revokeObjectURL(url);
  };

  if (bonusGroups.length === 0 && randomProducts.length === 0) return null;
  return <section className="space-y-4 rounded-2xl border border-violet-200 bg-white p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="flex items-center gap-2 text-sm font-bold text-slate-900"><Sparkles className="h-4 w-4 text-violet-600" />特典滿額卡＆隨機商品智慧分配</h3><p className="mt-1 text-[11px] text-slate-500">滿額卡資格依已付款訂單累計；隨機商品依未取消訂單分配。資料保存在商品及訂單 JSON 資料中。</p></div><button type="button" onClick={exportCsv} className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-bold text-emerald-800"><Download className="h-3.5 w-3.5" />匯出 CSV</button></div>
    {bonusGroupProduct && bonusGroups.map(group => <BonusGroupAllocation key={group.id} product={bonusGroupProduct} group={group} legacy={group.id.startsWith('legacy-')} orders={orders} artist={artist} campaign={campaign} isAdmin={isAdmin} onUpdateProduct={onUpdateProduct} onUpdateOrderDetails={onUpdateOrderDetails} />)}
    {packingRows.length > 0 && <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3"><h4 className="text-xs font-bold text-slate-900">買家打包出貨總表</h4><div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{packingRows.map(row => <div key={row.key} className="rounded-lg border border-slate-200 bg-white p-2 text-[10px] text-slate-700"><strong className="text-slate-900">{row.name}</strong><ul className="mt-1 space-y-0.5">{row.details.map((detail, index) => <li key={`${row.key}-${index}`} className="break-words">・{detail}</li>)}</ul>{row.sealed > 0 && <p className="mt-1 font-semibold text-slate-600">不代拆保留：{row.sealed} 件</p>}{row.bonusCards.length > 0 && <p className="mt-1 break-words font-semibold text-amber-800">滿額贈卡：{row.bonusCards.join('、')}</p>}</div>)}</div></div>}
    {randomProducts.map(product => {
      const members = product.memberOptions || [];
      const matching = allocationOrders.flatMap(order => order.items.filter(item => item.productId === product.id && item.artist === artist && item.campaign === campaign));
      const sealed = matching.filter(item => item.randomOpenChoice === 'sealed').reduce((sum, item) => sum + item.quantity, 0);
      const randomRemaining = members.map(member => ({
        member,
        quantity: Math.max(0, (product.randomMemberInventory?.[member] || 0) - matching.reduce((sum, item) => sum + (item.randomAssignedMembers || []).filter(value => value === member).length, 0)),
      }));
      return <div key={product.id} className="space-y-3 rounded-xl border border-violet-200 bg-violet-50/30 p-3">
        <div className="flex flex-wrap items-start justify-between gap-2"><div><h4 className="text-xs font-bold text-violet-950">{product.title}</h4><p className="mt-1 text-[10px] text-slate-600">不代拆保留 {sealed} 件・一套 {product.set_size} 件・已登記代拆 {matching.filter(item => item.randomOpenChoice === 'open').reduce((sum, item) => sum + item.quantity, 0)} 件</p></div><div className="flex gap-2">{product.randomAllocationLockedAt ? <button type="button" disabled={!isAdmin} onClick={() => void unlockProduct(product, 'random')} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[10px] font-bold">已鎖定・解除</button> : <><button type="button" disabled={!isAdmin || workingKey === product.id} onClick={() => void allocateRandomProduct(product)} className="rounded-lg bg-violet-700 px-2.5 py-1.5 text-[10px] font-bold text-white">{workingKey === product.id ? '分配中…' : '執行／重算分配'}</button>{matching.some(item => item.randomAssignedMembers) && <button type="button" disabled={!isAdmin} onClick={() => void lockProduct(product, 'random')} className="inline-flex items-center gap-1 rounded-lg border border-violet-200 bg-white px-2.5 py-1.5 text-[10px] font-bold text-violet-800"><LockKeyhole className="h-3 w-3" />確認鎖定</button>}</>}</div></div>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">{members.map(member => <label key={member} className="text-[10px] font-semibold text-slate-600">{member}<input type="number" min={0} step={1} disabled={!isAdmin || Boolean(product.randomAllocationLockedAt)} value={getInventoryValue(product, member)} onChange={event => setInventory(product.id, member, event.target.value)} placeholder="到貨數" className="mt-1 w-full rounded-lg border border-violet-200 bg-white px-2 py-1.5 text-xs" /></label>)}</div>
        {matching.some(item => item.randomSetIncomplete) && <p className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-[10px] font-bold text-amber-900">湊套與補齊提示：部分整套訂單遇到成員短缺，已先配有庫存的成員並依志願／現有庫存補齊。</p>}
        <div className="flex flex-wrap gap-1 text-[10px] font-semibold text-slate-600">{randomRemaining.map(row => <span key={row.member} className="rounded bg-white px-2 py-1">現貨 {row.member} 剩 {row.quantity}</span>)}</div>
        {matching.filter(item => item.randomOpenChoice === 'open').some(item => item.randomAssignedMembers) && <div className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">{allocationOrders.flatMap(order => order.items.map(item => ({ order, item }))).filter(({ item }) => item.productId === product.id && item.randomOpenChoice === 'open' && item.randomAssignedMembers).map(({ order, item }, index) => <div key={`${order.id}-${index}`} className="rounded-lg bg-white p-2 text-[10px] text-slate-700"><strong>{order.socialNickname || order.customerName}</strong>・訂購 {item.quantity}／配得 {item.randomAssignedMembers?.length}{item.randomUnassignedQuantity ? `／尚缺 ${item.randomUnassignedQuantity}` : ''}<div className="mt-0.5 break-words text-violet-800">{item.randomAssignedMembers?.join(' ＞ ')}</div></div>)}</div>}
      </div>;
    })}
  </section>;
};
