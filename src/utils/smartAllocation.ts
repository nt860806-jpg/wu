export interface AllocationBuyer {
  key: string;
  createdAt: string;
  quota: number;
  preferences: string[];
  preferSet?: boolean;
  mode?: 'preference' | 'all_members' | 'sealed';
  entitledQuota?: number;
  sealedQuantity?: number;
  /** Softly prefer cards this member has not received on an earlier trigger order. */
  avoidMembers?: string[];
}

export interface AllocationResult {
  assigned: Record<string, string[]>;
  remaining: Record<string, number>;
  shortfall: Record<string, number>;
  incompleteSets: string[];
}

/** Allocate one unit at a time in stable earliest-order rounds, exhausting a buyer's
 * distinct preferences before repeating one, then consume the most abundant stock. */
export const allocateByPreference = (
  memberNames: string[],
  inventory: Record<string, number>,
  buyers: AllocationBuyer[],
  options: { setSize: number; prioritizeCompleteSet?: boolean; attemptPartialSet?: boolean } = { setSize: memberNames.length },
): AllocationResult => {
  const remaining = Object.fromEntries(memberNames.map(member => [member, Math.max(0, Math.floor(inventory[member] || 0))]));
  const assigned: Record<string, string[]> = Object.fromEntries(buyers.map(buyer => [buyer.key, []]));
  const incompleteSets: string[] = [];
  const sorted = [...buyers].filter(buyer => buyer.quota > 0).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.key.localeCompare(b.key));

  const give = (buyer: AllocationBuyer, member: string) => {
    if (!(remaining[member] > 0)) return false;
    remaining[member] -= 1;
    assigned[buyer.key].push(member);
    return true;
  };
  const topUp = (buyer: AllocationBuyer, limit: number) => {
    while (assigned[buyer.key].length < limit) {
      const alreadyReceived = new Set(assigned[buyer.key]);
      const stockOrder = [...memberNames].sort((a, b) => remaining[b] - remaining[a] || memberNames.indexOf(a) - memberNames.indexOf(b));
      const preferenceOrder = buyer.avoidMembers?.length
        ? [...buyer.preferences.filter(member => !buyer.avoidMembers?.includes(member)), ...buyer.preferences.filter(member => buyer.avoidMembers?.includes(member))]
        : buyer.preferences;
      const preferred = buyer.mode === 'all_members'
        ? undefined
        : preferenceOrder.find(member => remaining[member] > 0 && !alreadyReceived.has(member));
      const distinctFallback = stockOrder.find(member => remaining[member] > 0 && !alreadyReceived.has(member));
      const fallback = distinctFallback || stockOrder.find(member => remaining[member] > 0);
      const candidate = preferred || fallback;
      if (!candidate || !give(buyer, candidate)) break;
    }
  };

  if (options.prioritizeCompleteSet) {
    for (const buyer of sorted.filter(item => item.mode !== 'all_members' && item.mode !== 'sealed' && item.quota >= options.setSize)) {
      const canComplete = memberNames.length >= options.setSize && memberNames.slice(0, options.setSize).every(member => remaining[member] > 0);
      if (canComplete) memberNames.slice(0, options.setSize).forEach(member => give(buyer, member));
    }
  }

  if (options.attemptPartialSet) {
    for (const buyer of sorted.filter(item => item.preferSet && item.quota >= options.setSize && assigned[item.key].length === 0)) {
      const start = assigned[buyer.key].length;
      memberNames.slice(0, options.setSize).forEach(member => { if (assigned[buyer.key].length < options.setSize) give(buyer, member); });
      const obtained = assigned[buyer.key].length - start;
      if (obtained < options.setSize) incompleteSets.push(buyer.key);
      topUp(buyer, Math.min(buyer.quota, options.setSize));
    }
  }

  let madeProgress = true;
  while (madeProgress) {
    madeProgress = false;
    for (const buyer of sorted) {
      if (assigned[buyer.key].length >= buyer.quota) continue;
      const before = assigned[buyer.key].length;
      topUp(buyer, before + 1);
      if (assigned[buyer.key].length > before) madeProgress = true;
    }
  }

  const shortfall = Object.fromEntries(sorted.map(buyer => [buyer.key, Math.max(0, buyer.quota - assigned[buyer.key].length)]));
  return { assigned, remaining, shortfall, incompleteSets };
};
