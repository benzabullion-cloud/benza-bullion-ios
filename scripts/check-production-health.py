"""Read-only production probe for scheduled CI and manual release checks."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import json
import math
import os
import subprocess
import sys
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

PROJECT = "wblibufurkquqgcavzim"
API = f"https://{PROJECT}.supabase.co"
PRIMARY = f"{API}/functions/v1/benza-market-prices"
RELAY = "https://benza-market-relay.vercel.app/api/quote?symbol="
METALS = {"gold": "XAU", "silver": "XAG", "platinum": "XPT", "palladium": "XPD", "copper": "HG"}
MAX_QUOTE_AGE = 20 * 60


def fetch_json(url):
    request = Request(url, headers={"Accept": "application/json", "Cache-Control": "no-cache"})
    with urlopen(request, timeout=12) as response:
        return json.load(response)


def regular_pause(now):
    local = now.astimezone(ZoneInfo("America/Chicago"))
    day = local.weekday()
    return (day == 5 or (day == 4 and local.hour >= 16) or
            (day == 6 and local.hour < 17) or (day < 4 and local.hour == 16))


def freshness_required(now):
    # Allow the provider time to publish after reopening.
    return not regular_pause(now) and not regular_pause(now - timedelta(minutes=15))


def quote_errors(price, stamp, now, check_age):
    errors = []
    try:
        if isinstance(price, bool) or not math.isfinite(float(price)) or float(price) <= 0:
            raise ValueError()
    except (ValueError, TypeError, OverflowError):
        errors.append("missing or invalid price")
    try:
        quoted_at = datetime.fromisoformat(stamp)
        age = (now - quoted_at).total_seconds()
        if age < -60:
            errors.append("provider timestamp in the future")
        elif check_age and age > MAX_QUOTE_AGE:
            errors.append(f"provider quote is {round(age / 60)} minutes old")
    except (ValueError, TypeError, OverflowError):
        errors.append("missing or invalid provider timestamp")
    return errors


def probe_primary(now, check_age):
    data = fetch_json(PRIMARY)
    if data.get("success") is not True:
        return ["market pricing response reported failure"]
    errors = []
    for metal in METALS:
        errors.extend(f"{metal}: {error}" for error in quote_errors(
            data.get("prices", {}).get(metal),
            data.get("source_updated_at", {}).get(metal), now, check_age,
        ))
    if check_age:
        errors.extend(f"{metal}: provider refresh failed" for metal in data.get("stale_metals", []))
    return errors


def probe_relay(symbol, now, check_age):
    data = fetch_json(RELAY + symbol)
    if data.get("symbol") != symbol:
        return ["relay returned a different symbol"]
    return quote_errors(data.get("price"), data.get("updatedAt") or data.get("timestamp"), now, check_age)


def probe_database():
    dsn = os.environ.get("BENZA_MONITOR_DB_DSN")
    if not dsn:
        print("Database worker checks skipped: read-only monitor credential is unset.")
        return []
    from urllib.parse import unquote, urlparse
    parsed = urlparse(dsn)
    if parsed.hostname != f"db.{PROJECT}.supabase.co" and not (
        (parsed.hostname or "").endswith(".pooler.supabase.com")
        and (parsed.username or "").endswith(f".{PROJECT}")
    ):
        return ["database monitor credential is not scoped to production"]
    query = """
      begin read only;
      set local statement_timeout = '8s';
      select coalesce((select status = 'healthy' and consecutive_failures = 0
          and last_success_at > now() - interval '5 minutes'
          from public.system_health where component = 'price_alert_worker'), false),
        coalesce((select max(captured_at) > now() - interval '35 minutes'
          from public.portfolio_snapshots), false);
      rollback;
    """
    result = subprocess.run(
        ["psql", "-XqAt", "-v", "ON_ERROR_STOP=1", "-c", query],
        env={**{name: value for name, value in os.environ.items()
                if name != "BENZA_MONITOR_DB_DSN" and not name.startswith("PG")},
             "PGHOST": parsed.hostname, "PGPORT": str(parsed.port or 5432),
             "PGUSER": unquote(parsed.username or ""), "PGPASSWORD": unquote(parsed.password or ""),
             "PGDATABASE": unquote(parsed.path.lstrip("/")), "PGCONNECT_TIMEOUT": "8",
             "PGSSLMODE": "require"},
        capture_output=True, text=True, timeout=20,
    )
    if result.returncode != 0 or result.stdout.strip() not in {"t|t", "t|f", "f|t", "f|f"}:
        return ["database probe could not read worker status"]
    alerts, snapshots = result.stdout.strip().split("|")
    errors = []
    if alerts == "f":
        errors.append("price-alert worker unhealthy or no success in five minutes")
    if snapshots == "f":
        errors.append("no portfolio snapshot captured in 35 minutes")
    return errors


def main():
    now = datetime.now(timezone.utc)
    check_age = freshness_required(now)
    with ThreadPoolExecutor(max_workers=7) as executor:
        checks = {"primary": executor.submit(probe_primary, now, check_age)}
        checks.update({f"relay {metal}": executor.submit(probe_relay, symbol, now, check_age)
                       for metal, symbol in METALS.items()})
        checks["database"] = executor.submit(probe_database)
        failed = False
        for name, future in checks.items():
            try:
                errors = future.result()
            except Exception as error:
                errors = [f"probe failed ({type(error).__name__})"]
            for error in errors:
                print(f"{name}: {error}", file=sys.stderr)
            failed |= bool(errors)
    if not failed:
        print(f"Primary and all five relay prices valid (provider freshness {'checked' if check_age else 'paused'}).")
    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
