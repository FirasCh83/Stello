import { useEffect, useRef, useState } from 'react';
import { useBlocker, Link } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { Undo2, Redo2, Monitor, Tablet, Smartphone, Eye } from 'lucide-react';
import { api, useData, type PublicStore } from '../lib';
import { Brand, Data, Field, Msg } from '../ui';
import { palettes, type Design, designSchema } from '../design';
import { ordered, StoreRenderer } from '../StoreRenderer';
import { editorPath, useDraft, type EditorData } from '../editor/useDraft';
import { Gate } from './Studio';
const widths = { Desktop: 1040, Tablet: 768, Mobile: 390 };
const sections = ['Profile', 'Colors', 'Typography', 'Layout', 'Products'] as const;
type Choices =
  | 'headingFont'
  | 'bodyFont'
  | 'headingSize'
  | 'bodySize'
  | 'align'
  | 'profileLayout'
  | 'avatarSize'
  | 'columns'
  | 'cardStyle'
  | 'buttonShape'
  | 'buttonStyle'
  | 'spacing'
  | 'aspect'
  | 'layout';
const colorLabels: Record<keyof Design['colors'], string> = {
  background: 'Background',
  primary: 'Brand',
  accent: 'Accent',
  text: 'Text',
  button: 'Button',
  buttonText: 'Button text',
  card: 'Card background',
  border: 'Border',
};
function Editor({ initial, store }: { initial: EditorData; store: PublicStore }) {
  const ed = useDraft(initial),
    { d, edit, meta } = ed,
    [section, setSection] = useState<(typeof sections)[number]>('Profile'),
    [view, setView] = useState<keyof typeof widths>('Desktop'),
    [preview, setPreview] = useState(false),
    [file, setFile] = useState<File | null>(null),
    [url, setUrl] = useState<string | null>(null),
    [copied, setCopied] = useState('');
  const upload = useMutation({
    mutationFn: async (f: File) => {
      const b = new FormData();
      b.append('file', f);
      return api<{ id: string }>('/onboarding/images', 'POST', b);
    },
    onSuccess: (r) => {
      edit({ avatarId: r.id });
      setFile(null);
    },
  });
  useEffect(() => {
    if (!file) {
      setUrl(null);
      return;
    }
    const u = URL.createObjectURL(file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  const blocked = ed.dirty || ed.busy || !!file;
  const blocker = useBlocker(blocked);
  useEffect(() => {
    if (!blocked) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [blocked]);
  const wrap = useRef<HTMLDivElement>(null),
    [area, setArea] = useState(0);
  useEffect(() => {
    if (!wrap.current) return;
    const o = new ResizeObserver(([e]) => setArea(e.contentRect.width));
    o.observe(wrap.current);
    return () => o.disconnect();
  }, []);
  const items = ordered(
    store.products.filter((p) => p.status === 'PUBLISHED' && !p.moderated),
    d.order,
  );
  const act = (action: 'publish' | 'restore' | 'unpublish' | 'reload') => {
    const text = {
      publish: 'Publish this design to your public storefront?',
      restore: meta.publishedConfig
        ? 'Replace the current draft with the last published design?'
        : 'Reset the draft to your setup profile?',
      unpublish: 'Hide your storefront from the public?',
      reload: 'Discard local edits and load the latest saved draft?',
    }[action];
    if (window.confirm(text)) void ed.perform(action);
  };
  const choice = (k: Choices, label: string) => (
    <Field label={label}>
      <select value={d[k]} onChange={(e) => edit({ [k]: e.target.value })}>
        {(k === 'layout'
          ? designSchema.shape.layout.unwrap().options
          : designSchema.shape[k].options
        ).map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </Field>
  );
  const text = (k: 'displayName' | 'name' | 'username', label: string) => (
    <Field label={label}>
      <input
        value={d[k]}
        maxLength={k === 'username' ? 32 : 80}
        onChange={(e) => edit({ [k]: e.target.value }, k)}
      />
    </Field>
  );
  const reorder = (i: number, j: number) => {
    const ids = items.map((p) => p.id);
    [ids[i], ids[j]] = [ids[j], ids[i]];
    edit({ order: ids });
  };
  const invalid = !!ed.validation;
  const noWrite = ed.busy || ed.conflict || !!file;
  const storeURL = location.origin + '/' + meta.username;
  return (
    <div className={'workshop ' + (preview ? 'preview-mode' : '')}>
      <header className="editor-bar">
        <div className="editor-title">
          <Brand />
          <div>
            <small>STUDIO / DESIGN</small>
            <h1>Store editor</h1>
          </div>
        </div>
        <div className="actions">
          <span role="status" className="save-state">
            {ed.status}
          </span>
          <button
            className="secondary small"
            aria-label="Undo"
            disabled={!ed.canUndo || ed.busy || !!file}
            onClick={() => ed.undo()}
          >
            <Undo2 size={16} />
          </button>
          <button
            className="secondary small"
            aria-label="Redo"
            disabled={!ed.canRedo || ed.busy || !!file}
            onClick={() => ed.undo(true)}
          >
            <Redo2 size={16} />
          </button>
          <button
            className="secondary small"
            aria-pressed={preview}
            onClick={() => setPreview(!preview)}
          >
            <Eye size={16} />
            {preview ? 'Edit settings' : 'Preview draft'}
          </button>
          <button
            className="secondary small"
            disabled={noWrite || invalid || !ed.dirty}
            onClick={() => ed.perform('save')}
          >
            {ed.error ? 'Retry save' : 'Save draft'}
          </button>
          <button className="small" disabled={noWrite || invalid} onClick={() => act('publish')}>
            Publish changes
          </button>
        </div>
      </header>
      {blocker.state === 'blocked' && (
        <div className="message between" role="alertdialog" aria-label="Unsaved changes">
          <strong>Leave the editor before your changes are saved?</strong>
          <div className="actions">
            <button onClick={() => blocker.reset()}>Keep editing</button>
            <button className="secondary" onClick={() => blocker.proceed()}>
              Leave editor
            </button>
          </div>
        </div>
      )}
      <Msg error={ed.error} ok={ed.notice || undefined} />
      {ed.conflict && (
        <button className="secondary" onClick={() => act('reload')}>
          Reload latest draft
        </button>
      )}
      {invalid && (
        <p role="alert" className="message bad">
          Fix before saving: {ed.validation}
        </p>
      )}
      <main className="editor-split">
        <aside className="editor-side">
          <Link to="/studio">← Back to dashboard</Link>
          <h2>Customize</h2>
          <nav className="section-tabs" aria-label="Customization sections">
            {sections.map((s) => (
              <button
                key={s}
                className={section === s ? '' : 'secondary'}
                aria-pressed={section === s}
                onClick={() => setSection(s)}
              >
                {s}
              </button>
            ))}
          </nav>
          <fieldset className="editor-fields stack" disabled={ed.exclusive}>
            <legend>{section} settings</legend>
            {section === 'Profile' && (
              <>
                {text('name', 'Store name')}
                {text('displayName', 'Display name')}
                {text('username', 'Store username')}
                <Field label="Biography">
                  <textarea
                    rows={3}
                    maxLength={500}
                    value={d.bio}
                    onChange={(e) => edit({ bio: e.target.value }, 'bio')}
                  />
                </Field>
                <Field label="Social links" hint="One HTTPS URL per line, up to five.">
                  <textarea
                    value={d.socials.join('\n')}
                    onChange={(e) => edit({ socials: e.target.value.split('\n') }, 'socials')}
                  />
                </Field>
                <Field label="Profile picture" hint="JPEG, PNG or WebP">
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    disabled={upload.isPending}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) {
                        setFile(f);
                        upload.mutate(f);
                      }
                      e.target.value = '';
                    }}
                  />
                </Field>
                {upload.isPending && <p>Preparing private image…</p>}
                <Msg error={upload.error} />
                {file && upload.isError && (
                  <div className="actions">
                    <button onClick={() => upload.mutate(file)}>Retry image</button>
                    <button
                      className="secondary"
                      onClick={() => {
                        setFile(null);
                        upload.reset();
                      }}
                    >
                      Discard image
                    </button>
                  </div>
                )}
                {d.avatarId && !file && (
                  <button className="secondary" onClick={() => edit({ avatarId: null })}>
                    Remove picture
                  </button>
                )}
                {choice('avatarSize', 'Image size')}
                {choice('align', 'Alignment')}
              </>
            )}
            {section === 'Colors' && (
              <>
                <Field label="Color palette">
                  <select
                    value={d.theme}
                    onChange={(e) => {
                      const theme = e.target.value as Design['theme'];
                      edit({ theme, colors: { ...palettes[theme] } });
                    }}
                  >
                    {Object.keys(palettes).map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </Field>
                <button
                  className="secondary small"
                  onClick={() => edit({ colors: { ...palettes[d.theme] } })}
                >
                  Reset palette colors
                </button>
                <div className="swatch-fields">
                  {(Object.keys(colorLabels) as (keyof Design['colors'])[]).map((k) => (
                    <Field key={k} label={colorLabels[k]} hint={d.colors[k]}>
                      <input
                        type="color"
                        value={d.colors[k]}
                        onChange={(e) =>
                          edit({ colors: { ...d.colors, [k]: e.target.value } }, 'color-' + k)
                        }
                      />
                    </Field>
                  ))}
                </div>
              </>
            )}
            {section === 'Typography' && (
              <>
                {choice('headingFont', 'Heading font')}
                {choice('bodyFont', 'Body font')}
                {choice('headingSize', 'Heading size')}
                {choice('bodySize', 'Body size')}
              </>
            )}
            {section === 'Layout' && (
              <>
                <div className="stack">
                  <small>LAYOUT PRESETS</small>
                  <div className="actions">
                    {(['Gallery', 'Editorial', 'Spotlight'] as const).map((preset, i) => (
                      <button
                        key={preset}
                        className="secondary small"
                        onClick={() =>
                          edit({
                            layout: i === 1 ? 'LIST' : 'GRID',
                            columns: i === 2 ? '1' : '2',
                            align: i === 2 ? 'Center' : 'Start',
                            profileLayout: i === 0 ? 'Side by side' : 'Stacked',
                            spacing: i === 2 ? 'Airy' : 'Balanced',
                          })
                        }
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>
                {choice('align', 'Content alignment')}
                {choice('profileLayout', 'Profile layout')}
                {choice('layout', 'Product layout')}
                {choice('cardStyle', 'Card style')}
                {choice('buttonShape', 'Button shape')}
                {choice('buttonStyle', 'Button style')}
                {choice('spacing', 'Spacing')}
              </>
            )}
            {section === 'Products' && (
              <>
                {choice('aspect', 'Image aspect ratio')}
                {choice('columns', 'Grid columns')}
                {choice('cardStyle', 'Product card style')}
                {(['showTitle', 'showDescription'] as const).map((k) => (
                  <label key={k} className="check">
                    <input
                      type="checkbox"
                      checked={d[k]}
                      onChange={(e) => edit({ [k]: e.target.checked })}
                    />
                    {k === 'showTitle' ? 'Show product title' : 'Show product description'}
                  </label>
                ))}
                <h3>Collection order</h3>
                {items.length ? (
                  <ol className="order-list">
                    {items.map((p, i) => (
                      <li key={p.id}>
                        {p.title}
                        <div>
                          <button
                            className="secondary small"
                            disabled={i === 0}
                            aria-label={'Move ' + p.title + ' up'}
                            onClick={() => reorder(i, i - 1)}
                          >
                            ↑
                          </button>
                          <button
                            className="secondary small"
                            disabled={i === items.length - 1}
                            aria-label={'Move ' + p.title + ' down'}
                            onClick={() => reorder(i, i + 1)}
                          >
                            ↓
                          </button>
                        </div>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p>Publish a product in your catalog to arrange it here.</p>
                )}
              </>
            )}
          </fieldset>
          <details className="draft-tools">
            <summary>Draft & publication</summary>
            <p>Autosave only updates your private draft. Publishing makes it visible.</p>
            <div className="stack">
              <button
                className="secondary small"
                disabled={!ed.dirty || ed.busy || !!file}
                onClick={() => {
                  if (window.confirm('Discard unsaved edits?')) ed.discard();
                }}
              >
                Discard unsaved changes
              </button>
              <button className="secondary small" disabled={noWrite} onClick={() => act('restore')}>
                {meta.publishedConfig ? 'Restore published design' : 'Reset draft to profile'}
              </button>
              {meta.published && (
                <>
                  <a href={storeURL} target="_blank" rel="noreferrer">
                    Open public storefront ↗
                  </a>
                  <button
                    className="secondary small"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(storeURL);
                        setCopied('Link copied.');
                      } catch {
                        setCopied(storeURL);
                      }
                    }}
                  >
                    Copy public link
                  </button>
                  {copied && <small role="status">{copied}</small>}
                  <button className="danger small" disabled={noWrite} onClick={() => act('unpublish')}>
                    Unpublish storefront
                  </button>
                </>
              )}
            </div>
          </details>
        </aside>
        <section className="proof-board" aria-label="Live preview">
          <div className="proof-tools">
            <div>
              <small>LIVE PREVIEW</small>
              <p>
                {view} · {widths[view]} px
              </p>
            </div>
            <div className="device-tabs">
              {(
                [
                  ['Desktop', Monitor],
                  ['Tablet', Tablet],
                  ['Mobile', Smartphone],
                ] as const
              ).map(([v, I]) => (
                <button
                  key={v}
                  title={v}
                  aria-label={v + ' preview'}
                  aria-pressed={v === view}
                  className={v === view ? '' : 'secondary'}
                  onClick={() => setView(v)}
                >
                  <I size={16} />
                </button>
              ))}
            </div>
          </div>
          <div ref={wrap} className="proof-wrap">
            <div
              className="proof-device"
              style={{ width: widths[view], zoom: Math.min(1, (area || widths[view]) / widths[view]) }}
            >
              <StoreRenderer
                d={d}
                products={items}
                avatar={url || (d.avatarId ? '/api/onboarding/images/' + d.avatarId : null)}
                mode="editor"
              />
            </div>
          </div>
          <p className="proof-note">Private draft · Only published, unmoderated products are shown.</p>
        </section>
      </main>
    </div>
  );
}
function LoadEditor() {
  const config = useData<EditorData>(editorPath),
    preview = useData<PublicStore>('/studio/preview');
  return (
    <Data q={config}>
      {(s) => <Data q={preview}>{(p) => <Editor key={p.id} store={p} initial={s} />}</Data>}
    </Data>
  );
}
export function StoreEditor() {
  return (
    <Gate>
      <LoadEditor />
    </Gate>
  );
}
