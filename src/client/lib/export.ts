import type { SceneElement } from '../../shared/types'
import { canvasBackground } from './theme'
import { boundsOf, elementBounds } from './geometry'
import { download, sceneToPngBlob, renderSceneSvg, renderSceneToCanvas } from './render'

export function slideGroups(elements: SceneElement[]): SceneElement[][] {
  const frames = elements
    .filter((el) => el.type === 'frame')
    .sort((a, b) => {
      const ab = elementBounds(a)
      const bb = elementBounds(b)
      return ab.y - bb.y || ab.x - bb.x
    })
  if (!frames.length) return elements.length ? [elements] : []
  const claimed = new Set<string>()
  const groups = frames.map((frame) => {
    const fb = elementBounds(frame)
    claimed.add(frame.id)
    return [frame, ...elements.filter((el) => {
      if (el.id === frame.id || el.type === 'frame') return false
      const b = elementBounds(el)
      const inside =
        b.x + b.width / 2 >= fb.x &&
        b.x + b.width / 2 <= fb.x + fb.width &&
        b.y + b.height / 2 >= fb.y &&
        b.y + b.height / 2 <= fb.y + fb.height
      if (inside) claimed.add(el.id)
      return inside
    })]
  })
  const rest = elements.filter((el) => !claimed.has(el.id) && el.type !== 'frame')
  return rest.length ? [...groups, rest] : groups
}

function jsonPayload(elements: SceneElement[], appState: Record<string, unknown>) {
  return {
    type: 'inkflow',
    app: 'Inkflow',
    format: 1,
    version: 2,
    source: 'inkflow',
    exportedAt: new Date().toISOString(),
    elements,
    appState: { ...appState, gridSize: null },
    files: {},
  }
}

export function exportJson(elements: SceneElement[], appState: Record<string, unknown>) {
  const payload = jsonPayload(elements, appState)
  download(`inkflow-scene-${new Date().toISOString().slice(0, 10)}.inkflow`, JSON.stringify(payload, null, 2), 'application/json')
}

export async function exportPng(
  elements: SceneElement[],
  background: string,
  scale = 2,
) {
  if (!elements.length) return
  const blob = await sceneToPngBlob(elements, background, scale)
  download('scene.png', blob)
}

export async function sceneToJpegBlob(
  elements: SceneElement[],
  background: string,
  scale = 2,
): Promise<Blob> {
  const canvas = await renderSceneToCanvas(elements, background, scale)
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (value) => (value ? resolve(value) : reject(new Error('Could not export JPEG.'))),
      'image/jpeg',
      0.92,
    ),
  )
}

export async function sceneToWebpBlob(
  elements: SceneElement[],
  background: string,
  scale = 2,
): Promise<Blob> {
  const canvas = await renderSceneToCanvas(elements, background, scale)
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (value) => (value ? resolve(value) : reject(new Error('Could not export WebP.'))),
      'image/webp',
      0.92,
    ),
  )
}

export async function exportJpeg(
  elements: SceneElement[],
  background: string,
  scale = 2,
) {
  if (!elements.length) return
  const blob = await sceneToJpegBlob(elements, background, scale)
  download('scene.jpg', blob)
}

export async function exportWebp(
  elements: SceneElement[],
  background: string,
  scale = 2,
) {
  if (!elements.length) return
  const blob = await sceneToWebpBlob(elements, background, scale)
  download('scene.webp', blob)
}

export async function copyImageToClipboard(
  elements: SceneElement[],
  background: string,
  scale = 2,
) {
  if (!elements.length) return
  const blob = await sceneToPngBlob(elements, background, scale)
  if (!navigator.clipboard?.write) throw new Error('Clipboard image copy is not available.')
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
}

export function exportSvg(elements: SceneElement[], background: string) {
  if (!elements.length) return
  const { svg } = renderSceneSvg(elements, { background })
  download('scene.svg', svg, 'image/svg+xml')
}

