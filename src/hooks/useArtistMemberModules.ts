import { useEffect, useState } from 'react';
import { ADMIN_EMAILS, supabase } from '../lib/supabase';

export interface ArtistMemberModule {
  id: string;
  artist: string;
  members: string[];
  updated_at?: string;
}

// Existing UI spellings are kept where the site already has an established roster.
export const DEFAULT_ARTIST_MEMBER_MODULES: ArtistMemberModule[] = [
  { id: 'twice', artist: 'TWICE', members: ['娜璉', '定延', 'Momo', 'Sana', '志效', 'Mina', '多賢', '彩瑛', '子瑜'] },
  { id: 'stray-kids', artist: 'Stray Kids', members: ['方燦', 'Lee Know', '彰彬', '鉉辰', 'Han', 'Felix', '昇玟', 'I.N'] },
  { id: 'nmixx', artist: 'NMIXX', members: ['海嫄', 'Lily', '薛侖', 'BAE', '智佑', '圭珍'] },
  { id: 'itzy', artist: 'ITZY', members: ['禮志', 'Lia', '留真', '彩領', '有娜'] },
  { id: 'iu', artist: 'IU', members: ['IU'] },
];

let cachedModules = DEFAULT_ARTIST_MEMBER_MODULES;
let cachedError = '';
let loaded = false;
let pending: Promise<void> | null = null;
const listeners = new Set<(modules: ArtistMemberModule[], error: string) => void>();

const publish = () => listeners.forEach(listener => listener(cachedModules, cachedError));

export const getArtistMemberModule = (modules: ArtistMemberModule[], artist: string) =>
  modules.find(module => module.artist.toLocaleLowerCase() === artist.toLocaleLowerCase());

export const getArtistMembers = (modules: ArtistMemberModule[], artist: string) =>
  getArtistMemberModule(modules, artist)?.members || [];

export const getArtistMemberSnapshot = (modules: ArtistMemberModule[], artist: string) => {
  const members = [...getArtistMembers(modules, artist)];
  return { members, setSize: members.length };
};

export const canManageArtistMemberModules = (email?: string) => Boolean(email && ADMIN_EMAILS.includes(email.toLowerCase()));

export async function loadArtistMemberModules(force = false) {
  if (pending) return pending;
  if (loaded && !force) return;
  pending = (async () => {
    const { data, error } = await supabase.from('artist_member_modules').select('*').order('artist');
    if (error) {
      cachedError = error.message;
      publish();
      return;
    }
    if (data) {
      cachedModules = data.map(row => ({ id: row.id, artist: row.artist, members: Array.isArray(row.members) ? row.members : [], updated_at: row.updated_at }));
      cachedError = '';
      loaded = true;
      publish();
    }
  })().finally(() => { pending = null; });
  return pending;
}

export function useArtistMemberModules() {
  const [modules, setModules] = useState(cachedModules);
  const [loadError, setLoadError] = useState(cachedError);
  useEffect(() => {
    let mounted = true;
    const update = (next: ArtistMemberModule[], error: string) => {
      if (!mounted) return;
      setModules(next);
      setLoadError(error);
    };
    listeners.add(update);
    update(cachedModules, cachedError);
    void loadArtistMemberModules();
    const channel = supabase.channel('artist-member-modules-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'artist_member_modules' }, () => { void loadArtistMemberModules(true); })
      .subscribe();
    return () => { mounted = false; listeners.delete(update); void supabase.removeChannel(channel); };
  }, []);
  return { modules, loadError };
}
