import { clsx } from 'clsx'
import type { ClassValue } from 'clsx'
import { extendTailwindMerge } from 'tailwind-merge'

const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: [
        'micro',
        'caption',
        'label',
        'body',
        'prose',
        'heading',
        'section',
        'doc',
        'title',
        'id',
      ],
      radius: ['card'],
    },
  },
})

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
