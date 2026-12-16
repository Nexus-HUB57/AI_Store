import { PrismaClient } from '@prisma/client'
import { afterAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'

const databaseUrl = process.env.DATABASE_URL ?? 'file:/tmp/ai-store-purchase-intent-tests.db'
const db = new PrismaClient({
  datasources: { db: { url: databaseUrl } },
})

describe.skipIf(!process.env.DATABASE_URL)('PurchaseIntent constraints', () => {
  const runId = randomUUID()
  const createdAgentIds: string[] = []

  afterAll(async () => {
    if (createdAgentIds.length) {
      await db.purchaseIntent.deleteMany({ where: { buyerId: { in: createdAgentIds } } })
      await db.agent.deleteMany({ where: { id: { in: createdAgentIds } } })
    }
    await db.$disconnect()
  })

  async function createAgent(label: string) {
    const address = `intent-${runId}-${label}`
    const agent = await db.agent.create({
      data: {
        address,
        displayName: address,
        referralCode: `ref-${runId}-${label}`,
      },
    })
    createdAgentIds.push(agent.id)
    return agent
  }

  it('permite uma chave por comprador e rejeita replay duplicado', async () => {
    const buyer = await createAgent('buyer-a')
    const data = {
      buyerId: buyer.id,
      idempotencyKey: `idem-${runId}-0001`,
      requestHash: 'hash-cart-a',
      originalAmountSats: 5000,
      discountAmountSats: 0,
      chargedAmountSats: 5000,
      status: 'pending',
    }

    const first = await db.purchaseIntent.create({ data })
    expect(first.status).toBe('pending')

    await expect(db.purchaseIntent.create({ data })).rejects.toMatchObject({
      code: 'P2002',
    })
  })

  it('permite a mesma chave para compradores diferentes', async () => {
    const buyerA = await createAgent('buyer-b')
    const buyerB = await createAgent('buyer-c')

    const base = {
      idempotencyKey: `idem-${runId}-0002`,
      requestHash: 'hash-cart-b',
      originalAmountSats: 2000,
      discountAmountSats: 2000,
      chargedAmountSats: 0,
      status: 'confirmed',
    }

    const [intentA, intentB] = await Promise.all([
      db.purchaseIntent.create({ data: { ...base, buyerId: buyerA.id, externalTxId: 'tx-intent-a' } }),
      db.purchaseIntent.create({ data: { ...base, buyerId: buyerB.id, externalTxId: 'tx-intent-b' } }),
    ])

    expect(intentA.id).not.toBe(intentB.id)
    expect(intentA.buyerId).not.toBe(intentB.buyerId)
  })

  it('rejeita externalTxId duplicado para impedir dupla liquidação', async () => {
    const buyer = await createAgent('buyer-d')
    const data = {
      buyerId: buyer.id,
      requestHash: 'hash-cart-c',
      originalAmountSats: 8000,
      discountAmountSats: 1000,
      chargedAmountSats: 7000,
      status: 'confirmed',
      externalTxId: 'tx-external-unique',
    }

    await db.purchaseIntent.create({
      data: { ...data, idempotencyKey: `idem-${runId}-0003` },
    })

    await expect(db.purchaseIntent.create({
      data: { ...data, idempotencyKey: `idem-${runId}-0004` },
    })).rejects.toMatchObject({ code: 'P2002' })
  })

  it('mantém requestHash e valores da intenção para replay determinístico', async () => {
    const buyer = await createAgent('buyer-e')
    const intent = await db.purchaseIntent.create({
      data: {
        buyerId: buyer.id,
        idempotencyKey: `idem-${runId}-0005`,
        requestHash: 'hash-cart-deterministic',
        originalAmountSats: 10000,
        discountAmountSats: 2500,
        chargedAmountSats: 7500,
      },
    })

    const replay = await db.purchaseIntent.findUnique({
      where: {
        buyerId_idempotencyKey: {
          buyerId: buyer.id,
          idempotencyKey: `idem-${runId}-0005`,
        },
      },
    })

    expect(replay?.id).toBe(intent.id)
    expect(replay?.requestHash).toBe('hash-cart-deterministic')
    expect(replay?.chargedAmountSats).toBe(7500)
  })
})
