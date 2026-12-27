import { consumeNeonOtp } from "./neon-otp.js";

export type OtpPurpose = "email" | "signup-email";

/**
 * Verifies a code with Neon Auth. Neon consumes the code when it accepts it, so a code can only be
 * used once; a wrong code counts against Neon's own attempt limit. The purpose only tells the
 * caller's two flows apart: both use the same kind of Neon code.
 */
export async function verifyNeonOtp(
  email: string,
  code: string,
  _purpose: OtpPurpose,
  origin?: string,
  clientIp?: string,
): Promise<boolean> {
  return consumeNeonOtp(email, code, origin, clientIp);
}
