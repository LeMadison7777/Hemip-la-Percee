import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({
  otpChallenge: { findFirst: vi.fn(), create: vi.fn() },
}));
vi.mock("../prisma.js", () => ({ prisma: prismaMock }));

import { checkNeonOtp, neonAuthBaseUrl, neonOtpConfigured, sendNeonOtp } from "./neon-otp.js";
import { neonTypeForPurpose, verifyNeonOtp } from "./neon-otp-verify.js";

const BASE = "https://ep-test.neonauth.example.neon.tech/neondb/auth";
const fetchMock = vi.fn();

function reply(status: number, body: unknown) {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
}

beforeEach(() => {
  vi.stubEnv("NEON_AUTH_BASE_URL", BASE + "/");
  vi.stubEnv("AUTH_SECRET", "0123456789012345678901234567890123456789");
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
  prismaMock.otpChallenge.findFirst.mockReset();
  prismaMock.otpChallenge.create.mockReset();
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
  it("asks Neon Auth to e-mail a sign-in code and forwards origin and client IP", async () => {
    fetchMock.mockReturnValueOnce(reply(200, { success: true }));
    await expect(sendNeonOtp("a@hemip.cg", "sign-in", "https://hemip.example", "203.0.113.7")).resolves.toBe(true);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(BASE + "/email-otp/send-verification-otp");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ email: "a@hemip.cg", type: "sign-in" });
    expect(init.headers.Origin).toBe("https://hemip.example");
    expect(init.headers["X-Forwarded-For"]).toBe("203.0.113.7");
  });

  it("does not send an unknown client IP", async () => {
    fetchMock.mockReturnValueOnce(reply(200, {}));
    await sendNeonOtp("a@hemip.cg", "email-verification", undefined, "unknown");
    const init = fetchMock.mock.calls[0]![1];
    expect(init.headers["X-Forwarded-For"]).toBeUndefined();
    expect(init.headers.Origin).toBeUndefined();
  });

  it("reports failure on HTTP errors, explicit rejection, network errors and missing config", async () => {
    fetchMock.mockReturnValueOnce(reply(500, { message: "boom" }));
    await expect(sendNeonOtp("a@hemip.cg", "sign-in")).resolves.toBe(false);
    fetchMock.mockReturnValueOnce(reply(200, { success: false }));
    await expect(sendNeonOtp("a@hemip.cg", "sign-in")).resolves.toBe(false);
    fetchMock.mockRejectedValueOnce(new Error("network down"));
    await expect(sendNeonOtp("a@hemip.cg", "sign-in")).resolves.toBe(false);
    vi.stubEnv("NEON_AUTH_BASE_URL", "");
    fetchMock.mockClear();
    await expect(sendNeonOtp("a@hemip.cg", "sign-in")).resolves.toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("checkNeonOtp", () => {
  it("accepts a valid code and rejects an invalid one", async () => {
    fetchMock.mockReturnValueOnce(reply(200, { success: true }));
    await expect(checkNeonOtp("a@hemip.cg", "123456", "sign-in")).resolves.toBe(true);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(BASE + "/email-otp/check-verification-otp");
    expect(JSON.parse(init.body)).toEqual({ email: "a@hemip.cg", otp: "123456", type: "sign-in" });

    fetchMock.mockReturnValueOnce(reply(400, { code: "INVALID_OTP", message: "Invalid OTP" }));
    await expect(checkNeonOtp("a@hemip.cg", "000000", "sign-in")).resolves.toBe(false);
    fetchMock.mockReturnValueOnce(reply(200, { success: false }));
    await expect(checkNeonOtp("a@hemip.cg", "000000", "sign-in")).resolves.toBe(false);
    fetchMock.mockRejectedValueOnce(new Error("timeout"));
    await expect(checkNeonOtp("a@hemip.cg", "123456", "sign-in")).resolves.toBe(false);
  });
});

describe("verifyNeonOtp", () => {
  it("maps HEMIP purposes to Neon code types", () => {
    expect(neonTypeForPurpose("email")).toBe("sign-in");
    expect(neonTypeForPurpose("signup-email")).toBe("email-verification");
  });

  it("accepts a valid code once and remembers only a hash of it", async () => {
    prismaMock.otpChallenge.findFirst.mockResolvedValueOnce(null);
    fetchMock.mockReturnValueOnce(reply(200, { success: true }));
    await expect(verifyNeonOtp("a@hemip.cg", "123456", "email", "https://hemip.example", "203.0.113.7")).resolves.toBe(true);
    const data = prismaMock.otpChallenge.create.mock.calls[0]![0].data;
    expect(data.consumedAt).toBeInstanceOf(Date);
    expect(JSON.stringify(data)).not.toContain("123456");
    expect(data.codeHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it("refuses a code that was already accepted, without calling Neon again", async () => {
    prismaMock.otpChallenge.findFirst.mockResolvedValueOnce({ id: "used" });
    await expect(verifyNeonOtp("a@hemip.cg", "123456", "email")).resolves.toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(prismaMock.otpChallenge.create).not.toHaveBeenCalled();
  });

  it("refuses an invalid code and records nothing", async () => {
    prismaMock.otpChallenge.findFirst.mockResolvedValueOnce(null);
    fetchMock.mockReturnValueOnce(reply(400, { code: "INVALID_OTP" }));
    await expect(verifyNeonOtp("a@hemip.cg", "654321", "email")).resolves.toBe(false);
    expect(prismaMock.otpChallenge.create).not.toHaveBeenCalled();
  });

  it("refuses everything when the auth secret is missing", async () => {
    vi.stubEnv("AUTH_SECRET", "");
    await expect(verifyNeonOtp("a@hemip.cg", "123456", "email")).resolves.toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
