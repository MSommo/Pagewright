export interface Part {
  type: 'same' | 'del' | 'ins'
  text: string
}

const MAX_CELLS = 4_000_000 // beyond this, show the whole old and new text instead of matching words

const TOKEN = /\s+|[\p{L}\p{N}]+(?:[-\u2010\u2011'\u2019][\p{L}\p{N}]+)*|[^\s\p{L}\p{N}]/gu
const plain = (t: string) => t.replace(/[\u2010\u2011]/g, '-').replace(/\u2019/g, "'")

/** Word-level diff (longest common subsequence); spaces and line breaks are tokens, so the layout of the text survives. */
export function wordDiff(before: string, after: string): Part[] {
  const a = before.match(TOKEN) ?? []
  const b = after.match(TOKEN) ?? []
  const x = a.map(plain) // what is compared; `a` and `b` keep what is shown
  const y = b.map(plain)
  const whole = () => [{ type: 'del', text: before }, { type: 'ins', text: after }].filter((p) => p.text) as Part[]
  if (a.length * b.length > MAX_CELLS) return whole()

  const w = b.length + 1
  const len = new Uint32Array((a.length + 1) * w) // len[i,j] = common tokens in a[i..] and b[j..]
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--) len[i * w + j] = x[i] === y[j] ? len[(i + 1) * w + j + 1] + 1 : Math.max(len[(i + 1) * w + j], len[i * w + j + 1])

  // Collect runs of changes, so a rewritten phrase reads as "old then new" rather than alternating word by word.
  const out: Part[] = []
  let del = ''
  let ins = ''
  const push = (type: Part['type'], text: string) => {
    if (!text) return
    const last = out[out.length - 1]
    if (last?.type === type) last.text += text
    else out.push({ type, text })
  }
  const flush = () => {
    push('del', del)
    push('ins', ins)
    del = ins = ''
  }
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && x[i] === y[j]) {
      // A lone space between two changed words belongs to the change.
      if ((del || ins) && /^ +$/.test(a[i]) && x[i + 1] !== y[j + 1]) {
        del += a[i]
        ins += b[j]
      } else {
        flush()
        push('same', a[i])
      }
      i++
      j++
    } else if (j >= b.length || (i < a.length && len[(i + 1) * w + j] >= len[i * w + j + 1])) del += a[i++]
    else ins += b[j++]
  }
  flush()
  return out
}
