import { type ClassValue, clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'

/** Merge Tailwind classes. Conflicting utilities keep the last one. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
