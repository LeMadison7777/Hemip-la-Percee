/**
 * One-time codes delivered and checked by Neon Auth (managed Better Auth, Email OTP plugin).
 * HEMIP keeps its own eligibility rules, rate limits and Auth.js session; Neon only
 * sends the e-mail and tells us whether the code is valid. No code is generated or stored by HEMIP.
 */

const REQUEST_TIMEOUT_MS = 10_000;

/**
 * Neon's `email-verification` and "check" endpoints only work for accounts that already exist in
 * Neon Auth (they answer USER_NOT_FOUND for a valid code otherwise). HEMIP users are not in Neon
 * yet, so every code is a `sign-in` code: with sign-up enabled Neon creates the account when the
 * code is consumed.
 */
export type NeonOtpType = "sign-in";

type NeonResponse = { ok: boolean; status: number; data: unknown };

/** Neon Auth base URL (https only, no trailing slash), or null when not configured. */
export function neonAuthBaseUrl(): string | null {
  const raw = process.env.NEON_AUTH_BASE_URL?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") return null;
    return url.toString().replace(/\/+$/, "");
  } catch {
    return null;
  }
}

export function neonOtpConfigured(): boolean {
  return neonAuthBaseUrl() !== null;
}

async function postToNeonAuth(path: string, body: Record<string, string>, origin?: string, clientIp?: string): Promise<NeonResponse> {
  const base = neonAuthBaseUrl();
  if (!base) return { ok: false, status: 0, data: null };
  try {
    const response = await fetch(base + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        ...(origin ? { Origin: origin } : {}),
        // Keep Neon's own per-IP limits meaningful: the caller is a shared serverless address.
        ...(clientIp && clientIp !== "unknown" ? { "X-Forwarded-For": clientIp } : {}),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    let data: unknown = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    return { ok: response.ok, status: response.status, data };
  } catch {
    return { ok: false, status: 0, data: null };
  }
}

function explicitlyRejected(data: unknown): boolean {
  return typeof data === "object" && data !== null && (data as { success?: unknown }).success === false;
}

/** Asks Neon Auth to e-mail a fresh code. Resolves true only when Neon accepted the request. */
export async function sendNeonOtp(email: string, origin?: string, clientIp?: string): Promise<boolean> {
  const result = await postToNeonAuth("/email-otp/send-verification-otp", { email, type: "sign-in" satisfies NeonOtpType }, origin, clientIp);
  return result.ok && !explicitlyRejected(result.data);
}

function hasSessionPayload(data: unknown): boolean {
  if (typeof data !== "object" || data === null) return false;
  const body = data as { token?: unknown; user?: unknown };
  return typeof body.token === "string" || (typeof body.user === "object" && body.user !== null);
}

/**
 * Verifies `otp` for `email` and consumes it (Neon deletes the code on success, so it is single-use).
 * The Neon session that comes back is ignored: HEMIP keeps its own Auth.js session. Never throws.
 */
export async function consumeNeonOtp(email: string, otp: string, origin?: string, clientIp?: string): Promise<boolean> {
  const result = await postToNeonAuth("/sign-in/email-otp", { email, otp }, origin, clientIp);
  return result.ok && !explicitlyRejected(result.data) && hasSessionPayload(result.data);
}
