import * as React from 'react'
import { Primitive } from '@radix-ui/react-primitive'

export type BreadcrumbItem = {
  label: string
  onClick?: () => void
  icon?: React.ReactNode
}

export function Breadcrumbs({ items }: { items: BreadcrumbItem[] }) {
  return (
    <Primitive.nav aria-label="Breadcrumb" className="inline-flex max-w-[40vw] min-w-0 items-center">
      <ol className="m-0 flex list-none flex-wrap items-center gap-1 p-0">
        {items.map((item, i) => {
          const last = i === items.length - 1
          return (
            <li key={i} className={`inline-flex min-w-0 items-center gap-1${last ? 'current' : ''}`}>
              {i > 0 && <span className="text-xs text-muted select-none" aria-hidden="true">/</span>}
              {item.onClick && !last ? (
                <button type="button" className="inline-flex max-w-[180px] items-center gap-[5px] overflow-hidden rounded-md bg-transparent px-1.5 py-1 text-[13px] text-ellipsis whitespace-nowrap text-muted transition-colors hover:bg-hover hover:text-foreground" onClick={item.onClick}>
                  {item.icon && <span className="inline-flex items-center">{item.icon}</span>}
                  {item.label}
                </button>
              ) : (
                <span className="inline-flex max-w-[220px] items-center gap-1.5 overflow-hidden px-1.5 py-1 text-[13px] font-semibold whitespace-nowrap text-ellipsis">
                  {item.icon && <span className="inline-flex items-center">{item.icon}</span>}
                  {item.label}
                </span>
              )}
            </li>
          )
        })}
      </ol>
    </Primitive.nav>
  )
}