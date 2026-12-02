// Staging diagnostic only. Delivery and device registration are disabled.
const staging = "https://ntyxwzjbirqlhopjhnni.supabase.co";
if (Deno.env.get("SUPABASE_URL") !== staging) throw new Error("Staging Supabase environment required");

const metals = ["gold", "silver", "platinum", "palladium", "copper"];
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "OPTIONS, POST",
};

Deno.serve(async (request) => {
  const reply = (body: unknown, status: number) => Response.json(body, { status, headers });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (request.method !== "POST" || !key || request.headers.get("Authorization") !== `Bearer ${key}`) {
    return reply({ success: false, error: "Push delivery and device registration are disabled in staging" }, 403);
  }
  try {
    const response = await fetch(`${staging}/functions/v1/benza-market-prices`, {
      signal: AbortSignal.timeout(10_000),
      headers: { apikey: key, Authorization: `Bearer ${key}` },
    });
    const data = await response.json();
    const complete = response.ok && data.success !== false &&
      metals.every((metal) => Number.isFinite(data.prices?.[metal]) && data.prices[metal] > 0);
    return reply({ success: complete, delivery: "disabled" }, complete ? 200 : 502);
  } catch {
    return reply({ success: false, delivery: "disabled" }, 502);
  }
});
