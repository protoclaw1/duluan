import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import prisma from './lib/prisma';
import { IDXPlugin, CryptoPlugin, ForexPlugin, NewsPlugin } from './plugins';
import { Scheduler } from './scheduler';
import { SlackNotifier } from './notify/slack';
import { authMiddleware } from './middleware/auth';
import authRouter from './routes/auth';
import rulesRouter from './routes/rules';
import logsRouter from './routes/logs';
import statsRouter from './routes/stats';

async function main() {
  const app = express();
  const PORT = parseInt(process.env.PORT || '3000', 10);

  // Middleware
  app.use(cors());
  app.use(express.json());

  // Health check (no auth)
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  // Auth routes (handle their own auth)
  app.use('/api/auth', authRouter);

  // Protected routes (require valid JWT)
  app.use('/api/rules', authMiddleware, rulesRouter);
  app.use('/api/logs', authMiddleware, logsRouter);
  app.use('/api/stats', authMiddleware, statsRouter);

  // --- Scheduler setup ---
  const webhookUrl = process.env.SLACK_WEBHOOK_URL || '';
  const notifier = new SlackNotifier(webhookUrl);
  const scheduler = new Scheduler(prisma, notifier);

  // Register plugins
  scheduler.register(new IDXPlugin());
  scheduler.register(new CryptoPlugin());
  scheduler.register(new ForexPlugin());
  scheduler.register(new NewsPlugin());

  // Start polling in background
  scheduler.start();

  // Graceful shutdown
  const shutdown = async () => {
    console.log('\n[Server] Shutting down...');
    scheduler.stop();
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  app.listen(PORT, () => {
    console.log(`[Server] Duluan backend listening on http://localhost:${PORT}`);
    console.log(`[Server] API docs: http://localhost:${PORT}/api/health`);
  });
}

main().catch((err) => {
  console.error('[Server] Fatal error:', err);
  process.exit(1);
});
