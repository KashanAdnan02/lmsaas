import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
  TdHTMLAttributes,
  ThHTMLAttributes,
} from 'react'
import { Link } from 'react-router'

export const cn = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

/* ---------- Brand ---------- */

export function LogoMark({ inverted = false, size = 'md' }: { inverted?: boolean; size?: 'md' | 'lg' }) {
  return (
    <span
      className={cn(
        'inline-flex items-center justify-center font-serif font-semibold',
        size === 'lg' ? 'size-8 rounded-[7px] text-lg' : 'size-7 rounded-md text-base',
        inverted ? 'bg-white text-brand' : 'bg-brand text-white',
      )}
    >
      C
    </span>
  )
}

export function Logo({ to = '/', inverted = false }: { to?: string; inverted?: boolean }) {
  return (
    <Link
      to={to}
      className={cn('flex items-center gap-2.5 no-underline', inverted ? 'text-white hover:text-white' : 'text-ink hover:text-ink')}
    >
      <LogoMark inverted={inverted} />
      <span className="font-serif text-[19px] font-semibold">CohortDesk</span>
    </Link>
  )
}

/* ---------- Buttons ---------- */

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost'
type Size = 'sm' | 'md' | 'lg' | 'xl'

const btnBase =
  'inline-flex items-center justify-center gap-2 rounded-lg border font-medium whitespace-nowrap no-underline cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-50'
const btnVariant: Record<Variant, string> = {
  primary: 'bg-brand border-brand text-white hover:bg-brand-dark hover:border-brand-dark hover:text-white',
  secondary: 'bg-surface border-field text-ink hover:bg-subtle hover:text-ink',
  danger: 'bg-surface border-field text-bad hover:bg-bad-soft hover:text-bad',
  ghost: 'bg-transparent border-transparent text-brand hover:text-brand-dark px-0!',
}
const btnSize: Record<Size, string> = {
  sm: 'h-9 px-3.5 text-[13px]',
  md: 'h-10 px-4 text-sm',
  lg: 'h-11 px-4 text-sm',
  xl: 'h-12 px-4 text-[15px]',
}

type BtnProps = { variant?: Variant; size?: Size; block?: boolean; className?: string; children: ReactNode }

export function buttonClass({ variant = 'secondary', size = 'md', block, className }: Omit<BtnProps, 'children'>) {
  return cn(btnBase, btnVariant[variant], btnSize[size], block && 'w-full', className)
}

export function Button({
  variant,
  size,
  block,
  className,
  children,
  type = 'button',
  ...rest
}: BtnProps & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type={type} className={buttonClass({ variant, size, block, className })} {...rest}>
      {children}
    </button>
  )
}

export function ButtonLink({ to, variant, size, block, className, children }: BtnProps & { to: string }) {
  return (
    <Link to={to} className={buttonClass({ variant, size, block, className })}>
      {children}
    </Link>
  )
}

/** Inline text action, e.g. "Edit", "Copy", "+ Add lesson" */
export function TextButton({ className, children, type = 'button', ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type={type}
      className={cn('min-h-8 cursor-pointer border-0 bg-transparent p-0 text-left text-sm font-medium text-brand hover:text-brand-dark', className)}
      {...rest}
    >
      {children}
    </button>
  )
}

export function TextLink({ to, className, children }: { to: string; className?: string; children: ReactNode }) {
  return (
    <Link to={to} className={cn('text-sm font-medium text-brand no-underline hover:text-brand-dark', className)}>
      {children}
    </Link>
  )
}

/* ---------- Badges ---------- */

export type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'neutral'
const toneClass: Record<Tone, string> = {
  ok: 'bg-ok-soft text-ok',
  warn: 'bg-warn-soft text-warn',
  bad: 'bg-bad-soft text-bad',
  info: 'bg-brand-soft text-brand',
  neutral: 'bg-chip text-ink-3',
}

export function Badge({ tone = 'neutral', className, children }: { tone?: Tone; className?: string; children: ReactNode }) {
  return (
    <span className={cn('inline-block rounded-full px-2.5 py-[3px] text-xs font-medium whitespace-nowrap', toneClass[tone], className)}>
      {children}
    </span>
  )
}

/* ---------- Layout primitives ---------- */

export function Card({
  as: Tag = 'section',
  className,
  children,
}: {
  as?: 'section' | 'div' | 'aside' | 'article' | 'form'
  className?: string
  children: ReactNode
}) {
  return <Tag className={cn('rounded-[10px] border border-line bg-surface', className)}>{children}</Tag>
}

export function Eyebrow({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn('text-xs font-medium tracking-[0.05em] text-muted uppercase', className)}>{children}</div>
}

