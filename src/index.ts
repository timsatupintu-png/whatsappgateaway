import { env, getMissingRequiredEnvKeys } from './config/env.js';
import { createGatewayApp } from './app.js';

async function bootstrap(): Promise<void> {
  const runtime = createGatewayApp(env);
  const missingKeys = getMissingRequiredEnvKeys(env);

  if (missingKeys.length > 0) {
    runtime.logger.warn(
      { missingKeys },
      'Sebagian variabel .env belum diisi. Endpoint terautentikasi atau integrasi terkait akan mengembalikan 503 sampai lengkap.'
    );
  }

  const server = runtime.app.listen(env.port, '0.0.0.0', () => {
    runtime.logger.info(
      {
        port: env.port,
        nodeEnv: env.nodeEnv,
        geminiModel: env.geminiModel,
        cronEnabled: env.outboundCronEnabled,
        batchSize: env.outboundBatchSize,
      },
      'WA Gateway API server aktif.'
    );
  });

  await runtime.startBackgroundServices();

  let closing = false;
  const handleSignal = async (signal: string) => {
    if (closing) return;
    closing = true;
    runtime.logger.info({ signal }, 'Menerima sinyal berhenti.');
    await runtime.shutdown();
    server.close(() => {
      runtime.logger.info('HTTP server ditutup dengan aman.');
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on('SIGINT', () => void handleSignal('SIGINT'));
  process.on('SIGTERM', () => void handleSignal('SIGTERM'));
}

void bootstrap();
