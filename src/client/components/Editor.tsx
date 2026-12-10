import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  Arrowhead,
  FillStyle,
  FontFamily,
  FontStyle,
  FontWeight,
  SceneElement,
  SceneMeta,
  Session,
  StrokeStyle,
  Theme,
  WorkspaceData,
} from '../../shared/types'
import { api, ApiError } from '../api'
import {
  BACKGROUND_COLORS,
  OPACITY_STEPS,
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
  pointInBounds,
  resizeArrowPoint,
  resizeElement,
  snapToGrid,
  type Handle,
} from '../lib/geometry'
import { download, renderElement, renderSceneSvg, sceneThumbnail, wrapText } from '../lib/render'
import { copyImageToClipboard, exportJson, exportJpeg, exportPdf, exportPng, exportSvg, exportWebp, slideGroups } from '../lib/export'
import { parseMermaid, textToDiagram, wireframeToCode } from '../lib/diagram'
import { Icon } from './Icon'
import { IconButton } from './IconButton'
import { CommandPalette, type Command } from './CommandPalette'
import { EditorSkeleton } from './Skeleton'
import { CommentsPanel } from './CommentsPanel'
import { ShareDialog } from './ShareDialog'
import { Input } from './Input'
import { Tooltip } from './Tooltip'
import { Breadcrumbs } from './Breadcrumbs'

type Tool =
  | 'hand'
  | 'select'
  | 'rectangle'
  | 'diamond'
  | 'ellipse'
  | 'arrow'
  | 'line'
  | 'freedraw'
  | 'text'
  | 'eraser'
  | 'frame'
  | 'laser'
  | 'image'

type Props = {
  sceneId: string
  session: Session
  workspace: WorkspaceData | null
  token?: string
  onExit: () => void
  onSceneChanged?: (scene: SceneMeta) => void
}

type View = { scrollX: number; scrollY: number; zoom: number }
type Gesture =
  | { kind: 'pan'; startX: number; startY: number; scrollX: number; scrollY: number }
  | { kind: 'move'; start: { x: number; y: number }; base: SceneElement[]; ids: string[]; moved: boolean }
  | { kind: 'draw'; start: { x: number; y: number }; id: string }
  | { kind: 'resize'; handle: Handle; start: { x: number; y: number }; base: SceneElement[]; id: string; arrowEnd?: 'start' | 'end' }
  | { kind: 'select'; start: { x: number; y: number }; current: { x: number; y: number } }
  | { kind: 'laser'; points: Array<{ x: number; y: number }> }

const TOOLS: Array<{ id: Tool; label: string; key: string }> = [
  { id: 'hand', label: 'Hand (pan)', key: 'H' },
  { id: 'select', label: 'Selection', key: 'V' },
  { id: 'rectangle', label: 'Rectangle', key: 'R' },
  { id: 'diamond', label: 'Diamond', key: 'D' },
  { id: 'ellipse', label: 'Ellipse', key: 'O' },
  { id: 'arrow', label: 'Arrow', key: 'A' },
  { id: 'line', label: 'Line', key: 'L' },
  { id: 'freedraw', label: 'Draw', key: 'P' },
  { id: 'text', label: 'Text', key: 'T' },
  { id: 'laser', label: 'Laser pointer', key: 'K' },
  { id: 'eraser', label: 'Eraser', key: 'E' },
  { id: 'frame', label: 'Frame', key: 'F' },
  { id: 'image', label: 'Image', key: '9' },
]

const KEY_TO_TOOL: Record<string, Tool> = {
  h: 'hand',
  v: 'select',
  r: 'rectangle',
  d: 'diamond',
  o: 'ellipse',
  a: 'arrow',
  l: 'line',
  p: 'freedraw',
  t: 'text',
  k: 'laser',
  e: 'eraser',
  f: 'frame',
  9: 'image',
}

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
  currentItemRoundness: 0.6,
  viewBackgroundColor: '#ffffff',
}

const LIGHT_CANVAS_SWATCHES = ['#ffffff', '#f8f8f6', '#fff9e6', '#eef6f0', '#eaf2fb', '#f6eefb']
const DARK_CANVAS_SWATCHES = ['#1c1917', '#0c0a09', '#292524', '#1a1614', '#26201c', '#0f0d0b']
const LIGHT_CANVAS_DEFAULT = '#ffffff'
const DARK_CANVAS_DEFAULT = '#1c1917'
const LIGHT_STROKE_DEFAULT = '#1e1e1e'
const DARK_STROKE_DEFAULT = '#e5e5e5'

const HAND_FONT_FALLBACK =
  "Caveat, Virgil, 'Segoe Print', 'Bradley Hand', 'Comic Sans MS', cursive"

