const STAGING_SUPABASE_URL = "https://ntyxwzjbirqlhopjhnni.supabase.co";
if (Deno.env.get("SUPABASE_URL") !== STAGING_SUPABASE_URL) {
  throw new Error("Staging Supabase environment required");
}


import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { SignedDataVerifier, Environment } from "npm:@apple/app-store-server-library@3.0.0";
import { Buffer } from "node:buffer";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const BUNDLE_ID = "com.benzabullion.app";
const PRODUCTS = new Set([
  "benza_pro_monthly",
  "benza_pro_annual",
  "benza_pro_founder_lifetime",
]);
let cachedRoots: Buffer[] | null = null;

async function appleRoots(): Promise<Buffer[]> {
  if (cachedRoots) return cachedRoots;
  const urls = [
    "https://www.apple.com/appleca/AppleIncRootCertificate.cer",
    "https://www.apple.com/certificateauthority/AppleRootCA-G2.cer",
    "https://www.apple.com/certificateauthority/AppleRootCA-G3.cer",
  ];
  const roots: Buffer[] = [];
  for (const url of urls) {
    const res = await fetch(url);
    if (!res.ok) throw new Error("Could not load Apple root certificate");
    roots.push(Buffer.from(await res.arrayBuffer()));
  }
  cachedRoots = roots;
  return roots;
}

function decodePayload(jws: string): Record<string, unknown> {
  const parts = jws.split(".");
  if (parts.length !== 3) throw new Error("Invalid signed transaction");
  const normalized = parts[1].replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  return JSON.parse(atob(padded));
}

function isoFromMillis(value: unknown): string | null {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  return new Date(n).toISOString();
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" }
    });
  }

  try {
    const auth = req.headers.get("Authorization") || "";
    const token = auth.replace(/^Bearer\s+/i, "");
    if (!token) throw new Error("Missing authentication");

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const authClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: userError } = await authClient.auth.getUser(token);
    if (userError || !userData.user) throw new Error("Invalid authentication");

    const body = await req.json();
    const signedTransaction = String(body?.signedTransaction || "");
    if (!signedTransaction) throw new Error("Missing signed transaction");

    const unverified = decodePayload(signedTransaction);
    const envName = String(unverified.environment || "");
    if (envName !== "Sandbox") throw new Error("Only Sandbox purchases are accepted");
    const environment = Environment.SANDBOX;

    const verifier = new SignedDataVerifier(
      await appleRoots(),
      false,
      environment,
      BUNDLE_ID,
    );
    const tx = await verifier.verifyAndDecodeTransaction(signedTransaction);

    const productId = String(tx.productId || "");
    if (!PRODUCTS.has(productId)) throw new Error("Unknown Benza Bullion product");

    const revoked = Number(tx.revocationDate || 0) > 0;
    const expiresAt = isoFromMillis(tx.expiresDate);
    const expired = expiresAt ? new Date(expiresAt).getTime() <= Date.now() : false;
    const isFounder = productId === "benza_pro_founder_lifetime";
    const active = !revoked && (isFounder || !expired);
    const introductory = Number(tx.offerType || 0) === 1;

    const signedAt = isoFromMillis(tx.signedDate);
    if (!signedAt || !tx.originalTransactionId) throw new Error("Missing signed purchase identifiers");
    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: record, error: applyError } = await admin.rpc("benza_apply_apple_entitlement", {
      p_user_id: userData.user.id,
      p_original_transaction_id: String(tx.originalTransactionId),
      p_product_id: productId,
      p_signed_at: signedAt,
      p_expires_at: isFounder ? null : expiresAt,
      p_status: revoked ? "revoked" : active ? (introductory ? "trial" : "active") : "expired",
      p_environment: "Sandbox",
      p_account_token: tx.appAccountToken ?? null,
    });
    if (applyError) throw applyError;

    return new Response(JSON.stringify({
      ok: true,
      entitlement: record,
      environment: envName || "Sandbox",
      transactionId: tx.transactionId ? String(tx.transactionId) : null,
    }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" }
    });
  } catch (error) {
    const err = error as any;
    console.error("StoreKit entitlement error", JSON.stringify({
      message: error instanceof Error ? error.message : String(error),
      name: err?.name || null,
      status: err?.status ?? err?.verificationStatus ?? null,
      causeMessage: err?.cause?.message || null,
      causeName: err?.cause?.name || null,
      causeCode: err?.cause?.code || null
    }));
    return new Response(JSON.stringify({
      error: error instanceof Error ? error.message : String(error),
      errorName: err?.name || null,
      verificationStatus: err?.status ?? err?.verificationStatus ?? null
    }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" }
    });
  }
});
