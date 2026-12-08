import { describe, expect, it } from 'vitest'
import { bodySections } from '../model/sections'
import type { Resume, Section } from '../model/types'
import { placeIn, withLayout } from './ops'

const sec = (id: string, kind: 'entries' | 'levels', zone: string): Section =>
  kind === 'entries' ? { id, kind, zone, title: id, icon: 'none', items: [], job: false } : { id, kind, zone, title: id, icon: 'none', items: [] }

const cv: Resume = {
  layoutId: 'plain',
  basics: { firstName: '', lastName: '', headline: '', email: '', phone: '', address: { street: '', city: '', postcode: '', country: '' }, birthDate: '', birthPlace: '', nationality: '' },
  sections: [sec('skills', 'levels', 'side'), sec('jobs', 'entries', 'main')],
}
const ids = (r: Resume) => bodySections(r).map((s) => s.id)

describe('one-column body', () => {
  it('shows main then sidebar until reordered', () => expect(ids(cv)).toEqual(['jobs', 'skills']))

  it('reorders without touching the two-column arrangement', () => {
    const moved = placeIn(cv, cv.sections[0], 'body', 'jobs')
    expect(ids(moved)).toEqual(['skills', 'jobs'])
    expect(withLayout(moved, 'sidebar').sections).toEqual(cv.sections)
  })

  it('puts a new section last, in its usual column', () => {
    const added = placeIn(cv, sec('more', 'levels', 'header'), 'body', null)
    expect(ids(added)).toEqual(['jobs', 'skills', 'more'])
    expect(added.sections[2].zone).toBe('side')
  })
})
