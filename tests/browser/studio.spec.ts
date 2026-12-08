import { enroll } from '../support/browser-membership.js';
import { test, expect } from '@playwright/test';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { PrismaClient } from '@prisma/client';
async function emailed(to: string, path: string) {
  const dir = process.env.TEST_MAIL_DIR!;
  for (let j = 0; j < 35; j++) {
    for (const f of await readdir(dir)) {
      const raw = (await readFile(join(dir, f), 'utf8')).replace(/=\r?\n/g, '');
      if (!raw.includes(`To: ${to}`)) continue;
      const cap = raw.match(new RegExp('/' + path + '#([-_a-zA-Z0-9]{43})'));
      if (cap) return `${process.env.APP_ORIGIN}/${path}#${cap[1]}`;
    }
    await delay(250);
  }
  throw Error('Expected local SMTP message not received: ' + path);
}
test('mobile landing, labeled demos, working navigation and RTL-safe width', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Turn your creativity into income.' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Explore how it works' })).toHaveAttribute(
    'href',
    '#how',
  );
  await page.screenshot({ animations: 'disabled', path: info.outputPath('mobile-landing.png') });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('link', { name: /Explore this example/ }).click();
  await expect(page.getByText('DEMO STOREFRONT · NOT FOR SALE')).toBeVisible();
  await page.evaluate(() => (document.documentElement.dir = 'rtl'));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test('creator → published file → guest verified fixture checkout → email download → studio and admin', async ({
  page,
  browser,
}, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const name = 'Browser Studio',
    mail = 'browser-studio@example.test',
    pw = 'Browser-local-passphrase-01';
  await page.goto('/register');
  await page.getByLabel('Full name').fill(name);
  await page.getByLabel('Confirm password').fill(pw);
  await page.getByLabel('Email', { exact: true }).fill(mail);
  await page.getByLabel('Password', { exact: true }).fill(pw);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/onboarding/);
  await expect(page.getByRole('heading', { name: 'Check your inbox.' })).toBeVisible();
  await page.goto('/dashboard/store/editor');
  await expect(page).toHaveURL(/onboarding/);
  await page.goto(await emailed(mail, 'verify'));
  await page.getByRole('button', { name: 'Verify email' }).click();
  await expect(page.getByText('Email verified.')).toBeVisible();
  await page.getByRole('link', { name: 'Continue', exact: true }).click();
  await enroll(page, name, 'browser-studio', 'Browser Editions', true);
  await page.goto('/studio/subscription');
  await expect(page.getByText('SUCCEEDED', { exact: true })).toBeVisible();
  await page.goto('/studio/products/new');
  await page.getByLabel('Product title').fill('Studio field guide');
  await page.getByLabel('Product slug').fill('field-guide');
  await page.getByLabel('Description').fill('A practical guide for creative projects.');
  await page.getByLabel('Product type').selectOption('RESOURCE');
  await page.getByLabel('Price in TND').fill('19.005');
  await page.getByLabel('Digital file').setInputFiles({
    name: 'guide.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Personal field guide contents'),
  });
  await page.getByRole('button', { name: 'Save product' }).click();
  await page.getByRole('button', { name: 'Publish product' }).click();
  await expect(page.getByRole('button', { name: 'Unpublish product' })).toBeVisible();
  await page.goto('/studio/store');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Publish changes' }).click();
  await expect(page.getByText('Changes published.')).toBeVisible();
  const guest = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const buy = await guest.newPage();
  await buy.goto(process.env.APP_ORIGIN + '/browser-studio');
  await buy.getByRole('link', { name: /Studio field guide/ }).click();
  await buy.getByRole('link', { name: 'Purchase product' }).click();
  const checkoutPage = buy.url();
  await buy.getByLabel('Your name').fill('Declined reader');
  await buy.getByLabel('Delivery email').fill('declined-reader@example.test');
  await buy.getByRole('button', { name: 'Continue to payment' }).click();
  const receipt = await buy
    .getByRole('link', { name: 'Return to receipt without payment' })
    .getAttribute('href');
  expect(receipt).toMatch(/\/receipt\//);
  const pending = await guest.newPage();
  await pending.goto(`${receipt}?success=true`);
  await expect(pending.getByRole('heading', { name: 'Awaiting confirmation.' })).toBeVisible();
  await pending.close();
  await buy.getByRole('button', { name: 'Simulate failed payment' }).click();
  await expect(buy.getByRole('heading', { name: 'Payment not completed.' })).toBeVisible();
  await buy.goto(checkoutPage);
  await buy.getByLabel('Your name').fill('Guest Reader');
  const buyer = 'browser-buyer@example.test';
  await buy.getByLabel('Delivery email').fill(buyer);
  await buy.getByRole('button', { name: 'Continue to payment' }).click();
  await buy.getByRole('button', { name: 'Simulate confirmed payment' }).click();
  await expect(buy.getByRole('heading', { name: 'Payment confirmed.' })).toBeVisible();
  await buy.goto(await emailed(buyer, 'delivery'));
  await buy.getByRole('button', { name: 'Prepare download' }).click();
  const downloading = buy.waitForEvent('download');
  await buy.getByRole('link', { name: /Download Studio field guide/ }).click();
  const dl = await downloading;
  expect(dl.suggestedFilename()).toBe('guide.txt');
  expect(await readFile((await dl.path())!, 'utf8')).toBe('Personal field guide contents');
  await guest.close();
  await page.goto('/studio');
  await expect(page.getByText('19.005 TND', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Guest Reader', { exact: false })).toBeVisible();
  await page.screenshot({ animations: 'disabled', path: info.outputPath('creator-dashboard.png') });
  await page.goto('/studio/analytics');
  await expect(page.getByRole('cell', { name: 'Studio field guide' })).toBeVisible();
  await page.goto('/admin');
  await expect(page.getByRole('heading', { name: 'Access denied.' })).toBeVisible();
  const db = new PrismaClient();
  try {
    await db.user.update({ where: { email: mail }, data: { role: 'ADMIN' } });
  } finally {
    await db.$disconnect();
  }
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Platform console' })).toBeVisible();
  await page.getByRole('button', { name: 'Orders', exact: true }).click();
  await expect(page.getByText(/Guest Reader/)).toBeVisible();
  await page.getByRole('button', { name: 'Manage plans' }).click();
  await page.getByLabel('Plan name').fill('Browser annual fixture');
  await page.getByLabel('Period price in TND').fill('24.001');
  await page.getByLabel('Billing interval').selectOption('YEAR');
  await page.getByLabel('Included features').fill('Published catalog');
  await page.getByLabel('Subscription conditions').fill('One test year, no automatic charge.');
  await page.getByRole('button', { name: 'Create unpublished plan' }).click();
  const offer = page.getByRole('listitem').filter({ hasText: 'Browser annual fixture' });
  await offer.getByRole('button', { name: 'Offer plan' }).click();
  await expect(offer.getByRole('button', { name: 'Retire offer' })).toBeVisible();
  await offer.getByRole('button', { name: 'Retire offer' }).click();
  await expect(offer.getByRole('button', { name: 'Offer plan' })).toBeVisible();
  expect(errors).toEqual([]);
});
