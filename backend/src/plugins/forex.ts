import fetch from 'node-fetch';
import { DataPoint, DataSourcePlugin } from './types';

// Forex plugin using ExchangeRate-API (free tier)
// Requires EXCHANGERATE_API_KEY in .env — falls back to open.er-api.com (free, no key)

const FOREX_PAIRS = [
  { from: 'USD', to: 'IDR' },
  { from: 'USD', to: 'JPY' },
  { from: 'USD', to: 'EUR' },
  { from: 'EUR', to: 'USD' },
  { from: 'AUD', to: 'USD' },
  { from: 'SGD', to: 'IDR' },
  { from: 'JPY', to: 'IDR' },
  { from: 'EUR', to: 'IDR' },
];

interface ExchangeRate {
  base_code: string;
  target_code: string;
  conversion_rate: number;
}

export class ForexPlugin implements DataSourcePlugin {
  readonly name = 'FOREX';
  readonly assetClass = 'FOREX';
  readonly pollIntervalMs = 90_000; // 1.5 min

  async fetch(): Promise<DataPoint[]> {
    const apiKey = process.env.EXCHANGERATE_API_KEY;
    const results: DataPoint[] = [];

    for (const pair of FOREX_PAIRS) {
      try {
        let url: string;
        if (apiKey && apiKey !== '***') {
          url = `https://v6.exchangerate-api.com/v6/${apiKey}/pair/${pair.from}/${pair.to}`;
        } else {
          url = `https://open.er-api.com/v6/latest/${pair.from}`;
        }

        const resp = await fetch(url);
        if (!resp.ok) continue;

        const json = (await resp.json()) as {
          conversion_rate?: number;
          rates?: Record<string, number>;
        };

        let rate: number;
        if (json.conversion_rate) {
          rate = json.conversion_rate;
        } else if (json.rates?.[pair.to]) {
          rate = json.rates[pair.to];
        } else {
          continue;
        }

        results.push({
          symbol: `${pair.from}/${pair.to}`,
          assetClass: 'FOREX',
          price: rate,
          timestamp: new Date(),
        });
      } catch (err) {
        console.error(`[ForexPlugin] fetch error for ${pair.from}/${pair.to}:`, err);
      }
    }

    return results;
  }

  normalize(raw: unknown): DataPoint[] {
    if (Array.isArray(raw)) return raw as DataPoint[];
    return [];
  }
}
