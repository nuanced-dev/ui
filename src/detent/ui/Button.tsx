export type Variant = 'primary' | 'secondary' | 'ghost' | 'accent' | 'danger'
export type Size = 'sm' | 'md' | 'lg'

const SIZE: Record<Size, string> = {
  sm: 'h-[var(--dt-control-sm)] gap-1 rounded-control px-2 text-footnote',
  md: 'h-[var(--dt-control-md)] gap-1.5 rounded-control px-2.5 text-footnote',
  lg: 'h-[var(--dt-control-lg)] gap-1.5 rounded-control px-3 text-callout',
}
const ICON: Record<Size, string> = {
  sm: 'size-[var(--dt-control-sm)] rounded-control',
  md: 'size-[var(--dt-control-md)] rounded-control',
  lg: 'size-[var(--dt-control-lg)] rounded-control',
}

const VARIANT: Record<Variant, string> = {
  primary: 'bg-[var(--dt-primary)] text-[var(--dt-on-primary)] shadow-[var(--dt-elev-primary)] hover:bg-[color-mix(in_oklch,var(--dt-primary),var(--dt-ink)_10%)]',
  secondary: 'bg-surface text-ink shadow-raised hover:shadow-[var(--dt-elev-raised-hover)]',
  ghost: 'text-ink-2 hover:bg-surface-2 hover:text-ink active:bg-surface-3',
  accent: 'chip text-dt-accent-ink [--chip-wash:14%] [--chip:var(--dt-accent)] hover:[--chip-wash:20%]',
  danger: 'chip text-danger [--chip-wash:11%] [--chip:var(--dt-danger)] hover:[--chip-wash:17%]',
}

export const buttonClass = (variant: Variant = 'secondary', size: Size = 'md', icon = false) =>
  `ring-focus relative inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap font-medium transition-[background-color,color,box-shadow] ease-detent duration-150 disabled:pointer-events-none disabled:opacity-45 ${icon ? ICON[size] : SIZE[size]} ${VARIANT[variant]}`
