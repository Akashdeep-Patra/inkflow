import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  Arrowhead,
  ArrowType,
  FillStyle,
  FontFamily,
  FontStyle,
  FontWeight,
  LibraryItem,
  SceneElement,
  SceneMeta,
  Session,
  StrokeStyle,
  WorkspaceData,
} from '../../shared/types'
import { api, ApiError } from '../api'
import {
  BACKGROUND_COLORS,
  STROKE_COLORS,
  newElement,
  templateFlow,
  templateWelcome,
} from '../lib/factory'
import {
  boundsOf,
  elementAt,
  elementBounds,
  elementsInBounds,
  handleAt,
  hitElement,
  nearestShape,
  normalizeBox,
  resizeArrowPoint,
  resizeElement,
  snapToGrid,
  type Handle,
} from '../lib/geometry'
import { adaptiveInk, download, renderElement, renderSceneSvg, sceneThumbnail, wrapText } from '../lib/render'
import { buildSceneExport, copyImageToClipboard, exportJson, exportJpeg, exportPdf, exportPng, exportSvg, exportWebp, slideGroups, type SceneExportFormat } from '../lib/export'
import { parseMermaid, textToDiagram, wireframeToCode } from '../lib/diagram'
import { randomUuid } from '../lib/ids'
import {
  alignElements,
  applyElementPatch,
  deleteElements,
  distributeElements,
  duplicateElements,
  elementFromInput,
  importSceneElements,
  moveElements,
  reorderElements,
  resizeElements,
  rotateElements,
} from '../lib/agentOps'
import { useAgentScope, type AgentHandlers } from '../lib/agentBridge'
import { ColorPicker } from './ColorPicker'
import {
  Check,
  ChevronDown,
  Lock,
  LockOpen,
  Map as MapIcon,
  Menu as MenuIcon,
  Minus,
  Plus,
  Redo2,
  Scan,
  Share2,
  Undo2,
} from 'lucide-react'
import { FONTS, fontStack } from '../lib/fonts'
import {
  DEFAULT_MORE_TOOL,
  KEY_TO_TOOL,
  MORE_TOOLS,
  PRIMARY_TOOLS,
  TOOL_BY_ID,
  TOOL_DEFS,
  isMoreTool,
  type Tool,
} from '../lib/tools'
import { Menu } from './Menu'
import { activeIsWritable, isWritableElement, overlayOpen, shouldBailCanvasKeys } from '../lib/keyboard'
import { canvasBackground, cssToken } from '../lib/theme'
import { useTheme } from '../lib/useTheme'
import { useBooleanPreference, useStringPreference } from '../lib/hooks'
import { kindForMessage, useSnackbarStore } from '../store/snackbar'
import { Icon } from './Icon'
import { LibraryPanel } from './LibraryPanel'
import { ScenePreview } from './ScenePreview'
import { IconButton } from './IconButton'
import { CommandPalette, type Command } from './CommandPalette'
import { EditorSkeleton } from './Skeleton'
import { CommentsPanel } from './CommentsPanel'
import { ShareDialog } from './ShareDialog'
import { PresenceBar, activityLabel } from './PresenceBar'
import { UserAvatar } from './UserAvatar'
import { avatarColor } from '../collab/avatar'
import {
  claimFor,
  createInvite,
  forgetHostSession,
  hostSessionFor,
  invitesFor,
  inviteUrl,
  rememberHostSession,
  revokeInvite,
  sessionInfo,
  shareBaseFor,
  startLiveSession,
  type LiveInvite,
} from '../collab/session'
import { hostKeyFor } from '../collab/hostKeyStore'
import { applyOps } from '../collab/ops'
import type { KeyPairJwk } from '../collab/keys'
import { useCollab } from '../collab/useCollab'
import { Input } from './Input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog'
import { Modal } from './ui/modal'
import { Toggle } from './ui/toggle'
import { Button } from './ui/button'
import { Tooltip } from './Tooltip'

type Props = {
  sceneId: string
  session: Session
  workspace: WorkspaceData | null
  token?: string
  /** The named invite from `/l/<token>?k=…`. One browser per invite. */
  seat?: string
  onExit: () => void
  onSceneChanged?: (scene: SceneMeta) => void
}

type View = { scrollX: number; scrollY: number; zoom: number }

/**
 * Every editor command has an id. The record below uses this union, so a new
 * id fails the type check until it is fully described. The command palette is
 * built from that record, which keeps the UI and the palette in step.
 */
type EditorActionId =
  | 'theme'
  | 'zoomIn'
  | 'zoomOut'
  | 'zoomFit'
  | 'grid'
  | 'properties'
  | 'minimap'
  | 'zen'
  | 'fullscreen'
  | 'undo'
  | 'redo'
  | 'copy'
  | 'cut'
  | 'paste'
  | 'duplicate'
  | 'deleteSelection'
  | 'selectAll'
  | 'lockSelection'
  | 'lockScene'
  | 'bringToFront'
  | 'sendToBack'
  | 'moveForward'
  | 'moveBackward'
  | 'export'
  | 'exportJson'
  | 'copyImage'
  | 'copyJson'
  | 'share'
  | 'comments'
  | 'library'
  | 'saveLibrary'
  | 'present'
  | 'help'
  | 'renameScene'
  | 'toggleFavorite'
  | 'deleteScene'
  | 'importScene'
  | 'templateWelcome'
  | 'templateFlow'
  | 'back'

type EditorActionDef = {
  id: EditorActionId
  label: string
  hint: string
  keywords: string
  shortcut?: string
  icon: string
  group: string
  action: () => void
}
type Gesture =
  | { kind: 'pan'; startX: number; startY: number; scrollX: number; scrollY: number }
  | { kind: 'move'; start: { x: number; y: number }; base: SceneElement[]; ids: string[]; moved: boolean; erased?: boolean }
  | { kind: 'draw'; start: { x: number; y: number }; id: string }
  | { kind: 'resize'; handle: Handle; start: { x: number; y: number }; base: SceneElement[]; id: string; arrowEnd?: 'start' | 'end' }
  | { kind: 'bend'; id: string; index: number }
  | { kind: 'select'; start: { x: number; y: number }; current: { x: number; y: number }; erased?: boolean }
  | { kind: 'laser'; points: Array<{ x: number; y: number }> }
  | { kind: 'lasso'; points: Array<{ x: number; y: number }> }

const DEFAULT_STATE = {
  currentItemStrokeColor: '#1e1e1e',
  currentItemBackgroundColor: 'transparent',
  currentItemFillStyle: 'hachure' as FillStyle,
  currentItemStrokeWidth: 2,
  currentItemStrokeStyle: 'solid' as StrokeStyle,
  currentItemRoughness: 1,
  currentItemOpacity: 100,
  currentItemFontFamily: 'caveat' as FontFamily,
  currentItemFontSize: 20,
  currentItemFontWeight: 'normal' as FontWeight,
  currentItemFontStyle: 'normal' as FontStyle,
  currentItemLetterSpacing: 0,
  currentItemLineHeight: 1.25,
  currentItemHachureGap: 0,
  currentItemTextAlign: 'center' as 'left' | 'center' | 'right',
  currentItemStartArrowhead: 'none' as Arrowhead,
  currentItemEndArrowhead: 'arrow' as Arrowhead,
  currentItemArrowType: 'sharp' as ArrowType,
  currentItemRoundness: 0.6,
  viewBackgroundColor: '#ffffff',
}

const LIGHT_CANVAS_SWATCHES = ['#ffffff', '#fffdf7', '#fff6e2', '#ffeccb', '#f9e4cf', '#f2e6d5']
const DARK_CANVAS_SWATCHES = ['#1c1917', '#0c0a09', '#292524', '#1a1614', '#26201c', '#0f0d0b']
const LIGHT_CANVAS_DEFAULT = '#fffdf7'
const DARK_CANVAS_DEFAULT = '#1c1917'
const LIGHT_STROKE_DEFAULT = '#1e1e1e'
const DARK_STROKE_DEFAULT = '#e5e5e5'

/** Merge saved elements with the current defaults, and give text boxes that
 *  were saved nearly empty a workable width again. */
function prepareElements(list: SceneElement[], theme: 'light' | 'dark'): SceneElement[] {
  const background = theme === 'dark' ? DARK_CANVAS_DEFAULT : LIGHT_CANVAS_DEFAULT
  return list.map((el) => {
    const next = { ...newElement(el.type), ...el }
    if (next.type === 'text' && next.width < 40) next.width = 220
    return adaptiveInk(next, background)
  })
}

/** Live design-token colour. Components never hard-code a theme colour:
 *  they read it here, so one token change restyles every drawing aid. */
function tokenColor(name: string): string {
  return cssToken(name)
}

function perpendicularDistance(point: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) {
  const dx = b.x - a.x
  const dy = b.y - a.y
  if (dx === 0 && dy === 0) return Math.hypot(point.x - a.x, point.y - a.y)
  return Math.abs(dy * point.x - dx * point.y + b.x * a.y - b.y * a.x) / Math.hypot(dx, dy)
}

function rdpSimplify(points: { x: number; y: number }[], epsilon: number): { x: number; y: number }[] {
  if (points.length < 3) return points.slice()
  const first = points[0]
  const last = points[points.length - 1]
  let maxDist = 0
  let index = 0
  for (let i = 1; i < points.length - 1; i++) {
    const d = perpendicularDistance(points[i], first, last)
    if (d > maxDist) {
      maxDist = d
      index = i
    }
  }
  if (maxDist > epsilon) {
    const left = rdpSimplify(points.slice(0, index + 1), epsilon)
    const right = rdpSimplify(points.slice(index), epsilon)
    return left.slice(0, -1).concat(right)
  }
  return [first, last]
}

function detectShapeFromFreedraw(el: SceneElement): SceneElement | null {
  const pts = el.points ?? []
  if (pts.length < 8) return null
  const xs = pts.map((p) => p.x)
  const ys = pts.map((p) => p.y)
  const minX = Math.min(...xs)
  const maxX = Math.max(...xs)
  const minY = Math.min(...ys)
  const maxY = Math.max(...ys)
  const w = maxX - minX
  const h = maxY - minY
  if (w < 12 || h < 12) return null
  const epsilon = Math.max(4, Math.max(w, h) * 0.06)
  const simp = rdpSimplify(pts, epsilon)
  const first = pts[0]
  const last = pts[pts.length - 1]
  const closed = Math.hypot(first.x - last.x, first.y - last.y) < Math.max(w, h) * 0.25
  const base: SceneElement = { ...el, updatedAt: Date.now(), version: el.version + 1 }
  if (closed) {
    if (simp.length <= 6) {
      const p0 = simp[0]
      const isRect = Math.abs(p0.x - minX) < w * 0.3 && Math.abs(p0.y - minY) < h * 0.3
      if (isRect) {
        return { ...base, type: 'rectangle', x: el.x + minX, y: el.y + minY, width: w, height: h, points: undefined }
      }
      return { ...base, type: 'diamond', x: el.x + minX, y: el.y + minY, width: w, height: h, points: undefined }
    }
    return { ...base, type: 'ellipse', x: el.x + minX, y: el.y + minY, width: w, height: h, points: undefined }
  }
  const start = pts[0]
  const end = pts[pts.length - 1]
  const straight = pts.every((p) => Math.abs((p.y - start.y) * (end.x - start.x) - (p.x - start.x) * (end.y - start.y)) < Math.max(w, h) * 8)
  if (straight) {
    return {
      ...base,
      type: 'arrow',
      x: el.x + start.x,
      y: el.y + start.y,
      width: Math.abs(end.x - start.x),
      height: Math.abs(end.y - start.y),
      points: [{ x: 0, y: 0 }, { x: end.x - start.x, y: end.y - start.y }],
      endArrowhead: 'arrow',
    }
  }
  return null
}

function pointInPolygon(point: { x: number; y: number }, polygon: Array<{ x: number; y: number }>) {
  let inside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x
    const yi = polygon[i].y
    const xj = polygon[j].x
    const yj = polygon[j].y
    const intersect = yi > point.y !== yj > point.y && point.x < ((xj - xi) * (point.y - yi)) / (yj - yi) + xi
    if (intersect) inside = !inside
  }
  return inside
}

function lassoHitsElement(el: SceneElement, polygon: Array<{ x: number; y: number }>) {
  const b = elementBounds(el)
  const corners = [
    { x: b.x, y: b.y },
    { x: b.x + b.width, y: b.y },
    { x: b.x + b.width, y: b.y + b.height },
    { x: b.x, y: b.y + b.height },
    { x: b.x + b.width / 2, y: b.y + b.height / 2 },
  ]
  return corners.some((corner) => pointInPolygon(corner, polygon))
}