export function H1({ className, children }: { className?: string; children: ReactNode }) {
  return <h1 className={cn('m-0 font-serif text-[30px] leading-[1.2] font-semibold text-ink', className)}>{children}</h1>
}

export function H2({ size = 'md', className, children }: { size?: 'sm' | 'md' | 'lg'; className?: string; children: ReactNode }) {
  const s = { sm: 'text-[17px]', md: 'text-xl', lg: 'text-[22px]' }[size]
  return <h2 className={cn('m-0 font-serif leading-[1.3] font-semibold text-ink', s, className)}>{children}</h2>
}

export function Breadcrumb({ items }: { items: { label: string; to?: string }[] }) {
  return (
    <nav aria-label="Breadcrumb" className="text-sm text-muted">
      {items.map((it, i) => (
        <span key={i}>
          {i > 0 && ' / '}
          {it.to ? (
            <Link to={it.to} className="font-medium no-underline">
              {it.label}
            </Link>
          ) : (
            it.label
          )}
        </span>
      ))}
    </nav>
  )
}

export function PageHeader({
  eyebrow,
  title,
  meta,
  actions,
  breadcrumb,
}: {
  eyebrow?: ReactNode
  title: ReactNode
  meta?: ReactNode
  actions?: ReactNode
  breadcrumb?: { label: string; to?: string }[]
}) {
  return (
    <div className="flex flex-col gap-4">
      {breadcrumb && <Breadcrumb items={breadcrumb} />}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          {eyebrow && <Eyebrow>{eyebrow}</Eyebrow>}
          <H1>{title}</H1>
          {meta && <div className="mt-0.5 flex flex-wrap items-center gap-3 text-sm text-muted">{meta}</div>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
      </div>
    </div>
  )
}

/* ---------- Data display ---------- */

export function Stat({
  label,
  value,
  note,
  valueClass,
  size = 'lg',
  children,
  className,
}: {
  label: ReactNode
  value: ReactNode
  note?: ReactNode
  valueClass?: string
  size?: 'sm' | 'md' | 'lg'
  children?: ReactNode
  className?: string
}) {
  const s = { sm: 'text-[26px] mt-1', md: 'text-[28px] mt-1.5', lg: 'text-[32px]' }[size]
  return (
    <Card as="div" className={cn('flex flex-col gap-2 p-5', className)}>
      <div className="text-[13px] text-muted">{label}</div>
      <div className={cn('font-serif leading-[1.1] font-semibold text-ink', s, valueClass)}>{value}</div>
      {children}
      {note && <div className="text-[13px] text-muted">{note}</div>}
    </Card>
  )
}

export function Progress({ value, className }: { value: number | string; className?: string }) {
  const w = typeof value === 'number' ? `${value}%` : value
  return (
    <div className={cn('h-1.5 overflow-hidden rounded-[3px] bg-track', className)}>
      <div className="h-full rounded-[3px] bg-brand" style={{ width: w }} />
    </div>
  )
}

export const initials = (name: string) =>
  name
    .split(' ')
    .map((s) => s[0])
    .join('')
    .slice(0, 2)

export function Avatar({ name, size = 'md', tone = 'neutral' }: { name: string; size?: 'sm' | 'md' | 'lg'; tone?: 'neutral' | 'brand' }) {
  const s = { sm: 'size-8 text-xs', md: 'size-9 text-[13px]', lg: 'size-13 text-[17px]' }[size]
  return (
    <span
      className={cn(
        'inline-flex flex-none items-center justify-center rounded-full font-semibold',
        s,
        tone === 'brand' ? 'bg-brand-soft text-brand' : 'bg-chip text-ink',
      )}
    >
      {initials(name)}
    </span>
  )
}

export function Check({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M20 6 9 17l-5-5" />
    </svg>
  )
}

/* ---------- Forms ---------- */

const fieldBase =
  'box-border w-full rounded-lg border border-field bg-surface px-3 text-sm text-ink placeholder:text-faint focus:border-brand focus:outline-2 focus:outline-brand/15'

export function Field({
  label,
  hint,
  optional,
  className,
  children,
}: {
  label: ReactNode
  hint?: ReactNode
  optional?: boolean
  className?: string
  children: ReactNode
}) {
  return (
    <label className={cn('flex flex-col gap-1.5 text-[13px] font-medium text-ink', className)}>
      <span>
        {label}
        {optional && <span className="font-normal text-muted"> (optional)</span>}
      </span>
      {children}
      {hint && <span className="text-[13px] font-normal text-muted">{hint}</span>}
    </label>
  )
}

export function Input({ className, compact, ...rest }: InputHTMLAttributes<HTMLInputElement> & { compact?: boolean }) {
  return <input className={cn(fieldBase, compact ? 'h-10' : 'h-11', className)} {...rest} />
}

export function Select({ className, compact, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement> & { compact?: boolean }) {
  return (
    <select className={cn(fieldBase, compact ? 'h-10' : 'h-11', className)} {...rest}>
      {children}
    </select>
  )
}

export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn(fieldBase, 'resize-y py-3 leading-normal', className)} {...rest} />
}

