import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeRandomDelayMs,
  estimateBatchWindow,
  OutboundWorker,
  type OutboundRepository,
  type OutboundSender,
} from './outboundWorker';
import type { Logger } from 'pino';
import type { WaConversation, WaOutboundTarget } from './supabase';

const silentLogger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
} as unknown as Pick<Logger, 'info' | 'warn' | 'error'>;

function makeTarget(overrides: Partial<WaOutboundTarget>): WaOutboundTarget {
  return {
    id: overrides.id ?? 'target-1',
    conversation_id: overrides.conversation_id ?? null,
    phone_number: overrides.phone_number ?? '0812-3456-7890',
    contact_name: overrides.contact_name ?? 'Budi',
    message_body: overrides.message_body ?? 'Halo dari sistem',
    status: overrides.status ?? 'processing',
    scheduled_at: overrides.scheduled_at ?? '2026-12-11T00:00:00.000Z',
    sent_at: null,
    error_log: null,
    created_at: '2026-12-11T00:00:00.000Z',
    updated_at: '2026-12-11T00:00:00.000Z',
  };
}

function makeConversation(phoneNumber: string, id = 'conv-1'): WaConversation {
  return {
    id,
    phone_number: phoneNumber,
    contact_name: null,
    is_bot_active: true,
    last_message_at: null,
    last_message_preview: null,
    created_at: '2026-12-11T00:00:00.000Z',
    updated_at: '2026-12-11T00:00:00.000Z',
  };
}

test('computeRandomDelayMs stays within inclusive min/max bounds even when reversed', () => {
  assert.equal(computeRandomDelayMs(5000, 15000, () => 0), 5000);
  assert.equal(computeRandomDelayMs(5000, 15000, () => 0.999999), 15000);
  assert.equal(computeRandomDelayMs(15000, 5000, () => 0.5), 10000);
  assert.equal(computeRandomDelayMs(3000, 3000, () => 0.7), 3000);
});

test('estimateBatchWindow calculates N - 1 delay gaps', () => {
  assert.deepEqual(estimateBatchWindow(10, 5000, 15000), {
    messageCount: 10,
    delaySlots: 9,
    minTotalMs: 45000,
    maxTotalMs: 135000,
    averageTotalMs: 90000,
  });
  assert.equal(estimateBatchWindow(1, 5000, 15000).maxTotalMs, 0);
});

test('OutboundWorker enforces in-memory mutex against overlapping cron and manual triggers', async () => {
  let releaseFirstSend: () => void = () => undefined;
  let claimCalls = 0;

  const repo: OutboundRepository = {
    isConfigured: () => true,
    claimPendingOutboundTargets: async () => {
      claimCalls += 1;
      return [makeTarget({ id: 't-1' })];
    },
    markOutboundTargetSent: async () => undefined,
    markOutboundTargetFailed: async () => undefined,
    getConversationById: async () => null,
    upsertConversation: async (phone) => makeConversation(phone),
    insertMessage: async () => ({ message: null, duplicate: false }),
    touchConversation: async () => undefined,
  };

  const sender: OutboundSender = {
    sendTextMessage: async (phone) => {
      await new Promise<void>((resolve) => {
        releaseFirstSend = resolve;
      });
      return { phoneNumber: phone, jid: `${phone}@s.whatsapp.net`, waMessageId: 'wa-1' };
    },
  };

  const worker = new OutboundWorker(
    {
      cronEnabled: false,
      intervalMs: 60000,
      batchSize: 5,
      minDelayMs: 1000,
      maxDelayMs: 2000,
      defaultCountryCode: '62',
    },
    repo,
    sender,
    silentLogger
  );

  const cronPromise = worker.runCycle('cron');
  await new Promise((resolve) => setTimeout(resolve, 10));

  const manualResult = await worker.runCycle('manual');
  assert.equal(manualResult.started, false);
  assert.equal(manualResult.skipped, true);

  releaseFirstSend?.();
  const cronResult = await cronPromise;
  assert.equal(cronResult.started, true);
  assert.equal(cronResult.sentCount, 1);
  assert.equal(claimCalls, 1);
});

test('OutboundWorker sends targets sequentially with randomized inter-message delay and logs failures safely', async () => {
  const sentIds: string[] = [];
  const failedEntries: Array<{ id: string; error: string }> = [];
  const loggedSenders: string[] = [];
  const recordedDelays: number[] = [];

  const targets = [
    makeTarget({ id: 'ok-1', phone_number: '0812-1111-2222', message_body: 'Pesan 1' }),
    makeTarget({ id: 'bad-phone', phone_number: '123', message_body: 'Pesan 2' }),
    makeTarget({ id: 'ok-2', phone_number: '+62 813 3333 4444', message_body: 'Pesan 3' }),
  ];

  const repo: OutboundRepository = {
    isConfigured: () => true,
    claimPendingOutboundTargets: async () => targets,
    markOutboundTargetSent: async (id) => {
      sentIds.push(id);
    },
    markOutboundTargetFailed: async (id, error) => {
      failedEntries.push({ id, error });
    },
    getConversationById: async () => null,
    upsertConversation: async (phone) => makeConversation(phone),
    insertMessage: async (input) => {
      if (input.phoneNumber === '6281333334444') {
        throw new Error('Transient log insert failure');
      }
      loggedSenders.push(input.senderType);
      return { message: { id: 'msg-1' }, duplicate: false };
    },
    touchConversation: async () => undefined,
  };

  const sender: OutboundSender = {
    sendTextMessage: async (phone) => ({
      phoneNumber: phone,
      jid: `${phone}@s.whatsapp.net`,
      waMessageId: `wa-${phone}`,
    }),
  };

  const worker = new OutboundWorker(
    {
      cronEnabled: false,
      intervalMs: 60000,
      batchSize: 10,
      minDelayMs: 5000,
      maxDelayMs: 15000,
      defaultCountryCode: '62',
    },
    repo,
    sender,
    silentLogger,
    {
      rng: () => 0.5,
      sleep: async (ms) => {
        recordedDelays.push(ms);
      },
    }
  );

  const summary = await worker.runCycle('manual');
  assert.equal(summary.claimedCount, 3);
  assert.equal(summary.sentCount, 2);
  assert.equal(summary.failedCount, 1);
  assert.deepEqual(sentIds, ['ok-1', 'ok-2']);
  assert.equal(failedEntries.length, 1);
  assert.equal(failedEntries[0].id, 'bad-phone');
  assert.deepEqual(loggedSenders, ['outbound']);
  // Hanya jeda di antara pesan (3 pesan -> 2 jeda)
  assert.deepEqual(recordedDelays, [10000, 10000]);
});
