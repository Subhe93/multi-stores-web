// M185 (plans/blog/M185-BLOG-TEMPLATES-DESIGN.md 5): theme-token class names
// shared by the blog components. Full class strings only (Tailwind v4 scans
// them); every colour reads the store theme with a neutral fallback, so the
// blog follows the store's palette, radii and fonts. Pure module.

export const ui = {
  text: 'text-[color:var(--theme-colors-text,#111827)]',
  muted: 'text-[color:var(--theme-colors-muted,#6b7280)]',
  primaryText: 'text-[color:var(--theme-colors-primary,#111827)]',
  /** Small accent text (kickers, category labels): the primary mixed towards
   * the text colour, readable even with a light or pastel primary. */
  accentText: 'text-[color:color-mix(in_oklab,var(--theme-colors-primary,#111827)_70%,var(--theme-colors-text,#111827))]',
  link: 'text-[color:var(--theme-colors-link,var(--theme-colors-primary,#111827))]',
  border: 'border-[color:var(--theme-colors-border,#e5e7eb)]',
  /** Border colour of `divide-*` rows. */
  divide: 'divide-[color:var(--theme-colors-border,#e5e7eb)]',
  surface: 'bg-[color:var(--theme-colors-surface,#f9fafb)]',
  bg: 'bg-[color:var(--theme-colors-background,#ffffff)]',
  primaryBg: 'bg-[color:var(--theme-colors-primary,#111827)]',
  onPrimary: 'text-[color:var(--theme-colors-primaryContrast,#ffffff)]',
  hoverSurface: 'hover:bg-[color:var(--theme-colors-surface,#f9fafb)]',
  hoverText: 'hover:text-[color:var(--theme-colors-text,#111827)]',
  hoverPrimaryBorder: 'hover:border-[color:var(--theme-colors-primary,#111827)]',
  rsm: 'rounded-[var(--theme-radius-sm,0.25rem)]',
  rmd: 'rounded-[var(--theme-radius-md,0.5rem)]',
  rlg: 'rounded-[var(--theme-radius-lg,0.75rem)]',
  rfull: 'rounded-[var(--theme-radius-full,9999px)]',
  rbtn: 'rounded-[var(--theme-radius-button,var(--theme-radius-full,9999px))]',
  focus:
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--theme-colors-primary,#111827)]',
  /** Store container width with the page gutters. */
  frame: 'mx-auto w-full max-w-[var(--theme-container-max,80rem)] px-4 sm:px-6 lg:px-8',
} as const;

/** Joins class names, skipping empty ones. */
export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}
