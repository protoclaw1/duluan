import fetch from 'node-fetch';
import { DataPoint, DataSourcePlugin } from './types';

// Crypto plugin using CoinGecko free API
// No API key required for free tier (10-30 calls/min)

const CRYPTO_IDS = [
  'bitcoin', 'ethereum', 'solana', 'cardano', 'ripple',
  'polkadot', 'dogecoin', 'avalanche-2', 'chainlink', 'polygon-ecosystem-token',
];

interface CoinGeckoPrice {
  usd: number;
  usd_24h_vol?: number;
  usd_24h_change?: number;
}

interface CoinGeckoResponse {
  [id: string]: CoinGeckoPrice;
}

export class CryptoPlugin implements DataSourcePlugin {
  readonly name = 'CRYPTO';
  readonly assetClass = 'CRYPTO';
  readonly pollIntervalMs = 45_000; // 45s to stay under rate limit

  async fetch(): Promise<DataPoint[]> {
    try {
      const ids = CRYPTO_IDS.join(',');
      const url = `https://api.coingecko.com/api/v3/simple/price?ids=${ids}&vs_currencies=usd&include_24hr_vol=true&include_24hr_change=true`;
      const resp = await fetch(url, {
        headers: { 'Accept': 'application/json' },
      });

      if (!resp.ok) {
        throw new Error(`CoinGecko returned ${resp.status}`);
      }

      const json = (await resp.json()) as CoinGeckoResponse;
      return this.normalize(json);
    } catch (err) {
      console.error('[CryptoPlugin] fetch error:', err);
      return [];
    }
  }

  normalize(raw: unknown): DataPoint[] {
    if (!raw || typeof raw !== 'object') return [];

    const data = raw as CoinGeckoResponse;
    return Object.entries(data)
      .filter(([, price]) => price.usd != null)
      .map(([id, price]) => ({
        symbol: id.replace(/-/g, '_').toUpperCase(),
        assetClass: 'CRYPTO' as const,
        price: price.usd,
        volume: price.usd_24h_vol,
        changePercent: price.usd_24h_change,
        timestamp: new Date(),
      }));
  }
}
