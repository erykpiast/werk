import { type ClassValue, clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'

/** Joins class names and lets a later Tailwind class win over an earlier one that sets the same property. */
export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs))
