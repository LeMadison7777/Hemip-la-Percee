import { PrismaAdapter } from "@auth/prisma-adapter";
import Credentials from "@auth/express/providers/credentials";
import Google from "@auth/express/providers/google";
import { CredentialsSignin, type ExpressAuthConfig } from "@auth/express";
import { prisma } from "../prisma.js";
import { verifyPassword } from "./password.js";
import { allowAuthRequest } from "./rate-limit.js";
import { resolveAuthSecret } from "./secret.js";
import { isOtpFormat, normalizeEmail } from "./otp-core.js";
import { verifyNeonOtp } from "./neon-otp-verify.js";
import { canHaveSession, PENDING_APPROVAL_CODE, REGISTRATION_SUBMITTED_CODE, studentNeedsApproval } from "./registration-policy.js";

const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
const AUTH_SECRET = resolveAuthSecret();
const providers: NonNullable<ExpressAuthConfig["providers"]> = [];

// Refus "propres": la personne a prouve son identite (mot de passe ou code correct) mais son compte
// n'est pas encore valide. Le code est lu par la page de connexion pour afficher un message clair.
// (Il n'est renvoye qu'apres une preuve d'identite, donc il ne permet pas de deviner quelles adresses existent.)
class PendingApprovalError extends CredentialsSignin { code = PENDING_APPROVAL_CODE; }
class RegistrationSubmittedError extends CredentialsSignin { code = REGISTRATION_SUBMITTED_CODE; }

if (process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim()) {
  providers.push(Google({
    clientId: process.env.GOOGLE_CLIENT_ID.trim(),
    clientSecret: process.env.GOOGLE_CLIENT_SECRET.trim(),
    allowDangerousEmailAccountLinking: true,
  }));
}

function requestContext(request: Request): { origin: string | undefined; ip: string } {
  const forwardedIp = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = forwardedIp || request.headers.get("x-real-ip") || "unknown";
  const origin = request.headers.get("origin")
    || (request.headers.get("x-forwarded-host") || request.headers.get("host")
      ? "https://" + (request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() || request.headers.get("host"))
      : undefined);
  return { origin, ip };
}

providers.push(Credentials({
  id: "hemip-password",
  name: "HEMIP email and password",
  credentials: {
    email: { label: "E-mail", type: "email" },
    password: { label: "Mot de passe", type: "password" },
  },
  async authorize(credentials, request) {
    const email = normalizeEmail(credentials?.email);
    const password = typeof credentials?.password === "string" ? credentials.password : "";
    if (!email || !password || password.length > 256 || AUTH_SECRET.length < 32) return null;

    try {
      const forwardedIp = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
      const ipAddress = forwardedIp || request.headers.get("x-real-ip") || "unknown";
      if (!await allowAuthRequest(email, ipAddress)) return null;

      const user = await prisma.user.findUnique({ where: { email } });
      const eligible = Boolean(user?.isActive && ["ACTIVE", "PENDING_APPROVAL"].includes(user.registrationStatus));
      if (!eligible || !await verifyPassword(password, user?.passwordHash)) return null;
      if (!canHaveSession(user)) throw new PendingApprovalError();
      return { id: user!.id, email: user!.email, name: user!.name, role: user!.role };
    } catch (error) {
      if (error instanceof CredentialsSignin) throw error;
      console.warn("[HEMIP AUTH] Password sign-in failed.");
      return null;
    }
  },
}));

providers.push(Credentials({
  id: "hemip-otp",
  name: "HEMIP email OTP",
  credentials: {
    email: { label: "E-mail", type: "email" },
    code: { label: "Code OTP", type: "text" },
  },
  async authorize(credentials, request) {
    const email = normalizeEmail(credentials?.email);
    const code = credentials?.code;
    if (!email || !isOtpFormat(code) || AUTH_SECRET.length < 32) return null;

    try {
      const existing = await prisma.user.findUnique({ where: { email } });
      const preEnrolled = await prisma.preEnrolledAccount.findUnique({ where: { email } });
      if (
        (existing && (!existing.isActive || existing.registrationStatus === "PENDING_EMAIL" || existing.registrationStatus === "REJECTED")) ||
        (!existing && !preEnrolled?.isActive)
      ) return null;

      // Neon Auth validates the code; the network call stays outside the database transaction.
      const { origin, ip } = requestContext(request);
      if (!await verifyNeonOtp(email, code, "email", origin, ip)) return null;
      if (existing && !canHaveSession(existing)) throw new PendingApprovalError();

      const now = new Date();
      const user = existing
        ? await prisma.user.update({ where: { id: existing.id }, data: { emailVerified: now } })
        : await prisma.user.create({
            data: {
              email,
              emailVerified: now,
              role: preEnrolled!.role,
              registrationStatus: "ACTIVE",
              isActive: true,
            },
          });
      return { id: user.id, email: user.email, name: user.name, role: user.role };
    } catch (error) {
      if (error instanceof CredentialsSignin) throw error;
      console.warn("[HEMIP AUTH] Email code sign-in failed.");
      return null;
    }
  },
}));

