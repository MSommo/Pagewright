import type { Resume, Section } from './types'

/** Whether a stored zone is part of the page body (as opposed to the header or the drawer). */
export const inBody = (zone: string | null) => zone === 'main' || zone === 'side'

/** The sections of a one-column layout, top to bottom. Sections `order` doesn't know about come last. */
export function bodySections(r: Resume): Section[] {
  const all = [...r.sections.filter((s) => s.zone === 'main'), ...r.sections.filter((s) => s.zone === 'side')]
  const rank = new Map((r.order ?? []).map((id, i) => [id, i]))
  const at = (s: Section) => rank.get(s.id) ?? rank.size
  return all.sort((a, b) => at(a) - at(b))
}

export const zoneSections = (r: Resume, zone: string) => (zone === 'body' ? bodySections(r) : r.sections.filter((s) => s.zone === zone))
export const stashed = (r: Resume) => r.sections.filter((s) => s.zone === null)
