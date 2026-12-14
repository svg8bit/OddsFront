import { fetchPriceHistory } from "@/lib/polymarket-price-history";

export const dynamic = "force-dynamic";

const MAX_POINTS = 120;

/** The Yes chance over the market's whole life for the bet sheet's chart (at most 120 points). */
export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get("token") || "";
  if (!/^\d{10,100}$/.test(token)) return Response.json({ error: "Invalid token." }, { status: 400 });
  const history = await fetchPriceHistory(token, { interval: "max" }, 43_200, { next: { revalidate: 900 }, signal: AbortSignal.timeout(6_000) }).catch(() => []);
  const prices = history.map((point) => point.p);
  const step = Math.max(1, Math.ceil(prices.length / MAX_POINTS));
  const points = prices.filter((_, index) => index % step === 0 || index === prices.length - 1);
  return Response.json({ points }, { headers: { "Cache-Control": "public, s-maxage=900, stale-while-revalidate=1800" } });
}
