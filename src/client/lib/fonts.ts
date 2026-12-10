import type { FontFamily } from '../../shared/types'

export type FontOption = {
  id: FontFamily
  label: string
  stack: string
  group: 'Hand-drawn' | 'Sans' | 'Serif' | 'Mono'
}

/** Web fonts are loaded in index.html. Legacy ids stay valid for old scenes. */
export const FONTS: FontOption[] = [
  {
    id: 'caveat',
    label: 'Caveat',
    stack: "Caveat, Virgil, 'Segoe Print', 'Bradley Hand', cursive",
    group: 'Hand-drawn',
  },
  {
    id: 'kalam',
    label: 'Kalam',
    stack: "Kalam, 'Comic Sans MS', cursive",
    group: 'Hand-drawn',
  },
  {
    id: 'patrick',
    label: 'Patrick Hand',
    stack: "'Patrick Hand', 'Segoe Print', cursive",
    group: 'Hand-drawn',
  },
  {
    id: 'architects',
    label: 'Architects',
    stack: "'Architects Daughter', 'Bradley Hand', cursive",
    group: 'Hand-drawn',
  },
  {
    id: 'comic',
    label: 'Comic Neue',
    stack: "'Comic Neue', 'Comic Sans MS', cursive",
    group: 'Hand-drawn',
  },
  {
    id: 'inter',
    label: 'Inter',
    stack: "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif",
    group: 'Sans',
  },
  {
    id: 'nunito',
    label: 'Nunito',
    stack: "Nunito, system-ui, -apple-system, sans-serif",
    group: 'Sans',
  },
  {
    id: 'serif',
    label: 'Lora',
    stack: "Lora, Georgia, 'Times New Roman', serif",
    group: 'Serif',
  },
  {
    id: 'mono',
    label: 'JetBrains Mono',
    stack: "'JetBrains Mono', 'SFMono-Regular', Menlo, monospace",
    group: 'Mono',
  },
  {
    id: 'system',
    label: 'System',
    stack: "system-ui, -apple-system, 'Segoe UI', sans-serif",
    group: 'Sans',
  },
  {
    id: 'hand',
    label: 'Caveat (legacy)',
    stack: "Caveat, Virgil, 'Segoe Print', cursive",
    group: 'Hand-drawn',
  },
  {
    id: 'normal',
    label: 'Inter (legacy)',
    stack: "Inter, system-ui, sans-serif",
    group: 'Sans',
  },
  {
    id: 'code',
    label: 'Mono (legacy)',
    stack: "'JetBrains Mono', monospace",
    group: 'Mono',
  },
]

const BY_ID = new Map(FONTS.map((font) => [font.id, font]))

export function fontStack(id: FontFamily | undefined): string {
  return (id && BY_ID.get(id)?.stack) || FONTS[0]!.stack
}

export const DEFAULT_FONT: FontFamily = 'caveat'
