import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowUpRight, ShoppingBag, LockKeyhole } from 'lucide-react';
import { api, dinars, useData, type PublicStore, type PublicProduct, type Order } from '../lib';
import { Brand, Card, Cover, Data, Empty, Field, Footer, Frame, Msg } from '../ui';
export function Storefront({ preview = false }: { preview?: boolean }) {
  const { handle } = useParams();
  const q = useData<PublicStore>(preview ? '/studio/preview' : '/stores/' + handle);
  return (
    <Data q={q}>
      {(s) => (
        <div className={'theme theme-' + s.theme}>
          <div className="wrap nav">
            <Brand />
            {preview ? (
              <Link to="/studio/store">Back to editor ↗</Link>
            ) : (
              <Link to="/register">Create a studio ↗</Link>
            )}
          </div>
          <main className="wrap section">
            {preview && <p className="message">Private preview · includes draft products</p>}
            <div className="creator-intro">
              <div className="avatar">
                {s.creator.avatar ? (
                  <img src={s.creator.avatar} alt="" />
                ) : (
                  s.creator.displayName.slice(0, 1)
                )}
              </div>
              <div>
                <span className="kicker">INDEPENDENT CREATOR / @{s.creator.username}</span>
                <h1>{s.name}</h1>
                <strong>{s.creator.displayName}</strong>
                <p>{s.creator.bio}</p>
                <div className="actions">
                  {s.creator.socials.map((link, i) => (
                    <a href={link} key={i} target="_blank" rel="noopener noreferrer">
                      {new URL(link).hostname} <ArrowUpRight size={13} />
                    </a>
                  ))}
                </div>
              </div>
            </div>
            <div className="between">
              <h2>The collection</h2>
              <span>{s.products.length} resources</span>
            </div>
            {s.products.length ? (
              <div className={'catalog ' + s.layout.toLowerCase()}>
                {s.products.map((p) => (
                  <Card
                    key={p.id}
                    p={p}
                    to={
                      preview ? `/studio/products/${p.id}/preview` : `/${s.creator.username}/p/${p.id}`
                    }
                  />
                ))}
              </div>
            ) : (
              <Empty>No published resources yet. Check back soon.</Empty>
            )}
          </main>
          <Footer />
        </div>
      )}
    </Data>
  );
}
export function ProductPage() {
  const { id, handle } = useParams();
  const q = useData<PublicProduct>('/products/' + id);
  const [reason, setReason] = useState('');
  const m = useMutation({ mutationFn: () => api(`/products/${id}/report`, 'POST', { reason }) });
  return (
    <Frame>
      <Data q={q}>
        {(p) =>
          p.store.creator.username !== handle ? (
            <Empty>This product is not in this store.</Empty>
          ) : (
            <>
              <Link to={'/' + handle} className="back">
                <ArrowLeft size={16} />
                {p.store.name}
              </Link>
              <div className={'split product-detail theme-' + p.store.theme}>
                <Cover p={p} />
                <div className="stack">
                  <span className="kicker">DIGITAL EDITION · {p.kind}</span>
                  <h1>{p.title}</h1>
                  <p>
                    By <Link to={'/' + handle}>{p.store.creator.displayName}</Link>
                  </p>
                  <p className="description">{p.description}</p>
                  <strong className="price">{dinars(p.price)} TND</strong>
                  <Link to={'/checkout/' + p.id} className="button">
                    <ShoppingBag size={18} />
                    {p.checkoutAvailable ? 'Purchase product' : 'View checkout details'}
                  </Link>
                  {!p.checkoutAvailable && <small>Catalog pilot · payments are not yet enabled.</small>}
                </div>
              </div>
              <details>
                <summary>Report this listing</summary>
                <form
                  className="stack"
                  onSubmit={(e) => {
                    e.preventDefault();
                    m.mutate();
                  }}
                >
                  <Field label="Reason">
                    <textarea
                      value={reason}
                      required
                      minLength={8}
                      maxLength={500}
                      onChange={(e) => setReason(e.target.value)}
                    />
                  </Field>
                  <button disabled={m.isPending || m.isSuccess}>Send report</button>
                  <Msg error={m.error} ok={m.isSuccess ? 'Report received for review.' : undefined} />
                </form>
              </details>
            </>
          )
        }
      </Data>
    </Frame>
  );
}
export function Checkout() {
  const { id } = useParams();
  const q = useData<PublicProduct>('/products/' + id);
  const f = useForm<{ name: string; email: string }>();
  const m = useMutation({
    mutationFn: async (v: { name: string; email: string }) => {
      const r = await api<{ checkoutUrl: string }>('/checkout', 'POST', { productId: id, ...v });
      window.location.assign(r.checkoutUrl);
    },
  });
  return (
    <Frame>
      <div className="narrow">
        <span className="kicker">
          <LockKeyhole size={15} /> GUEST CHECKOUT
        </span>
        <h1>Complete your purchase.</h1>
        <Data q={q}>
          {(p) => (
            <div className="panel stack">
              <div className="between">
                <div>
                  <small>ORDER SUMMARY</small>
                  <h3>{p.title}</h3>
                  <span>{p.store.name}</span>
                </div>
                <strong>{dinars(p.price)} TND</strong>
              </div>
              {p.checkoutAvailable ? (
                <form className="stack" onSubmit={f.handleSubmit((v) => m.mutate(v))}>
                  <Field label="Your name">
                    <input
                      autoComplete="name"
                      minLength={2}
                      maxLength={100}
                      required
                      {...f.register('name')}
                    />
                  </Field>
                  <Field label="Delivery email">
                    <input type="email" autoComplete="email" required {...f.register('email')} />
                  </Field>
                  <p>
                    You’ll continue to the payment provider. Your download is emailed only after payment
                    is verified.
                  </p>
                  <Msg error={m.error} />
                  <button disabled={m.isPending}>
                    {m.isPending ? 'Preparing checkout…' : 'Continue to payment'}
                  </button>
                </form>
              ) : (
                <div className="message">
                  <strong>Checkout isn’t open for this store.</strong>
                  <p>
                    No payment has been taken. The creator can share this catalog while payment approval
                    is pending.
                  </p>
                  <Link to={'/' + p.store.creator.username}>Back to storefront</Link>
                </div>
              )}
            </div>
          )}
        </Data>
      </div>
    </Frame>
  );
}
export function Receipt() {
  const { id } = useParams();
  const q = useQuery({
    queryKey: ['receipt', id],
    queryFn: () => api<Pick<Order, 'status' | 'id' | 'amount' | 'items'>>('/receipts/' + id),
    refetchInterval: (q) => (q.state.data?.status === 'PENDING' ? 4000 : false),
  });
  return (
    <Frame>
      <div className="auth panel">
        <span className="eyebrow">ORDER RECEIPT</span>
        <Data q={q}>
          {(o) => (
            <>
              <h1>
                {o.status === 'PAID'
                  ? 'Payment confirmed.'
                  : o.status === 'PENDING'
                    ? 'Awaiting confirmation.'
                    : 'Payment not completed.'}
              </h1>
              <p>
                {o.status === 'PAID'
                  ? 'Your private download has been queued for delivery by email.'
                  : o.status === 'PENDING'
                    ? 'This page updates when the provider verifies your payment. Do not pay a second time.'
                    : 'No download has been unlocked. Contact the creator if you were charged.'}
              </p>
              <p>
                {o.items[0]?.title} · {dinars(o.amount)} TND
              </p>
              <small>
                Order {o.id} · {o.status}
              </small>
            </>
          )}
        </Data>
      </div>
    </Frame>
  );
}
export function Delivery() {
  const [cap] = useState(() => location.hash.slice(1));
  const m = useMutation({
    mutationFn: () => api<{ url: string; title: string }>('/delivery', 'POST', { token: cap }),
  });
  return (
    <Frame>
      <div className="auth panel stack">
        <span className="kicker">PERSONAL DELIVERY</span>
        <h1>Your digital edition.</h1>
        <p>
          Use your private email link to request a download. Each download URL expires in one minute.
        </p>
        <button onClick={() => m.mutate()} disabled={m.isPending || !cap}>
          {m.isPending ? 'Checking access…' : 'Prepare download'}
        </button>
        {!cap && <p role="alert">Open the personal link in your delivery email.</p>}
        <Msg error={m.error} />
        {m.data && (
          <a href={m.data.url} className="button" download>
            Download {m.data.title}
          </a>
        )}
      </div>
    </Frame>
  );
}
