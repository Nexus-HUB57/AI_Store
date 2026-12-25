import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'fs'
import { join } from 'path'
const root = join(__dirname, '..')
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
  it('material sensível fora da árvore e no .gitignore', () => {
    expect(existsSync(join(root, 'audit_package'))).toBe(false)
    expect(existsSync(join(root, 'wallet_reports'))).toBe(false)
    const g = readFileSync(join(root, '.gitignore'), 'utf8')
    expect(g).toContain('/audit_package/')
  })
})
