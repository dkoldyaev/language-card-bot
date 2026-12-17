import { type APIRequestContext, expect, type Page, test } from '@playwright/test';

/**
 * The first minutes of a new visitor: choosing the language, starting from a ready set of words,
 * seeing how many free words are left, and getting a clear answer when a word gets no card.
 */

async function adminHeaders(request: APIRequestContext, username: string) {
  await request.post('/api/v1/auth/register', { data: { username } });
  const login = await request.post('/api/v1/auth/login', { data: { username } });
  expect(login.ok()).toBe(true);
  return { Authorization: `Bearer ${(await login.json()).token}` };
}

async function chooseLanguageToLearn(page: Page, option: string) {
  await page.getByTestId('first-words-targetLanguage').locator('..').getByRole('combobox').click();
  await page.getByRole('option', { name: option }).click();
}

const quotaHint = (page: Page) => page.getByTestId('word-quota-hint');

async function remainingWords(page: Page) {
  const text = await quotaHint(page).innerText();
  const match = text.match(/(\d+) of (\d+) free words left today/);
  expect(match, `quota hint "${text}"`).not.toBeNull();
  return { remaining: Number(match?.[1]), limit: Number(match?.[2]) };
}

test.describe('Onboarding of a new visitor', () => {
  test('asks for the language first and starts from a ready set straight into the quiz', async ({ page, request }, testInfo) => {
    // An administrator has published an Italian starter set (setup, not the behaviour under test).
    const headers = await adminHeaders(request, `admin_onboarding_${Date.now()}_${testInfo.workerIndex}`);
    const title = `Italian starter ${Date.now()}`;
    const created = await request.post('/api/v1/preset', {
      headers,
      data: {
        title,
        forLanguage: 'it',
        type: 'word-definition',
        body: [
          { word: 'mela', definitions: [{ text: 'frutto rotondo dalla buccia rossa o verde', translations: { en: 'a round fruit with red or green skin' }, tags: [], levels: [] }] },
          { word: 'casa', definitions: [{ text: 'edificio dove vivono le persone', translations: { en: 'a building where people live' }, tags: [], levels: [] }] },
        ],
      },
    });
    expect(created.ok()).toBe(true);
    const presetId: number = (await created.json()).preset.id;

    try {
      await page.goto('/en');
      const card = page.getByTestId('first-words-card');
      await expect(card.getByRole('heading', { name: 'Which language are you learning?' })).toBeVisible();

      // The sets follow the language chosen.
      await chooseLanguageToLearn(page, 'Italian (IT)');
      const starter = page.getByTestId('starter-presets');
      const pack = starter.getByTestId(`preset-card-${presetId}`);
      await expect(pack).toBeVisible();
      await expect(card.getByRole('heading', { name: 'Or add your own words' })).toBeVisible();

      await pack.getByRole('button', { name: 'Add to Dictionary' }).click();

      const start = page.getByTestId('dashboard-start-quiz');
      await expect(start).toBeEnabled({ timeout: 30000 });
      await start.click();

      // The first card explains itself and shows the translation the set came with.
      await expect(page.getByTestId('quiz-intro')).toBeVisible();
      const definition = page.getByTestId('quiz-definition');
      await expect(definition).toBeVisible();
      const shown = await definition.innerText();
      const word = shown.includes('edificio') ? 'casa' : 'mela';
      await expect(page.getByTestId('quiz-translation')).toHaveText(
        word === 'casa' ? 'Translation: a building where people live' : 'Translation: a round fruit with red or green skin',
      );

      // No nudge to sign in before there is anything worth keeping; one right after the first success.
      await expect(page.getByText(/Sign in to keep your words/)).toHaveCount(0);
      await page.getByLabel(/Your answer/i).fill(word);
      await page.getByRole('button', { name: 'Submit', exact: true }).click();
      await expect(page.getByTestId('quiz-result')).toHaveAttribute('data-result', 'SUCCESS');
      await expect(page.getByText('Nicely done! Sign in to keep your words and progress on any device.')).toBeVisible();
      await expect(page.getByTestId('quiz-daily-progress')).toContainText('Today: 1 of 15 cards');
    } finally {
      await request.delete(`/api/v1/preset/${presetId}`, { headers });
    }
  });

  test('a visitor sees how many free words are left, and the count goes down as they add words', async ({ page }) => {
    await page.goto('/en');
    await expect(quotaHint(page)).toBeVisible();
    const before = await remainingWords(page);
    expect(before.remaining).toBe(before.limit);

    await page.getByTestId('first-words-input').fill('hola\nadiós');
    await page.getByTestId('first-words-submit').click();
    await expect(page.getByTestId('dashboard-start-quiz')).toBeVisible();

    await page.locator('nav').getByText('Dictionary').click();
    await expect(quotaHint(page)).toContainText(`${before.limit - 2} of ${before.limit} free words left today`);
    await expect(quotaHint(page).getByRole('link', { name: /Sign in/ })).toBeVisible();
  });

  test('a word without any meaning is reported instead of preparing cards forever, and can be asked for again', async ({ page }) => {
    await page.goto('/en');
    await page.getByTestId('first-words-input').fill('nodefzzq');
    await page.getByTestId('first-words-submit').click();

    const notice = page.getByTestId('cards-problem-notice');
    await expect(notice).toContainText('We could not prepare cards for your words: nodefzzq.');
    await expect(page.getByTestId('dashboard-start-quiz')).toHaveCount(0);

    const retried = page.waitForRequest((r) => r.url().endsWith('/api/v1/add_word/retry') && r.method() === 'POST');
    await notice.getByRole('button', { name: 'Try again' }).click();
    expect((await retried).postDataJSON()).toEqual({ wordIds: [expect.any(Number)] });
    // The mock definer still knows no meaning, so the answer comes back the same.
    await expect(notice).toContainText('nodefzzq');

    await notice.getByRole('button', { name: 'Open the dictionary' }).click();
    const problem = page.getByTestId('word-definitions-problem').first();
    await expect(problem).toHaveAttribute('data-status', 'NOT_FOUND');
    await expect(problem).toContainText('No meaning found');
  });

  test('a word the definer keeps failing on is marked as not loaded, next to words that did load', async ({ page }) => {
    await page.goto('/en');
    await page.getByTestId('first-words-input').fill('hola\nfaildefqq');
    await page.getByTestId('first-words-submit').click();

    // The word that loaded is ready to practise; the other is named, after a few tries.
    await expect(page.getByTestId('dashboard-start-quiz')).toBeEnabled({ timeout: 30000 });
    await expect(page.getByText('Some words have no cards yet: faildefqq.')).toBeVisible({ timeout: 30000 });

    await page.locator('nav').getByText('Dictionary').click();
    const failed = page.getByTestId('word-card').and(page.locator('[data-word="faildefqq"]')).getByTestId('word-definitions-problem');
    await expect(failed).toHaveAttribute('data-status', 'FAILED');
    await expect(failed).toContainText('Not loaded');
    await expect(page.getByTestId('word-card').and(page.locator('[data-word="hola"]')).getByTestId('word-definitions-problem')).toHaveCount(0);
  });
});
