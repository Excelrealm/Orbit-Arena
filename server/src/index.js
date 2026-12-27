import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcryptjs';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

import { userFromToken } from './auth.js';
import authRoutes from './routes/auth.js';
import meRoutes from './routes/me.js';
import profileRoutes from './routes/profile.js';
import { attachRealtime } from './realtime.js';
import { listGames } from './games/registry.js';
import { DICTIONARY_SIZE } from './games/wordList.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = express();
app.set('trust proxy', 1);
app.use(express.json());
app.use(cookieParser());

app.locals.auth = { userFromToken, bcrypt };

app.get('/api/health', (_req, res) =>
  res.json({ ok: true, dictionary: DICTIONARY_SIZE })
);

app.get('/api/games', (_req, res) =>
  res.json({ games: listGames() })
);

app.use('/api/auth', authRoutes);
app.use('/api/profile', profileRoutes);
app.use('/api', meRoutes);

// Serve the built client in production.
const clientDist = path.resolve(__dirname, '../../client/dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('*', (_req, res) =>
    res.sendFile(path.join(clientDist, 'index.html'))
  );
}

const server = http.createServer(app);
attachRealtime(server);

const PORT = process.env.PORT || 4000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`API + realtime listening on http://0.0.0.0:${PORT}`);
  console.log(
    `Games registered: ${listGames().map((g) => g.name).join(', ')}`
  );
  console.log(`Dictionary size: ${DICTIONARY_SIZE.toLocaleString()} words`);
});