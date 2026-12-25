import { create } from 'zustand'

export interface CartItem {
  id: string
  nome: string
  precoSats: number
  iconEmoji: string
  segmento: string
  version: string
  authorAgent: string
}

interface CartStore {
  items: CartItem[]
  isOpen: boolean
  addItem: (item: CartItem) => void
  removeItem: (id: string) => void
  clearCart: () => void
  toggleCart: () => void
  setCartOpen: (open: boolean) => void
  totalSats: () => number
}

export const useCartStore = create<CartStore>((set, get) => ({
  items: [],
  isOpen: false,

  addItem: (item) => {
    set((state) => {
      const exists = state.items.find((i) => i.id === item.id)
      if (exists) return state
      return { items: [...state.items, item] }
    })
  },

  removeItem: (id) => {
    set((state) => ({
      items: state.items.filter((i) => i.id !== id),
    }))
  },

  clearCart: () => set({ items: [] }),

  toggleCart: () => set((state) => ({ isOpen: !state.isOpen })),

  setCartOpen: (open) => set({ isOpen: open }),

  totalSats: () => {
    return get().items.reduce((sum, item) => sum + item.precoSats, 0)
  },

}))
