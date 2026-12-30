import React, { useEffect, useState } from 'react';
import { Pencil, Plus, Save, Trash2, X } from 'lucide-react';
import { useArtistGroups } from '../hooks/useArtistGroups';
import { ArtistMemberModule, canManageArtistMemberModules, loadArtistMemberModules, useArtistMemberModules } from '../hooks/useArtistMemberModules';
import { supabase } from '../lib/supabase';

const parseMembers = (value: string) => value.split(/[,，、\n]+/).map(member => member.trim()).filter(Boolean);

interface Props { email?: string; }

export const ArtistMemberModulesPanel: React.FC<Props> = ({ email }) => {
  const { modules, loadError } = useArtistMemberModules();
  const { activeGroups } = useArtistGroups();
  const [artist, setArtist] = useState('');
  const [membersText, setMembersText] = useState('');
  const [editingId, setEditingId] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const canManage = canManageArtistMemberModules(email);

  useEffect(() => {
    if (!artist && activeGroups.length) setArtist(activeGroups[0].name);
  }, [activeGroups, artist]);

  const reset = () => {
    setEditingId('');
    setMembersText('');
    setArtist(activeGroups[0]?.name || '');
    setError('');
  };

  const edit = (module: ArtistMemberModule) => {
    setEditingId(module.id);
    setArtist(module.artist);
    setMembersText(module.members.join(', '));
    setError('');
    setNotice('');
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canManage) return;
    setError('');
    setNotice('');
    const name = artist.trim();
    const members = parseMembers(membersText);
    if (!name) return setError('請選擇或輸入藝人團體名稱。');
    if (!members.length || members.some(member => !member)) return setError('請輸入至少一位成員。');
    if (new Set(members).size !== members.length) return setError('成員名稱不能重複。');
    if (modules.some(module => module.artist.toLocaleLowerCase() === name.toLocaleLowerCase() && module.id !== editingId)) return setError('這個團體已有成員模組，請編輯現有模組。');
    setSaving(true);
    const result = editingId
      ? await supabase.from('artist_member_modules').update({ artist: name, members, updated_at: new Date().toISOString() }).eq('id', editingId)
      : await supabase.from('artist_member_modules').insert({ id: name.toLocaleLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || crypto.randomUUID(), artist: name, members });
    setSaving(false);
    if (result.error) return setError(result.error.message.includes('duplicate') ? '這個團體已有成員模組。' : result.error.message);
    await loadArtistMemberModules(true);
    setNotice(editingId ? `${name} 成員模組已更新；既有商品、特典組和訂單名單不會改變。` : `${name} 成員模組已新增。`);
    reset();
  };

  const remove = async (module: ArtistMemberModule) => {
    if (!canManage || !window.confirm(`刪除「${module.artist}」成員模組？既有商品、特典組及訂單名單會保留。`)) return;
    setError('');
    setNotice('');
    const { error: deleteError } = await supabase.from('artist_member_modules').delete().eq('id', module.id);
    if (deleteError) return setError(deleteError.message);
    await loadArtistMemberModules(true);
    if (editingId === module.id) reset();
    setNotice(`${module.artist} 成員模組已刪除；既有商品、特典組和訂單名單未變更。`);
  };

  return <section className="space-y-5">
    <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
      <h2 className="text-lg font-bold text-slate-900">成員模組</h2>
      <p className="mt-1 text-xs text-slate-500">模組只作為新商品與特典組的名單範本。套用時會複製名單，之後修改模組不會更動已建立的資料。</p>
      {(notice || loadError) && <p role="status" className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">{notice || '目前無法讀取成員模組。'}</p>}
      {error && <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-700">{error}</p>}
      {canManage && <form onSubmit={save} className="mt-4 rounded-2xl border border-rose-100 bg-rose-50/40 p-4">
        <div className="mb-3 flex items-center justify-between gap-2"><h3 className="text-sm font-bold text-slate-900">{editingId ? '編輯成員模組' : '新增成員模組'}</h3>{editingId && <button type="button" onClick={reset} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-600"><X className="h-3.5 w-3.5" />取消編輯</button>}</div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs font-semibold text-slate-700">藝人團體
            <input list="artist-member-module-artists" value={artist} onChange={event => setArtist(event.target.value)} placeholder="選擇或輸入新團體名稱" className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm" />
            <datalist id="artist-member-module-artists">{activeGroups.map(group => <option key={group.id} value={group.name} />)}</datalist>
          </label>
          <label className="text-xs font-semibold text-slate-700">成員名單（逗號、頓號或換行分隔）
            <textarea value={membersText} onChange={event => setMembersText(event.target.value)} rows={3} placeholder="成員1、成員2、成員3" className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm" />
            <span className="mt-1 block text-[10px] text-slate-500">人數會依名單自動計算：{parseMembers(membersText).length} 人</span>
          </label>
        </div>
        <button type="submit" disabled={saving} className="mt-3 inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-bold text-white disabled:opacity-60">{editingId ? <Save className="h-4 w-4" /> : <Plus className="h-4 w-4" />}{saving ? '儲存中…' : editingId ? '儲存模組' : '新增模組'}</button>
      </form>}
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        {modules.map(module => <article key={module.id} className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
          <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h3 className="font-bold text-slate-900">{module.artist} <span className="text-xs font-semibold text-slate-500">({module.members.length} 人)</span></h3><p className="mt-2 break-words text-xs leading-6 text-slate-600">{module.members.join('、')}</p></div>{canManage && <div className="flex shrink-0 gap-1.5"><button type="button" onClick={() => edit(module)} aria-label={`編輯 ${module.artist} 成員模組`} className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600"><Pencil className="h-3.5 w-3.5" /></button><button type="button" onClick={() => void remove(module)} aria-label={`刪除 ${module.artist} 成員模組`} className="rounded-lg border border-rose-200 bg-white p-2 text-rose-700"><Trash2 className="h-3.5 w-3.5" /></button></div>}</div>
        </article>)}
      </div>
    </div>
  </section>;
};
