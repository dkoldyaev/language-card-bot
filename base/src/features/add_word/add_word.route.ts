import { type Request, type Response, Router } from 'express';
import { appEvents, Events } from '../../core/events';
import { authMiddleware } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { prisma } from '../../prisma';
import { getAuthUser } from '../auth/auth.service';
import { invalidateDashboardCache } from '../dashboard/dashboard.service';
import { publishEvent } from '../event_bus/event_bus.service';
import type { DictionaryAddDuplicateEvent } from '../event_bus/event_bus.type';
import { releaseWordQuota, reserveWordQuota } from '../limits/quota.service';
import {
  type AddWordRequest,
  AddWordSchema,
  type RetryDefinitionsRequest,
  RetryDefinitionsSchema,
  WORD_QUOTA_EXCEEDED,
} from './add_word.type';

const router = Router();

router.post('/', authMiddleware, validateRequest(AddWordSchema), async (req: Request<unknown, unknown, AddWordRequest>, res: Response) => {
  const { word, dictionaryId } = req.body;

  const wordText = word.toLowerCase();
  const { id: userId, username } = getAuthUser(req as unknown as Request);

  try {
    const dict = await prisma.dictionary.findFirst({
      where: { id: dictionaryId, userId },
    });
    if (!dict) {
      return res.status(404).json({ error: 'Dictionary not found' });
    }

    const existingWord = await prisma.word.findUnique({
      where: {
        dictionaryId_text: {
          dictionaryId: dictionaryId,
          text: wordText,
        },
      },
      include: {
        definitions: true,
      },
    });

    if (existingWord) {
      const payload: DictionaryAddDuplicateEvent = {
        version: 'v1',
        type: 'dictionary_add_duplicate',
        words: [wordText],
      };

      await publishEvent(username, payload).catch((e) => console.error('Mercure publish error:', e));

      return res.json({ message: 'Word already exists' });
    }

    if ((await reserveWordQuota(userId, 1)) === 0) {
      return res.status(429).json({ error: 'Daily word limit reached', code: WORD_QUOTA_EXCEEDED });
    }

    const newWord = await prisma.word
      .create({
        data: {
          dictionaryId: dictionaryId,
          text: wordText,
        },
      })
      .catch(async (error: unknown) => {
        await releaseWordQuota(userId, 1);
        throw error;
      });

    await invalidateDashboardCache(userId, dictionaryId);

    res.json({ message: 'Word added successfully' });

    appEvents.emit(Events.WORDS_LIST_ADDED, {
      userId,
      username,
      dictionaryId: dictionaryId,
      words: [
        {
          wordId: newWord.id,
          wordText,
        },
      ],
    });
  } catch (error) {
    console.error('Add word error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * Asks again for the definitions of words that got none (the definer knew no meaning or kept
 * failing). The words were counted against the daily limit when added, so this is free.
 */
router.post('/retry', authMiddleware, validateRequest(RetryDefinitionsSchema), async (req: Request<Record<string, never>, unknown, RetryDefinitionsRequest>, res: Response) => {
  const { id: userId, username } = getAuthUser(req);
  const requestedIds = [...new Set(req.body.wordIds)];

  try {
    const words = await prisma.word.findMany({
      where: { id: { in: requestedIds }, dictionary: { userId } },
      select: { id: true, text: true, dictionaryId: true, definitionsStatus: true },
    });
    if (words.length !== requestedIds.length) {
      return res.status(404).json({ error: 'Word not found' });
    }

    const retryable = words.filter((word) => word.definitionsStatus === 'FAILED' || word.definitionsStatus === 'NOT_FOUND');
    if (retryable.length > 0) {
      await prisma.word.updateMany({
        where: { id: { in: retryable.map((word) => word.id) } },
        data: { definitionsStatus: 'PENDING' },
      });
    }

    for (const dictionaryId of new Set(retryable.map((word) => word.dictionaryId))) {
      appEvents.emit(Events.WORDS_LIST_ADDED, {
        userId,
        username,
        dictionaryId,
        words: retryable
          .filter((word) => word.dictionaryId === dictionaryId)
          .map((word) => ({ wordId: word.id, wordText: word.text })),
      });
    }

    res.json({ message: 'Definitions requested again', retriedCount: retryable.length });
  } catch (error) {
    console.error('Retry definitions error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
