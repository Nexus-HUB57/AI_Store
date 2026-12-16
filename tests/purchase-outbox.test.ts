import { PrismaClient } from '@prisma/client'
import { afterAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import { createPurchaseIntentAndOutbox } from '@/lib/purchase-outbox-worker'

const databaseUrl = process.env.DATABASE_URL ?? 'file:/tmp/ai-store-purchase-outbox-tests.db'
const db = new PrismaClient({ datasources: { db: { url: databaseUrl } } })

describe.skipIf(!process.env.DATABASE_URL)('Purchase outbox', () => {
  const runId = randomUUID()
  const createdAgentIds: string[] = []
  const createdIntentIds: string[] = []

  afterAll(async () => {
    if (createdIntentIds.length) {
      await db.purchaseOutbox.deleteMany({ where: { intentId: { in: createdIntentIds } } })
      await db.purchaseIntent.deleteMany({ where: { id: { in: createdIntentIds } } })
    }
    if (createdAgentIds.length) {
      await db.agent.deleteMany({ where: { id: { in: createdAgentIds } } })
    }
    await db.$disconnect()
  })

  async function createBuyer(label: string) {
    const buyer = await db.agent.create({
      data: {
        address: `outbox-${runId}-${label}`,
        displayName: `Outbox ${label}`,
        referralCode: `outbox-${runId}-${label}`,
      },
    })
    createdAgentIds.push(buyer.id)
    return buyer
  }

  it('persiste intenção e outbox no mesmo fluxo antes de qualquer worker', async () => {
    const buyer = await createBuyer('buyer-a')

    const intent = await createPurchaseIntentAndOutbox({
      buyerId: buyer.id,
      idempotencyKey: `outbox-${runId}-0001`,
      requestHash: `outbox-hash-${runId}-a`,
      payload: {
        items: [{
          id: 'product-a',
          nome: 'Product A',
          precoSats: 5000,
          originalPrice: 5000,
          discountAmount: 0,
          chargedPrice: 5000,
          tier: 'none',
          tierLabel: '',
        }],
        totalOriginal: 5000,
        totalDiscount: 0,
        totalCharged: 5000,
        tier: 'none',
      },
      originalAmountSats: 5000,
      discountAmountSats: 0,
      chargedAmountSats: 5000,
    })

    createdIntentIds.push(intent.id)
    const persisted = await db.purchaseIntent.findUnique({
      where: { id: intent.id },
      include: { outbox: true },
    })

    expect(persisted?.status).toBe('pending')
    expect(persisted?.outbox?.status).toBe('pending')
    expect(persisted?.outbox?.intentId).toBe(intent.id)
    expect(JSON.parse(persisted?.payloadJson ?? '{}').totalCharged).toBe(5000)
  })

  it('não cria segunda outbox quando a chave do comprador colide', async () => {
    const buyer = await createBuyer('buyer-b')

    const input = {
      buyerId: buyer.id,
      idempotencyKey: `outbox-${runId}-0002`,
      requestHash: `outbox-hash-${runId}-b`,
      payload: {
        items: [{ id: 'product-b', nome: 'Product B', precoSats: 3000, originalPrice: 3000, discountAmount: 0, chargedPrice: 3000, tier: 'none', tierLabel: '' }],
        totalOriginal: 3000,
        totalDiscount: 0,
        totalCharged: 3000,
        tier: 'none',
      },
      originalAmountSats: 3000,
      discountAmountSats: 0,
      chargedAmountSats: 3000,
    }

    const created = await createPurchaseIntentAndOutbox(input)
    createdIntentIds.push(created.id)
    await expect(createPurchaseIntentAndOutbox(input)).rejects.toMatchObject({ code: 'P2002' })
    expect(await db.purchaseOutbox.count({ where: { intentId: created.id } })).toBe(1)
  })
})
