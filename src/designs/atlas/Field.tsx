import type { Field } from './data'
import s from './atlas.module.css'

const LIGHT = new Set<Field>(['software', 'web', 'devtools', 'other'])

/** The colour of a field of work, as a CSS value. */
export const fieldColor = (f: Field) => `var(--f-${f})`
/** The text colour set on a field's colour. */
export const onField = (f: Field) => (LIGHT.has(f) ? 'var(--on-light)' : 'var(--on-dark)')
export const isLightField = (f: Field) => LIGHT.has(f)

/** A field's square, where it is named in text: the legend, the register, a fact sheet. */
export function Swatch({ field, size }: { field: Field; size?: string }) {
  return (
    <span
      className={`${s.swatch} ${LIGHT.has(field) ? s.edge : ''}`}
      style={{ background: fieldColor(field), ...(size ? { width: size, height: size } : {}) }}
      aria-hidden="true"
    />
  )
}

/** An address set large may break only after its @, never inside a word. */
export function Mail({ value }: { value: string }) {
  const at = value.indexOf('@')
  return at < 0 ? <>{value}</> : <>{value.slice(0, at + 1)}<wbr />{value.slice(at + 1)}</>
}
