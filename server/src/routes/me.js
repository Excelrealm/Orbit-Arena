import { Router } from 'express';
import { q, userFromToken, publicUser } from '../auth.js';

const router = Router();
const COOKIE = 'gp_session';

router.get('/me', (req, res) => {
  const user = userFromToken(req.cookies?.[COOKIE]);
  if (!user) return res.status(401).json({ error: 'Not signed in.' });
  res.json({ user: publicUser(user), stats: q.stats.get(user.id) });
});

router.get('/me/matches', (req, res) => {
  const user = userFromToken(req.cookies?.[COOKIE]);
  if (!user) return res.status(401).json({ error: 'Not signed in.' });
  res.json({ matches: q.recentMatches.all(user.id) });
});

export default router;