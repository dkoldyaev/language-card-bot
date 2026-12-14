import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { type Page, expect } from '@playwright/test';

export interface FirstDictionary {
  name: string;
  targetLanguage: string;
  baseLanguage: string;
}

/** The session token the app keeps in its persisted store. */
export async function storedToken(page: Page): Promise<string> {
  let token: string | null = null;
  await expect
    .poll(async () => {
      token = await page.evaluate(() => {
        const raw = localStorage.getItem('english-card-bot-storage');
        return raw ? (JSON.parse(raw)?.state?.token ?? null) : null;
      });
      return token;
    })
    .not.toBeNull();
  return token as unknown as string;
}

export async function api(page: Page) {
  const headers = { Authorization: `Bearer ${await storedToken(page)}` };
  return {
    get: (path: string) => page.request.get(`/api/v1${path}`, { headers }),
    post: (path: string, data: unknown) => page.request.post(`/api/v1${path}`, { headers, data }),
    patch: (path: string, data: unknown) => page.request.patch(`/api/v1${path}`, { headers, data }),
  };
}

/**
 * A new user starts with one ready dictionary; tests that need particular languages or a
 * name set them on it (setup through the API, not the behaviour under test).
 */
export async function configureOnlyDictionary(page: Page, dictionary: FirstDictionary) {
  const client = await api(page);
  let dictionaries: Array<{ id: number }> = [];
  await expect
    .poll(async () => {
      dictionaries = (await (await client.get('/dictionaries')).json()).dictionaries ?? [];
      return dictionaries.length;
    })
    .toBe(1);
  const response = await client.patch(`/dictionaries/${dictionaries[0].id}`, dictionary);
  expect(response.ok()).toBe(true);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
}

export async function register(page: Page, username: string, firstDictionary: FirstDictionary) {
  await page.goto('/en/register');
  await expect(page.getByRole('button', { name: 'Create account' })).toBeVisible();
  await page.getByLabel(/Username|Login/i).fill(username);

  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL('/en');
  await expect(page.getByRole('heading', { name: `Welcome, ${username}.` })).toBeVisible();
  await configureOnlyDictionary(page, firstDictionary);
}

export async function login(page: Page, username: string) {
  await page.goto('/en/login');
  await page.getByLabel(/Username|Login/i).fill(username);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page).toHaveURL('/en');
  await expect(page.getByRole('heading', { name: `Welcome, ${username}.` })).toBeVisible();
}

export async function addWordsToDictionary(page: Page, words: string[]) {
  await page.locator('nav').getByText('Dictionary').click();
  // The dashboard has a box with the same label and stays on screen while the dictionary page
  // loads (the address changes first), so wait for the dictionary page itself.
  await expect(page).toHaveURL(/\/dictionary\/\d+$/);
  await expect(page.getByRole('heading', { name: /^Add words to / })).toBeVisible();
  const wordsInput = page.getByRole('textbox', { name: 'Words to add' });
  await wordsInput.fill(words.join('\n'));
  await page.getByRole('button', { name: 'Submit Words' }).click();

  // The box is cleared once the server has accepted the words.
  await expect(wordsInput).toHaveValue('');
}

export const wordCard = (page: Page, word: string) =>
  page.getByTestId('word-card').and(page.locator(`[data-word="${word}"]`));

/**
 * Adds words and waits until their definitions (and optionally translations) arrive in the open
 * page. No reload: the updates have to come through Mercure, exactly as for a real user.
 */
export async function addWordsAndAwaitDefinitions(
  page: Page,
  words: string[],
  { waitForTranslations = false }: { waitForTranslations?: boolean } = {},
) {
  if (waitForTranslations) {
    await page.evaluate(() => {
      const testWindow = window as typeof window & { __mercureWordStatusEvents?: Array<{ type?: string }> };
      testWindow.__mercureWordStatusEvents = [];
      window.addEventListener('mercure-word-status', (event) => {
        testWindow.__mercureWordStatusEvents?.push((event as CustomEvent<{ type?: string }>).detail);
      });
    });
  }

  await addWordsToDictionary(page, words);

  for (const word of words) {
    const card = wordCard(page, word);
    await expect(card).toBeVisible();
    await expect(card).not.toHaveAttribute('data-definitions', '0', { timeout: 30000 });
  }

  if (waitForTranslations) {
    await expect.poll(
      () => page.evaluate(() => {
        const testWindow = window as typeof window & { __mercureWordStatusEvents?: Array<{ type?: string }> };
        return testWindow.__mercureWordStatusEvents?.some(
          (event) => event.type === 'definition_translate_loaded',
        ) ?? false;
      }),
      { timeout: 30000 },
    ).toBe(true);
  }
}

/** Opens the quiz of the active dictionary; it starts by itself once there are cards. */
export async function openQuiz(page: Page) {
  await page.locator('nav').getByText('Quiz').click();
  await expect(page).toHaveURL(/\/en\/quiz\/\d+$/);
  await expect(page.getByTestId('quiz-definition')).toContainText('[Mock] Definition');
}

/** The mock definer writes "... for <word> in <language>", which tells which card is shown. */
export async function currentQuizWord(page: Page, words: string[]): Promise<string> {
  const text = await page.getByTestId('quiz-definition').innerText();
  const word = words.find((candidate) => text.includes(`for ${candidate} in `));
  expect(word, `the card "${text}" should belong to one of ${words.join(', ')}`).toBeDefined();
  return word as string;
}


/**
 * Turns on an opt-in feature for the signed-in user with the operators' CLI (the same path an
 * administrator uses), then reloads so the app picks it up. Needs DATABASE_URL of the test stack.
 */
export async function enableFeature(page: Page, feature: 'multiple-dictionaries' | 'card-images') {
  const me = await (await (await api(page)).get('/auth/me')).json();
  execFileSync(process.execPath, ['run-script.js', 'manage-users', 'feature-enable', String(me.user.id), feature], {
    cwd: path.resolve(import.meta.dirname, '../../base'),
    stdio: 'pipe',
  });
  await page.reload();
}
