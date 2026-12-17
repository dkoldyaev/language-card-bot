import { expect, type Page, test } from '@playwright/test';
import { addWordsAndAwaitDefinitions, addWordsToDictionary, api, enableFeature, register, wordCard } from './helpers';

const openDictionary = async (page: Page, name: string) => {
  await page.locator('nav').getByText('Dictionary').click();
  await expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible();
};

const expand = async (page: Page, word: string) => {
  const card = wordCard(page, word);
  await card.getByTestId('word-card-summary').click();
  await expect(card.getByTestId('word-card-summary')).toHaveAttribute('aria-expanded', 'true');
  return card;
};

async function createSecondDictionary(page: Page, name: string) {
  await page.getByRole('button', { name: 'New Dictionary' }).click();
  const dialog = page.getByRole('dialog', { name: 'Create New Dictionary' });
  await dialog.getByLabel('Language to Learn (Target)').click();
  await page.getByRole('option', { name: 'Spanish (ES)' }).click();
  await dialog.getByLabel('Explanations / Native Language').click();
  await page.getByRole('option', { name: 'English (EN)' }).click();
  await dialog.getByLabel('Dictionary Name (optional)').fill(name);
  await dialog.getByTestId('create-dictionary-dialog-submit').click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible();
}

test.describe('Dictionary', () => {
  test.beforeEach(async ({ page }, testInfo) => {
    page.on('pageerror', (error) => console.log(`[PAGE ERROR]: ${error.message}`));
    await register(page, `testuser_dict_${Date.now()}_${testInfo.workerIndex}`, {
      name: 'Vocabulary Deck',
      targetLanguage: 'en',
      baseLanguage: 'ru',
    });
  });

  test('added words get definitions and translations live, and edits are kept', async ({ page }) => {
    test.setTimeout(90000);
    await addWordsAndAwaitDefinitions(page, ['apple'], { waitForTranslations: true });
    await openDictionary(page, 'Vocabulary Deck');

    const card = await expand(page, 'apple');
    await expect(card).toContainText('2 definition(s)');
    await expect(card).toContainText('[Mock] Definition 1 for apple in en');
    await expect(card).toContainText('[Mock] Definition 2 for apple in en');
    await expect(card.getByText(/^Translation: /).first()).toBeVisible();

    await card.getByRole('button', { name: 'Edit definition' }).first().click();
    await card.getByRole('textbox').fill('Edited definition for apple');
    await card.getByRole('button', { name: 'Save' }).click();
    await expect(card).toContainText('1. Edited definition for apple');

    await card.getByRole('button', { name: 'Edit translation' }).first().click();
    await card.getByRole('textbox').fill('Manually edited translation');
    await card.getByRole('button', { name: 'Save' }).click();
    await expect(card).toContainText('Translation: Manually edited translation');

    // Both edits reached the server: a fresh load shows them.
    await page.reload();
    const reloaded = await expand(page, 'apple');
    await expect(reloaded).toContainText('1. Edited definition for apple');
    await expect(reloaded).toContainText('Translation: Manually edited translation');

    await reloaded.getByRole('button', { name: 'Delete definition' }).last().click();
    await page.getByTestId('confirm-dialog-confirm').click();
    await expect(reloaded).not.toContainText('[Mock] Definition 2 for apple in en');
    await expect(reloaded).toContainText('1 definition(s)');

    await reloaded.getByRole('button', { name: 'Delete apple', exact: true }).click();
    await page.getByTestId('confirm-dialog-confirm').click();
    await expect(wordCard(page, 'apple')).toHaveCount(0);
    await expect(page.getByText('Your dictionary is empty.')).toBeVisible();
  });

  test('a word already in the dictionary is reported, not added twice', async ({ page }) => {
    await addWordsToDictionary(page, ['apple']);
    await expect(wordCard(page, 'apple')).toBeVisible();

    const input = page.getByRole('textbox', { name: 'Words to add' });
    await input.fill('apple');
    await page.getByRole('button', { name: 'Submit Words' }).click();

    await expect(page.getByTestId('add-words-feedback')).toHaveText(/already in your dictionary/);
    await expect(wordCard(page, 'apple')).toHaveCount(1);
  });

  test('selecting all while filtering selects only the visible words', async ({ page }) => {
    await addWordsToDictionary(page, ['apple', 'apricot', 'banana']);
    for (const word of ['apple', 'apricot', 'banana']) await expect(wordCard(page, word)).toBeVisible();

    const search = page.getByPlaceholder('Search words...');
    await search.fill('ap');
    await expect(wordCard(page, 'banana')).toBeHidden();

    await page.getByLabel('All').check();
    const deleteButton = page.getByRole('button', { name: 'Delete (2)' });
    await expect(deleteButton).toBeVisible();

    await search.clear();
    await expect(wordCard(page, 'banana')).toBeVisible();
    await expect(deleteButton).toBeVisible();

    await deleteButton.click();
    await page.getByTestId('confirm-dialog-confirm').click();

    await expect(wordCard(page, 'apple')).toHaveCount(0);
    await expect(wordCard(page, 'apricot')).toHaveCount(0);
    await expect(wordCard(page, 'banana')).toBeVisible();
  });

  test('renames the dictionary in place', async ({ page }) => {
    await openDictionary(page, 'Vocabulary Deck');
    const heading = page.getByRole('heading', { level: 1 });

    await page.getByTestId('edit-dictionary-title-btn').click();
    const field = page.getByTestId('dictionary-title-input');
    await expect(field).toHaveValue('Vocabulary Deck');
    await field.fill('Renamed Deck');
    await field.press('Enter');

    await expect(heading).toHaveText('Renamed Deck');
    await expect(field).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Renamed Deck');
  });

  test('the address names the dictionary, survives a reload and refuses unknown ids', async ({ page }) => {
    await openDictionary(page, 'Vocabulary Deck');
    await expect(page).toHaveURL(/\/en\/dictionary\/\d+$/);
    const address = new URL(page.url()).pathname;

    await page.reload();
    await expect(page).toHaveURL(address);
    await expect(page.getByRole('heading', { level: 1, name: 'Vocabulary Deck' })).toBeVisible();

    await page.goto('/en/dictionary/999999999');
    await expect(page).toHaveURL(address);

    await page.goto('/en/dictionary/new');
    await expect(page).toHaveURL('/en');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('without the feature a learner has exactly one dictionary', async ({ page }) => {
    await openDictionary(page, 'Vocabulary Deck');
    await expect(page.getByRole('button', { name: 'New Dictionary' })).toHaveCount(0);
    await expect(page.getByTestId('dictionary-page-switcher')).toHaveCount(0);
  });

  test('with several dictionaries, browsing one does not change the one being learnt', async ({ page }) => {
    await enableFeature(page, 'multiple-dictionaries');
    await openDictionary(page, 'Vocabulary Deck');
    const headerSelector = page.getByTestId('dictionary-selector-button');
    await expect(headerSelector).toContainText('EN → RU');

    await createSecondDictionary(page, 'Spanish Vocab');
    await expect(page).toHaveURL(/\/en\/dictionary\/\d+$/);
    await expect(headerSelector).toContainText('EN → RU');

    await addWordsToDictionary(page, ['hola']);
    await expect(wordCard(page, 'hola')).toBeVisible();

    await page.getByTestId('dictionary-page-switcher').locator('[data-testid^="dict-tab-"]').filter({ hasText: 'Vocabulary Deck' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Vocabulary Deck' })).toBeVisible();
    await expect(wordCard(page, 'hola')).toHaveCount(0);
    await expect(headerSelector).toContainText('EN → RU');
  });

  test('deleting the open dictionary moves to another one', async ({ page }) => {
    await enableFeature(page, 'multiple-dictionaries');
    await openDictionary(page, 'Vocabulary Deck');
    await createSecondDictionary(page, 'Spanish deck');

    await page.getByRole('button', { name: 'Delete dictionary "Spanish deck"' }).click();
    await page.getByTestId('confirm-dialog-confirm').click();

    await expect(page.getByRole('heading', { level: 1, name: 'Vocabulary Deck' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Delete dictionary "Spanish deck"' })).toHaveCount(0);
  });

  test('deleting the dictionary being learnt makes the other one the one being learnt, also after a reload', async ({ page }) => {
    await enableFeature(page, 'multiple-dictionaries');
    await openDictionary(page, 'Vocabulary Deck');
    await createSecondDictionary(page, 'Spanish deck');
    await page.getByTestId('dictionary-page-switcher').locator('[data-testid^="dict-tab-"]').filter({ hasText: 'Vocabulary Deck' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Vocabulary Deck' })).toBeVisible();

    await page.getByRole('button', { name: 'Delete dictionary "Vocabulary Deck"' }).click();
    await page.getByTestId('confirm-dialog-confirm').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Spanish deck' })).toBeVisible();

    await page.goto('/en');
    await page.reload();
    await expect(page.getByTestId('dictionary-selector-button')).toContainText('ES → EN');
    const { activeDictionaryId, dictionaries } = await (await (await api(page)).get('/dictionaries')).json();
    expect(dictionaries).toEqual([expect.objectContaining({ id: activeDictionaryId, name: 'Spanish deck' })]);
  });

  test('deleting the last dictionary leaves the learner with a fresh one', async ({ page }) => {
    await enableFeature(page, 'multiple-dictionaries');
    await openDictionary(page, 'Vocabulary Deck');
    await page.getByRole('button', { name: 'Delete dictionary "Vocabulary Deck"' }).click();
    await page.getByTestId('confirm-dialog-confirm').click();

    // Back to the start: the dashboard, with a fresh dictionary ready for the first words.
    await expect(page).toHaveURL('/en');
    await expect(page.getByTestId('first-words-card')).toBeVisible();
    await expect(page.getByTestId('first-words-targetLanguage')).not.toHaveValue('');
  });
});
