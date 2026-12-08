import { useState } from 'react';
import { api, dinars, useData, useAction } from '../lib';
import { Data, Empty, Msg, Pager } from '../ui';
import { PlanAdmin } from './PlanAdmin';
import { Head, Metrics } from './Studio';
const labels = {
  users: 'Users',
  creators: 'Creators',
  customers: 'Guest customers',
  stores: 'Stores',
  products: 'Products',
  orders: 'Orders',
  payments: 'Payments',
  webhooks: 'Webhook events',
  reports: 'Reports',
  audit: 'Audit log',
};
type Group = keyof typeof labels;
type Row = {
  id?: string;
  username?: string;
  email?: string;
  role?: string;
  name?: string;
  title?: string;
  buyerEmail?: string;
  buyerName?: string;
  status?: string;
  price?: number;
  amount?: number;
  reason?: string;
  result?: string;
  provider?: string;
  action?: string;
  target?: string;
  storeId?: string;
  productId?: string;
  orderId?: string;
  paymentId?: string;
  eventId?: string;
  actorId?: string;
  createdAt?: string;
  moderated?: boolean;
  suspended?: boolean;
  published?: boolean;
  subscription?: { access: string };
  user?: { email: string; status: string };
  _count?: { id: number };
  items?: { title: string }[];
  payments?: { status: string }[];
};
function details(g: Group, r: Row) {
  switch (g) {
    case 'users':
      return [r.email, `${r.role} · ${r.status}`];
    case 'creators':
      return [r.username, `${r.user?.email} · ${r.subscription?.access}`];
    case 'customers':
      return [r.buyerEmail, `${r._count?.id} orders`];
    case 'stores':
      return [r.name, r.suspended ? 'Suspended' : r.published ? 'Published' : 'Draft'];
    case 'products':
      return [r.title, `${dinars(r.price || 0)} TND · ${r.moderated ? 'Moderated' : r.status}`];
    case 'orders':
      return [
        r.items?.[0]?.title,
        `${r.buyerName} · ${r.buyerEmail} · ${dinars(r.amount || 0)} TND · ${r.status}`,
      ];
    case 'payments':
      return [r.provider, `${dinars(r.amount || 0)} TND · ${r.status} · Order ${r.orderId}`];
    case 'webhooks':
      return [r.result, `${r.provider} · ${r.eventId} · Payment ${r.paymentId ?? 'unmatched'}`];
    case 'reports':
      return [r.reason, `${r.status} · Product ${r.productId}`];
    case 'audit':
      return [r.action, `Target ${r.target} · Actor ${r.actorId ?? 'Deployment operator (CLI)'}`];
  }
}
function action(g: Group, r: Row): [string, string] | null {
  if (g === 'stores')
    return r.suspended ? ['Reactivate store', 'REACTIVATE_STORE'] : ['Suspend store', 'SUSPEND_STORE'];
  if (g === 'products' && r.status !== 'ARCHIVED')
    return r.moderated
      ? ['Release moderation', 'RELEASE_PRODUCT']
      : ['Unpublish & block', 'BLOCK_PRODUCT'];
  if (g === 'creators')
    return r.subscription?.access === 'PAUSED'
      ? ['Activate access', 'ACTIVATE_ACCESS']
      : ['Pause access', 'PAUSE_ACCESS'];
  if (g === 'reports' && r.status === 'OPEN') return ['Resolve report', 'RESOLVE_REPORT'];
  if (g === 'users' && r.role !== 'ADMIN')
    return r.status === 'ACTIVE'
      ? ['Suspend user', 'SUSPEND_USER']
      : ['Reactivate user', 'REACTIVATE_USER'];
  return null;
}
export function Admin() {
  const [group, setGroup] = useState<Group>('creators'),
    [page, setPage] = useState(1);
  const stats = useData<{
      gross: string;
      sales: number;
      creators: number;
      openReports: number;
      mailFailed: number;
    }>('/admin/stats'),
    q = useData<Row[]>(`/admin/list/${group}?page=${page}`);
  const m = useAction((v: { action: string; target: string }) => api('/admin/actions', 'POST', v));
  return (
    <>
      <Head tag="OPERATIONS / ADMINISTRATOR" title="Platform console" />
      <Data q={stats}>
        {(s) => (
          <>
            <Metrics
              rows={[
                ['Confirmed gross', dinars(s.gross) + ' TND'],
                ['Successful sales', s.sales],
                ['Creators', s.creators],
                ['Open reports', s.openReports],
              ]}
            />
            {s.mailFailed > 0 && (
              <p className="message bad">{s.mailFailed} email jobs require operator attention.</p>
            )}
          </>
        )}
      </Data>
      <PlanAdmin />
      <nav className="tabs" aria-label="Administration sections">
        {(Object.keys(labels) as Group[]).map((g) => (
          <button
            className={group === g ? '' : 'secondary'}
            aria-pressed={group === g}
            onClick={() => {
              setGroup(g);
              setPage(1);
              m.reset();
            }}
            key={g}
          >
            {labels[g]}
          </button>
        ))}
      </nav>
      <section className="panel">
        <h2>{labels[group]}</h2>
        <Msg error={m.error} ok={m.isSuccess ? 'Action saved and audited.' : undefined} />
        <Data q={q}>
          {(rows) => (
            <>
              {rows.length ? (
                <ul className="list admin-list">
                  {rows.map((r, i) => {
                    const [title, sub] = details(group, r),
                      a = action(group, r);
                    return (
                      <li key={r.id ?? r.buyerEmail ?? i}>
                        <div>
                          <strong>{title}</strong>
                          <p>{sub}</p>
                          <small>
                            {r.id} {r.createdAt && ' · ' + new Date(r.createdAt).toLocaleString()}
                          </small>
                        </div>
                        {group === 'users' && r.role !== 'ADMIN' && (
                          <button
                            className="secondary small"
                            disabled={m.isPending}
                            onClick={() => {
                              const role = r.role === 'CREATOR' ? 'CUSTOMER' : 'CREATOR';
                              if (
                                window.confirm(`Change ${title} to ${role} and revoke their sessions?`)
                              )
                                m.mutate({ action: 'MAKE_' + role, target: r.id! });
                            }}
                          >
                            Change role
                          </button>
                        )}
                        {a && (
                          <button
                            className="secondary small"
                            disabled={m.isPending}
                            onClick={() => {
                              if (window.confirm(`${a[0]} for ${title}?`))
                                m.mutate({ action: a[1], target: r.id! });
                            }}
                          >
                            {a[0]}
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <Empty>No records in this section.</Empty>
              )}
              <Pager page={page} count={rows.length} set={setPage} />
            </>
          )}
        </Data>
      </section>
    </>
  );
}
