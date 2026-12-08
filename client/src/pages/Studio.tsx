import { useState, type ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Link, NavLink, Navigate, Outlet, useNavigate, useParams } from 'react-router-dom';
import {
  Boxes,
  ChartNoAxesColumn,
  ExternalLink,
  LayoutDashboard,
  PanelTop,
  ReceiptText,
  ShieldCheck,
} from 'lucide-react';
import {
  api,
  APIError,
  cache,
  dinars,
  useAction,
  useData,
  useMe,
  type Order,
  type Overview,
  type User,
} from '../lib';
import { Brand, Data, Empty, Frame, Loading, Msg, Pager } from '../ui';
import { defaultProfile, ProfileForm } from './Auth';
export function Gate({
  children,
  admin = false,
  onboard = false,
}: {
  children: ReactNode;
  admin?: boolean;
  onboard?: boolean;
}) {
  const q = useMe();
  if (q.isPending) return <Loading />;
  if (q.error) {
    if (q.error instanceof APIError && q.error.status === 401) return <Navigate replace to="/login" />;
    return (
      <Frame>
        <Msg error={q.error} />
      </Frame>
    );
  }
  const u = q.data!;
  if (admin && u.role !== 'ADMIN')
    return (
      <Frame>
        <h1>Access denied.</h1>
        <Link to="/studio">Back to studio</Link>
      </Frame>
    );
  if (!admin && u.role === 'ADMIN') return <Navigate replace to="/admin" />;
  if (!admin && u.role === 'CUSTOMER')
    return (
      <Frame>
        <h1>Customer account</h1>
        <p>Open the personal delivery links in your purchase emails to download your products.</p>
        <SignOut />
      </Frame>
    );
  if (!admin && !onboard && !u.profile) return <Navigate to="/onboarding" replace />;
  if (onboard && u.profile) return <Navigate to="/studio" replace />;
  return <>{children}</>;
}
export function SignOut() {
  const nav = useNavigate();
  const m = useMutation({
    mutationFn: () => api('/auth/logout', 'POST'),
    onSuccess: () => {
      cache.clear();
      nav('/login', { replace: true });
    },
  });
  return (
    <>
      <button className="secondary small" disabled={m.isPending} onClick={() => m.mutate()}>
        Sign out
      </button>
      <Msg error={m.error} />
    </>
  );
}
export function Onboard() {
  return (
    <Gate onboard>
      <Frame>
        <section className="auth wide panel">
          <span className="eyebrow">STELLO / ONBOARDING</span>
          <h1>Make it yours.</h1>
          <ProfileForm initial={defaultProfile} setup />
        </section>
      </Frame>
    </Gate>
  );
}
const links = [
  ['/studio', 'Overview', LayoutDashboard],
  ['/studio/products', 'Products', Boxes],
  ['/studio/orders', 'Orders', ReceiptText],
  ['/studio/analytics', 'Analytics', ChartNoAxesColumn],
  ['/studio/store', 'Storefront', PanelTop],
] as const;
function Verified({ u }: { u: User }) {
  const m = useAction(() => api('/auth/resend', 'POST'));
  return !u.verified ? (
    <div className="message between">
      <span>Verify your email before publishing.</span>
      <button
        className="secondary small"
        disabled={m.isPending || m.isSuccess}
        onClick={() => m.mutate(undefined)}
      >
        Resend verification
      </button>
      <Msg error={m.error} ok={m.isSuccess ? 'Verification email queued.' : undefined} />
    </div>
  ) : null;
}
export function Shell({ admin = false }: { admin?: boolean }) {
  const u = useMe();
  return (
    <Gate admin={admin}>
      <div className="workspace">
        <aside className="rail">
          <Brand />
          <span className="rail-label">{admin ? 'OPERATIONS CONSOLE' : 'CREATOR WORKSPACE'}</span>
          <nav>
            {admin ? (
              <NavLink end to="/admin">
                <ShieldCheck />
                Administration
              </NavLink>
            ) : (
              links.map(([to, label, Icon]) => (
                <NavLink to={to} end={to === '/studio'} key={to}>
                  <Icon />
                  {label}
                </NavLink>
              ))
            )}
          </nav>
          <div className="rail-foot">
            STELLO / TUNISIA <br />
            Free pilot edition
          </div>
        </aside>
        <div className="workspace-main">
          <header className="topbar">
            <span>{admin ? 'Platform operations' : u.data?.profile?.store.name}</span>
            <div className="actions">
              {!admin && u.data?.profile?.store.published && (
                <Link to={'/' + u.data.profile.username}>
                  Public store <ExternalLink size={14} />
                </Link>
              )}
              <SignOut />
            </div>
          </header>
          <main className="desk fade">
            {u.data && !admin && <Verified u={u.data} />}
            <Outlet />
          </main>
        </div>
      </div>
    </Gate>
  );
}
export function Head({ tag, title, children }: { tag: string; title: string; children?: ReactNode }) {
  return (
    <div className="desk-head">
      <span className="eyebrow">{tag}</span>
      <div className="between">
        <h1>{title}</h1>
        {children}
      </div>
    </div>
  );
}
export function Metrics({ rows }: { rows: [string, string | number][] }) {
  return (
    <dl className="metrics">
      {rows.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
export function OrderList({ rows }: { rows: Order[] }) {
  return rows.length ? (
    <ul className="list">
      {rows.map((o) => (
        <li key={o.id}>
          <Link to={'/studio/orders/' + o.id}>
            <strong>{o.items[0]?.title}</strong>
            <small>
              {o.buyerName} · {new Date(o.createdAt).toLocaleDateString()}
            </small>
          </Link>
          <span className="pill">{o.status}</span>
          <strong>{dinars(o.amount)} TND</strong>
        </li>
      ))}
    </ul>
  ) : (
    <Empty>No orders yet. Share a published product to introduce your collection.</Empty>
  );
}
export function OverviewPage({ analytics = false }: { analytics?: boolean }) {
  const q = useData<Overview>('/studio/overview'),
    u = useMe();
  return (
    <>
      <Head
        tag={analytics ? 'STUDIO / ANALYTICS' : 'STUDIO / OVERVIEW'}
        title={
          analytics ? 'Sales performance' : `Welcome, ${u.data?.profile?.displayName ?? 'creator'}.`
        }
      />
      <Data q={q}>
        {(d) => (
          <>
            <Metrics
              rows={[
                ['Confirmed gross revenue', dinars(d.gross) + ' TND'],
                ['Successful sales', d.sales],
                ['Published products', d.published],
              ]}
            />
            <p className="note">
              Confirmed sales only. Gross before fees; not a payout or an available balance.
            </p>
            {analytics ? (
              <section className="panel">
                <h2>Product performance</h2>
                <p className="note">Top 25 products by confirmed units sold.</p>
                {d.performance.length ? (
                  <div className="table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>Product</th>
                          <th>Successful sales</th>
                          <th>Gross (TND)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {d.performance.map((p) => (
                          <tr key={p.id}>
                            <td>{p.title}</td>
                            <td>{p.sales}</td>
                            <td>{dinars(p.gross)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <Empty>Add a product to start tracking performance.</Empty>
                )}
              </section>
            ) : (
              <>
                <div className="callout">
                  <div>
                    <span className="eyebrow">YOUR NEXT EDITION</span>
                    <h2>Make room for your next idea.</h2>
                    <p>Publish a digital resource to your own storefront.</p>
                  </div>
                  <Link className="button" to="/studio/products/new">
                    Add product ↗
                  </Link>
                </div>
                <section className="panel">
                  <div className="between">
                    <h2>Recent orders</h2>
                    <Link to="/studio/orders">All orders ↗</Link>
                  </div>
                  <OrderList rows={d.recent} />
                </section>
              </>
            )}
          </>
        )}
      </Data>
    </>
  );
}
export function Orders() {
  const [page, set] = useState(1);
  const q = useData<Order[]>('/studio/orders?page=' + page);
  return (
    <>
      <Head tag="STUDIO / ORDERS" title="Orders" />
      <Data q={q}>
        {(rows) => (
          <section className="panel">
            <OrderList rows={rows} />
            <Pager page={page} count={rows.length} set={set} />
          </section>
        )}
      </Data>
    </>
  );
}
export function OrderDetail() {
  const { id } = useParams(),
    q = useData<Order>('/studio/orders/' + id);
  return (
    <>
      <Head tag="STUDIO / ORDERS" title="Order details" />
      <Data q={q}>
        {(o) => (
          <div className="panel stack">
            <small>Order {o.id}</small>
            <h2>{o.items[0]?.title}</h2>
            <p>
              {o.buyerName} · {o.buyerEmail}
            </p>
            <strong>
              {dinars(o.amount)} TND · {o.status}
            </strong>
            <p>{new Date(o.createdAt).toLocaleString()}</p>
            <h3>Payment history</h3>
            {o.payments.map((p) => (
              <p key={p.id}>
                {p.provider} · {p.status}
              </p>
            ))}
            <Link to="/studio/orders">Back to orders</Link>
          </div>
        )}
      </Data>
    </>
  );
}
export function StoreEditor() {
  const q = useMe();
  const copy = useMutation({ mutationFn: async (url: string) => navigator.clipboard.writeText(url) });
  return (
    <>
      <Head tag="STUDIO / BUILDER" title="Your storefront">
        <Link className="secondary" to="/studio/preview">
          Preview store ↗
        </Link>
      </Head>
      <Data q={q}>
        {(u) => {
          const p = u.profile!;
          const url = location.origin + '/' + p.username;
          return (
            <div className="panel stack">
              <div className="between">
                <div>
                  <small>YOUR STOREFRONT LINK · {p.store.published ? 'PUBLISHED' : 'DRAFT'}</small>
                  <p>{url}</p>
                </div>
                <button className="secondary" onClick={() => copy.mutate(url)}>
                  Copy link
                </button>
              </div>
              <Msg error={copy.error} ok={copy.isSuccess ? 'Link copied.' : undefined} />
              <ProfileForm
                initial={{
                  displayName: p.displayName,
                  username: p.username,
                  bio: p.bio,
                  social: p.socials.join('\n'),
                  name: p.store.name,
                  theme: p.store.theme,
                  layout: p.store.layout,
                  published: p.store.published,
                }}
              />
            </div>
          );
        }}
      </Data>
    </>
  );
}
