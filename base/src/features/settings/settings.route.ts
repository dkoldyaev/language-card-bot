import { type Request, type Response, Router } from 'express';
import { authMiddleware } from '../../middleware/auth';
import { getAuthUser } from '../auth/auth.service';
import { getWordQuota } from '../limits/quota.service';

const router = Router();

// How many more words the user may add today; `null` means no limit (registered users).
router.get('/word-quota', authMiddleware, async (req: Request, res: Response) => {
  try {
    res.json({ quota: await getWordQuota(getAuthUser(req).id) });
  } catch (error) {
    console.error('Word quota error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
