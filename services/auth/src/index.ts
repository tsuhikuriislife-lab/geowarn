import { createApp } from './app.js';
import { RedisTokenStore } from './cache/tokenStore.js';
import { loadConfig } from './config.js';
import { PostgresUserRepository } from './db/userRepository.js';
import { AuthService } from './services/authService.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const userRepo = new PostgresUserRepository(config.databaseUrl);
  const tokenStore = new RedisTokenStore(config.redisUrl);
  const authService = new AuthService(config, userRepo, tokenStore);

  await authService.initialize();

  const app = createApp(config, authService);
  const server = app.listen(config.port, () => {
    console.log(`[geowarn-auth] listening on port ${config.port}`);
  });

  const shutdown = async (signal: string) => {
    console.log(`[geowarn-auth] received ${signal}, shutting down...`);
    server.close(async () => {
      await Promise.allSettled([userRepo.close(), tokenStore.close()]);
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err) => {
  console.error('[geowarn-auth] fatal startup error:', err);
  process.exit(1);
});
