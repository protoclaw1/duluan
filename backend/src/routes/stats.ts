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

// ── GET /api/stats — dashboard statistics ─────────────────

router.get('/', async (_req: Request, res: Response) => {
  try {
    const [
      totalRules,
      enabledRules,
      totalLogs,
      deliveredLogs,
      recentAlerts,
      rulesByClass,
    ] = await Promise.all([
      prisma.alertRule.count(),
      prisma.alertRule.count({ where: { enabled: true } }),
      prisma.alertLog.count(),
      prisma.alertLog.count({ where: { delivered: true } }),
      prisma.alertLog.findMany({
        orderBy: { triggeredAt: 'desc' },
        take: 10,
        include: {
          rule: { select: { name: true } },
        },
      }),
      prisma.alertRule.groupBy({
        by: ['assetClass'],
        _count: true,
      }),
    ]);

    respond(res, 200, {
      totalRules,
      enabledRules,
      disabledRules: totalRules - enabledRules,
      totalLogs,
      deliveredLogs,
      deliveryRate:
        totalLogs > 0
          ? ((deliveredLogs / totalLogs) * 100).toFixed(1) + '%'
          : 'N/A',
      rulesByClass: rulesByClass.reduce(
        (acc, r) => {
          acc[r.assetClass] = r._count;
          return acc;
        },
        {} as Record<string, number>,
      ),
      recentAlerts: recentAlerts.map((log) => ({
        id: log.id,
        ruleName: log.rule.name,
        message: log.message,
        triggeredAt: log.triggeredAt,
        delivered: log.delivered,
      })),
    });
  } catch (err) {
    console.error('[GET /api/stats]', err);
    respond(res, 500, undefined, {
      code: 'INTERNAL_ERROR',
      message: 'Gagal mengambil statistik.',
    });
  }
});

export default router;
