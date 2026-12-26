import { beforeEach, describe, expect, it, vi } from 'vitest';

const order = { findFirst: vi.fn(), create: vi.fn() };
vi.mock('@specai/database', () => ({
  prisma: {
    order,
    user: { upsert: vi.fn().mockResolvedValue({ id: 'importer' }) },
    equipmentCategory: {
      findUnique: vi.fn().mockResolvedValue({ id: 'cat-crane', name: 'Автокраны' }),
    },
    location: {
      findFirst: vi.fn().mockResolvedValue({ id: 'loc' }),
      create: vi.fn().mockResolvedValue({ id: 'loc' }),
    },
  },
}));
vi.mock('@specai/ai-service', () => ({ analyzeChatMessage: vi.fn() }));
vi.mock('@/lib/notify', () => ({ notifyTelegram: vi.fn().mockResolvedValue(true) }));
vi.mock('@/lib/notifications/notifyUser', () => ({ notifyProvidersAboutOrder: vi.fn() }));
vi.mock('@/lib/orderModeration', () => ({
  autoModerateOrder: vi.fn(),
  aiModerationEnabled: () => false,
}));

const { ingestMessage } = await import('./ingest');

const MESSAGE = {
  source: 'MAX' as const,
  externalId: 'max:90001:race-1',
  text: 'Нужен автокран завтра в Казани, concurrent ingest',
  chatTitle: 'Личное сообщение MAX',
};

describe('ingestMessage unique externalId race', () => {
  beforeEach(() => {
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    order.findFirst.mockReset();
    order.create.mockReset();
  });

  it('returns the existing order when create hits P2002 on externalId', async () => {
    order.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'ord-race' });
    order.create.mockRejectedValue({ code: 'P2002' });
    await expect(ingestMessage(MESSAGE)).resolves.toEqual({
      status: 'duplicate',
      reason: 'same message',
      orderId: 'ord-race',
    });
  });
});
