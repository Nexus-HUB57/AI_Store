'use client'

/**
 * Homepage — basePath-safe API client (apiUrl) + fail-soft rendering.
 * Never throws into the error boundary on network / JSON failures.
 */
import { useState, useEffect, useCallback } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import dynamic from 'next/dynamic'
import { apiUrl } from '@/lib/utils'
import { ProductCard } from '@/components/store/product-card'
import { useRouter } from 'next/navigation'

const CartPanel = dynamic(
  () => import('@/components/store/cart-panel').then((m) => ({ default: m.CartPanel })),
  { ssr: false, loading: () => null },
)
const ScrollToTopButton = dynamic(
  () => import('@/components/store/scroll-to-top').then((m) => ({ default: m.ScrollToTopButton })),
  { ssr: false, loading: () => null },
)

interface Product {
  id: string
  nome: string
  slug?: string
  segmento?: string
  coreBusiness?: string
  precoSats?: number
  downloads?: number
  rating?: number
  pulsarEnergy?: number
  iconEmoji?: string
  featured?: boolean
  publicoAlvoAI?: string
  disponibilidadeOS?: string
  repoGithubUrl?: string
  fitnessScore?: number
  a2aExecutions?: number
  version?: string
  authorAgent?: string
}

interface Category {
  key: string
  nome: string
  icon: string
  count: number
}

interface Stats {
  total: number
  categories?: Category[]
  avgPulsarEnergy?: number
  totalDownloads?: number
  totalExecutions?: number
  featuredCount?: number
}

const PER_PAGE = 12

async function safeJson(res: Response): Promise<Record<string, unknown> | null> {
  if (!res.ok) return null
  const ct = res.headers.get('content-type') || ''
  if (!ct.includes('application/json') && !ct.includes('+json')) {
    // HTML 404 page under wrong basePath — never parse as JSON
    return null
  }
  try {
    return (await res.json()) as Record<string, unknown>
  } catch {
    return null
  }
}

export default function HomePage() {
  const router = useRouter()
  const [stats, setStats] = useState<Stats | null>(null)
  const [products, setProducts] = useState<Product[]>([])
  const [total, setTotal] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [page, setPage] = useState(1)
  const [sort, setSort] = useState('pulsar')
  const [search, setSearch] = useState('')
  const [segmento, setSegmento] = useState('all')
  const [loading, setLoading] = useState(true)
  const [bootError, setBootError] = useState<string | null>(null)

  const fetchStats = useCallback(async () => {
    try {
      const r = await fetch(apiUrl('/api/stats'))
      const d = await safeJson(r)
      if (d && typeof d.total === 'number') setStats(d as unknown as Stats)
    } catch (e) {
      setBootError(e instanceof Error ? e.message : 'stats_failed')
    }
  }, [])

  const fetchProducts = useCallback(
    async (silent?: boolean) => {
      if (!silent) setLoading(true)
      try {
        const params = new URLSearchParams({
          page: String(page),
          limit: String(PER_PAGE),
          sort,
          ...(search ? { q: search } : {}),
          ...(segmento !== 'all' ? { segmento } : {}),
        })
        const r = await fetch(apiUrl(`/api/products?${params}`))
        const d = await safeJson(r)
        if (!d) {
          setProducts([])
          setLoading(false)
          return
        }
        const list = Array.isArray(d.products) ? (d.products as Product[]) : []
        setProducts(list)
        const pag = (d.pagination as { total?: number } | undefined) || {}
        const t = typeof pag.total === 'number' ? pag.total : list.length
        setTotal(t)
        setTotalPages(Math.max(1, Math.ceil(t / PER_PAGE)))
      } catch (e) {
        setProducts([])
        setBootError(e instanceof Error ? e.message : 'products_failed')
      }
      setLoading(false)
    },
    [page, sort, search, segmento],
  )

  useEffect(() => {
    void fetchStats()
    void fetchProducts(true)
  }, [fetchStats, fetchProducts])

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <header className="border-b border-white/5 px-4 py-4 flex items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold truncate">AI Store — Nexus AI-OS</h1>
          <p className="text-xs text-zinc-500">
            {stats ? `${stats.total} produtos A2A` : loading ? 'Carregando…' : 'API offline'}
            {' · '}
            basePath /aistore
          </p>
        </div>
        <CartPanel />
      </header>

      <main className="max-w-6xl mx-auto p-4 space-y-4">
        {bootError && (
          <p className="text-xs text-amber-400/90 font-mono">diag: {bootError}</p>
        )}

        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            placeholder="Buscar…"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setPage(1)
            }}
            className="bg-zinc-900 border-zinc-800 min-w-0 flex-1 min-h-11"
            aria-label="Buscar produtos"
          />
          <Select
            value={sort}
            onValueChange={(v) => {
              setSort(v)
              setPage(1)
            }}
          >
            <SelectTrigger aria-label="Ordenar produtos" className="w-full min-h-11 sm:w-40 bg-zinc-900 border-zinc-800">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="pulsar">Pulsar</SelectItem>
              <SelectItem value="downloads">Downloads</SelectItem>
              <SelectItem value="rating">Rating</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {stats?.categories && stats.categories.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {stats.categories.map((c) => (
              <Button
                key={c.key}
                size="sm"
                variant={segmento === c.key ? 'default' : 'outline'}
                className="text-xs min-h-11"
                onClick={() => {
                  setSegmento(segmento === c.key ? 'all' : c.key)
                  setPage(1)
                }}
              >
                {c.icon} {c.nome} ({c.count})
              </Button>
            ))}
          </div>
        )}

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-40 bg-zinc-900" />
            ))}
          </div>
        ) : products.length === 0 ? (
          <p className="text-center text-sm text-zinc-500 py-16">
            Nenhum produto neste filtro. API: {apiUrl('/api/products')}
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {products.map((p, i) => (
              <ProductCard
                key={p.id}
                index={i}
                onClick={() => { if (p.slug) router.push(`/product/${p.slug}`) }}
                product={{
                  id: p.id,
                  nome: p.nome,
                  slug: p.slug || p.id,
                  segmento: p.segmento || 'AGENT_APPS',
                  coreBusiness: p.coreBusiness || '',
                  publicoAlvoAI: p.publicoAlvoAI || '',
                  disponibilidadeOS: p.disponibilidadeOS || '',
                  repoGithubUrl: p.repoGithubUrl || '',
                  precoSats: p.precoSats ?? 0,
                  downloads: p.downloads ?? 0,
                  rating: p.rating ?? 0,
                  pulsarEnergy: p.pulsarEnergy ?? 0,
                  fitnessScore: p.fitnessScore ?? 0,
                  a2aExecutions: p.a2aExecutions ?? 0,
                  version: p.version || '1.0.0',
                  authorAgent: p.authorAgent || '',
                  iconEmoji: p.iconEmoji || '📦',
                  featured: !!p.featured,
                }}
              />
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-center gap-3 pt-4 pb-24">
          <Button
            size="sm"
            variant="outline"
            disabled={page <= 1}
            className="min-h-11"
            onClick={() => setPage((p) => p - 1)}
          >
            Anterior
          </Button>
          <span className="text-xs text-zinc-500">
            {page} / {totalPages} · {total} itens
          </span>
          <Button
            size="sm"
            variant="outline"
            disabled={page >= totalPages}
            className="min-h-11"
            onClick={() => setPage((p) => p + 1)}
          >
            Próxima
          </Button>
        </div>
      </main>
      <ScrollToTopButton />
    </div>
  )
}
