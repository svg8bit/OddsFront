import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { fetchPriceHistory, parsePriceHistory, priceHistoryUrl } from "./polymarket-price-history.ts";

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
const point = (timestamp: unknown, price: unknown) => ({ timestamp, price, resolution_seconds: 3600 });

describe("Polymarket price history (Data API v2)", () => {
  it("asks the Data API for one token and one window", () => {
    assert.equal(priceHistoryUrl("123", { interval: "max" }, 86_400), "https://data-api.polymarket.com/v2/prices-history?token_id=123&interval=max&bucket_seconds=86400");
    assert.equal(priceHistoryUrl("123", { start: 100, end: 200 }, 60), "https://data-api.polymarket.com/v2/prices-history?token_id=123&start=100&end=200&bucket_seconds=60");
  });

  it("reads points oldest first, one per moment, and skips broken rows", () => {
    const data = [point(20, 0.3), point(10, 0), point(20, 0.4), point(30, 1), point(40, 1.2), point(0, 0.5), point("50", 0.5), point(60, null), null];
    assert.deepEqual(parsePriceHistory({ data, pagination: { next_cursor: null } }), [{ t: 10, p: 0 }, { t: 20, p: 0.4 }, { t: 30, p: 1 }]);
    assert.deepEqual(parsePriceHistory({ data: [] }), []);
  });

  it("does not take another reply for an empty history", () => {
    assert.equal(parsePriceHistory({ error: "CLOB price history has been retired" }), null);
    assert.equal(parsePriceHistory({ history: [{ t: 1, p: 0.5 }] }), null);
    assert.equal(parsePriceHistory(null), null);
  });

  it("throws on a refusal, keeps the caller's fetch options", async () => {
    let seen: RequestInit | undefined;
    globalThis.fetch = async (_url, init) => { seen = init; return Response.json({ data: [point(10, 0.2)] }); };
    assert.deepEqual(await fetchPriceHistory("123", { interval: "1w" }, 3_600, { cache: "no-store" }), [{ t: 10, p: 0.2 }]);
    assert.equal(seen?.cache, "no-store");
    globalThis.fetch = async () => Response.json({ error: "gone" }, { status: 410 });
    await assert.rejects(fetchPriceHistory("123", { interval: "1w" }, 3_600), /410/);
  });
});
