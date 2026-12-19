import { type Request, type Response, Router } from 'express';
import { appEvents, Events } from '../../core/events';
import { authMiddleware } from '../../middleware/auth';
import { prisma } from '../../prisma';
import { getAuthUser } from '../auth/auth.service';
import { invalidateDashboardCache } from '../dashboard/dashboard.service';
import { DefinitionAddRequestSchema } from './definition_add.type';

const router = Router();

router.post('/', authMiddleware, async (req: Request, res: Response) => {
  const parseResult = DefinitionAddRequestSchema.safeParse(req.body);
  if (!parseResult.success) {
    return res.status(400).json({ error: 'Invalid request body' });
  }

  const { wordId, text } = parseResult.data;
  const { id: userId, username } = getAuthUser(req);

  try {
    const word = await prisma.word.findFirst({
      where: {
        id: wordId,
        dictionary: {
          userId: userId
        }
      },
      include: {
        definitions: true,
        dictionary: true
      }
    });

    if (!word) {
      return res.status(404).json({ error: 'Word not found' });
    }

    const [newDefinition] = await prisma.$transaction([
      prisma.definition.create({
        data: {
          wordId: word.id,
          text: text
        }
      }),
      // A word the definer found no meaning for gets one from the learner.
      prisma.word.update({ where: { id: word.id }, data: { definitionsStatus: 'READY' } }),
    ]);

    await invalidateDashboardCache(userId, word.dictionaryId);

    const totalDefinitions = word.definitions.length + 1;

    appEvents.emit(Events.DEFINITION_ADDED, {
      definitionId: newDefinition.id,
      definitionText: newDefinition.text,
      userId,
      username,
      wordId: word.id,
      wordText: word.text,
      totalDefinitions,
      translated: false,
      imagesSearched: false,
      dictionaryId: word.dictionaryId,
      sourceLanguage: word.dictionary.targetLanguage,
      targetLanguage: word.dictionary.baseLanguage
    });

    res.json({ message: 'Definition added successfully', definitionId: newDefinition.id });
  } catch (error) {
    console.error('Add definition error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
