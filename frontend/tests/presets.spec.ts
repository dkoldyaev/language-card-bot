import { test, expect } from '@playwright/test';
import { register, wordCard } from './helpers';

test.describe('Presets & Admin Flow', () => {
  test.beforeEach(async ({ page }) => {
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        console.log(`[PAGE ERROR LOG]: ${msg.text()}`);
      }
    });
    page.on('pageerror', (error) => console.log(`[PAGE ERROR]: ${error.message}`));
  });

  test('regular user cannot access presets in navigation or direct URL', async ({ page }, testInfo) => {
    const regularUsername = `reguser_${Date.now()}_${testInfo.workerIndex}`;
    await register(page, regularUsername, { name: 'Regular deck', targetLanguage: 'en', baseLanguage: 'ru' });

    // Verify "Presets" link is not present in navigation
    await expect(page.getByRole('link', { name: 'Presets' })).not.toBeVisible();

    // A manually entered protected URL is still rejected; this is a routing boundary,
    // not a substitute for navigation-flow coverage.
    await page.goto('/en/presets');
    await expect(page).toHaveURL('/en');
  });

  test('admin user sees presets navigation, creates a preset, and applies it to dictionary', async ({ page }, testInfo) => {
    test.setTimeout(90000);

    const adminUsername = `admin_${Date.now()}_${testInfo.workerIndex}`;
    await register(page, adminUsername, { name: 'Spanish Learner', targetLanguage: 'es', baseLanguage: 'en' });

    // Verify "Presets" is visible in sidebar for admin
    const presetsNav = page.locator('nav').getByText('Presets');
    await expect(presetsNav).toBeVisible();

    // Navigate to Presets page
    await presetsNav.click();
    await expect(page).toHaveURL('/en/presets');
    await expect(page.getByText('Presets Catalog')).toBeVisible();
    await page.reload();
    await expect(page).toHaveURL('/en/presets');
    await expect(page.getByText('Presets Catalog')).toBeVisible();

    // Open Create Preset modal
    await page.getByRole('button', { name: 'Create Preset' }).first().click();
    await expect(page.getByText('Create New Preset')).toBeVisible();

    // Fill form
    const presetTitle = `Spanish Pack ${Date.now()}`;
    await page.getByPlaceholder('e.g. 50 Essential Spanish Verbs').fill(presetTitle);

    // Submit new preset
    const submitBtn = page.getByRole('button', { name: 'Create Preset', exact: true });
    await submitBtn.click();

    // Wait for card to appear
    const presetCard = page.locator('[data-testid^="preset-card-"]').filter({ hasText: presetTitle });
    await expect(presetCard).toBeVisible();

    // Navigate to dictionary to verify that the preset is listed under Available Presets and can be applied
    await page.locator('nav').getByText('Dictionary').click();
    await expect(page.getByRole('heading', { name: 'Spanish Learner', exact: true })).toBeVisible();

    const presetsSection = page.getByTestId('dictionary-presets-section');
    await expect(presetsSection).toBeVisible();
    const presetItem = presetsSection.locator('[data-testid^="preset-card-"]').filter({ hasText: presetTitle });
    await expect(presetItem).toBeVisible();

    // Apply preset to dictionary from the dictionary page
    await presetItem.getByRole('button', { name: 'Add to Dictionary' }).click();
    await expect(page.getByText(`Added "${presetTitle}"`, { exact: false })).toBeVisible();

    // The default template contains the word "hola"
    await expect(wordCard(page, 'hola')).toBeVisible();
  });

  test('admin renames and deletes a preset, and learners\' dictionaries offer what is left', async ({ page }, testInfo) => {
    const stamp = `${Date.now()}_${testInfo.workerIndex}`;
    await register(page, `admin_edit_${stamp}`, { name: 'Spanish deck', targetLanguage: 'es', baseLanguage: 'en' });
    await page.locator('nav').getByText('Presets').click();
    await expect(page.getByText('Presets Catalog')).toBeVisible();

    const card = (title: string) => page.getByTestId(/^preset-card-\d+$/).filter({ hasText: title });
    const createPreset = async (title: string) => {
      await page.getByRole('button', { name: 'Create Preset' }).first().click();
      const dialog = page.getByRole('dialog', { name: 'Create New Preset' });
      await dialog.getByRole('textbox', { name: 'Title' }).fill(title);
      await dialog.getByRole('button', { name: 'Create Preset', exact: true }).click();
      await expect(dialog).toBeHidden();
      await expect(card(title)).toBeVisible();
    };
    const draft = `Draft ${stamp}`;
    const doomed = `Doomed ${stamp}`;
    await createPreset(draft);
    await createPreset(doomed);

    await card(draft).getByRole('button', { name: 'Edit Preset' }).click();
    const editDialog = page.getByRole('dialog', { name: 'Edit Preset' });
    await expect(editDialog.getByRole('textbox', { name: 'Title' })).toHaveValue(draft);
    await editDialog.getByRole('textbox', { name: 'Title' }).fill(`Final ${stamp}`);
    await editDialog.getByRole('button', { name: 'Save Changes' }).click();
    await expect(editDialog).toBeHidden();
    await expect(card(`Final ${stamp}`)).toBeVisible();
    await expect(card(draft)).toHaveCount(0);

    await card(doomed).getByRole('button', { name: 'Delete Preset' }).click();
    const confirm = page.getByRole('dialog', { name: 'Confirm Deletion' });
    await expect(confirm).toContainText(doomed);
    await confirm.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(card(doomed)).toHaveCount(0);

    // The changes are on the server: a reload and the dictionary page show the same catalogue.
    await page.reload();
    await expect(card(`Final ${stamp}`)).toBeVisible();
    await expect(card(doomed)).toHaveCount(0);
    await page.locator('nav').getByText('Dictionary').click();
    const offered = page.getByTestId('dictionary-presets-section');
    await expect(offered.getByTestId(/^preset-card-\d+$/).filter({ hasText: `Final ${stamp}` })).toBeVisible();
    await expect(offered.getByTestId(/^preset-card-\d+$/).filter({ hasText: doomed })).toHaveCount(0);
    await expect(offered.getByTestId(/^preset-card-\d+$/).filter({ hasText: draft })).toHaveCount(0);
  });
});
