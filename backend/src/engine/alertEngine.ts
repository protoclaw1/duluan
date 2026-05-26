import { PrismaClient } from '@prisma/client';
import { DataPoint } from '../plugins/types';

// --- Evaluator types ---

interface PriceThresholdConfig {
  symbol?: string; // optional; omit to match any symbol in assetClass
  operator: 'above' | 'below';
  value: number;
}

interface PercentageChangeConfig {
  symbol?: string;
  operator: 'above' | 'below';
  value: number; // percentage
}

interface VolumeSpikeConfig {
  symbol?: string;
  multiplier: number; // e.g. 3 = 3x normal volume
}

interface NewsKeywordConfig {
  keywords: string[];
}

type AlertConfig =
  | PriceThresholdConfig
  | PercentageChangeConfig
  | VolumeSpikeConfig
  | NewsKeywordConfig;

// --- Result from evaluation ---

export interface TriggerResult {
  ruleId: string;
  ruleName: string;
  message: string;
  dataSnapshot: DataPoint;
}

// --- Cooldown check ---

async function isOnCooldown(
  prisma: PrismaClient,
  ruleId: string,
  cooldownMin: number,
): Promise<boolean> {
  const cutoff = new Date(Date.now() - cooldownMin * 60 * 1000);
  const recent = await prisma.alertLog.findFirst({
    where: {
      ruleId,
      triggeredAt: { gte: cutoff },
    },
    orderBy: { triggeredAt: 'desc' },
  });
  return recent !== null;
}

// --- Individual evaluators ---

function evaluatePriceThreshold(
  dp: DataPoint,
  config: PriceThresholdConfig,
): boolean {
  if (dp.price == null) return false;
  if (config.symbol && dp.symbol !== config.symbol) return false;

  if (config.operator === 'above') return dp.price > config.value;
  return dp.price < config.value;
}

function evaluatePercentageChange(
  dp: DataPoint,
  config: PercentageChangeConfig,
): boolean {
  if (dp.changePercent == null) return false;
  if (config.symbol && dp.symbol !== config.symbol) return false;

  if (config.operator === 'above') return dp.changePercent > config.value;
  return dp.changePercent < config.value;
}

async function evaluateVolumeSpike(
  prisma: PrismaClient,
  dp: DataPoint,
  config: VolumeSpikeConfig,
): Promise<boolean> {
  if (dp.volume == null) return false;
  if (config.symbol && dp.symbol !== config.symbol) return false;

  const cacheKey = `volume_baseline:${dp.assetClass}:${dp.symbol}`;

  // Load running baseline from DataCache
  const cached = await prisma.dataCache.findUnique({
    where: { cacheKey },
  });

  let baseline: number;
  if (cached) {
    const parsed = JSON.parse(cached.data);
    baseline = parsed.avg;
  } else {
    // First run — store current volume as baseline
    baseline = dp.volume;
  }

  // Update running average (EMA-like: 90% old + 10% new)
  const newAvg = baseline * 0.9 + dp.volume * 0.1;
  await prisma.dataCache.upsert({
    where: { cacheKey },
    update: { data: JSON.stringify({ avg: newAvg }), updatedAt: new Date() },
    create: { cacheKey, data: JSON.stringify({ avg: dp.volume }) },
  });

  // Trigger if current volume > baseline * multiplier
  return dp.volume > baseline * config.multiplier;
}

function evaluateNewsKeyword(
  dp: DataPoint,
  config: NewsKeywordConfig,
): boolean {
  if (!dp.headline) return false;

  const lower = dp.headline.toLowerCase();
  return config.keywords.some((kw) => lower.includes(kw.toLowerCase()));
}

// --- Main evaluation function ---

export async function evaluateRules(
  prisma: PrismaClient,
  dataPoints: DataPoint[],
): Promise<TriggerResult[]> {
  const results: TriggerResult[] = [];

  if (dataPoints.length === 0) return results;

  // Load enabled rules matching the asset classes in this batch
  const assetClasses = Array.from(new Set(dataPoints.map((dp) => dp.assetClass)));
  const rules = await prisma.alertRule.findMany({
    where: {
      enabled: true,
      assetClass: { in: assetClasses },
    },
  });

  if (rules.length === 0) return results;

  for (const rule of rules) {
    // Parse config
    let config: AlertConfig;
    try {
      config = JSON.parse(rule.config);
    } catch {
      console.error(`[AlertEngine] invalid config for rule ${rule.id}`);
      continue;
    }

    // Check cooldown
    const cooldown = await isOnCooldown(prisma, rule.id, rule.cooldownMin);
    if (cooldown) continue;

    // Find matching data points for this rule's assetClass
    const candidates = dataPoints.filter(
      (dp) => dp.assetClass === rule.assetClass,
    );
    if (candidates.length === 0) continue;

    let matched: DataPoint | null = null;

    for (const dp of candidates) {
      let triggered = false;

      switch (rule.alertType) {
        case 'price_threshold':
          triggered = evaluatePriceThreshold(dp, config as PriceThresholdConfig);
          break;
        case 'percentage_change':
          triggered = evaluatePercentageChange(dp, config as PercentageChangeConfig);
          break;
        case 'volume_spike':
          triggered = await evaluateVolumeSpike(prisma, dp, config as VolumeSpikeConfig);
          break;
        case 'news_keyword':
          triggered = evaluateNewsKeyword(dp, config as NewsKeywordConfig);
          break;
        default:
          console.error(`[AlertEngine] unknown alert type: ${rule.alertType}`);
      }

      if (triggered) {
        matched = dp;
        break; // one match per rule per cycle is enough
      }
    }

    if (!matched) continue;

    // Build human-readable message
    let message = `[${rule.name}] `;
    if (rule.alertType === 'price_threshold') {
      const c = config as PriceThresholdConfig;
      const op = c.operator === 'above' ? 'di atas' : 'di bawah';
      message += `${matched.symbol} — Harga Rp ${matched.price?.toLocaleString('id-ID')} (${op} Rp ${c.value.toLocaleString('id-ID')})`;
    } else if (rule.alertType === 'percentage_change') {
      const c = config as PercentageChangeConfig;
      const dir = c.operator === 'above' ? '+' : '';
      message += `${matched.symbol} — ${dir}${matched.changePercent?.toFixed(2)}% (trigger: ${dir}${c.value}%)`;
    } else if (rule.alertType === 'volume_spike') {
      const c = config as VolumeSpikeConfig;
      message += `${matched.symbol} — Volume spike ${matched.volume?.toLocaleString('id-ID')} (${c.multiplier}x normal)`;
    } else if (rule.alertType === 'news_keyword') {
      message += `Berita: "${matched.headline}" — keyword match`;
    }

    results.push({
      ruleId: rule.id,
      ruleName: rule.name,
      message,
      dataSnapshot: matched,
    });
  }

  return results;
}
