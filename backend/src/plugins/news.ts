import fetch from 'node-fetch';
import { DataPoint, DataSourcePlugin } from './types';

// News plugin — polls Indonesian financial news RSS feeds
// Uses public RSS feeds, no API key required

// Blocklist: skip headlines matching these (promotional, non-news)
const BLOCKED_PATTERNS = [
  /iklan/i, /promo/i, /advertorial/i, /disclaimer/i,
];

const RSS_FEEDS = [
  {
    url: 'https://www.cnbcindonesia.com/market/feed',
    source: 'CNBC Indonesia',
  },
  {
    url: 'https://www.cnbcindonesia.com/news/feed',
    source: 'CNBC Indonesia',
  },
];

// Very basic RSS item parser (no XML library — keeps deps minimal)
function parseRSSItems(xml: string): Array<{ title: string; link: string; pubDate?: string }> {
  const items: Array<{ title: string; link: string; pubDate?: string }> = [];
  const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
  let match;

  while ((match = itemRegex.exec(xml)) !== null) {
    const block = match[1];
    const titleMatch = block.match(/<title>(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?<\/title>/i);
    const linkMatch = block.match(/<link>(.*?)<\/link>/i);
    const dateMatch = block.match(/<pubDate>(.*?)<\/pubDate>/i);

    if (titleMatch && linkMatch) {
      const title = titleMatch[1]
        .replace(/<[^>]+>/g, '')
        .trim();

      const blocked = BLOCKED_PATTERNS.some((p) => p.test(title));
      if (!blocked) {
        items.push({
          title,
          link: linkMatch[1].trim(),
          pubDate: dateMatch?.[1],
        });
      }
    }
  }

  return items;
}

interface RSSItem {
  title: string;
  link: string;
  pubDate?: string;
}

export class NewsPlugin implements DataSourcePlugin {
  readonly name = 'NEWS';
  readonly assetClass = 'NEWS';
  readonly pollIntervalMs = 120_000; // 2 min

  // Track seen headlines to avoid re-firing
  private seenHeadlines = new Set<string>();

  async fetch(): Promise<DataPoint[]> {
    const allItems: DataPoint[] = [];

    for (const feed of RSS_FEEDS) {
      try {
        const resp = await fetch(feed.url, {
          headers: { 'User-Agent': 'Duluan/0.1' },
        });

        if (!resp.ok) {
          console.error(`[NewsPlugin] ${feed.url} returned ${resp.status}`);
          continue;
        }

        const xml = await resp.text();
        const items = parseRSSItems(xml);

        for (const item of items) {
          allItems.push({
            symbol: feed.source,
            assetClass: 'NEWS',
            headline: item.title,
            timestamp: item.pubDate ? new Date(item.pubDate) : new Date(),
          });
        }
      } catch (err) {
        console.error(`[NewsPlugin] fetch error for ${feed.url}:`, err);
      }
    }

    return this.normalize(allItems);
  }

  normalize(raw: unknown): DataPoint[] {
    const items = raw as DataPoint[];
    if (!Array.isArray(items)) return [];

    // Deduplicate already-seen headlines
    const filtered = items.filter((item) => {
      const key = item.headline?.slice(0, 80) ?? '';
      if (this.seenHeadlines.has(key)) return false;
      this.seenHeadlines.add(key);
      return true;
    });

    // Keep Set bounded (last 500)
    if (this.seenHeadlines.size > 500) {
      const entries = Array.from(this.seenHeadlines);
      this.seenHeadlines = new Set(entries.slice(-250));
    }

    return filtered;
  }
}