providers.push(Credentials({
  id: "hemip-signup-otp",
  name: "HEMIP account verification",
  credentials: {
    email: { label: "E-mail", type: "email" },
    code: { label: "Code OTP", type: "text" },
  },
  async authorize(credentials, request) {
    const email = normalizeEmail(credentials?.email);
    const code = credentials?.code;
    if (!email || !isOtpFormat(code) || AUTH_SECRET.length < 32) return null;

    try {
      const existing = await prisma.user.findUnique({ where: { email } });
      if (
        !existing || !existing.isActive || existing.registrationStatus !== "PENDING_EMAIL" ||
        !existing.registrationProfile
      ) return null;

      const { origin, ip } = requestContext(request);
      if (!await verifyNeonOtp(email, code, "signup-email", origin, ip)) return null;

      const outcome = await prisma.$transaction(async tx => {
        const now = new Date();
        const pending = await tx.user.findUnique({ where: { id: existing.id } });
        if (!pending || pending.registrationStatus !== "PENDING_EMAIL" || !pending.registrationProfile) return null;

        if (pending.registrationProfile === "STUDENT") {
          const programCode = pending.requestedProgramCode?.trim();
          const level = pending.requestedLevel;
          if (!programCode || !level || ![1, 2, 3].includes(level)) return null;
          const reserved = await tx.preEnrolledAccount.findUnique({ where: { email }, select: { isActive: true, role: true } });
          if (studentNeedsApproval(reserved)) {
            // Etudiant inconnu de HEMIP: e-mail confirme, mais le Super Admin doit valider avant tout acces.
            // La filiere et le niveau demandes restent sur le compte; le dossier etudiant est cree a l'approbation.
            await tx.user.update({
              where: { id: pending.id },
              data: { registrationStatus: "PENDING_APPROVAL", emailVerified: now },
            });
            return { pending: true as const };
          }
          await tx.preEnrolledAccount.deleteMany({ where: { email } });
          const student = await tx.student.create({
            data: {
              userId: pending.id,
              programCode,
              level,
              matricule: null,
              academicYear: null,
            },
          });
          await tx.studentFinancialStatus.create({ data: { studentId: student.id } });
          const user = await tx.user.update({
            where: { id: pending.id },
            data: {
              role: "student",
              registrationStatus: "ACTIVE",
              emailVerified: now,
              requestedProgramCode: null,
              requestedLevel: null,
            },
          });
          return { user: { id: user.id, email: user.email, name: user.name, role: user.role } };
        }

        await tx.user.update({
          where: { id: pending.id },
          data: { role: "visitor", registrationStatus: "PENDING_APPROVAL", emailVerified: now },
        });
        await tx.preEnrolledAccount.deleteMany({ where: { email } });
        return { pending: true as const };
      });
      if (!outcome) return null;
      if ("pending" in outcome) throw new RegistrationSubmittedError();
      return outcome.user;
    } catch (error) {
      if (error instanceof CredentialsSignin) throw error;
      console.warn("[HEMIP AUTH] Account verification failed.");
      return null;
    }
  },
}));

export const authConfig: ExpressAuthConfig = {
  basePath: "/auth",
  secret: AUTH_SECRET,
  trustHost: true,
  adapter: PrismaAdapter(prisma),
  pages: { signIn: "/auth", error: "/auth" },
  session: { strategy: "jwt", maxAge: SESSION_TTL_SECONDS },
  providers,
  callbacks: {
    async signIn({ user, account }) {
      if (account?.provider !== "google") return true;
      const googleUser = user as typeof user & { emailVerified?: Date | null };
      if (!googleUser.email || !googleUser.emailVerified || !googleUser.id) return false;
      const record = await prisma.user.findUnique({
        where: { id: user.id },
        select: { isActive: true, registrationStatus: true },
      });
      return canHaveSession(record);
    },
    async jwt({ token, user }) {
      const nowSeconds = Math.floor(Date.now() / 1000);
      const tokenState = token as typeof token & {
        hemipRole?: string;
        hemipAuthAt?: number;
        hemipRegistrationStatus?: string;
        hemipRegistrationProfile?: string | null;
      };
      if (user) {
        const authUser = user as typeof user & { role?: string };
        tokenState.hemipRole = authUser.role ?? "visitor";
        tokenState.hemipAuthAt = nowSeconds;
      }
      if (!token.sub || !tokenState.hemipAuthAt || !tokenState.hemipRole || AUTH_SECRET.length < 32) return null;

      const userRecord = await prisma.user.findUnique({
        where: { id: token.sub },
        select: { id: true, email: true, role: true, isActive: true, registrationStatus: true, registrationProfile: true },
      });
      if (!userRecord || !canHaveSession(userRecord) || !userRecord.email) return null;
      if (userRecord.role !== tokenState.hemipRole) {
        if (tokenState.hemipRole !== "visitor" || userRecord.registrationStatus !== "ACTIVE") return null;
        tokenState.hemipRole = userRecord.role;
      }
      if (nowSeconds - tokenState.hemipAuthAt >= SESSION_TTL_SECONDS) return null;

      tokenState.hemipRegistrationStatus = userRecord.registrationStatus;
      tokenState.hemipRegistrationProfile = userRecord.registrationProfile;
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        const sessionUser = session.user as typeof session.user & {
          id: string;
          role: string;
          registrationStatus: string;
          registrationProfile: string | null;
        };
        const state = token as typeof token & {
          hemipRole?: string;
          hemipRegistrationStatus?: string;
          hemipRegistrationProfile?: string | null;
        };
        sessionUser.id = String(token.sub ?? "");
        sessionUser.role = String(state.hemipRole ?? "visitor");
        sessionUser.registrationStatus = String(state.hemipRegistrationStatus ?? "ACTIVE");
        sessionUser.registrationProfile = state.hemipRegistrationProfile ?? null;
      }
      return session;
    },
  },
};
