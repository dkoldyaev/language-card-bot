import { expect, test } from '@playwright/test';
import { api } from './helpers';

/**
 * A first visit needs no account and no setup: the visitor lands on a ready dictionary, adds a
 * few words and practises them, while every update reaches the open page without a reload.
 */
test.describe('Quick start for a new visitor', () => {
  test('a new visitor gets a ready dictionary instead of a setup dialog', async ({ page }) => {
    await page.goto('/en');

    await expect(page.getByRole('heading', { name: 'Welcome.' })).toBeVisible();
    await expect(page.getByTestId('first-words-card')).toBeVisible();
    await expect(page.getByTestId('first-words-baseLanguage')).toHaveValue('en');
    await expect(page.getByTestId('first-words-targetLanguage')).toHaveValue('es');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('the first dictionary follows the visitor\'s language', async ({ page }) => {
    await page.goto('/ru');

    await expect(page.getByTestId('first-words-baseLanguage')).toHaveValue('ru');
    await expect(page.getByTestId('first-words-targetLanguage')).toHaveValue('en');
  });

  test('from the first words to the first quiz card without a reload', async ({ page }) => {
    await page.goto('/en');
    await expect(page.getByTestId('first-words-card')).toBeVisible();

    await page.getByTestId('first-words-input').fill('hola\nadiós');
    await page.getByTestId('first-words-submit').click();

    // Words appear first; the start button waits until their cards have definitions.
    const start = page.getByTestId('dashboard-start-quiz');
    await expect(start).toBeVisible();
    await expect(start).toBeEnabled({ timeout: 30000 });
    await expect(start).toHaveText(/Start a quiz/);

    await start.click();

    await expect(page).toHaveURL(/\/en\/quiz\/\d+$/);
    await expect(page.getByTestId('quiz-definition')).toContainText(/for (hola|adiós) in es/);
  });

  test('the language to learn can be changed in place and is kept', async ({ page }) => {
    await page.goto('/en');
    await expect(page.getByTestId('first-words-card')).toBeVisible();

    await page.getByTestId('first-words-targetLanguage').locator('..').getByRole('combobox').click();
    await page.getByRole('option', { name: 'German (DE)' }).click();
    await expect(page.getByTestId('first-words-targetLanguage')).toHaveValue('de');

    await page.reload();
    await expect(page.getByTestId('first-words-targetLanguage')).toHaveValue('de');
    const { dictionaries } = await (await (await api(page)).get('/dictionaries')).json();
    expect(dictionaries).toEqual([expect.objectContaining({ targetLanguage: 'de', baseLanguage: 'en' })]);
  });

  test('a returning visitor keeps the same session and words', async ({ page }) => {
    await page.goto('/en');
    await page.getByTestId('first-words-input').fill('gato');
    await page.getByTestId('first-words-submit').click();
    await expect(page.getByTestId('dashboard-start-quiz')).toBeVisible();
    const before = (await (await (await api(page)).get('/auth/me')).json()).user.id;

    await page.reload();

    await expect(page.getByTestId('dashboard-start-quiz')).toBeVisible();
    const after = (await (await (await api(page)).get('/auth/me')).json()).user.id;
    expect(after).toBe(before);
  });

  test('legacy browser data is moved into the session without asking anything', async ({ page }) => {
    await page.addInitScript(() => {
      if (sessionStorage.getItem('legacy-seeded')) return;
      sessionStorage.setItem('legacy-seeded', '1');
      localStorage.setItem('english-card-bot-storage', JSON.stringify({
        state: {
          dictionaries: [{ id: 42, name: 'Legacy Spanish', targetLanguage: 'es', baseLanguage: 'en', wordCount: 1, isActive: true }],
          dictionary: [],
          guestDictionaryWords: {
            42: [{ id: 1, text: 'perro', definitions: [{ id: 1, text: 'a dog', translation: null }] }],
          },
          guestQuizAttempts: [],
        },
      }));
    });

    await page.goto('/en');

    await page.locator('nav').getByText('Dictionary').click();
    await expect(page.getByRole('heading', { name: 'Legacy Spanish', exact: true })).toBeVisible();
    await expect(page.getByTestId('word-card').and(page.locator('[data-word="perro"]'))).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
});
