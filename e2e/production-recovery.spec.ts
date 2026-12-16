import { test, expect } from '@playwright/test'

const basePath = '/aistore'

test.describe('AI Store production recovery gate', () => {
  test('serves the real catalog UI and basePath-scoped APIs', async ({ page, request }) => {
    const rootApiRequests: string[] = []
    page.on('request', (req) => {
      const url = new URL(req.url())
      if (url.pathname === '/api' || url.pathname.startsWith('/api/')) rootApiRequests.push(url.pathname)
    })

    const health = await request.get(`${basePath}/api/health`)
    expect(health.status(), 'health endpoint must return HTTP 200').toBe(200)
    expect((await health.json()).status).toBe('ok')

    const stats = await request.get(`${basePath}/api/stats`)
    expect(stats.status(), 'stats endpoint must return HTTP 200').toBe(200)
    expect(Number((await stats.json()).total)).toBeGreaterThan(0)

    const products = await request.get(`${basePath}/api/products?page=1&limit=12&sort=pulsar`)
    expect(products.status(), 'catalog endpoint must return HTTP 200').toBe(200)
    const productBody = await products.json()
    expect(Array.isArray(productBody.products)).toBeTruthy()
    expect(productBody.products.length).toBeGreaterThan(0)

    const mcpHealth = await request.get(`${basePath}/api/mcp/health`)
    expect(mcpHealth.status(), 'MCP health endpoint must return a valid health response').toBe(200)
    const mcpBody = await mcpHealth.json()
    expect(Array.isArray(mcpBody.running)).toBeTruthy()
    expect(typeof mcpBody.healthy).toBe('boolean')

    await page.goto(`${basePath}/`, { waitUntil: 'domcontentloaded' })
    await expect(page.getByRole('heading', { name: /AI Store/i })).toBeVisible()
    await expect(page.getByText(/Erro Inesperado/i)).toHaveCount(0)
    await expect(page.locator('main')).toBeVisible()
    await expect(page.locator('main').getByText(/Nenhum produto neste filtro/i)).toHaveCount(0)
    expect(rootApiRequests, 'browser must not call APIs outside /aistore').toEqual([])
  })
})
