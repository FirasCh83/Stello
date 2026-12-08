import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Route, Routes, Link } from 'react-router-dom';
import { cache } from './lib';
import { Home, Demo } from './pages/Home';
import { Auth } from './pages/Auth';
import { Storefront, ProductPage, Checkout, Delivery, Receipt } from './pages/Commerce';
import { Onboard, Shell, StoreEditor, Orders, OrderDetail, OverviewPage } from './pages/Studio';
import { ProductList, EditProduct, ProductPreview } from './pages/Products';
import { Admin } from './pages/Admin';
import { Frame } from './ui';
import { setLocale } from './locale';
import './style.css';
setLocale('en');
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={cache}>
      <BrowserRouter>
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
          <Routes>
            <Route index element={<Home />} />
            <Route path="demo/:handle" element={<Demo />} />
            {(['login', 'register', 'reset', 'verify', 'forgot'] as const).map((m) => (
              <Route path={m} key={m} element={<Auth mode={m} key={m} />} />
            ))}
            <Route path="onboarding" element={<Onboard />} />
            <Route path="studio" element={<Shell />}>
              <Route index element={<OverviewPage />} />
              <Route path="analytics" element={<OverviewPage analytics />} />
              <Route path="store" element={<StoreEditor />} />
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
          </Routes>
        </div>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
