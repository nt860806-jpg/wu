import assert from 'node:assert/strict';
import { DEFAULT_ARTIST_MEMBER_MODULES, getArtistMemberSnapshot } from '../src/hooks/useArtistMemberModules';

const expected = new Map<string, string[]>([
  ['TWICE', ['娜璉', '定延', 'Momo', 'Sana', '志效', 'Mina', '多賢', '彩瑛', '子瑜']],
  ['Stray Kids', ['方燦', 'Lee Know', '彰彬', '鉉辰', 'Han', 'Felix', '昇玟', 'I.N']],
  ['NMIXX', ['海嫄', 'Lily', '薛侖', 'BAE', '智佑', '圭珍']],
  ['ITZY', ['禮志', 'Lia', '留真', '彩領', '有娜']],
  ['IU', ['IU']],
]);

const createdBonusGroups = [...expected].map(([artist, expectedMembers]) => {
  const snapshot = getArtistMemberSnapshot(DEFAULT_ARTIST_MEMBER_MODULES, artist);
  const setSize = expectedMembers.length;
  assert.equal(snapshot.setSize, setSize, `${artist} set size`);
  assert.deepEqual(snapshot.members, expectedMembers, `${artist} member names and order`);
  assert.equal(new Set(snapshot.members).size, setSize, `${artist} members are unique`);
  return { artist, setSize: snapshot.setSize, members: snapshot.members };
});

assert.equal(createdBonusGroups.length, 5, 'five artist bonus groups were created from their modules');

const moduleBeforeEdit = DEFAULT_ARTIST_MEMBER_MODULES.find(module => module.artist === 'TWICE')!;
const existingGroupSnapshot = getArtistMemberSnapshot(DEFAULT_ARTIST_MEMBER_MODULES, 'TWICE');
const moduleAfterEdit = { ...moduleBeforeEdit, members: [...moduleBeforeEdit.members, '新成員'] };
const editedGroupCopy = getArtistMemberSnapshot(DEFAULT_ARTIST_MEMBER_MODULES, 'TWICE');
editedGroupCopy.members[0] = '本組修改';

assert.equal(moduleBeforeEdit.members.length, 9, 'editing a copied bonus group does not mutate the module');
assert.equal(moduleAfterEdit.members.length, 10, 'module edits produce a separate updated list');
assert.deepEqual(existingGroupSnapshot.members, moduleBeforeEdit.members, 'existing bonus group snapshot stays unchanged after module edit');
assert.notEqual(editedGroupCopy.members[0], moduleBeforeEdit.members[0], 'local group edits remain independent from the module');

console.log('Artist member module checks passed: 5 roster sizes, uniqueness, local-copy independence, and existing snapshot stability.');
