import "dotenv/config";
import { createServer } from "node:http";
import net from "node:net";
import { createApp } from "../app.js";
import { serveStatic, setupVite } from "./vite.js";

function isPortAvailable(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const server = net.createServer();
    server.listen(port, () => server.close(() => resolve(true)));
    server.on("error", () => resolve(false));
  });
}

async function findAvailablePort(startPort: number): Promise<number> {
  for (let port = startPort; port < startPort + 20; port += 1) {
    if (await isPortAvailable(port)) return port;
  }
  throw new Error(`No available port found starting from ${startPort}`);
}

async function startServer(): Promise<void> {
  const app = createApp();
  const server = createServer(app);

  if (process.env.NODE_ENV === "production") {
    serveStatic(app);
  } else {
    await setupVite(app, server);
  }

  const preferredPort = Number.parseInt(process.env.PORT ?? "3000", 10);
  const port = await findAvailablePort(preferredPort);
  if (port !== preferredPort) {
    console.warn(`Port ${preferredPort} is busy; using port ${port} instead.`);
  }

  server.listen(port, () => {
    console.log(`HEMIP server listening on http://localhost:${port}`);
  });
}

startServer().catch(error => {
  console.error("HEMIP server failed to start:", error);
  process.exitCode = 1;
});
