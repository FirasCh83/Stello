import { expect, test, type Page } from '@playwright/test';
export async function enroll(
  page: Page,
  display: string,
  handle: string,
  shop: string,
  tryFailure = false,
) {
  await expect(page.getByRole('heading', { name: 'Meet your audience.' })).toBeVisible();
  if (await page.getByLabel('Full name', { exact: true }).count())
    await page.getByLabel('Full name', { exact: true }).fill(display);
  await page.getByLabel('Display name').fill(display);
  await page.getByLabel('Username', { exact: true }).fill(handle);
  await page.getByLabel('Store name').fill(shop);
  await page.getByLabel('Short bio').fill('Creative worksheets from Tunisia.');
  const social = page.getByLabel('Social links');
  await social.fill('@missing-scheme');
  await expect(page.getByRole('alert')).toContainText('HTTPS');
  await social.fill('');
  await page.getByRole('button', { name: 'Review profile' }).click();
  await page.getByRole('button', { name: 'Continue to plans' }).click();
  await page.reload();
  await page.getByRole('radio', { name: /Browser membership/ }).check();
  await page.screenshot({
    animations: 'disabled',
    path: test.info().outputPath('membership-plans.png'),
  });
  await page.getByRole('button', { name: 'Confirm plan' }).click();
  await page.getByRole('checkbox', { name: /accept the plan/ }).check();
  await page.screenshot({
    animations: 'disabled',
    path: test.info().outputPath('membership-checkout.png'),
  });
  await page.getByRole('button', { name: 'Confirm and pay' }).click();
  if (tryFailure) {
    await expect(page).toHaveURL(/\/membership\/term-/);
    const target = page.url();
    const pending = await page.context().newPage();
    await pending.goto(process.env.APP_ORIGIN + '/studio');
    await expect(pending.getByRole('heading', { name: 'Awaiting verification.' })).toBeVisible();
    await pending.close();
    await expect(page).toHaveURL(target);
    await page.getByRole('button', { name: 'Simulate failed payment' }).click();
    await expect(page.getByRole('heading', { name: 'Payment wasn’t completed.' })).toBeVisible();
    await page.getByRole('checkbox', { name: /accept the plan/ }).check();
    await page.getByRole('button', { name: 'Retry subscription payment' }).click();
  }
  await page.getByRole('button', { name: 'Simulate confirmed payment' }).click();
  await expect(page.getByRole('heading', { name: 'You’re officially part of STELLO!' })).toBeVisible();
  await page.getByRole('button', { name: 'Continue to dashboard' }).click();
  await expect(page.getByRole('heading', { name: `Welcome, ${display}.` })).toBeVisible();
}
