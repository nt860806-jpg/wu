const TWICE_MEMBER_DISPLAY_ORDER = ['娜', '定', '桃', '紗', '效', '南', '多', '彩', '瑜'] as const;

const TWICE_MEMBER_ALIASES = new Map<string, number>([
  ['娜璉', 0], ['定延', 1], ['momo', 2], ['sana', 3], ['志效', 4], ['mina', 5], ['多賢', 6], ['彩瑛', 7], ['子瑜', 8],
  ...TWICE_MEMBER_DISPLAY_ORDER.map((member, index) => [member, index] as const),
]);

/** Sort visible member options into the artist order without changing saved selections. */
export const sortMembersForArtist = (artist: string | undefined, members: readonly string[]) => {
  if (artist?.trim().toLocaleLowerCase() !== 'twice') return [...members];
  return members
    .map((member, index) => ({ member, index, rank: TWICE_MEMBER_ALIASES.get(member.trim().toLocaleLowerCase()) ?? Number.MAX_SAFE_INTEGER }))
    .sort((left, right) => left.rank - right.rank || left.index - right.index)
    .map(({ member }) => member);
};
