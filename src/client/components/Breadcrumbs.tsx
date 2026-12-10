import * as React from 'react'
import { Primitive } from '@radix-ui/react-primitive'

export type BreadcrumbItem = {
  label: string
  onClick?: () => void
  icon?: React.ReactNode
}

export function Breadcrumbs({ items }: { items: BreadcrumbItem[] }) {
  return (
    <Primitive.nav aria-label="Breadcrumb" className="breadcrumbs">
      <ol className="breadcrumbs-list">
        {items.map((item, i) => {
          const last = i === items.length - 1
          return (
            <li key={i} className={`breadcrumbs-item ${last ? 'current' : ''}`}>
              {i > 0 && <span className="breadcrumbs-sep" aria-hidden="true">/</span>}
              {item.onClick && !last ? (
                <button type="button" className="breadcrumbs-link" onClick={item.onClick}>
                  {item.icon && <span className="breadcrumbs-icon">{item.icon}</span>}
                  {item.label}
                </button>
              ) : (
                <span className="breadcrumbs-current">
                  {item.icon && <span className="breadcrumbs-icon">{item.icon}</span>}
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