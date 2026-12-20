import { useLiveQuery } from 'dexie-react-hooks';
import { FilePlus2, ImagePlus, StickyNote, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { isAndroidApp } from '../platform';
import { CharacterText } from '../components/CharacterText';
import { DiaryCover } from '../components/DiaryCover';

import { db, defaultPreferences } from '../db/database';
import { createNote, updateNote } from '../db/operations';
import { prepareNoteImage } from '../domain/note-images';
import { suggestNoteTitle } from '../services/alice-api';
import { broadcastDataChange } from '../services/broadcast';
import { useUiStore } from '../state/ui';
import type { Note } from '../domain/types';

const untitled = '未命名便签';
const localTitle = (content: string) => content.trim().split(/[\n。！？!?，,；;：:]/)[0]?.trim().slice(0, 16) || '便签';
type NoteDraft = Pick<Note, 'title' | 'content'>;
const emptyDraft: NoteDraft = { title: '', content: '' };

export function NotesPage() {
  const android = isAndroidApp();
  const navigate = useNavigate();
  const { noteId } = useParams();
  const notes = useLiveQuery(() => db.notes.orderBy('updatedAt').reverse().toArray(), []) ?? [];
  const note = notes.find((item) => item.id === noteId);
  const preferences = useLiveQuery(() => db.preferences.get('default'), []) ?? defaultPreferences;
  const notify = useUiStore((state) => state.notify);
  const latestNote = useRef<Note | undefined>(note);
  const latestPreferences = useRef(preferences);
  const draftNoteId = useRef<string | undefined>(undefined);
  const draftRef = useRef<NoteDraft>(emptyDraft);
  const [draft, setDraft] = useState<NoteDraft>(emptyDraft);
  const [imageBusy, setImageBusy] = useState(false);
  const [editingDiary, setEditingDiary] = useState(false);
  const [imageError, setImageError] = useState('');
  const finalizing = useRef(false);

  useEffect(() => {
    if (!note) {
      latestNote.current = undefined;
      draftNoteId.current = undefined;
      return;
    }
    if (draftNoteId.current !== note.id) {
      const nextDraft = { title: note.title, content: note.content };
      draftNoteId.current = note.id;
      draftRef.current = nextDraft;
      setDraft(nextDraft);
      setEditingDiary(false);
    }
    latestNote.current = { ...note, ...draftRef.current };
  }, [note]);
  useEffect(() => { latestPreferences.current = preferences; }, [preferences]);

  const updateDraft = useCallback((changes: Partial<NoteDraft>) => {
    const current = latestNote.current;
    if (!current) return;
    const nextDraft = { ...draftRef.current, ...changes };
    draftRef.current = nextDraft;
    latestNote.current = { ...current, ...nextDraft };
    setDraft(nextDraft);
    void updateNote(current.id, nextDraft);
  }, []);

  const nameUntitledNote = useCallback(async (current: Note, currentPreferences: typeof preferences) => {
    await updateNote(current.id, { title: current.title, content: current.content });
    if (!current.content.trim()) {
      await db.transaction('rw', db.notes, async () => {
        const latest = await db.notes.get(current.id);
        if (latest && !latest.title.trim() && latest.images?.length) {
          await db.notes.update(current.id, { title: '图片便签', updatedAt: new Date().toISOString() });
        }
      });
      broadcastDataChange();
      return;
    }
    let title: string;
    try {
      title = await suggestNoteTitle({
        content: current.content,
        preferences: currentPreferences,
        apiBaseUrl: currentPreferences.apiBaseUrl,
      });
    } catch {
      title = localTitle(current.content);
      notify({
        id: `note-title-${current.id}`,
        title: '便签已保存',
        body: '模型未能命名，已根据正文生成本地标题。',
      });
    }
    await db.transaction('rw', db.notes, async () => {
      const latest = await db.notes.get(current.id);
      if (latest && !latest.title.trim() && latest.content === current.content) {
        await db.notes.update(current.id, { title: title.trim().slice(0, 16) || localTitle(current.content), updatedAt: new Date().toISOString() });
      }
    });
    broadcastDataChange();
  }, [notify]);

  useEffect(() => {
    finalizing.current = false;

    return () => {
      const current = latestNote.current;
      if (!current || finalizing.current || (!current.content.trim() && !current.images?.length) || current.title.trim()) return;
      finalizing.current = true;
      void nameUntitledNote(current, latestPreferences.current);
    };
  }, [nameUntitledNote, noteId]);

  async function addNote() {
    const created = await createNote();
    navigate(`/notes/${created.id}`);
  }

  function closeNote() {
    const current = latestNote.current ?? note;
    if (!current) return navigate('/notes');
    if ((!current.content.trim() && !current.images?.length) || current.title.trim()) return navigate('/notes');
    finalizing.current = true;
    void nameUntitledNote(current, preferences);
    navigate('/notes');
  }

  async function addImages(files: FileList | null) {
    const current = latestNote.current;
    if (!current || !files?.length) return;
    setImageError('');
    setImageBusy(true);
    try {
      const additions = [];
      for (const file of Array.from(files)) {
        if ((latestNote.current?.images?.length ?? 0) + additions.length >= 4) throw new Error('一张便签最多放 4 张图片。');
        additions.push({ id: crypto.randomUUID(), dataUrl: await prepareNoteImage(file) });
      }
      const allNotes = await db.notes.toArray();
      const imageBytes = allNotes.reduce((sum, item) => sum + (item.images ?? []).reduce((size, image) => size + image.dataUrl.length, 0), 0);
      const additionsBytes = additions.reduce((sum, image) => sum + image.dataUrl.length, 0);
      if (imageBytes + additionsBytes > 6_000_000) throw new Error('便签图片总量已满，请先删除不再需要的图片。');
      const images = [...(latestNote.current?.images ?? []), ...additions];
      latestNote.current = { ...(latestNote.current ?? current), images };
      await updateNote(current.id, { images });
    } catch (error) {
      setImageError(error instanceof Error ? error.message : '添加图片失败，请重试。');
    } finally {
      setImageBusy(false);
    }
  }

  async function removeImage(imageId: string) {
    const current = latestNote.current;
    if (!current) return;
    const images = (current.images ?? []).filter((image) => image.id !== imageId);
    latestNote.current = { ...current, images };
    await updateNote(current.id, { images });
  }

  if (noteId && !note) {
    return <div className="empty-state"><h3>这张便签不存在</h3><button className="button secondary" type="button" onClick={() => navigate('/notes')}>返回便签</button></div>;
  }

  if (note) {
    const hasCurrentDraft = draftNoteId.current === note.id;
    const editorDraft = hasCurrentDraft ? draft : { title: note.title, content: note.content };
    return (
      <div className={`note-editor-page${note.diaryDate ? ' diary-note-page' : ''}`}>
        <header className="note-editor-header">
          <button className="note-close" aria-label="返回便签" type="button" disabled={imageBusy} onClick={closeNote}><X size={21} /></button>
          {note.diaryDate ? <DiaryCover day={note.diaryDate} {...editorDraft} /> : <div>{android ? <strong>便签</strong> : <><span className="eyebrow">便签</span><p>退出时会自动保存；没有标题时由 Alice 在后台命名。</p></>}</div>}
        </header>
        <input className="note-title-input" aria-label="便签标题" value={editorDraft.title} maxLength={24} placeholder="标题（可留空）" onChange={(event) => updateDraft({ title: event.target.value })} />
        {note.authorPersona && <div className="diary-author">作者：{note.authorPersona === 'whale_girl' ? '大肥鱼' : 'Alice'} · {note.diaryDate}</div>}
        {note.diaryDate && <><button type="button" className="button secondary small" onClick={() => setEditingDiary(!editingDiary)}>{editingDiary ? '预览日记' : '编辑正文'}</button>{!editingDiary && <section className="diary-reading" aria-label="日记预览"><CharacterText content={editorDraft.content} /></section>}</>}
        {(!note.diaryDate || editingDiary) && <textarea className="note-content-input" aria-label="便签内容" value={editorDraft.content} maxLength={8000} placeholder="记下任务中需要用到的内容…" onChange={(event) => updateDraft({ content: event.target.value })} onPaste={(event) => {
          if (Array.from(event.clipboardData.files).some((file) => file.type.startsWith('image/'))) {
            event.preventDefault();
            void addImages(event.clipboardData.files);
          }
        }} autoFocus={!android} />}
        {(!note.diaryDate || editingDiary || !!note.images?.length) && <section className="note-images" aria-label="便签图片">
          <label className="button secondary small note-image-add">
            <ImagePlus size={17} /> {imageBusy ? '正在添加…' : '添加图片'}
            <input type="file" accept="image/*" multiple aria-label="选择便签图片" disabled={imageBusy || (note.images?.length ?? 0) >= 4} onChange={(event) => { void addImages(event.target.files); event.target.value = ''; }} />
          </label>
          {!android && <span className="muted">可粘贴截图；最多 4 张，图片会压缩并与便签一起保存。</span>}
          {imageError && <p className="inline-error" role="alert">{imageError}</p>}
          {!!note.images?.length && <div className="note-image-grid">
            {note.images.map((image, index) => <div className="note-image" key={image.id}>
              <img src={image.dataUrl} alt={`便签图片 ${index + 1}`} />
              <button type="button" className="note-image-remove" aria-label={`删除便签图片 ${index + 1}`} onClick={() => void removeImage(image.id)}><Trash2 size={16} /></button>
            </div>)}
          </div>}
        </section>}
      </div>
    );
  }

  return (
    <div className="page-stack">
      <header className="page-header">
        <div>{!android && <span className="eyebrow">本地便签</span>}<h1>{android ? '便签' : '只留下任务需要的东西。'}</h1>{!android && <p>简单记录，点击卡片打开；没有标题的便签会在退出时由 Alice 简洁命名。</p>}</div>
        <button className="button primary" type="button" onClick={() => void addNote()}><FilePlus2 size={17} /> {android ? '新建' : '新建便签'}</button>
      </header>
      <section className="notes-grid" aria-label="便签列表">
        {notes.length ? notes.map((item) => (
          <button className="note-card" key={item.id} type="button" onClick={() => navigate(`/notes/${item.id}`)}>
            <StickyNote size={19} /><strong>{item.title.trim() || untitled}</strong>{item.authorPersona && <small>作者：{item.authorPersona === 'whale_girl' ? '大肥鱼' : 'Alice'}</small>}<span>{item.content.replace(/\[\[sticker:[a-z]+\]\]/g, '').trim() || (item.images?.length ? `${item.images.length} 张图片` : '点击开始记录')}</span>
            {!!item.images?.length && <img className="note-card-preview" src={item.images[0].dataUrl} alt="便签图片预览" />}
          </button>
        )) : <button className="empty-state actionable" type="button" onClick={() => void addNote()}><div className="empty-symbol">□</div><h3>{android ? '新建便签' : '先放下一张便签'}</h3>{!android && <p>任务材料、链接提示或临时想法，都可以留在这里。</p>}</button>}
      </section>
    </div>
  );
}
