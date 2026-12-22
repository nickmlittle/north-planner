import { readdirSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

// Pages load lazily with their own stylesheets, so a shared state styled in one page's file is missing on a page opened
// directly. Fields, errors and button states are styled in the foundation, which every page has.
const read = (file: string) => readFileSync(new URL(`./${file}`, import.meta.url), 'utf8')
const files = (readdirSync(new URL('.', import.meta.url), { recursive: true }) as string[]).filter(file => !file.includes('.test.'))
const foundation = read('foundation-components.css')
const pageStyles = files.filter(file => /^pages\/.*\.css$/.test(file)).map(file => ({ file, source: read(file).replace(/\/\*[\s\S]*?\*\//g, '') }))
const pagesWith = (pattern: RegExp) => pageStyles.filter(({ source }) => pattern.test(source)).map(({ file }) => file)

it('styles disabled and chosen buttons in the foundation only', () => {
  for (const kind of ['primary', 'outline', 'quiet']) expect(foundation).toContain(`.button--${kind}:disabled {`)
  expect(foundation).toContain('.button--outline[aria-pressed="true"] {')
  expect(pagesWith(/\.button(--\w+)?:disabled/)).toEqual([])
})

it('styles the shared form layout and its fields in the foundation only', () => {
  expect(foundation).toContain('.spending-form {')
  expect(foundation).toContain('&.sheet input[type="checkbox"] { accent-color:')
  expect(pagesWith(/\.spending-form\s*\{|\.(spending|bring-in)-field\s*(,[^{]*)?\{/)).toEqual([])
})

it('never resets a select’s background, which would remove its arrow', () => {
  expect(foundation).not.toMatch(/:is\(input[^{]*select\)[^{]*\{[^}]*\bbackground:/)
  expect(pagesWith(/\bselect[^{}]*\{[^}]*\bbackground:/)).toEqual([])
  expect(read('styles.css')).not.toMatch(/\bselect\s*\{[^}]*\bbackground:/)
})

it('draws every choice in the sort panel as a pot option', () => {
  const choices = files.filter(file => file.endsWith('.tsx')).flatMap(file => [...read(file).matchAll(/className="([^"]*\bsort-option)"/g)].map(([, name]) => name))
  expect(choices.length).toBeGreaterThan(0)
  expect(choices.filter(name => !name!.split(' ').includes('pot-option'))).toEqual([])
})

it('lets a long save status wrap in the sidebar rather than cut it off', () => {
  const rule = read('styles.css').match(/\.sidebar-account-link \.sidebar-account-status\{[^}]*\}/)![0]
  expect(rule).not.toContain('white-space:nowrap')
  expect(rule).toContain('min-width:0')
})

// A notice or back link sits above the page inside the window-height content area. A page frame that is also the full
// height would be pushed past the bottom and clipped.
it('gives the desktop page frame the height left under a notice', () => {
  const styles = read('styles.css')
  expect(styles).toMatch(/\.planner-app-content\{display:flex;flex-direction:column;height:100dvh;/)
  expect(styles).toMatch(/\n {2}\.page-frame\{flex:1 1 auto;height:auto;min-height:0;/)
})

it('spaces the top of a foundation sheet’s body with a selector that matches the sheet itself', () => {
  // The sheet carries `north-foundation` itself, so a rule nested under an ancestor `.north-foundation` never matches.
  expect(read('components/ui/Sheet.css')).toContain('.north-foundation.sheet:is(.renewal-sheet, .pay-date-sheet) .sheet-body { padding-block-start: var(--space-3); }')
  expect(foundation).not.toMatch(/\.(renewal|pay-date)-sheet \.sheet-body/)
})

it('keeps the seal still under reduced motion, on any page', () => {
  const seal = read('components/ui/Seal.css')
  const drawing = seal.match(/(\.seal[^{}]*?) \{[^}]*animation: seal-draw/)![1]!
  expect(seal).toContain(`@media (prefers-reduced-motion: reduce) { ${drawing} { animation: none; } }`)
})
