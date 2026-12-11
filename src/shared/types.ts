export type Session = {
  user: { sub: string; name?: string; email?: string } | null
  mode: 'local' | 'freebuff' | 'setup'
  database: boolean
}

export type Point = { x: number; y: number }

export type ElementType =
  | 'rectangle'
  | 'diamond'
  | 'ellipse'
  | 'arrow'
  | 'line'
  | 'freedraw'
  | 'text'
  | 'stickynote'
  | 'image'
  | 'frame'
  | 'embed'

export type FillStyle = 'hachure' | 'cross-hatch' | 'solid'
export type StrokeStyle = 'solid' | 'dashed' | 'dotted'
export type Arrowhead = 'none' | 'arrow' | 'triangle' | 'dot' | 'bar'
/** How an arrow or line is drawn between its points. */
export type ArrowType = 'sharp' | 'round' | 'elbow'
export type FontFamily =
  | 'caveat'
  | 'kalam'
  | 'patrick'
  | 'architects'
  | 'comic'
  | 'inter'
  | 'nunito'
  | 'serif'
  | 'mono'
  | 'system'
  // legacy ids kept so older scenes still render
  | 'hand'
  | 'normal'
  | 'code'
export type FontWeight = 'normal' | 'bold'
export type FontStyle = 'normal' | 'italic'

export type SceneElement = {
  id: string
  type: ElementType
  x: number
  y: number
  width: number
  height: number
  angle: number
  strokeColor: string
  backgroundColor: string
  fillStyle: FillStyle
  strokeWidth: number
  strokeStyle: StrokeStyle
  roughness: number
  opacity: number
  seed: number
  text?: string
  fontSize?: number
  fontFamily?: FontFamily
  fontWeight?: FontWeight
  fontStyle?: FontStyle
  letterSpacing?: number
  lineHeight?: number
  textAlign?: 'left' | 'center' | 'right'
  verticalAlign?: 'top' | 'middle' | 'bottom'
  points?: Point[]
  startBinding?: string | null
  endBinding?: string | null
  startArrowhead?: Arrowhead
  endArrowhead?: Arrowhead
  arrowType?: ArrowType
  roundness?: number
  hachureGap?: number
  locked?: boolean
  frameId?: string | null
  imageUrl?: string
  embedUrl?: string
  version: number
  updatedAt: number
}

export type Theme = 'light' | 'dark'

export type AppState = {
  viewBackgroundColor: string
  theme: Theme
  gridSize: number | null
  currentItemStrokeColor: string
  currentItemBackgroundColor: string
  currentItemFillStyle: FillStyle
  currentItemStrokeWidth: number
  currentItemStrokeStyle: StrokeStyle
  currentItemRoughness: number
  currentItemOpacity: number
  currentItemFontFamily: FontFamily
  currentItemFontSize: number
  currentItemFontWeight: FontWeight
  currentItemFontStyle: FontStyle
  currentItemLetterSpacing: number
  currentItemLineHeight: number
  currentItemTextAlign: 'left' | 'center' | 'right'
  currentItemVerticalAlign: 'top' | 'middle' | 'bottom'
  currentItemHachureGap: number
  currentItemStartArrowhead: Arrowhead
  currentItemEndArrowhead: Arrowhead
  currentItemRoundness: number
}

export type SceneContent = {
  elements: SceneElement[]
  appState: Partial<AppState>
}

export type SceneMeta = {
  id: string
  workspaceId: string
  collectionId: string | null
  title: string
  favorite: boolean
  thumbnail: string | null
  elementCount: number
  /** Live artwork for the card preview. Local mode always sends it (the
      workspace load already reads every scene); the server path sends
      none, and cards fall back to the stored thumbnail picture. */
  elements?: SceneElement[]
  version: number
  createdAt: number
  updatedAt: number
  shared: boolean
  isPublic: boolean
}

export type Scene = SceneMeta & { content: SceneContent }

export type Collection = {
  id: string
  name: string
  createdAt: number
  sceneCount: number
}

export type WorkspaceMember = {
  sub: string
  name: string
  email: string | null
  role: 'owner' | 'admin' | 'member' | 'viewer'
  createdAt: number
  online?: boolean
}

export type Invite = {
  id: string
  email: string
  role: 'admin' | 'member' | 'viewer'
  code: string
  createdAt: number
}

export type Comment = {
  id: string
  sceneId: string
  authorSub: string
  authorName: string
  body: string
  elementId: string | null
  x: number
  y: number
  resolved: boolean
  createdAt: number
  updatedAt: number
}

export type ShareLink = {
  id: string
  sceneId: string
  permission: 'view' | 'edit'
  createdAt: number
}

export type LibraryItem = {
  id: string
  name: string
  elements: SceneElement[]
  createdAt: number
}

export type Workspace = {
  id: string
  name: string
  ownerSub: string
  role: 'owner' | 'admin' | 'member' | 'viewer'
}

export type ApiKeyInfo = {
  id: string
  name: string
  prefix: string
  createdAt: number
  lastUsedAt: number | null
}

export type ActivityLog = {
  id: string
  actorName: string
  action: string
  target: string
  createdAt: number
}

export type WorkspaceData = {
  workspace: Workspace
  workspaces: Workspace[]
  members: WorkspaceMember[]
  invites: Invite[]
  collections: Collection[]
  scenes: SceneMeta[]
  libraries: LibraryItem[]
  settings: WorkspaceSettings
}

export type WorkspaceSettings = {
  theme: Theme
  gridSize: number | null
}
