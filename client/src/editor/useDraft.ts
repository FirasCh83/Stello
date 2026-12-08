import { useCallback, useEffect, useRef, useState } from 'react';
import { api, APIError, cache } from '../lib';
import { designSchema, splitLinks, type Design } from '../design';
export type EditorData = {
  draft: Design;
  publishedConfig: Design | null;
  revision: number;
  published: boolean;
  publishedRevision: number | null;
  username: string;
};
export const editorPath = '/studio/store/editor';
const shape = (d: Design) =>
  designSchema.safeParse({ ...d, socials: splitLinks(d.socials.join('\n')) });
const key = (d: Design) => {
  const v = shape(d);
  return JSON.stringify(v.success ? v.data : d);
};
export function useDraft(initial: EditorData) {
  const [d, render] = useState(initial.draft),
    live = useRef(d),
    [meta, setMeta] = useState(initial),
    base = useRef(initial),
    [busy, setBusy] = useState(false),
    [exclusive, setExclusive] = useState(false),
    inFlight = useRef(false),
    [error, setError] = useState<Error | null>(null),
    [conflict, setConflict] = useState(false),
    [notice, setNotice] = useState('');
  const past = useRef<Design[]>([]),
    future = useRef<Design[]>([]),
    last = useRef({ key: '', time: 0 });
  const set = (v: Design) => {
    live.current = v;
    render(v);
    setNotice('');
  };
  const remember = (m: EditorData) => {
    base.current = m;
    setMeta(m);
    cache.setQueryData([editorPath], m);
  };
  const edit = (patch: Partial<Design>, group = '') => {
    const before = live.current;
    if (!group || last.current.key !== group || Date.now() - last.current.time > 900) {
      past.current = [...past.current.slice(-39), before];
    }
    future.current = [];
    last.current = { key: group, time: Date.now() };
    if (!conflict) setError(null);
    set({ ...before, ...patch });
  };
  const undo = (forward = false) => {
    const from = forward ? future : past,
      to = forward ? past : future;
    const next = from.current.pop();
    if (next) {
      to.current.push(live.current);
      last.current.key = '';
      if (!conflict) setError(null);
      set(next);
    }
  };
  const clean = shape(d),
    dirty = key(d) !== key(meta.draft);
  const perform = useCallback(
    async (action: 'save' | 'publish' | 'restore' | 'unpublish' | 'reload') => {
      if (inFlight.current) return;
      inFlight.current = true;
      setBusy(true);
      setExclusive(action !== 'save');
      setError(null);
      setNotice('');
      try {
        let m = base.current;
        const parsed = shape(live.current);
        if (action === 'reload') {
          const latest = await api<EditorData>(editorPath);
          remember(latest);
          set(latest.draft);
          past.current = [];
          future.current = [];
          setConflict(false);
          return;
        }
        if (action === 'save' || action === 'publish') {
          if (!parsed.success) throw Error('Correct the highlighted draft values before saving.');
          if (key(parsed.data) !== key(m.draft)) {
            let rev: number;
            try {
              rev = (
                await api<{ revision: number }>('/studio/store/draft', 'PATCH', {
                  revision: m.revision,
                  config: parsed.data,
                })
              ).revision;
            } catch (err) {
              if (!(err instanceof APIError && err.code === 'DRAFT_CONFLICT')) throw err;
              // A response can be lost after commit. Acknowledge only the identical, immediately following draft.
              const latest = await api<EditorData>(editorPath);
              if (latest.revision !== m.revision + 1 || key(latest.draft) !== key(parsed.data))
                throw err;
              rev = latest.revision;
            }
            m = { ...m, revision: rev, draft: parsed.data };
            remember(m);
          }
        }
        if (action !== 'save') {
          const { revision, draft: restored } = await api<{ revision: number; draft?: Design }>(
            '/studio/store/' + (action === 'restore' ? 'discard' : action),
            'POST',
            { revision: m.revision },
          );
          if (action === 'restore' && restored) {
            m = { ...m, revision, draft: restored };
            set(m.draft);
            past.current = [];
            future.current = [];
          }
          if (action === 'publish')
            m = {
              ...m,
              revision,
              published: true,
              publishedRevision: revision,
              publishedConfig: m.draft,
              username: m.draft.username,
            };
          if (action === 'unpublish') m = { ...m, revision, published: false };
          remember(m);
          await Promise.all([
            cache.invalidateQueries({ queryKey: ['/auth/me'] }),
            cache.invalidateQueries({ queryKey: ['/studio/preview'] }),
            cache.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith('/stores/') }),
          ]);
          setNotice(
            action === 'publish'
              ? 'Changes published.'
              : action === 'restore'
                ? m.publishedConfig
                  ? 'Published design restored to draft.'
                  : 'Initial profile restored to draft.'
                : 'Storefront unpublished.',
          );
        }
      } catch (err) {
        const e = err instanceof Error ? err : Error('Request failed');
        setError(e);
        if (e instanceof APIError && e.code === 'DRAFT_CONFLICT') setConflict(true);
      } finally {
        inFlight.current = false;
        setBusy(false);
        setExclusive(false);
      }
    },
    [],
  );
  useEffect(() => {
    if (!dirty || busy || error || conflict || !clean.success) return;
    const t = setTimeout(() => void perform('save'), 900);
    return () => clearTimeout(t);
  }, [d, dirty, busy, error, conflict, clean.success, perform]);
  useEffect(() => {
    const online = () => {
      if (!conflict && error && dirty) void perform('save');
    };
    window.addEventListener('online', online);
    return () => window.removeEventListener('online', online);
  }, [conflict, error, dirty, perform]);
  return {
    d,
    meta,
    dirty,
    busy,
    exclusive,
    error,
    notice,
    conflict,
    edit,
    undo,
    canUndo: past.current.length > 0,
    canRedo: future.current.length > 0,
    perform,
    validation: clean.success
      ? ''
      : clean.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
    discard: () => {
      set(base.current.draft);
      past.current = [];
      future.current = [];
      last.current.key = '';
      if (!conflict) setError(null);
    },
    status: busy ? 'Saving…' : error ? 'Save failed' : dirty ? 'Unsaved changes' : 'Saved',
  };
}
