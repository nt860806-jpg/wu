import { BonusCardGroup, Order, Product } from '../types';

export type BonusCardMode = 'preference' | 'all_members' | 'sealed';

const groupRevision = (group: BonusCardGroup) => {
  const timestamp = group.updatedAt || group.allocation?.lockedAt || group.allocation?.createdAt;
  return timestamp ? Date.parse(timestamp) || 0 : 0;
};

export interface BonusCardChoice {
  mode: BonusCardMode;
  memberOrder: string[];
  notes: string;
}

/** Show the saved channel/group label without exposing the legacy internal group name. */
export const getBonusCardGroupNameLabel = (groupName?: string) => {
  const normalized = groupName?.trim();
  return normalized && normalized !== '舊制特典組' ? `（${normalized}）` : '';
};

/** Return independent stored series, or translate the legacy campaign rule into one stable group. */
export const getBonusCardGroups = (products: Product[], artist: string, campaign: string): BonusCardGroup[] => {
  const scoped = products.filter(product => product.artist === artist && product.campaign === campaign && !product.archived);
  const stored = scoped.flatMap(product => (product.bonusCardGroups || []).filter(group => (!group.artist || group.artist === artist) && (!group.campaign || group.campaign === campaign)));
  const groupsById = new Map<string, BonusCardGroup>();
  for (const group of stored) {
    const current = groupsById.get(group.id);
    const currentRevision = current ? groupRevision(current) : -1;
    const nextRevision = groupRevision(group);
    if (!current || nextRevision > currentRevision || (nextRevision === currentRevision && group.allocation && !current.allocation)) {
      groupsById.set(group.id, group);
    }
  }
  // Explicit bonusCardGroups are the current campaign configuration. Do not
  // synthesize an additional legacy group from stale product-level fields.
  if (groupsById.size) {
    return Array.from(groupsById.values()).sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0) || a.name.localeCompare(b.name));
  }
  const legacy = scoped.find(product => (product.bonusCardTriggerMode ? product.bonusCardTriggerMode !== 'none' : (product.bonusCardThreshold || 0) > 0) && product.bonusCardMembers?.length);
  if (!legacy) return Array.from(groupsById.values()).sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0) || a.name.localeCompare(b.name));
  const legacyGroup: BonusCardGroup = {
    id: `legacy-${artist}-${campaign}`,
    artist,
    campaign,
    name: '舊制特典組',
    triggerMode: legacy.bonusCardTriggerMode === 'quantity' ? 'quantity' : 'spend',
    threshold: legacy.bonusCardThreshold,
    thresholdCurrency: legacy.bonusCardThresholdCurrency || 'TWD',
    quantityStep: legacy.bonusCardQuantityStep || 1,
    quantityAward: legacy.bonusCardQuantityAward || 1,
    eligibleProductIds: legacy.bonusCardTriggerMode === 'quantity'
      ? legacy.bonusCardRewardProductIds || []
      : scoped.filter(product => product.bonusCardEligible !== false).map(product => product.id),
    setSize: legacy.bonusCardSetSize || legacy.bonusCardMembers?.length || 0,
    reserveSets: legacy.bonusCardReserveSets || 0,
    members: legacy.bonusCardMembers || [],
    cards: (legacy.bonusCardMembers || []).map(member => ({ member })),
    displayOrder: -1,
    preferenceRequired: true,
    allowAllMembers: true,
    allowSealed: true,
    description: legacy.pobDetail || '',
    imageUrl: undefined,
    inventory: legacy.bonusCardInventory,
    allocation: legacy.bonusCardAllocation,
  };
  if (!groupsById.has(legacyGroup.id)) groupsById.set(legacyGroup.id, legacyGroup);
  return Array.from(groupsById.values()).sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0) || a.name.localeCompare(b.name));
};

const splitOrder = (value: string) => value.split(/\s*(?:>|＞|、|,)\s*/).map(member => member.trim()).filter(Boolean);

/** Read structured choices first, then retain compatibility with previously saved text. */
export const getBonusCardChoice = (order: Pick<Order, 'bonusCardMode' | 'bonusCardMemberOrder' | 'bonusCardNotes' | 'bonusCardPreference' | 'pobPreference'> & Partial<Pick<Order, 'items'>>): BonusCardChoice => {
  const itemPreference = order.items?.find(item => item.pobPreference?.trim())?.pobPreference || '';
  const raw = order.bonusCardPreference || order.pobPreference || itemPreference;
  const legacyMode = order.pobPreference || itemPreference || raw;
  const mode = order.bonusCardMode
    || (legacyMode.startsWith('不代拆') ? 'sealed' : /^(全成員|不挑成員|全本命)/.test(legacyMode) ? 'all_members' : undefined)
    || 'preference';
  const textOrder = raw.match(/(?:特典順序|滿額小卡順序|志願順序|滿額卡順序|志願|順序)：\s*([^｜|]+)/)?.[1] || raw.replace(/^(?:特典順序：\s*|滿額小卡順序：\s*|滿額卡順序：\s*|排志願序（一般分配）\s*｜?)/, '');
  const notes = order.bonusCardNotes || raw.match(/(?:包裝備註|備註)：\s*(.*)$/)?.[1] || '';
  return {
    mode,
    memberOrder: order.bonusCardMemberOrder?.length ? order.bonusCardMemberOrder : splitOrder(textOrder.replace(/^不代拆[｜|]?\s*/, '')),
    notes,
  };
};

export const formatBonusCardChoice = (choice: BonusCardChoice) => {
  const label = choice.mode === 'all_members' ? '全成員（全本命）' : choice.mode === 'sealed' ? '不代拆（原封寄出）' : '排志願序';
  const order = choice.memberOrder.length ? `｜志願：${choice.memberOrder.join(' ＞ ')}` : '';
  const notes = choice.notes.trim() ? `｜備註：${choice.notes.trim()}` : '';
  return `${label}${order}${notes}`;
};
