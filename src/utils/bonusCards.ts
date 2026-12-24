import { Order } from '../types';

export type BonusCardMode = 'preference' | 'all_members' | 'sealed';

export interface BonusCardChoice {
  mode: BonusCardMode;
  memberOrder: string[];
  notes: string;
}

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
  const label = choice.mode === 'all_members' ? '全成員（全本命）' : choice.mode === 'sealed' ? '不代拆（原封寄出）' : '排志願序（一般分配）';
  const order = choice.memberOrder.length ? `｜志願：${choice.memberOrder.join(' ＞ ')}` : '';
  const notes = choice.notes.trim() ? `｜備註：${choice.notes.trim()}` : '';
  return `${label}${order}${notes}`;
};
