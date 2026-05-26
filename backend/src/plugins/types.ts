export interface DataPoint {
  symbol: string;
  assetClass: 'IDX' | 'CRYPTO' | 'FOREX' | 'NEWS';
  price?: number;
  volume?: number;
  changePercent?: number;
  headline?: string;
  timestamp: Date;
}

export interface DataSourcePlugin {
  readonly name: string;
  readonly assetClass: string;
  readonly pollIntervalMs: number;
  fetch(): Promise<DataPoint[]>;
  normalize(raw: unknown): DataPoint[];
}
