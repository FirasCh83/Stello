import { Link, useParams } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, NotebookPen, Palette, ShoppingBag } from 'lucide-react';
import { Brand, Card, Cover, Footer, Nav } from '../ui';
import { dinars, type Product, type Theme } from '../lib';
const examples = [
  {
    handle: 'atelier-safa',
    creator: 'Safa Atelier',
    name: 'The design shelf',
    bio: 'An example studio for independent designers.',
    theme: 'ATELIER' as Theme,
    title: 'Editorial layout kit',
    kind: 'TEMPLATE',
    description: 'A collection of layouts for your next publication.',
    price: 24000,
  },
  {
    handle: 'cours-de-nour',
    creator: 'Nour Notes',
    name: 'The study room',
    bio: 'An example shop for educators.',
    theme: 'CITRUS' as Theme,
    title: 'The revision workbook',
    kind: 'PDF',
    description: 'A printable study companion for focused revision.',
    price: 15000,
  },
  {
    handle: 'studio-azur',
    creator: 'Studio Azur',
    name: 'The resource index',
    bio: 'An example shop for digital makers.',
    theme: 'INK' as Theme,
    title: 'Creative project planner',
    kind: 'RESOURCE',
    description: 'A practical planning resource for a new project.',
    price: 18000,
  },
];
const exampleProduct = (e: (typeof examples)[number]): Product => ({
  ...e,
  id: e.handle,
  slug: e.handle,
  currency: 'TND',
  status: 'DEMO',
  cover: null,
  moderated: false,
});
export function Home() {
  return (
    <>
      <Nav />
      <main>
        <section className="hero wrap">
          <div>
            <span className="kicker">
              <i /> CREATOR COMMERCE · TUNISIA
            </span>
            <h1>
              Turn your creativity <em>into income.</em>
            </h1>
            <p className="lead">
              Give your digital work a home. Build a storefront, price your products in dinars, and
              share one link with your audience.
            </p>
            <div className="actions">
              <Link to="/register" className="button">
                Start selling <ArrowUpRight size={18} />
              </Link>
              <a href="#how" className="secondary">
                Explore how it works
              </a>
            </div>
            <p className="note">Creator memberships · TND pricing · Digital delivery</p>
          </div>
          <div className="poster">
            <span className="poster-label">STELLO / STORE STUDY 01</span>
            <div className="mock">
              <span className="kicker">DEMO STOREFRONT</span>
              <h2>Safa Atelier</h2>
              <Cover p={exampleProduct(examples[0])} />
              <div className="between">
                <strong>Editorial layout kit</strong>
                <span>24 TND</span>
              </div>
              <Link to="/demo/atelier-safa">
                Explore this example <ArrowRight size={15} />
              </Link>
            </div>
            <span className="poster-label end">DESIGNED TO BE SHARED ↗</span>
          </div>
        </section>
        <section id="how" className="band">
          <div className="wrap section">
            <span className="eyebrow">01 / THE PROCESS</span>
            <h2>From your desk to their inbox.</h2>
            <div className="tiles">
              {[
                [Palette, 'Shape your storefront', 'Choose a theme and make it yours.'],
                [NotebookPen, 'Package your work', 'Add a guide, ebook, template or digital resource.'],
                [
                  ShoppingBag,
                  'Share one link',
                  'Let your audience browse your catalog from their phone.',
                ],
              ].map(([Icon, title, text], i) => {
                const C = Icon as typeof Palette;
                return (
                  <article key={i} className="panel">
                    <C />
                    <small>0{i + 1}</small>
                    <h3>{String(title)}</h3>
                    <p>{String(text)}</p>
                  </article>
                );
              })}
            </div>
          </div>
        </section>
        <section className="wrap section" id="examples">
          <span className="eyebrow">02 / EXAMPLE STOREFRONTS</span>
          <h2>Three studios. Three points of view.</h2>
          <div className="tiles">
            {examples.map((e) => (
              <Card
                key={e.handle}
                p={exampleProduct(e)}
                to={'/demo/' + e.handle}
                action="Preview demo"
              />
            ))}
          </div>
          <p className="note">Illustrative storefronts, not customers or products for sale.</p>
        </section>
        <section className="band">
          <div className="wrap section split">
            <div>
              <span className="eyebrow">03 / INSIDE STELLO</span>
              <h2>A store that works like you do.</h2>
            </div>
            <dl className="features">
              <dt>Made for dinars</dt>
              <dd>Set an exact price in TND, down to the millime.</dd>
              <dt>Your files stay private</dt>
              <dd>Verified purchases grant personal, time-limited file access.</dd>
              <dt>See the sale, not a guess</dt>
              <dd>Your studio separates pending orders from confirmed gross sales.</dd>
            </dl>
          </div>
        </section>
        <section className="wrap section narrow">
          <span className="eyebrow">04 / QUESTIONS</span>
          <h2>Before you start.</h2>
          {[
            [
              'What can I sell?',
              'PDFs, ebooks, templates and downloadable resources in supported file formats.',
            ],
            [
              'Do buyers need an account?',
              'No. Buyers enter their name and email at checkout. Delivery goes to that email.',
            ],
            [
              'Can I accept real payments today?',
              'Live checkout is disabled until the iPay technical and merchant arrangements are verified. You can set up your creator profile now; studio access requires a verified membership payment.',
            ],
          ].map(([a, b]) => (
            <details key={a}>
              <summary>{a}</summary>
              <p>{b}</p>
            </details>
          ))}
        </section>
      </main>
      <Footer />
    </>
  );
}
export function Demo() {
  const { handle } = useParams();
  const e = examples.find((x) => x.handle === handle);
  if (!e)
    return (
      <>
        <Nav />
        <main className="wrap section">
          <h1>Example not found</h1>
          <Link to="/">Back home</Link>
        </main>
      </>
    );
  return (
    <div className={'theme theme-' + e.theme}>
      <header className="wrap nav">
        <Brand />
        <Link to="/register">Create a store ↗</Link>
      </header>
      <main className="wrap section">
        <span className="kicker">DEMO STOREFRONT · NOT FOR SALE</span>
        <h1>{e.name}</h1>
        <p>
          {e.creator} · {e.bio}
        </p>
        <article className="panel narrow">
          <Cover p={exampleProduct(e)} />
          <h2>{e.title}</h2>
          <p>{e.description}</p>
          <strong>{dinars(e.price)} TND · example price</strong>
        </article>
      </main>
      <Footer />
    </div>
  );
}
