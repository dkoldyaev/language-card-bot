import { type Request, type Response, Router } from 'express';
import { authMiddleware } from '../../middleware/auth';
import { prisma } from '../../prisma';
import { getAuthUser } from '../auth/auth.service';
import { CREDITED_IMAGE } from '../image/image.type';
import { getUserFeatureFlags, toCardImages } from '../user_features/user_features.service';

const router = Router();


router.get('/', authMiddleware, async (req: Request<Record<string, never>, unknown, unknown, { dictionaryId: string }>, res: Response) => {
  const { id: userId } = getAuthUser(req);
  const rawDictId = req.query.dictionaryId;

  if (!rawDictId) {
    return res.status(400).json({ error: 'dictionaryId query parameter is required' });
  }

  const queryDictId = parseInt(rawDictId, 10);

  if (Number.isNaN(queryDictId)) {
    return res.status(400).json({ error: 'dictionaryId must be a valid number' });
  }

  try {
    const features = await getUserFeatureFlags(userId);
    const dict = await prisma.dictionary.findFirst({
      where: { id: queryDictId, userId },
    });

    if (!dict) {
      return res.status(404).json({ error: 'Dictionary not found' });
    }

    const dictionary = await prisma.word.findMany({
      where: { dictionaryId: dict.id },
      include: {
        presets: {
          select: {
            id: true,
            title: true,
          },
        },
        definitions: {
          include: {
            translation: true,
            images: features.cardImages ? { where: CREDITED_IMAGE } : false,
            presets: {
              select: {
                id: true,
                title: true,
              },
            },
          },
          orderBy: {
            id: 'asc'
          }
        }
      },
      orderBy: {
        id: 'asc'
      }
    });

    res.json({
      dictionary: dictionary.map((word) => ({
        ...word,
        definitions: word.definitions.map((definition) => ({
          ...definition,
          images: features.cardImages ? toCardImages(definition.images, features) : undefined,
        })),
      })),
      activeDictionaryId: dict.id,
      dictionaryInfo: {
        id: dict.id,
        name: dict.name,
        targetLanguage: dict.targetLanguage,
        baseLanguage: dict.baseLanguage,
      },
    });
  } catch (error) {
    console.error('Fetch dictionary error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
