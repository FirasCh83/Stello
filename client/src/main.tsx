import { lazy, Suspense, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import {
  createBrowserRouter,
  createRoutesFromElements,
  RouterProvider,
  Navigate,
  Outlet,
  Route,
  Link,
} from 'react-router-dom';
import { cache } from './lib';

import { Home, Demo } from './pages/Home';
import { Auth } from './pages/Auth';
import { Storefront, ProductPage, Checkout, Delivery, Receipt } from './pages/Commerce';
import { Shell, Orders, OrderDetail, OverviewPage } from './pages/Studio';
import { ProductList, EditProduct, ProductPreview } from './pages/Products';

import { Frame, Loading } from './ui';
import { setLocale } from './locale';
import './style.css';
import './creator.css';
import './storefront.css';
const Onboard = lazy(() => import('./pages/Membership').then((m) => ({ default: m.Onboard })));
const SubscriptionSettings = lazy(() =>
  import('./pages/Membership').then((m) => ({ default: m.SubscriptionSettings })),
);
const StoreEditor = lazy(() => import('./pages/StoreEditor').then((m) => ({ default: m.StoreEditor })));
const Admin = lazy(() => import('./pages/Admin').then((m) => ({ default: m.Admin })));
setLocale('en');
const layout = (
  <>
    <a
      className="skip"
      href="#app-content"
      onClick={(e) => {
        const main = document.querySelector('main');
        if (main) {
          e.preventDefault();
          main.tabIndex = -1;
          main.focus();
          main.scrollIntoView();
        }
      }}
    >
      Skip navigation
    </a>
    <div id="app-content" tabIndex={-1}>
      <Suspense fallback={<Loading />}>
        <Outlet />
      </Suspense>
    </div>
  </>
);
const router = createBrowserRouter(
  createRoutesFromElements(
    <Route element={layout}>
      <Route index element={<Home />} />
      <Route path="demo/:handle" element={<Demo />} />
      {(['login', 'register', 'reset', 'verify', 'forgot'] as const).map((m) => (
        <Route path={m} key={m} element={<Auth mode={m} key={m} />} />
      ))}
      <Route path="onboarding/:section?" element={<Onboard />} />
      <Route path="dashboard/store/editor" element={<StoreEditor />} />
      <Route path="studio" element={<Shell />}>
        <Route index element={<OverviewPage />} />
        <Route path="analytics" element={<OverviewPage analytics />} />
        <Route path="store" element={<Navigate replace to="/dashboard/store/editor" />} />
        <Route path="subscription" element={<SubscriptionSettings />} />
        <Route path="preview" element={<Storefront preview />} />
        <Route path="products" element={<ProductList />} />
        <Route path="products/new" element={<EditProduct />} />
        <Route path="products/:id" element={<EditProduct />} />
        <Route path="products/:id/preview" element={<ProductPreview />} />
        <Route path="orders" element={<Orders />} />
        <Route path="orders/:id" element={<OrderDetail />} />
      </Route>
      <Route path="admin" element={<Shell admin />}>
        <Route index element={<Admin />} />
      </Route>
      <Route path="checkout/:id" element={<Checkout />} />
      <Route path="receipt/:id" element={<Receipt />} />
      <Route path="delivery" element={<Delivery />} />
      <Route path=":handle" element={<Storefront />} />
      <Route path=":handle/p/:id" element={<ProductPage />} />
      <Route
        path="*"
        element={
          <Frame>
            <h1>Page not found.</h1>
            <Link to="/">Back to STELLO</Link>
          </Frame>
        }
      />
    </Route>,
  ),
);
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={cache}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
