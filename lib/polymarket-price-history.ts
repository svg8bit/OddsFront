/**
 * An outcome token's price history from Polymarket's Data API v2. The CLOB routes it replaces
 * (/prices-history and /batch-prices-history) answer 410 since 2026-12-11.
 * https://docs.polymarket.com/api-reference/markets/get-a-tokens-price-history
 *
 * Points come oldest first: a bucket's start and the first price seen in it, then the latest real tick.
 * An explicit window spans at most 15 days; one token per request. No "@/" imports: Node runs this file directly.
 */
const PRICE_HISTORY_URL = "https://data-api.polymarket.com/v2/prices-history";

export type PricePoint = { t: number; p: number };
/** A preset counted back from now, or `start` (inclusive) to `end` (exclusive) in epoch seconds. */
export type PriceHistoryWindow = { interval: "max" | "1m" | "1w" | "1d" | "6h" | "1h" } | { start: number; end: number };

export function priceHistoryUrl(tokenId: string, window: PriceHistoryWindow, bucketSeconds: number): string {
  const url = new URL(PRICE_HISTORY_URL);
  url.searchParams.set("token_id", tokenId);
  for (const [key, value] of Object.entries(window)) url.searchParams.set(key, String(value));
  url.searchParams.set("bucket_seconds", String(bucketSeconds));
  return url.toString();
}

/** The reply's valid points, oldest first, one per moment; null when the reply is not a price history. */
export function parsePriceHistory(payload: unknown): PricePoint[] | null {
  const rows = payload && typeof payload === "object" ? (payload as { data?: unknown }).data : null;
  if (!Array.isArray(rows)) return null;
  const points = new Map<number, PricePoint>();
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const { timestamp: t, price: p } = row as { timestamp?: unknown; price?: unknown };
    if (typeof t === "number" && typeof p === "number" && Number.isFinite(t) && t > 0 && p >= 0 && p <= 1) points.set(t, { t, p });
  }
  return [...points.values()].sort((left, right) => left.t - right.t);
}

/** Reads one token's history; throws when Polymarket refuses or answers something else. */
export async function fetchPriceHistory(tokenId: string, window: PriceHistoryWindow, bucketSeconds: number, init?: RequestInit): Promise<PricePoint[]> {
  const response = await fetch(priceHistoryUrl(tokenId, window, bucketSeconds), { ...init, headers: { Accept: "application/json" } });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`Price history returned ${response.status}`);
  }
  const points = parsePriceHistory(await response.json());
  if (!points) throw new Error("Invalid price history response");
  return points;
}
