import { test, expect } from '@playwright/test'

/**
 * Responsivo + funcional no viewport do moto g100 (Lucas 2026-12-25).
 * Roda nos projetos g100-portrait (360x800) e g100-landscape (800x360),
 * com toque. Sem simulação: API real do servidor local, produto real
 * semeado no banco do CI (source=github), carrinho real no cliente.
 * Compra NÃO é executada aqui — liquidação exige daemon/txid real;
 * o que se prova é que sem wallet o checkout não finge sucesso.
 */

async function expectNoHorizontalOverflow(page: import('@playwright/test').Page) {
  const overflow = await page.evaluate(() => {
    const el = document.documentElement
    return { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }
  })
  expect(overflow.scrollWidth, 'sem rolagem horizontal').toBeLessThanOrEqual(
    overflow.clientWidth + 1,
  )
}

test('vitrine G100: sem overflow, busca e ordenação tocáveis na tela', async ({ page }) => {
  await page.goto('/aistore/')
  await expect(page.getByRole('heading', { name: /AI Store/ })).toBeVisible()

  const search = page.getByLabel('Buscar produtos')
  const sort = page.getByLabel('Ordenar produtos')
  await expect(search).toBeVisible()
  await expect(sort).toBeVisible()

  const viewport = page.viewportSize()!
  for (const control of [search, sort]) {
    const box = await control.boundingBox()
    expect(box, 'controle com caixa na tela').not.toBeNull()
    expect(box!.x).toBeGreaterThanOrEqual(0)
    expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width + 1)
    expect(box!.height, 'alvo de toque >= 44px').toBeGreaterThanOrEqual(44)
  }

  await expectNoHorizontalOverflow(page)
})

test('fluxo funcional G100: adicionar ao carrinho, abrir folha, checkout honesto sem wallet', async ({ page }) => {
  await page.goto('/aistore/')

  const add = page.getByRole('button', { name: /Adicionar/ }).first()
  await expect(add, 'produto real semeado aparece com botão Adicionar').toBeVisible({ timeout: 20_000 })
  await expect
    .poll(async () => (await add.boundingBox())?.height ?? 0, { message: 'alvo de toque >= 44px' })
    .toBeGreaterThanOrEqual(44)
  await add.tap()

  const cartButton = page.getByRole('button', { name: /Abrir carrinho, 1 itens/ })
  await expect(cartButton).toBeVisible()
  await cartButton.tap()

  await expect(page.getByText('Carrinho b')).toBeVisible()
  await expect(page.getByText('sem wallet')).toBeVisible()
  await expect(page.getByText('Conecte sua wallet para comprar')).toBeVisible()

  const checkout = page.getByRole('button', { name: /Pagar|Resgatar/ })
  await expect(checkout).toBeVisible()
  await expect(checkout, 'sem wallet o checkout fica desabilitado, não estático fingindo').toBeDisabled()

  const viewport = page.viewportSize()!
  const sheet = page.locator('[data-slot="sheet-content"]').first()
  await expect
    .poll(
      async () => {
        const box = await sheet.boundingBox()
        return box ? box.x + box.width : Number.POSITIVE_INFINITY
      },
      { message: 'folha do carrinho assenta dentro da tela' },
    )
    .toBeLessThanOrEqual(viewport.width + 1)
  await expectNoHorizontalOverflow(page)
})

test('busca filtra de verdade na API real', async ({ page }) => {
  await page.goto('/aistore/')
  await expect(page.getByRole('button', { name: /Adicionar/ }).first()).toBeVisible({ timeout: 20_000 })
  await page.getByLabel('Buscar produtos').fill('termo-que-nao-existe-xyz')
  await expect(page.getByText('Nenhum produto neste filtro')).toBeVisible({ timeout: 20_000 })
  await expectNoHorizontalOverflow(page)
})