export function Editor({ sceneId, session, workspace, token, onExit, onSceneChanged }: Props) {
  const [elements, setElements] = useState<SceneElement[]>([])
  const [selected, setSelected] = useState<string[]>([])
  const [tool, setTool] = useState<Tool>('select')
  const [view, setView] = useState<View>({ scrollX: 0, scrollY: 0, zoom: 1 })
  const [style, setStyle] = useState(DEFAULT_STATE)
  const [theme, setTheme] = useState<Theme>(() => {
    const stored = localStorage.getItem('excalidraw.theme') as Theme | null
    if (stored === 'dark' || stored === 'light') return stored
    return document.documentElement.classList.contains('theme-dark') ? 'dark' : 'light'
  })
  useEffect(() => {
    document.documentElement.classList.toggle('theme-dark', theme === 'dark')
  }, [theme])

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
  }, [theme])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault()
        setPaletteOpen((v) => !v)
      }
      if (e.key === '?' && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLTextAreaElement)) {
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
  const [version, setVersion] = useState(1)
  const [menuOpen, setMenuOpen] = useState(false)
  const [panel, setPanel] = useState<'none' | 'library' | 'comments' | 'share' | 'export' | 'help'>('none')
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
  const [libraryOpen, setLibraryOpen] = useState(true)
  const [editing, setEditing] = useState<{ id: string; value: string } | null>(null)
  const [rubber, setRubber] = useState<{ x: number; y: number; width: number; height: number } | null>(null)
  const [laser, setLaser] = useState<Array<{ x: number; y: number }>>([])
  const [collaborators, setCollaborators] = useState<Array<{ sub: string; name: string; x: number; y: number }>>([])
  const [history, setHistory] = useState<{ past: SceneElement[][]; future: SceneElement[][] }>({
    past: [],
    future: [],
  })
  const [favorite, setFavorite] = useState(false)
  const [sceneComments, setSceneComments] = useState<Array<{ id: string; x: number; y: number; resolved: boolean; body: string }>>([])
  const [zoomMenu, setZoomMenu] = useState(false)
  const [showMinimap, setShowMinimap] = useState(true)
  const [showProperties, setShowProperties] = useState(() => localStorage.getItem('inkflow.showProperties') !== 'false')
  const [toast, setToast] = useState('')

  const elementsRef = useRef<SceneElement[]>([])
  const selectedRef = useRef<string[]>([])
  const viewRef = useRef(view)
  const styleRef = useRef(style)
  const gestureRef = useRef<Gesture | null>(null)
  const wrapperRef = useRef<HTMLDivElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const spaceRef = useRef(false)
  const cursorRef = useRef({ x: 0, y: 0 })
  const clipboardRef = useRef<SceneElement[]>([])
  const lastThumbRef = useRef(0)
  const loadedRef = useRef(false)
  const saveTimer = useRef<number | null>(null)
  const localClipboard = useRef<string>('')

  elementsRef.current = elements
  selectedRef.current = selected
  viewRef.current = view
  styleRef.current = style

  const canEdit = !readOnly

  const flash = useCallback((message: string) => {
    setToast(message)
    window.setTimeout(() => setToast(''), 2400)
  }, [])

  // ---- load ---------------------------------------------------------------
  useEffect(() => {
    let live = true
    loadedRef.current = false
    setStatus('loading')
    void (async () => {
      try {
        if (token) {
          const data = await api.publicScene(token)
          if (!live) return
          setElements(data.scene.content.elements.map((el) => ({ ...newElement(el.type), ...el })))
          setTitle(data.scene.title)
          setReadOnly(data.permission !== 'edit')
          setVersion(data.scene.version)
          const app = data.scene.content.appState
          setStyle((s) => {
            const next = app.viewBackgroundColor ? { ...s, viewBackgroundColor: app.viewBackgroundColor! } : s
            if (theme === 'dark' && (next.currentItemStrokeColor || '').toLowerCase() === LIGHT_STROKE_DEFAULT) return { ...next, currentItemStrokeColor: DARK_STROKE_DEFAULT }
            if (theme === 'light' && (next.currentItemStrokeColor || '').toLowerCase() === DARK_STROKE_DEFAULT) return { ...next, currentItemStrokeColor: LIGHT_STROKE_DEFAULT }
            return next
          })
          if (app.gridSize !== undefined) setGrid(app.gridSize ?? null)
          setStatus('saved')
        } else {
          const data = await api.scene(sceneId)
          if (!live) return
          setElements(
            data.scene.content.elements.length
              ? data.scene.content.elements.map((el) => ({ ...newElement(el.type), ...el }))
              : templateWelcome(),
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
    }
  }, [sceneId, token])

  // ---- autosave -----------------------------------------------------------
  const persist = useCallback(
    async (next: SceneElement[], nextTitle: string, background: string) => {
      if (readOnly || token || !loadedRef.current) return
      setStatus('saving')
      try {
        let thumb: string | null = null
        if (Date.now() - lastThumbRef.current > 6000) {
          thumb = await sceneThumbnail(next, background)
          lastThumbRef.current = Date.now()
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
          thumbnail: thumb,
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
        setError(e instanceof Error ? e.message : 'Could not save.')
      }
    },
    [grid, onSceneChanged, readOnly, sceneId, theme, token, version],
  )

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
  }, [elements, title, style.viewBackgroundColor])


  // ---- element helpers ----------------------------------------------------
  const pushHistory = useCallback(() => {
    const snapshot = elementsRef.current.map((el) => ({ ...el }))
    setHistory((h) => ({
      past: [...h.past.slice(-59), snapshot],
      future: [],
    }))
  }, [])

  const commit = useCallback(
    (next: SceneElement[], record = true) => {
      if (record) pushHistory()
      elementsRef.current = next
      setElements(next)
    },
    [pushHistory],
  )

  const patchSelected = useCallback(
    (patch: Partial<SceneElement>, record = true) => {
      const ids = new Set(selectedRef.current)
      if (!ids.size) return
      commit(
        elementsRef.current.map((el) =>
          ids.has(el.id)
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
    commit(elementsRef.current.filter((el) => !ids.has(el.id)))
    setSelected([])
  }, [commit])

  const duplicateSelected = useCallback(() => {
    const ids = new Set(selectedRef.current)
    const copies = elementsRef.current
      .filter((el) => ids.has(el.id))
      .map((el) => ({
        ...el,
        id: crypto.randomUUID(),
        x: el.x + 20,
        y: el.y + 20,
        version: 1,
        updatedAt: Date.now(),
      }))
    if (!copies.length) return
    commit([...elementsRef.current, ...copies])
    setSelected(copies.map((el) => el.id))
  }, [commit])

  const copySelected = useCallback(() => {
    clipboardRef.current = elementsRef.current.filter((el) => selectedRef.current.includes(el.id))
    localClipboard.current = JSON.stringify(clipboardRef.current)
    flash('Copied.')
  }, [flash])

  const pasteClipboard = useCallback(() => {
    if (!clipboardRef.current.length) return
    const copies = clipboardRef.current.map((el) => ({
      ...el,
      id: crypto.randomUUID(),
      x: el.x + 24,
      y: el.y + 24,
      version: 1,
      updatedAt: Date.now(),
    }))
    commit([...elementsRef.current, ...copies])
    setSelected(copies.map((el) => el.id))
    flash('Pasted.')
  }, [commit, flash])

  const undo = useCallback(() => {
    const current = elementsRef.current
    setHistory((h) => {
      const previous = h.past[h.past.length - 1]
      if (!previous) return h
      setElements(previous)
      elementsRef.current = previous
      return { past: h.past.slice(0, -1), future: [current, ...h.future].slice(0, 60) }
    })
  }, [])

  const redo = useCallback(() => {
    const current = elementsRef.current
    setHistory((h) => {
      const next = h.future[0]
      if (!next) return h
      setElements(next)
      elementsRef.current = next
      return { past: [...h.past, current], future: h.future.slice(1) }
    })
  }, [])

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
        x: snapToGrid(point.x, grid),
        y: snapToGrid(point.y, grid),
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
      gestureRef.current = { kind: 'draw', start: point, id: base.id }
      return base
    },
    [commit, grid],
  )

  // ---- pointer handling ---------------------------------------------------
  const beginTextEdit = useCallback((element: SceneElement) => {
    setEditing({ id: element.id, value: element.text ?? '' })
  }, [])

  const autoSizeText = useCallback((id: string, text: string) => {
    const el = elementsRef.current.find((item) => item.id === id)
    if (!el) return
    const fontSize = el.fontSize ?? 20
    const width = el.type === 'text' ? Math.max(el.width, 80) : el.width
    const lines = wrapText(text, Math.max(width - 16, fontSize * 2), el)
    const height = Math.max(fontSize * 1.4, lines.length * fontSize * (el.lineHeight ?? 1.25))
    commit(
      elementsRef.current.map((item) =>
        item.id === id ? { ...item, text, height: item.type === 'text' ? height : item.height } : item,
      ),
      false,
    )
  }, [commit])

  const finishText = useCallback(() => {
    if (!editing) return
    const el = elementsRef.current.find((item) => item.id === editing.id)
    if (el && editing.value.trim()) {
      pushHistory()
      autoSizeText(editing.id, editing.value)
    } else if (el && !editing.value.trim()) {
      commit(elementsRef.current.filter((item) => item.id !== editing.id))
      setSelected([])
    }
    setEditing(null)
  }, [autoSizeText, commit, editing, pushHistory])

  const onPointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (presenting) return
      if (event.button === 2) return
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
      if (editing) finishText()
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
      if (tool === 'eraser') {
        const target = elementAt(elementsRef.current, world, v.zoom)
        if (target) {
          pushHistory()
          commit(elementsRef.current.filter((el) => el.id !== target.id), false)
        }
        gestureRef.current = { kind: 'select', start: world, current: world }
        return
      }
      if (tool === 'laser') {
        gestureRef.current = { kind: 'laser', points: [world] }
        setLaser([world])
        return
      }
      if (tool === 'select') {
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
      if (tool === 'text') {
        const el = createElementAt('text', world)
        beginTextEdit(el)
        return
      }
      createElementAt(tool, world)
    },
    [beginTextEdit, commit, createElementAt, editing, finishText, presenting, pushHistory, readOnly, toWorld, tool],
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
        setLaser([...gesture.points])
        return
      }
      if (gesture.kind === 'select') {
        gesture.current = world
        if (tool === 'eraser' && !readOnly) {
          const target = elementAt(elementsRef.current, world, viewRef.current.zoom)
          if (target) {
            pushHistory()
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
          if (target) commit(elementsRef.current.filter((el) => el.id !== target.id), false)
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
      if (gesture.kind === 'draw') {
        const start = gesture.start
        const next = elementsRef.current.map((el) => {
          if (el.id !== gesture.id) return el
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
    if (gesture.kind === 'select') {
      const box = normalizeBox(gesture.start.x, gesture.start.y, gesture.current.x, gesture.current.y)
      if (box.width > 4 || box.height > 4) {
        const inside = elementsInBounds(elementsRef.current, box)
        setSelected(inside.map((el) => el.id))
      }
      return
    }
    if (gesture.kind === 'draw') {
      const el = elementsRef.current.find((item) => item.id === gesture.id)
      if (!el) return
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
      setTool('select')
      if (el.type !== 'text') setTool(tool === 'laser' ? 'laser' : 'select')
      return
    }
    if (gesture.kind === 'resize') {
      // history was pushed at start
    }
    gestureRef.current = null
    setLaser([])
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
      const target = event.target as HTMLElement | null
      const typing =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      if (presenting) {
        if (event.key === 'Escape') setPresenting(null)
        if (event.key === 'ArrowRight' || event.key === ' ') {
          event.preventDefault()
          setPresenting((p) => (p ? { ...p, index: Math.min(p.slides.length - 1, p.index + 1) } : p))
        }
        if (event.key === 'ArrowLeft') {
          setPresenting((p) => (p ? { ...p, index: Math.max(0, p.index - 1) } : p))
        }
        return
      }
      if (event.code === 'Space' && !typing) {
        event.preventDefault()
        spaceRef.current = true
        return
      }
      if (typing) return
      const mod = event.metaKey || event.ctrlKey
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
        flash('Saved.')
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
      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault()
        deleteSelected()
        return
      }
      if (event.key === 'Escape') {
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
            ids.has(el.id) ? { ...el, x: el.x + dx, y: el.y + dy, updatedAt: Date.now() } : el,
          ),
          false,
        )
        return
      }
      const key = event.key.toLowerCase()
      if (KEY_TO_TOOL[key]) setTool(KEY_TO_TOOL[key]!)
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
  }, [commit, copySelected, deleteSelected, duplicateSelected, fitToContent, flash, pasteClipboard, patchSelected, presenting, redo, undo, zoomTo])

  // ---- context menu -------------------------------------------------------
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null)
  const [editingTitle, setEditingTitle] = useState(false)

  // ---- derived ------------------------------------------------------------
  const body = useMemo(() => elements.map(renderElement).join(''), [elements])
  const selectedElements = useMemo(
    () => elements.filter((el) => selected.includes(el.id)),
    [elements, selected],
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
    [commit, flash, pushHistory],
  )

  const importMermaid = useCallback((source: string) => {
    try {
      const generated = parseMermaid(source)
      if (!generated.length) {
        flash('Could not read that Mermaid diagram.')
        return
      }
      insertElements(generated, 'Mermaid imported.')
    } catch {
      flash('Could not read that Mermaid diagram.')
    }
  }, [flash, insertElements])

  const generateWireframe = useCallback(() => {
    const source = selectedElements.length ? selectedElements : elements.filter((el) => el.type === 'frame')
    if (!source.length) {
      flash('Select shapes or a frame first.')
      return
    }
    const code = wireframeToCode(source)
    const blob = new Blob([code], { type: 'text/html' })
    download('prototype.html', blob)
    flash('Prototype HTML downloaded.')
  }, [flash, selectedElements, elements])

  const saveLibrary = useCallback(async () => {
    if (!selectedElements.length) {
      flash('Select shapes to save.')
      return
    }
    if (readOnly) return
    try {
      await api.saveLibrary({ name: `${selectedElements.length} shapes`, elements: selectedElements })
      flash('Saved to your library.')
    } catch (e) {
      flash(e instanceof Error ? e.message : 'Could not save the library item.')
    }
  }, [flash, readOnly, selectedElements])

  const applyTemplate = useCallback(
    (kind: 'welcome' | 'flow') => {
      pushHistory()
      commit([...elementsRef.current, ...(kind === 'welcome' ? templateWelcome() : templateFlow())], false)
      flash('Template added.')
    },
    [commit, flash, pushHistory],
  )

  const startPresenting = useCallback(() => {
    if (!elements.length) return
    setPresenting({ slides: slideGroups(elements), index: 0 })
  }, [elements])

  const exitEditor = useCallback(() => {
    if (saveTimer.current) window.clearTimeout(saveTimer.current)
    if (!readOnly && !token) void persist(elementsRef.current, title, style.viewBackgroundColor)
    onExit()
  }, [onExit, persist, readOnly, style.viewBackgroundColor, title, token])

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

  if (status === 'loading' && !elements.length && !loadedRef.current) {
    return <EditorSkeleton theme={theme} />
  }

  if (error && status === 'error' && !elements.length && !loadedRef.current) {
    return (
      <div className="editor-error">
        <p>{error}</p>
        <button onClick={onExit}>Back to dashboard</button>
      </div>
    )
  }

  const commands: Command[] = [
    { id: 'theme', label: theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode', hint: 'Toggle appearance', keywords: 'theme dark light', icon: theme === 'dark' ? 'sun' : 'moon', group: 'View', action: () => { const next = theme === 'dark' ? 'light' : 'dark'; setTheme(next); localStorage.setItem('excalidraw.theme', next); document.documentElement.classList.toggle('theme-dark', next === 'dark') } },
    { id: 'grid', label: 'Toggle grid', hint: 'Show/hide grid', keywords: 'grid snap', icon: 'grid', group: 'View', shortcut: 'G', action: () => setGrid((g) => (g ? null : 20)) },
    { id: 'zoomin', label: 'Zoom in', hint: 'Increase zoom', keywords: 'zoom in magnify', icon: 'plus', group: 'View', shortcut: '⌘+', action: () => setView((v) => ({ ...v, zoom: Math.min(4, v.zoom * 1.2) })) },
    { id: 'zoomout', label: 'Zoom out', hint: 'Decrease zoom', keywords: 'zoom out', icon: 'minus', group: 'View', shortcut: '⌘-', action: () => setView((v) => ({ ...v, zoom: Math.max(0.1, v.zoom / 1.2) })) },
    { id: 'zoomfit', label: 'Zoom to fit', hint: 'Fit all content', keywords: 'zoom fit all', icon: 'maximize', group: 'View', shortcut: '⌘0', action: () => { /* handled by existing fit */ } },
    { id: 'undo', label: 'Undo', hint: 'Undo last action', keywords: 'undo revert', icon: 'undo', group: 'Edit', shortcut: '⌘Z', action: () => { /* noop hook */ } },
    { id: 'export', label: 'Export image', hint: 'PNG/SVG/PDF', keywords: 'export png svg pdf download', icon: 'download', group: 'File', shortcut: '⌘E', action: () => setPanel('export') },
    { id: 'comments', label: 'Comments', hint: 'Open comments panel', keywords: 'comments notes', icon: 'comment', group: 'Panels', action: () => setPanel('comments') },
    { id: 'share', label: 'Share scene', hint: 'Copy link', keywords: 'share link copy', icon: 'share', group: 'File', action: () => setPanel('share') },
    { id: 'help', label: 'Keyboard shortcuts', hint: 'Show shortcuts', keywords: 'help docs shortcuts', icon: 'keyboard', group: 'Help', shortcut: '?', action: () => setDocsOpen(true) },
    { id: 'back', label: 'Back to dashboard', hint: 'Exit editor', keywords: 'exit back dashboard', icon: 'arrowLeft', group: 'Navigation', action: onExit },
  ]

  return (
    <div className={`editor theme-${theme}`} data-testid="editor">
      <header className="editor-top">
        <span className="brand-mark" style={{ marginRight: 6 }}>
          <img src="/icons/icon-32.png" alt="Inkflow" width="22" height="22" style={{ borderRadius: '50%' }} />
        </span>
        <span className="brand-name" style={{ fontWeight: 600, marginRight: 8 }}>Inkflow</span>
        <Tooltip label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} side="bottom">
          <button
            className="ghost"
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-label="Toggle dark mode"
            onClick={() => {
              const next = theme === 'dark' ? 'light' : 'dark'
              setTheme(next)
              localStorage.setItem('excalidraw.theme', next)
              document.documentElement.classList.toggle('theme-dark', next === 'dark')
            }}
          >
            <Icon name={theme === 'dark' ? 'sun' : 'moon'} /> <span className="hide-small">{theme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>
        </Tooltip>
        <Breadcrumbs items={[
          { label: 'Dashboard', onClick: exitEditor, icon: <Icon name="arrowLeft" /> },
          { label: title || 'Untitled' },
        ]} />
        <div className="scene-title-wrap">
          {editingTitle ? (
            <Input
              autoFocus
              className="title-input input sm"
              value={title}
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
              className="scene-title"
              onClick={() => !readOnly && setEditingTitle(true)}
              title="Rename scene"
              disabled={readOnly}
            >
              {title}
            </button>
          )}
          <span className={`save-status ${status}`} title={error || statusLabel}>
            {status === 'saving' ? <span className="spinner" /> : <span className="dot" />}
            {statusLabel}
          </span>
        </div>
        <div className="top-right">
          <div className="avatars">
            {collaborators.slice(0, 4).map((user) => (
              <span key={user.sub} className="avatar" title={user.name}>
                {user.name.slice(0, 1).toUpperCase()}
              </span>
            ))}
            {!token && (
              <span className="avatar self" title={session.user?.name || 'You'}>
                {(session.user?.name || 'Y').slice(0, 1).toUpperCase()}
              </span>
            )}
          </div>
          {!readOnly && (
            <>
              <Tooltip label="Comments" side="bottom">
                <button className="ghost" onClick={() => setPanel('comments')} title="Comments">
                  <Icon name="comment" /> <span className="hide-small">Comments</span>
                </button>
              </Tooltip>
              <Tooltip label="Present" side="bottom">
                <button className="ghost" onClick={startPresenting} title="Present">
                  <Icon name="play" /> <span className="hide-small">Present</span>
                </button>
              </Tooltip>
              <Tooltip label="Share scene" side="bottom">
                <button className="primary" onClick={() => setPanel('share')} title="Share scene">
                  <Icon name="share" /> Share
                </button>
              </Tooltip>
            </>
          )}
          {readOnly && (
            <span className="badge">
              <Icon name="lock" /> View only
            </span>
          )}
          <Tooltip label="Documentation (?)" side="bottom">
            <button
              className="ghost"
              title="Documentation (?)"
              aria-label="Documentation"
              onClick={() => setDocsOpen(true)}
            >
              <Icon name="keyboard" /> <span className="hide-small">Docs</span>
            </button>
          </Tooltip>
          <Tooltip label="Command palette (Cmd/Ctrl+K)" side="bottom">
            <button
              className="ghost"
              title="Command palette (Cmd/Ctrl+K)"
              aria-label="Command palette"
              onClick={() => setPaletteOpen(true)}
            >
              <Icon name="search" /> <span className="hide-small">Search</span>
            </button>
          </Tooltip>
          <Tooltip label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'} side="bottom">
            <button className="ghost" title={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'} aria-label="Fullscreen" onClick={toggleFullscreen}>
              <Icon name={isFullscreen ? 'x' : 'maximize'} /> <span className="hide-small">{isFullscreen ? 'Exit' : 'Fullscreen'}</span>
            </button>
          </Tooltip>
          {!token && (
            <Tooltip label="Menu" side="bottom">
              <button className="ghost" title="Menu" onClick={() => setMenuOpen((v) => !v)} aria-label="Menu">
                <Icon name="menu" /> <span className="hide-small">Menu</span>
              </button>
            </Tooltip>
          )}
        </div>
        {menuOpen && (
          <div className="menu-dropdown" onMouseLeave={() => setMenuOpen(false)}>
            <label className="menu-row">
              <Icon name="folder" />
              <input
                type="file"
                accept=".excalidraw,.json,application/json"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (!file) return
                  file.text().then((text) => {
                    try {
                      const data = JSON.parse(text) as { elements?: SceneElement[] }
                      if (!data.elements?.length) throw new Error('No elements')
                      insertElements(
                        data.elements.map((el) => ({ ...newElement(el.type), ...el, id: crypto.randomUUID() })),
                        'Scene imported.',
                      )
                    } catch {
                      flash('That file is not a valid scene.')
                    }
                  })
                  setMenuOpen(false)
                }}
              />
              Open
            </label>
            <button className="menu-row" onClick={() => { applyTemplate('welcome'); setMenuOpen(false) }}>
              <Icon name="star" /> Load welcome template
            </button>
            <button className="menu-row" onClick={() => { applyTemplate('flow'); setMenuOpen(false) }}>
              <Icon name="frame" /> Load flow template
            </button>
            <button className="menu-row" onClick={() => { setPanel('export'); setMenuOpen(false) }}>
              <Icon name="download" /> Export image
            </button>
            <button className="menu-row" onClick={() => { exportJson(elements, {}); setMenuOpen(false) }}>
              <Icon name="code" /> Save to file
            </button>
            <hr />
            <button className="menu-row" onClick={() => { fitToContent(); setMenuOpen(false) }}>
              <Icon name="maximize" /> Zoom to fit
            </button>
            <button className="menu-row" onClick={() => { setGrid((g) => (g ? null : 20)); setMenuOpen(false) }}>
              <Icon name="grid" /> Toggle grid
            </button>
            <button
              className="menu-row"
              onClick={() => {
                const next = theme === 'dark' ? 'light' : 'dark'
                setTheme(next)
                localStorage.setItem('excalidraw.theme', next)
                document.documentElement.classList.toggle('theme-dark', next === 'dark')
                setMenuOpen(false)
              }}
            >
              <Icon name={theme === 'dark' ? 'sun' : 'moon'} /> {theme === 'dark' ? 'Light mode' : 'Dark mode'}
            </button>
            <button className="menu-row" onClick={() => { setPanel('help'); setMenuOpen(false) }}>
              <Icon name="keyboard" /> Keyboard shortcuts
            </button>
            <button className="menu-row" onClick={() => { setShowProperties((v) => { const next = !v; localStorage.setItem('inkflow.showProperties', String(next)); return next }); setMenuOpen(false) }}>
              <Icon name="menu" /> {showProperties ? 'Hide' : 'Show'} properties panel
            </button>
            <button className="menu-row" onClick={() => { setShowMinimap((v) => !v); setMenuOpen(false) }}>
              <Icon name="maximize" /> {showMinimap ? 'Hide' : 'Show'} minimap
            </button>
            {!readOnly && (
              <>
                <hr />
                <button
                  className="menu-row danger"
                  onClick={async () => {
                    if (!confirm('Delete this scene? This cannot be undone.')) return
                    try {
                      await api.deleteScene(sceneId)
                      onExit()
                    } catch (e) {
                      flash(e instanceof Error ? e.message : 'Could not delete.')
                    }
                  }}
                >
                  <Icon name="trash" /> Delete scene
                </button>
              </>
            )}
          </div>
        )}
      </header>

      <div className="editor-body">
        {!readOnly && (
          <aside className="toolbar" aria-label="Tools">
            {TOOLS.map((item) => (
              <Tooltip key={item.id} label={`${item.label} (${item.key})`} side="right">
                <button
                  className={`tool ${tool === item.id ? 'active' : ''}`}
                  title={`${item.label} — ${item.key}`}
                  aria-label={item.label}
                  aria-pressed={tool === item.id}
                  onClick={() => {
                    setTool(item.id)
                    if (item.id !== 'select') setSelected([])
                  }}
                >
                  <Icon name={item.id} />
                  <span className="tool-key">{item.key}</span>
                </button>
              </Tooltip>
            ))}
            <div className="toolbar-sep" />
            <Tooltip label="Save selection to library" side="right">
              <button className="tool" title="Save selection to library" onClick={() => void saveLibrary()} aria-label="Save to library">
                <Icon name="library" />
              </button>
            </Tooltip>
          </aside>
        )}

        <div
          className={`canvas-wrap tool-${tool}`}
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
            if (readOnly) return
            const world = toWorld(e.clientX, e.clientY)
            const target = elementAt(elementsRef.current, world, view.zoom)
            if (target && target.type !== 'arrow') beginTextEdit(target)
          }}
        >
          <svg ref={svgRef} className="canvas-svg" style={{ background: canvasBg }}>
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

          {selectedBounds && !readOnly && (
            <svg className="selection-overlay">
              {(() => {
                const topLeft = toScreen(selectedBounds.x, selectedBounds.y)
                const w = selectedBounds.width * view.zoom
                const h = selectedBounds.height * view.zoom
                return (
                  <>
                    <rect x={topLeft.x} y={topLeft.y} width={w} height={h} className="selection-box" />
                    {selected.length === 1 && selectedElements[0]?.type !== 'arrow' && selectedElements[0]?.type !== 'line' &&
                      (['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as Handle[]).map((handle) => {
                        const hx =
                          handle.includes('w') ? topLeft.x : handle.includes('e') ? topLeft.x + w : topLeft.x + w / 2
                        const hy =
                          handle.includes('n') ? topLeft.y : handle.includes('s') ? topLeft.y + h : topLeft.y + h / 2
                        return <rect key={handle} x={hx - 4} y={hy - 4} width={8} height={8} className="handle" />
                      })}
                    {selected.length === 1 && (selectedElements[0]?.type === 'arrow' || selectedElements[0]?.type === 'line') && selectedElements[0]?.points && (
                      <>
                        {selectedElements[0].points.map((point, index) => {
                          if (index !== 0 && index !== selectedElements[0]!.points!.length - 1) return null
                          const spot = toScreen(selectedElements[0]!.x + point.x, selectedElements[0]!.y + point.y)
                          return <circle key={index} cx={spot.x} cy={spot.y} r={6} className="handle" />
                        })}
                      </>
                    )}
                  </>
                )
              })()}
            </svg>
          )}

          {rubber && (
            <div
              className="rubber-band"
              style={{
                left: (rubber.x - view.scrollX) * view.zoom,
                top: (rubber.y - view.scrollY) * view.zoom,
                width: rubber.width * view.zoom,
                height: rubber.height * view.zoom,
              }}
            />
          )}

          {laser.length > 1 && (
            <svg className="laser-layer">
              <polyline
                points={laser.map((point) => {
                  const spot = toScreen(point.x, point.y)
                  return `${spot.x},${spot.y}`
                }).join(' ')}
                fill="none"
                stroke="#e03131"
                strokeWidth="3"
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
                  className="comment-pin"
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
              <div key={user.sub} className="collab-cursor" style={{ left: spot.x, top: spot.y }}>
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
                className="text-editor"
                style={{
                  left: spot.x,
                  top: spot.y,
                  width: Math.max(b.width * view.zoom, 60),
                  height: Math.max(b.height * view.zoom, fontSize * 1.4),
                  fontSize,
                  fontFamily: el.fontFamily === 'code' ? 'monospace' : el.fontFamily === 'normal' ? 'system-ui' : HAND_FONT_FALLBACK,
                  color: el.strokeColor,
                  textAlign: el.type === 'text' ? el.textAlign : 'center',
                }}
                value={editing.value}
                onChange={(e) => {
                  setEditing({ id: editing.id, value: e.target.value })
                  autoSizeText(editing.id, e.target.value)
                }}
                onBlur={finishText}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setEditing(null)
                  }
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) finishText()
                  e.stopPropagation()
                }}
                placeholder="Type something…"
              />
            )
          })()}

          {contextMenu && (
            <div
              className="context-menu"
              style={{ left: contextMenu.x, top: contextMenu.y }}
              onMouseLeave={() => setContextMenu(null)}
            >
              <button onClick={() => { duplicateSelected(); setContextMenu(null) }} disabled={!selected.length}>
                <Icon name="copy" /> Duplicate
              </button>
              <button onClick={() => { deleteSelected(); setContextMenu(null) }} disabled={!selected.length}>
                <Icon name="trash" /> Delete
              </button>
              <button
                onClick={() => {
                  if (!selected.length) return
                  const text = selectedElements.map((el) => el.text).filter(Boolean).join('\n')
                  void navigator.clipboard?.writeText(text)
                  setContextMenu(null)
                  flash('Copied text.')
                }}
                disabled={!selected.length}
              >
                <Icon name="copy" /> Copy text
              </button>
              <hr />
              <button onClick={() => { applyTemplate('flow'); setContextMenu(null) }}>
                <Icon name="plus" /> Insert flow template
              </button>
            </div>
          )}

          {readOnly && (
            <div className="readonly-banner">
              <Icon name="lock" /> You are viewing a shared scene. Scroll to move, pinch to zoom.
            </div>
          )}
        </div>

        {!readOnly && panel !== 'comments' && showProperties && (
          <aside className="properties" aria-label="Properties">
            <div className="prop-tabs">
              <IconButton
                variant={panel === 'library' ? 'default' : 'ghost'}
                size="sm"
                onClick={() => setPanel(panel === 'library' ? 'none' : 'library')}
                title="Library"
                aria-label="Library"
              >
                <Icon name="library" size={14} />
              </IconButton>
              <span>{selected.length ? `${selected.length} selected` : 'Canvas'}</span>
            </div>
            {panel === 'library' ? (
              <div className="library-panel">
                <h3>Shapes</h3>
                <div className="library-grid">
                  {[
                    { name: 'Process', kind: 'flow' },
                    { name: 'Welcome', kind: 'welcome' },
                  ].map((item) => (
                    <button key={item.name} className="library-card" onClick={() => applyTemplate(item.kind as 'flow' | 'welcome')}>
                      <Icon name={item.kind === 'flow' ? 'flow' : 'sparkles'} />
                      <span>{item.name}</span>
                    </button>
                  ))}
                </div>
                <h3>Your library</h3>
                {(workspace?.libraries ?? []).length === 0 && <p className="muted small">Select shapes and press the library button to save them here.</p>}
                <div className="library-list">
                  {(workspace?.libraries ?? []).map((item) => (
                    <button
                      key={item.id}
                      className="library-item"
                      onClick={() => {
                        const copies = item.elements.map((el) => ({
                          ...newElement(el.type),
                          ...el,
                          id: crypto.randomUUID(),
                        }))
                        const box = boundsOf(copies)
                        const offset = box ? { x: view.scrollX + 80 - box.x, y: view.scrollY + 80 - box.y } : { x: 0, y: 0 }
                        insertElements(
                          copies.map((el) => ({ ...el, x: el.x + offset.x, y: el.y + offset.y })),
                          'Library item added.',
                        )
                      }}
                      title={`Insert ${item.name}`}
                    >
                      <span>{item.name}</span>
                      <span className="muted small">{item.elements.length}</span>
                    </button>
                  ))}
                </div>
                <button className="ghost full" onClick={() => void saveLibrary()}>
                  <Icon name="plus" /> Save selection
                </button>
              </div>
            ) : selected.length ? (
              <div className="props-inner">
                <div className="prop-group">
                  <span className="prop-label">Stroke</span>
                  <div className="swatches">
                    {STROKE_COLORS.map((color) => (
                      <button
                        key={color}
                        className={`swatch ${currentStroke === color ? 'active' : ''}`}
                        style={{ background: color }}
                        onClick={() => updateStyle({ currentItemStrokeColor: color })}
                        aria-label={`Stroke ${color}`}
                      />
                    ))}
                    <label className="swatch custom" title="Custom color">
                      <input type="color" value={currentStroke} onChange={(e) => updateStyle({ currentItemStrokeColor: e.target.value })} />
                    </label>
                  </div>
                </div>
                {selectedElements.some((el) => el.type !== 'arrow' && el.type !== 'line' && el.type !== 'freedraw' && el.type !== 'text') && (
                  <div className="prop-group">
                    <span className="prop-label">Background</span>
                    <div className="swatches">
                      {BACKGROUND_COLORS.map((color) => (
                        <button
                          key={color}
                          className={`swatch ${color === 'transparent' ? 'transparent' : ''} ${(selectedElements[0]?.backgroundColor ?? '') === color ? 'active' : ''}`}
                          style={{ background: color === 'transparent' ? undefined : color }}
                          onClick={() => updateStyle({ currentItemBackgroundColor: color })}
                          aria-label={`Fill ${color}`}
                        />
                      ))}
                    </div>
                    <div className="segmented">
                      {(['hachure', 'cross-hatch', 'solid'] as FillStyle[]).map((fill) => (
                        <button key={fill} className={(selectedElements[0]?.fillStyle ?? style.currentItemFillStyle) === fill ? 'active' : ''} onClick={() => updateStyle({ currentItemFillStyle: fill })}>
                          {fill === 'hachure' ? 'Hachure' : fill === 'cross-hatch' ? 'Cross' : 'Solid'}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <div className="prop-group">
                  <span className="prop-label">Stroke width</span>
                  <div className="segmented">
                    {[1, 2, 4].map((width) => (
                      <button key={width} className={(selectedElements[0]?.strokeWidth ?? style.currentItemStrokeWidth) === width ? 'active' : ''} onClick={() => updateStyle({ currentItemStrokeWidth: width })}>
                        <span className={`line-preview w${width}`} />
                      </button>
                    ))}
                  </div>
                </div>
                <div className="prop-group">
                  <span className="prop-label">Stroke style</span>
                  <div className="segmented">
                    {(['solid', 'dashed', 'dotted'] as StrokeStyle[]).map((stroke) => (
                      <button key={stroke} className={(selectedElements[0]?.strokeStyle ?? style.currentItemStrokeStyle) === stroke ? 'active' : ''} onClick={() => updateStyle({ currentItemStrokeStyle: stroke })}>
                        <span className={`line-preview ${stroke}`} />
                      </button>
                    ))}
                  </div>
                </div>
                <div className="prop-group">
                  <span className="prop-label">Sloppiness</span>
                  <div className="segmented">
                    {[0, 1, 2].map((roughness) => (
                      <button key={roughness} className={(selectedElements[0]?.roughness ?? style.currentItemRoughness) === roughness ? 'active' : ''} onClick={() => updateStyle({ currentItemRoughness: roughness })}>
                        {roughness === 0 ? 'Sharp' : roughness === 1 ? 'Sketchy' : 'Loose'}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="prop-group">
                  <span className="prop-label">Corners</span>
                  <div className="segmented">
                    {[0, 0.6].map((roundness) => (
                      <button key={roundness} className={(selectedElements[0]?.roundness ?? 0) === roundness ? 'active' : ''} onClick={() => updateStyle({ currentItemRoundness: roundness })}>
                        {roundness === 0 ? 'Sharp' : 'Round'}
                      </button>
                    ))}
                  </div>
                </div>
                {selectedElements.some((el) => el.type === 'arrow') && (
                  <div className="prop-group">
                    <span className="prop-label">Arrowheads</span>
                    <div className="arrow-grid">
                      <select
                        value={selectedElements.find((el) => el.type === 'arrow')?.startArrowhead ?? 'none'}
                        onChange={(e) => patchSelected({ startArrowhead: e.target.value as Arrowhead })}
                        aria-label="Start arrowhead"
                      >
                        {['none', 'arrow', 'triangle', 'dot', 'bar'].map((head) => (
                          <option key={head} value={head}>{head}</option>
                        ))}
                      </select>
                      <select
                        value={selectedElements.find((el) => el.type === 'arrow')?.endArrowhead ?? 'arrow'}
                        onChange={(e) => patchSelected({ endArrowhead: e.target.value as Arrowhead })}
                        aria-label="End arrowhead"
                      >
                        {['none', 'arrow', 'triangle', 'dot', 'bar'].map((head) => (
                          <option key={head} value={head}>{head}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
                {selectedElements.some((el) => el.type === 'text' || el.text) && (
                  <div className="prop-group">
                    <span className="prop-label">Text</span>
                    <div className="segmented">
                      {(['hand', 'normal', 'code'] as FontFamily[]).map((family) => (
                        <button key={family} className={(selectedElements.find((el) => el.type === 'text')?.fontFamily ?? 'hand') === family ? 'active' : ''} onClick={() => updateStyle({ currentItemFontFamily: family })}>
                          {family === 'hand' ? 'Hand' : family === 'normal' ? 'Normal' : 'Code'}
                        </button>
                      ))}
                    </div>
                    <div className="row gap">
                      <input
                        type="number"
                        min={8}
                        max={120}
                        className="small-input"
                        value={selectedElements.find((el) => el.type === 'text')?.fontSize ?? style.currentItemFontSize}
                        onChange={(e) => updateStyle({ currentItemFontSize: Number(e.target.value) })}
                        aria-label="Font size"
                      />
                      <div className="segmented">
                        {(['left', 'center', 'right'] as const).map((align) => (
                          <button key={align} className={(selectedElements.find((el) => el.type === 'text')?.textAlign ?? 'center') === align ? 'active' : ''} onClick={() => updateStyle({ currentItemTextAlign: align })}>
                            {align}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
                <div className="prop-group">
                  <span className="prop-label">Opacity</span>
                  <input
                    type="range"
                    min={10}
                    max={100}
                    step={10}
                    value={selectedElements[0]?.opacity ?? style.currentItemOpacity}
                    onChange={(e) => updateStyle({ currentItemOpacity: Number(e.target.value) })}
                  />
                  <span className="muted small">{selectedElements[0]?.opacity ?? style.currentItemOpacity}%</span>
                </div>
                <div className="prop-group">
                  <span className="prop-label">Layers</span>
                  <div className="row gap wrap">
                    <button className="ghost small" onClick={() => {
                      const ids = new Set(selected)
                      commit([...elements.filter((el) => !ids.has(el.id)), ...elements.filter((el) => ids.has(el.id))])
                    }}>Bring to front</button>
                    <button className="ghost small" onClick={() => {
                      const ids = new Set(selected)
                      commit([...elements.filter((el) => ids.has(el.id)), ...elements.filter((el) => !ids.has(el.id))])
                    }}>Send to back</button>
                    <button className="ghost small" onClick={() => {
                      const target = [...selectedElements].reverse()
                      commit([...elements.filter((el) => !selected.includes(el.id)), ...target])
                    }}>Forward</button>
                    <button className="ghost small" onClick={() => {
                      commit([...selectedElements, ...elements.filter((el) => !selected.includes(el.id))])
                    }}>Backward</button>
                  </div>
                </div>
                <div className="prop-actions">
                  <button className="ghost small" onClick={duplicateSelected}><Icon name="copy" /> Duplicate</button>
                  <button className="ghost small" onClick={() => patchSelected({ locked: !selectedElements[0]?.locked })}>
                    <Icon name="lock" /> {selectedElements[0]?.locked ? 'Unlock' : 'Lock'}
                  </button>
                  <button className="ghost small danger" onClick={deleteSelected}><Icon name="trash" /> Delete</button>
                </div>
              </div>
            ) : (
              <div className="props-inner">
                <div className="prop-group">
                  <span className="prop-label">Canvas background</span>
                  <div className="swatches">
                    {(theme === 'dark' ? DARK_CANVAS_SWATCHES : LIGHT_CANVAS_SWATCHES).map((color) => (
                      <button
                        key={color}
                        className={`swatch ${canvasBg.toLowerCase() === color.toLowerCase() ? 'active' : ''}`}
                        style={{ background: color }}
                        onClick={() => setStyle((s) => ({ ...s, viewBackgroundColor: color }))}
                        aria-label={`Canvas ${color}`}
                      />
                    ))}
                  </div>
                </div>
                <div className="prop-group">
                  <label className="toggle-row">
                    <input type="checkbox" checked={Boolean(grid)} onChange={(e) => setGrid(e.target.checked ? 20 : null)} />
                    Show grid
                  </label>
                  <label className="toggle-row">
                    <input type="checkbox" checked={Boolean(favorite)} onChange={async (e) => {
                      const next = e.target.checked
                      setFavorite(next)
                      try {
                        await api.updateScene(sceneId, { favorite: next })
                      } catch {
                        flash('Could not update the favorite.')
                      }
                    }} />
                    Favorite scene
                  </label>
                </div>
                <div className="prop-group">
                  <span className="prop-label">Scene</span>
                  <div className="stat-grid">
                    <div><strong>{elements.length}</strong><span>elements</span></div>
                    <div><strong>{selected.length}</strong><span>selected</span></div>
                    <div><strong>{slides.length}</strong><span>slides</span></div>
                    <div><strong>{Math.round(view.zoom * 100)}%</strong><span>zoom</span></div>
                  </div>
                </div>
                <div className="prop-group">
                  <span className="prop-label">Export</span>
                  <button className="ghost full" onClick={() => exportPng(elements, style.viewBackgroundColor)}><Icon name="download" /> Export PNG</button>
                  <button className="ghost full" onClick={() => exportSvg(elements, style.viewBackgroundColor)}><Icon name="image" /> Export SVG</button>
                  <button className="ghost full" onClick={() => exportPdf(slideGroups(elements), style.viewBackgroundColor)}><Icon name="play" /> Export slides as PDF</button>
                  <button className="ghost full" onClick={() => exportJson(elements, style as unknown as Record<string, unknown>)}><Icon name="code" /> Save to file</button>
                </div>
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

        <div className="editor-footer">
          <div className="footer-left">
            <Tooltip label="Undo (Ctrl+Z)" side="top">
              <button className="icon-button small" onClick={undo} disabled={!history.past.length} title="Undo (Ctrl+Z)">
                <Icon name="undo" />
              </button>
            </Tooltip>
            <Tooltip label="Redo (Ctrl+Shift+Z)" side="top">
              <button className="icon-button small" onClick={redo} disabled={!history.future.length} title="Redo (Ctrl+Shift+Z)">
                <Icon name="redo" />
              </button>
            </Tooltip>
            <div className="zoom-control">
              <Tooltip label="Zoom out" side="top">
                <button className="icon-button small" onClick={() => zoomTo(view.zoom / 1.2)} title="Zoom out"><Icon name="minus" /></button>
              </Tooltip>
              <button className="zoom-value" onClick={() => setZoomMenu((v) => !v)}>{Math.round(view.zoom * 100)}%</button>
              <Tooltip label="Zoom in" side="top">
                <button className="icon-button small" onClick={() => zoomTo(view.zoom * 1.2)} title="Zoom in"><Icon name="plus" /></button>
              </Tooltip>
              {zoomMenu && (
                <div className="zoom-menu">
                  {[50, 100, 200, 400].map((value) => (
                    <button key={value} onClick={() => { zoomTo(value / 100); setZoomMenu(false) }}>{value}%</button>
                  ))}
                  <button onClick={() => { fitToContent(); setZoomMenu(false) }}>Zoom to fit</button>
                </div>
              )}
            </div>
          </div>
          <div className="footer-center muted small">
            {readOnly
              ? 'View only · Scroll to pan · Ctrl+scroll to zoom'
              : selected.length
                ? 'Drag to move · Double-click to edit text · Delete to remove'
                : tool === 'select'
                  ? 'Drag a box to select · Scroll to pan · Ctrl+scroll to zoom'
                  : `Draw with the ${tool} tool`}
          </div>
          <div className="footer-right">
            <Tooltip label="Toggle minimap (Alt+M)" side="top">
              <button className="icon-button small" title="Toggle minimap (Alt+M)" onClick={() => setShowMinimap((value) => !value)}>
                <Icon name="maximize" size={15} />
              </button>
            </Tooltip>
            {showMinimap && (
            <div className="minimap" title="Minimap" onClick={(e) => {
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
                <rect x={minimap.viewport.x} y={minimap.viewport.y} width={minimap.viewport.width} height={minimap.viewport.height} fill="none" stroke="#c2410c" strokeWidth={Math.max(1, minimap.content.width / 160)} />
              </svg>
            </div>
            )}
            <button className="icon-button small" title="Change theme" onClick={() => {
              const next = theme === 'dark' ? 'light' : 'dark'
              setTheme(next)
              localStorage.setItem('excalidraw.theme', next)
            }}>
              <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
            </button>
          </div>
        </div>
      </div>

      {toast && <div className="toast" role="status" aria-live="polite">{toast}</div>}

      {panel === 'share' && (
        <ShareDialog
          sceneId={sceneId}
          sceneTitle={title}
          onClose={() => setPanel('none')}
          onToast={flash}
        />
      )}
      {panel === 'export' && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => setPanel('none')}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h2>Export</h2>
            <div className="export-grid">
              <button onClick={() => void exportPng(elements, style.viewBackgroundColor, 1)}><Icon name="image" /><strong>PNG (1x)</strong><span>Small image</span></button>
              <button onClick={() => void exportPng(elements, style.viewBackgroundColor, 2)}><Icon name="image" /><strong>PNG (2x)</strong><span>High resolution</span></button>
              <button onClick={() => void exportJpeg(elements, style.viewBackgroundColor, 2)}><Icon name="image" /><strong>JPEG</strong><span>Compressed photo</span></button>
              <button onClick={() => void exportWebp(elements, style.viewBackgroundColor, 2)}><Icon name="image" /><strong>WebP</strong><span>Small modern image</span></button>
              <button onClick={() => exportSvg(elements, style.viewBackgroundColor)}><Icon name="code" /><strong>SVG</strong><span>Vector, editable</span></button>
              <button onClick={() => exportJson(elements, style as unknown as Record<string, unknown>)}><Icon name="download" /><strong>Save to file</strong><span>.excalidraw JSON</span></button>
              <button onClick={() => void exportPdf(slideGroups(elements), style.viewBackgroundColor)}><Icon name="play" /><strong>PDF</strong><span>One page per frame</span></button>
              <button onClick={() => { void copyImageToClipboard(elements, style.viewBackgroundColor, 2).then(() => flash('PNG copied to clipboard.')).catch(() => flash('Clipboard copy failed.')) }}><Icon name="copy" /><strong>Copy image</strong><span>PNG to clipboard</span></button>
              <button onClick={() => { void navigator.clipboard?.writeText(JSON.stringify({ type: 'excalidraw', elements })); flash('Scene JSON copied.') }}><Icon name="copy" /><strong>Copy JSON</strong><span>To clipboard</span></button>
            </div>
            <p className="muted small">PPTX export is not available in this build. Use PDF slides instead.</p>
            <div className="modal-actions"><button className="ghost" onClick={() => setPanel('none')}>Close</button></div>
          </div>
        </div>
      )}
      {panel === 'help' && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => setPanel('none')}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h2>Keyboard shortcuts</h2>
            <div className="shortcut-grid">
              {[
                ['V', 'Selection'], ['H', 'Hand / pan'], ['R', 'Rectangle'], ['D', 'Diamond'],
                ['O', 'Ellipse'], ['A', 'Arrow'], ['L', 'Line'], ['P', 'Free draw'],
                ['T', 'Text'], ['E', 'Eraser'], ['F', 'Frame'], ['K', 'Laser'],
                ['Cmd/Ctrl + Z', 'Undo'], ['Cmd/Ctrl + Shift + Z', 'Redo'], ['Cmd/Ctrl + D', 'Duplicate'],
                ['Cmd/Ctrl + C / X / V', 'Copy, cut, paste'], ['Cmd/Ctrl + A', 'Select all'], ['Delete', 'Delete selection'],
                ['Cmd/Ctrl + + / - / 0', 'Zoom in, out, fit'], ['?', 'Keyboard shortcuts'], ['Space + drag', 'Pan'],
                ['Ctrl + scroll', 'Zoom'], ['Shift + drag', 'Straight line / keep aspect'], ['Arrow keys', 'Nudge selection'],
              ].map(([key, action]) => (
                <div key={key} className="shortcut-row"><kbd>{key}</kbd><span>{action}</span></div>
              ))}
            </div>
            <div className="modal-actions"><button className="ghost" onClick={() => setPanel('none')}>Close</button></div>
          </div>
        </div>
      )}

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} items={commands} />

      {docsOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => setDocsOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h2>Documentation</h2>
            <p className="muted small">Keyboard shortcuts and command reference.</p>
            <div className="shortcut-grid">
              {[
                ['Cmd/Ctrl + K', 'Command palette'],
                ['?', 'This documentation'],
                ['V', 'Selection'], ['H', 'Hand / pan'], ['R', 'Rectangle'], ['D', 'Diamond'],
                ['O', 'Ellipse'], ['A', 'Arrow'], ['L', 'Line'], ['P', 'Free draw'],
                ['T', 'Text'], ['E', 'Eraser'], ['F', 'Frame'], ['K', 'Laser'],
                ['Cmd/Ctrl + Z', 'Undo'], ['Cmd/Ctrl + Shift + Z', 'Redo'], ['Cmd/Ctrl + D', 'Duplicate'],
                ['Cmd/Ctrl + C / X / V', 'Copy, cut, paste'], ['Cmd/Ctrl + A', 'Select all'], ['Delete', 'Delete selection'],
                ['Cmd/Ctrl + + / - / 0', 'Zoom in, out, fit'], ['Space + drag', 'Pan'],
                ['Ctrl + scroll', 'Zoom'], ['Shift + drag', 'Straight line / keep aspect'], ['Arrow keys', 'Nudge selection'],
              ].map(([key, action]) => (
                <div key={key} className="shortcut-row"><kbd>{key}</kbd><span>{action}</span></div>
              ))}
            </div>
            <div className="modal-actions"><button className="ghost" onClick={() => setDocsOpen(false)}>Close</button></div>
          </div>
        </div>
      )}

      {presenting && (
        <div className="present-overlay">
          <div className="present-stage">
            <div className="present-slide" dangerouslySetInnerHTML={{
              __html: renderSceneSvg(presenting.slides[presenting.index] ?? [], {
                background: theme === 'dark' ? '#1c1917' : '#ffffff',
                pad: 60,
              }).svg,
            }} />
          </div>
          <div className="present-controls">
            <button className="icon-button" onClick={() => setPresenting((p) => (p ? { ...p, index: Math.max(0, p.index - 1) } : p))} disabled={presenting.index === 0}><Icon name="arrowLeft" /></button>
            <span>{presenting.index + 1} / {presenting.slides.length}</span>
            <button className="icon-button" onClick={() => setPresenting((p) => (p ? { ...p, index: Math.min(p.slides.length - 1, p.index + 1) } : p))} disabled={presenting.index >= presenting.slides.length - 1}><Icon name="arrowRight" /></button>
            <button className="ghost" onClick={() => void exportPdf(presenting.slides, theme === 'dark' ? '#1c1917' : '#ffffff')}>Export PDF</button>
            <button className="ghost" onClick={() => setPresenting(null)}><Icon name="x" /> Exit</button>
          </div>
        </div>
      )}
    </div>
  )
}
