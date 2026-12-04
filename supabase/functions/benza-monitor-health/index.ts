const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers });
const encode = new TextEncoder();

async function authorized(candidate: string | null, token: string | undefined) {
  if (!candidate || !token || token.length < 32 || candidate.length > 256) return false;
  const [left, right] = await Promise.all(
    [candidate, token].map(value => crypto.subtle.digest("SHA-256", encode.encode(value))),
  );
  const actual = new Uint8Array(left);
  const expected = new Uint8Array(right);
  let difference = 0;
  for (let index = 0; index < expected.length; index++) {
    difference |= actual[index] ^ expected[index];
  }
  return difference === 0;
}

Deno.serve(async (request) => {
  if (request.method !== "GET") return reply({ error: "method_not_allowed" }, 405);
  if (!await authorized(request.headers.get("X-Benza-Monitor-Token"), Deno.env.get("BENZA_MONITOR_HTTP_TOKEN"))) {
    return reply({ error: "unauthorized" }, 401);
  }

  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return reply({ error: "health_unavailable" }, 503);
  try {
    const response = await fetch(new URL("/rest/v1/rpc/benza_monitor_status", url), {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: "{}",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return reply({ error: "health_unavailable" }, 503);
    const status = await response.json();
    if (typeof status?.notification_worker_healthy !== "boolean" ||
        typeof status?.portfolio_snapshots_recent !== "boolean") {
      return reply({ error: "health_unavailable" }, 503);
    }
    return reply({
      notification_worker_healthy: status.notification_worker_healthy,
      portfolio_snapshots_recent: status.portfolio_snapshots_recent,
    });
  } catch {
    return reply({ error: "health_unavailable" }, 503);
  }
});
