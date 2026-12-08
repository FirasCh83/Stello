import { useState } from 'react';
import { api, dinars, millimes, useAction, useData } from '../lib';
import { Data, Field, Msg } from '../ui';
import { period, type Offer } from '../membership';
export function PlanAdmin() {
  const q = useData<Offer[]>('/admin/plans'),
    [open, toggle] = useState(false);
  const [name, n] = useState(''),
    [price, p] = useState(''),
    [interval, i] = useState('MONTH'),
    [features, f] = useState(''),
    [conditions, c] = useState('');
  const create = useAction(
    () =>
      api('/admin/plans', 'POST', {
        name,
        amount: millimes(price),
        interval,
        features: features
          .split('\n')
          .map((v) => v.trim())
          .filter(Boolean),
        conditions,
        available: false,
      }),
    () => {
      n('');
      p('');
      f('');
      c('');
    },
  );
  const publish = useAction((v: Offer) =>
    api('/admin/plans/' + v.id, 'PATCH', { available: !v.available }),
  );
  return (
    <section className="panel stack">
      <div className="between">
        <div>
          <small>MEMBERSHIP BILLING</small>
          <h2>Subscription plans</h2>
        </div>
        <button className="secondary" aria-expanded={open} onClick={() => toggle(!open)}>
          {open ? 'Close plan manager' : 'Manage plans'}
        </button>
      </div>
      {open && (
        <>
          <p>
            Only offered plans appear in onboarding. To change pricing or terms, create a replacement
            and retire the old offer; past payments keep their terms.
          </p>
          <Data q={q}>
            {(plans) =>
              plans.length ? (
                <ul className="list">
                  {plans.map((v) => (
                    <li key={v.id}>
                      <div>
                        <strong>{v.name}</strong>
                        <small>
                          {dinars(v.amount)} TND / {period(v)} ·{' '}
                          {v.available ? 'Available' : 'Not offered'}
                        </small>
                      </div>
                      <button
                        className="secondary"
                        disabled={publish.isPending}
                        onClick={() => publish.mutate(v)}
                      >
                        {v.available ? 'Retire offer' : 'Offer plan'}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>No offers configured.</p>
              )
            }
          </Data>
          <Msg error={publish.error} />
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              create.mutate(undefined);
            }}
          >
            <Field label="Plan name">
              <input
                required
                minLength={2}
                maxLength={80}
                value={name}
                onChange={(e) => n(e.target.value)}
              />
            </Field>
            <div className="pair">
              <Field label="Period price in TND">
                <input required inputMode="decimal" value={price} onChange={(e) => p(e.target.value)} />
              </Field>
              <Field label="Billing interval">
                <select value={interval} onChange={(e) => i(e.target.value)}>
                  <option value="MONTH">Monthly</option>
                  <option value="YEAR">Yearly</option>
                </select>
              </Field>
            </div>
            <Field label="Included features" hint="One per line, up to 16.">
              <textarea required value={features} onChange={(e) => f(e.target.value)} />
            </Field>
            <Field label="Subscription conditions">
              <textarea
                required
                minLength={5}
                maxLength={1500}
                value={conditions}
                onChange={(e) => c(e.target.value)}
              />
            </Field>
            <button disabled={create.isPending}>Create unpublished plan</button>
            <Msg
              error={create.error}
              ok={create.isSuccess ? 'Plan saved. Offer it when ready.' : undefined}
            />
          </form>
        </>
      )}
    </section>
  );
}
