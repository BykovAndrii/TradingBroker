// Entry point: migrate the database, make sure reference data exists, start HTTP.

import { createApp } from "./app.js";
import { config } from "./config.js";
import { initDatabase, prisma, tx } from "./db/client.js";
import { migrate } from "./db/migrate.js";
import { failInterruptedJobs } from "./modules/jobs/service.js";
import { ensureReferenceData } from "./seed/demo.js";

const applied = migrate(config.databaseUrl);
if (applied.length) console.log(`Applied migrations: ${applied.join(", ")}`);

await initDatabase();
await tx((db) => ensureReferenceData(db));
await failInterruptedJobs();

const app = createApp();
const server = app.listen(config.port, () => {
  console.log(`Broker Sandbox API on http://localhost:${config.port} (mode: ${config.appMode})`);
  console.log(`Swagger UI: http://localhost:${config.port}/api/docs`);
});

async function shutdown(signal: string) {
  console.log(`${signal} received, shutting down`);
  server.close();
  await prisma.$disconnect();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
