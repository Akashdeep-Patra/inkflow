import { cn } from '@/client/lib/utils'

function Skeleton({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden="true"
      className={cn('animate-pulse rounded-md bg-side-chip', className)}
      {...props}
    />
  )
}

export { Skeleton }
