import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
if (new URL(SUPABASE_URL).hostname !== "ntyxwzjbirqlhopjhnni.supabase.co") throw new Error("Staging-only deployment: incorrect backend");
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const symbols: Record<string,string> = {
  gold: "XAU",
  silver: "XAG",
  platinum: "XPT",
  palladium: "XPD",
  copper: "HG",
};

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

async function fetchOne(metal: string) {
  const symbol = symbols[metal];
  const urls = ["https://api.gold-api.com/price/" + symbol,
    "https://benza-market-relay.vercel.app/api/quote?symbol=" + symbol];
  let failure: unknown;
  for (const url of urls) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    try {
      const res = await fetch(url, {cache:"no-store",signal:controller.signal,headers:{Accept:"application/json"}});
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      let price = Number(data.price);
      const timestamp = data.updatedAt || data.timestamp;
      const time = Date.parse(timestamp);
      if (data.symbol !== symbol || !Number.isFinite(price) || price <= 0 || !Number.isFinite(time) || time > Date.now()+60000) throw new Error("Invalid quote");
      if (metal === "copper") price /= 16;
      return {metal,price,sourceUpdatedAt:timestamp};
    } catch(e) { failure=e; }
    finally {clearTimeout(timer);}
  }
  throw failure;
}

async function getDailyBaselines() {
  const { data, error } = await supabase
    .from("market_notification_baselines")
    .select("metal,baseline_price,market_date")
    .order("market_date", { ascending: false });

  if (error) {
    console.error("Daily baseline lookup failed", error);
    return {};
  }

  const baselines: Record<string, number> = {};
  for (const row of data || []) {
    if (!(row.metal in baselines)) {
      const value = Number(row.baseline_price);
      if (Number.isFinite(value) && value > 0) baselines[row.metal] = value;
    }
  }
  return baselines;
}

function calculateDailyChanges(
  prices: Record<string, number>,
  baselines: Record<string, number>,
) {
  const changes: Record<string, number | null> = {};
  for (const metal of Object.keys(symbols)) {
    const price = Number(prices[metal]);
    const baseline = Number(baselines[metal]);
    changes[metal] =
      Number.isFinite(price) && price > 0 && Number.isFinite(baseline) && baseline > 0
        ? ((price - baseline) / baseline) * 100
        : null;
  }
  return changes;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "GET") return json({ success:false, error:"Method not allowed" }, 405);

  const { data: cached } = await supabase
    .from("market_price_cache")
    .select("metal,price,source_updated_at,fetched_at");

  const now = Date.now();
  const cacheMap = new Map((cached || []).map((r:any) => [r.metal, r]));
  const allFresh = Object.keys(symbols).every((m) => {
    const row:any = cacheMap.get(m);
    return row && (now - new Date(row.fetched_at).getTime()) < 30000;
  });

  if (allFresh) {
    const prices: Record<string,number> = {};
    const source_updated_at: Record<string,string|null> = {};
    for (const m of Object.keys(symbols)) {
      const row:any = cacheMap.get(m);
      prices[m] = Number(row.price);
      source_updated_at[m] = row?.source_updated_at ? String(row.source_updated_at) : null;
    }
    const baselines = await getDailyBaselines();
    const day_change_pct = calculateDailyChanges(prices, baselines);
    return json({
      success:true,
      source:"cache",
      prices,
      day_change_pct,
      source_updated_at,
      fetched_at:new Date().toISOString()
    });
  }

  const results = await Promise.allSettled(Object.keys(symbols).map(fetchOne));
  const prices: Record<string,number> = {};
  const source_updated_at: Record<string,string|null> = {};
  const stale: string[] = [];

  for (let i=0; i<results.length; i++) {
    const metal = Object.keys(symbols)[i];
    const result = results[i];

    if (result.status === "fulfilled") {
      prices[metal] = result.value.price;
      source_updated_at[metal] = result.value.sourceUpdatedAt
        ? String(result.value.sourceUpdatedAt)
        : null;
      const { error: cacheWriteError } = await supabase.from("market_price_cache").upsert({
        metal,
        price: result.value.price,
        source_updated_at: result.value.sourceUpdatedAt,
        fetched_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }, { onConflict: "metal" });
      if (cacheWriteError) console.warn("Market cache write failed", metal, cacheWriteError.code);
    } else {
      console.warn("Market provider fetch failed", metal, result.reason instanceof Error ? result.reason.name + ": " + result.reason.message : "Unknown error");
      const row:any = cacheMap.get(metal);
      if (row?.price) {
        prices[metal] = Number(row.price);
        source_updated_at[metal] = row.source_updated_at
          ? String(row.source_updated_at)
          : null;
        stale.push(metal);
      }
    }
  }

  if (Object.keys(prices).length === 0) {
    return json({ success:false, error:"No market prices available" }, 503);
  }

  const baselines = await getDailyBaselines();
  const day_change_pct = calculateDailyChanges(prices, baselines);

  return json({
    success:true,
    source: stale.length ? "mixed" : "live",
    stale_metals: stale,
    prices,
    day_change_pct,
    source_updated_at,
    fetched_at:new Date().toISOString(),
  });
});
