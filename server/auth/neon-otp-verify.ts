import { randomUUID } from "node:crypto";
import { prisma } from "../prisma.js";
import { checkNeonOtp, type NeonOtpType } from "./neon-otp.js";
import { hashOtp, hashScope } from "./otp-core.js";
import { resolveAuthSecret } from "./secret.js";

/** How long a code that was already accepted stays blacklisted (Neon codes live a few minutes). */
const USED_CODE_MEMORY_MS = 15 * 60 * 1000;

export type OtpPurpose = "email" | "signup-email";

export function neonTypeForPurpose(purpose: OtpPurpose): NeonOtpType {
  return purpose === "signup-email" ? "email-verification" : "sign-in";
}

/**
 * Verifies a code with Neon Auth and makes it single-use on the HEMIP side.
 * Neon's "check" call validates a code without consuming it, so an accepted code is
 * remembered (as an HMAC, never in clear text) and refused if it is presented again.
 */
export async function verifyNeonOtp(
  email: string,
  code: string,
  purpose: OtpPurpose,
  origin?: string,
  clientIp?: string,
): Promise<boolean> {
  const secret = resolveAuthSecret();
  if (secret.length < 32) return false;

  const scope = hashScope(secret, purpose, email);
  const codeHash = hashOtp(secret, scope, "neon-auth", code);
  const now = new Date();

  const alreadyUsed = await prisma.otpChallenge.findFirst({
    where: { identifierHash: scope, codeHash, consumedAt: { not: null }, expiresAt: { gt: now } },
    select: { id: true },
  });
  if (alreadyUsed) return false;

  if (!await checkNeonOtp(email, code, neonTypeForPurpose(purpose), origin, clientIp)) return false;

  await prisma.otpChallenge.create({
    data: {
      id: randomUUID(),
      identifierHash: scope,
      codeHash,
      expiresAt: new Date(now.getTime() + USED_CODE_MEMORY_MS),
      consumedAt: now,
      attempts: 1,
      requestIpHash: hashScope(secret, "ip", clientIp || "unknown"),
    },
  });
  return true;
}
