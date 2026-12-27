// Vercel install step: install dependencies, then generate the Prisma client so the
// API function can bundle it. Build-time placeholders only satisfy Prisma schema loading;
// they are never used to connect (real values come from the project's environment variables).
import { execSync } from "node:child_process";

const placeholder = "postgresql://build:build@127.0.0.1:5432/hemip?sslmode=require";
const env = {
  ...process.env,
  NEON_DATABASE_URL: process.env.NEON_DATABASE_URL || placeholder,
  NEON_DIRECT_URL: process.env.NEON_DIRECT_URL || placeholder,
};

execSync("pnpm install --frozen-lockfile", { stdio: "inherit", env: process.env });
execSync("pnpm prisma:generate", { stdio: "inherit", env });