function base64ToBytes(base64: string) {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

type SlideImage = { bytes: Uint8Array; width: number; height: number }

async function elementsToJpeg(elements: SceneElement[], background: string): Promise<SlideImage> {
  const bounds = boundsOf(elements)
  if (!bounds) throw new Error('There is nothing to export.')
  const pageWidth = 1280
  const pageHeight = 720
  const svg = renderSceneSvg(elements, { background, pad: 48 })
  const image = new Image()
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve()
    image.onerror = () => reject(new Error('Could not draw the slide.'))
    image.src = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg.svg)))}`
  })
  const canvas = document.createElement('canvas')
  canvas.width = pageWidth
  canvas.height = pageHeight
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas is not available.')
  ctx.fillStyle = background
  ctx.fillRect(0, 0, pageWidth, pageHeight)
  const scale = Math.min((pageWidth - 96) / svg.width, (pageHeight - 96) / svg.height, 1.6)
  const drawWidth = svg.width * scale
  const drawHeight = svg.height * scale
  ctx.drawImage(image, (pageWidth - drawWidth) / 2, (pageHeight - drawHeight) / 2, drawWidth, drawHeight)
  const data = canvas.toDataURL('image/jpeg', 0.92).split(',')[1] ?? ''
  return { bytes: base64ToBytes(data), width: pageWidth, height: pageHeight }
}

export function buildPdf(images: SlideImage[]): Blob {
  if (!images.length) throw new Error('There is nothing to export.')
  const encoder = new TextEncoder()
  const chunks: Uint8Array[] = []
  let length = 0
  const offsets: number[] = []
  const push = (part: string | Uint8Array) => {
    const bytes = typeof part === 'string' ? encoder.encode(part) : part
    chunks.push(bytes)
    length += bytes.length
  }
  const object = (id: number, body: string | Uint8Array) => {
    offsets[id] = length
    const head = encoder.encode(`${id} 0 obj\n`)
    const tail = encoder.encode('\nendobj\n')
    push(head)
    push(body)
    push(tail)
  }
  push('%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n')
  object(1, '<< /Type /Catalog /Pages 2 0 R >>')
  const kids: string[] = []
  for (let i = 0; i < images.length; i++) kids.push(`${3 + i * 3} 0 R`)
  object(2, `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${images.length} >>`)
  images.forEach((image, index) => {
    const pageId = 3 + index * 3
    const contentId = pageId + 1
    const imageId = pageId + 2
    object(
      pageId,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 960 540] /Resources << /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>`,
    )
    const content = 'q 960 0 0 540 0 0 cm /Im0 Do Q'
    object(
      contentId,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    )
    const head = encoder.encode(
      `<< /Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.bytes.length} >>\nstream\n`,
    )
    offsets[imageId] = length
    push(`${imageId} 0 obj\n`)
    push(head)
    push(image.bytes)
    push('\nendstream\nendobj\n')
  })
  const xrefOffset = length
  let xref = `xref\n0 ${offsets.length}\n0000000000 65535 f \n`
  for (let i = 1; i < offsets.length; i++) {
    xref += `${String(offsets[i] ?? 0).padStart(10, '0')} 00000 n \n`
  }
  push(xref)
  push(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`)
  return new Blob(chunks as BlobPart[], { type: 'application/pdf' })
}

export async function buildPdfBlob(slides: SceneElement[][], background: string): Promise<Blob> {
  if (!slides.length) throw new Error('There is nothing to export.')
  const images: SlideImage[] = []
  for (const slide of slides) images.push(await elementsToJpeg(slide, background))
  return buildPdf(images)
}

export async function exportPdf(slides: SceneElement[][], background: string) {
  download('presentation.pdf', await buildPdfBlob(slides, background))
}

export async function blobToBase64(blob: Blob): Promise<string> {
  if (typeof FileReader !== 'undefined') {
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => {
        const result = typeof reader.result === 'string' ? reader.result : ''
        const comma = result.indexOf(',')
        resolve(comma >= 0 ? result.slice(comma + 1) : result)
      }
      reader.onerror = () => reject(new Error('Could not read export bytes.'))
      reader.readAsDataURL(blob)
    })
  }
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

export type SceneExportFormat = 'json' | 'inkflow' | 'png' | 'jpeg' | 'webp' | 'svg' | 'pdf'

export type SceneExportResult = {
  format: SceneExportFormat
  mimeType: string
  filename: string
  encoding: 'utf8' | 'base64'
  content: string
  bytes?: number
}

/** Build export bytes without downloading, so an MCP tool can return them. */
export async function buildSceneExport(input: {
  elements: SceneElement[]
  appState: Record<string, unknown>
  background?: string
  format: SceneExportFormat
  scale?: number
}): Promise<SceneExportResult> {
  const background = input.background || canvasBackground() || '#ffffff'
  const scale = input.scale ?? 2
  const format = input.format
  if (format === 'json' || format === 'inkflow') {
    const content = JSON.stringify(jsonPayload(input.elements, input.appState), null, 2)
    return {
      format,
      mimeType: 'application/json',
      filename: format === 'json' ? 'scene.json' : `inkflow-scene-${new Date().toISOString().slice(0, 10)}.inkflow`,
      encoding: 'utf8',
      content,
      bytes: new Blob([content]).size,
    }
  }
  if (!input.elements.length) throw new Error('There is nothing to export.')
  if (format === 'svg') {
    const { svg } = renderSceneSvg(input.elements, { background })
    return {
      format,
      mimeType: 'image/svg+xml',
      filename: 'scene.svg',
      encoding: 'utf8',
      content: svg,
      bytes: new Blob([svg]).size,
    }
  }
  if (format === 'pdf') {
    const blob = await buildPdfBlob(slideGroups(input.elements), background)
    return {
      format,
      mimeType: 'application/pdf',
      filename: 'presentation.pdf',
      encoding: 'base64',
      content: await blobToBase64(blob),
      bytes: blob.size,
    }
  }
  const blob =
    format === 'png'
      ? await sceneToPngBlob(input.elements, background, scale)
      : format === 'jpeg'
        ? await sceneToJpegBlob(input.elements, background, scale)
        : await sceneToWebpBlob(input.elements, background, scale)
  const mimeType = format === 'png' ? 'image/png' : format === 'jpeg' ? 'image/jpeg' : 'image/webp'
  const filename = format === 'png' ? 'scene.png' : format === 'jpeg' ? 'scene.jpg' : 'scene.webp'
  return {
    format,
    mimeType,
    filename,
    encoding: 'base64',
    content: await blobToBase64(blob),
    bytes: blob.size,
  }
}
