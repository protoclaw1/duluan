import fetch from 'node-fetch';
import { DataPoint, DataSourcePlugin } from './types';

// IDX / BEI (Bursa Efek Indonesia) plugin
// Uses Yahoo Finance API with .JK suffix for Indonesian stocks
// Free, no API key required

const IDX_SYMBOLS = [
  'BBCA', 'BBRI', 'TLKM', 'ASII', 'UNVR',
  'ICBP', 'INDF', 'HMSP', 'GGRM', 'ADRO',
  'ANTM', 'PTBA', 'ITMG', 'PGAS', 'EXCL',
  'ACES', 'SMGR', 'TOWR', 'ISAT', 'CPIN',
];

interface YahooQuote {
  symbol: string;
  regularMarketPrice?: number;
  regularMarketVolume?: number;
  regularMarketChangePercent?: number;
}

export class IDXPlugin implements DataSourcePlugin {
  readonly name = 'IDX';
  readonly assetClass = 'IDX';
  readonly pollIntervalMs = 60_000; // 1 minute

  async fetch(): Promise<DataPoint[]> {
    try {
      const symbols = IDX_SYMBOLS.map((s) => `${s}.JK`).join(',');
      const url = `https://query1.finance.yahoo.com/v7/finance/quote?symbols=${symbols}`;
      const resp = await fetch(url, {
        headers: { 'User-Agent': 'Duluan/0.1' },
      });

      if (!resp.ok) {
        throw new Error(`Yahoo Finance returned ${resp.status}`);
      }

      const json = (await resp.json()) as { quoteResponse?: { result?: YahooQuote[] } };
      const quotes: YahooQuote[] = json?.quoteResponse?.result ?? [];
      return this.normalize(quotes);
    } catch (err) {
      console.error('[IDXPlugin] fetch error:', err);
      return [];
    }
  }

  normalize(raw: unknown): DataPoint[] {
    const quotes = raw as YahooQuote[];
    if (!Array.isArray(quotes)) return [];

    return quotes
      .filter((q) => q.regularMarketPrice != null)
      .map((q) => ({
        symbol: q.symbol.replace('.JK', ''),
        assetClass: 'IDX' as const,
        price: q.regularMarketPrice,
        volume: q.regularMarketVolume,
        changePercent: q.regularMarketChangePercent,
        timestamp: new Date(),
      }));
  }
}
