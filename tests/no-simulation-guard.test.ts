import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'fs'
import { join } from 'path'
const root = process.cwd()
describe('simulações erradicadas (Lucas 2026-12-25)', () => {
  it('wallet-sdk não confirma broadcast simulado', () => {
    const s = readFileSync(join(root, 'src/lib/wallet-sdk.ts'), 'utf8')
    expect(s).not.toContain('Simulated broadcast fallback')
    expect(s).toContain('settlement_unverified')
    expect(s).toContain("process.env.NODE_ENV !== 'production'")
  })
  it('vitrine exclui catálogo sintético', () => {
    const s = readFileSync(join(root, 'src/app/api/products/route.ts'), 'utf8')
    expect(s).toContain("'synthetic'")
    expect(s).toContain('syntheticExcluded')
  })
  it('carrinho não fabrica tx nem saldo inventado', () => {
    const s = readFileSync(join(root, 'src/lib/cart-store.ts'), 'utf8')
    expect(s).not.toContain('Math.random')
    expect(s).not.toContain('500000')
    const panel = readFileSync(join(root, 'src/components/store/cart-panel.tsx'), 'utf8')
    expect(panel).not.toContain('500000')
    expect(panel).toContain('purchaseError')
  })
  it('home usa ProductCard com compra e alvos de toque G100', () => {
    const s = readFileSync(join(root, 'src/app/page.tsx'), 'utf8')
    expect(s).toContain('ProductCard')
    expect(s).toContain('min-h-11')
    const cfg = readFileSync(join(root, 'playwright.config.ts'), 'utf8')
    expect(cfg).toContain('g100-portrait')
    expect(cfg).toContain('g100-landscape')
  })
  it('material sensível fora da árvore e no .gitignore', () => {
    expect(existsSync(join(root, 'audit_package'))).toBe(false)
    expect(existsSync(join(root, 'wallet_reports'))).toBe(false)
    const g = readFileSync(join(root, '.gitignore'), 'utf8')
    expect(g).toContain('/audit_package/')
  })
})
