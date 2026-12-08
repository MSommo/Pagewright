import { describe, expect, it } from 'vitest'
import { wordDiff } from './wordDiff'

const side = (parts: ReturnType<typeof wordDiff>, drop: 'del' | 'ins') => parts.filter((p) => p.type !== drop).map((p) => p.text).join('')

describe('wordDiff', () => {
  it('marks only the words that changed', () => {
    expect(wordDiff('I led a small team.', 'I led a large team.')).toEqual([
      { type: 'same', text: 'I led a ' },
      { type: 'del', text: 'small' },
      { type: 'ins', text: 'large' },
      { type: 'same', text: ' team.' },
    ])
  })
  it('keeps hyphenated words whole, whichever hyphen is used', () => {
    expect(wordDiff('end-to-end tests', 'end\u2011to\u2011end tests')).toEqual([{ type: 'same', text: 'end-to-end tests' }])
  })
  it('rebuilds both texts exactly', () => {
    const a = '• Built the API\n• Ran it, mostly'
    const b = '• Designed and built the public API\n• Operated it'
    const parts = wordDiff(a, b)
    expect(side(parts, 'ins')).toBe(a)
    expect(side(parts, 'del')).toBe(b)
  })
  it('handles additions and removals from nothing', () => {
    expect(wordDiff('', 'Rust')).toEqual([{ type: 'ins', text: 'Rust' }])
    expect(wordDiff('Rust', '')).toEqual([{ type: 'del', text: 'Rust' }])
  })
})
