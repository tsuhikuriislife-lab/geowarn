import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

function healthEndpointPlugin(): Plugin {
  return {
    name: 'geowarn-health-endpoint',
    configureServer(server) {
      server.middlewares.use('/health', (_req, res) => {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            status: 'ok',
            service: 'frontend',
            version: '0.1.0',
            mode: 'dev',
          })
        );
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use('/health', (_req, res) => {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            status: 'ok',
            service: 'frontend',
            version: '0.1.0',
            mode: 'preview',
          })
        );
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), healthEndpointPlugin()],
  server: {
    host: '0.0.0.0',
    port: 3000,
    strictPort: true,
  },
  preview: {
    host: '0.0.0.0',
    port: 3000,
    strictPort: true,
  },
});
