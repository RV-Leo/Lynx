import { HttpAiClient } from "./aiClient.js";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { PostgresConversationStore } from "./db.js";

const config = loadConfig();
const store = new PostgresConversationStore(config.databaseUrl);
const aiClient = new HttpAiClient(config.aiServiceUrl);

const app = buildApp({ config, store, aiClient });

const start = async () => {
  try {
    await app.listen({ port: config.port, host: config.host });
    console.log(`Lynx API escuchando en http://${config.host}:${config.port}`);
  } catch (err) {
    console.error("Error al iniciar Lynx API:", err);
    process.exit(1);
  }
};

process.on("SIGTERM", async () => {
  await app.close();
  await store.close();
  process.exit(0);
});

start();
