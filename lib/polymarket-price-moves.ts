import { unstable_cache } from "next/cache";
import type { ConflictPreviewFeed } from "@/features/global-conflict-map/preview/types";
import { fetchPriceHistory, type PricePoint } from "@/lib/polymarket-price-history";
import { priceMoveMarketEligible, recentPriceMove, PRICE_MOVE_WINDOW_MS } from "@/lib/conflict-price-moves";

const BATCH_LIMIT = 20;
const MAX_MARKETS = 200;
const REQUEST_TIMEOUT_MS = 2_000;

/** Minute prices of a batch of tokens (the Data API reads one token per request); a failed token is left out. */
async function fetchPriceHistories(tokens: string[]): Promise<Record<string, PricePoint[]>> {
  const now = Date.now();
  const window = { start: Math.floor((now - 2 * PRICE_MOVE_WINDOW_MS - 180_000) / 1_000), end: Math.floor(now / 1_000) };
  const results = await Promise.allSettled(tokens.map(async token => [token, await fetchPriceHistory(token, window, 60, { cache: "no-store", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })] as const));
  const histories = results.flatMap(result => result.status === "fulfilled" ? [result.value] : []);
  if (!histories.length) throw (results[0] as PromiseRejectedResult).reason;
  return Object.fromEntries(histories);
}

const getHistories = unstable_cache(fetchPriceHistories, ["oddsfront-recent-price-history-v1"], { revalidate: 60 });

export async function withRecentPriceMoves(feed: ConflictPreviewFeed): Promise<ConflictPreviewFeed> {
  if (feed.dataMode !== "live") return feed;
  const now = Date.now();
  const eligible = feed.events.filter(event => priceMoveMarketEligible(event, now))
    .toSorted((a, b) => b.volume24h - a.volume24h).slice(0, MAX_MARKETS);
  const tokens = [...new Set(eligible.map(event => event.yesTokenId!))].sort();
  const batches: string[][] = [];
  for (let i = 0; i < tokens.length; i += BATCH_LIMIT) batches.push(tokens.slice(i, i + BATCH_LIMIT));
  const results = await Promise.allSettled(batches.map(batch => getHistories(batch)));
  const failed = results.filter(result => result.status === "rejected").length;
  if (failed) console.warn(`Recent price history: ${failed}/${batches.length} batches unavailable`);
  const histories = Object.assign({}, ...results.flatMap(result => result.status === "fulfilled" ? [result.value] : [])) as Record<string, unknown>;
  const eligibleIds = new Set(eligible.map(event => event.id));
  return { ...feed, priceMoveCoverage: { requestedMarkets: tokens.length, returnedMarkets: tokens.filter(token => Array.isArray(histories[token])).length }, events: feed.events.map(event => ({
    ...event,
    recentPriceMove: eligibleIds.has(event.id) ? recentPriceMove(histories[event.yesTokenId!], now) : null,
  })) };
}
