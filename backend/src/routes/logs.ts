import { Router, Request, Response } from 'express';
import prisma from '../lib/prisma';

const router = Router();

// ── Helpers ───────────────────────────────────────────────

function respond(
  res: Response,
  status: number,
  data?: any,
  error?: { code: string; message: string },
) {
  const body: any = { success: error ? false : true };
  if (data !== undefined) body.data = data;
  if (error) body.error = error;
  res.status(status).json(body);
}

// ── GET /api/logs — alert log history ─────────────────────

router.get('/', async (req: Request, res: Response) => {
  try {
    const page = parseInt(req.query.page as string) || 1;
    const limit = Math.min(parseInt(req.query.limit as string) || 20, 100);
    const skip = (page - 1) * limit;

    const [logs, total] = await Promise.all([
      prisma.alertLog.findMany({
        orderBy: { triggeredAt: 'desc' },
        skip,
        take: limit,
        include: {
          rule: { select: { name: true, assetClass: true, alertType: true } },
        },
      }),
      prisma.alertLog.count(),
    ]);

    respond(res, 200, { logs, total, page, limit });
  } catch (err) {
    console.error('[GET /api/logs]', err);
    respond(res, 500, undefined, {
      code: 'INTERNAL_ERROR',
      message: 'Gagal mengambil log.',
    });
  }
});

// ── DELETE /api/logs — clear all logs ─────────────────────

router.delete('/', async (_req: Request, res: Response) => {
  try {
    const { count } = await prisma.alertLog.deleteMany();
    respond(res, 200, { message: `${count} log dihapus.`, count });
  } catch (err) {
    console.error('[DELETE /api/logs]', err);
    respond(res, 500, undefined, {
      code: 'INTERNAL_ERROR',
      message: 'Gagal menghapus log.',
    });
  }
});

export default router;
