// Pure storefront contract shared by Vite and the API. Never import server configuration here.
import { z } from 'zod';
export const display = z.string().trim().min(2).max(80);
const reserved = new Set(
  'api studio admin register login logout reset forgot verify onboarding checkout receipt delivery demo assets status www preview account report'.split(
    ' ',
  ),
);
export const username = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z][a-z0-9-]{2,31}$/, 'Use 3–32 lowercase letters, numbers or hyphens')
  .refine((s) => !reserved.has(s), 'This name is reserved');
export const safeURL = z
  .url({ protocol: /^https$/ })
  .max(400)
  .refine((s) => {
    const u = URL.canParse(s) ? new URL(s) : null;
    return !!u && !u.username && !u.password;
  }, 'Use a public HTTPS link');
export const socials = z.array(safeURL).max(5);
export const profileInput = z.strictObject({
  displayName: display,
  username,
  bio: z.string().trim().max(500).default(''),
  socials: socials.default([]),
  name: display,
  theme: z.enum(['INK', 'CITRUS', 'ATELIER']).default('INK'),
  layout: z.enum(['GRID', 'LIST']).default('GRID'),
  avatarId: z.uuid().nullable().default(null),
});
const hex = z.string().regex(/^#[0-9a-f]{6}$/i, 'Choose a six-digit hex color');
export const colors = z.strictObject({
  background: hex,
  primary: hex,
  accent: hex,
  text: hex,
  button: hex,
  buttonText: hex,
  card: hex,
  border: hex,
});
export const palettes = {
  INK: {
    background: '#171527',
    primary: '#c5b7ff',
    accent: '#ffab89',
    text: '#f6f3ff',
    button: '#c5b7ff',
    buttonText: '#211738',
    card: '#28233c',
    border: '#504968',
  },
  CITRUS: {
    background: '#fff8eb',
    primary: '#803c13',
    accent: '#ffa66d',
    text: '#372617',
    button: '#9b4418',
    buttonText: '#ffffff',
    card: '#fffdf7',
    border: '#e4ccb2',
  },
  ATELIER: {
    background: '#fbf1f5',
    primary: '#74365c',
    accent: '#df9dbc',
    text: '#392135',
    button: '#74365c',
    buttonText: '#ffffff',
    card: '#fffafd',
    border: '#dfc7d5',
  },
} satisfies Record<string, z.infer<typeof colors>>;
export const designSchema = profileInput.extend({
  colors,
  headingFont: z.enum(['Sans', 'Serif', 'Mono']),
  bodyFont: z.enum(['Sans', 'Serif', 'Mono']),
  headingSize: z.enum(['Compact', 'Classic', 'Display']),
  bodySize: z.enum(['Small', 'Regular', 'Large']),
  align: z.enum(['Start', 'Center']),
  profileLayout: z.enum(['Side by side', 'Stacked']),
  avatarSize: z.enum(['Small', 'Medium', 'Large']),
  columns: z.enum(['1', '2', '3']),
  cardStyle: z.enum(['Bordered', 'Elevated', 'Flat']),
  buttonShape: z.enum(['Soft', 'Pill', 'Square']),
  buttonStyle: z.enum(['Solid', 'Outline']),
  spacing: z.enum(['Compact', 'Balanced', 'Airy']),
  aspect: z.enum(['Landscape', 'Square', 'Wide']),
  showTitle: z.boolean(),
  showDescription: z.boolean(),
  order: z
    .array(z.uuid())
    .max(400)
    .refine((a) => new Set(a).size === a.length, 'Duplicate product'),
});
export type Design = z.output<typeof designSchema>;
export function baseDesign(p: z.input<typeof profileInput>): Design {
  const a = profileInput.parse(p);
  return {
    ...a,
    colors: { ...palettes[a.theme] },
    headingFont: 'Sans',
    bodyFont: 'Sans',
    headingSize: 'Classic',
    bodySize: 'Regular',
    align: 'Start',
    profileLayout: 'Side by side',
    avatarSize: 'Medium',
    columns: '2',
    cardStyle: 'Bordered',
    buttonShape: 'Soft',
    buttonStyle: 'Solid',
    spacing: 'Balanced',
    aspect: 'Landscape',
    showTitle: true,
    showDescription: true,
    order: [],
  };
}
export function splitLinks(raw: string) {
  return raw
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}
