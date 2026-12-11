import {
  ArrowUpRight,
  Circle,
  Diamond,
  Eraser,
  Frame,
  Globe,
  Hand,
  ImagePlus,
  Lasso,
  MousePointer2,
  PaintBucket,
  Pencil,
  Slash,
  Square,
  StickyNote,
  Type,
  Zap,
  type LucideIcon,
} from 'lucide-react'

export type Tool =
  | 'hand'
  | 'select'
  | 'rectangle'
  | 'diamond'
  | 'ellipse'
  | 'arrow'
  | 'line'
  | 'freedraw'
  | 'text'
  | 'stickynote'
  | 'lasso'
  | 'eraser'
  | 'frame'
  | 'laser'
  | 'image'
  | 'bucket'
  | 'embed'

export type ToolGroup = 'primary' | 'more'

export type ToolDef = {
  id: Tool
  label: string
  icon: LucideIcon
  shortcut: string
  group: ToolGroup
  keywords: string
}

/**
 * Every editor tool in one place. The toolbar, the "more tools" menu, the
 * keyboard map and the command palette all read from this list, so a tool is
 * added or moved in a single edit.
 */
export const TOOL_DEFS: ToolDef[] = [
  { id: 'hand', label: 'Hand', icon: Hand, shortcut: 'H', group: 'primary', keywords: 'pan move view drag' },
  { id: 'select', label: 'Selection', icon: MousePointer2, shortcut: 'V', group: 'primary', keywords: 'select pointer pick' },
  { id: 'rectangle', label: 'Rectangle', icon: Square, shortcut: 'R', group: 'primary', keywords: 'box square shape' },
  { id: 'diamond', label: 'Diamond', icon: Diamond, shortcut: 'D', group: 'primary', keywords: 'rhombus decision shape' },
  { id: 'ellipse', label: 'Ellipse', icon: Circle, shortcut: 'O', group: 'primary', keywords: 'circle oval shape' },
  { id: 'arrow', label: 'Arrow', icon: ArrowUpRight, shortcut: 'A', group: 'primary', keywords: 'connector pointer' },
  { id: 'line', label: 'Line', icon: Slash, shortcut: 'L', group: 'primary', keywords: 'stroke edge' },
  { id: 'freedraw', label: 'Draw', icon: Pencil, shortcut: 'P', group: 'primary', keywords: 'pen freehand sketch' },
  { id: 'text', label: 'Text', icon: Type, shortcut: 'T', group: 'primary', keywords: 'label type font' },
  { id: 'eraser', label: 'Eraser', icon: Eraser, shortcut: 'E', group: 'primary', keywords: 'delete remove' },
  { id: 'image', label: 'Insert image', icon: ImagePlus, shortcut: '9', group: 'primary', keywords: 'picture photo upload' },
  { id: 'stickynote', label: 'Sticky note', icon: StickyNote, shortcut: 'S', group: 'more', keywords: 'note postit memo card' },
  { id: 'frame', label: 'Frame tool', icon: Frame, shortcut: 'F', group: 'more', keywords: 'section group slide' },
  { id: 'embed', label: 'Web embed', icon: Globe, shortcut: '8', group: 'more', keywords: 'iframe url website video' },
  { id: 'laser', label: 'Laser pointer', icon: Zap, shortcut: 'K', group: 'more', keywords: 'present point red' },
  { id: 'bucket', label: 'Bucket fill', icon: PaintBucket, shortcut: 'B', group: 'more', keywords: 'paint fill colour color background' },
  { id: 'lasso', label: 'Lasso selection', icon: Lasso, shortcut: 'Q', group: 'more', keywords: 'freeform select loop' },
]

export const PRIMARY_TOOLS = TOOL_DEFS.filter((tool) => tool.group === 'primary')
export const MORE_TOOLS = TOOL_DEFS.filter((tool) => tool.group === 'more')

export const TOOL_BY_ID = Object.fromEntries(TOOL_DEFS.map((tool) => [tool.id, tool])) as Record<Tool, ToolDef>

export const KEY_TO_TOOL: Record<string, Tool> = Object.fromEntries(
  TOOL_DEFS.map((tool) => [tool.shortcut.toLowerCase(), tool.id]),
)

export const DEFAULT_MORE_TOOL: Tool = 'frame'

export function isMoreTool(tool: Tool) {
  return TOOL_BY_ID[tool]?.group === 'more'
}