export function Editor({ sceneId, session, workspace, token, seat, onExit, onSceneChanged }: Props) {
  const [elements, setElements] = useState<SceneElement[]>([])
  const [selected, setSelected] = useState<string[]>([])
  const [tool, setTool] = useState<Tool>('select')
  const [storedMoreTool, setStoredMoreTool] = useStringPreference('lastMoreTool')
  const lastMoreTool: Tool = storedMoreTool && isMoreTool(storedMoreTool as Tool) ? (storedMoreTool as Tool) : DEFAULT_MORE_TOOL
  const [moreOpen, setMoreOpen] = useState(false)
  const [embedDraft, setEmbedDraft] = useState<{ x: number; y: number; url: string } | null>(null)
  const [snapToShape, setSnapToShape] = useState(false)
  const [zen, setZen] = useState(false)
  const [view, setView] = useState<View>({ scrollX: 0, scrollY: 0, zoom: 1 })
  const [style, setStyle] = useState(DEFAULT_STATE)
  const [theme, setTheme] = useTheme()
  const themeRef = useRef(theme)
  themeRef.current = theme

  useEffect(() => {
    setStyle((s) => {
      if (theme === 'dark' && s.currentItemStrokeColor.toLowerCase() === LIGHT_STROKE_DEFAULT) {
        return { ...s, currentItemStrokeColor: DARK_STROKE_DEFAULT }
      }
      if (theme === 'light' && s.currentItemStrokeColor.toLowerCase() === DARK_STROKE_DEFAULT) {
        return { ...s, currentItemStrokeColor: LIGHT_STROKE_DEFAULT }
      }
      return s
    })
    // Keep existing canvas elements legible when the theme changes.
    const paintedCanvas = theme === 'dark' ? DARK_CANVAS_DEFAULT : LIGHT_CANVAS_DEFAULT
    setElements((prev) => prev.map((el) => adaptiveInk(el, paintedCanvas)))
  }, [theme])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault()
        setPaletteOpen((v) => !v)
      }
      if (e.key === '?' && !isWritableElement(e.target) && !activeIsWritable()) {
        e.preventDefault()
        setDocsOpen(true)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])
  const [grid, setGrid] = useState<number | null>(null)
  const [title, setTitle] = useState('Untitled')
  const [status, setStatus] = useState<'saved' | 'saving' | 'error' | 'loading'>('loading')
  const [error, setError] = useState('')
  const [readOnly, setReadOnly] = useState(false)
  const [sessionEnded, setSessionEnded] = useState(false)
  const [invites, setInvites] = useState<LiveInvite[]>([])
  // One switch freezes the whole scene: no draw, move, resize, style, delete
  // or undo until it is turned off again.
  const [sceneLocked, setSceneLocked] = useState(false)
  const [version, setVersion] = useState(1)
  const [menuOpen, setMenuOpen] = useState(false)
  const [panel, setPanel] = useState<'none' | 'library' | 'comments' | 'share' | 'export' | 'help'>('none')
  const [libraries, setLibraries] = useState<LibraryItem[]>(() => workspace?.libraries ?? [])
  const [savePrompt, setSavePrompt] = useState<{ name: string } | null>(null)
  useEffect(() => {
    if (workspace?.libraries) setLibraries(workspace.libraries)
  }, [workspace])
  useEffect(() => {
    let live = true
    void api
      .libraries()
      .then((result) => live && setLibraries(result.libraries))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)
  useEffect(() => {
    const onChange = () => setIsFullscreen(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])
  // Prevent browser-native zoom (pinch / ctrl+scroll) from leaking into the page.
  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) e.preventDefault()
    }
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length > 1) e.preventDefault()
    }
    const onGesture = (e: Event) => e.preventDefault()
    window.addEventListener('wheel', onWheel, { passive: false })
    window.addEventListener('touchmove', onTouchMove, { passive: false })
    window.addEventListener('gesturestart', onGesture)
    window.addEventListener('gesturechange', onGesture)
    window.addEventListener('gestureend', onGesture)
    return () => {
      window.removeEventListener('wheel', onWheel)
      window.removeEventListener('touchmove', onTouchMove)
      window.removeEventListener('gesturestart', onGesture)
      window.removeEventListener('gesturechange', onGesture)
      window.removeEventListener('gestureend', onGesture)
    }
  }, [])
  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen()
    else void document.documentElement.requestFullscreen().catch(() => {})
  }, [])
  const [docsOpen, setDocsOpen] = useState(false)
  const [presenting, setPresenting] = useState<{ slides: SceneElement[][]; index: number } | null>(null)
  const [editing, setEditing] = useState<{ id: string; value: string } | null>(null)
  const editingRef = useRef<{ id: string; value: string } | null>(null)
  editingRef.current = editing
  const [rubber, setRubber] = useState<{ x: number; y: number; width: number; height: number } | null>(null)
  const [laser, setLaser] = useState<Array<{ x: number; y: number }>>([])
  const [laserFading, setLaserFading] = useState(false)
  const laserFadeTimer = useRef<number | null>(null)
  const [lassoPoints, setLassoPoints] = useState<Array<{ x: number; y: number }>>([])
  const [collaborators, setCollaborators] = useState<Array<{ sub: string; name: string; x: number; y: number }>>([])
  type HistoryState = { past: SceneElement[][]; future: SceneElement[][] }
  const [history, setHistory] = useState<HistoryState>({
    past: [],
    future: [],
  })
  const [favorite, setFavorite] = useState(false)
  const [sceneComments, setSceneComments] = useState<Array<{ id: string; x: number; y: number; resolved: boolean; body: string }>>([])
  const [zoomMenu, setZoomMenu] = useState(false)
  const [showMinimap, setShowMinimap] = useState(false)
  const [showProperties, setShowProperties] = useBooleanPreference('showProperties', true)

  const elementsRef = useRef<SceneElement[]>([])
  const selectedRef = useRef<string[]>([])
  const viewRef = useRef(view)
  // Undo/redo stacks in a ref: one stable object both read and write. The old
  // code mutated state inside a state updater, which React may run twice —
  // one undo press could pop two entries and strand pixels on screen.
  const historyRef = useRef<HistoryState>({ past: [], future: [] })
  const gridRef = useRef<number | null>(null)
  const styleRef = useRef(style)
  const gestureRef = useRef<Gesture | null>(null)
  const wrapperRef = useRef<HTMLDivElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const spaceRef = useRef(false)
  const cursorRef = useRef({ x: 0, y: 0 })
  const clipboardRef = useRef<SceneElement[]>([])
  const lastThumbRef = useRef(0)
  const thumbMissingRef = useRef(false)
  const loadedRef = useRef(false)
  const hostKeyRef = useRef<KeyPairJwk | null>(null)
  const titleRef = useRef('Untitled')
  const saveTimer = useRef<number | null>(null)
  const localClipboard = useRef<string>('')
  const importInputRef = useRef<HTMLInputElement>(null)

  elementsRef.current = elements
  selectedRef.current = selected
  viewRef.current = view
  gridRef.current = grid
  styleRef.current = style
  titleRef.current = title

  const canEdit = !readOnly
  /** A guest in a live session never gets a copy: no export, no share, no
      library save, no clipboard picture. The scene lives in this tab only. */
  const guestSession = Boolean(token)
  const guestBlocked: EditorActionId[] = ['export', 'exportJson', 'copyImage', 'copyJson', 'share', 'saveLibrary']

  const activateTool = useCallback((id: Tool) => {
    setTool(id)
    setMoreOpen(false)
    if (isMoreTool(id)) setStoredMoreTool(id)
    if (id !== 'select') setSelected([])
  }, [])

  const flash = useCallback((message: string) => {
    useSnackbarStore.getState().push(kindForMessage(message), message)
  }, [])

  // Say once in a while that the scene is locked. A drag can try many
  // changes in a row, and a toast per change would bury the canvas.
  const lockNoticeAt = useRef(0)
  const lockNotice = useCallback(() => {
    const now = Date.now()
    if (now - lockNoticeAt.current < 2500) return
    lockNoticeAt.current = now
    useSnackbarStore.getState().info('Scene is locked. Unlock it in the toolbar to make changes.')
  }, [])

  const setSceneLock = useCallback((next: boolean) => {
    setSceneLocked(next)
    useSnackbarStore
      .getState()
      .info(next ? 'Scene locked. Shapes cannot be changed.' : 'Scene unlocked.')
  }, [])

  const toggleSceneLock = useCallback(() => {
    setSceneLock(!sceneLocked)
  }, [sceneLocked, setSceneLock])
  const flashError = useCallback((message: string) => {
    useSnackbarStore.getState().error(message)
  }, [])
  const flashSuccess = useCallback((message: string) => {
    useSnackbarStore.getState().success(message)
  }, [])

  // ---- live session -------------------------------------------------------
  const collab = useCollab({
    name: token ? 'Guest' : 'Host',
    getElements: () => elementsRef.current,
    getContent: () => ({
      elements: elementsRef.current,
      appState: { ...styleRef.current, viewBackgroundColor: styleRef.current.viewBackgroundColor, theme, gridSize: grid },
    }),
    onRemoteOps: (ops) => {
      const next = applyOps(elementsRef.current, ops)
      elementsRef.current = next
      setElements(next)
      return next
    },
    onSnapshot: (content) => {
      const next = prepareElements(content.elements, theme)
      elementsRef.current = next
      setElements(next)
      const background = content.appState?.viewBackgroundColor
      if (typeof background === 'string') setStyle((s) => ({ ...s, viewBackgroundColor: background }))
    },
    onEnd: () => {
      setSessionEnded(true)
      if (token) {
        elementsRef.current = []
        setElements([])
        setSelected([])
      }
    },
  })
  const {
    start: startCollab,
    end: endCollab,
    notify: notifyCollab,
    setCursor: sendCursor,
    takeHost,
  } = collab

  // ---- load ---------------------------------------------------------------
  useEffect(() => {
    let live = true
    loadedRef.current = false
    setStatus('loading')
    void (async () => {
      try {
        if (token) {
          // A guest gets the scene from the session object, never from disk.
          setTitle('Live scene')
          startCollab(token, undefined, seat)
          setStatus('saved')
        } else {
          const data = await api.scene(sceneId)
          if (!live) return
          setElements(
            data.scene.content.elements.length
              ? prepareElements(data.scene.content.elements, theme)
              : templateWelcome().map((el) => adaptiveInk(el, theme === 'dark' ? DARK_CANVAS_DEFAULT : LIGHT_CANVAS_DEFAULT)),
          )
          setTitle(data.scene.title)
          setFavorite(data.scene.favorite)
          setVersion(data.scene.version)
          setReadOnly(!data.canEdit)
          const app = data.scene.content.appState
          if (app && typeof app === 'object') {
            setStyle((s) => ({ ...s, ...app, ...(app.theme ? {} : {}) }) as typeof DEFAULT_STATE)
            setStyle((s) => {
              const next = app.viewBackgroundColor ? { ...s, viewBackgroundColor: app.viewBackgroundColor as string } : s
              if (theme === 'dark' && (next.currentItemStrokeColor || '').toLowerCase() === LIGHT_STROKE_DEFAULT) return { ...next, currentItemStrokeColor: DARK_STROKE_DEFAULT }
              if (theme === 'light' && (next.currentItemStrokeColor || '').toLowerCase() === DARK_STROKE_DEFAULT) return { ...next, currentItemStrokeColor: LIGHT_STROKE_DEFAULT }
              return next
            })
            if (app.gridSize !== undefined) setGrid(app.gridSize)
          }
          setStatus('saved')
          thumbMissingRef.current = !data.scene.thumbnail
          // Only the tab that started a session keeps this token, so a reload
          // resumes the room and a second tab never takes it over.
          const remembered = hostSessionFor(sceneId)
          if (remembered) {
            try {
              const info = await sessionInfo(remembered)
              if (info.live) {
                const key = await hostKeyFor(workspace?.workspace.id ?? 'local')
                hostKeyRef.current = key
                startCollab(remembered, key)
              } else {
                forgetHostSession(sceneId)
              }
            } catch {
              forgetHostSession(sceneId)
            }
          }
        }
        loadedRef.current = true
      } catch (e) {
        if (!live) return
        setStatus('error')
        setError(e instanceof Error ? e.message : 'Could not open this scene.')
      }
    })()
    return () => {
      live = false
      if (token) collab.stop()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sceneId, startCollab, theme, token])

  // A guest learns its rights from the session, not from the link.
  useEffect(() => {
    if (!token || !collab.session) return
    setReadOnly(collab.session.permission !== 'edit' || collab.hostAway)
    loadedRef.current = true
    setStatus('saved')
  }, [collab.hostAway, collab.session, token])

  // A guest that takes the host seat signs with its own key from then on.
  useEffect(() => {
    if (collab.session?.role === 'host' && collab.session.keyPair) {
      hostKeyRef.current = collab.session.keyPair
    }
  }, [collab.session])

  // Send local changes into the session. Remote changes move the shadow
  // first, so they are never echoed back as a new edit.
  useEffect(() => {
    if (collab.status !== 'live' && collab.status !== 'reconnecting') return
    // While the host is away, edits are paused and would be dropped.
    if (collab.hostAway) return
    notifyCollab(elements)
  }, [elements, collab.hostAway, collab.status, notifyCollab])

  const toolRef = useRef<Tool>(tool)
  useEffect(() => {
    toolRef.current = tool
  }, [tool])

  // Peer cursors use the same world transform as the canvas.
  useEffect(() => {
    const node = wrapperRef.current
    if (!node || !collab.session) return
    const onMove = (event: PointerEvent) => {
      const rect = node.getBoundingClientRect()
      const v = viewRef.current
      sendCursor(
        (event.clientX - rect.left) / v.zoom + v.scrollX,
        (event.clientY - rect.top) / v.zoom + v.scrollY,
        toolRef.current,
      )
    }
    node.addEventListener('pointermove', onMove)
    return () => node.removeEventListener('pointermove', onMove)
  }, [collab.session, sendCursor])

  // Named invites rest in this browser; the tokens never reach the server.
  useEffect(() => {
    setInvites(collab.token && !token ? invitesFor(collab.token) : [])
  }, [collab.token, token])

  const addInvite = useCallback(
    async (name: string) => {
      if (!collab.token || !hostKeyRef.current) throw new Error('Start a live session first.')
      const invite = await createInvite(collab.token, hostKeyRef.current, name)
      setInvites((list) => [...list.filter((row) => row.seat !== invite.seat), invite])
      return { ...invite, url: inviteUrl(collab.token, invite.seat) }
    },
    [collab.token],
  )

  const removeInvite = useCallback(
    async (inviteSeat: string) => {
      if (!collab.token || !hostKeyRef.current) return
      await revokeInvite(collab.token, hostKeyRef.current, inviteSeat)
      setInvites((list) => list.filter((row) => row.seat !== inviteSeat))
    },
    [collab.token],
  )

  const startSession = useCallback(
    async (permission: 'view' | 'edit', ttlMinutes?: number) => {
      const content = {
        elements: elementsRef.current,
        appState: { ...styleRef.current, viewBackgroundColor: styleRef.current.viewBackgroundColor, theme, gridSize: grid },
      }
      const session = await startLiveSession({
        sceneId,
        workspaceId: workspace?.workspace.id ?? 'local',
        permission,
        content,
        ttlMinutes,
      })
      rememberHostSession(sceneId, session.token)
      hostKeyRef.current = session.keyPair
      startCollab(session.token, session.keyPair)
      return {
        token: session.token,
        url: session.url,
        shareBaseUrl: session.shareBaseUrl,
        tunnel: session.tunnel,
        permission: session.permission,
        expiresAt: session.expiresAt,
      }
    },
    [grid, sceneId, startCollab, theme, workspace],
  )

  const endSession = useCallback(async () => {
    await endCollab()
    forgetHostSession(sceneId)
    setSessionEnded(false)
  }, [endCollab, sceneId])

  const takeOver = useCallback(async () => {
    await takeHost()
    flashSuccess('You are the host now.')
  }, [takeHost, flashSuccess])

  // ---- autosave -----------------------------------------------------------
  const persist = useCallback(
    async (next: SceneElement[], nextTitle: string, background: string, forceThumb = false) => {
      if (readOnly || token || !loadedRef.current) return
      setStatus('saving')
      try {
        let thumb: string | null = null
        if (forceThumb || Date.now() - lastThumbRef.current > 6000) {
          // Baked with the theme colour, never the scene canvas colour.
          thumb = await sceneThumbnail(next, canvasBackground())
          if (thumb) lastThumbRef.current = Date.now()
        }
        const result = await api.updateScene(sceneId, {
          content: {
            elements: next,
            appState: {
              ...styleRef.current,
              viewBackgroundColor: background,
              theme,
              gridSize: grid,
            },
          },
          title: nextTitle,
          // Only send a thumbnail when one was made. Sending null would wipe the
          // saved picture on every fast save.
          ...(thumb ? { thumbnail: thumb } : {}),
          version,
        })
        setVersion(result.scene.version)
        setStatus('saved')
        onSceneChanged?.(result.scene)
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) {
          try {
            const fresh = await api.scene(sceneId)
            setVersion(fresh.scene.version)
            setStatus('saved')
            return
          } catch {
            /* ignore */
          }
        }
        setStatus('error')
        const saveError = e instanceof Error ? e.message : 'Could not save.'
        setError(saveError)
        useSnackbarStore.getState().error(`Could not save. ${saveError}`)
      }
    },
    [grid, onSceneChanged, readOnly, sceneId, theme, token, version],
  )

  // A new scene has no card thumbnail yet. Make one once the scene is open, so
  // the dashboard card never shows a blank picture. An empty scene still gets
  // a placeholder picture, so the card is never empty.
  useEffect(() => {
    if (status !== 'saved' || readOnly || token || !thumbMissingRef.current) return
    thumbMissingRef.current = false
    const timer = window.setTimeout(() => {
      void persist(elementsRef.current, titleRef.current, styleRef.current.viewBackgroundColor, true)
    }, 700)
    return () => window.clearTimeout(timer)
  }, [persist, readOnly, status, token])

  useEffect(() => {
    if (!loadedRef.current || readOnly) return
    if (saveTimer.current) window.clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(() => {
      void persist(elements, title, style.viewBackgroundColor)
    }, 900)
    return () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [elements, title, style.viewBackgroundColor, grid])


  // ---- element helpers ----------------------------------------------------
  const pushHistory = useCallback(() => {
    if (sceneLocked) return
    const snapshot = elementsRef.current.map((el) => ({
      ...el,
      points: el.points ? el.points.map((pt) => ({ ...pt })) : el.points,
    }))
    const nextHistory: HistoryState = {
      past: [...historyRef.current.past.slice(-59), snapshot],
      future: [],
    }
    historyRef.current = nextHistory
    setHistory(nextHistory)
  }, [sceneLocked])

  const commit = useCallback(
    (next: SceneElement[], record = true) => {
      if (sceneLocked) {
        lockNotice()
        return
      }
      if (record) pushHistory()
      elementsRef.current = next
      setElements(next)
    },
    [lockNotice, pushHistory, sceneLocked],
  )

  const patchSelected = useCallback(
    (patch: Partial<SceneElement>, record = true) => {
      const ids = new Set(selectedRef.current)
      if (!ids.size) return
      commit(
        elementsRef.current.map((el) =>
          // A locked shape is never restyled or moved. The one allowed
          // change is unlocking it: a patch that sets locked:false may
          // still apply to a locked shape, nothing else may.
          ids.has(el.id) && (!el.locked || patch.locked === false)
            ? { ...el, ...patch, updatedAt: Date.now(), version: el.version + 1 }
            : el,
        ),
        record,
      )
    },
    [commit],
  )

  const updateStyle = useCallback(
    (patch: Partial<typeof DEFAULT_STATE>) => {
      setStyle((s) => ({ ...s, ...patch }))
      if (!selectedRef.current.length) return
      const map: Partial<Record<keyof typeof DEFAULT_STATE, Partial<SceneElement>>> = {
        currentItemStrokeColor: { strokeColor: patch.currentItemStrokeColor },
        currentItemBackgroundColor: { backgroundColor: patch.currentItemBackgroundColor },
        currentItemFillStyle: { fillStyle: patch.currentItemFillStyle },
        currentItemStrokeWidth: { strokeWidth: patch.currentItemStrokeWidth },
        currentItemStrokeStyle: { strokeStyle: patch.currentItemStrokeStyle },
        currentItemRoughness: { roughness: patch.currentItemRoughness },
        currentItemOpacity: { opacity: patch.currentItemOpacity },
        currentItemFontFamily: { fontFamily: patch.currentItemFontFamily },
        currentItemFontSize: { fontSize: patch.currentItemFontSize },
        currentItemFontWeight: { fontWeight: patch.currentItemFontWeight },
        currentItemFontStyle: { fontStyle: patch.currentItemFontStyle },
        currentItemLetterSpacing: { letterSpacing: patch.currentItemLetterSpacing },
        currentItemLineHeight: { lineHeight: patch.currentItemLineHeight },
        currentItemHachureGap: { hachureGap: patch.currentItemHachureGap },
        currentItemTextAlign: { textAlign: patch.currentItemTextAlign },
        currentItemStartArrowhead: { startArrowhead: patch.currentItemStartArrowhead },
        currentItemEndArrowhead: { endArrowhead: patch.currentItemEndArrowhead },
        currentItemArrowType: { arrowType: patch.currentItemArrowType },
        currentItemRoundness: { roundness: patch.currentItemRoundness },
      }
      const elementPatch: Partial<SceneElement> = {}
      for (const key of Object.keys(patch) as Array<keyof typeof DEFAULT_STATE>) {
        Object.assign(elementPatch, map[key] ?? {})
      }
      patchSelected(elementPatch)
    },
    [patchSelected],
  )

  const deleteSelected = useCallback(() => {
    if (!selectedRef.current.length) return
    const ids = new Set(selectedRef.current)
    // Locked shapes are protected from deletion, like in Excalidraw.
    commit(elementsRef.current.filter((el) => el.locked || !ids.has(el.id)))
    setSelected([])
  }, [commit])

  const duplicateSelected = useCallback(() => {
    const ids = new Set(selectedRef.current)
    const copies = elementsRef.current
      .filter((el) => ids.has(el.id) && !el.locked)
      .map((el) => ({
        ...el,
        id: randomUuid(),
        x: el.x + 20,
        y: el.y + 20,
        locked: false,
        version: 1,
        updatedAt: Date.now(),
      }))
    if (!copies.length) return
    commit([...elementsRef.current, ...copies])
    setSelected(copies.map((el) => el.id))
  }, [commit])

  const shiftLayer = useCallback(
    (direction: 1 | -1) => {
      const ids = new Set(selectedRef.current)
      if (!ids.size) return
      const list = elementsRef.current.slice()
      const indices = list.map((el, index) => (ids.has(el.id) ? index : -1)).filter((index) => index >= 0)
      const order = direction === 1 ? indices.reverse() : indices
      for (const index of order) {
        if (list[index]?.locked) continue
        const target = index + direction
        if (target < 0 || target >= list.length) continue
        const current = list[index]!
        list[index] = list[target]!
        list[target] = current
      }
      commit(list)
    },
    [commit],
  )

  const toggleLock = useCallback(() => {
    const first = elementsRef.current.find((el) => selectedRef.current.includes(el.id))
    if (first) patchSelected({ locked: !first.locked })
  }, [patchSelected])

  const copySelected = useCallback(() => {
    clipboardRef.current = elementsRef.current.filter((el) => selectedRef.current.includes(el.id))
    localClipboard.current = JSON.stringify(clipboardRef.current)
    flashSuccess('Copied.')
  }, [flash])

  const pasteClipboard = useCallback(() => {
    if (!clipboardRef.current.length) return
    const copies = clipboardRef.current.map((el) => ({
      ...el,
      id: randomUuid(),
      x: el.x + 24,
      y: el.y + 24,
      version: 1,
      updatedAt: Date.now(),
    }))
    commit([...elementsRef.current, ...copies])
    setSelected(copies.map((el) => el.id))
    flashSuccess('Pasted.')
  }, [commit, flash])

  const undo = useCallback(() => {
    if (sceneLocked) {
      lockNotice()
      return
    }
    const h = historyRef.current
    const previous = h.past[h.past.length - 1]
    if (!previous) return
    const nextHistory: HistoryState = {
      past: h.past.slice(0, -1),
      future: [elementsRef.current.map((el) => ({ ...el })), ...h.future].slice(0, 60),
    }
    historyRef.current = nextHistory
    setHistory(nextHistory)
    elementsRef.current = previous
    setElements(previous)
  }, [lockNotice, sceneLocked])

  const redo = useCallback(() => {
    if (sceneLocked) {
      lockNotice()
      return
    }
    const h = historyRef.current
    const next = h.future[0]
    if (!next) return
    const nextHistory: HistoryState = {
      past: [...h.past, elementsRef.current.map((el) => ({ ...el }))],
      future: h.future.slice(1),
    }
    historyRef.current = nextHistory
    setHistory(nextHistory)
    elementsRef.current = next
    setElements(next)
  }, [lockNotice, sceneLocked])

  // ---- coordinate helpers -------------------------------------------------
  const toWorld = useCallback((clientX: number, clientY: number) => {
    const rect = wrapperRef.current?.getBoundingClientRect()
    const v = viewRef.current
    if (!rect) return { x: 0, y: 0 }
    return {
      x: (clientX - rect.left) / v.zoom + v.scrollX,
      y: (clientY - rect.top) / v.zoom + v.scrollY,
    }
  }, [])

  const toScreen = useCallback((x: number, y: number) => {
    const v = viewRef.current
    return { x: (x - v.scrollX) * v.zoom, y: (y - v.scrollY) * v.zoom }
  }, [])

  const zoomTo = useCallback(
    (nextZoom: number, anchor?: { x: number; y: number }) => {
      const rect = wrapperRef.current?.getBoundingClientRect()
      const v = viewRef.current
      const screen = anchor ?? { x: (rect?.width ?? 800) / 2, y: (rect?.height ?? 600) / 2 }
      const world = { x: screen.x / v.zoom + v.scrollX, y: screen.y / v.zoom + v.scrollY }
      const zoom = Math.min(8, Math.max(0.1, nextZoom))
      setView({
        zoom,
        scrollX: world.x - screen.x / zoom,
        scrollY: world.y - screen.y / zoom,
      })
    },
    [],
  )

  const fitToContent = useCallback(() => {
    const bounds = boundsOf(elementsRef.current)
    const rect = wrapperRef.current?.getBoundingClientRect()
    if (!bounds || !rect) return
    const pad = 64
    const zoom = Math.min(2, Math.max(0.15, Math.min(rect.width / (bounds.width + pad * 2), rect.height / (bounds.height + pad * 2))))
    setView({
      zoom,
      scrollX: bounds.x - (rect.width / zoom - bounds.width) / 2,
      scrollY: bounds.y - (rect.height / zoom - bounds.height) / 2,
    })
  }, [])

  // ---- creation -----------------------------------------------------------
  const createElementAt = useCallback(
    (type: Tool, point: { x: number; y: number }) => {
      const s = styleRef.current
      const base = newElement(type === 'image' ? 'image' : (type as SceneElement['type']), {
        x: snapToGrid(point.x, gridRef.current),
        y: snapToGrid(point.y, gridRef.current),
        strokeColor: s.currentItemStrokeColor,
        backgroundColor: type === 'text' ? 'transparent' : s.currentItemBackgroundColor,
        fillStyle: s.currentItemFillStyle,
        strokeWidth: s.currentItemStrokeWidth,
        strokeStyle: s.currentItemStrokeStyle,
        roughness: s.currentItemRoughness,
        opacity: s.currentItemOpacity,
        fontSize: s.currentItemFontSize,
        fontFamily: s.currentItemFontFamily,
        fontWeight: s.currentItemFontWeight,
        fontStyle: s.currentItemFontStyle,
        letterSpacing: s.currentItemLetterSpacing,
        lineHeight: s.currentItemLineHeight,
        hachureGap: s.currentItemHachureGap,
        textAlign: s.currentItemTextAlign,
        startArrowhead: s.currentItemStartArrowhead,
        endArrowhead: type === 'arrow' ? s.currentItemEndArrowhead : 'none',
        arrowType: s.currentItemArrowType,
        roundness: s.currentItemRoundness,
        width: 0,
        height: 0,
      })
      if (type === 'text') {
        base.width = 220
        base.height = s.currentItemFontSize * 1.4
        base.text = ''
        base.textAlign = 'left'
      }
      if (type === 'stickynote') {
        base.width = 180
        base.height = 180
        base.text = ''
        // A note always has a paper colour, even when the current fill is
        // transparent.
        if (!base.backgroundColor || base.backgroundColor === 'transparent') base.backgroundColor = '#ffec99'
        base.fillStyle = 'solid'
      }
      if (type === 'arrow' || type === 'line') {
        base.points = [{ x: 0, y: 0 }]
      }
      if (type === 'freedraw') base.points = [{ x: 0, y: 0 }]
      if (type === 'frame') {
        base.width = 0
        base.height = 0
      }
      commit([...elementsRef.current, base])
      setSelected([base.id])
      // A text box is placed with a click, not dragged out. Starting a draw
      // gesture here would resize it to the pointer movement (often 0 wide).
      if (type !== 'text' && type !== 'stickynote') gestureRef.current = { kind: 'draw', start: point, id: base.id }
      return base
    },
    [commit],
  )

  // ---- pointer handling ---------------------------------------------------
  const beginTextEdit = useCallback((element: SceneElement) => {
    setEditing({ id: element.id, value: element.text ?? '' })
  }, [])

  const autoSizeText = useCallback((id: string, text: string) => {
    const el = elementsRef.current.find((item) => item.id === id)
    if (!el) return
    const fontSize = el.fontSize ?? 20
    const width = el.type === 'text' ? (el.width < 40 ? 220 : el.width) : el.width
    const lines = wrapText(text, Math.max(width - 16, fontSize * 2), el)
    const height = Math.max(fontSize * 1.4, lines.length * fontSize * (el.lineHeight ?? 1.25))
    commit(
      elementsRef.current.map((item) =>
        item.id === id
          ? {
              ...item,
              text,
              height: item.type === 'text' ? height : item.height,
              width: item.type === 'text' ? width : item.width,
            }
          : item,
      ),
      false,
    )
  }, [commit])

  const finishText = useCallback((valueOverride?: string) => {
    // The blur event passes its own event object. Ignore it: only a real
    // text value (or the stored draft) may finish an edit. Read the ref and
    // clear it at once, so a blur that lands in the same tick as a canvas
    // click cannot finish the same edit twice.
    const current = editingRef.current
    if (!current) return
    const value = typeof valueOverride === 'string' ? valueOverride : current.value
    editingRef.current = null
    const el = elementsRef.current.find((item) => item.id === current.id)
    if (el && value.trim()) {
      pushHistory()
      autoSizeText(current.id, value)
    } else if (el && !value.trim() && el.type === 'text') {
      // An empty standalone text box is removed. An emptied label on a
      // shape or arrow keeps the shape — only its text is cleared.
      commit(elementsRef.current.filter((item) => item.id !== current.id))
      setSelected([])
    } else if (el && !value.trim()) {
      pushHistory()
      commit(
        elementsRef.current.map((item) => (item.id === current.id ? { ...item, text: '' } : item)),
        false,
      )
    }
    setEditing(null)
    // The Text tool stays active while its box is open. Only now, when the
    // edit ends, does the tool go back to Selection. A tool the user picked
    // in the meantime (a toolbar click fires blur first, then its own
    // click) is left alone.
    setTool((prev) => (prev === 'text' || prev === 'stickynote' ? 'select' : prev))
  }, [autoSizeText, commit, pushHistory])
  const finishTextRef = useRef(finishText)
  finishTextRef.current = finishText

  const onPointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (presenting) return
      if (event.button === 2) return
      // A click inside the text editor only moves the caret. Without this the
      // canvas would end the edit and the box would close as you click it.
      if ((event.target as HTMLElement | null)?.tagName === 'TEXTAREA') return
      const world = toWorld(event.clientX, event.clientY)
      cursorRef.current = world
      try {
        wrapperRef.current?.setPointerCapture(event.pointerId)
      } catch {
        /* synthetic or already released pointer */
      }
      const v = viewRef.current
      const panning = tool === 'hand' || spaceRef.current || event.button === 1
      if (panning) {
        gestureRef.current = {
          kind: 'pan',
          startX: event.clientX,
          startY: event.clientY,
          scrollX: v.scrollX,
          scrollY: v.scrollY,
        }
        return
      }
      // A locked scene can still be panned, selected and zoomed. Nothing on
      // it can change until the lock is off.
      if (sceneLocked) {
        const picked = elementAt(elementsRef.current, world, v.zoom)
        setSelected(picked ? [picked.id] : [])
        gestureRef.current = null
        if (tool !== 'select') lockNotice()
        return
      }
      // Clicking the canvas ends a text edit. Stop the browser from moving
      // focus too: that blur would close the box before the click lands.
      // The click itself then acts as a Selection click, so it can still
      // pick or move a shape in the same press.
      const wasEditing = !!editing
      if (wasEditing) {
        event.preventDefault()
        finishText()
      }
      const activeTool: Tool = wasEditing && tool === 'text' ? 'select' : tool
      if (readOnly) {
        const element = elementAt(elementsRef.current, world, v.zoom)
        setSelected(element ? [element.id] : [])
        if (element) {
          gestureRef.current = {
            kind: 'move',
            start: world,
            base: elementsRef.current.map((el) => ({ ...el })),
            ids: [element.id],
            moved: false,
          }
        }
        return
      }
      if (tool === 'bucket') {
        const target = elementAt(elementsRef.current, world, v.zoom)
        if (!target) {
          flash('Click a shape to fill it.')
          return
        }
        if (target.type === 'text' || target.type === 'arrow' || target.type === 'line' || target.type === 'freedraw') {
          flash('Bucket fill works on boxes, ellipses, diamonds and frames.')
          return
        }
        const current = styleRef.current.currentItemBackgroundColor
        const fill = current && current !== 'transparent' ? current : cssToken('--fill-default') || '#ffec99'
        pushHistory()
        commit(
          elementsRef.current.map((el) =>
            el.id === target.id
              ? { ...el, backgroundColor: fill, fillStyle: 'solid', updatedAt: Date.now(), version: el.version + 1 }
              : el,
          ),
          false,
        )
        flashSuccess('Filled.')
        return
      }
      if (tool === 'eraser') {
        const target = elementAt(elementsRef.current, world, v.zoom)
        // The first erased shape seeds the drag's one history entry. The
        // gesture carries the flag so pointermove continues the same entry
        // instead of pushing one per shape.
        if (target) {
          pushHistory()
          commit(elementsRef.current.filter((el) => el.id !== target.id), false)
        }
        gestureRef.current = { kind: 'select', start: world, current: world, erased: !!target }
        return
      }
      if (tool === 'laser') {
        if (laserFadeTimer.current) window.clearTimeout(laserFadeTimer.current)
        laserFadeTimer.current = null
        setLaserFading(false)
        gestureRef.current = { kind: 'laser', points: [world] }
        setLaser([world])
        return
      }
      if (tool === 'lasso') {
        gestureRef.current = { kind: 'lasso', points: [world] }
        setLassoPoints([world])
        if (!event.shiftKey) setSelected([])
        return
      }
      if (activeTool === 'select') {
        // resize handles of a single selection
        if (selectedRef.current.length === 1) {
          const el = elementsRef.current.find((item) => item.id === selectedRef.current[0])
          if (el) {
            if ((el.type === 'arrow' || el.type === 'line') && el.points?.length) {
              const start = { x: el.x + (el.points[0]?.x ?? 0), y: el.y + (el.points[0]?.y ?? 0) }
              const last = el.points[el.points.length - 1]!
              const end = { x: el.x + last.x, y: el.y + last.y }
              const r = 10 / v.zoom
              if (Math.hypot(world.x - start.x, world.y - start.y) < r) {
                pushHistory()
                gestureRef.current = { kind: 'resize', handle: 'start', start: world, base: [el], id: el.id, arrowEnd: 'start' }
                return
              }
              if (Math.hypot(world.x - end.x, world.y - end.y) < r) {
                pushHistory()
                gestureRef.current = { kind: 'resize', handle: 'end', start: world, base: [el], id: el.id, arrowEnd: 'end' }
                return
              }
            }
            // Bend points: drag an existing corner, or pull a new one out of
            // the middle of a segment. This is how a straight arrow becomes a
            // curved or elbow arrow.
            if ((el.type === 'arrow' || el.type === 'line') && el.points && el.points.length >= 2) {
              const grab = 9 / v.zoom
              for (let i = 1; i < el.points.length - 1; i++) {
                const spot = { x: el.x + el.points[i]!.x, y: el.y + el.points[i]!.y }
                if (Math.hypot(world.x - spot.x, world.y - spot.y) < grab) {
                  pushHistory()
                  gestureRef.current = { kind: 'bend', id: el.id, index: i }
                  return
                }
              }
              for (let i = 0; i < el.points.length - 1; i++) {
                const a = el.points[i]!
                const b = el.points[i + 1]!
                const mid = { x: el.x + (a.x + b.x) / 2, y: el.y + (a.y + b.y) / 2 }
                if (Math.hypot(world.x - mid.x, world.y - mid.y) < grab) {
                  pushHistory()
                  const points = [...el.points]
                  points.splice(i + 1, 0, { x: mid.x - el.x, y: mid.y - el.y })
                  commit(
                    elementsRef.current.map((item) =>
                      item.id === el.id ? { ...item, points, updatedAt: Date.now(), version: item.version + 1 } : item,
                    ),
                    false,
                  )
                  gestureRef.current = { kind: 'bend', id: el.id, index: i + 1 }
                  return
                }
              }
            }
            if (el.type !== 'arrow' && el.type !== 'line') {
              const handle = handleAt(elementBounds(el), world, v.zoom)
              if (handle) {
                pushHistory()
                gestureRef.current = { kind: 'resize', handle, start: world, base: [el], id: el.id }
                return
              }
            }
          }
        }
        const target = elementAt(elementsRef.current, world, v.zoom)
        if (target) {
          let ids = selectedRef.current
          if (event.shiftKey) {
            ids = ids.includes(target.id) ? ids.filter((id) => id !== target.id) : [...ids, target.id]
          } else if (!ids.includes(target.id)) {
            ids = [target.id]
          }
          setSelected(ids)
          gestureRef.current = {
            kind: 'move',
            start: world,
            base: elementsRef.current.map((el) => ({ ...el })),
            ids,
            moved: false,
          }
          return
        }
        if (!event.shiftKey) setSelected([])
        // A locked shape cannot be dragged. A click on it must still select
        // it, though, or its Unlock button can never be reached again.
        const locked = [...elementsRef.current]
          .reverse()
          .find((el) => el.locked && hitElement(el, world, v.zoom))
        if (locked) {
          setSelected([locked.id])
          gestureRef.current = null
          return
        }
        gestureRef.current = { kind: 'select', start: world, current: world }
        return
      }
      if (tool === 'image') {
        const input = document.createElement('input')
        input.type = 'file'
        input.accept = 'image/*'
        input.onchange = () => {
          const file = input.files?.[0]
          if (!file) return
          const reader = new FileReader()
          reader.onload = () => {
            const image = new Image()
            image.onload = () => {
              const max = 500
              const ratio = Math.min(1, max / Math.max(image.width, image.height))
              const el = newElement('image', {
                x: world.x,
                y: world.y,
                width: image.width * ratio,
                height: image.height * ratio,
                imageUrl: String(reader.result),
                strokeColor: 'transparent',
              })
              commit([...elementsRef.current, el])
              setSelected([el.id])
            }
            image.src = String(reader.result)
          }
          reader.readAsDataURL(file)
        }
        input.click()
        return
      }
      if (tool === 'embed') {
        setEmbedDraft({ x: world.x, y: world.y, url: '' })
        return
      }
      if (activeTool === 'text' || activeTool === 'stickynote') {
        // Keep the Text tool while the box is open, like Excalidraw. The
        // tool returns to Selection only when the edit ends (finishText).
        // preventDefault stops this click from moving focus, which would
        // blur the new box shut before any text is typed.
        event.preventDefault()
        const el = createElementAt(activeTool, world)
        beginTextEdit(el)
        return
      }
      createElementAt(tool, world)
    },
    [beginTextEdit, commit, createElementAt, editing, finishText, flash, lockNotice, presenting, pushHistory, readOnly, sceneLocked, toWorld, tool],
  )

  const onPointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const world = toWorld(event.clientX, event.clientY)
      cursorRef.current = world
      const gesture = gestureRef.current
      if (!gesture) return
      if (gesture.kind === 'pan') {
        const v = viewRef.current
        setView({
          ...v,
          scrollX: gesture.scrollX - (event.clientX - gesture.startX) / v.zoom,
          scrollY: gesture.scrollY - (event.clientY - gesture.startY) / v.zoom,
        })
        return
      }
      if (gesture.kind === 'laser') {
        gesture.points.push(world)
        if (gesture.points.length > 240) gesture.points.splice(0, gesture.points.length - 240)
        setLaser([...gesture.points])
        return
      }
      if (gesture.kind === 'lasso') {
        gesture.points.push(world)
        setLassoPoints([...gesture.points])
        return
      }
      if (gesture.kind === 'select') {
        gesture.current = world
        if (tool === 'eraser' && !readOnly) {
          const target = elementAt(elementsRef.current, world, viewRef.current.zoom)
          if (target) {
            // One history entry for the whole drag, not one per shape hit.
            if (!gesture.erased) {
              pushHistory()
              gesture.erased = true
            }
            commit(elementsRef.current.filter((el) => el.id !== target.id), false)
          }
          return
        }
        const box = normalizeBox(gesture.start.x, gesture.start.y, world.x, world.y)
        setRubber(box)
        return
      }
      if (gesture.kind === 'move') {
        if (tool === 'eraser') {
          const target = elementAt(elementsRef.current, world, viewRef.current.zoom)
          if (target) {
            if (!gesture.erased) {
              pushHistory()
              gesture.erased = true
            }
            commit(elementsRef.current.filter((el) => el.id !== target.id), false)
          }
          return
        }
        let dx = world.x - gesture.start.x
        let dy = world.y - gesture.start.y
        if (event.shiftKey) {
          if (Math.abs(dx) > Math.abs(dy)) dy = 0
          else dx = 0
        }
        const ids = new Set(gesture.ids)
        const moved = gesture.base.map((el) =>
          ids.has(el.id) ? { ...el, x: el.x + dx, y: el.y + dy } : { ...el },
        )
        // keep bound arrow ends attached to moved shapes
        for (const el of moved) {
          if (el.type !== 'arrow' || !el.points?.length) continue
          if (el.startBinding && ids.has(el.startBinding)) {
            const target = moved.find((item) => item.id === el.startBinding)
            if (target) {
              const b = elementBounds(target)
              el.points[0] = { x: b.x + b.width / 2 - el.x, y: b.y + b.height / 2 - el.y }
            }
          }
          if (el.endBinding && ids.has(el.endBinding)) {
            const target = moved.find((item) => item.id === el.endBinding)
            if (target) {
              const b = elementBounds(target)
              el.points[el.points.length - 1] = { x: b.x + b.width / 2 - el.x, y: b.y + b.height / 2 - el.y }
            }
          }
        }
        if (!gesture.moved) pushHistory()
        gesture.moved = true
        elementsRef.current = moved
        setElements(moved)
        return
      }
      if (gesture.kind === 'bend') {
        const next = elementsRef.current.map((item) =>
          item.id === gesture.id && item.points
            ? {
                ...item,
                points: item.points.map((point, index) =>
                  index === gesture.index ? { x: world.x - item.x, y: world.y - item.y } : point,
                ),
                updatedAt: Date.now(),
              }
            : item,
        )
        elementsRef.current = next
        setElements(next)
        return
      }
      if (gesture.kind === 'draw') {
        const start = gesture.start
        const next = elementsRef.current.map((el) => {
          if (el.id !== gesture.id) return el
          // Text keeps its own size; it is placed with a click.
          if (el.type === 'text') return el
          if (el.type === 'arrow' || el.type === 'line') {
            let end = { x: world.x - start.x, y: world.y - start.y }
            if (event.shiftKey) {
              const angle = Math.atan2(end.y, end.x)
              const snapped = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4)
              const length = Math.hypot(end.x, end.y)
              end = { x: Math.cos(snapped) * length, y: Math.sin(snapped) * length }
            }
            return { ...el, width: Math.abs(end.x), height: Math.abs(end.y), points: [{ x: 0, y: 0 }, end] }
          }
          if (el.type === 'freedraw') {
            return { ...el, points: [...(el.points ?? []), { x: world.x - start.x, y: world.y - start.y }] }
          }
          const box = normalizeBox(start.x, start.y, world.x, world.y)
          return {
            ...el,
            x: box.x,
            y: box.y,
            width: box.width,
            height: box.height,
          }
        })
        elementsRef.current = next
        setElements(next)
        return
      }
      if (gesture.kind === 'resize') {
        const dx = world.x - gesture.start.x
        const dy = world.y - gesture.start.y
        const baseEl = gesture.base[0]
        if (!baseEl) return
        const next = elementsRef.current.map((el) => {
          if (el.id !== gesture.id) return el
          if (gesture.arrowEnd) return resizeArrowPoint(el, gesture.arrowEnd, world)
          const resized = resizeElement(el, gesture.handle, dx, dy, event.shiftKey)
          if (el.type !== 'arrow' && el.type !== 'line' && el.text) {
            return resized
          }
          return resized
        })
        elementsRef.current = next
        setElements(next)
      }
    },
    [commit, pushHistory, readOnly, toWorld, tool],
  )

  const onPointerUp = useCallback(() => {
    const gesture = gestureRef.current
    gestureRef.current = null
    setRubber(null)
    if (!gesture) return
    if (gesture.kind === 'lasso') {
      const poly = gesture.points
      if (poly.length >= 3) {
        const ids = elementsRef.current.filter((el) => !el.locked && lassoHitsElement(el, poly)).map((el) => el.id)
        setSelected(ids)
      }
      setLassoPoints([])
      return
    }
    if (gesture.kind === 'select') {
      const box = normalizeBox(gesture.start.x, gesture.start.y, gesture.current.x, gesture.current.y)
      if (box.width > 4 || box.height > 4) {
        const inside = elementsInBounds(elementsRef.current, box).filter((el) => !el.locked)
        setSelected(inside.map((el) => el.id))
      }
      return
    }
    if (gesture.kind === 'draw') {
      const el = elementsRef.current.find((item) => item.id === gesture.id)
      if (!el) return
      if (el.type === 'freedraw' && snapToShape && (el.points?.length ?? 0) > 8) {
        const detected = detectShapeFromFreedraw(el)
        if (detected) {
          const next = elementsRef.current.map((item) => (item.id === el.id ? detected : item))
          commit(next, false)
          setSelected([detected.id])
          setTool('select')
          return
        }
      }
      if ((el.type === 'arrow' || el.type === 'line') && el.points && el.points.length >= 2) {
        const last = el.points[el.points.length - 1]!
        const endWorld = { x: el.x + last.x, y: el.y + last.y }
        const startWorld = { x: el.x + (el.points[0]?.x ?? 0), y: el.y + (el.points[0]?.y ?? 0) }
        const endTarget = nearestShape(elementsRef.current, endWorld, el.id)
        const startTarget = nearestShape(elementsRef.current, startWorld, el.id)
        let nextEl = { ...el }
        if (endTarget) {
          nextEl.endBinding = endTarget.element.id
          const b = elementBounds(endTarget.element)
          const target = { x: b.x + b.width / 2, y: b.y + b.height / 2 }
          const dx = target.x - startWorld.x
          const dy = target.y - startWorld.y
          const length = Math.hypot(dx, dy) || 1
          const edge = {
            x: b.x + b.width / 2 - (dx / length) * Math.min(b.width / 2, b.height / 2),
            y: b.y + b.height / 2 - (dy / length) * Math.min(b.width / 2, b.height / 2),
          }
          nextEl.points = [{ x: 0, y: 0 }, { x: edge.x - el.x, y: edge.y - el.y }]
          nextEl.width = Math.abs(edge.x - el.x)
          nextEl.height = Math.abs(edge.y - el.y)
        }
        if (startTarget) {
          nextEl.startBinding = startTarget.element.id
          const b = elementBounds(startTarget.element)
          const target = { x: b.x + b.width / 2, y: b.y + b.height / 2 }
          const endPt = nextEl.points![nextEl.points!.length - 1]!
          const endWorld2 = { x: el.x + endPt.x, y: el.y + endPt.y }
          const dx = target.x - endWorld2.x
          const dy = target.y - endWorld2.y
          const length = Math.hypot(dx, dy) || 1
          const edge = {
            x: b.x + b.width / 2 - (dx / length) * Math.min(b.width / 2, b.height / 2),
            y: b.y + b.height / 2 - (dy / length) * Math.min(b.width / 2, b.height / 2),
          }
          nextEl.points = [
            { x: edge.x - el.x, y: edge.y - el.y },
            endPt,
          ]
        }
        commit(
          elementsRef.current.map((item) => (item.id === el.id ? nextEl : item)),
          false,
        )
      }
      if (el.type !== 'text' && el.width < 6 && el.height < 6) {
        const fallback = el.type === 'arrow' || el.type === 'line' ? 160 : el.type === 'frame' ? 320 : 160
        commit(
          elementsRef.current.map((item) =>
            item.id === el.id
              ? {
                  ...item,
                  x: gesture.start.x,
                  y: gesture.start.y,
                  width: fallback,
                  height: el.type === 'frame' ? 240 : el.type === 'arrow' || el.type === 'line' ? 1 : 100,
                  points:
                    el.type === 'arrow' || el.type === 'line'
                      ? [{ x: 0, y: 0 }, { x: fallback, y: 0 }]
                      : el.points,
                }
              : item,
          ),
          false,
        )
      }
      if (el.type === 'text') beginTextEdit(el)
      setTool(tool === 'laser' ? 'laser' : 'select')
      return
    }
    if (gesture.kind === 'resize') {
      // history was pushed at start
    }
    if (gesture.kind === 'laser' && gesture.points.length > 1) {
      // Fade the trail out smoothly, like the Excalidraw laser pointer.
      setLaserFading(true)
      if (laserFadeTimer.current) window.clearTimeout(laserFadeTimer.current)
      // Head delay (520ms) + fade length (1100ms), then clear the trail.
      laserFadeTimer.current = window.setTimeout(() => {
        laserFadeTimer.current = null
        setLaserFading(false)
        setLaser([])
      }, 1700)
    } else {
      setLaser([])
    }
  }, [beginTextEdit, commit, pushHistory, tool])

  // ---- wheel/zoom ---------------------------------------------------------
  const onWheel = useCallback(
    (event: React.WheelEvent<HTMLDivElement>) => {
      event.preventDefault()
      if (event.ctrlKey || event.metaKey) {
        const rect = wrapperRef.current?.getBoundingClientRect()
        const point = { x: event.clientX - (rect?.left ?? 0), y: event.clientY - (rect?.top ?? 0) }
        const factor = event.deltaY > 0 ? 0.92 : 1.08
        zoomTo(viewRef.current.zoom * factor, point)
        return
      }
      const v = viewRef.current
      setView({
        ...v,
        scrollX: v.scrollX + event.deltaX / v.zoom,
        scrollY: v.scrollY + event.deltaY / v.zoom,
      })
    },
    [zoomTo],
  )

  // ---- keyboard -----------------------------------------------------------
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const editingNow = !!editingRef.current
      // Excalidraw model: while the user types in a field or a text box is
      // open, canvas keys bail at the top. Escape is the one key that still
      // runs, so it can finish the edit. Browser zoom (Ctrl/Cmd + -/=) is
      // blocked even while typing, so the page never zooms under the field.
      if ((event.metaKey || event.ctrlKey) && (event.key === '-' || event.key === '=' || event.key === '+')) {
        if (isWritableElement(event.target) || activeIsWritable() || editingNow) {
          event.preventDefault()
          return
        }
      }
      const bail = shouldBailCanvasKeys(event, editingNow)
      if (presenting) {
        if (event.key === 'Escape') setPresenting(null)
        if (!bail) {
          if (event.key === 'ArrowRight' || event.key === ' ') {
            event.preventDefault()
            setPresenting((p) => (p ? { ...p, index: Math.min(p.slides.length - 1, p.index + 1) } : p))
          }
          if (event.key === 'ArrowLeft') {
            setPresenting((p) => (p ? { ...p, index: Math.max(0, p.index - 1) } : p))
          }
        }
        return
      }
      if (bail) return
      if (event.code === 'Space') {
        event.preventDefault()
        spaceRef.current = true
        return
      }
      // The floating library card is a panel, not a modal. Escape closes it
      // before the overlay guard below stops every other canvas key.
      if (panel === 'library' && event.key === 'Escape') {
        event.preventDefault()
        setPanel('none')
        return
      }
      // A dialog, menu or popover owns the keyboard while it is open. Without
      // this guard a single letter would change the tool behind the overlay.
      if (overlayOpen()) return
      const mod = event.metaKey || event.ctrlKey
      if (mod && event.shiftKey && event.key.toLowerCase() === 'l') {
        event.preventDefault()
        toggleSceneLock()
        return
      }
      if (mod && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        if (event.shiftKey) redo()
        else undo()
        return
      }
      if (mod && event.key.toLowerCase() === 'd') {
        event.preventDefault()
        duplicateSelected()
        return
      }
      if (mod && event.key.toLowerCase() === 'a') {
        event.preventDefault()
        setSelected(elementsRef.current.filter((el) => !el.locked).map((el) => el.id))
        return
      }
      if (mod && event.key.toLowerCase() === 'c') {
        event.preventDefault()
        copySelected()
        return
      }
      if (mod && event.key.toLowerCase() === 'v') {
        event.preventDefault()
        pasteClipboard()
        return
      }
      if (mod && event.key.toLowerCase() === 'x') {
        event.preventDefault()
        copySelected()
        deleteSelected()
        return
      }
      if (mod && event.key.toLowerCase() === 's') {
        event.preventDefault()
        flashSuccess('Saved.')
        return
      }
      if (mod && (event.key === '+' || event.key === '=')) {
        event.preventDefault()
        zoomTo(viewRef.current.zoom * 1.1)
        return
      }
      if (mod && event.key === '-') {
        event.preventDefault()
        zoomTo(viewRef.current.zoom / 1.1)
        return
      }
      if (mod && event.key.toLowerCase() === '0') {
        event.preventDefault()
        fitToContent()
        return
      }
      if (event.key === '?') {
        event.preventDefault()
        setPanel('help')
        return
      }
      if (mod && event.key.toLowerCase() === 'g') {
        event.preventDefault()
        setGrid((g) => (g ? null : 20))
        return
      }
      if (mod && (event.key === '0' || event.key === '1')) {
        event.preventDefault()
        fitToContent()
        return
      }
      if (event.altKey && event.key.toLowerCase() === 'm') {
        event.preventDefault()
        setShowMinimap((value) => !value)
        return
      }
      if (event.shiftKey && event.key.toLowerCase() === 'x') {
        event.preventDefault()
        setSnapToShape((value) => !value)
        return
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault()
        deleteSelected()
        return
      }
      if (event.key === 'Escape') {
        // Escape first belongs to whatever holds focus. In Excalidraw,
        // Escape inside a field only closes that field — it never reaches
        // the canvas deselect/tool reset. Only when focus is on the canvas
        // does Escape clear the selection here.
        if (editingNow) {
          finishTextRef.current()
          return
        }
        if (isWritableElement(event.target) || activeIsWritable()) return
        setSelected([])
        setTool('select')
        setMenuOpen(false)
        return
      }
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown' || event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        if (!selectedRef.current.length) return
        event.preventDefault()
        const step = event.shiftKey ? 10 : 1
        const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0
        const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0
        const ids = new Set(selectedRef.current)
        commit(
          elementsRef.current.map((el) =>
            ids.has(el.id) && !el.locked ? { ...el, x: el.x + dx, y: el.y + dy, updatedAt: Date.now() } : el,
          ),
          false,
        )
        return
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return
      const key = event.key.toLowerCase()
      const nextTool = KEY_TO_TOOL[key]
      if (nextTool) activateTool(nextTool)
    }
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'Space') spaceRef.current = false
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
    }
  }, [activateTool, commit, copySelected, deleteSelected, duplicateSelected, fitToContent, flash, flashSuccess, panel, pasteClipboard, patchSelected, presenting, redo, toggleSceneLock, undo, zoomTo])

  // ---- context menu -------------------------------------------------------
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null)
  const [editingTitle, setEditingTitle] = useState(false)

  // ---- derived ------------------------------------------------------------
  const body = useMemo(() => elements.map(renderElement).join(''), [elements])
  const selectedElements = useMemo(
    () => elements.filter((el) => selected.includes(el.id)),
    [elements, selected],
  )
  const activeFontId = useMemo<FontFamily>(
    () => selectedElements.find((el) => el.type === 'text' || el.text)?.fontFamily ?? style.currentItemFontFamily,
    [selectedElements, style.currentItemFontFamily],
  )
  const selectedBounds = useMemo(() => boundsOf(selectedElements), [selectedElements])
  const slides = useMemo(() => slideGroups(elements), [elements])
  const minimap = useMemo(() => {
    const content = boundsOf(elements)
    const viewport = {
      x: view.scrollX,
      y: view.scrollY,
      width: (wrapperRef.current?.clientWidth ?? 800) / view.zoom,
      height: (wrapperRef.current?.clientHeight ?? 600) / view.zoom,
    }
    if (!content) return { content: viewport, viewport, scale: 1 }
    const x = Math.min(content.x, viewport.x)
    const y = Math.min(content.y, viewport.y)
    const right = Math.max(content.x + content.width, viewport.x + viewport.width)
    const bottom = Math.max(content.y + content.height, viewport.y + viewport.height)
    const area = { x, y, width: right - x, height: bottom - y }
    return { content: area, viewport, scale: Math.min(160 / area.width, 110 / area.height) }
  }, [elements, view])

  // ---- actions -----------------------------------------------------------
  const insertEmbed = useCallback(() => {
    if (!embedDraft) return
    const raw = embedDraft.url.trim()
    if (!raw) {
      flash('Enter a web address first.')
      return
    }
    const url = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`
    try {
      new URL(url)
    } catch {
      flashError('That web address is not valid.')
      return
    }
    const el = newElement('embed', {
      x: embedDraft.x,
      y: embedDraft.y,
      width: 480,
      height: 320,
      embedUrl: url,
      text: url,
      strokeColor: cssToken('--embed-frame') || '#868e96',
      backgroundColor: themeRef.current === 'dark' ? cssToken('--dash-bg') || '#121212' : cssToken('--canvas-bg') || '#ffffff',
    })
    pushHistory()
    commit([...elementsRef.current, el], false)
    setSelected([el.id])
    setEmbedDraft(null)
    activateTool('select')
    flashSuccess('Web page embedded.')
  }, [activateTool, commit, embedDraft, flashSuccess, pushHistory])

  const insertElements = useCallback(
    (incoming: SceneElement[], message: string) => {
      if (!incoming.length) {
        flash('Nothing was generated.')
        return
      }
      pushHistory()
      commit([...elementsRef.current, ...incoming], false)
      setSelected(incoming.map((el) => el.id))
      flash(message)
    },
    [commit, flash, flashSuccess, flashError, pushHistory],
  )

  const importMermaid = useCallback((source: string) => {
    try {
      const generated = parseMermaid(source)
      if (!generated.length) {
        flashError('Could not read that Mermaid diagram.')
        return
      }
      insertElements(generated, 'Mermaid imported.')
    } catch {
      flashError('Could not read that Mermaid diagram.')
    }
  }, [flashError, insertElements])

  const generateWireframe = useCallback(() => {
    const source = selectedElements.length ? selectedElements : elements.filter((el) => el.type === 'frame')
    if (!source.length) {
      flash('Select shapes or a frame first.')
      return
    }
    const code = wireframeToCode(source)
    const blob = new Blob([code], { type: 'text/html' })
    download('prototype.html', blob)
    flashSuccess('Prototype HTML downloaded.')
  }, [flashSuccess, selectedElements, elements])

  const refreshLibraries = useCallback(async () => {
    try {
      const result = await api.libraries()
      setLibraries(result.libraries)
    } catch {
      /* keep the current list */
    }
  }, [])

  // A shape pack is a group of shapes saved for reuse. "Save selection" turns
  // the current selection into one pack in the shapes library.
  const openSaveDialog = useCallback(() => {
    if (readOnly) return
    if (!selectedElements.length) {
      flash('Select shapes first.')
      return
    }
    const suggested =
      selectedElements
        .map((el) => el.text?.trim())
        .filter(Boolean)
        .join(' ')
        .slice(0, 40) || `${selectedElements.length} shapes`
    setSavePrompt({ name: suggested })
  }, [flash, readOnly, selectedElements])

  const confirmSave = useCallback(async () => {
    if (!savePrompt) return
    const name = savePrompt.name.trim() || `${selectedElements.length} shapes`
    try {
      await api.saveLibrary({ name, elements: selectedElements })
      setSavePrompt(null)
      await refreshLibraries()
      flashSuccess(`Saved “${name}” to your shapes library.`)
    } catch (e) {
      flashError(e instanceof Error ? e.message : 'Could not save the shapes.')
    }
  }, [flashError, flashSuccess, refreshLibraries, savePrompt, selectedElements])

  const deletePack = useCallback(
    async (item: LibraryItem) => {
      // The library card asks for its own confirmation, so there is no
      // blocking browser dialog here.
      try {
        await api.deleteLibrary(item.id)
        await refreshLibraries()
        flashSuccess('Shape pack deleted.')
      } catch (e) {
        flashError(e instanceof Error ? e.message : 'Could not delete the shape pack.')
      }
    },
    [flashError, flashSuccess, refreshLibraries],
  )

  const insertPack = useCallback(
    (item: LibraryItem) => {
      const copies = item.elements.map((el) => ({ ...newElement(el.type), ...el, id: randomUuid() }))
      const box = boundsOf(copies)
      const offset = box
        ? { x: viewRef.current.scrollX + 80 - box.x, y: viewRef.current.scrollY + 80 - box.y }
        : { x: 0, y: 0 }
      insertElements(
        copies.map((el) => ({ ...el, x: el.x + offset.x, y: el.y + offset.y })),
        `Inserted ${item.name}.`,
      )
    },
    [insertElements],
  )

  const applyTemplate = useCallback(
    (kind: 'welcome' | 'flow') => {
      pushHistory()
      commit([...elementsRef.current, ...(kind === 'welcome' ? templateWelcome() : templateFlow())], false)
      flashSuccess('Template added.')
    },
    [commit, flash, pushHistory],
  )

  const startPresenting = useCallback(() => {
    if (!elements.length) return
    setPresenting({ slides: slideGroups(elements), index: 0 })
  }, [elements])

  const exitEditor = useCallback(() => {
    if (saveTimer.current) window.clearTimeout(saveTimer.current)
    // Always refresh the card thumbnail when leaving the editor.
    if (!readOnly && !token) void persist(elementsRef.current, title, style.viewBackgroundColor, true)
    onExit()
  }, [onExit, persist, readOnly, style.viewBackgroundColor, title, token])

  // Single source of truth for editor commands. The record type forces every
  // id to have a definition; the palette below is generated from it, so a new
  // action shows up in the command palette without extra work.
  const actions: Record<EditorActionId, EditorActionDef> = {
    theme: {
      id: 'theme',
      label: theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode',
      hint: 'Change the editor theme',
      keywords: 'theme dark light appearance',
      icon: theme === 'dark' ? 'sun' : 'moon',
      group: 'View',
      action: () => setTheme(theme === 'dark' ? 'light' : 'dark'),
    },
    zoomIn: { id: 'zoomIn', label: 'Zoom in', hint: 'Get closer to the canvas', keywords: 'zoom in closer magnify', shortcut: '⌘+', icon: 'plus', group: 'View', action: () => zoomTo(viewRef.current.zoom * 1.2) },
    zoomOut: { id: 'zoomOut', label: 'Zoom out', hint: 'See more of the canvas', keywords: 'zoom out away', shortcut: '⌘-', icon: 'minus', group: 'View', action: () => zoomTo(viewRef.current.zoom / 1.2) },
    zoomFit: { id: 'zoomFit', label: 'Zoom to fit', hint: 'Fit all shapes in view', keywords: 'zoom fit all content', shortcut: '⌘0', icon: 'maximize', group: 'View', action: () => fitToContent() },
    grid: { id: 'grid', label: grid ? 'Hide grid' : 'Show grid', hint: 'Toggle the canvas grid', keywords: 'grid snap guide', shortcut: 'G', icon: 'grid', group: 'View', action: () => setGrid((value) => (value ? null : 20)) },
    properties: {
      id: 'properties',
      label: showProperties ? 'Hide properties panel' : 'Show properties panel',
      hint: 'Style and layer controls',
      keywords: 'properties panel inspector style',
      icon: 'menu',
      group: 'View',
      action: () => setShowProperties(!showProperties),
    },
    minimap: { id: 'minimap', label: showMinimap ? 'Hide minimap' : 'Show minimap', hint: 'Small canvas overview', keywords: 'minimap overview map', icon: 'maximize', group: 'View', action: () => setShowMinimap((value) => !value) },
    zen: { id: 'zen', label: zen ? 'Leave zen mode' : 'Zen mode', hint: 'Hide the panels', keywords: 'zen focus hide panels', icon: 'maximize', group: 'View', action: () => setZen((value) => !value) },
    fullscreen: { id: 'fullscreen', label: isFullscreen ? 'Exit fullscreen' : 'Fullscreen', hint: 'Fill the screen', keywords: 'fullscreen screen present', icon: 'maximize', group: 'View', action: () => toggleFullscreen() },
    undo: { id: 'undo', label: 'Undo', hint: 'Undo the last change', keywords: 'undo revert back', shortcut: '⌘Z', icon: 'undo', group: 'Edit', action: () => undo() },
    redo: { id: 'redo', label: 'Redo', hint: 'Redo the last change', keywords: 'redo repeat', shortcut: '⌘⇧Z', icon: 'redo', group: 'Edit', action: () => redo() },
    copy: { id: 'copy', label: 'Copy selection', hint: 'Copy shapes to the clipboard', keywords: 'copy clipboard shapes', shortcut: '⌘C', icon: 'copy', group: 'Edit', action: () => copySelected() },
    cut: { id: 'cut', label: 'Cut selection', hint: 'Copy and delete shapes', keywords: 'cut clipboard delete', shortcut: '⌘X', icon: 'copy', group: 'Edit', action: () => { copySelected(); deleteSelected() } },
    paste: { id: 'paste', label: 'Paste', hint: 'Paste copied shapes', keywords: 'paste clipboard shapes', shortcut: '⌘V', icon: 'copy', group: 'Edit', action: () => pasteClipboard() },
    duplicate: { id: 'duplicate', label: 'Duplicate selection', hint: 'Make a copy of the shapes', keywords: 'duplicate clone copy', shortcut: '⌘D', icon: 'copy', group: 'Edit', action: () => duplicateSelected() },
    deleteSelection: { id: 'deleteSelection', label: 'Delete selection', hint: 'Remove the selected shapes', keywords: 'delete remove erase', shortcut: 'Del', icon: 'trash', group: 'Edit', action: () => deleteSelected() },
    selectAll: { id: 'selectAll', label: 'Select all', hint: 'Select every shape', keywords: 'select all shapes', shortcut: '⌘A', icon: 'select', group: 'Edit', action: () => setSelected(elementsRef.current.filter((el) => !el.locked).map((el) => el.id)) },
    lockSelection: { id: 'lockSelection', label: 'Lock or unlock selection', hint: 'Stop shapes from moving', keywords: 'lock unlock freeze', icon: 'lock', group: 'Edit', action: () => toggleLock() },
    lockScene: { id: 'lockScene', label: sceneLocked ? 'Unlock scene' : 'Lock scene', hint: 'Freeze every shape on the canvas', keywords: 'lock scene freeze all shapes protect', shortcut: '⌘⇧L', icon: 'lock', group: 'Edit', action: () => toggleSceneLock() },
    bringToFront: { id: 'bringToFront', label: 'Bring to front', hint: 'Move shapes above others', keywords: 'layer front above order', icon: 'menu', group: 'Edit', action: () => { const ids = new Set(selectedRef.current); if (ids.size) commit([...elementsRef.current.filter((el) => !ids.has(el.id)), ...elementsRef.current.filter((el) => ids.has(el.id))]) } },
    sendToBack: { id: 'sendToBack', label: 'Send to back', hint: 'Move shapes below others', keywords: 'layer back below order', icon: 'menu', group: 'Edit', action: () => { const ids = new Set(selectedRef.current); if (ids.size) commit([...elementsRef.current.filter((el) => ids.has(el.id)), ...elementsRef.current.filter((el) => !ids.has(el.id))]) } },
    moveForward: { id: 'moveForward', label: 'Move forward', hint: 'One layer up', keywords: 'layer forward up order', icon: 'menu', group: 'Edit', action: () => shiftLayer(1) },
    moveBackward: { id: 'moveBackward', label: 'Move backward', hint: 'One layer down', keywords: 'layer backward down order', icon: 'menu', group: 'Edit', action: () => shiftLayer(-1) },
    export: { id: 'export', label: 'Export image', hint: 'PNG, SVG, JPEG or PDF', keywords: 'export png svg jpeg pdf download image', shortcut: '⌘E', icon: 'download', group: 'File', action: () => setPanel('export') },
    exportJson: { id: 'exportJson', label: 'Save scene to file',       hint: 'Download an .inkflow file',
      keywords: 'save file download inkflow json backup', icon: 'code', group: 'File', action: () => exportJson(elementsRef.current, styleRef.current as unknown as Record<string, unknown>) },
    copyImage: { id: 'copyImage', label: 'Copy image to clipboard', hint: 'PNG of the scene', keywords: 'copy image png clipboard', icon: 'image', group: 'File', action: () => { void copyImageToClipboard(elementsRef.current, styleRef.current.viewBackgroundColor, 2).then(() => flashSuccess('Image copied.')).catch(() => flashError('Copy failed.')) } },
    copyJson: { id: 'copyJson', label: 'Copy scene JSON', hint: 'JSON text to clipboard', keywords: 'copy json text clipboard', icon: 'copy', group: 'File', action: () => { void navigator.clipboard?.writeText(JSON.stringify({ type: 'excalidraw', elements: elementsRef.current })); flashSuccess('Scene JSON copied.') } },
    share: { id: 'share', label: 'Share scene', hint: 'Create a share link', keywords: 'share link invite', icon: 'share', group: 'File', action: () => setPanel('share') },
    comments: { id: 'comments', label: 'Open comments', hint: 'Read and add notes', keywords: 'comments notes feedback', icon: 'comment', group: 'Panels', action: () => setPanel('comments') },
    library: { id: 'library', label: 'Open shapes library', hint: 'Saved shape packs', keywords: 'library shapes saved packs', icon: 'library', group: 'Panels', action: () => setPanel('library') },
    saveLibrary: { id: 'saveLibrary', label: 'Save selection to shapes library', hint: 'Reuse shapes in other scenes', keywords: 'save selection library shapes pack', icon: 'plus', group: 'Panels', action: () => openSaveDialog() },
    present: { id: 'present', label: 'Present', hint: 'Start a slide show', keywords: 'present slides show', icon: 'play', group: 'Panels', action: () => startPresenting() },
    help: { id: 'help', label: 'Keyboard shortcuts', hint: 'Show all shortcuts', keywords: 'help docs shortcuts keyboard', shortcut: '?', icon: 'keyboard', group: 'Help', action: () => setDocsOpen(true) },
    renameScene: { id: 'renameScene', label: 'Rename scene', hint: 'Change the scene title', keywords: 'rename title name scene', icon: 'edit', group: 'Scene', action: () => setEditingTitle(true) },
    toggleFavorite: { id: 'toggleFavorite', label: favorite ? 'Remove from favorites' : 'Add to favorites', hint: 'Star this scene', keywords: 'favorite star pin', icon: 'star', group: 'Scene', action: () => { const next = !favorite; setFavorite(next); void api.updateScene(sceneId, { favorite: next }).catch(() => flashError('Could not update the favorite.')) } },
    deleteScene: { id: 'deleteScene', label: 'Delete scene', hint: 'Remove this scene for good', keywords: 'delete scene remove trash', icon: 'trash', group: 'Scene', action: () => { if (!confirm('Delete this scene? This cannot be undone.')) return; void api.deleteScene(sceneId).then(() => onExit()).catch((error: unknown) => flashError(error instanceof Error ? error.message : 'Could not delete.')) } },
    importScene: { id: 'importScene', label: 'Import scene file', hint: 'Open an .inkflow or .excalidraw file', keywords: 'import open file inkflow json excalidraw', icon: 'folder', group: 'Scene', action: () => importInputRef.current?.click() },
    templateWelcome: { id: 'templateWelcome', label: 'Load welcome template', hint: 'Starter shapes and text', keywords: 'template welcome starter example', icon: 'star', group: 'Scene', action: () => applyTemplate('welcome') },
    templateFlow: { id: 'templateFlow', label: 'Load flow template', hint: 'A simple process diagram', keywords: 'template flow process diagram', icon: 'flow', group: 'Scene', action: () => applyTemplate('flow') },
    back: { id: 'back', label: 'Back to dashboard', hint: 'Leave the editor', keywords: 'back exit dashboard home close', icon: 'arrowLeft', group: 'Scene', action: () => exitEditor() },
  }

  const actionCommands: Command[] = Object.values(actions)
    .filter((entry) => !guestSession || !guestBlocked.includes(entry.id))
    .map((entry) => ({
    id: `action-${entry.id}`,
    label: entry.label,
    hint: entry.hint,
    keywords: entry.keywords,
    shortcut: entry.shortcut,
    icon: entry.icon,
    group: entry.group,
    action: entry.action,
  }))

  const runAction = (id: EditorActionId) => {
    if (guestSession && guestBlocked.includes(id)) {
      flashError('A guest cannot download or share this scene. Ask the host.')
      return
    }
    actions[id].action()
  }

  // Canvas background adapts to the active theme; light swatches become dark in dark mode.
  const canvasBg =
    theme === 'dark'
      ? LIGHT_CANVAS_SWATCHES.includes((style.viewBackgroundColor || '').toLowerCase())
        ? DARK_CANVAS_DEFAULT
        : style.viewBackgroundColor || DARK_CANVAS_DEFAULT
      : DARK_CANVAS_SWATCHES.includes((style.viewBackgroundColor || '').toLowerCase())
        ? LIGHT_CANVAS_DEFAULT
        : style.viewBackgroundColor || LIGHT_CANVAS_DEFAULT

  const currentStroke = selectedElements[0]?.strokeColor ?? style.currentItemStrokeColor

  const statusLabel =
    status === 'saving' ? 'Saving…' : status === 'error' ? 'Not saved' : readOnly ? 'View only' : 'Saved'

  // ---- agent bridge handlers ----------------------------------------------
  const selectedNow = () => elementsRef.current.filter((el) => selectedRef.current.includes(el.id))
  const liveContent = () => ({
    elements: elementsRef.current,
    appState: {
      ...styleRef.current,
      viewBackgroundColor: styleRef.current.viewBackgroundColor,
      theme: themeRef.current,
      gridSize: gridRef.current,
    },
  })
  const ensureScene = (args: Record<string, unknown>) => {
    if (args.sceneId !== undefined && args.sceneId !== sceneId) {
      throw new Error(`Scene ${String(args.sceneId)} is not open in the editor. Open it first with open_scene.`)
    }
  }
  const ensureCanEdit = () => {
    if (readOnly) throw new Error('This scene is read-only.')
    if (sceneLocked) throw new Error('The scene is locked. Unlock it first with set_scene_lock.')
  }
  const blockGuest = () => {
    if (guestSession) throw new Error('A guest cannot download, export, or share this scene. Ask the host.')
  }
  const idsFrom = (args: Record<string, unknown>, fallbackSelected = true): string[] => {
    if (Array.isArray(args.ids)) {
      const ids = args.ids.filter((id): id is string => typeof id === 'string' && id.length > 0)
      if (ids.length) return ids
    }
    if (typeof args.id === 'string' && args.id) return [args.id]
    if (fallbackSelected && selectedRef.current.length) return [...selectedRef.current]
    throw new Error('Select elements first or pass ids.')
  }
  const liveInfo = () => {
    const tokenNow = collab.token
    return {
      token: tokenNow,
      url: tokenNow ? `${shareBaseFor(tokenNow)}/s/${tokenNow}` : null,
      shareBaseUrl: tokenNow ? shareBaseFor(tokenNow) : null,
      status: collab.status,
      note: collab.note,
      role: collab.session?.role ?? null,
      permission: collab.session?.permission ?? null,
      expiresAt: collab.session?.expiresAt ?? null,
      hostAway: collab.hostAway,
      peers: collab.peers,
      isGuest: guestSession,
      invites: tokenNow
        ? invites.map((invite) => ({ ...invite, url: inviteUrl(tokenNow, invite.seat) }))
        : [],
    }
  }

  const agentHandlers: AgentHandlers = {
    get_scene: async (args) => {
      const wanted = typeof args.sceneId === 'string' ? args.sceneId : sceneId
      ensureScene({ sceneId: wanted })
      const content = liveContent()
      let meta: SceneMeta | null = null
      if (!token) {
        try {
          meta = (await api.scene(sceneId)).scene
        } catch {
          meta = null
        }
      }
      return {
        scene: {
          ...(meta ?? {
            id: sceneId,
            workspaceId: workspace?.workspace.id ?? 'local',
            collectionId: null,
            title: 'Live scene',
            favorite: false,
            thumbnail: null,
            elementCount: content.elements.length,
            version,
            createdAt: 0,
            updatedAt: Date.now(),
            shared: false,
            isPublic: false,
          }),
          title,
          favorite,
          version,
          elementCount: content.elements.length,
          updatedAt: Date.now(),
          content,
        },
        canEdit: !readOnly,
        live: Boolean(collab.token),
      }
    },
    update_scene: async (args) => {
      ensureScene(args)
      ensureCanEdit()
      const nextTitle =
        typeof args.title === 'string' ? args.title : typeof args.name === 'string' ? args.name : undefined
      if (args.title !== undefined && !nextTitle?.trim()) throw new Error('title must be a non-empty string.')
      if (args.name !== undefined && !optionalTitle(nextTitle)) throw new Error('name must be a non-empty string.')
      const nextFavorite = typeof args.favorite === 'boolean' ? args.favorite : undefined
      const collectionId =
        args.collectionId === null ? null : typeof args.collectionId === 'string' ? args.collectionId : undefined
      let nextElements = elementsRef.current
      let nextStyle = styleRef.current
      let nextGrid = gridRef.current
      let contentTouched = false
      if (args.content && typeof args.content === 'object' && !Array.isArray(args.content)) {
        const offered = args.content as Record<string, unknown>
        if (Array.isArray(offered.elements)) {
          nextElements = offered.elements.map((el) => elementFromInput(el))
          commit(nextElements)
          setSelected([])
          contentTouched = true
        }
        if (offered.appState && typeof offered.appState === 'object' && !Array.isArray(offered.appState)) {
          const app = { ...(offered.appState as Record<string, unknown>) }
          if (app.gridSize === null || typeof app.gridSize === 'number') {
            nextGrid = app.gridSize as number | null
            setGrid(nextGrid)
          }
          delete app.theme
          delete app.gridSize
          nextStyle = { ...styleRef.current, ...(app as Partial<typeof DEFAULT_STATE>) }
          setStyle(nextStyle)
          contentTouched = true
        }
      }
      if (nextTitle !== undefined) setTitle(nextTitle)
      if (nextFavorite !== undefined) setFavorite(nextFavorite)
      if (!token && (contentTouched || nextTitle !== undefined)) {
        await persist(nextElements, nextTitle ?? titleRef.current, nextStyle.viewBackgroundColor, false)
      }
      const metaPatch: { favorite?: boolean; collectionId?: string | null } = {}
      if (nextFavorite !== undefined) metaPatch.favorite = nextFavorite
      if (collectionId !== undefined) metaPatch.collectionId = collectionId
      if (!token && Object.keys(metaPatch).length) await api.updateScene(sceneId, metaPatch)
      return {
        scene: {
          id: sceneId,
          title: nextTitle ?? titleRef.current,
          favorite: nextFavorite ?? favorite,
          collectionId: collectionId ?? null,
          version,
          updatedAt: Date.now(),
          content: { elements: nextElements, appState: { ...nextStyle, theme: themeRef.current, gridSize: nextGrid } },
        },
      }
    },
    get_editor_state: async (args) => {
      ensureScene(args)
      const currentSlides = slideGroups(elementsRef.current)
      return {
        sceneId,
        isGuest: guestSession,
        readOnly,
        sceneLocked,
        status,
        title,
        favorite,
        version,
        tool,
        view: viewRef.current,
        style: styleRef.current,
        theme: themeRef.current,
        grid: gridRef.current,
        elements: elementsRef.current,
        selected: selectedRef.current,
        selectedElements: selectedNow(),
        canUndo: historyRef.current.past.length > 0,
        canRedo: historyRef.current.future.length > 0,
        panel,
        presenting: presenting ? { index: presenting.index, count: presenting.slides.length } : null,
        zen,
        showMinimap,
        showProperties,
        fullscreen: isFullscreen,
        libraries: libraries.map((item) => ({ id: item.id, name: item.name, count: item.elements.length, createdAt: item.createdAt })),
        counts: {
          elements: elementsRef.current.length,
          selected: selectedRef.current.length,
          slides: currentSlides.length,
        },
        live: liveInfo(),
      }
    },
    run_editor_action: async (args) => {
      const action = typeof args.action === 'string' ? args.action : ''
      if (!action || !Object.prototype.hasOwnProperty.call(actions, action)) {
        throw new Error(`Unknown editor action: ${action}.`)
      }
      const id = action as EditorActionId
      if (guestSession && guestBlocked.includes(id)) {
        throw new Error('A guest cannot download or share this scene. Ask the host.')
      }
      if (id === 'deleteScene') {
        if (readOnly) throw new Error('This scene is read-only.')
        await api.deleteScene(sceneId)
        window.setTimeout(() => onExit(), 180)
        return { action: id, ok: true, deleted: true }
      }
      actions[id].action()
      return { action: id, ok: true }
    },
    set_tool: async (args) => {
      const value = typeof args.tool === 'string' ? args.tool : ''
      if (!Object.prototype.hasOwnProperty.call(TOOL_BY_ID, value)) {
        throw new Error(`Unknown tool: ${value}. Use one of ${Object.keys(TOOL_BY_ID).join(', ')}.`)
      }
      activateTool(value as Tool)
      return { tool: value }
    },
    select_elements: async (args) => {
      if (!Array.isArray(args.ids)) throw new Error('ids must be an array of element ids.')
      const ids = args.ids.filter((id): id is string => typeof id === 'string' && id.length > 0)
      const missing = ids.filter((id) => !elementsRef.current.some((el) => el.id === id))
      if (missing.length) throw new Error(`Element not found: ${missing.join(', ')}.`)
      setSelected(ids)
      return { selected: ids }
    },
    select_all: async () => {
      const ids = elementsRef.current.filter((el) => !el.locked).map((el) => el.id)
      setSelected(ids)
      return { selected: ids }
    },
    clear_selection: async () => {
      setSelected([])
      return { selected: [] }
    },
    get_selection: async () => {
      return { ids: selectedRef.current, elements: selectedNow() }
    },
    save_selection_to_library: async (args) => {
      blockGuest()
      if (!selectedRef.current.length) throw new Error('Select elements first.')
      const selected = selectedNow()
      const explicit = typeof args.name === 'string' && args.name.trim() ? args.name.trim() : ''
      const suggested =
        selected
          .map((el) => el.text?.trim())
          .filter(Boolean)
          .join(' ')
          .slice(0, 40) || `${selected.length} shapes`
      const name = explicit || suggested
      const result = await api.saveLibrary({ name, elements: selected })
      await refreshLibraries()
      return { item: result.library }
    },
    insert_library_item: async (args) => {
      ensureCanEdit()
      const id = typeof args.libraryItemId === 'string' ? args.libraryItemId : ''
      if (!id) throw new Error('libraryItemId must be a non-empty string.')
      let item = libraries.find((entry) => entry.id === id)
      if (!item) {
        const result = await api.libraries()
        item = result.libraries.find((entry) => entry.id === id)
      }
      if (!item) throw new Error(`Library item not found: ${id}.`)
      const copies = item.elements.map((el) => ({ ...newElement(el.type), ...el, id: randomUuid() }))
      const box = boundsOf(copies)
      const offset = box
        ? { x: viewRef.current.scrollX + 80 - box.x, y: viewRef.current.scrollY + 80 - box.y }
        : { x: 0, y: 0 }
      const positioned = copies.map((el) => ({ ...el, x: el.x + offset.x, y: el.y + offset.y }))
      insertElements(positioned, `Inserted ${item.name}.`)
      return { inserted: positioned.map((el) => el.id), name: item.name }
    },
    add_element: async (args) => {
      ensureCanEdit()
      const element = elementFromInput(args)
      commit([...elementsRef.current, element])
      setSelected([element.id])
      return { element, id: element.id }
    },
    add_elements: async (args) => {
      ensureCanEdit()
      if (!Array.isArray(args.elements) || !args.elements.length) {
        throw new Error('elements must be a non-empty array.')
      }
      const elements = args.elements.map((el) => elementFromInput(el))
      commit([...elementsRef.current, ...elements])
      const ids = elements.map((el) => el.id)
      setSelected(ids)
      return { elements, ids }
    },
    update_elements: async (args) => {
      ensureCanEdit()
      const ids = idsFrom(args)
      if (!args.patch || typeof args.patch !== 'object' || Array.isArray(args.patch)) {
        throw new Error('patch must be an object.')
      }
      const next = applyElementPatch(elementsRef.current, ids, args.patch as Record<string, unknown>)
      commit(next)
      return { updated: ids, elements: next.filter((el) => ids.includes(el.id)) }
    },
    delete_elements: async (args) => {
      ensureCanEdit()
      if (!Array.isArray(args.ids) || !args.ids.length) throw new Error('ids must be a non-empty array.')
      const ids = args.ids.filter((id): id is string => typeof id === 'string' && id.length > 0)
      const result = deleteElements(elementsRef.current, ids)
      if (!result.removed.length && result.locked.length) {
        throw new Error(`Element ${result.locked[0]} is locked. Unlock it first.`)
      }
      commit(result.elements)
      setSelected(selectedRef.current.filter((id) => !result.removed.includes(id)))
      return { deleted: result.removed, keptLocked: result.locked }
    },
    delete_selection: async () => {
      ensureCanEdit()
      if (!selectedRef.current.length) throw new Error('Select elements first.')
      const result = deleteElements(elementsRef.current, selectedRef.current)
      if (!result.removed.length && result.locked.length) {
        throw new Error(`Element ${result.locked[0]} is locked. Unlock it first.`)
      }
      commit(result.elements)
      setSelected([])
      return { deleted: result.removed, keptLocked: result.locked }
    },
    duplicate_elements: async (args) => {
      ensureCanEdit()
      const ids = idsFrom(args)
      const offset = typeof args.offset === 'number' && Number.isFinite(args.offset) ? args.offset : 20
      const result = duplicateElements(elementsRef.current, ids, offset)
      if (!result.copies.length) throw new Error('No unlocked elements matched to duplicate.')
      commit(result.elements)
      setSelected(result.copies.map((el) => el.id))
      return { copies: result.copies, ids: result.copies.map((el) => el.id) }
    },
    move_elements: async (args) => {
      ensureCanEdit()
      const ids = idsFrom(args)
      const dx = typeof args.dx === 'number' && Number.isFinite(args.dx) ? args.dx : 0
      const dy = typeof args.dy === 'number' && Number.isFinite(args.dy) ? args.dy : 0
      if (!dx && !dy) throw new Error('Pass a non-zero dx or dy.')
      const next = moveElements(elementsRef.current, ids, dx, dy)
      commit(next)
      return { moved: ids, elements: next.filter((el) => ids.includes(el.id)) }
    },
    resize_elements: async (args) => {
      ensureCanEdit()
      const ids = idsFrom(args)
      const patch: { x?: number; y?: number; width?: number; height?: number; keepAspect?: boolean } = {}
      for (const key of ['x', 'y', 'width', 'height'] as const) {
        if (typeof args[key] === 'number' && Number.isFinite(args[key])) patch[key] = args[key] as number
      }
      if (typeof args.keepAspect === 'boolean') patch.keepAspect = args.keepAspect
      if (!Object.keys(patch).length) throw new Error('Pass x, y, width, or height.')
      const next = resizeElements(elementsRef.current, ids, patch)
      commit(next)
      return { resized: ids, elements: next.filter((el) => ids.includes(el.id)) }
    },
    rotate_elements: async (args) => {
      ensureCanEdit()
      const ids = idsFrom(args)
      if (typeof args.angle !== 'number' || !Number.isFinite(args.angle)) throw new Error('angle must be a number.')
      const next = rotateElements(elementsRef.current, ids, args.angle)
      commit(next)
      return { rotated: ids, elements: next.filter((el) => ids.includes(el.id)) }
    },
    align_elements: async (args) => {
      ensureCanEdit()
      const ids = idsFrom(args)
      const alignment = args.alignment
      if (
        alignment !== 'left' &&
        alignment !== 'center' &&
        alignment !== 'right' &&
        alignment !== 'top' &&
        alignment !== 'middle' &&
        alignment !== 'bottom'
      ) {
        throw new Error('alignment must be left, center, right, top, middle, or bottom.')
      }
      const next = alignElements(elementsRef.current, ids, alignment)
      commit(next)
      return { alignment, elements: next.filter((el) => ids.includes(el.id)) }
    },
    distribute_elements: async (args) => {
      ensureCanEdit()
      const ids = idsFrom(args)
      const axis = args.axis
      if (axis !== 'horizontal' && axis !== 'vertical') throw new Error('axis must be horizontal or vertical.')
      const next = distributeElements(elementsRef.current, ids, axis)
      commit(next)
      return { axis, elements: next.filter((el) => ids.includes(el.id)) }
    },
    set_style: async (args) => {
      ensureCanEdit()
      if (!args.patch || typeof args.patch !== 'object' || Array.isArray(args.patch)) {
        throw new Error('patch must be an object.')
      }
      const patch = args.patch as Record<string, unknown>
      for (const key of Object.keys(patch)) {
        if (!Object.prototype.hasOwnProperty.call(styleRef.current, key)) {
          throw new Error(`Unknown style key: ${key}.`)
        }
      }
      updateStyle(patch as Partial<typeof DEFAULT_STATE>)
      return {
        style: { ...styleRef.current, ...(patch as Partial<typeof DEFAULT_STATE>) },
        selected: selectedNow(),
      }
    },
    lock_elements: async (args) => {
      ensureCanEdit()
      if (!Array.isArray(args.ids) || !args.ids.length) throw new Error('ids must be a non-empty array.')
      if (typeof args.locked !== 'boolean') throw new Error('locked must be a boolean.')
      const ids = args.ids.filter((id): id is string => typeof id === 'string' && id.length > 0)
      const next = applyElementPatch(elementsRef.current, ids, { locked: args.locked })
      commit(next)
      return { locked: args.locked, ids, elements: next.filter((el) => ids.includes(el.id)) }
    },
    set_scene_lock: async (args) => {
      if (typeof args.locked !== 'boolean') throw new Error('locked must be a boolean.')
      setSceneLock(args.locked)
      return { sceneLocked: args.locked }
    },
    layer_order: async (args) => {
      ensureCanEdit()
      const ids = idsFrom(args)
      const order = args.order
      if (order !== 'front' && order !== 'back' && order !== 'forward' && order !== 'backward') {
        throw new Error('order must be front, back, forward, or backward.')
      }
      const next = reorderElements(elementsRef.current, ids, order)
      commit(next)
      return { order, ids }
    },
    undo: async () => {
      ensureCanEdit()
      const undone = historyRef.current.past.length > 0
      if (undone) undo()
      return { undone }
    },
    redo: async () => {
      ensureCanEdit()
      const redone = historyRef.current.future.length > 0
      if (redone) redo()
      return { redone }
    },
    copy_selection: async () => {
      if (!selectedRef.current.length) throw new Error('Select elements first.')
      copySelected()
      return { copied: [...selectedRef.current] }
    },
    cut_selection: async () => {
      ensureCanEdit()
      if (!selectedRef.current.length) throw new Error('Select elements first.')
      const cut = [...selectedRef.current]
      copySelected()
      deleteSelected()
      return { cut }
    },
    paste_clipboard: async () => {
      ensureCanEdit()
      if (!clipboardRef.current.length) throw new Error('Clipboard is empty.')
      pasteClipboard()
      return { pasted: clipboardRef.current.length }
    },
    add_template: async (args) => {
      ensureCanEdit()
      const template = args.template
      if (template !== 'welcome' && template !== 'flow') throw new Error('template must be welcome or flow.')
      applyTemplate(template)
      return { template, ok: true }
    },
    import_scene_data: async (args) => {
      ensureCanEdit()
      const elements = importSceneElements(args.data)
      const mode = args.mode === 'replace' ? 'replace' : 'append'
      if (mode === 'replace') {
        commit(elements)
        setSelected(elements.map((el) => el.id))
      } else {
        insertElements(elements, 'Scene imported.')
      }
      return { imported: elements.length, ids: elements.map((el) => el.id), mode }
    },
    import_mermaid: async (args) => {
      ensureCanEdit()
      if (typeof args.source !== 'string' || !args.source.trim()) throw new Error('source must be a non-empty string.')
      const generated = parseMermaid(args.source)
      if (!generated.length) throw new Error('Could not read that Mermaid diagram.')
      insertElements(generated, 'Mermaid imported.')
      return { imported: generated.length, ids: generated.map((el) => el.id) }
    },
    generate_diagram: async (args) => {
      ensureCanEdit()
      if (typeof args.prompt !== 'string' || !args.prompt.trim()) throw new Error('prompt must be a non-empty string.')
      const generated = textToDiagram(args.prompt)
      if (!generated.length) throw new Error('Could not generate a diagram from that prompt.')
      insertElements(generated, 'Diagram generated.')
      return { imported: generated.length, ids: generated.map((el) => el.id) }
    },
    export_scene: async (args) => {
      const wanted = typeof args.sceneId === 'string' ? args.sceneId : sceneId
      ensureScene({ sceneId: wanted })
      blockGuest()
      const format = args.format as SceneExportFormat
      const allowed: SceneExportFormat[] = ['json', 'inkflow', 'png', 'jpeg', 'webp', 'svg', 'pdf']
      if (!allowed.includes(format)) throw new Error(`Unknown export format: ${String(args.format)}.`)
      const background =
        typeof args.background === 'string' && args.background.trim()
          ? args.background
          : styleRef.current.viewBackgroundColor || canvasBg
      const scale = typeof args.scale === 'number' && Number.isFinite(args.scale) ? args.scale : 2
      return await buildSceneExport({
        elements: elementsRef.current,
        appState: {
          ...styleRef.current,
          viewBackgroundColor: background,
          theme: themeRef.current,
          gridSize: gridRef.current,
        },
        background,
        format,
        scale,
      })
    },
    export_wireframe_html: async (args) => {
      blockGuest()
      let source: SceneElement[]
      if (Array.isArray(args.ids) && args.ids.length) {
        const ids = args.ids.filter((id): id is string => typeof id === 'string')
        source = elementsRef.current.filter((el) => ids.includes(el.id))
      } else {
        const selected = selectedNow()
        source = selected.length ? selected : elementsRef.current.filter((el) => el.type === 'frame')
      }
      if (!source.length) throw new Error('Select shapes or a frame first, or pass ids.')
      return { filename: 'prototype.html', mimeType: 'text/html', html: wireframeToCode(source) }
    },
    start_presentation: async () => {
      const slidesNow = slideGroups(elementsRef.current)
      if (!slidesNow.length) throw new Error('The scene is empty.')
      setPresenting({ slides: slidesNow, index: 0 })
      return { slides: slidesNow.length, index: 0 }
    },
    set_presentation_slide: async (args) => {
      if (!presenting) throw new Error('Start a presentation first.')
      if (typeof args.index !== 'number' || !Number.isInteger(args.index)) throw new Error('index must be an integer.')
      if (args.index < 0 || args.index >= presenting.slides.length) {
        throw new Error(`index must be between 0 and ${presenting.slides.length - 1}.`)
      }
      setPresenting({ ...presenting, index: args.index })
      return { index: args.index, slides: presenting.slides.length }
    },
    end_presentation: async () => {
      setPresenting(null)
      return { ok: true }
    },
    set_view: async (args) => {
      if (args.fit === true) {
        fitToContent()
        return { fit: true }
      }
      const next = { ...viewRef.current }
      let changed = false
      if (typeof args.zoom === 'number' && Number.isFinite(args.zoom)) {
        if (args.zoom <= 0) throw new Error('zoom must be greater than zero.')
        next.zoom = args.zoom
        changed = true
      }
      if (typeof args.scrollX === 'number' && Number.isFinite(args.scrollX)) {
        next.scrollX = args.scrollX
        changed = true
      }
      if (typeof args.scrollY === 'number' && Number.isFinite(args.scrollY)) {
        next.scrollY = args.scrollY
        changed = true
      }
      if (!changed) throw new Error('Pass zoom, scrollX, scrollY, or fit.')
      setView(next)
      return { view: next }
    },
    set_grid_size: async (args) => {
      if (args.gridSize !== null && (typeof args.gridSize !== 'number' || !Number.isFinite(args.gridSize) || args.gridSize <= 0)) {
        throw new Error('gridSize must be a positive number or null.')
      }
      setGrid(args.gridSize as number | null)
      return { gridSize: args.gridSize }
    },
    set_minimap: async (args) => {
      if (typeof args.visible !== 'boolean') throw new Error('visible must be a boolean.')
      setShowMinimap(args.visible)
      return { visible: args.visible }
    },
    set_zen: async (args) => {
      if (typeof args.enabled !== 'boolean') throw new Error('enabled must be a boolean.')
      setZen(args.enabled)
      return { zen: args.enabled }
    },
    set_properties_panel: async (args) => {
      if (typeof args.visible !== 'boolean') throw new Error('visible must be a boolean.')
      setShowProperties(args.visible)
      return { visible: args.visible }
    },
    set_theme: async (args) => {
      if (args.theme !== 'light' && args.theme !== 'dark') throw new Error('theme must be light or dark.')
      // Switching theme reloads the saved scene, so save pending edits first.
      if (!token && !readOnly && loadedRef.current) {
        await persist(elementsRef.current, titleRef.current, styleRef.current.viewBackgroundColor, false)
      }
      setTheme(args.theme)
      return { theme: args.theme }
    },
    toggle_fullscreen: async (args) => {
      const currently = Boolean(document.fullscreenElement)
      const want = typeof args.enabled === 'boolean' ? args.enabled : !currently
      if (want === currently) return { fullscreen: currently }
      if (want) {
        if (!document.documentElement.requestFullscreen) throw new Error('Fullscreen is not available.')
        await document.documentElement.requestFullscreen()
      } else if (document.exitFullscreen) {
        await document.exitFullscreen()
      }
      return { fullscreen: Boolean(document.fullscreenElement) }
    },
    start_live_session: async (args) => {
      blockGuest()
      if (!workspace && !elementsRef.current.length) {
        throw new Error('Open a saved scene before starting a live session.')
      }
      const permission = args.permission === 'view' ? 'view' : 'edit'
      const ttlMinutes =
        typeof args.ttlMinutes === 'number' && Number.isFinite(args.ttlMinutes) ? Math.trunc(args.ttlMinutes) : undefined
      return await startSession(permission, ttlMinutes)
    },
    get_live_session: async () => {
      if (!collab.token) return { live: null }
      return { live: liveInfo() }
    },
    end_live_session: async () => {
      if (!collab.token) throw new Error('No live session is active.')
      await endSession()
      return { ok: true }
    },
    create_live_invite: async (args) => {
      blockGuest()
      if (typeof args.name !== 'string' || !args.name.trim()) throw new Error('name must be a non-empty string.')
      if (!collab.token) throw new Error('Start a live session first.')
      return await addInvite(args.name.trim())
    },
    list_live_invites: async () => {
      if (!collab.token) return { token: null, invites: [] }
      return { token: collab.token, invites: liveInfo().invites }
    },
    revoke_live_invite: async (args) => {
      blockGuest()
      if (typeof args.seat !== 'string' || !args.seat) throw new Error('seat must be a non-empty string.')
      if (!collab.token) throw new Error('Start a live session first.')
      if (!invites.some((invite) => invite.seat === args.seat)) {
        throw new Error(`Invite not found: ${args.seat}.`)
      }
      await removeInvite(args.seat)
      return { revoked: args.seat }
    },
    take_host: async () => {
      if (!token || !collab.session) throw new Error('Join a live session as a guest first.')
      await takeOver()
      return { ok: true }
    },
  }

  function optionalTitle(value: string | undefined) {
    return typeof value === 'string' && value.trim() ? value : undefined
  }

  useAgentScope('editor', agentHandlers, sceneId)


  if (status === 'loading' && !elements.length && !loadedRef.current) {
    return <EditorSkeleton theme={theme} />
  }

  if (error && status === 'error' && !elements.length && !loadedRef.current) {
    return (
      <div className="grid h-full place-content-center justify-items-center gap-3 text-muted [&_button]:rounded-[10px] [&_button]:bg-accent [&_button]:px-4 [&_button]:py-[9px] [&_button]:text-white">
        <p>{error}</p>
        <button onClick={onExit}>Back to dashboard</button>
      </div>
    )
  }

  const commands: Command[] = [
    ...TOOL_DEFS.map((def) => ({
      id: `tool-${def.id}`,
      label: def.label,
      hint: def.group === 'more' ? 'More tools' : 'Tool',
      keywords: `tool ${def.keywords}`,
      shortcut: def.shortcut,
      iconNode: <def.icon size={16} strokeWidth={1.7} />,
      group: 'Tools',
      action: () => activateTool(def.id),
    })),
    { id: 'drawtoshape', label: snapToShape ? 'Turn off draw to shape' : 'Turn on draw to shape', hint: 'Snap a sketch to a shape', keywords: 'draw shape snap recognise recognize', shortcut: 'Shift+X', icon: 'edit', group: 'Tools', action: () => setSnapToShape((value) => !value) },
    ...actionCommands,
  ]

  // One combined floating bar: the tools people use most, then the "more"
  // popover for the rest, then file and view actions on the right.
  const toolbarTools = !readOnly && (
    <div className="flex flex-row items-center gap-0.5" role="toolbar" aria-label="Tools">
      {PRIMARY_TOOLS.map((def) => (
        <Tooltip key={def.id} label={`${def.label} (${def.shortcut})`} side="bottom">
          <Toggle
            pressed={tool === def.id}
            onPressedChange={(next) => {
              if (next) activateTool(def.id)
            }}
            aria-label={def.label}
            className={`size-8 min-w-8 rounded-md px-0 text-foreground${tool === def.id ? ' bg-accent-soft text-accent-strong' : ''}`}
          >
            <def.icon size={18} strokeWidth={1.7} />
          </Toggle>
        </Tooltip>
      ))}
      <div className="mx-[3px] my-1 w-px self-stretch bg-line" />
      <Menu
        align="end"
        contentClassName="tool-menu-content"
        open={moreOpen}
        onOpenChange={setMoreOpen}
        trigger={({ onClick, open }) => {
          const Last = TOOL_BY_ID[lastMoreTool]
          return (
            <div className="flex items-center gap-1">
              <Tooltip label={`${Last.label} (${Last.shortcut})`} side="bottom">
                <Toggle
                  pressed={tool === lastMoreTool}
                  onPressedChange={(next) => {
                    if (!next) return
                    activateTool(lastMoreTool)
                    setMoreOpen(false)
                  }}
                  aria-label={Last.label}
                  className={`size-8 min-w-8 rounded-md px-0 text-foreground${tool === lastMoreTool ? ' bg-accent-soft text-accent-strong' : ''}`}
                >
                  <Last.icon size={18} strokeWidth={1.7} />
                </Toggle>
              </Tooltip>
              <Tooltip label="More tools" side="bottom">
                <button
                  className={`grid size-8 shrink-0 place-items-center rounded-md text-muted transition-colors hover:bg-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none${open ? ' bg-accent-soft text-accent-strong' : ''}`}
                  aria-label="More tools"
                  aria-haspopup="menu"
                  aria-expanded={open}
                  onClick={onClick}
                >
                  <ChevronDown size={13} />
                </button>
              </Tooltip>
            </div>
          )
        }}
      >
        <span className="block px-[9px] pt-1 pb-1.5 text-[10.5px] font-semibold tracking-[0.06em] text-muted uppercase">More tools</span>
        {MORE_TOOLS.map((def) => (
          <button
            key={def.id}
            className={`flex w-full cursor-pointer items-center gap-[9px] rounded-md px-2.5 py-2 text-left text-[13px] text-foreground outline-none select-none hover:bg-hover focus:bg-hover data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50 gap-2.5${tool === def.id ? ' bg-accent-soft text-accent' : ''}`}
            role="menuitem"
            onClick={() => {
              activateTool(def.id)
              setMoreOpen(false)
            }}
          >
            <def.icon size={16} strokeWidth={1.7} />
            <span className="flex-[1_1_auto] whitespace-nowrap">{def.label}</span>
            <kbd>{def.shortcut}</kbd>
          </button>
        ))}
        <hr />
        <button
          className="flex w-full cursor-pointer items-center gap-[9px] rounded-md px-2.5 py-2 text-left text-[13px] text-foreground outline-none select-none hover:bg-hover focus:bg-hover data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50 gap-2.5"
          role="menuitemcheckbox"
          aria-checked={snapToShape}
          onClick={() => {
            setSnapToShape((value) => !value)
            setMoreOpen(false)
          }}
        >
          <Scan size={16} strokeWidth={1.7} />
          <span className="flex-[1_1_auto] whitespace-nowrap">Draw to shape</span>
          {snapToShape && <Check size={14} className="shrink-0 text-accent" />}
          <kbd>Shift+X</kbd>
        </button>
      </Menu>
    </div>
  )

  return (
    <div className={`relative flex h-full flex-col overflow-hidden bg-surface touch-none overscroll-none ${theme === 'dark' ? '!bg-surface' : ''} ${zen ? '[&_.properties]:hidden [&_footer]:hidden' : ''}`} data-testid="editor">
      <header className="absolute top-2 left-1/2 z-[60] flex h-auto w-max max-w-[calc(100%-24px)] -translate-x-1/2 flex-nowrap items-center justify-center gap-1 rounded-xl border border-line bg-paper/90 p-1.5 shadow-[0_12px_32px_-16px_rgba(20,20,40,0.32)] backdrop-blur-md">
        <input
          ref={importInputRef}
          type="file"
          accept=".inkflow,.excalidraw,.json,application/json"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (!file) return
            void file.text().then((text) => {
              try {
                const data = JSON.parse(text) as { elements?: SceneElement[] }
                if (!data.elements?.length) throw new Error('No elements')
                insertElements(
                  data.elements.map((el) => ({ ...newElement(el.type), ...el, id: randomUuid() })),
                  'Scene imported.',
                )
              } catch {
                flashError('That file is not a valid scene.')
              }
            })
            event.target.value = ''
          }}
        />
        <Tooltip label="Back to dashboard" side="bottom">
          <button className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-foreground transition-colors hover:bg-hover disabled:pointer-events-none disabled:opacity-50" onClick={exitEditor} aria-label="Home" title="Home">
            <img src="/icons/icon-32.png" alt="Inkflow" width="22" height="22" style={{ borderRadius: '50%' }} />
          </button>
        </Tooltip>
        <div className="flex min-w-0 max-w-[190px] flex-[0_1_auto] items-center gap-2 pl-0.5">
          {editingTitle ? (
            <Input
              autoFocus
              className="h-8 w-[260px] min-w-0 rounded-md px-2 text-[13px] font-semibold"
              value={title}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={() => setEditingTitle(false)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') setEditingTitle(false)
                if (e.key === 'Escape') setEditingTitle(false)
              }}
              maxLength={120}
              aria-label="Scene title"
            />
          ) : (
            <button
              className="h-8 max-w-[180px] min-w-0 truncate rounded-md px-1.5 text-left text-[13.5px] font-semibold text-foreground transition-colors hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none"
              onClick={() => !readOnly && setEditingTitle(true)}
              title="Rename scene"
              disabled={readOnly}
            >
              {title}
            </button>
          )}
        </div>
        <div className="mx-0.5 my-1 w-px self-stretch bg-line" />
        {toolbarTools}
        <div className="mx-[3px] my-1 w-px self-stretch bg-line" />
        <div className="ml-auto flex items-center gap-1.5">
          <Menu
            align="end"
            contentClassName="font-menu-content"
            trigger={({ onClick, open }) => {
              const button = (
                <button
                  className={`inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-md px-2 text-muted transition-colors hover:bg-hover hover:text-foreground disabled:pointer-events-none disabled:opacity-50${open ? ' bg-accent-soft text-accent' : ''}`}
                  onClick={onClick}
                  title="Font family"
                  aria-label="Font family"
                  aria-haspopup="menu"
                  aria-expanded={open}
                  disabled={readOnly}
                >
                  <span className="text-[17px] leading-none font-semibold" style={{ fontFamily: fontStack(activeFontId) }}>Aa</span>
                  <ChevronDown size={13} />
                </button>
              )
              return <Tooltip label="Font family" side="bottom">{button}</Tooltip>
            }}
          >
            <span className="block px-[9px] pt-1 pb-1.5 text-[10.5px] font-semibold tracking-[0.06em] text-muted uppercase">Font family</span>
            {FONTS.filter((font) => font.id !== 'hand' && font.id !== 'normal' && font.id !== 'code').map((font) => (
              <button
                key={font.id}
                className={`flex w-full cursor-pointer items-center gap-[9px] rounded-md px-2.5 py-2 text-left text-[13px] text-foreground outline-none select-none hover:bg-hover focus:bg-hover data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50 gap-2.5${activeFontId === font.id ? ' bg-accent-soft text-accent' : ''}`}
                role="menuitemradio"
                aria-checked={activeFontId === font.id}
                onClick={() => updateStyle({ currentItemFontFamily: font.id })}
              >
                <span className="min-w-[26px] text-[17px] leading-[1.1]" style={{ fontFamily: font.stack }}>Aa</span>
                <span className="flex-[1_1_auto] text-sm whitespace-nowrap" style={{ fontFamily: font.stack }}>{font.label}</span>
                <span className="font-sans text-[10px] tracking-[0.05em] text-muted uppercase">{font.group}</span>
                {activeFontId === font.id && <Check size={14} className="shrink-0 text-accent" />}
              </button>
            ))}
          </Menu>
          <Tooltip label="Undo (Ctrl+Z)" side="bottom">
            <button className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-foreground transition-colors hover:bg-hover disabled:pointer-events-none disabled:opacity-50" onClick={undo} disabled={readOnly || !history.past.length} title="Undo (Ctrl+Z)" aria-label="Undo">
              <Undo2 size={18} />
            </button>
          </Tooltip>
          <Tooltip label="Redo (Ctrl+Shift+Z)" side="bottom">
            <button className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-foreground transition-colors hover:bg-hover disabled:pointer-events-none disabled:opacity-50" onClick={redo} disabled={readOnly || !history.future.length} title="Redo (Ctrl+Shift+Z)" aria-label="Redo">
              <Redo2 size={18} />
            </button>
          </Tooltip>
          <Tooltip label={sceneLocked ? 'Unlock scene (Ctrl+Shift+L)' : 'Lock scene (Ctrl+Shift+L)'} side="bottom">
            <Toggle
              pressed={sceneLocked}
              onPressedChange={() => toggleSceneLock()}
              aria-label={sceneLocked ? 'Unlock scene' : 'Lock scene'}
              className={`size-8 min-w-8 rounded-md px-0 text-foreground${sceneLocked ? ' bg-accent-soft text-accent-strong' : ''}`}
            >
              {sceneLocked ? <Lock size={18} strokeWidth={1.8} /> : <LockOpen size={18} strokeWidth={1.8} />}
            </Toggle>
          </Tooltip>
          {!readOnly && (
            <>
              <Tooltip label="Save selection to shapes library" side="bottom">
                <IconButton
                  variant="ghost"
                  size="md"
                  onClick={openSaveDialog}
                  title="Save selection to shapes library"
                  aria-label="Save to library"
                >
                  <Icon name="library" size={18} />
                </IconButton>
              </Tooltip>
            </>
          )}
          {!readOnly && !guestSession && (
            <Tooltip label="Share scene" side="bottom">
              <button className="inline-flex size-8 shrink-0 items-center justify-center rounded-md bg-accent text-white shadow-sm transition-colors hover:bg-accent-strong disabled:pointer-events-none disabled:opacity-50" onClick={() => runAction('share')} title="Share scene" aria-label="Share scene">
                <Share2 size={18} />
              </button>
            </Tooltip>
          )}
          {readOnly && (
            <span className="inline-flex items-center gap-[5px] rounded-full bg-surface px-[9px] py-1 text-[11.5px] whitespace-nowrap text-muted" title="View only">
              <Lock size={16} />
            </span>
          )}
          {!token && (
            <Tooltip label="Menu" side="bottom">
              <button className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-foreground transition-colors hover:bg-hover disabled:pointer-events-none disabled:opacity-50" title="Menu" onClick={() => setMenuOpen((v) => !v)} aria-label="Menu">
                <MenuIcon size={18} />
              </button>
            </Tooltip>
          )}
        </div>
        {menuOpen && (
          <div role="menu" aria-label="Scene menu" className="absolute top-12 right-2.5 z-[60] max-h-[calc(100dvh-64px)] min-w-[230px] overflow-y-auto rounded-xl border border-line bg-paper p-1.5 shadow-[0_18px_40px_-16px_rgba(20,20,40,0.3)]" onMouseLeave={() => setMenuOpen(false)}>
            <button className="flex w-full cursor-pointer items-center gap-[9px] rounded-md px-2.5 py-2 text-left text-[13px] text-foreground outline-none select-none hover:bg-hover focus:bg-hover data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50" onClick={() => { runAction('importScene'); setMenuOpen(false) }}>
              <Icon name="folder" /> Open
            </button>
            <button className="flex w-full cursor-pointer items-center gap-[9px] rounded-md px-2.5 py-2 text-left text-[13px] text-foreground outline-none select-none hover:bg-hover focus:bg-hover data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50" onClick={() => { runAction('templateWelcome'); setMenuOpen(false) }}>
              <Icon name="star" /> Load welcome template
            </button>
            <button className="flex w-full cursor-pointer items-center gap-[9px] rounded-md px-2.5 py-2 text-left text-[13px] text-foreground outline-none select-none hover:bg-hover focus:bg-hover data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50" onClick={() => { runAction('templateFlow'); setMenuOpen(false) }}>
              <Icon name="flow" /> Load flow template
            </button>
            <button className="flex w-full cursor-pointer items-center gap-[9px] rounded-md px-2.5 py-2 text-left text-[13px] text-foreground outline-none select-none hover:bg-hover focus:bg-hover data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50" onClick={() => { runAction('export'); setMenuOpen(false) }}>
              <Icon name="download" /> Export image
            </button>
            <button className="flex w-full cursor-pointer items-center gap-[9px] rounded-md px-2.5 py-2 text-left text-[13px] text-foreground outline-none select-none hover:bg-hover focus:bg-hover data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50" onClick={() => { runAction('exportJson'); setMenuOpen(false) }}>
              <Icon name="code" /> Save to file
            </button>
            <hr />
            <button className="flex w-full cursor-pointer items-center gap-[9px] rounded-md px-2.5 py-2 text-left text-[13px] text-foreground outline-none select-none hover:bg-hover focus:bg-hover data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50" onClick={() => { runAction('zoomFit'); setMenuOpen(false) }}>
              <Icon name="maximize" /> Zoom to fit
            </button>
            <button className="flex w-full cursor-pointer items-center gap-[9px] rounded-md px-2.5 py-2 text-left text-[13px] text-foreground outline-none select-none hover:bg-hover focus:bg-hover data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50" onClick={() => { runAction('grid'); setMenuOpen(false) }}>
              <Icon name="grid" /> Toggle grid
            </button>
            <button className="flex w-full cursor-pointer items-center gap-[9px] rounded-md px-2.5 py-2 text-left text-[13px] text-foreground outline-none select-none hover:bg-hover focus:bg-hover data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50" onClick={() => { runAction('theme'); setMenuOpen(false) }}>
              <Icon name={theme === 'dark' ? 'sun' : 'moon'} /> {theme === 'dark' ? 'Light mode' : 'Dark mode'}
            </button>
            {!readOnly && (
              <>
                <hr />
                <button className="flex w-full cursor-pointer items-center gap-[9px] rounded-md px-2.5 py-2 text-left text-[13px] text-foreground outline-none select-none hover:bg-hover focus:bg-hover data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50" onClick={() => { runAction('comments'); setMenuOpen(false) }}>
                  <Icon name="comment" /> Comments
                </button>
                <button className="flex w-full cursor-pointer items-center gap-[9px] rounded-md px-2.5 py-2 text-left text-[13px] text-foreground outline-none select-none hover:bg-hover focus:bg-hover data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50" onClick={() => { runAction('present'); setMenuOpen(false) }}>
                  <Icon name="play" /> Present
                </button>
                <button className="flex w-full cursor-pointer items-center gap-[9px] rounded-md px-2.5 py-2 text-left text-[13px] text-foreground outline-none select-none hover:bg-hover focus:bg-hover data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50" onClick={() => { runAction('zen'); setMenuOpen(false) }}>
                  <Icon name="maximize" /> {zen ? 'Leave zen mode' : 'Zen mode'}
                </button>
              </>
            )}
            <hr />
            <button className="flex w-full cursor-pointer items-center gap-[9px] rounded-md px-2.5 py-2 text-left text-[13px] text-foreground outline-none select-none hover:bg-hover focus:bg-hover data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50" onClick={() => { setPaletteOpen(true); setMenuOpen(false) }}>
              <Icon name="search" /> Command palette
            </button>
            <button className="flex w-full cursor-pointer items-center gap-[9px] rounded-md px-2.5 py-2 text-left text-[13px] text-foreground outline-none select-none hover:bg-hover focus:bg-hover data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50" onClick={() => { runAction('fullscreen'); setMenuOpen(false) }}>
              <Icon name="maximize" /> {isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
            </button>
            <button className="flex w-full cursor-pointer items-center gap-[9px] rounded-md px-2.5 py-2 text-left text-[13px] text-foreground outline-none select-none hover:bg-hover focus:bg-hover data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50" onClick={() => { runAction('help'); setMenuOpen(false) }}>
              <Icon name="keyboard" /> Keyboard shortcuts
            </button>
            <button className="flex w-full cursor-pointer items-center gap-[9px] rounded-md px-2.5 py-2 text-left text-[13px] text-foreground outline-none select-none hover:bg-hover focus:bg-hover data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50" onClick={() => { runAction('properties'); setMenuOpen(false) }}>
              <Icon name="menu" /> {showProperties ? 'Hide' : 'Show'} properties panel
            </button>
            <button className="flex w-full cursor-pointer items-center gap-[9px] rounded-md px-2.5 py-2 text-left text-[13px] text-foreground outline-none select-none hover:bg-hover focus:bg-hover data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50" onClick={() => { runAction('minimap'); setMenuOpen(false) }}>
              <Icon name="maximize" /> {showMinimap ? 'Hide' : 'Show'} minimap
            </button>
            {!readOnly && (
              <>
                <hr />
                <button className="flex w-full cursor-pointer items-center gap-[9px] rounded-md px-2.5 py-2 text-left text-[13px] text-destructive outline-none select-none hover:bg-danger-soft focus:bg-danger-soft data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50" onClick={() => { runAction('deleteScene'); setMenuOpen(false) }}>
                  <Icon name="trash" /> Delete scene
                </button>
              </>
            )}
          </div>
        )}
      </header>

      <div className="relative min-h-0 flex-1 overflow-hidden">

        {collab.status !== 'idle' && collab.status !== 'ended' && collab.session && (
          <div className="pointer-events-none absolute top-[64px] z-20 flex justify-end" style={{ right: showProperties ? 252 : 12 }}>
            <PresenceBar
              peers={collab.peers}
              selfId={collab.session.selfId}
              cursors={collab.cursors}
              role={collab.session.role}
              permission={collab.session.permission}
              hostAway={collab.hostAway}
              reconnecting={collab.status === 'reconnecting'}
              onOpenPeople={() => setPanel('share')}
            />
          </div>
        )}

        <div
          className={`absolute inset-0 overflow-hidden bg-paper touch-none ${sceneLocked ? 'cursor-default' : tool === 'select' ? 'cursor-default' : tool === 'hand' ? 'cursor-grab active:cursor-grabbing' : tool === 'text' ? 'cursor-text' : tool === 'eraser' ? 'cursor-cell' : 'cursor-crosshair'}`}
          role="application"
          aria-label="Drawing canvas. Use keyboard shortcuts for tools and editing."
          ref={wrapperRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerLeave={onPointerUp}
          onWheel={onWheel}
          onContextMenu={(e) => {
            e.preventDefault()
            const rect = wrapperRef.current?.getBoundingClientRect()
            setContextMenu({ x: e.clientX - (rect?.left ?? 0), y: e.clientY - (rect?.top ?? 0) })
          }}
          onDoubleClick={(e) => {
            if (readOnly || sceneLocked) {
              if (sceneLocked) lockNotice()
              return
            }
            if ((e.target as HTMLElement | null)?.tagName === 'TEXTAREA') return
            const world = toWorld(e.clientX, e.clientY)
            // A double click on a bend point takes the corner out again.
            const single = selected.length === 1 ? elements.find((el) => el.id === selected[0]) : null
            if (single && (single.type === 'arrow' || single.type === 'line') && single.points && single.points.length > 2) {
              for (let i = 1; i < single.points.length - 1; i++) {
                const spot = { x: single.x + single.points[i]!.x, y: single.y + single.points[i]!.y }
                if (Math.hypot(world.x - spot.x, world.y - spot.y) < 10 / view.zoom) {
                  pushHistory()
                  commit(
                    elements.map((el) =>
                      el.id === single.id
                        ? { ...el, points: el.points!.filter((_, index) => index !== i), updatedAt: Date.now(), version: el.version + 1 }
                        : el,
                    ),
                    false,
                  )
                  return
                }
              }
            }
            const target = elementAt(elementsRef.current, world, view.zoom)
            if (target && target.type !== 'arrow') beginTextEdit(target)
          }}
        >
          <svg ref={svgRef} className="block h-full w-full select-none" style={{ background: canvasBg }}>
            {grid && (
              <g opacity={theme === 'dark' ? 0.16 : 0.6}>
                <defs>
                  <pattern id="grid" width={grid} height={grid} patternUnits="userSpaceOnUse">
                    <path d={`M ${grid} 0 L 0 0 0 ${grid}`} fill="none" stroke="var(--muted)" strokeWidth="1" opacity="0.5" />
                  </pattern>
                </defs>
                <rect
                  width="100%"
                  height="100%"
                  fill="url(#grid)"
                  transform={`translate(${-view.scrollX * view.zoom} ${-view.scrollY * view.zoom}) scale(${view.zoom})`}
                />
              </g>
            )}
            <g
              transform={`scale(${view.zoom}) translate(${-view.scrollX} ${-view.scrollY})`}
              dangerouslySetInnerHTML={{ __html: body }}
            />
          </svg>

          {elements.filter((el) => el.type === 'embed' && el.embedUrl).map((el) => {
          const b = elementBounds(el)
          const spot = toScreen(b.x, b.y)
          return (
            <div
              key={el.id}
              className={`absolute overflow-hidden rounded-[10px] border border-line bg-white shadow-[0_6px_20px_-12px_rgba(20,20,40,0.4)]${selected.includes(el.id) ? 'outline-2 outline-accent outline-offset-1' : ''}`}
              style={{ left: spot.x, top: spot.y, width: b.width * view.zoom, height: b.height * view.zoom }}
            >
              <iframe
                src={el.embedUrl}
                title={el.embedUrl}
                loading="lazy"
                referrerPolicy="no-referrer"
                sandbox="allow-scripts allow-same-origin allow-popups allow-forms"
                tabIndex={-1}
              />
              <span className="absolute inset-x-0 bottom-0 overflow-hidden bg-white/85 px-2 py-[3px] text-[10.5px] whitespace-nowrap text-ellipsis text-muted">{el.embedUrl}</span>
            </div>
          )
        })}

        {selectedBounds && !readOnly && (
            <svg className="pointer-events-none absolute inset-0 h-full w-full">
              {(() => {
                const topLeft = toScreen(selectedBounds.x, selectedBounds.y)
                const w = selectedBounds.width * view.zoom
                const h = selectedBounds.height * view.zoom
                return (
                  <>
                    <rect x={topLeft.x} y={topLeft.y} width={w} height={h} className="fill-none stroke-accent" />
                    {!sceneLocked && selected.length === 1 && selectedElements[0]?.type !== 'arrow' && selectedElements[0]?.type !== 'line' &&
                      (['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as Handle[]).map((handle) => {
                        const hx =
                          handle.includes('w') ? topLeft.x : handle.includes('e') ? topLeft.x + w : topLeft.x + w / 2
                        const hy =
                          handle.includes('n') ? topLeft.y : handle.includes('s') ? topLeft.y + h : topLeft.y + h / 2
                        return <rect key={handle} x={hx - 4} y={hy - 4} width={8} height={8} strokeWidth={1.5} className="fill-white stroke-accent" />
                      })}
                    {!sceneLocked && selected.length === 1 && (selectedElements[0]?.type === 'arrow' || selectedElements[0]?.type === 'line') && selectedElements[0]?.points && (
                      <>
                        {selectedElements[0].points.map((point, index) => {
                          const last = selectedElements[0]!.points!.length - 1
                          const spot = toScreen(selectedElements[0]!.x + point.x, selectedElements[0]!.y + point.y)
                          if (index === 0 || index === last) {
                            return <circle key={index} cx={spot.x} cy={spot.y} r={6} className="fill-white stroke-accent" />
                          }
                          return <circle key={index} cx={spot.x} cy={spot.y} r={4.5} className="fill-accent stroke-paper" />
                        })}
                        {selectedElements[0].points.slice(0, -1).map((point, index) => {
                          const next = selectedElements[0]!.points![index + 1]!
                          const spot = toScreen(
                            selectedElements[0]!.x + (point.x + next.x) / 2,
                            selectedElements[0]!.y + (point.y + next.y) / 2,
                          )
                          return <circle key={`mid-${index}`} cx={spot.x} cy={spot.y} r={3} className="fill-accent stroke-paper opacity-60" />
                        })}
                      </>
                    )}
                  </>
                )
              })()}
            </svg>
          )}

          {collab.cursors.length > 0 && (
            <div className="pointer-events-none absolute inset-0 z-10">
              {collab.cursors.map((cursor) => {
                const tone = avatarColor(cursor.peerId, cursor.name)
                return (
                  <div
                    key={cursor.peerId}
                    className="absolute"
                    style={{ left: (cursor.x - view.scrollX) * view.zoom, top: (cursor.y - view.scrollY) * view.zoom }}
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" className="drop-shadow-sm" aria-hidden>
                      <path d="M5 3 L19 11 L12.2 12.6 L9 20 Z" fill={tone} stroke="var(--paper)" strokeWidth="1.6" strokeLinejoin="round" />
                    </svg>
                    <span
                      className="mt-0.5 flex w-max items-center gap-1 rounded-full px-1.5 py-0.5 text-[10.5px] whitespace-nowrap shadow-sm"
                      style={{ background: tone, color: 'var(--paper)' }}
                    >
                      <UserAvatar name={cursor.name} seed={cursor.peerId} size={13} />
                      {cursor.name}
                      {cursor.tool ? <span className="opacity-80">· {activityLabel(cursor.tool)}</span> : null}
                    </span>
                  </div>
                )
              })}
            </div>
          )}

          {rubber && (
            <div
              className="pointer-events-none absolute rounded-[3px] border border-accent bg-accent/10"
              style={{
                left: (rubber.x - view.scrollX) * view.zoom,
                top: (rubber.y - view.scrollY) * view.zoom,
                width: rubber.width * view.zoom,
                height: rubber.height * view.zoom,
              }}
            />
          )}

          {laser.length > 1 &&
            (() => {
              const color = tokenColor('--laser') || '#e03131'
              const spots = laser.map((point) => toScreen(point.x, point.y))
              // Drop points closer than 2 screen px: a slow drag must not
              // render hundreds of segments that never show.
              const trail = spots.filter(
                (spot, index) =>
                  index === 0 ||
                  Math.hypot(spot.x - spots[index - 1].x, spot.y - spots[index - 1].y) >= 2,
              )
              if (trail.length < 2) return null
              // The tail starts fading first, the head last: a comet trail.
              const delay = 520 / Math.max(1, trail.length - 2)
              return (
                <svg
                  data-laser-trail
                  className="pointer-events-none absolute inset-0 h-full w-full"
                  style={{ filter: `drop-shadow(0 0 6px ${color})` }}
                >
                  {trail.slice(1).map((spot, index) => (
                    <line
                      key={index}
                      x1={trail[index].x}
                      y1={trail[index].y}
                      x2={spot.x}
                      y2={spot.y}
                      stroke={color}
                      strokeWidth={3}
                      strokeLinecap="round"
                      className={laserFading ? 'animate-laser-fade' : undefined}
                      style={laserFading ? { animationDelay: `${Math.round(index * delay)}ms` } : undefined}
                    />
                  ))}
                  <circle
                    cx={trail[trail.length - 1].x}
                    cy={trail[trail.length - 1].y}
                    r={4.5}
                    fill={color}
                    className={laserFading ? 'animate-laser-fade' : undefined}
                    style={laserFading ? { animationDelay: '520ms' } : undefined}
                  />
                </svg>
              )
            })()}

          {lassoPoints.length > 1 && (
            <svg className="pointer-events-none absolute inset-0 h-full w-full">
              <polyline
                points={lassoPoints.map((point) => {
                  const spot = toScreen(point.x, point.y)
                  return `${spot.x},${spot.y}`
                }).join(' ')}
                fill={tokenColor('--lasso-fill') || 'rgba(59,130,246,0.08)'}
                stroke={tokenColor('--info') || '#3b82f6'}
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          )}

          {sceneComments
            .filter((comment) => !comment.resolved)
            .map((comment, index) => {
              const spot = toScreen(comment.x, comment.y)
              return (
                <button
                  key={comment.id}
                  className="absolute z-[14] grid size-[26px] -translate-x-1/2 -translate-y-full cursor-pointer place-items-center rounded-[50%_50%_50%_4px] border-2 border-white bg-star text-[11.5px] font-semibold text-white shadow-[0_4px_12px_-4px_rgba(0,0,0,0.35)] transition-colors hover:bg-star/85 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  style={{ left: spot.x, top: spot.y }}
                  title={comment.body}
                  onClick={(event) => {
                    event.stopPropagation()
                    setPanel('comments')
                  }}
                >
                  {index + 1}
                </button>
              )
            })}

          {collaborators.map((user) => {
            const spot = toScreen(user.x, user.y)
            return (
              <div key={user.sub} className="pointer-events-none absolute z-[12] flex items-start text-success [&_span]:mt-3 [&_span]:rounded-md [&_span]:bg-success [&_span]:px-1.5 [&_span]:py-px [&_span]:text-[10.5px] [&_span]:whitespace-nowrap [&_span]:text-white" style={{ left: spot.x, top: spot.y }}>
                <Icon name="cursor" />
                <span>{user.name}</span>
              </div>
            )
          })}

          {editing && (() => {
            const el = elements.find((item) => item.id === editing.id)
            if (!el) return null
            const b = elementBounds(el)
            const spot = toScreen(b.x, b.y)
            const fontSize = (el.fontSize ?? 20) * view.zoom
            return (
              <textarea
                autoFocus
                className="absolute z-[15] resize-none overflow-hidden rounded-[2px] border-0 bg-transparent p-0 leading-[1.25] outline-2 outline-accent outline-offset-1"
                style={{
                  left: spot.x,
                  top: spot.y,
                  width: Math.max(b.width * view.zoom, 60),
                  height: Math.max(b.height * view.zoom, fontSize * 1.4),
                  fontSize,
                  fontFamily: fontStack(el.fontFamily),
                  color: el.strokeColor,
                  textAlign: el.type === 'text' ? el.textAlign : 'center',
                }}
                value={editing.value}
                onFocus={(e) => {
                  const end = e.currentTarget.value.length
                  e.currentTarget.setSelectionRange(end, end)
                }}
                onChange={(e) => {
                  setEditing({ id: editing.id, value: e.target.value })
                  autoSizeText(editing.id, e.target.value)
                }}
                onBlur={() => finishText()}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault()
                    finishText(e.currentTarget.value)
                  }
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) finishText(e.currentTarget.value)
                  e.stopPropagation()
                }}
                placeholder="Type something…"
              />
            )
          })()}

          {contextMenu && (
            <div
              role="menu"
              aria-label="Element actions"
              className="absolute z-30 min-w-[180px] rounded-[10px] border border-line bg-paper p-[5px] shadow-[0_16px_34px_-16px_rgba(20,20,40,0.3)] [&_button]:flex [&_button]:w-full [&_button]:items-center [&_button]:gap-2 [&_button]:rounded-md [&_button]:px-[9px] [&_button]:py-[7px] [&_button]:text-left [&_button]:text-xs [&_hr]:my-1 [&_hr]:border-t [&_hr]:border-line"
              style={{ left: contextMenu.x, top: contextMenu.y }}
              onMouseLeave={() => setContextMenu(null)}
            >
              <button onClick={() => { duplicateSelected(); setContextMenu(null) }} disabled={!selected.length}>
                <Icon name="copy" /> Duplicate
              </button>
              <button onClick={() => { deleteSelected(); setContextMenu(null) }} disabled={!selected.length}>
                <Icon name="trash" /> Delete
              </button>
              {!guestSession && (
                <button
                  onClick={() => {
                    if (!selected.length) return
                    const text = selectedElements.map((el) => el.text).filter(Boolean).join('\n')
                    void navigator.clipboard?.writeText(text)
                    setContextMenu(null)
                    flashSuccess('Copied text.')
                  }}
                  disabled={!selected.length}
                >
                  <Icon name="copy" /> Copy text
                </button>
              )}
              <hr />
              <button onClick={() => { applyTemplate('flow'); setContextMenu(null) }}>
                <Icon name="plus" /> Insert flow template
              </button>
            </div>
          )}

          {readOnly && (
            <div className="pointer-events-none absolute top-3 left-1/2 flex -translate-x-1/2 items-center gap-[7px] rounded-full border border-line bg-paper px-3.5 py-1.5 text-xs text-muted shadow-[0_8px_20px_-12px_rgba(0,0,0,0.3)]">
              <Icon name="lock" />{' '}
              {guestSession
                ? 'Live session. Nothing is saved in this browser, and export is off.'
                : 'You are viewing a shared scene. Scroll to move, pinch to zoom.'}
            </div>
          )}
        </div>

        {!readOnly && (
          <LibraryPanel
            open={panel === 'library'}
            onToggle={() => setPanel(panel === 'library' ? 'none' : 'library')}
            onClose={() => setPanel('none')}
            items={libraries}
            selectedCount={selected.length}
            onInsert={insertPack}
            onDelete={(item) => void deletePack(item)}
            onSave={openSaveDialog}
            onTemplate={applyTemplate}
          />
        )}

        {!readOnly && panel !== 'comments' && panel !== 'library' && showProperties && (
          <aside className="properties absolute top-16 right-4 z-[18] flex max-h-[calc(100%-140px)] w-56 flex-col overflow-hidden rounded-xl border border-line bg-paper shadow-[0_12px_30px_-18px_rgba(20,20,40,0.3)]" aria-label="Properties">
            <div className="flex items-center gap-1.5 border-b border-line px-2.5 py-2 text-xs text-muted">
              <span className="truncate">{selected.length ? `${selected.length} selected` : 'Canvas'}</span>
            </div>
            {sceneLocked && (
              <div className="flex items-center gap-1.5 border-b border-line bg-accent-soft px-2.5 py-2 text-[11.5px] text-accent-strong">
                <Lock size={13} />
                <span className="flex-1 truncate">Scene locked</span>
                <button
                  type="button"
                  className="rounded-md px-1.5 py-0.5 text-[11px] font-medium transition-colors hover:bg-paper/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  onClick={() => setSceneLock(false)}
                >
                  Unlock
                </button>
              </div>
            )}
            {selected.length ? (
              <>
              <div className={`min-h-0 flex-[1_1_auto] overflow-y-auto px-2.5 py-2${sceneLocked ? ' pointer-events-none opacity-50' : ''}`}>
                <div className="flex flex-col gap-[7px] border-b border-line py-[9px] last:border-b-0 [&_input[type=range]]:w-full [&_input[type=range]]:accent-accent">
                  <span className="text-[11px] font-semibold tracking-[0.06em] text-muted uppercase">Stroke</span>
                  <div className="flex flex-wrap gap-[5px]">
                    {STROKE_COLORS.map((color) => (
                      <button
                        key={color}
                        className={`relative size-6 overflow-hidden rounded-md border-[1.5px] border-black/10 transition-shadow hover:ring-2 hover:ring-ring focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none${currentStroke === color ? 'bg-paper text-foreground shadow-sm' : ''}`}
                        style={{ background: color }}
                        onClick={() => updateStyle({ currentItemStrokeColor: color })}
                        aria-label={`Stroke ${color}`}
                      />
                    ))}
                    <ColorPicker
                      value={currentStroke}
                      onChange={(color) => updateStyle({ currentItemStrokeColor: color })}
                      label="Stroke color"
                    />
                  </div>
                </div>
                {selectedElements.some((el) => el.type !== 'arrow' && el.type !== 'line' && el.type !== 'freedraw' && el.type !== 'text') && (
                  <div className="flex flex-col gap-[7px] border-b border-line py-[9px] last:border-b-0 [&_input[type=range]]:w-full [&_input[type=range]]:accent-accent">
                    <span className="text-[11px] font-semibold tracking-[0.06em] text-muted uppercase">Background</span>
                    <div className="flex flex-wrap gap-[5px]">
                      {BACKGROUND_COLORS.map((color) => (
                        <button
                          key={color}
                          className={`relative size-6 overflow-hidden rounded-md border-[1.5px] border-black/10 transition-shadow hover:ring-2 hover:ring-ring focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none${color === 'transparent' ? 'bg-[repeating-conic-gradient(var(--line)_0_25%,var(--paper)_0_50%)] bg-[length:10px_10px]' : ''}${(selectedElements[0]?.backgroundColor ?? '') === color ? ' shadow-[0_0_0_2px_var(--paper),0_0_0_3.5px_var(--accent)]' : ''}`}
                          style={{ background: color === 'transparent' ? undefined : color }}
                          onClick={() => updateStyle({ currentItemBackgroundColor: color })}
                          aria-label={`Fill ${color}`}
                        />
                      ))}
                      <ColorPicker
                        value={selectedElements[0]?.backgroundColor ?? style.currentItemBackgroundColor}
                        onChange={(color) => updateStyle({ currentItemBackgroundColor: color })}
                        label="Fill color"
                        allowTransparent
                      />
                    </div>
                    <div className="flex gap-0.5 rounded-md bg-surface p-0.5 dark:bg-hover [&_button]:flex [&_button]:flex-1 [&_button]:items-center [&_button]:justify-center [&_button]:gap-[3px] [&_button]:rounded-md [&_button]:px-[3px] [&_button]:py-[5px] [&_button]:text-[10.5px] [&_button]:text-muted [&_button]:capitalize">
                      {(['hachure', 'cross-hatch', 'solid'] as FillStyle[]).map((fill) => (
                        <button key={fill} className={(selectedElements[0]?.fillStyle ?? style.currentItemFillStyle) === fill ? 'bg-paper text-foreground shadow-sm' : ''} onClick={() => updateStyle({ currentItemFillStyle: fill })}>
                          <span
                          className="mr-1 inline-block size-3 rounded-[3px] border border-current align-middle"
                          style={{
                            background:
                              fill === 'solid'
                                ? 'currentColor'
                                : fill === 'cross-hatch'
                                  ? 'repeating-linear-gradient(45deg, currentColor 0 1px, transparent 1px 4px), repeating-linear-gradient(-45deg, currentColor 0 1px, transparent 1px 4px)'
                                  : 'repeating-linear-gradient(45deg, currentColor 0 1px, transparent 1px 4px)',
                          }}
                        />
                          {fill === 'hachure' ? 'Hachure' : fill === 'cross-hatch' ? 'Cross' : 'Solid'}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <div className="flex flex-col gap-[7px] border-b border-line py-[9px] last:border-b-0 [&_input[type=range]]:w-full [&_input[type=range]]:accent-accent">
                  <span className="text-[11px] font-semibold tracking-[0.06em] text-muted uppercase">Stroke width</span>
                  <div className="flex gap-0.5 rounded-md bg-surface p-0.5 dark:bg-hover [&_button]:flex [&_button]:flex-1 [&_button]:items-center [&_button]:justify-center [&_button]:gap-[3px] [&_button]:rounded-md [&_button]:px-[3px] [&_button]:py-[5px] [&_button]:text-[10.5px] [&_button]:text-muted [&_button]:capitalize">
                    {[1, 2, 4].map((width) => (
                      <button
                        key={width}
                        aria-label={`Stroke width ${width}`}
                        aria-pressed={(selectedElements[0]?.strokeWidth ?? style.currentItemStrokeWidth) === width}
                        className={(selectedElements[0]?.strokeWidth ?? style.currentItemStrokeWidth) === width ? 'bg-paper text-foreground shadow-sm' : ''}
                        onClick={() => updateStyle({ currentItemStrokeWidth: width })}
                      >
                        <span className="inline-block w-[22px] rounded-full bg-current" style={{ height: width }} />
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex flex-col gap-[7px] border-b border-line py-[9px] last:border-b-0 [&_input[type=range]]:w-full [&_input[type=range]]:accent-accent">
                  <span className="text-[11px] font-semibold tracking-[0.06em] text-muted uppercase">Stroke style</span>
                  <div className="flex gap-0.5 rounded-md bg-surface p-0.5 dark:bg-hover [&_button]:flex [&_button]:flex-1 [&_button]:items-center [&_button]:justify-center [&_button]:gap-[3px] [&_button]:rounded-md [&_button]:px-[3px] [&_button]:py-[5px] [&_button]:text-[10.5px] [&_button]:text-muted [&_button]:capitalize">
                    {(['solid', 'dashed', 'dotted'] as StrokeStyle[]).map((stroke) => (
                      <button
                        key={stroke}
                        aria-label={`Stroke style ${stroke}`}
                        aria-pressed={(selectedElements[0]?.strokeStyle ?? style.currentItemStrokeStyle) === stroke}
                        className={(selectedElements[0]?.strokeStyle ?? style.currentItemStrokeStyle) === stroke ? 'bg-paper text-foreground shadow-sm' : ''}
                        onClick={() => updateStyle({ currentItemStrokeStyle: stroke })}
                      >
                        <span
                          className="inline-block w-[22px]"
                          style={{ borderTop: `2px ${stroke} currentColor` }}
                        />
                      </button>
                    ))}
                  </div>
                </div>
                {selectedElements.some((el) => el.type === 'arrow' || el.type === 'line') && (
                  <div className="flex flex-col gap-[7px] border-b border-line py-[9px] last:border-b-0 [&_input[type=range]]:w-full [&_input[type=range]]:accent-accent">
                    <span className="text-[11px] font-semibold tracking-[0.06em] text-muted uppercase">Arrow type</span>
                    <div className="flex gap-0.5 rounded-md bg-surface p-0.5 dark:bg-hover [&_button]:flex [&_button]:flex-1 [&_button]:items-center [&_button]:justify-center [&_button]:gap-[3px] [&_button]:rounded-md [&_button]:px-[3px] [&_button]:py-[5px] [&_button]:text-[10.5px] [&_button]:text-muted [&_button]:capitalize">
                      {(['sharp', 'round', 'elbow'] as ArrowType[]).map((kind) => (
                        <button
                          key={kind}
                          aria-label={`Arrow type ${kind}`}
                          aria-pressed={(selectedElements.find((el) => el.type === 'arrow' || el.type === 'line')?.arrowType ?? 'sharp') === kind}
                          className={(selectedElements.find((el) => el.type === 'arrow' || el.type === 'line')?.arrowType ?? 'sharp') === kind ? 'bg-paper text-foreground shadow-sm' : ''}
                          onClick={() => updateStyle({ currentItemArrowType: kind })}
                        >
                          {kind}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <div className="flex flex-col gap-[7px] border-b border-line py-[9px] last:border-b-0 [&_input[type=range]]:w-full [&_input[type=range]]:accent-accent">
                  <span className="text-[11px] font-semibold tracking-[0.06em] text-muted uppercase">Sloppiness</span>
                  <div className="flex gap-0.5 rounded-md bg-surface p-0.5 dark:bg-hover [&_button]:flex [&_button]:flex-1 [&_button]:items-center [&_button]:justify-center [&_button]:gap-[3px] [&_button]:rounded-md [&_button]:px-[3px] [&_button]:py-[5px] [&_button]:text-[10.5px] [&_button]:text-muted [&_button]:capitalize">
                    {[0, 1, 2].map((roughness) => (
                      <button key={roughness} className={(selectedElements[0]?.roughness ?? style.currentItemRoughness) === roughness ? 'bg-paper text-foreground shadow-sm' : ''} onClick={() => updateStyle({ currentItemRoughness: roughness })}>
                        {roughness === 0 ? 'Sharp' : roughness === 1 ? 'Sketchy' : 'Loose'}
                      </button>
                    ))}
                  </div>
                </div>
                {selectedElements.some((el) => el.type === 'rectangle') && (
                <div className="flex flex-col gap-[7px] border-b border-line py-[9px] last:border-b-0 [&_input[type=range]]:w-full [&_input[type=range]]:accent-accent">
                  <span className="text-[11px] font-semibold tracking-[0.06em] text-muted uppercase">Corners</span>
                  <div className="flex gap-0.5 rounded-md bg-surface p-0.5 dark:bg-hover [&_button]:flex [&_button]:flex-1 [&_button]:items-center [&_button]:justify-center [&_button]:gap-[3px] [&_button]:rounded-md [&_button]:px-[3px] [&_button]:py-[5px] [&_button]:text-[10.5px] [&_button]:text-muted [&_button]:capitalize">
                    {[0, 0.6].map((roundness) => (
                      <button key={roundness} aria-label={`Corner ${roundness === 0 ? 'sharp' : 'round'}`} className={(selectedElements[0]?.roundness ?? 0) === roundness ? 'bg-paper text-foreground shadow-sm' : ''} onClick={() => updateStyle({ currentItemRoundness: roundness })}>
                        {roundness === 0 ? 'Sharp' : 'Round'}
                      </button>
                    ))}
                  </div>
                </div>
                )}
                {selectedElements.some((el) => el.type === 'arrow') && (
                  <div className="flex flex-col gap-[7px] border-b border-line py-[9px] last:border-b-0 [&_input[type=range]]:w-full [&_input[type=range]]:accent-accent">
                    <span className="text-[11px] font-semibold tracking-[0.06em] text-muted uppercase">Arrowheads</span>
                    <div className="grid grid-cols-2 gap-1.5 [&_select]:w-full [&_select]:rounded-md [&_select]:border [&_select]:border-line [&_select]:bg-paper [&_select]:px-1.5 [&_select]:py-[5px] [&_select]:text-[11.5px]">
                      <div className="flex gap-0.5 rounded-md bg-surface p-0.5 dark:bg-hover [&_button]:flex [&_button]:flex-1 [&_button]:items-center [&_button]:justify-center [&_button]:gap-[3px] [&_button]:rounded-md [&_button]:px-[3px] [&_button]:py-[5px] [&_button]:text-[10.5px] [&_button]:text-muted [&_button]:capitalize">
                        {(['none', 'arrow', 'triangle', 'dot', 'bar'] as Arrowhead[]).map((head) => (
                          <button
                            key={head}
                            className={(selectedElements.find((el) => el.type === 'arrow')?.startArrowhead ?? 'none') === head ? 'bg-paper text-foreground shadow-sm' : ''}
                            onClick={() => updateStyle({ currentItemStartArrowhead: head })}
                            title={`Start: ${head}`}
                            aria-label={`Start arrowhead ${head}`}
                          >
                            <svg width="16" height="10" viewBox="0 0 16 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                              {head === 'none' && <line x1="2" y1="5" x2="14" y2="5" />}
                              {head === 'arrow' && (<><line x1="2" y1="5" x2="14" y2="5" /><polyline points="10,2 14,5 10,8" /></>)}
                              {head === 'triangle' && (<><line x1="2" y1="5" x2="11" y2="5" /><polygon points="11,2 15,5 11,8" fill="currentColor" stroke="none" /></>)}
                              {head === 'dot' && (<><line x1="2" y1="5" x2="10" y2="5" /><circle cx="13" cy="5" r="2.5" fill="currentColor" stroke="none" /></>)}
                              {head === 'bar' && (<><line x1="2" y1="5" x2="12" y2="5" /><line x1="14" y1="2" x2="14" y2="8" /></>)}
                            </svg>
                          </button>
                        ))}
                      </div>
                      <div className="flex gap-0.5 rounded-md bg-surface p-0.5 dark:bg-hover [&_button]:flex [&_button]:flex-1 [&_button]:items-center [&_button]:justify-center [&_button]:gap-[3px] [&_button]:rounded-md [&_button]:px-[3px] [&_button]:py-[5px] [&_button]:text-[10.5px] [&_button]:text-muted [&_button]:capitalize">
                        {(['none', 'arrow', 'triangle', 'dot', 'bar'] as Arrowhead[]).map((head) => (
                          <button
                            key={head}
                            className={(selectedElements.find((el) => el.type === 'arrow')?.endArrowhead ?? 'arrow') === head ? 'bg-paper text-foreground shadow-sm' : ''}
                            onClick={() => updateStyle({ currentItemEndArrowhead: head })}
                            title={`End: ${head}`}
                            aria-label={`End arrowhead ${head}`}
                          >
                            <svg width="16" height="10" viewBox="0 0 16 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                              {head === 'none' && <line x1="2" y1="5" x2="14" y2="5" />}
                              {head === 'arrow' && (<><line x1="2" y1="5" x2="14" y2="5" /><polyline points="10,2 14,5 10,8" /></>)}
                              {head === 'triangle' && (<><line x1="2" y1="5" x2="11" y2="5" /><polygon points="11,2 15,5 11,8" fill="currentColor" stroke="none" /></>)}
                              {head === 'dot' && (<><line x1="2" y1="5" x2="10" y2="5" /><circle cx="13" cy="5" r="2.5" fill="currentColor" stroke="none" /></>)}
                              {head === 'bar' && (<><line x1="2" y1="5" x2="12" y2="5" /><line x1="14" y1="2" x2="14" y2="8" /></>)}
                            </svg>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
                {selectedElements.some((el) => el.type === 'text' || el.text) && (
                  <div className="flex flex-col gap-[7px] border-b border-line py-[9px] last:border-b-0 [&_input[type=range]]:w-full [&_input[type=range]]:accent-accent">
                    <span className="text-[11px] font-semibold tracking-[0.06em] text-muted uppercase">Text</span>
                    <div className="flex gap-0.5 rounded-md bg-surface p-0.5 dark:bg-hover [&_button]:flex [&_button]:flex-1 [&_button]:items-center [&_button]:justify-center [&_button]:gap-[3px] [&_button]:rounded-md [&_button]:px-[3px] [&_button]:py-[5px] [&_button]:text-[10.5px] [&_button]:text-muted [&_button]:capitalize">
                      {(['hand', 'normal', 'code'] as FontFamily[]).map((family) => (
                        <button key={family} className={(selectedElements.find((el) => el.type === 'text')?.fontFamily ?? 'hand') === family ? 'bg-paper text-foreground shadow-sm' : ''} onClick={() => updateStyle({ currentItemFontFamily: family })}>
                          {family === 'hand' ? 'Hand' : family === 'normal' ? 'Normal' : 'Code'}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={8}
                        max={120}
                        className="h-7 w-full min-w-0 rounded-md border border-line bg-paper px-1.5 py-[5px] text-[11.5px] text-foreground transition-colors outline-none placeholder:text-muted focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-ring"
                        value={selectedElements.find((el) => el.type === 'text')?.fontSize ?? style.currentItemFontSize}
                        onChange={(e) => updateStyle({ currentItemFontSize: Number(e.target.value) })}
                        aria-label="Font size"
                      />
                      <div className="flex gap-0.5 rounded-md bg-surface p-0.5 dark:bg-hover [&_button]:flex [&_button]:flex-1 [&_button]:items-center [&_button]:justify-center [&_button]:gap-[3px] [&_button]:rounded-md [&_button]:px-[3px] [&_button]:py-[5px] [&_button]:text-[10.5px] [&_button]:text-muted [&_button]:capitalize">
                        {(['left', 'center', 'right'] as const).map((align) => (
                          <button key={align} className={(selectedElements.find((el) => el.type === 'text')?.textAlign ?? 'center') === align ? 'bg-paper text-foreground shadow-sm' : ''} onClick={() => updateStyle({ currentItemTextAlign: align })}>
                            {align}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
                <div className="flex flex-col gap-[7px] border-b border-line py-[9px] last:border-b-0 [&_input[type=range]]:w-full [&_input[type=range]]:accent-accent">
                  <span className="text-[11px] font-semibold tracking-[0.06em] text-muted uppercase">Opacity</span>
                  <input
                    type="range"
                    min={10}
                    max={100}
                    step={10}
                    aria-label="Opacity"
                    value={selectedElements[0]?.opacity ?? style.currentItemOpacity}
                    onChange={(e) => updateStyle({ currentItemOpacity: Number(e.target.value) })}
                  />
                  <span className="text-muted text-xs">{selectedElements[0]?.opacity ?? style.currentItemOpacity}%</span>
                </div>
                <div className="flex flex-col gap-[7px] border-b border-line py-[9px] last:border-b-0 [&_input[type=range]]:w-full [&_input[type=range]]:accent-accent">
                  <span className="text-[11px] font-semibold tracking-[0.06em] text-muted uppercase">Layers</span>
                  <div className="flex items-center gap-2 flex-wrap">
                    <button className="inline-flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-md border border-line bg-paper px-2.5 text-xs whitespace-nowrap text-foreground shadow-sm transition-colors hover:bg-hover disabled:pointer-events-none disabled:opacity-50" onClick={() => {
                      const ids = new Set(selected)
                      commit([...elements.filter((el) => !ids.has(el.id)), ...elements.filter((el) => ids.has(el.id))])
                    }}>Bring to front</button>
                    <button className="inline-flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-md border border-line bg-paper px-2.5 text-xs whitespace-nowrap text-foreground shadow-sm transition-colors hover:bg-hover disabled:pointer-events-none disabled:opacity-50" onClick={() => {
                      const ids = new Set(selected)
                      commit([...elements.filter((el) => ids.has(el.id)), ...elements.filter((el) => !ids.has(el.id))])
                    }}>Send to back</button>
                    <button className="inline-flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-md border border-line bg-paper px-2.5 text-xs whitespace-nowrap text-foreground shadow-sm transition-colors hover:bg-hover disabled:pointer-events-none disabled:opacity-50" onClick={() => {
                      const target = [...selectedElements].reverse()
                      commit([...elements.filter((el) => !selected.includes(el.id)), ...target])
                    }}>Forward</button>
                    <button className="inline-flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-md border border-line bg-paper px-2.5 text-xs whitespace-nowrap text-foreground shadow-sm transition-colors hover:bg-hover disabled:pointer-events-none disabled:opacity-50" onClick={() => {
                      commit([...selectedElements, ...elements.filter((el) => !selected.includes(el.id))])
                    }}>Backward</button>
                  </div>
                </div>
              </div>
              <div className={`flex shrink-0 flex-wrap gap-1.5 border-t border-line px-2.5 py-2${sceneLocked ? ' pointer-events-none opacity-50' : ''}`}>
                  <button className="inline-flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-md border border-line bg-paper px-2.5 text-xs whitespace-nowrap text-foreground shadow-sm transition-colors hover:bg-hover disabled:pointer-events-none disabled:opacity-50" onClick={duplicateSelected}><Icon name="copy" /> Duplicate</button>
                  <button className="inline-flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-md border border-line bg-paper px-2.5 text-xs whitespace-nowrap text-foreground shadow-sm transition-colors hover:bg-hover disabled:pointer-events-none disabled:opacity-50" onClick={() => patchSelected({ locked: !selectedElements[0]?.locked })}>
                    <Icon name="lock" /> {selectedElements[0]?.locked ? 'Unlock' : 'Lock'}
                  </button>
                  <button className="inline-flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-md border border-line bg-paper px-2.5 text-xs whitespace-nowrap text-destructive shadow-sm transition-colors hover:bg-danger-soft disabled:pointer-events-none disabled:opacity-50" onClick={deleteSelected}><Icon name="trash" /> Delete</button>
                </div>
              </>
            ) : (
              <div className={`min-h-0 flex-[1_1_auto] overflow-y-auto px-2.5 py-2${sceneLocked ? ' pointer-events-none opacity-50' : ''}`}>
                <div className="flex flex-col gap-[7px] border-b border-line py-[9px] last:border-b-0 [&_input[type=range]]:w-full [&_input[type=range]]:accent-accent">
                  <span className="text-[11px] font-semibold tracking-[0.06em] text-muted uppercase">Canvas background</span>
                  <div className="flex flex-wrap gap-[5px]">
                    {(theme === 'dark' ? DARK_CANVAS_SWATCHES : LIGHT_CANVAS_SWATCHES).map((color) => (
                      <button
                        key={color}
                        className={`relative size-6 overflow-hidden rounded-md border-[1.5px] border-black/10 transition-shadow hover:ring-2 hover:ring-ring focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none dark:border-white/20${canvasBg.toLowerCase() === color.toLowerCase() ? ' ring-2 ring-accent ring-offset-2 ring-offset-paper' : ''}`}
                        style={{ background: color }}
                        onClick={() => setStyle((s) => ({ ...s, viewBackgroundColor: color }))}
                        aria-label={`Canvas ${color}`}
                      />
                    ))}
                    <ColorPicker
                      value={canvasBg}
                      onChange={(color) => setStyle((s) => ({ ...s, viewBackgroundColor: color }))}
                      label="Canvas background color"
                    />
                  </div>
                </div>
                <div className="flex flex-col gap-[7px] border-b border-line py-[9px] last:border-b-0 [&_input[type=range]]:w-full [&_input[type=range]]:accent-accent">
                  <label className="flex items-center gap-2 text-xs [&_input]:accent-accent">
                    <input type="checkbox" checked={Boolean(grid)} onChange={(e) => setGrid(e.target.checked ? 20 : null)} />
                    Show grid
                  </label>
                  <label className="flex items-center gap-2 text-xs [&_input]:accent-accent">
                    <input type="checkbox" checked={Boolean(favorite)} onChange={async (e) => {
                      const next = e.target.checked
                      setFavorite(next)
                      try {
                        await api.updateScene(sceneId, { favorite: next })
                      } catch {
                        flashError('Could not update the favorite.')
                      }
                    }} />
                    Favorite scene
                  </label>
                </div>
                <div className="flex flex-col gap-[7px] border-b border-line py-[9px] last:border-b-0 [&_input[type=range]]:w-full [&_input[type=range]]:accent-accent">
                  <span className="text-[11px] font-semibold tracking-[0.06em] text-muted uppercase">Scene</span>
                  <div className="grid grid-cols-2 gap-1.5 [&_div]:flex [&_div]:flex-col [&_div]:rounded-md [&_div]:bg-surface [&_div]:px-[9px] [&_div]:py-[7px] [&_strong]:text-sm [&_span]:text-[10px] [&_span]:text-muted dark:[&_div]:bg-elevated">
                    <div><strong>{elements.length}</strong><span>elements</span></div>
                    <div><strong>{selected.length}</strong><span>selected</span></div>
                    <div><strong>{slides.length}</strong><span>slides</span></div>
                    <div><strong>{Math.round(view.zoom * 100)}%</strong><span>zoom</span></div>
                  </div>
                </div>
                {!guestSession && (
                <div className="flex flex-col gap-[7px] border-b border-line py-[9px] last:border-b-0 [&_input[type=range]]:w-full [&_input[type=range]]:accent-accent">
                  <span className="text-[11px] font-semibold tracking-[0.06em] text-muted uppercase">Export</span>
                  <div className="flex flex-col gap-2">
                    <button type="button" className="inline-flex h-9 w-full shrink-0 items-center justify-start gap-2 rounded-md px-3 text-[13px] whitespace-nowrap text-foreground transition-colors hover:bg-hover" onClick={() => exportPng(elements, style.viewBackgroundColor)}><Icon name="download" size={16} /> Export PNG</button>
                    <button type="button" className="inline-flex h-9 w-full shrink-0 items-center justify-start gap-2 rounded-md px-3 text-[13px] whitespace-nowrap text-foreground transition-colors hover:bg-hover" onClick={() => exportSvg(elements, style.viewBackgroundColor)}><Icon name="image" size={16} /> Export SVG</button>
                    <button type="button" className="inline-flex h-9 w-full shrink-0 items-center justify-start gap-2 rounded-md px-3 text-[13px] whitespace-nowrap text-foreground transition-colors hover:bg-hover" onClick={() => exportPdf(slideGroups(elements), style.viewBackgroundColor)}><Icon name="play" size={16} /> Export slides as PDF</button>
                    <button type="button" className="inline-flex h-9 w-full shrink-0 items-center justify-start gap-2 rounded-md px-3 text-[13px] whitespace-nowrap text-foreground transition-colors hover:bg-hover" onClick={() => exportJson(elements, style as unknown as Record<string, unknown>)}><Icon name="code" size={16} /> Save to file</button>
                  </div>
                </div>
                )}
              </div>
            )}
          </aside>
        )}

        {panel === 'comments' && (
          <CommentsPanel
            sceneId={sceneId}
            session={session}
            readOnly={readOnly}
            onClose={() => setPanel('none')}
            onComments={(list) =>
              setSceneComments(
                list.map((c) => ({ id: c.id, x: c.x, y: c.y, resolved: c.resolved, body: c.body })),
              )
            }
            onCreateAtCursor={async (body) => {
              const at = cursorRef.current
              return api.addComment(sceneId, { body, x: at.x, y: at.y }).then(() => undefined)
            }}
          />
        )}

        <div className="footer pointer-events-none absolute inset-x-3 bottom-3 z-[19] flex items-center gap-3 [&>*]:pointer-events-auto">
          <div className="flex items-center gap-0.5 rounded-[10px] border border-line bg-paper p-[3px] shadow-[0_8px_20px_-14px_rgba(20,20,40,0.3)]">
            <Tooltip label="Undo (Ctrl+Z)" side="top">
              <button className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-foreground transition-colors hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50" onClick={undo} disabled={!history.past.length} title="Undo (Ctrl+Z)" aria-label="Undo">
                <Undo2 size={16} />
              </button>
            </Tooltip>
            <Tooltip label="Redo (Ctrl+Shift+Z)" side="top">
              <button className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-foreground transition-colors hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50" onClick={redo} disabled={!history.future.length} title="Redo (Ctrl+Shift+Z)" aria-label="Redo">
                <Redo2 size={16} />
              </button>
            </Tooltip>
            <div className="relative flex items-center">
              <Tooltip label="Zoom out" side="top">
                <button className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-foreground transition-colors hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50" onClick={() => zoomTo(view.zoom / 1.2)} title="Zoom out" aria-label="Zoom out"><Minus size={16} /></button>
              </Tooltip>
              <button
                className="inline-flex h-8 min-w-[46px] items-center justify-center rounded-md px-1.5 text-[11.5px] tabular-nums text-muted transition-colors hover:bg-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                onClick={() => setZoomMenu((v) => !v)}
                aria-label={`Zoom level ${Math.round(view.zoom * 100)} percent`}
                aria-expanded={zoomMenu}
                title="Zoom level"
              >
                {Math.round(view.zoom * 100)}%
              </button>
              <Tooltip label="Zoom in" side="top">
                <button className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-foreground transition-colors hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50" onClick={() => zoomTo(view.zoom * 1.2)} title="Zoom in" aria-label="Zoom in"><Plus size={16} /></button>
              </Tooltip>
              {zoomMenu && (
                <div className="absolute bottom-[42px] left-[42px] flex min-w-[120px] flex-col rounded-[10px] border border-line bg-paper p-1 shadow-[0_12px_28px_-14px_rgba(0,0,0,0.3)] [&_button]:rounded-md [&_button]:px-[9px] [&_button]:py-1.5 [&_button]:text-left [&_button]:text-xs [&_button:hover]:bg-surface">
                  {[50, 100, 200, 400].map((value) => (
                    <button key={value} onClick={() => { zoomTo(value / 100); setZoomMenu(false) }}>{value}%</button>
                  ))}
                  <button onClick={() => { fitToContent(); setZoomMenu(false) }}>Zoom to fit</button>
                </div>
              )}
            </div>
            <Tooltip label="Toggle minimap (Alt+M)" side="top">
              <button className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-foreground transition-colors hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50" title="Toggle minimap (Alt+M)" aria-label="Toggle minimap" aria-pressed={showMinimap} onClick={() => setShowMinimap((value) => !value)}>
                <MapIcon size={16} />
              </button>
            </Tooltip>
            {showMinimap && (
            <div className="absolute bottom-[52px] left-3 z-[55] h-[82px] w-[132px] cursor-pointer overflow-hidden rounded-md border border-line bg-paper shadow-[0_8px_24px_-12px_rgba(20,20,40,0.3)] dark:bg-elevated [&_svg]:block [&_svg]:size-full" title="Minimap" onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect()
              const area = minimap.content
              const x = ((e.clientX - rect.left) / rect.width) * area.width + area.x
              const y = ((e.clientY - rect.top) / rect.height) * area.height + area.y
              setView((v) => ({ ...v, scrollX: x - (wrapperRef.current?.clientWidth ?? 800) / v.zoom / 2, scrollY: y - (wrapperRef.current?.clientHeight ?? 600) / v.zoom / 2 }))
            }}>
              <svg viewBox={`${minimap.content.x} ${minimap.content.y} ${minimap.content.width} ${minimap.content.height}`} preserveAspectRatio="xMidYMid meet">
                {elements.map((el) => {
                  const b = elementBounds(el)
                  return <rect key={el.id} x={b.x} y={b.y} width={b.width} height={b.height} fill={el.backgroundColor !== 'transparent' ? el.backgroundColor : el.strokeColor} opacity={0.5} rx={2} />
                })}
                <rect x={minimap.viewport.x} y={minimap.viewport.y} width={minimap.viewport.width} height={minimap.viewport.height} fill="none" stroke={tokenColor('--accent') || '#c2410c'} strokeWidth={Math.max(1, minimap.content.width / 160)} />
              </svg>
            </div>
            )}
          </div>
          <div className="mx-auto rounded-full border border-line bg-paper px-3.5 py-[5px] whitespace-nowrap shadow-[0_8px_20px_-16px_rgba(20,20,40,0.3)] text-muted text-xs">
            {sceneLocked
              ? 'Scene locked · Shapes cannot change · Unlock in the toolbar'
              : readOnly
              ? 'View only · Scroll to pan · Ctrl+scroll to zoom'
              : selected.length
                ? 'Drag to move · Double-click to edit text · Delete to remove'
                : tool === 'select'
                  ? 'Drag a box to select · Scroll to pan · Ctrl+scroll to zoom'
                  : `Draw with the ${tool} tool`}
          </div>
          <div className="flex items-center gap-0.5 rounded-[10px] border border-line bg-paper p-[3px] shadow-[0_8px_20px_-14px_rgba(20,20,40,0.3)]">
            <button className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-foreground transition-colors hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50" title="Change theme" aria-label="Change theme" onClick={() => setTheme(themeRef.current === 'dark' ? 'light' : 'dark')}>
              <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
            </button>
          </div>
        </div>
      </div>

      {token && collab.status === 'failed' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-paper/95 p-6">
          <div className="flex max-w-[420px] flex-col items-center gap-2 text-center">
            <h2 className="m-0">Could not open this link</h2>
            <p className="text-muted text-sm">
              {collab.note || 'This link is not valid any more. Ask the host for a new one.'}
            </p>
            <Button type="button" onClick={onExit}>Back to my scenes</Button>
          </div>
        </div>
      )}
      {(sessionEnded || (token && collab.status === 'ended')) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-paper/95 p-6">
          <div className="flex max-w-[420px] flex-col items-center gap-2 text-center">
            <h2 className="m-0">This session has ended</h2>
            <p className="text-muted text-sm">
              The host ended the live session. Nothing was saved in this browser, so the scene is gone.
            </p>
            <Button type="button" onClick={onExit}>Back to my scenes</Button>
          </div>
        </div>
      )}
      {panel === 'share' && (
        <ShareDialog
          sceneId={sceneId}
          sceneTitle={title}
          live={
            collab.token
              ? {
                  token: collab.token,
                  selfId: collab.session?.selfId ?? '',
                  permission: collab.session?.permission ?? 'view',
                  role: collab.session?.role ?? 'leaf',
                  peers: collab.peers,
                  cursors: collab.cursors,
                  invites,
                  expiresAt: collab.session?.expiresAt ?? 0,
                  status: collab.status,
                  hostAway: collab.hostAway,
                  shareBaseUrl: collab.token ? shareBaseFor(collab.token) : null,
                }
              : null
          }
          onStart={startSession}
          onEnd={endSession}
          onInvite={addInvite}
          onRevoke={removeInvite}
          onTakeOver={takeOver}
          onClose={() => setPanel('none')}
        />
      )}
      <Modal open={panel === 'export' && !guestSession} onClose={() => setPanel('none')} title="Export">
            <h2>Export</h2>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-[9px] [&_button]:flex [&_button]:flex-col [&_button]:gap-[3px] [&_button]:rounded-[11px] [&_button]:border [&_button]:border-line [&_button]:p-[13px] [&_button]:text-left hover:[&_button]:border-accent hover:[&_button]:bg-surface [&_button_strong]:text-[13px] [&_button_span]:text-[11px] [&_button_span]:text-muted">
              <button onClick={() => void exportPng(elements, style.viewBackgroundColor, 1)}><Icon name="image" /><strong>PNG (1x)</strong><span>Small image</span></button>
              <button onClick={() => void exportPng(elements, style.viewBackgroundColor, 2)}><Icon name="image" /><strong>PNG (2x)</strong><span>High resolution</span></button>
              <button onClick={() => void exportJpeg(elements, style.viewBackgroundColor, 2)}><Icon name="image" /><strong>JPEG</strong><span>Compressed photo</span></button>
              <button onClick={() => void exportWebp(elements, style.viewBackgroundColor, 2)}><Icon name="image" /><strong>WebP</strong><span>Small modern image</span></button>
              <button onClick={() => exportSvg(elements, style.viewBackgroundColor)}><Icon name="code" /><strong>SVG</strong><span>Vector, editable</span></button>
                                <button onClick={() => exportJson(elements, style as unknown as Record<string, unknown>)}><Icon name="download" /><strong>Save to file</strong><span>.inkflow file</span></button>
              <button onClick={() => void exportPdf(slideGroups(elements), style.viewBackgroundColor)}><Icon name="play" /><strong>PDF</strong><span>One page per frame</span></button>
              <button onClick={() => { void copyImageToClipboard(elements, style.viewBackgroundColor, 2).then(() => flashSuccess('PNG copied to clipboard.')).catch(() => flashError('Clipboard copy failed.')) }}><Icon name="copy" /><strong>Copy image</strong><span>PNG to clipboard</span></button>
              <button onClick={() => { void navigator.clipboard?.writeText(JSON.stringify({ type: 'excalidraw', elements })); flashSuccess('Scene JSON copied.') }}><Icon name="copy" /><strong>Copy JSON</strong><span>To clipboard</span></button>
            </div>
            <p className="text-muted text-xs">PPTX export is not available in this build. Use PDF slides instead.</p>
            <div className="mt-[18px] flex justify-end gap-2"><button className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-md px-2.5 text-[13px] whitespace-nowrap text-foreground transition-colors hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50" onClick={() => setPanel('none')}>Close</button></div>
      </Modal>
      <Modal open={panel === 'help'} onClose={() => setPanel('none')} title="Keyboard shortcuts">
            <h2>Keyboard shortcuts</h2>
            <div className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-1.5">
              {[
                ['V', 'Selection'], ['H', 'Hand / pan'], ['R', 'Rectangle'], ['D', 'Diamond'],
                ['O', 'Ellipse'], ['A', 'Arrow'], ['L', 'Line'], ['P', 'Free draw'],
                ['T', 'Text'], ['S', 'Sticky note'], ['E', 'Eraser'], ['F', 'Frame'], ['K', 'Laser'],
                ['B', 'Bucket fill'], ['8', 'Web embed'], ['Shift+X', 'Draw to shape'],
                ['Cmd/Ctrl + Z', 'Undo'], ['Cmd/Ctrl + Shift + Z', 'Redo'], ['Cmd/Ctrl + D', 'Duplicate'],
                ['Cmd/Ctrl + C / X / V', 'Copy, cut, paste'], ['Cmd/Ctrl + A', 'Select all'], ['Delete', 'Delete selection'],
                ['Cmd/Ctrl + + / - / 0', 'Zoom in, out, fit'], ['?', 'Keyboard shortcuts'], ['Space + drag', 'Pan'],
                ['Cmd/Ctrl + Shift + L', 'Lock or unlock the scene'],
                ['Ctrl + scroll', 'Zoom'], ['Shift + drag', 'Straight line / keep aspect'], ['Arrow keys', 'Nudge selection'],
              ].map(([key, action]) => (
                <div key={key} className="flex items-center gap-2 text-xs [&_kbd]:min-w-11 [&_kbd]:rounded-[5px] [&_kbd]:border [&_kbd]:border-line [&_kbd]:bg-surface [&_kbd]:px-1.5 [&_kbd]:py-px [&_kbd]:text-center [&_kbd]:text-[10.5px]"><kbd>{key}</kbd><span>{action}</span></div>
              ))}
            </div>
            <div className="mt-[18px] flex justify-end gap-2"><button className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-md px-2.5 text-[13px] whitespace-nowrap text-foreground transition-colors hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50" onClick={() => setPanel('none')}>Close</button></div>
      </Modal>

      <Dialog
        open={!!savePrompt}
        onOpenChange={(open) => {
          if (!open) setSavePrompt(null)
        }}
      >
        <DialogContent className="max-w-[420px]">
          <form
            onSubmit={(event) => {
              event.preventDefault()
              void confirmSave()
            }}
          >
            <DialogHeader>
              <DialogTitle>Save to shapes library</DialogTitle>
              <DialogDescription>
                The selected shapes become a shape pack. Add it to any scene from the shapes library.
              </DialogDescription>
            </DialogHeader>
            <div className="mt-4">
              <Input
                autoFocus
                value={savePrompt?.name ?? ''}
                onChange={(event) => setSavePrompt({ name: event.target.value })}
                maxLength={60}
                aria-label="Shape pack name"
                placeholder="Shape pack name"
              />
            </div>
            <DialogFooter className="mt-5">
              <Button type="button" variant="ghost" size="sm" onClick={() => setSavePrompt(null)}>
                Cancel
              </Button>
              <Button type="submit" size="sm">
                Save {selected.length} shape{selected.length === 1 ? '' : 's'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Modal
        open={!!embedDraft}
        onClose={() => setEmbedDraft(null)}
        title="Web embed"
        description="Paste a link. The page shows inside the canvas."
        className="max-w-[460px] [&_input]:my-2.5 [&_input]:mb-4"
      >
        {embedDraft && (
          <form
            onSubmit={(event) => {
              event.preventDefault()
              insertEmbed()
            }}
          >
            <h2>Web embed</h2>
            <p className="text-muted text-xs">Paste a link. The page shows inside the canvas. Some sites block embedding.</p>
            <Input
              autoFocus
              value={embedDraft.url}
              onChange={(event) => setEmbedDraft({ ...embedDraft, url: event.target.value })}
              placeholder="https://example.com"
              aria-label="Embed URL"
            />
            <div className="mt-[18px] flex justify-end gap-2">
              <button type="button" className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-md px-2.5 text-[13px] whitespace-nowrap text-foreground transition-colors hover:bg-hover disabled:pointer-events-none disabled:opacity-50" onClick={() => setEmbedDraft(null)}>Cancel</button>
              <button type="submit" className="inline-flex h-9 shrink-0 items-center justify-center gap-[7px] rounded-md bg-accent px-3.5 text-[13px] font-medium whitespace-nowrap text-white shadow-sm transition-colors hover:bg-accent-strong disabled:pointer-events-none disabled:opacity-50">Insert</button>
            </div>
          </form>
        )}
      </Modal>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} items={commands} />

      <Modal open={docsOpen} onClose={() => setDocsOpen(false)} title="Documentation">
            <h2>Documentation</h2>
            <p className="text-muted text-xs">Keyboard shortcuts and command reference.</p>
            <div className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-1.5">
              {[
                ['Cmd/Ctrl + K', 'Command palette'],
                ['?', 'This documentation'],
                ['V', 'Selection'], ['H', 'Hand / pan'], ['R', 'Rectangle'], ['D', 'Diamond'],
                ['O', 'Ellipse'], ['A', 'Arrow'], ['L', 'Line'], ['P', 'Free draw'],
                ['T', 'Text'], ['S', 'Sticky note'], ['E', 'Eraser'], ['F', 'Frame'], ['K', 'Laser'],
                ['B', 'Bucket fill'], ['8', 'Web embed'], ['Shift+X', 'Draw to shape'],
                ['Cmd/Ctrl + Z', 'Undo'], ['Cmd/Ctrl + Shift + Z', 'Redo'], ['Cmd/Ctrl + D', 'Duplicate'],
                ['Cmd/Ctrl + C / X / V', 'Copy, cut, paste'], ['Cmd/Ctrl + A', 'Select all'], ['Delete', 'Delete selection'],
                ['Cmd/Ctrl + + / - / 0', 'Zoom in, out, fit'], ['Space + drag', 'Pan'],
                ['Ctrl + scroll', 'Zoom'], ['Shift + drag', 'Straight line / keep aspect'], ['Arrow keys', 'Nudge selection'],
              ].map(([key, action]) => (
                <div key={key} className="flex items-center gap-2 text-xs [&_kbd]:min-w-11 [&_kbd]:rounded-[5px] [&_kbd]:border [&_kbd]:border-line [&_kbd]:bg-surface [&_kbd]:px-1.5 [&_kbd]:py-px [&_kbd]:text-center [&_kbd]:text-[10.5px]"><kbd>{key}</kbd><span>{action}</span></div>
              ))}
            </div>
            <div className="mt-[18px] flex justify-end gap-2"><button className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-md px-2.5 text-[13px] whitespace-nowrap text-foreground transition-colors hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50" onClick={() => setDocsOpen(false)}>Close</button></div>
      </Modal>

      {presenting && (
        <div className="fixed inset-0 z-[300] flex flex-col bg-surface">
          <div className="grid min-h-0 flex-1 place-items-center p-7">
            <div className="flex max-h-full max-w-full overflow-hidden rounded-md bg-paper [&_svg]:max-h-[calc(100vh-130px)] [&_svg]:max-w-full [&_svg]:h-auto [&_svg]:w-auto" dangerouslySetInnerHTML={{
              __html: renderSceneSvg(presenting.slides[presenting.index] ?? [], {
                background: canvasBackground(),
                pad: 60,
              }).svg,
            }} />
          </div>
          <div className="flex items-center justify-center p-3.5">
            <div className="flex items-center gap-2 rounded-lg border border-line bg-paper px-2 py-1.5 shadow-sm">
              {presenting.slides.length > 1 && (
                <>
                  <IconButton
                    variant="ghost"
                    size="sm"
                    aria-label="Previous slide"
                    onClick={() => setPresenting((p) => (p ? { ...p, index: Math.max(0, p.index - 1) } : p))}
                    disabled={presenting.index === 0}
                  >
                    <Icon name="arrowLeft" />
                  </IconButton>
                  <span className="min-w-9 text-center text-xs text-muted">
                    {presenting.index + 1} / {presenting.slides.length}
                  </span>
                  <IconButton
                    variant="ghost"
                    size="sm"
                    aria-label="Next slide"
                    onClick={() => setPresenting((p) => (p ? { ...p, index: Math.min(p.slides.length - 1, p.index + 1) } : p))}
                    disabled={presenting.index >= presenting.slides.length - 1}
                  >
                    <Icon name="arrowRight" />
                  </IconButton>
                  <span className="mx-0.5 h-5 w-px bg-line" aria-hidden="true" />
                </>
              )}
              <Button variant="ghost" size="sm" onClick={() => void exportPdf(presenting.slides, canvasBackground())}>
                Export PDF
              </Button>
              <Button variant="outline" size="sm" onClick={() => setPresenting(null)}>
                <Icon name="x" size={14} /> Exit
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
