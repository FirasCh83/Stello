import { QueryClient, useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
export class APIError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}
export const cache = new QueryClient({
  defaultOptions: {
    queries: { retry: false, staleTime: 10000, refetchOnWindowFocus: false },
    mutations: { retry: false },
  },
});
export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const form = body instanceof FormData;
  const response = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: {
      ...(method !== 'GET' ? { 'X-Stello-Request': '1' } : {}),
      ...(body !== undefined && !form ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body === undefined ? undefined : form ? body : JSON.stringify(body),
  });
  if (!response.ok) {
    const p = await response.json().catch(() => ({}));
    throw new APIError(response.status, p.error ?? `Request failed (${response.status})`, p.code);
  }
  return response.status === 204 ? (undefined as T) : (response.json() as Promise<T>);
}
export const useData = <T>(path: string) =>
  useQuery<T, Error>({ queryKey: [path], queryFn: () => api<T>(path) });
export function useAction<T>(fn: (a: T) => Promise<unknown>, onDone?: () => void) {
  const c = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async () => {
      await c.invalidateQueries();
      onDone?.();
    },
  });
}
export const upload = (path: string, file: File) => {
  const fd = new FormData();
  fd.append('file', file);
  return api(path, 'POST', fd);
};
export function millimes(text: string) {
  const m = /^(\d{1,7})(?:[.,](\d{1,3}))?$/.exec(text.trim());
  if (!m) throw Error('Use a dinar price with at most three decimal places');
  const n = BigInt(m[1]) * 1000n + BigInt((m[2] ?? '').padEnd(3, '0'));
  if (n <= 0n || n > 1000000000n) throw Error('Price must be between 0.001 and 1,000,000 TND');
  return Number(n);
}
export function dinars(value: string | number) {
  const v = BigInt(value);
  return `${v / 1000n}.${(v % 1000n).toString().padStart(3, '0')}`;
}
export type Theme = 'INK' | 'CITRUS' | 'ATELIER';
export type Layout = 'GRID' | 'LIST';
export type Store = {
  id: string;
  name: string;
  theme: Theme;
  layout: Layout;
  published: boolean;
  suspended?: boolean;
};
export type Profile = {
  username: string;
  displayName: string;
  bio: string;
  socials: string[];
  hasAvatar: boolean;
  access: string;
  store: Store;
};
export type User = {
  id: string;
  email: string;
  role: 'CREATOR' | 'CUSTOMER' | 'ADMIN';
  fullName: string | null;
  paidThrough: string | null;
  onboarding:
    | 'EMAIL_VERIFICATION_PENDING'
    | 'PROFILE_PENDING'
    | 'PLAN_SELECTION_PENDING'
    | 'PAYMENT_PENDING'
    | 'COMPLETED';
  verified: boolean;
  profile: Profile | null;
};
export type Product = {
  id: string;
  title: string;
  description: string;
  slug: string;
  kind: string;
  price: number;
  currency: string;
  status: string;
  moderated: boolean;
  cover: string | null;
  file?: { filename: string; size: number; scanned: boolean } | null;
};
export type PublicStore = Store & {
  config: import('./design').Design;
  creator: {
    id: string;
    displayName: string;
    username: string;
    bio: string;
    avatar: string | null;
    socials: string[];
  };
  products: Product[];
};
export type PublicProduct = Product & {
  store: { id: string; name: string; theme: Theme; creator: { username: string; displayName: string } };
  checkoutAvailable: boolean;
};
export type Order = {
  id: string;
  status: string;
  amount: number;
  currency: string;
  buyerName: string;
  buyerEmail: string;
  createdAt: string;
  items: { title: string; amount: number }[];
  payments: { id: string; provider: string; status: string }[];
};
export type Overview = {
  sales: number;
  gross: string;
  published: number;
  recent: Order[];
  performance: { id: string; title: string; sales: number; gross: string }[];
};
export const useMe = (enabled = true) =>
  useQuery<User, Error>({
    queryKey: ['/auth/me'],
    queryFn: () => api<User>('/auth/me'),
    enabled,
    refetchOnWindowFocus: true,
    refetchInterval: (q) => {
      const u = q.state.data;
      return u?.onboarding === 'COMPLETED' && u.paidThrough
        ? Math.min(86400000, Math.max(1000, Date.parse(u.paidThrough) - Date.now() + 100))
        : false;
    },
  });
