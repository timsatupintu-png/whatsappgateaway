import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { createGatewayApp } from './src/app.js';
import { env, getMissingRequiredEnvKeys } from './src/config/env.js';

async function startServer(): Promise<void> {
  const missingKeys = getMissingRequiredEnvKeys(env);
  const hasCoreRuntimeSecrets =
    !missingKeys.includes('GATEWAY_API_KEY') &&
    !missingKeys.includes('SUPABASE_URL') &&
    !missingKeys.includes('SUPABASE_SERVICE_ROLE_KEY');

  const runtime = createGatewayApp(
    {
      ...env,
      port: 3000,
    },
    { enablePreviewCspRelaxation: true }
  );

  if (env.nodeEnv !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    runtime.app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      runtime.app.use(express.static(distDir));
      runtime.app.get('*', (req, res, next) => {
        if (req.path.startsWith('/api/')) {
          next();
          return;
        }
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const server = runtime.app.listen(3000, '0.0.0.0', () => {
    runtime.logger.info(
      { port: 3000, mode: env.nodeEnv, backgroundReady: hasCoreRuntimeSecrets },
      'WA Gateway API + Console preview berjalan di http://localhost:3000'
    );
  });

  if (hasCoreRuntimeSecrets) {
    await runtime.startBackgroundServices();
  }

  const handleSignal = async () => {
    await runtime.shutdown();
    server.close(() => process.exit(0));
  };

  process.on('SIGINT', () => void handleSignal());
  process.on('SIGTERM', () => void handleSignal());
}

void startServer();
