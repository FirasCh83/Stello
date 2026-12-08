import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useMutation } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, cache, dinars, millimes, upload, useData, type Product } from '../lib';
import { Cover, Data, Empty, Field, Msg } from '../ui';
import { Head } from './Studio';
export function ProductList() {
  const q = useData<Product[]>('/studio/products');
  return (
    <>
      <Head tag="STUDIO / CATALOG" title="Your products">
        <Link className="button" to="/studio/products/new">
          Add product
        </Link>
      </Head>
      <Data q={q}>
        {(rows) =>
          rows.length ? (
            <div className="catalog grid">
              {rows.map((p) => (
                <Link key={p.id} className="product-card" to={'/studio/products/' + p.id}>
                  <Cover p={p} />
                  <div className="card-body">
                    <span className="pill">{p.moderated ? 'UNDER REVIEW' : p.status}</span>
                    <h3>{p.title}</h3>
                    <div className="between">
                      <strong>{dinars(p.price)} TND</strong>
                      <span>Edit ↗</span>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          ) : (
            <Empty>No products yet. Add your first downloadable resource.</Empty>
          )
        }
      </Data>
    </>
  );
}
type Form = { title: string; slug: string; description: string; kind: string; price: string };
function Editor({ p }: { p?: Product }) {
  const nav = useNavigate();
  const f = useForm<Form>({
    defaultValues: {
      title: p?.title ?? '',
      slug: p?.slug ?? '',
      description: p?.description ?? '',
      kind: p?.kind ?? 'PDF',
      price: p ? dinars(p.price) : '',
    },
  });
  const [file, setFile] = useState<File>(),
    [cover, setCover] = useState<File>(),
    [savedId, setSavedId] = useState(p?.id);
  const [note, setNote] = useState('');
  const m = useMutation({
    mutationFn: async (v: Form) => {
      setNote('');
      const data = { ...v, price: millimes(v.price) };
      let pid = savedId;
      if (pid) await api('/studio/products/' + pid, 'PATCH', data);
      else {
        pid = (await api<Product>('/studio/products', 'POST', data)).id;
        setSavedId(pid);
      }
      if (file) {
        await upload(`/studio/products/${pid}/file`, file);
        setFile(undefined);
      }
      if (cover) {
        await upload(`/studio/products/${pid}/cover`, cover);
        setCover(undefined);
      }
      await cache.invalidateQueries();
      setNote('Product saved.');
      nav('/studio/products/' + pid, { replace: true });
    },
  });
  const act = useMutation({
    mutationFn: async (action: 'publish' | 'archive') => {
      if (!p) return;
      setNote('');
      if (action === 'archive') {
        await api('/studio/products/' + p.id, 'DELETE');
        await cache.invalidateQueries();
        nav('/studio/products');
      } else {
        await api('/studio/products/' + p.id, 'PATCH', {
          status: p.status === 'PUBLISHED' ? 'DRAFT' : 'PUBLISHED',
        });
        await cache.invalidateQueries();
        setNote('Publication updated.');
      }
    },
  });
  return (
    <>
      <Head tag="STUDIO / PRODUCT EDITOR" title={p ? 'Edit product' : 'New product'}>
        {p && (
          <Link className="secondary" to={`/studio/products/${p.id}/preview`}>
            Preview ↗
          </Link>
        )}
      </Head>
      <form className="panel stack" onSubmit={f.handleSubmit((v) => m.mutate(v))}>
        <Field label="Product title">
          <input required minLength={2} maxLength={120} {...f.register('title')} />
        </Field>
        <Field label="Product slug" hint="Lowercase words separated by hyphens.">
          <input
            required
            pattern="[a-z0-9]+(?:\x2D[a-z0-9]+)*"
            maxLength={80}
            {...f.register('slug')}
          />
        </Field>
        <Field label="Description">
          <textarea required minLength={5} maxLength={4000} rows={4} {...f.register('description')} />
        </Field>
        <div className="pair">
          <Field label="Product type">
            <select {...f.register('kind')}>
              {['PDF', 'EBOOK', 'TEMPLATE', 'RESOURCE'].map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </Field>
          <Field label="Price in TND" hint="Up to three decimal places.">
            <input required inputMode="decimal" placeholder="35.000" {...f.register('price')} />
          </Field>
        </div>
        <Field
          label="Digital file"
          hint={
            p?.file
              ? `Current file: ${p.file.filename}. Leave empty to keep it.`
              : 'PDF, EPUB, ZIP, TXT or CSV · up to 12 MiB.'
          }
        >
          <input
            type="file"
            accept=".pdf,.epub,.zip,.txt,.csv"
            onChange={(e) => setFile(e.target.files?.[0])}
          />
        </Field>
        <Field label="Cover image" hint="JPEG, PNG or WebP · optional">
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => setCover(e.target.files?.[0])}
          />
        </Field>
        <Msg error={m.error || act.error} ok={note} />
        <button disabled={m.isPending || act.isPending}>
          {m.isPending ? 'Saving…' : 'Save product'}
        </button>
      </form>
      {p && (
        <div className="panel between">
          <p>
            Status: <b>{p.moderated ? 'Under review' : p.status}</b>
          </p>
          <div className="actions">
            <button
              className="secondary"
              disabled={act.isPending || m.isPending || p.moderated}
              onClick={() => act.mutate('publish')}
            >
              {p.status === 'PUBLISHED' ? 'Unpublish product' : 'Publish product'}
            </button>
            <button
              className="danger"
              disabled={act.isPending || m.isPending}
              onClick={() => {
                if (
                  window.confirm(
                    'Remove this product from your catalog? Existing purchases retain their files.',
                  )
                )
                  act.mutate('archive');
              }}
            >
              Delete product
            </button>
          </div>
        </div>
      )}
    </>
  );
}
export function EditProduct() {
  const { id } = useParams();
  return id ? <Loaded id={id} /> : <Editor key="new" />;
}
function Loaded({ id }: { id: string }) {
  const q = useData<Product>('/studio/products/' + id);
  return <Data q={q}>{(p) => <Editor p={p} key={p.id} />}</Data>;
}
export function ProductPreview() {
  const { id } = useParams(),
    q = useData<Product>('/studio/products/' + id);
  return (
    <Data q={q}>
      {(p) => (
        <>
          <Head tag="PRIVATE PREVIEW" title={p.title} />
          <div className="split">
            <Cover p={p} />
            <div>
              <p className="description">{p.description}</p>
              <strong>{dinars(p.price)} TND</strong>
              <p>{p.status} · Preview does not accept payments.</p>
              <Link className="secondary" to={'/studio/products/' + id}>
                Back to editor
              </Link>
            </div>
          </div>
        </>
      )}
    </Data>
  );
}
