import { test, expect } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { paidFixture } from '../support/membership-data.js';
import { hash, token } from '../../server/src/lib.js';
import sharp from 'sharp';
test('live editor: responsive render, undo, private autosave, offline recovery, publication, restore and tab conflict', async ({
  page,
  context,
  browser,
}, info) => {
  const db = new PrismaClient(),
    raw = token();
  const email = 'visual-editor@example.test',
    username = 'visual-editor';
  try {
    const u = await db.user.create({
      data: {
        email,
        googleSubject: 'test-visual-editor',
        verifiedAt: new Date(),
        profile: {
          create: {
            username,
            displayName: 'Design Studio',
            bio: 'Original biography.',
            subscription: { create: {} },
            store: {
              create: {
                name: 'Design Shelf',
                products: {
                  create: [
                    {
                      title: 'Paper shapes',
                      slug: 'paper',
                      description: 'A set of printable shapes.',
                      kind: 'TEMPLATE',
                      price: 11000,
                      status: 'PUBLISHED',
                    },
                    {
                      title: 'Ink pattern',
                      slug: 'ink',
                      description: 'Printable pattern sheets.',
                      kind: 'RESOURCE',
                      price: 8000,
                      status: 'PUBLISHED',
                    },
                    {
                      title: 'Hidden prototype',
                      slug: 'hidden',
                      description: 'Unpublished work.',
                      kind: 'PDF',
                      price: 3000,
                      status: 'DRAFT',
                    },
                  ],
                },
              },
            },
          },
        },
      },
    });
    await paidFixture(db, email);
    await db.session.create({
      data: { hash: hash(raw), userId: u.id, expiresAt: new Date(Date.now() + 600000) },
    });
  } finally {
    await db.$disconnect();
  }
  await context.addCookies([
    { url: process.env.APP_ORIGIN!, name: 'stello', value: raw, httpOnly: true, sameSite: 'Lax' },
  ]);
  await page.goto('/dashboard/store/editor');
  const preview = page.getByRole('region', { name: 'Live preview' }),
    bio = page.getByLabel('Biography'),
    saved = () => expect(page.locator('.save-state')).toHaveText('Saved');
  await expect(preview.getByRole('heading', { name: 'Paper shapes' })).toBeVisible();
  await expect(preview.getByText('Hidden prototype')).toHaveCount(0);
  page.on('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Publish changes' }).click();
  await expect(page.getByText('Changes published.')).toBeVisible();
  const guest = await browser.newContext(),
    pub = await guest.newPage();
  await pub.goto(process.env.APP_ORIGIN + '/' + username);
  await expect(pub.getByText('Original biography.')).toBeVisible();
  let offline = true;
  await page.route('**/api/studio/store/draft', (route) =>
    offline ? route.abort('internetdisconnected') : route.continue(),
  );
  await bio.fill('A private new collection.');
  await expect(preview.getByText('A private new collection.')).toBeVisible();
  await expect(page.locator('.save-state')).toHaveText('Save failed');
  await expect(bio).toHaveValue('A private new collection.');
  await page.getByRole('link', { name: 'Back to dashboard' }).click();
  await page.getByRole('button', { name: 'Keep editing' }).click();
  offline = false;
  await page.getByRole('button', { name: 'Retry save' }).click();
  await saved();
  await pub.reload();
  await expect(pub.getByText('Original biography.')).toBeVisible();
  await page.reload();
  await expect(bio).toHaveValue('A private new collection.');
  await page.unroute('**/api/studio/store/draft');
  let release!: () => void;
  const hold = new Promise<void>((r) => (release = r));
  let first = true;
  await page.route('**/api/studio/store/draft', async (route) => {
    if (!first) return route.continue();
    first = false;
    await hold;
    await route.continue();
  });
  const sent = page.waitForRequest(
    (r) => r.method() === 'PATCH' && r.url().endsWith('/api/studio/store/draft'),
  );
  await bio.fill('Change in flight.');
  await sent;
  await bio.fill('Newer edit while saving.');
  release();
  await expect
    .poll(async () => (await (await page.request.get('/api/studio/store/editor')).json()).draft.bio)
    .toBe('Newer edit while saving.');
  await saved();
  await page.unroute('**/api/studio/store/draft');
  await bio.fill('A private new collection.');
  await saved();
  await page.getByRole('button', { name: 'Layout', exact: true }).click();
  await page.getByLabel('Button shape').selectOption('Pill');
  await expect(preview.locator('.sf-button').first()).toHaveCSS('border-radius', '99px');
  await page.getByRole('button', { name: 'Products', exact: true }).click();
  await page.getByLabel('Show product description').uncheck();
  await expect(preview.getByText('A set of printable shapes.')).toHaveCount(0);
  const titles = await preview.locator('.sf-card h3').allTextContents();
  await page.getByRole('button', { name: 'Move ' + titles[1] + ' up' }).click();
  await expect(preview.locator('.sf-card h3').first()).toHaveText(titles[1]);
  await expect(preview.getByRole('link', { name: 'Preview Paper shapes' })).toHaveAttribute(
    'target',
    '_blank',
  );
  await page.getByRole('button', { name: 'Colors', exact: true }).click();
  await page.getByLabel('Color palette').selectOption('CITRUS');
  const bg = page.getByLabel('Background', { exact: true });
  await bg.fill('#f0ead1');
  await expect(preview.locator('.store-renderer')).toHaveCSS('background-color', 'rgb(240, 234, 209)');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(bg).toHaveValue('#fff8eb');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(bg).toHaveValue('#f0ead1');
  await page.getByRole('button', { name: 'Typography', exact: true }).click();
  await page.getByLabel('Heading font').selectOption('Serif');
  await expect(preview.getByRole('heading', { name: 'Design Shelf' })).toHaveCSS(
    'font-family',
    /Georgia/,
  );
  await page.getByRole('button', { name: 'Profile', exact: true }).click();
  const bytes = await sharp({ create: { width: 40, height: 40, channels: 3, background: '#c05832' } })
    .png()
    .toBuffer();
  await page
    .getByLabel('Profile picture')
    .setInputFiles({ name: 'profile.png', mimeType: 'image/png', buffer: bytes });
  await expect(preview.locator('.avatar img')).toHaveAttribute('src', /\/api\/onboarding\/images\//);
  await saved();
  await page.getByRole('button', { name: 'Tablet preview' }).click();
  await expect(page.getByText('Tablet · 768 px')).toBeVisible();
  await page.getByRole('button', { name: 'Desktop preview' }).click();
  await page.screenshot({ animations: 'disabled', path: info.outputPath('desktop-editor.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Preview draft' }).click();
  await page.getByRole('button', { name: 'Mobile preview' }).click();
  await expect(preview.getByRole('heading', { name: 'Design Shelf' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ animations: 'disabled', path: info.outputPath('mobile-editor.png') });
  await page.getByRole('button', { name: 'Edit settings' }).click();
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.getByRole('button', { name: 'Publish changes' }).click();
  await expect(page.getByText('Changes published.')).toBeVisible();
  await pub.reload();
  await expect(pub.getByText('A private new collection.')).toBeVisible();
  await expect(pub.locator('.avatar img')).toHaveJSProperty('naturalWidth', 40);
  await expect(pub.locator('.store-renderer')).toHaveCSS('background-color', 'rgb(240, 234, 209)');
  await expect(pub.getByText('Hidden prototype')).toHaveCount(0);
  const other = await context.newPage();
  await other.goto('/dashboard/store/editor');
  await expect(other.getByLabel('Biography')).toHaveValue('A private new collection.');
  await bio.fill('Experiment one');
  await saved();
  await other.getByLabel('Biography').fill('Other tab, still local.');
  await expect(other.getByRole('alert')).toContainText('newer draft');
  await expect(other.getByLabel('Biography')).toHaveValue('Other tab, still local.');
  other.once('dialog', (d) => d.accept());
  await other.getByRole('button', { name: 'Reload latest draft' }).click();
  await expect(other.getByLabel('Biography')).toHaveValue('Experiment one');
  await other.close();
  await page.locator('summary').filter({ hasText: 'Draft & publication' }).click();
  await page.getByRole('button', { name: 'Restore published design' }).click();
  await expect(bio).toHaveValue('A private new collection.');
  await saved();
  await guest.close();
});
