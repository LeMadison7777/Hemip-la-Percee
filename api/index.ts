import { createApp } from "../server/app.js";

// Vercel Function entry point: every /api/* and /auth/* request is rewritten here
// (see vercel.json) and handled by the same Express app used by the Docker server.
export default createApp();
