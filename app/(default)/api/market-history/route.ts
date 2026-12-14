import { NextResponse } from "next/server";
import { getConflictPreviewFeed } from "@/lib/polymarket-conflict-preview";
import { fetchPriceHistory, type PricePoint } from "@/lib/polymarket-price-history";

export const dynamic = "force-dynamic";
const MAX_POINTS = 96;

/** The market's whole life in daily points, thinned to 96; empty when unavailable. */
async function fetchHistory(token: string): Promise<PricePoint[]> {
  try {
    const points = await fetchPriceHistory(token, { interval: "max" }, 86_400, { next: { revalidate: 900 }, signal: AbortSignal.timeout(4_000) });
    if (points.length <= MAX_POINTS) return points;
    return Array.from({ length: MAX_POINTS }, (_, index) => points[Math.round(index * (points.length - 1) / (MAX_POINTS - 1))]!);
  } catch {
    return [];
  }
}

export async function GET(request: Request) {
  const ids = [...new Set((new URL(request.url).searchParams.get("eventIds") ?? "").split(",").filter((id) => /^polymarket-\d+$/.test(id)))].slice(0, 4);
  if (!ids.length) return NextResponse.json({ histories: {} }, { status: 400, headers: { "Cache-Control": "no-store" } });
  const feed = await getConflictPreviewFeed();
  const selected = ids.map((id) => feed.events.find((event) => event.id === id)).filter((event) => event?.yesTokenId);
  const histories = Object.fromEntries(await Promise.all(selected.map(async (event) => {
    const points = await fetchHistory(event!.yesTokenId!);
    const last = points.at(-1);
    const current = event!.yesOdds / 100;
    if (last && Math.abs(last.p - current) > .001) points.push({ t: Math.max(last.t + 1, Math.floor(Date.now() / 1000)), p: current });
    return [event!.id, { points }] as const;
  })));
  return NextResponse.json({ updatedAt: new Date().toISOString(), histories }, { headers: { "Cache-Control": "public, max-age=60, s-maxage=900, stale-while-revalidate=3600" } });
}
