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

// ── GET /api/rules — list all alert rules ─────────────────

router.get('/', async (_req: Request, res: Response) => {
  try {
    const rules = await prisma.alertRule.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        _count: { select: { logs: true } },
      },
    });
    respond(res, 200, rules);
  } catch (err) {
    console.error('[GET /api/rules]', err);
    respond(res, 500, undefined, {
      code: 'INTERNAL_ERROR',
      message: 'Gagal mengambil daftar aturan.',
    });
  }
});

// ── GET /api/rules/:id — get single rule ──────────────────

router.get('/:id', async (req: Request, res: Response) => {
  try {
    const rule = await prisma.alertRule.findUnique({
      where: { id: req.params.id },
      include: {
        _count: { select: { logs: true } },
      },
    });
    if (!rule) {
      return respond(res, 404, undefined, {
        code: 'NOT_FOUND',
        message: 'Aturan tidak ditemukan.',
      });
    }
    respond(res, 200, rule);
  } catch (err) {
    console.error('[GET /api/rules/:id]', err);
    respond(res, 500, undefined, {
      code: 'INTERNAL_ERROR',
      message: 'Gagal mengambil aturan.',
    });
  }
});

// ── POST /api/rules — create alert rule ───────────────────

router.post('/', async (req: Request, res: Response) => {
  try {
    const {
      name,
      assetClass,
      symbol,
      alertType,
      config,
      cooldownMin,
      enabled,
    } = req.body;

    // Basic validation
    if (!name || !assetClass || !alertType || config == null) {
      return respond(res, 400, undefined, {
        code: 'VALIDATION_ERROR',
        message: 'name, assetClass, alertType, dan config wajib diisi.',
      });
    }

    const validClasses = ['IDX', 'CRYPTO', 'FOREX', 'NEWS'];
    if (!validClasses.includes(assetClass)) {
      return respond(res, 400, undefined, {
        code: 'VALIDATION_ERROR',
        message: `assetClass harus salah satu dari: ${validClasses.join(', ')}.`,
      });
    }

    const validTypes = [
      'price_threshold',
      'percentage_change',
      'volume_spike',
      'news_keyword',
    ];
    if (!validTypes.includes(alertType)) {
      return respond(res, 400, undefined, {
        code: 'VALIDATION_ERROR',
        message: `alertType harus salah satu dari: ${validTypes.join(', ')}.`,
      });
    }

    // Validate config is valid JSON
    const configStr =
      typeof config === 'string' ? config : JSON.stringify(config);
    try {
      JSON.parse(configStr);
    } catch {
      return respond(res, 400, undefined, {
        code: 'VALIDATION_ERROR',
        message: 'config harus JSON yang valid.',
      });
    }

    const rule = await prisma.alertRule.create({
      data: {
        name,
        assetClass,
        symbol: symbol ?? null,
        alertType,
        config: configStr,
        cooldownMin: cooldownMin ?? 15,
        enabled: enabled ?? true,
      },
    });

    respond(res, 201, rule);
  } catch (err) {
    console.error('[POST /api/rules]', err);
    respond(res, 500, undefined, {
      code: 'INTERNAL_ERROR',
      message: 'Gagal membuat aturan.',
    });
  }
});

// ── PUT /api/rules/:id — update alert rule ────────────────

router.put('/:id', async (req: Request, res: Response) => {
  try {
    const existing = await prisma.alertRule.findUnique({
      where: { id: req.params.id },
    });
    if (!existing) {
      return respond(res, 404, undefined, {
        code: 'NOT_FOUND',
        message: 'Aturan tidak ditemukan.',
      });
    }

    const {
      name,
      assetClass,
      symbol,
      alertType,
      config,
      cooldownMin,
      enabled,
    } = req.body;

    const data: Record<string, unknown> = {};
    if (name !== undefined) data.name = name;
    if (assetClass !== undefined) data.assetClass = assetClass;
    if (symbol !== undefined) data.symbol = symbol;
    if (alertType !== undefined) data.alertType = alertType;
    if (cooldownMin !== undefined) data.cooldownMin = cooldownMin;
    if (enabled !== undefined) data.enabled = enabled;

    if (config !== undefined) {
      const configStr =
        typeof config === 'string' ? config : JSON.stringify(config);
      try {
        JSON.parse(configStr);
      } catch {
        return respond(res, 400, undefined, {
          code: 'VALIDATION_ERROR',
          message: 'config harus JSON yang valid.',
        });
      }
      data.config = configStr;
    }

    const rule = await prisma.alertRule.update({
      where: { id: req.params.id },
      data,
    });

    respond(res, 200, rule);
  } catch (err) {
    console.error('[PUT /api/rules/:id]', err);
    respond(res, 500, undefined, {
      code: 'INTERNAL_ERROR',
      message: 'Gagal memperbarui aturan.',
    });
  }
});

// ── PATCH /api/rules/:id/toggle — enable/disable rule ─────

router.patch('/:id/toggle', async (req: Request, res: Response) => {
  try {
    const existing = await prisma.alertRule.findUnique({
      where: { id: req.params.id },
    });
    if (!existing) {
      return respond(res, 404, undefined, {
        code: 'NOT_FOUND',
        message: 'Aturan tidak ditemukan.',
      });
    }

    // Toggle: if body has explicit enabled, use it; otherwise flip
    const newEnabled =
      req.body.enabled !== undefined ? !!req.body.enabled : !existing.enabled;

    const rule = await prisma.alertRule.update({
      where: { id: req.params.id },
      data: { enabled: newEnabled },
    });

    respond(res, 200, rule);
  } catch (err) {
    console.error('[PATCH /api/rules/:id/toggle]', err);
    respond(res, 500, undefined, {
      code: 'INTERNAL_ERROR',
      message: 'Gagal mengubah status aturan.',
    });
  }
});

// ── DELETE /api/rules/:id — delete alert rule ─────────────

router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const existing = await prisma.alertRule.findUnique({
      where: { id: req.params.id },
    });
    if (!existing) {
      return respond(res, 404, undefined, {
        code: 'NOT_FOUND',
        message: 'Aturan tidak ditemukan.',
      });
    }

    // Delete associated logs first (SQLite FK constraints)
    await prisma.alertLog.deleteMany({ where: { ruleId: req.params.id } });
    await prisma.alertRule.delete({ where: { id: req.params.id } });

    respond(res, 200, { message: 'Aturan berhasil dihapus.' });
  } catch (err) {
    console.error('[DELETE /api/rules/:id]', err);
    respond(res, 500, undefined, {
      code: 'INTERNAL_ERROR',
      message: 'Gagal menghapus aturan.',
    });
  }
});

// ── GET /api/rules/:id/logs — logs for a specific rule ────

router.get('/:id/logs', async (req: Request, res: Response) => {
  try {
    const page = parseInt(req.query.page as string) || 1;
    const limit = Math.min(parseInt(req.query.limit as string) || 20, 100);
    const skip = (page - 1) * limit;

    const [logs, total] = await Promise.all([
      prisma.alertLog.findMany({
        where: { ruleId: req.params.id },
        orderBy: { triggeredAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.alertLog.count({ where: { ruleId: req.params.id } }),
    ]);

    respond(res, 200, { logs, total, page, limit });
  } catch (err) {
    console.error('[GET /api/rules/:id/logs]', err);
    respond(res, 500, undefined, {
      code: 'INTERNAL_ERROR',
      message: 'Gagal mengambil log aturan.',
    });
  }
});

export default router;
