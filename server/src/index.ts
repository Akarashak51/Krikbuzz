import 'dotenv/config';
import http from 'http';
import path from 'path';
import fs from 'fs';
import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

import { User } from './models';
import authRoutes from './routes/auth';
import matchRoutes from './routes/matches';
import { wsHub } from './ws/hub';
import { ensureDemoMatch, startDemoLoop } from './services/simulator';

const PORT = Number(process.env.PORT || 4000);
const configuredMongoUri = process.env.MONGODB_URI?.trim();
const MONGODB_URI = configuredMongoUri && !configuredMongoUri.includes('xxxxx') && !configuredMongoUri.includes('<user>')
  ? configuredMongoUri
  : 'mongodb://127.0.0.1:27017/krikbuzz';
const SIMULATOR_INTERVAL_MS = Math.min(3000, Math.max(250, Number(process.env.SIMULATOR_INTERVAL_MS || 3000)));

async function seedDefaultUsers() {
  const defaults = [
    { email: 'admin@krikbuzz.live', password: 'Admin@123', name: 'Match Admin', role: 'admin' as const },
    { email: 'fan@krikbuzz.live', password: 'Fan@123', name: 'Cricket Fan', role: 'fan' as const },
  ];
  for (const acc of defaults) {
    const exists = await User.findOne({ email: acc.email });
    if (!exists) {
      const passwordHash = await bcrypt.hash(acc.password, 10);
      await User.create({ email: acc.email, passwordHash, name: acc.name, role: acc.role });
    }
  }
}

async function main() {
  if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET?.trim()) {
    throw new Error('JWT_SECRET is required in production');
  }
  if (process.env.NODE_ENV === 'production' && (!configuredMongoUri || configuredMongoUri.includes('xxxxx') || configuredMongoUri.includes('<user>'))) {
    throw new Error('Set a valid MONGODB_URI in production');
  }
  await mongoose.connect(MONGODB_URI);
  console.log('Connected to MongoDB');

  if (process.env.NODE_ENV !== 'production') await seedDefaultUsers();
  await ensureDemoMatch();

  const app = express();
  app.use(cors({ origin: process.env.CLIENT_ORIGIN || '*' }));
  app.use(express.json({ limit: '1mb' }));

  // Required health check
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/matches', matchRoutes);

  // Serve built React client in production (single-service deployment)
  const clientDist = path.resolve(__dirname, '../../client/dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/ws')) return next();
      return res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  const server = http.createServer(app);
  wsHub.attach(server);

  server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Port ${PORT} is already in use. Stop the other server or set PORT to a free port in server/.env.`);
    } else {
      console.error('HTTP server error:', err);
    }
    process.exitCode = 1;
  });

  server.listen(PORT, () => {
    console.log(`Krikbuzz Live server running on http://localhost:${PORT}`);
    startDemoLoop(SIMULATOR_INTERVAL_MS);
  });
}

main().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});