export function Checkbox({
  label,
  hint,
  defaultChecked,
  checked,
  onChange,
  required,
  className,
}: {
  label: ReactNode
  hint?: ReactNode
  defaultChecked?: boolean
  checked?: boolean
  onChange?: (checked: boolean) => void
  required?: boolean
  className?: string
}) {
  return (
    <label className={cn('flex items-start gap-2.5 text-sm leading-[1.45]', className)}>
      <input
        type="checkbox"
        defaultChecked={defaultChecked}
        checked={checked}
        required={required}
        onChange={onChange ? (e) => onChange(e.target.checked) : undefined}
        className="mt-0.5 size-[18px] flex-none"
      />
      <span>
        {label}
        {hint && <span className="block text-[13px] text-muted">{hint}</span>}
      </span>
    </label>
  )
}

export function SearchInput({ label, className, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <label className={className}>
      <span className="sr-only">{label}</span>
      <Input type="search" compact placeholder={label} {...rest} />
    </label>
  )
}

/* ---------- Segmented control & tabs ---------- */

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { id: T; label: string }[]
  value: T
  onChange: (v: T) => void
  label: string
}) {
  return (
    <div role="tablist" aria-label={label} className="flex flex-wrap gap-1 rounded-lg bg-chip p-1">
      {options.map((o) => {
        const on = o.id === value
        return (
          <button
            key={o.id}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(o.id)}
            className={cn(
              'h-9 cursor-pointer rounded-md border-0 px-3.5 text-sm',
              on ? 'bg-surface font-medium text-ink shadow-[0_1px_2px_rgba(0,0,0,0.06)]' : 'bg-transparent text-muted hover:text-ink',
            )}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

export function UnderlineTabs<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { id: T; label: string }[]
  value: T
  onChange: (v: T) => void
  label: string
}) {
  return (
    <div role="tablist" aria-label={label} className="flex gap-6 overflow-x-auto border-b border-line">
      {options.map((o) => {
        const on = o.id === value
        return (
          <button
            key={o.id}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(o.id)}
            className={cn(
              '-mb-px h-11 cursor-pointer border-0 border-b-2 bg-transparent p-0 text-sm whitespace-nowrap',
              on ? 'border-brand font-semibold text-brand' : 'border-transparent text-muted hover:text-ink',
            )}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

/* ---------- Tables ---------- */

export function Table({ minWidth = 640, children }: { minWidth?: number; children: ReactNode }) {
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full border-collapse text-sm" style={{ minWidth }}>
        {children}
      </table>
    </div>
  )
}

export function Th({ className, children, ...rest }: ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      className={cn('border-b border-line bg-subtle px-4 py-2.5 text-left text-xs font-medium tracking-[0.04em] text-muted uppercase', className)}
      {...rest}
    >
      {children}
    </th>
  )
}

type TdVariant = 'default' | 'strong' | 'muted' | 'mono' | 'right'
const tdVariant: Record<TdVariant, string> = {
  default: '',
  strong: 'font-medium',
  muted: 'text-muted',
  mono: 'font-mono text-[13px] text-muted',
  right: 'text-right',
}

export function Td({ v = 'default', nowrap, className, children, ...rest }: TdHTMLAttributes<HTMLTableCellElement> & { v?: TdVariant; nowrap?: boolean }) {
  return (
    <td className={cn('border-b border-line-soft px-4 py-3.5 align-middle', tdVariant[v], nowrap && 'whitespace-nowrap', className)} {...rest}>
      {children}
    </td>
  )
}

/** Toolbar row that sits on top of a table card */
export function CardToolbar({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn('flex flex-wrap items-center justify-between gap-3 px-5 py-4', className)}>{children}</div>
}

/** Key / value row used in detail panels */
export function KV({ k, children, mono }: { k: ReactNode; children: ReactNode; mono?: boolean }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-muted">{k}</dt>
      <dd className={cn('m-0 text-right', mono && 'font-mono text-[13px]')}>{children}</dd>
    </div>
  )
}

/** Uppercase label + value block (invite, certificate verify) */
export function Detail({ label, children, className }: { label: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div>
      <dt className="text-xs font-medium tracking-[0.05em] text-muted uppercase">{label}</dt>
      <dd className={cn('m-0 mt-1 font-medium', className)}>{children}</dd>
    </div>
  )
}
