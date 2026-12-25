import { useId, type ComponentProps } from 'react'

type Props = ComponentProps<'input'> & { label: string; error?: string }

export function Field({ label, error, ...input }: Props) {
  const id = useId()
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input {...input} id={id} aria-invalid={!!error}
        aria-describedby={error ? id + '-error' : undefined} />
      {error && <span id={id + '-error'} role="alert">{error}</span>}
    </div>
  )
}
