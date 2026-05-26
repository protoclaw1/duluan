import { Router, Request, Response } from 'express';
import prisma from '../lib/prisma';

const router = Router();

// GET /api/rules — list all alert rules
router.get('/', async (_req: Request, res: Response) => {
  try {
    const rules = await prisma.alertRule.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        _count: { select: { logs: true } },
      },
    });
    res.json(rules);
  } catch (err) {
    console.error('[GET /api/rules]', err);
    res.status(500).json({ error: 'Gagal mengambil daftar aturan' });
  }
});

// GET /api/rules/:id — get single rule
router.get('/:id', async (req: Request, res: Response) => {
  try {
    const rule = await prisma.alertRule.findUnique({
      where: { id: req.params.id },
      include: {
        _count: { select: { logs: true } },
      },
    });
    if (!rule) {
      return res.status(404).json({ error: 'Aturan tidak ditemukan' });
    }
    res.json(rule);
  } catch (err) {
    console.error('[GET /api/rules/:id]', err);
    res.status(500).json({ error: 'Gagal mengambil aturan' });
  }
});

// POST /api/rules — create alert rule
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
      return res.status(400).json({
        error: 'name, assetClass, alertType, dan config wajib diisi',
      });
    }

    const validClasses = ['IDX', 'CRYPTO', 'FOREX', 'NEWS'];
    if (!validClasses.includes(assetClass)) {
      return res.status(400).json({
        error: `assetClass harus salah satu dari: ${validClasses.join(', ')}`,
      });
    }

    const validTypes = [
      'price_threshold',
      'percentage_change',
      'volume_spike',
      'news_keyword',
    ];
    if (!validTypes.includes(alertType)) {
      return res.status(400).json({
        error: `alertType harus salah satu dari: ${validTypes.join(', ')}`,
      });
    }

    // Validate config is valid JSON
    const configStr = typeof config === 'string' ? config : JSON.stringify(config);
    try {
      JSON.parse(configStr);
    } catch {
      return res.status(400).json({ error: 'config harus JSON yang valid' });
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

    res.status(201).json(rule);
  } catch (err) {
    console.error('[POST /api/rules]', err);
    res.status(500).json({ error: 'Gagal membuat aturan' });
  }
});

// PUT /api/rules/:id — update alert rule
router.put('/:id', async (req: Request, res: Response) => {
  try {
    const existing = await prisma.alertRule.findUnique({
      where: { id: req.params.id },
    });
    if (!existing) {
      return res.status(404).json({ error: 'Aturan tidak ditemukan' });
    }

    const { name, assetClass, symbol, alertType, config, cooldownMin, enabled } =
      req.body;

    const data: Record<string, unknown> = {};
    if (name !== undefined) data.name = name;
    if (assetClass !== undefined) data.assetClass = assetClass;
    if (symbol !== undefined) data.symbol = symbol;
    if (alertType !== undefined) data.alertType = alertType;
    if (cooldownMin !== undefined) data.cooldownMin = cooldownMin;
    if (enabled !== undefined) data.enabled = enabled;

    if (config !== undefined) {
      const configStr = typeof config === 'string' ? config : JSON.stringify(config);
      try { JSON.parse(configStr); } catch {
        return res.status(400).json({ error: 'config harus JSON yang valid' });
      }
      data.config = configStr;
    }

    const rule = await prisma.alertRule.update({
      where: { id: req.params.id },
      data,
    });

    res.json(rule);
  } catch (err) {
    console.error('[PUT /api/rules/:id]', err);
    res.status(500).json({ error: 'Gagal memperbarui aturan' });
  }
});

// DELETE /api/rules/:id — delete alert rule
router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const existing = await prisma.alertRule.findUnique({
      where: { id: req.params.id },
    });
    if (!existing) {
      return res.status(404).json({ error: 'Aturan tidak ditemukan' });
    }

    // Delete associated logs first (SQLite doesn't cascade by default with Prisma)
    await prisma.alertLog.deleteMany({ where: { ruleId: req.params.id } });
    await prisma.alertRule.delete({ where: { id: req.params.id } });

    res.json({ message: 'Aturan berhasil dihapus' });
  } catch (err) {
    console.error('[DELETE /api/rules/:id]', err);
    res.status(500).json({ error: 'Gagal menghapus aturan' });
  }
});

// GET /api/rules/:id/logs — logs for a specific rule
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

    res.json({ data: logs, total, page, limit });
  } catch (err) {
    console.error('[GET /api/rules/:id/logs]', err);
    res.status(500).json({ error: 'Gagal mengambil log' });
  }
});

export default router;
