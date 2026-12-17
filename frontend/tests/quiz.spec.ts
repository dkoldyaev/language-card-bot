import { test, expect } from '@playwright/test';
import { addWordsAndAwaitDefinitions, currentQuizWord, openQuiz, register } from './helpers';

test.describe('Quiz Operations', () => {
  test.beforeEach(async ({ page }, testInfo) => {
    page.on('console', msg => {
      if (msg.type() === 'error') {
        console.log(`[PAGE ERROR LOG]: ${msg.text()}`);
      }
    });
    page.on('pageerror', error => console.log(`[PAGE ERROR]: ${error.message}`));

    const username = `testuser_${Date.now()}_${testInfo.workerIndex}`;
    await register(page, username, { name: 'Quiz deck', targetLanguage: 'en', baseLanguage: 'ru' });
  });

  test('offers no quiz before there are words', async ({ page }) => {
    await page.locator('nav').getByText('Dashboard').click();

    await expect(page.getByTestId('first-words-card')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start a quiz' })).toHaveCount(0);
    await expect(page.locator('nav').getByRole('button', { name: 'Quiz' })).toBeDisabled();
  });

  test('a first-time learner is shown how to answer, sees translations and today\'s progress', async ({ page }) => {
    await addWordsAndAwaitDefinitions(page, ['apple'], { waitForTranslations: true });
    await openQuiz(page);

    // The quiz keeps its address: a reload shows the same dictionary's quiz.
    await expect(page).toHaveURL(/\/en\/quiz\/\d+$/);
    await page.reload();
    const definition = page.getByTestId('quiz-definition');
    await expect(definition).toContainText('[Mock] Definition');
    await expect(definition).toContainText('for apple in en');

    // Before the first answer: how the quiz works, and today's goal untouched.
    const intro = page.getByTestId('quiz-intro');
    await expect(intro).toContainText('type the word it describes');
    const progress = page.getByTestId('quiz-daily-progress');
    await expect(progress).toContainText('Today: 0 of 15 cards');

    // A beginner gets the translation without asking for it.
    const translation = page.getByTestId('quiz-translation');
    await expect(translation).toHaveText(`Translation: [MOCK: en -> ru] ${await definition.innerText()}`);
    await expect(page.getByRole('button', { name: 'Translate definition' })).toBeDisabled();

    const answerInput = page.getByLabel(/Your answer/i);
    const submitBtn = page.getByRole('button', { name: 'Submit', exact: true });
    const result = page.getByTestId('quiz-result');

    await answerInput.fill('banana');
    await submitBtn.click();
    await expect(result).toHaveAttribute('data-result', 'INCORRECT');
    await expect(result).toContainText('banana');
    await expect(intro).toBeHidden();
    await expect(progress).toContainText('Today: 1 of 15 cards');

    await answerInput.fill('aple');
    await submitBtn.click();
    await expect(result).toHaveAttribute('data-result', 'CLOSE_MATCH');
    await expect(result).toContainText('aple');
    await expect(progress).toContainText('Today: 2 of 15 cards');

    // Another definition brings its own translation along.
    const firstDefinition = await definition.innerText();
    await page.getByRole('button', { name: 'Another definition' }).click();
    await expect(definition).not.toHaveText(firstDefinition);
    await expect(definition).toContainText('[Mock] Definition');
    await expect(translation).toHaveText(`Translation: [MOCK: en -> ru] ${await definition.innerText()}`);

    await answerInput.fill('apple');
    await submitBtn.click();
    await expect(result).toHaveAttribute('data-result', 'SUCCESS');

    // The intro stays dismissed on later visits.
    await page.reload();
    await expect(page.getByTestId('quiz-definition')).toBeVisible();
    await expect(intro).toHaveCount(0);
  });

  test('moves to the next card after a correct answer', async ({ page }) => {
    const words = ['apple', 'banana'];
    await addWordsAndAwaitDefinitions(page, words);
    await openQuiz(page);

    const word = await currentQuizWord(page, words);
    const nextWord = words.find((candidate) => candidate !== word);
    const answerInput = page.getByLabel(/Your answer/i);

    await answerInput.fill(word);
    await page.getByRole('button', { name: 'Submit', exact: true }).click();
    await expect(page.getByTestId('quiz-result')).toHaveAttribute('data-result', 'SUCCESS');

    await expect(page.getByTestId('quiz-definition')).toContainText(`for ${nextWord} in en`);
    await expect(answerInput).toBeEmpty();
    await expect(page.getByRole('button', { name: 'Submit', exact: true })).toBeDisabled();
  });

  test('answers with variants: a wrong pick, then the right one', async ({ page }) => {
    const words = ['apple', 'banana', 'cherry'];
    await addWordsAndAwaitDefinitions(page, words);
    await openQuiz(page);

    const word = await currentQuizWord(page, words);
    await page.getByRole('button', { name: 'Show variants' }).click();

    const variants = page.getByTestId('quiz-variant');
    await expect(variants).toHaveCount(words.length);
    await expect.poll(async () => (await variants.allTextContents()).sort()).toEqual([...words].sort());

    const wrong = words.find((candidate) => candidate !== word) as string;
    await variants.filter({ hasText: new RegExp(`^${wrong}$`) }).click();
    await expect(page.getByTestId('quiz-result')).toHaveAttribute('data-result', 'INCORRECT');

    await variants.filter({ hasText: new RegExp(`^${word}$`) }).click();
    await expect(page.getByTestId('quiz-result')).toHaveAttribute('data-result', 'SUCCESS');

    await expect(page.getByTestId('quiz-definition')).not.toContainText(`for ${word} in en`);
    await expect(page.getByLabel(/Your answer/i)).toBeEmpty();
  });

  test('the dashboard counts the answers given in the quiz', async ({ page }) => {
    const words = ['apple', 'banana'];
    await addWordsAndAwaitDefinitions(page, words);
    await page.locator('nav').getByText('Dashboard').click();
    await expect(page.getByTestId('kpi-today-goal')).toHaveCount(0);

    await openQuiz(page);
    const word = await currentQuizWord(page, words);
    await page.getByLabel(/Your answer/i).fill('zzzz');
    await page.getByRole('button', { name: 'Submit', exact: true }).click();
    await expect(page.getByTestId('quiz-result')).toHaveAttribute('data-result', 'INCORRECT');
    await page.getByLabel(/Your answer/i).fill(word);
    await page.getByRole('button', { name: 'Submit', exact: true }).click();
    await expect(page.getByTestId('quiz-result')).toHaveAttribute('data-result', 'SUCCESS');

    await page.locator('nav').getByText('Dashboard').click();
    await expect(page.getByTestId('kpi-today-goal')).toContainText('2 of');
    await expect(page.getByTestId('kpi-mastery')).toContainText('1 learning');
    await expect(page.getByText('50% Accuracy')).toBeVisible();
    await expect(page.getByText('Needs Attention').first()).toBeVisible();
  });
});
