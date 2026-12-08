import { cloneElement, useId, type ReactNode, type ReactElement } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, BookOpen, Layers3, LoaderCircle, Origami, Sparkle } from 'lucide-react';
import type { UseQueryResult } from '@tanstack/react-query';
import type { Product } from './lib';
import { dinars } from './lib';
import { t } from './locale';
export function Brand() {
  return (
    <Link to="/" className="brand" aria-label="STELLO home">
      <Sparkle aria-hidden="true" fill="currentColor" size={24} />
      STELLO
    </Link>
  );
}
export function Nav() {
  return (
    <header className="nav wrap">
      <Brand />
      <nav>
        <Link to="/login">{t('signIn')}</Link>
        <Link className="button small" to="/register">
          {t('startSelling')} <ArrowUpRight size={15} />
        </Link>
      </nav>
    </header>
  );
}
export function Frame({ children }: { children: ReactNode }) {
  return (
    <>
      <Nav />
      <main className="wrap section fade">{children}</main>
      <Footer />
    </>
  );
}
export function Footer() {
  return (
    <footer className="wrap footer">
      <Brand />
      <span>{t('tagline')}</span>
      <Link to="/login">Creator studio ↗</Link>
    </footer>
  );
}
export function Msg({ error, ok }: { error?: Error | null; ok?: string }) {
  return error ? (
    <p role="alert" className="message bad">
      {error.message}
    </p>
  ) : ok ? (
    <p role="status" className="message good">
      {ok}
    </p>
  ) : null;
}
export function Loading() {
  return (
    <p role="status" className="loading">
      <LoaderCircle size={18} className="spin" /> {t('loading')}
    </p>
  );
}
export function Data<T>({
  q,
  children,
}: {
  q: UseQueryResult<T, Error>;
  children: (data: T) => ReactNode;
}) {
  if (q.isPending) return <Loading />;
  if (q.isError)
    return (
      <div>
        <Msg error={q.error} />
        <button className="secondary" onClick={() => q.refetch()}>
          {t('retry')}
        </button>
      </div>
    );
  return <>{children(q.data)}</>;
}
export function Cover({ p }: { p: Pick<Product, 'cover' | 'kind' | 'title'> }) {
  const Icon = p.kind === 'TEMPLATE' ? Layers3 : p.kind === 'RESOURCE' ? Origami : BookOpen;
  return p.cover ? (
    <img className="cover" src={p.cover} alt={`${p.title} cover`} loading="lazy" />
  ) : (
    <div className={'art art-' + p.kind.toLowerCase()} aria-hidden="true">
      <div className="orbit" />
      <Icon size={37} />
      <span>STUDIO EDITION / {p.kind}</span>
    </div>
  );
}
export function Card({ p, to, action = 'View product' }: { p: Product; to: string; action?: string }) {
  return (
    <Link className="product-card" to={to}>
      <Cover p={p} />
      <div className="card-body">
        <small className="eyebrow">{p.kind}</small>
        <h3>{p.title}</h3>
        <p>{p.description}</p>
        <div className="between">
          <strong>{dinars(p.price)} TND</strong>
          <span>{action} ↗</span>
        </div>
      </div>
    </Link>
  );
}
export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="empty">
      <Origami size={24} />
      <p>{children}</p>
    </div>
  );
}
export function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: ReactElement<{ id?: string; 'aria-describedby'?: string }>;
  hint?: string;
}) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {cloneElement(children, { id, 'aria-describedby': hint ? id + '-hint' : undefined })}
      {hint && <small id={id + '-hint'}>{hint}</small>}
    </div>
  );
}
export function Pager({ page, count, set }: { page: number; count: number; set: (n: number) => void }) {
  return (
    <div className="pager">
      <button className="secondary" disabled={page === 1} onClick={() => set(page - 1)}>
        Previous
      </button>
      <span>Page {page}</span>
      <button className="secondary" disabled={count < 30} onClick={() => set(page + 1)}>
        Next
      </button>
    </div>
  );
}
