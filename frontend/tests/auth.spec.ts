import { test, expect } from '@playwright/test';
import { addWordsToDictionary, api, login, register, storedToken, wordCard } from './helpers';

test.describe('Authentication Flow', () => {
  test('a visitor who creates an account keeps the words added before it', async ({ page }, testInfo) => {
    const username = `convert_${Date.now()}_${testInfo.workerIndex}`;
    await page.goto('/en');
    await page.getByTestId('first-words-input').fill('perro\ngato');
    await page.getByTestId('first-words-submit').click();
    await expect(page.getByTestId('dashboard-start-quiz')).toBeVisible();
    const visitorId = (await (await (await api(page)).get('/auth/me')).json()).user.id;

    await page.getByTestId('sidebar-login-btn').click();
    await page.getByRole('link', { name: 'Sign up' }).click();
    await page.getByLabel(/Username|Login/i).fill(username);
    await page.getByRole('button', { name: 'Create account' }).click();

    await expect(page.getByRole('heading', { name: `Welcome, ${username}.` })).toBeVisible();
    const me = (await (await (await api(page)).get('/auth/me')).json()).user;
    expect(me).toMatchObject({ id: visitorId, isAnonymous: false });
    await page.locator('nav').getByText('Dictionary').click();
    await expect(wordCard(page, 'perro')).toBeVisible();
    await expect(wordCard(page, 'gato')).toBeVisible();

    // The words belong to the account now: they are there after signing out and back in.
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByRole('heading', { name: 'Welcome.' })).toBeVisible();
    await login(page, username);
    await page.locator('nav').getByText('Dictionary').click();
    await expect(wordCard(page, 'perro')).toBeVisible();
  });

  test('an unknown name is reported on the form, and the visitor keeps their session', async ({ page }, testInfo) => {
    await page.goto('/en/login');
    await expect(page.getByRole('button', { name: 'Log in' })).toBeVisible();
    const session = await storedToken(page);

    await page.getByLabel(/Username|Login/i).fill(`nobody_${Date.now()}_${testInfo.workerIndex}`);
    await page.getByRole('button', { name: 'Log in' }).click();

    await expect(page.getByRole('alert')).toHaveText('User not found');
    await expect(page).toHaveURL('/en/login');
    expect(await storedToken(page)).toBe(session);
  });

  test('registration keeps the visitor signed in with a ready dictionary', async ({ page }, testInfo) => {
    const username = `testuser_${Date.now()}_${testInfo.workerIndex}`;

    await register(page, username, { name: 'Auth deck', targetLanguage: 'en', baseLanguage: 'ru' });

    await expect(page.getByRole('heading', { name: `Welcome, ${username}.` })).toBeVisible();
    await expect(page.getByTestId('first-words-card')).toBeVisible();
    await expect(page.getByTestId('first-words-targetLanguage')).toHaveValue('en');
    await expect(page.getByTestId('first-words-baseLanguage')).toHaveValue('ru');
  });

  test('signing out starts a fresh anonymous session that sees nothing of the account', async ({ page }, testInfo) => {
    const username = `signout_${Date.now()}_${testInfo.workerIndex}`;
    await register(page, username, { name: 'Private deck', targetLanguage: 'en', baseLanguage: 'ru' });
    await addWordsToDictionary(page, ['secretword']);

    await page.getByRole('button', { name: 'Sign out' }).click();

    await expect(page).toHaveURL('/en');
    await expect(page.getByRole('heading', { name: 'Welcome.' })).toBeVisible();
    await expect(page.getByTestId('first-words-card')).toBeVisible();
    await page.locator('nav').getByText('Dictionary').click();
    await expect(page.getByRole('heading', { name: 'Private deck', exact: true })).toHaveCount(0);
    await expect(page.getByText('secretword')).toHaveCount(0);

    // The new session is a real server session, not a browser-only copy.
    const me = await (await api(page)).get('/auth/me');
    expect(me.ok()).toBe(true);
    expect((await me.json()).user).toMatchObject({ isAnonymous: true });
  });

  test('two accounts on one browser never see each other\'s dictionary', async ({ page }, testInfo) => {
    const stamp = `${Date.now()}_${testInfo.workerIndex}`;
    const user1 = `user1_${stamp}`;
    const user2 = `user2_${stamp}`;

    await register(page, user1, { name: 'User 1 deck', targetLanguage: 'en', baseLanguage: 'ru' });
    await addWordsToDictionary(page, ['firstuserword']);
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByRole('heading', { name: 'Welcome.' })).toBeVisible();

    await register(page, user2, { name: 'User 2 deck', targetLanguage: 'en', baseLanguage: 'ru' });

    await page.locator('nav').getByText('Dictionary').click();
    await expect(page.getByRole('heading', { name: 'User 2 deck', exact: true })).toBeVisible();
    await expect(page.getByText('firstuserword')).toHaveCount(0);

    await page.getByRole('button', { name: 'Sign out' }).click();
    await login(page, user1);
    await page.locator('nav').getByText('Dictionary').click();
    await expect(page.getByRole('heading', { name: 'User 1 deck', exact: true })).toBeVisible();
    await expect(wordCard(page, 'firstuserword')).toBeVisible();
  });
});
