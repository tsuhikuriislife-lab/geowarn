import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createQvacPsyProvider } from './providers/factory.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const provider = createQvacPsyProvider(config.qvac);
  await provider.initialize();

  const status = await provider.getStatus();
  const app = createApp(provider, config);

  const server = app.listen(config.port, () => {
    console.log(
      `[ai-qvac] listening on port ${config.port} | mode=${status.mode} | model=${status.model_id} | status=${status.status}`,
    );
  });

  const shutdown = async (signal: string): Promise<void> => {
    console.log(`[ai-qvac] received ${signal}, shutting down...`);
    server.close(async () => {
      await provider.shutdown();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
}

main().catch((error) => {
  console.error('[ai-qvac] fatal startup error:', error);
  process.exit(1);
});
