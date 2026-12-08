import { accepts, getLayout, type LayoutDef } from '../layouts/registry'
import { bodySections, inBody } from '../model/sections'
import type { Resume, Section, SectionKind } from '../model/types'

export const zoneAccepts = (layout: LayoutDef, zone: string, kind: SectionKind, icon = 'none') => {
  const z = layout.zones.find((x) => x.id === zone)
  return !!z && accepts(z, kind, icon)
}

/** First zone that can hold `kind`, preferring `prefer`. The header is never picked automatically. */
export function pickZone(layout: LayoutDef, kind: SectionKind, prefer?: string, icon = 'none'): string | null {
  if (prefer && zoneAccepts(layout, prefer, kind, icon)) return prefer
  return layout.zones.find((z) => z.id !== 'header' && accepts(z, kind, icon))?.id ?? null
}

/**
 * Put `sec` into `zone`, before `overId` (or at the end of the zone when null).
 * Works for new sections, stashed ones and ones already placed.
 */
export function place(list: Section[], sec: Section, zone: string, overId: string | null): Section[] {
  const moving = { ...sec, zone } as Section
  const without = list.filter((s) => s.id !== sec.id)
  let idx: number
  if (overId) {
    // Always lands before the card it was dropped on (the landing line is drawn there); the end of a column is overId = null.
    const oi = without.findIndex((s) => s.id === overId)
    idx = oi < 0 ? without.length : oi
  } else {
    let last = -1
    without.forEach((s, i) => {
      if (s.zone === zone) last = i
    })
    idx = last === -1 ? without.length : last + 1
  }
  return [...without.slice(0, idx), moving, ...without.slice(idx)]
}

/** The stored zone for a section entering a one-column body: where a two-column layout would want it. */
const columnFor = (kind: SectionKind, prefer?: string) => (prefer === 'side' || prefer === 'main' ? prefer : kind === 'entries' || kind === 'text' ? 'main' : 'side')

/** `place` for a whole CV, including the one-column body. `prefer`: a new component's usual column. */
export function placeIn(r: Resume, sec: Section, zone: string, overId: string | null, prefer?: string): Resume {
  if (zone !== 'body') return { ...r, sections: place(r.sections, sec, zone, overId) }
  const order = bodySections(r).map((s) => s.id).filter((id) => id !== sec.id)
  const oi = overId ? order.indexOf(overId) : -1
  order.splice(oi < 0 ? order.length : oi, 0, sec.id)
  const moved = { ...sec, zone: inBody(sec.zone) ? sec.zone : columnFor(sec.kind, prefer) } as Section
  const known = r.sections.some((s) => s.id === sec.id)
  return { ...r, order, sections: known ? r.sections.map((s) => (s.id === sec.id ? moved : s)) : [...r.sections, moved] }
}

export const stash = (list: Section[], id: string): Section[] => list.map((s) => (s.id === id ? ({ ...s, zone: null } as Section) : s))

/** Switch layout; sections that the new layout cannot host are moved to a zone that accepts them, or stashed. */
export function withLayout(r: Resume, layoutId: string): Resume {
  const layout = getLayout(layoutId)
  const sections = r.sections.map((s) => {
    const oneColumn = layout.zones.some((z) => z.id === 'body')
    if (s.zone === null || (oneColumn && inBody(s.zone)) || zoneAccepts(layout, s.zone, s.kind, s.icon)) return s
    const zone = pickZone(layout, s.kind, undefined, s.icon)
    return { ...s, zone: zone === 'body' ? columnFor(s.kind) : zone } as Section
  })
  return { ...r, layoutId: layout.id, sections }
}
