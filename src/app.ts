import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import pino, { type Logger } from 'pino';
import {
  getMissingRequiredEnvKeys,
  isConfiguredSecret,
  type EnvConfig,
} from './config/env.js';
import { createApiRouter } from './routes/api.js';
import { GeminiReplyService } from './services/gemini.js';
import { OutboundWorker } from './services/outboundWorker.js';
import { SupabaseGatewayService } from './services/supabase.js';
import { WhatsAppGatewayService } from './services/whatsapp.js';

export interface GatewayRuntime {
  app: Express;
  logger: Logger;
  whatsapp: WhatsAppGatewayService;
  supabase: SupabaseGatewayService;
  gemini: GeminiReplyService;
  outboundWorker: OutboundWorker;
  startBackgroundServices: () => Promise<void>;
  shutdown: () => Promise<void>;
}

export function createGatewayApp(
  config: EnvConfig,
  options?: { enablePreviewCspRelaxation?: boolean }
): GatewayRuntime {
  const logger = pino({
    level: config.logLevel,
    redact: {
      paths: [
        'req.headers["x-api-key"]',
        '*.apiKey',
        '*.geminiApiKey',
        '*.supabaseServiceRoleKey',
        '*.gatewayApiKey',
      ],
      remove: true,
    },
  });

  const supabase = new SupabaseGatewayService(config);
  const gemini = new GeminiReplyService(config);
  const whatsapp = new WhatsAppGatewayService(config, supabase, gemini, logger);
  const outboundWorker = new OutboundWorker(
    {
      cronEnabled: config.outboundCronEnabled,
      intervalMs: config.outboundCronIntervalMs,
      batchSize: config.outboundBatchSize,
      minDelayMs: config.outboundMinDelayMs,
      maxDelayMs: config.outboundMaxDelayMs,
      defaultCountryCode: config.waDefaultCountryCode,
    },
    supabase,
    whatsapp,
    logger
  );

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(
    helmet(
      options?.enablePreviewCspRelaxation
        ? { contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }
        : undefined
    )
  );

  // Allowlist CORS ketat — tidak pernah mengembalikan wildcard '*' pada endpoint terautentikasi
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) {
          callback(null, true);
          return;
        }
        if (config.corsAllowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      methods: ['GET', 'POST', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'x-api-key'],
    })
  );

  app.use(express.json({ limit: '256kb' }));

  // Endpoint healthcheck ringan untuk Docker & reverse proxy (tanpa data sensitif)
  app.get('/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'wa-gateway-api',
      timestamp: new Date().toISOString(),
    });
  });

  // Ringkasan kesiapan non-sensitif khusus halaman konsol preview
  app.get('/gateway-readiness', (_req, res) => {
    const wa = whatsapp.getStatus();
    const missingEnv = getMissingRequiredEnvKeys(config);
    res.json({
      service: 'wa-gateway-api',
      whatsappState: wa.state,
      whatsappConnected: wa.connected,
      apiKeyConfigured: isConfiguredSecret(config.gatewayApiKey),
      supabaseConfigured: supabase.isConfigured(),
      geminiConfigured: gemini.isConfigured(),
      geminiModel: gemini.getModel(),
      cronEnabled: config.outboundCronEnabled,
      cronIntervalMs: config.outboundCronIntervalMs,
      batchSize: config.outboundBatchSize,
      minDelayMs: config.outboundMinDelayMs,
      maxDelayMs: config.outboundMaxDelayMs,
      missingEnvKeys: missingEnv,
    });
  });

  // Semua endpoint bisnis WA Gateway dilindungi header x-api-key
  app.use(
    '/api',
    createApiRouter({
      config,
      whatsapp,
      supabase,
      gemini,
      outboundWorker,
    })
  );

  const startBackgroundServices = async () => {
    if (config.waAutoConnect) {
      await whatsapp.connect();
    } else {
      logger.info('WA_AUTO_CONNECT=false; koneksi otomatis WhatsApp dinonaktifkan.');
    }

    if (config.outboundCronEnabled) {
      outboundWorker.startCron();
    } else {
      logger.info('OUTBOUND_CRON_ENABLED=false; outbound hanya berjalan via trigger manual.');
    }
  };

  const shutdown = async () => {
    logger.info('Menghentikan outbound worker dan koneksi WhatsApp...');
    outboundWorker.stop();
    await whatsapp.shutdown();
  };

  return {
    app,
    logger,
    whatsapp,
    supabase,
    gemini,
    outboundWorker,
    startBackgroundServices,
    shutdown,
  };
}
