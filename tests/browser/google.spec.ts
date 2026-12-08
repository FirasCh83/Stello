import { test, expect } from '@playwright/test';

test('Continue with Google: cancel, create a studio, sign out and return to the same studio', async ({
  page,
  context,
}) => {
  let cancel = true;
  // The browser never contacts Google. Stand in for its consent page, not STELLO's API.
  await context.route('https://**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin + url.pathname !== 'https://accounts.google.com/o/oauth2/v2/auth')
      return route.abort();
    let target: URL;
    if (cancel) {
      target = new URL(url.searchParams.get('redirect_uri')!);
      target.search = new URLSearchParams({
        error: 'access_denied',
        state: url.searchParams.get('state')!,
      }).toString();
      cancel = false;
    } else {
      target = new URL(`http://127.0.0.1:${process.env.TEST_GATEWAY_PORT}/oidc/authorize`);
      target.search = url.search;
    }
    await route.fulfill({ status: 302, headers: { Location: target.href } });
  });
  await page.goto('/register');
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  await expect(page.getByRole('alert')).toContainText('was cancelled');
  await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  await expect(page).toHaveURL(/\/onboarding$/);
  await page.getByLabel('Display name').fill('Google Pilot');
  await page.getByLabel('Username').fill('google-pilot');
  await page.getByRole('button', { name: 'Continue to storefront' }).click();
  await page.getByLabel('Store name').fill('Google Pilot Studio');
  await page.getByRole('button', { name: 'Open my studio' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome, Google Pilot.' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  await expect(page).toHaveURL(/\/studio$/);
  await expect(page.getByRole('heading', { name: 'Welcome, Google Pilot.' })).toBeVisible();
});
