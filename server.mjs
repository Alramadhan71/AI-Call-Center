import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "./server/app.mjs";

const root = path.dirname(fileURLToPath(import.meta.url));
const envFile = path.join(root, ".env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

const dataDir = process.env.CUSTOMERS_FILE ? path.dirname(path.resolve(process.env.CUSTOMERS_FILE)) : path.join(root, "data");
const app = createApp({ dataDir, distDir: path.join(root, "dist"), env: process.env });

if (process.argv.includes("--reset-admin")) {
  // Restart the running server afterwards so that it reads the new password.
  app.auth.resetAdmin();
  process.exit(0);
}

const port = Number(process.env.API_PORT || 8787);
app.server.listen(port, () => console.log(`Ajib is running on http://localhost:${port}`));
