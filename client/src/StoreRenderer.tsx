import { type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Sparkle } from 'lucide-react';
import { Cover } from './ui';
import { dinars, type Product } from './lib';
import { safeURL, type Design } from './design';
export function ordered(products: Product[], order: string[]) {
  const ranks = new Map(order.map((id, i) => [id, i]));
  return [...products].sort((a, b) => (ranks.get(a.id) ?? Infinity) - (ranks.get(b.id) ?? Infinity));
}
const fonts = {
  Sans: "'Segoe UI', Tahoma, sans-serif",
  Serif: 'Georgia, serif',
  Mono: "'Courier New', monospace",
};
export function StoreRenderer({
  d,
  products,
  avatar,
  mode = 'public',
}: {
  d: Design;
  products: Product[];
  avatar: string | null;
  mode?: 'public' | 'editor' | 'private';
}) {
  const vars: Record<string, string | number> = {
    ...Object.fromEntries(Object.entries(d.colors).map(([k, v]) => ['--sf-' + k, v])),
    '--sf-heading': fonts[d.headingFont],
    '--sf-body': fonts[d.bodyFont],
    '--sf-head-size': { Compact: '2.4rem', Classic: '3.3rem', Display: '4.2rem' }[d.headingSize],
    '--sf-type-size': { Small: '0.94rem', Regular: '1rem', Large: '1.15rem' }[d.bodySize],
    '--sf-avatar': { Small: '52px', Medium: '78px', Large: '110px' }[d.avatarSize],
    '--sf-gap': { Compact: '12px', Balanced: '21px', Airy: '34px' }[d.spacing],
    '--sf-radius': { Pill: '99px', Square: '0', Soft: '10px' }[d.buttonShape],
    '--sf-columns': d.columns,
    '--sf-ratio': { Landscape: '1.55', Square: '1', Wide: '2.35' }[d.aspect],
  };
  const list = ordered(products, d.order);
  return (
    <div
      className="store-renderer"
      aria-label="Storefront"
      style={vars as CSSProperties}
      data-align={d.align}
      data-profile={d.profileLayout}
      data-layout={d.layout}
      data-card={d.cardStyle}
      data-button={d.buttonStyle}
    >
      <div className="sf-inner">
        <header className="sf-mast">
          <span>
            <Sparkle size={19} fill="currentColor" /> STELLO
          </span>
          <small>Independent editions</small>
        </header>
        <section className="sf-profile">
          <div className="avatar">
            {avatar ? <img src={avatar} alt="" /> : d.displayName.slice(0, 1)}
          </div>
          <div className="sf-intro">
            <small className="sf-label">CREATOR / @{d.username}</small>
            <h1>{d.name}</h1>
            <strong>{d.displayName}</strong>
            {d.bio && <p>{d.bio}</p>}
            <div className="sf-socials">
              {d.socials
                .filter((l) => safeURL.safeParse(l).success)
                .map((url, i) => (
                  <a key={i} href={url} target="_blank" rel="noopener noreferrer">
                    {new URL(url).hostname} ↗
                  </a>
                ))}
            </div>
          </div>
        </section>
        <div className="sf-heading">
          <h2>The collection</h2>
          <small>
            {list.length} {list.length === 1 ? 'resource' : 'resources'}
          </small>
        </div>
        {list.length ? (
          <div className="sf-grid">
            {list.map((p) => {
              const body = (
                <>
                  <Cover p={p} />
                  <div className="sf-card-body">
                    <small className="sf-label">
                      {p.kind}
                      {mode === 'private' && p.status !== 'PUBLISHED' ? ' · Private draft' : ''}
                    </small>
                    {d.showTitle && <h3>{p.title}</h3>}
                    {d.showDescription && <p>{p.description}</p>}
                    <div className="sf-footer">
                      <strong>{dinars(p.price)} TND</strong>
                      <span className="sf-button">
                        View product <ArrowUpRight size={13} />
                      </span>
                    </div>
                  </div>
                </>
              );
              return (
                <Link
                  className="sf-card"
                  key={p.id}
                  aria-label={(mode === 'editor' ? 'Preview ' : 'View ') + p.title}
                  target={mode === 'editor' ? '_blank' : undefined}
                  rel={mode === 'editor' ? 'noopener noreferrer' : undefined}
                  to={
                    mode !== 'public' ? `/studio/products/${p.id}/preview` : `/${d.username}/p/${p.id}`
                  }
                >
                  {body}
                </Link>
              );
            })}
          </div>
        ) : (
          <div className="sf-empty">No published resources yet. Check back soon.</div>
        )}
        <footer className="sf-credit">
          Independent work · Powered by STELLO
          {mode === 'public' && <Link to="/register">Create a studio ↗</Link>}
        </footer>
      </div>
    </div>
  );
}
