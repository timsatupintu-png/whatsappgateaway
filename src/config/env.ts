import 'dotenv/config';
import path from 'node:path';
import { z } from 'zod';

const DEFAULT_SYSTEM_INSTRUCTION =
  'Anda adalah asisten layanan pelanggan WhatsApp yang ramah, ringkas, dan akurat dalam bahasa Indonesia.';

const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';

const envBoolean = (fallback: boolean) =>
  z.preprocess((value) => {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') {
      const normalized = value.trim().toLowerCase();
      if (normalized === 'true' || normalized === '1' || normalized === 'yes') return true;
      if (normalized === 'false' || normalized === '0' || normalized === 'no') return false;
      if (normalized === '') return fallback;
    }
    return fallback;
  }, z.boolean());

const envInt = (fallback: number, min: number, max: number) =>
  z.preprocess((value) => {
    if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value);
    if (typeof value === 'string' && value.trim() !== '') {
      const parsed = Number.parseInt(value.trim(), 10);
      if (Number.isFinite(parsed)) return parsed;
    }
    return fallback;
  }, z.number().int().min(min).max(max));

const rawEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: envInt(3000, 1, 65535),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
  APP_URL: z.string().trim().optional().default(''),

  GATEWAY_API_KEY: z.string().trim().optional().default(''),
  CORS_ALLOWED_ORIGINS: z.string().trim().optional().default(''),

  SUPABASE_URL: z.string().trim().optional().default(''),
  SUPABASE_SERVICE_ROLE_KEY: z.string().trim().optional().default(''),

  GEMINI_API_KEY: z.string().trim().optional().default(''),
  GEMINI_MODEL: z.string().trim().optional().default(DEFAULT_GEMINI_MODEL),
  GEMINI_SYSTEM_INSTRUCTION: z
    .string()
    .trim()
    .optional()
    .default(DEFAULT_SYSTEM_INSTRUCTION),
  GEMINI_CONTEXT_LIMIT: envInt(10, 1, 40),

  WA_AUTH_DIR: z.string().trim().optional().default('./auth_info'),
  WA_AUTO_CONNECT: envBoolean(true),
  WA_DEFAULT_COUNTRY_CODE: z
    .string()
    .trim()
    .regex(/^\d{1,4}$/)
    .optional()
    .default('62'),
  WA_BROWSER_NAME: z.string().trim().min(1).max(60).optional().default('WA-Gateway-API'),

  OUTBOUND_CRON_ENABLED: envBoolean(true),
  OUTBOUND_CRON_INTERVAL_MS: envInt(60_000, 5_000, 86_400_000),
  OUTBOUND_BATCH_SIZE: envInt(10, 1, 100),
  OUTBOUND_MIN_DELAY_MS: envInt(5_000, 500, 600_000),
  OUTBOUND_MAX_DELAY_MS: envInt(15_000, 500, 600_000),
});

export interface EnvConfig {
  nodeEnv: 'development' | 'production' | 'test';
  port: number;
  logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
  appUrl: string;
  gatewayApiKey: string;
  corsAllowedOrigins: string[];
  supabaseUrl: string;
  supabaseServiceRoleKey: string;
  geminiApiKey: string;
  geminiModel: string;
  geminiSystemInstruction: string;
  geminiContextLimit: number;
  waAuthDir: string;
  waAutoConnect: boolean;
  waDefaultCountryCode: string;
  waBrowserName: string;
  outboundCronEnabled: boolean;
  outboundCronIntervalMs: number;
  outboundBatchSize: number;
  outboundMinDelayMs: number;
  outboundMaxDelayMs: number;
}

export function isConfiguredSecret(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('GANTI_DENGAN_')) return false;
  if (trimmed === 'MY_GEMINI_API_KEY' || trimmed === 'MY_APP_URL') return false;
  if (trimmed === 'https://your-project-ref.supabase.co') return false;
  return true;
}

function parseAllowedOrigins(raw: string, appUrl: string): string[] {
  const origins = new Set<string>();
  for (const entry of raw.split(',')) {
    const cleaned = entry.trim().replace(/\/+$/, '');
    if (!cleaned || cleaned === '*') continue;
    try {
      const parsed = new URL(cleaned);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        origins.add(parsed.origin);
      }
    } catch {
      // Abaikan entri origin yang tidak valid
    }
  }
  if (appUrl) {
    try {
      const parsed = new URL(appUrl);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        origins.add(parsed.origin);
      }
    } catch {
      // Abaikan APP_URL yang tidak valid
    }
  }
  return Array.from(origins);
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): EnvConfig {
  const parsed = rawEnvSchema.parse(source);

  if (parsed.OUTBOUND_MAX_DELAY_MS < parsed.OUTBOUND_MIN_DELAY_MS) {
    throw new Error(
      `Konfigurasi delay outbound tidak valid: OUTBOUND_MAX_DELAY_MS (${parsed.OUTBOUND_MAX_DELAY_MS}) harus >= OUTBOUND_MIN_DELAY_MS (${parsed.OUTBOUND_MIN_DELAY_MS}).`
    );
  }

  return {
    nodeEnv: parsed.NODE_ENV,
    port: parsed.PORT,
    logLevel: parsed.LOG_LEVEL,
    appUrl: parsed.APP_URL,
    gatewayApiKey: parsed.GATEWAY_API_KEY,
    corsAllowedOrigins: parseAllowedOrigins(parsed.CORS_ALLOWED_ORIGINS, parsed.APP_URL),
    supabaseUrl: parsed.SUPABASE_URL,
    supabaseServiceRoleKey: parsed.SUPABASE_SERVICE_ROLE_KEY,
    geminiApiKey: parsed.GEMINI_API_KEY,
    geminiModel: parsed.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
    geminiSystemInstruction: parsed.GEMINI_SYSTEM_INSTRUCTION || DEFAULT_SYSTEM_INSTRUCTION,
    geminiContextLimit: parsed.GEMINI_CONTEXT_LIMIT,
    waAuthDir: path.resolve(process.cwd(), parsed.WA_AUTH_DIR || './auth_info'),
    waAutoConnect: parsed.WA_AUTO_CONNECT,
    waDefaultCountryCode: parsed.WA_DEFAULT_COUNTRY_CODE,
    waBrowserName: parsed.WA_BROWSER_NAME,
    outboundCronEnabled: parsed.OUTBOUND_CRON_ENABLED,
    outboundCronIntervalMs: parsed.OUTBOUND_CRON_INTERVAL_MS,
    outboundBatchSize: parsed.OUTBOUND_BATCH_SIZE,
    outboundMinDelayMs: parsed.OUTBOUND_MIN_DELAY_MS,
    outboundMaxDelayMs: parsed.OUTBOUND_MAX_DELAY_MS,
  };
}

export function getMissingRequiredEnvKeys(config: EnvConfig): string[] {
  const missing: string[] = [];
  if (!isConfiguredSecret(config.gatewayApiKey)) missing.push('GATEWAY_API_KEY');
  if (!isConfiguredSecret(config.supabaseUrl)) missing.push('SUPABASE_URL');
  if (!isConfiguredSecret(config.supabaseServiceRoleKey)) {
    missing.push('SUPABASE_SERVICE_ROLE_KEY');
  }
  if (!isConfiguredSecret(config.geminiApiKey)) missing.push('GEMINI_API_KEY');
  return missing;
}

export const env: EnvConfig = loadEnv();
