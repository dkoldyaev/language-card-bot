import { expect, test } from '@playwright/test';
import { wordCard } from './helpers';

/** Runs only in the phone project: the bottom navigation and the one-step start on a small screen. */
test.describe('On a phone', () => {
  test('a visitor adds words, finds them in the dictionary and practises them', async ({ page }) => {
    await page.goto('/en');
    const nav = page.getByRole('navigation', { name: 'Main navigation' });
    await expect(nav).toBeVisible();
    await expect(nav.getByTestId('nav-quiz')).toBeDisabled();

    await page.getByTestId('first-words-input').fill('perro\ngato');
    await page.getByTestId('first-words-submit').click();
    await expect(page.getByTestId('dashboard-start-quiz')).toBeEnabled({ timeout: 30000 });

    await nav.getByRole('link', { name: 'Dictionary' }).click();
    await expect(page).toHaveURL(/\/en\/dictionary\/\d+$/);
    await expect(wordCard(page, 'perro')).toBeVisible();
    await expect(wordCard(page, 'gato')).toBeVisible();

    await nav.getByTestId('nav-quiz').click();
    await expect(page).toHaveURL(/\/en\/quiz\/\d+$/);
    await expect(page.getByTestId('quiz-definition')).toContainText(/for (perro|gato) in es/);
  });
});
