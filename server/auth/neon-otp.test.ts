import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { consumeNeonOtp, neonAuthBaseUrl, neonOtpConfigured, sendNeonOtp } from "./neon-otp.js";
import { verifyNeonOtp } from "./neon-otp-verify.js";

const BASE = "https://ep-test.neonauth.example.neon.tech/neondb/auth";
const fetchMock = vi.fn();

function reply(status: number, body: unknown) {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
}

const SESSION = { token: "neon-session-token", user: { id: "u1", email: "a@hemip.cg" } };

beforeEach(() => {
  vi.stubEnv("NEON_AUTH_BASE_URL", BASE + "/");
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Neon Auth configuration", () => {
  it("trims the trailing slash and requires https", () => {
    expect(neonAuthBaseUrl()).toBe(BASE);
    expect(neonOtpConfigured()).toBe(true);
    vi.stubEnv("NEON_AUTH_BASE_URL", "http://insecure.example/auth");
    expect(neonAuthBaseUrl()).toBeNull();
    vi.stubEnv("NEON_AUTH_BASE_URL", "not a url");
    expect(neonOtpConfigured()).toBe(false);
    vi.stubEnv("NEON_AUTH_BASE_URL", "");
    expect(neonOtpConfigured()).toBe(false);
  });
});

describe("sendNeonOtp", () => {
  it("asks Neon Auth for a sign-in code and forwards origin and client IP", async () => {
    fetchMock.mockReturnValueOnce(reply(200, { success: true }));
    await expect(sendNeonOtp("a@hemip.cg", "https://hemip.example", "203.0.113.7")).resolves.toBe(true);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(BASE + "/email-otp/send-verification-otp");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ email: "a@hemip.cg", type: "sign-in" });
    expect(init.headers.Origin).toBe("https://hemip.example");
    expect(init.headers["X-Forwarded-For"]).toBe("203.0.113.7");
  });

  it("does not send an unknown client IP", async () => {
    fetchMock.mockReturnValueOnce(reply(200, {}));
    await sendNeonOtp("a@hemip.cg", undefined, "unknown");
    const init = fetchMock.mock.calls[0]![1];
    expect(init.headers["X-Forwarded-For"]).toBeUndefined();
    expect(init.headers.Origin).toBeUndefined();
  });

  it("reports failure on HTTP errors, explicit rejection, network errors and missing config", async () => {
    fetchMock.mockReturnValueOnce(reply(500, { message: "boom" }));
    await expect(sendNeonOtp("a@hemip.cg")).resolves.toBe(false);
    fetchMock.mockReturnValueOnce(reply(200, { success: false }));
    await expect(sendNeonOtp("a@hemip.cg")).resolves.toBe(false);
    fetchMock.mockRejectedValueOnce(new Error("network down"));
    await expect(sendNeonOtp("a@hemip.cg")).resolves.toBe(false);
    vi.stubEnv("NEON_AUTH_BASE_URL", "");
    fetchMock.mockClear();
    await expect(sendNeonOtp("a@hemip.cg")).resolves.toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("consumeNeonOtp", () => {
  it("accepts a valid code even when the account does not exist in Neon yet (Neon creates it)", async () => {
    fetchMock.mockReturnValueOnce(reply(200, SESSION));
    await expect(consumeNeonOtp("a@hemip.cg", "123456", "https://hemip.example", "203.0.113.7")).resolves.toBe(true);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(BASE + "/sign-in/email-otp");
    expect(JSON.parse(init.body)).toEqual({ email: "a@hemip.cg", otp: "123456" });
  });

  it("rejects a wrong or expired code", async () => {
    fetchMock.mockReturnValueOnce(reply(400, { code: "INVALID_OTP", message: "Invalid OTP" }));
    await expect(consumeNeonOtp("a@hemip.cg", "000000")).resolves.toBe(false);
    fetchMock.mockReturnValueOnce(reply(403, { code: "TOO_MANY_ATTEMPTS" }));
    await expect(consumeNeonOtp("a@hemip.cg", "000000")).resolves.toBe(false);
  });

  it("does not treat an empty or explicitly rejected 200 answer as a success", async () => {
    fetchMock.mockReturnValueOnce(reply(200, {}));
    await expect(consumeNeonOtp("a@hemip.cg", "123456")).resolves.toBe(false);
    fetchMock.mockReturnValueOnce(reply(200, { success: false, token: "x" }));
    await expect(consumeNeonOtp("a@hemip.cg", "123456")).resolves.toBe(false);
  });

  it("fails closed on network errors and missing configuration", async () => {
    fetchMock.mockRejectedValueOnce(new Error("timeout"));
    await expect(consumeNeonOtp("a@hemip.cg", "123456")).resolves.toBe(false);
    vi.stubEnv("NEON_AUTH_BASE_URL", "");
    fetchMock.mockClear();
    await expect(consumeNeonOtp("a@hemip.cg", "123456")).resolves.toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("verifyNeonOtp", () => {
  it("uses the same Neon code for sign-in and sign-up", async () => {
    fetchMock.mockReturnValueOnce(reply(200, SESSION));
    await expect(verifyNeonOtp("a@hemip.cg", "123456", "email")).resolves.toBe(true);
    fetchMock.mockReturnValueOnce(reply(200, SESSION));
    await expect(verifyNeonOtp("a@hemip.cg", "123456", "signup-email")).resolves.toBe(true);
    expect(fetchMock.mock.calls.map(call => call[0])).toEqual([BASE + "/sign-in/email-otp", BASE + "/sign-in/email-otp"]);
  });

  it("refuses an invalid code", async () => {
    fetchMock.mockReturnValueOnce(reply(400, { code: "INVALID_OTP" }));
    await expect(verifyNeonOtp("a@hemip.cg", "654321", "email")).resolves.toBe(false);
  });
});
