import { useLayoutEffect, useRef, useState } from 'react'
import type { FieldChange, Proposal } from '../api/client'
import { Md } from '../components/markdown/Markdown'
import { parseBullets } from '../layouts/shared'
import { wordDiff, type Part } from './wordDiff'

type Mark = 'del' | 'ins'

/** Lists arrive as "• line" per entry. Read them as the layouts do: a line starting with # is a subheading, not a bullet. */
function asMarkdown(value: string): string {
  if (!value.startsWith('• ')) return value
  const lines = value.split('\n').map((l) => l.replace(/^• /, ''))
  return parseBullets(lines).map((b) => (b.type === 'heading' ? `\n#### ${b.text}\n` : `- ${b.text}`)).join('\n')
}

/** Paints character ranges of an element's rendered text without touching its markup (CSS Custom Highlight API). */
function highlight(root: HTMLElement, parts: Part[], mark: Mark): () => void {
  if (!('highlights' in CSS)) return () => {}
  const name = `diff-${mark}`
  const paint = CSS.highlights.get(name) ?? new Highlight()
  CSS.highlights.set(name, paint)
  const nodes: Text[] = []
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  while (walk.nextNode()) nodes.push(walk.currentNode as Text)
  const ranges: Range[] = []
  let at = 0
  for (const p of parts) {
    if (p.type !== 'same' && p.type !== mark) continue
    const end = at + p.text.length
    if (p.type === mark) {
      let start = 0
      for (const n of nodes) {
        const from = Math.max(at - start, 0)
        const to = Math.min(end - start, n.length)
        if (from < to) {
          const r = new Range()
          r.setStart(n, from)
          r.setEnd(n, to)
          paint.add(r)
          ranges.push(r)
        }
        start += n.length
      }
    }
    at = end
  }
  return () => ranges.forEach((r) => paint.delete(r))
}

/** Before and after, rendered as the CV would show them, with the words that differ highlighted. */
function Pair({ change }: { change: FieldChange }) {
  const before = useRef<HTMLDivElement>(null)
  const after = useRef<HTMLDivElement>(null)
  const [formattingOnly, setFormattingOnly] = useState(false)
  useLayoutEffect(() => {
    const a = before.current!
    const b = after.current!
    const parts = wordDiff(a.textContent ?? '', b.textContent ?? '') // compare what is read, not the Markdown source
    setFormattingOnly(parts.every((p) => p.type === 'same'))
    const clear = [highlight(a, parts, 'del'), highlight(b, parts, 'ins')]
    return () => clear.forEach((c) => c())
  }, [change.before, change.after])
  return (
    <div className="diff-pair">
      <div className="diff-side">
        <small>{field(change)} · before</small>
        <div className="md before" ref={before}><Md source={asMarkdown(change.before)} /></div>
      </div>
      <div className="diff-side">
        <small>{field(change)} · after{formattingOnly ? ' (formatting only)' : ''}</small>
        <div className="md after" ref={after}><Md source={asMarkdown(change.after)} /></div>
      </div>
    </div>
  )
}

const field = (c: FieldChange) => c.label.split(' · ').pop()

function Changes({ changes }: { changes: FieldChange[] }) {
  // Something wholly new (or gone) has nothing to compare: list its values in one block.
  const added = changes.every((c) => !c.before)
  if (added || changes.every((c) => !c.after))
    return (
      <dl className={`diff-whole ${added ? 'added' : 'removed'}`}>
        {changes.map((c, i) => (
          <div key={i}>
            <dt>{field(c)}</dt>
            <dd className="md"><Md source={asMarkdown(added ? c.after : c.before)} /></dd>
          </div>
        ))}
      </dl>
    )
  return (
    <>
      {changes.map((c, i) => (
        <Pair key={i} change={c} />
      ))}
    </>
  )
}

/** The proposed changes, each with a checkbox and what it does to the text. */
export function ProposalList({ items, picked, disabled, onToggle }: { items: Proposal['items']; picked: Set<number>; disabled: boolean; onToggle: (index: number, on: boolean) => void }) {
  return (
    <ul className="proposal-list diff-list">
      {items.map((it) => (
        <li key={it.index} className={picked.has(it.index) ? '' : 'off'}>
          <label>
            <input type="checkbox" checked={picked.has(it.index)} disabled={disabled} onChange={(e) => onToggle(it.index, e.target.checked)} /> {it.summary}
          </label>
          <Changes changes={it.changes} />
        </li>
      ))}
    </ul>
  )
}
