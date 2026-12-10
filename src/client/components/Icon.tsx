const PATHS: Record<string, string> = {
  hand: 'M8 13V5.5a1.5 1.5 0 0 1 3 0V11m0-5.5a1.5 1.5 0 0 1 3 0V11m0-4a1.5 1.5 0 0 1 3 0v6.5a6 6 0 0 1-6 6h-1a6 6 0 0 1-5-2.6L4 14a1.6 1.6 0 0 1 2.6-1.9L8 13.5',
  select: 'M6 3l12 9-5.5 1.5L10 19 6 3z',
  rectangle: 'M4 5h16v14H4z',
  diamond: 'M12 3l9 9-9 9-9-9 9-9z',
  ellipse: 'M12 4c4.4 0 8 3.6 8 8s-3.6 8-8 8-8-3.6-8-8 3.6-8 8-8z',
  arrow: 'M4 18L19 5M12 5h7v7',
  line: 'M5 19L19 5',
  freedraw: 'M4 20l4-1 11-11a2.1 2.1 0 0 0-3-3L5 16l-1 4zM13 6l3 3',
  text: 'M5 6h14M12 6v13M9 19h6',
  eraser: 'M8 20h11M4.5 15.5l7-7a2 2 0 0 1 3 0l3.5 3.5a2 2 0 0 1 0 3L13 20H8l-3.5-3.5a1 1 0 0 1 0-1z',
  frame: 'M6 3v18M18 3v18M3 6h18M3 18h18',
  laser: 'M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM12 2v3M12 19v3M2 12h3M19 12h3',
  image: 'M4 5h16v14H4zM4 15l4-4 4 4 3-3 5 5',
  library: 'M5 4h4v16H5zM11 4h4v16h-4zM17 6l3 14',
  undo: 'M9 7L4 12l5 5M4 12h9a6 6 0 0 1 0 12h-1',
  redo: 'M15 7l5 5-5 5M20 12h-9a6 6 0 0 0 0 12h1',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  share: 'M12 3v11M8 6l4-3 4 3M5 13v6h14v-6',
  play: 'M8 5l11 7-11 7V5z',
  comment: 'M4 5h16v11H9l-5 4V5z',
  sparkles: 'M12 3l1.8 4.7L18 9.5l-4.2 1.8L12 16l-1.8-4.7L6 9.5l4.2-1.8L12 3zM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15z',
  download: 'M12 4v11M8 11l4 4 4-4M4 19h16',
  menu: 'M4 7h16M4 12h16M4 17h10',
  search: 'M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14zM16.5 16.5L21 21',
  folder: 'M3 6h6l2 2h10v11H3V6z',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6',
  star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9L12 3z',
  copy: 'M8 8h12v12H8zM4 16V4h12',
  lock: 'M6 10h12v10H6zM9 10V7a3 3 0 0 1 6 0v3',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  moon: 'M20 14A8.5 8.5 0 0 1 10 4a8 8 0 1 0 10 10z',
  sun: 'M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM12 2v2M12 20v2M4 12H2M22 12h-2M5 5l1.5 1.5M17.5 17.5L19 19M19 5l-1.5 1.5M6.5 17.5L5 19',
  x: 'M5 5l14 14M19 5L5 19',
  check: 'M5 12l5 5 9-9',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.3 1.3M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.3-1.3',
  code: 'M9 7l-5 5 5 5M15 7l5 5-5 5',
  keyboard: 'M3 7h18v10H3zM7 11h.01M10 11h.01M13 11h.01M16 11h.01M7 14h10',
  maximize: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  arrowLeft: 'M19 12H5M11 6l-6 6 6 6',
  arrowRight: 'M5 12h14M13 6l6 6-6 6',
  cursor: 'M5 3l14 8-6 1.5L10 20 5 3z',
  flow: 'M4 6h6v5H4zM14 13h6v5h-6zM10 8.5h4a2 2 0 0 1 2 2v2.5',
  team: 'M8 11a3 3 0 1 1 0-6 3 3 0 0 1 0 6zM2 20a6 6 0 0 1 12 0M16 11a3 3 0 1 0 0-6M15 14a5 5 0 0 1 7 5',
  settings: 'M12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2V21a2 2 0 1 1-4 0v-.1A1.7 1.7 0 0 0 7 19.4a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 13.6a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.6 7a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 10 3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.9 1.2l.1-.1A2 2 0 1 1 19.8 7l-.1.1a1.7 1.7 0 0 0 1.2 2.9H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  cloud: 'M7 18a4 4 0 0 1 0-8 5 5 0 0 1 9.6-1A3.5 3.5 0 0 1 18 18H7z',
  key: 'M14 7a4 4 0 1 1 3.5 4L9 19.5 5 20l.5-4 8.5-8.5A4 4 0 0 1 14 7z',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7zM12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6z',
  edit: 'M4 20h4L20 8l-4-4L4 16v4zM14 6l4 4',
  dots: 'M5 12h.01M12 12h.01M19 12h.01',
  external: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  clock: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM12 7v5l3 2',
  key2: 'M4 8h10a4 4 0 1 0 0 8H4',
}

export function Icon({
  name,
  size = 18,
  strokeWidth = 1.7,
  className,
}: {
  name: string
  size?: number
  strokeWidth?: number
  className?: string
}) {
  const path = PATHS[name] ?? PATHS.dots!
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={path} />
    </svg>
  )
}
