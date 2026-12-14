'use client';

import { useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowUpToLine, ChevronDown, ChevronUp, Copy, EyeOff, Trash2 } from 'lucide-react';
import { resolveTheme } from './registry';
import { GOOGLE_FONT_SET } from '@/lib/google-fonts';
import { buildGoogleFontsHref, selfHostedFontsHref } from '@/lib/storeFonts';
import { creativeAttrs } from './creative/creativeAttrs';
import { arabicBodyCss, mergeTokens, motionAttrs, storePrimaryContrast, themeButtonCss, tokenArabicFonts, tokensToCssVars } from './tokens';
import { SectionRenderer } from './SectionRenderer';
import { DesignerSessionProvider } from '@/components/designer/DesignerSession';
import { ProductPageStateProvider } from '@/components/product/state/ProductPageState';
import type { ProductData } from '@/components/product/ProductDetailClient';
import { dashboardOrigins } from '@/lib/platformHosts';
import { sanitizeCustomCss } from '@/lib/customCss';
import { projectProductForClient } from '@/lib/productPayload';
import { demoteContentHeadings } from '@/lib/productContent';
import { StoreAppsProvider } from '@/hooks/useStoreApps';
import { ProductCardProvider } from '@/hooks/useProductCard';
import { readProductCard } from '@/lib/productCard/settings';
import { StoreTaxProvider } from '@/hooks/useStoreTax';
import { BuyerTypeProvider } from '@/hooks/useBuyerType';
import { normalizeB2bSettings } from '@/lib/b2bSettings';
import type { StorefrontApps } from '@/lib/storeApps';
import type { StoreTaxConfig } from '@/lib/tax';
import {
  HOVER_CSS,
  adoptPreviewApps,
  adoptPreviewBrand,
  adoptPreviewCurrency,
  adoptPreviewProduct,
  adoptPreviewTax,
  findEditablePath,
  findParentId,
  previewBrandVars,
  resolveSectionContent,
  safeSectionId,
  selectionCss,
  type PreviewStoreBrand,
} from './builderPreviewHelpers';
import type {
  BlogTemplateContext,
  BlogTemplateType,
  ListingContext,
  ProductContext,
  SectionInstance,
  StoreContext,
  ThemeCustomizations,
} from './types';
import {
  blogMagicKey,
  blogMagicProps,
  blogPreviewContext,
  blogTemplateSections,
  type BlogContextLabels,
} from '@/lib/blog/templateContext';
import { BlogListingSection } from '@/components/blog/sections/BlogListingSection';
import { BlogArticleSection } from '@/components/blog/sections/BlogArticleSection';
import { BLOG_ARTICLE_DEFAULT_SETTINGS, BLOG_LISTING_DEFAULT_SETTINGS } from '@/components/blog/sections/templateDefaults';

// Only the builder that embedded this preview may drive it, and messages go
// only to it. Sections here render straight from the incoming payload (some as
// raw HTML), so an unrestricted listener let any page holding a handle to this
// window inject content. The dashboard may live on more than one origin during
// a domain move (NEXT_PUBLIC_DASHBOARD_URL + NEXT_PUBLIC_DASHBOARD_ORIGINS), so
// an allow-list is checked and replies go to the origin that embedded us.
// Empty when unconfigured, which falls back to the old permissive behaviour
// rather than breaking the preview outright.
const PARENT_ORIGINS: readonly string[] = dashboardOrigins();

/** Origin to address the parent with: the embedding dashboard, else '*' when unconfigured. */
function parentOrigin(): string {
  if (PARENT_ORIGINS.length === 0) return '*';
  try {
    const referrer = document.referrer ? new URL(document.referrer).origin : '';
    if (referrer && PARENT_ORIGINS.includes(referrer)) return referrer;
  } catch {
    /* no usable referrer */
  }
  return PARENT_ORIGINS[0]!;
}

function isAllowedParentOrigin(origin: string): boolean {
  return PARENT_ORIGINS.length === 0 || PARENT_ORIGINS.includes(origin);
}

interface InitialPreviewState {
  themeKey: string;
  customizations: ThemeCustomizations;
  sections: SectionInstance[];
  locale: string;
  primaryLocale: string;
  product?: ProductContext;
  // Listing context for CATALOG_TEMPLATE / COLLECTION_TEMPLATE previews.
  listing?: ListingContext;
  currency?: string;
  // Store-wide context so chrome sections (Header/Footer) resolve menus,
  // logo, store name and locales in the preview just like the live store.
  storeContext?: StoreContext;
  // Enabled store apps and tax settings the sections read through context.
  // The route's anonymous read of a store that is not LIVE has neither (the
  // "coming soon" shell); the dashboard posts the owner's read. Undefined =
  // the providers of the route (StoreProviders) apply unchanged.
  apps?: StorefrontApps;
  tax?: StoreTaxConfig | null;
  // The store's legacy brand colours (`store.theme`), behind the `--store-*`
  // variables of the product markup. Same source rule as apps / tax.
  brand?: PreviewStoreBrand;
  // True when the previewed page is the content of one product
  // (PRODUCT_CONTENT, M180). The route reads no sample for it: the dashboard
  // posts the product the page belongs to. Headings render as on the live
  // product page, where the product title is the only <h1>.
  productContent?: boolean;
  // M185: the previewed page is one of the four blog templates. The route
  // reads no sample for it: the dashboard posts the owner-read sample
  // (`UPDATE_SECTIONS.blog`), turned into `blog` here; `blogKey` names the
  // sample it was built from (rebuilt only when the key changes).
  blogTemplate?: BlogTemplateType;
  blog?: BlogTemplateContext;
  blogKey?: string;
  /** Store brand name: byline of a sample post without an author. */
  blogStoreName?: string;
}

interface BuilderPreviewClientProps {
  storeSlug: string;
  initial: InitialPreviewState;
}

interface UpdateMessage {
  type: 'UPDATE_SECTIONS';
  themeKey?: string;
  customizations?: ThemeCustomizations;
  sections?: SectionInstance[];
  locale?: string;
  primaryLocale?: string;
  // Forwarded from the dashboard so header/footer sections resolve a selected
  // menu live (kept fresh, including menus created this session).
  menus?: NonNullable<StoreContext['menus']>;
  // Sample product read by the builder with the owner's token
  // (PRODUCT_TEMPLATE), or the real product a PRODUCT_CONTENT page belongs
  // to. The route's own anonymous read finds nothing for a store that is
  // not LIVE; absent, the server-side sample stays.
  product?: ProductContext;
  // The store's currency read by the builder with the owner's token. The
  // route's anonymous read of a store that is not LIVE carries none (EUR
  // fallback); absent or invalid, the route's currency stays.
  currency?: string;
  // The store's apps and tax settings from the same owner read (raw blocks
  // of the store payload); absent, the route's values stay.
  apps?: unknown;
  tax?: unknown;
  // The `theme` block of the same owner read (brand colours); absent, the
  // route's value stays.
  theme?: unknown;
  // M185: raw blog sample of a blog template (BlogPreviewSample) and the
  // key of that sample (store, type, locale, load counter). Absent, the
  // previous context stays.
  blog?: unknown;
  blogKey?: string;
}

interface ScrollMessage {
  type: 'SCROLL_TO_SECTION';
  section_id: string;
}

interface SelectMessage {
  type: 'SELECT_SECTION';
  section_id: string | null;
}

type IncomingMessage = UpdateMessage | ScrollMessage | SelectMessage;

/**
 * Builder preview shell. Renders sections through the active theme's registry
 * and stays in sync with the dashboard via window.postMessage. Clicking a
 * section posts back to the parent so the Inspector can open the right form.
 */
export function BuilderPreviewClient({ storeSlug, initial }: BuilderPreviewClientProps) {
  const [state, setState] = useState<InitialPreviewState>(initial);
  // Section currently selected in the builder — outlined so the creator can
  // see exactly which block they are editing.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Fresh state for listeners registered once (inline editing).
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  // Labels of the blog preview contexts (breadcrumb, chips), read by the
  // message listener registered once.
  const tBlog = useTranslations('blog');
  const tCommon = useTranslations('common');
  const blogLabelsRef = useRef<BlogContextLabels>({ home: '', blogTitle: '', allPosts: '' });
  useEffect(() => {
    blogLabelsRef.current = { home: tCommon('home'), blogTitle: tBlog('title'), allPosts: tBlog('allPosts') };
  }, [tBlog, tCommon]);

  useEffect(() => {
    function onMessage(e: MessageEvent<IncomingMessage>) {
      if (e.source !== window.parent) return;
      if (!isAllowedParentOrigin(e.origin)) return;
      const data = e.data;
      if (!data || typeof data !== 'object') return;

      if (data.type === 'UPDATE_SECTIONS') {
        setState((prev) => {
          const nextLocale = data.locale ?? prev.locale;
          const nextPrimary = data.primaryLocale ?? prev.primaryLocale;
          // A posted product is the raw API payload: give it the same
          // projection the live product page applies, so dynamic sources
          // (e.g. product_attribute label matching) resolve exactly as live.
          const posted = adoptPreviewProduct(data.product, undefined);
          const nextCurrency = adoptPreviewCurrency(data.currency, prev.currency);
          // Blog sample: rebuilt only for a new sample key (the message is
          // posted on every edit and the post context parses the whole body).
          let blog = prev.blog;
          let blogKey = prev.blogKey;
          if (prev.blogTemplate && data.blog !== undefined && typeof data.blogKey === 'string' && data.blogKey !== prev.blogKey) {
            // A new sample replaces the old one even when it has nothing to
            // show (e.g. no post in the new locale): the placeholder renders
            // instead of the previous locale's post.
            blog = blogPreviewContext(prev.blogTemplate, data.blog, {
              locale: nextLocale,
              primaryLocale: nextPrimary,
              currency: nextCurrency,
              labels: blogLabelsRef.current,
              storeName: prev.blogStoreName ?? prev.storeContext?.storeName ?? '',
            });
            blogKey = data.blogKey;
          }
          return {
            themeKey: data.themeKey ?? prev.themeKey,
            customizations: data.customizations ?? prev.customizations,
            sections: data.sections ?? prev.sections,
            locale: nextLocale,
            primaryLocale: nextPrimary,
            // Preserve preview-only context the dashboard does not send — but
            // fold in fresh menus and the owner-read sample product when provided.
            product: posted ? projectProductForClient(posted, nextLocale, nextPrimary) : prev.product,
            listing: prev.listing,
            currency: nextCurrency,
            storeContext: data.menus
              ? {
                  ...(prev.storeContext ?? {
                    storeName: '',
                    primaryLocale: data.primaryLocale ?? prev.primaryLocale,
                    secondaryLocales: [],
                    pages: [],
                  }),
                  menus: data.menus,
                }
              : prev.storeContext,
            apps: adoptPreviewApps(data.apps, prev.apps),
            tax: adoptPreviewTax(data.tax, prev.tax),
            brand: adoptPreviewBrand(data.theme, prev.brand),
            ...(prev.productContent ? { productContent: true } : null),
            ...(prev.blogTemplate
              ? { blogTemplate: prev.blogTemplate, blog, blogKey, ...(prev.blogStoreName !== undefined ? { blogStoreName: prev.blogStoreName } : null) }
              : null),
          };
        });
      } else if (data.type === 'SCROLL_TO_SECTION') {
        const el = document.querySelector(
          `[data-section-id="${data.section_id}"]`,
        );
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else if (data.type === 'SELECT_SECTION') {
        setSelectedId(data.section_id ?? null);
      }
    }

    window.addEventListener('message', onMessage);
    // Tell the dashboard we're ready to receive the initial sync.
    window.parent?.postMessage({ type: 'PREVIEW_READY' }, parentOrigin());
    return () => window.removeEventListener('message', onMessage);
  }, []);

  // Click-to-edit: any click inside a section element bubbles to the dashboard.
  // Anchors and form submissions are suppressed so the iframe stays on the
  // preview — sections generate subdomain-relative URLs (e.g. `/products/x`)
  // that don't resolve under the builder's platform-origin path.
  useEffect(() => {
    function onClick(e: MouseEvent) {
      const target = e.target as HTMLElement | null;
      // Don't re-fire selection while an inline edit is in progress.
      if (target?.isContentEditable) return;
      const node = target?.closest('[data-section-id]') as HTMLElement | null;
      if (!node) return;
      const anchor = target?.closest('a') as HTMLAnchorElement | null;
      if (anchor) e.preventDefault();
      window.parent?.postMessage(
        { type: 'SECTION_CLICKED', section_id: node.dataset.sectionId },
        parentOrigin(),
      );
    }
    function onSubmit(e: SubmitEvent) {
      const form = e.target as HTMLElement | null;
      if (form?.closest('[data-section-id]')) e.preventDefault();
    }
    document.addEventListener('click', onClick, true);
    document.addEventListener('submit', onSubmit, true);
    return () => {
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('submit', onSubmit, true);
    };
  }, []);

  // Inline editing: double-click a piece of text inside a section, edit it in
  // place, and the committed value is patched back through the dashboard.
  // The clicked element's text is matched against the section's resolved
  // content (top-level strings + repeater item strings) to find its field.
  useEffect(() => {
    // Sections arrive as one flat list (nested ones carry parent_id), so the
    // lookup finds a section at any depth.
    function resolveContent(sectionId: string): Record<string, unknown> | null {
      const { sections, locale, primaryLocale } = stateRef.current;
      return resolveSectionContent(sections, sectionId, locale, primaryLocale);
    }

    function startEdit(el: HTMLElement, sectionId: string, path: (string | number)[]) {
      const original = el.innerText;
      el.setAttribute('contenteditable', 'plaintext-only');
      // Older engines that reject 'plaintext-only' fall back to 'true'.
      if (!el.isContentEditable) el.setAttribute('contenteditable', 'true');
      el.style.outline = '2px dashed #6366f1';
      el.style.outlineOffset = '2px';
      el.style.cursor = 'text';
      el.focus();
      const range = document.createRange();
      range.selectNodeContents(el);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);

      let finished = false;
      const finish = (commit: boolean) => {
        if (finished) return;
        finished = true;
        el.removeAttribute('contenteditable');
        el.style.outline = '';
        el.style.outlineOffset = '';
        el.style.cursor = '';
        el.removeEventListener('blur', onBlur);
        el.removeEventListener('keydown', onKey);
        const value = el.innerText.trim();
        if (!commit || value === original.trim()) {
          el.innerText = original;
          return;
        }
        window.parent?.postMessage(
          { type: 'INLINE_EDIT', section_id: sectionId, path, value },
          parentOrigin(),
        );
      };
      const onBlur = () => finish(true);
      const onKey = (ke: KeyboardEvent) => {
        if (ke.key === 'Enter' && !ke.shiftKey) {
          ke.preventDefault();
          finish(true);
        } else if (ke.key === 'Escape') {
          ke.preventDefault();
          finish(false);
        }
      };
      el.addEventListener('blur', onBlur);
      el.addEventListener('keydown', onKey);
    }

    function onDblClick(e: MouseEvent) {
      const target = e.target as HTMLElement | null;
      if (!target || target.isContentEditable) return;
      const wrapper = target.closest('[data-section-id]') as HTMLElement | null;
      const sectionId = wrapper?.dataset.sectionId;
      if (!wrapper || !sectionId) return;
      const content = resolveContent(sectionId);
      if (!content) return;
      // Walk from the clicked node up to the wrapper looking for an element
      // whose text matches a content field exactly.
      let el: HTMLElement | null = target;
      while (el && el !== wrapper) {
        const text = el.innerText?.trim();
        if (text) {
          const path = findEditablePath(content, text);
          if (path) {
            e.preventDefault();
            e.stopPropagation();
            startEdit(el, sectionId, path);
            return;
          }
        }
        el = el.parentElement;
      }
    }

    document.addEventListener('dblclick', onDblClick, true);
    return () => document.removeEventListener('dblclick', onDblClick, true);
  }, []);

  const theme = useMemo(() => resolveTheme(state.themeKey), [state.themeKey]);
  const tokens = useMemo(
    () => mergeTokens(theme.tokens, state.customizations),
    [theme, state.customizations],
  );
  // Theme tokens plus the legacy `--store-*` brand colours the live store
  // layout defines (explicit store colour, else the theme's tokens).
  const cssVars = useMemo(
    () => ({
      ...tokensToCssVars(tokens),
      ...previewBrandVars(state.brand, tokens.colors, (primary) =>
        storePrimaryContrast(primary, tokens, state.customizations),
      ),
    }),
    [tokens, state.brand, state.customizations],
  );
  // Store-wide custom CSS, sanitized exactly like the live store layout. It
  // follows the customizations pushed by the dashboard, so it updates while
  // the owner types in the theme customizer.
  const customCss = useMemo(
    () => sanitizeCustomCss(state.customizations?.customCss),
    [state.customizations],
  );

  // Load the theme's fonts inside the preview. The live storefront gets
  // its font CSS from the server layout, which this iframe never renders —
  // without this, picking a font in the builder silently fell back to a system
  // font and looked like the setting did nothing.
  // The optional Arabic-script fallback fonts go last (joined into one string
  // so the effect below depends on a stable value). Empty when unset: the
  // link is then the one the preview always had.
  const arabicFontList = useMemo(() => tokenArabicFonts(tokens).join('|'), [tokens]);
  useEffect(() => {
    const families = Array.from(
      new Set(
        [
          tokens.typography.fontFamily.heading,
          tokens.typography.fontFamily.body,
          ...(arabicFontList ? arabicFontList.split('|') : []),
        ].filter((f): f is string => !!f && GOOGLE_FONT_SET.has(f)),
      ),
    );
    const id = 'builder-preview-fonts';
    const existing = document.getElementById(id) as HTMLLinkElement | null;
    if (!families.length) {
      existing?.remove();
      return;
    }
    // Same-origin stylesheet (/fonts-cdn/css2), as in the live store layout:
    // the browser never contacts Google for a store font.
    const href = selfHostedFontsHref(buildGoogleFontsHref(families));
    if (!href) {
      existing?.remove();
      return;
    }
    if (existing) {
      if (existing.getAttribute('href') !== href) existing.setAttribute('href', href);
      return;
    }
    const link = document.createElement('link');
    link.id = id;
    link.rel = 'stylesheet';
    link.href = href;
    document.head.appendChild(link);
  }, [tokens.typography.fontFamily.heading, tokens.typography.fontFamily.body, arabicFontList]);
  // Theme button radius, as in the live store layout: one rule, only when set.
  const buttonCss = useMemo(() => themeButtonCss(tokens), [tokens]);
  // Arabic body family on <body> itself (text outside the theme layout), as
  // in the live store layout: one rule, only when set.
  const arabicCss = useMemo(() => arabicBodyCss(tokens), [tokens]);

  // Only [a-zA-Z0-9_-] can appear in section ids (uuids); strip anything else
  // so the injected CSS selector cannot be broken out of.
  const safeSelectedId = safeSectionId(selectedId);
  // Parent layout container of the selection (null for root sections): it
  // gets a dashed outline and the toolbar offers "Select parent".
  const selectedParentId = useMemo(
    () => (safeSelectedId ? safeSectionId(findParentId(state.sections, selectedId)) : null),
    [safeSelectedId, selectedId, state.sections],
  );
  const selectedCss = selectionCss(safeSelectedId, selectedParentId);

  // Product card settings, live from the customizations the dashboard posts:
  // a toggle in Design > Product card shows at once (the sample listing of
  // this route always carries the card fields).
  const productCard = useMemo(() => readProductCard(state.customizations, state.apps), [state.customizations, state.apps]);

  // Product content page: the same heading rule as the live product page
  // (lib/productContent.ts), so an h1 choice never previews as an <h1>.
  // Every other page type renders the posted sections untouched.
  const renderSections = useMemo(
    () => (state.productContent ? state.sections.map((s) => demoteContentHeadings(s)) : state.sections),
    [state.productContent, state.sections],
  );
  // Blog template (M185): the same section rule as the live blog routes
  // (one magic section, other sections without h1). Null = the live page
  // shows the built-in page: the preview shows it too, under a banner.
  const blogSections = useMemo(
    () => (state.blogTemplate ? blogTemplateSections(state.sections, blogMagicKey(state.blogTemplate)) : null),
    [state.blogTemplate, state.sections],
  );
  const blogFallback = Boolean(state.blogTemplate) && blogSections === null;

  return (
    <div
      data-theme={theme.key}
      dir={state.locale === 'ar' ? 'rtl' : 'ltr'}
      lang={state.locale}
      {...motionAttrs(state.customizations)}
      {...creativeAttrs(state.customizations)}
      // The creative engine never starts in the builder: sections show their
      // static, complete state.
      data-cx-builder=""
      className="store-root"
      style={cssVars as CSSProperties}
    >
      {/* Builder-only affordances: a subtle dashed outline on the innermost
          hovered section so blocks read as clickable, a solid indigo frame +
          corner glow on the selected section so the creator always knows
          what they're editing, and a dashed frame on its parent container. */}
      <style>{HOVER_CSS}</style>
      {buttonCss && <style data-theme-button-css="">{buttonCss}</style>}
      {arabicCss && <style data-theme-arabic-body-css="">{arabicCss}</style>}
      {selectedCss && <style>{selectedCss}</style>}
      {safeSelectedId && (
        <SectionToolbar
          sectionId={safeSelectedId}
          parentId={selectedParentId}
          sections={state.sections}
        />
      )}
      {customCss && (
        <style data-store-custom-css="" dangerouslySetInnerHTML={{ __html: customCss }} />
      )}
      {/* Render through theme.Layout so creators see exactly the page chrome
          their theme provides (decorative strips, spacing, padding). No
          header/footer slots — preview is a clean canvas for editing. */}
      <theme.Layout
        storeSlug={storeSlug}
        locale={state.locale}
        storeName=""
      >
        {state.sections.length === 0 && !state.blogTemplate ? (
          <div
            className="text-center py-24 text-sm"
            style={{ color: 'var(--theme-colors-muted)' }}
          >
            Add a section from the left panel to start building.
          </div>
        ) : (
          // Designer app (M5.5): the sample product's design session, shared by
          // the gallery (canvas) and add-to-cart (form) sections.
          <PreviewStoreSettings apps={state.apps} tax={state.tax}>
          <ProductCardProvider settings={productCard} storeSlug={storeSlug}>
          <DesignerSessionProvider designer={state.product?.designer} productId={state.product?.id ?? ''} locale={state.locale}>
            <PreviewProductState
              product={state.product}
              locale={state.locale}
              primaryLocale={state.primaryLocale}
              currency={state.currency}
            >
              {blogFallback && state.blogTemplate ? (
                <BlogPreviewFallback
                  type={state.blogTemplate}
                  blog={state.blog}
                  locale={state.locale}
                  primaryLocale={state.primaryLocale}
                  storeSlug={storeSlug}
                  currency={state.currency}
                />
              ) : (
                <SectionRenderer
                  theme={theme}
                  sections={blogSections ?? renderSections}
                  locale={state.locale}
                  primaryLocale={state.primaryLocale}
                  storeSlug={storeSlug}
                  product={state.product}
                  listing={state.listing}
                  {...(state.blog ? { blog: state.blog } : null)}
                  currency={state.currency}
                  storeContext={state.storeContext}
                  builderPreview
                />
              )}
            </PreviewProductState>
          </DesignerSessionProvider>
          </ProductCardProvider>
          </PreviewStoreSettings>
        )}
      </theme.Layout>
    </div>
  );
}

/**
 * Floating action toolbar pinned to the selected section. Buttons post
 * SECTION_ACTION messages back to the dashboard, which owns the actual
 * mutations (duplicate / hide / delete / reorder) and undo history.
 */
function SectionToolbar({
  sectionId,
  parentId,
  sections,
}: {
  sectionId: string;
  /** Parent layout container, when the section is nested. */
  parentId: string | null;
  sections: SectionInstance[];
}) {
  const t = useTranslations('builderPreview');
  const [rect, setRect] = useState<{ top: number; left: number; width: number } | null>(null);

  // Track the selected section's viewport position. `sections` is a dep so a
  // content update that re-renders (or replaces) the wrapper re-measures.
  useEffect(() => {
    const el = document.querySelector(`[data-section-id="${sectionId}"]`) as HTMLElement | null;
    if (!el) {
      setRect(null);
      return;
    }
    let frame = 0;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setRect({ top: r.top, left: r.left, width: r.width });
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener('scroll', schedule, true);
    window.addEventListener('resize', schedule);
    const ro = new ResizeObserver(schedule);
    ro.observe(el);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
      ro.disconnect();
    };
  }, [sectionId, sections]);

  if (!rect) return null;

  const send = (action: string) => (e: ReactMouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    window.parent?.postMessage(
      { type: 'SECTION_ACTION', section_id: sectionId, action },
      parentOrigin(),
    );
  };

  // Move up/down act within the section's siblings; the dashboard resolves
  // that from the tree, the preview just posts the action.
  const buttons = [
    ...(parentId
      ? [{ action: 'select-parent', title: t('selectParent'), Icon: ArrowUpToLine }]
      : []),
    { action: 'move-up', title: t('moveUp'), Icon: ChevronUp },
    { action: 'move-down', title: t('moveDown'), Icon: ChevronDown },
    { action: 'duplicate', title: t('duplicate'), Icon: Copy },
    { action: 'hide', title: t('hide'), Icon: EyeOff },
    { action: 'delete', title: t('delete'), Icon: Trash2 },
  ];

  return (
    <div
      style={{
        position: 'fixed',
        top: Math.max(rect.top, 0) + 8,
        left: rect.left + rect.width / 2,
        transform: 'translateX(-50%)',
        zIndex: 60,
        display: 'flex',
        alignItems: 'center',
        gap: 2,
        padding: '4px 6px',
        borderRadius: 999,
        background: 'rgba(24, 24, 27, 0.92)',
        boxShadow: '0 4px 16px rgba(0, 0, 0, 0.25)',
        backdropFilter: 'blur(4px)',
      }}
    >
      {buttons.map(({ action, title, Icon }) => (
        <button
          key={action}
          type="button"
          title={title}
          aria-label={title}
          onClick={send(action)}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 26,
            height: 26,
            borderRadius: 999,
            color: action === 'delete' ? '#f87171' : '#fff',
            background: 'transparent',
            border: 'none',
            cursor: 'pointer',
            transition: 'background 120ms ease',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.background = 'rgba(255, 255, 255, 0.12)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = 'transparent';
          }}
        >
          <Icon size={14} />
        </button>
      ))}
    </div>
  );
}

/**
 * Shared product page state for a PRODUCT_TEMPLATE preview: every product
 * block of the template (and the product-page section, which reuses it)
 * follows the sample product's one selection. A PRODUCT_CONTENT preview
 * gets the same state once the dashboard has posted its product, so the
 * image sources (product image, selected variant image) resolve as on the
 * live page. Other pages have no product and render unchanged.
 */
function PreviewProductState({
  product,
  locale,
  primaryLocale,
  currency,
  children,
}: {
  product?: ProductContext;
  locale: string;
  primaryLocale: string;
  currency?: string;
  children: ReactNode;
}) {
  if (!product?.id) return <>{children}</>;
  return (
    <ProductPageStateProvider
      product={product as unknown as ProductData}
      locale={locale}
      primaryLocale={primaryLocale}
      currency={currency}
    >
      {children}
    </ProductPageStateProvider>
  );
}

/**
 * Store apps, tax settings and the b2b buyer type for the previewed sections,
 * over the route's StoreProviders. A store that is not LIVE reaches the route
 * as its "coming soon" shell (no apps, no tax); the dashboard posts the
 * owner's read, so the product blocks gate on the same apps as the live
 * store (personalization fields before the variants, for one). With the b2b
 * app the buyer type starts at the app's default, like the live layout
 * without a cookie. Undefined values leave the route's providers in charge.
 */
function PreviewStoreSettings({
  apps,
  tax,
  children,
}: {
  apps?: StorefrontApps;
  tax?: StoreTaxConfig | null;
  children: ReactNode;
}) {
  const b2bApp = apps?.b2b;
  const b2bSettings = useMemo(() => (b2bApp ? normalizeB2bSettings(b2bApp.settings) : null), [b2bApp]);
  let out = children;
  if (b2bApp) {
    out = (
      <BuyerTypeProvider
        enabled
        initial={b2bSettings?.default_buyer_type === 'COMPANY' ? 'company' : 'person'}
        settings={b2bSettings}
      >
        {out}
      </BuyerTypeProvider>
    );
  }
  if (apps !== undefined) out = <StoreAppsProvider value={apps}>{out}</StoreAppsProvider>;
  if (tax !== undefined) out = <StoreTaxProvider value={tax}>{out}</StoreTaxProvider>;
  return <>{out}</>;
}

/**
 * Blog template without a visible magic section (M185 3.5): the live route
 * renders its built-in page, so the preview renders it too (the magic
 * section with its defaults) under a builder-only banner.
 */
function BlogPreviewFallback({
  type,
  blog,
  locale,
  primaryLocale,
  storeSlug,
  currency,
}: {
  type: BlogTemplateType;
  blog: BlogTemplateContext | undefined;
  locale: string;
  primaryLocale: string;
  storeSlug: string;
  currency?: string;
}) {
  const t = useTranslations('blog');
  const post = type === 'BLOG_POST_TEMPLATE';
  const Magic = post ? BlogArticleSection : BlogListingSection;
  const defaults = post ? BLOG_ARTICLE_DEFAULT_SETTINGS : BLOG_LISTING_DEFAULT_SETTINGS;
  const base = { locale, primaryLocale, storeSlug, currency };
  const props = blog
    ? { ...blogMagicProps(blog, defaults, base), builderPreview: true }
    : { settings: defaults, content: {}, ...base, builderPreview: true };
  return (
    <>
      <div
        role="note"
        data-blog-preview-fallback=""
        className="mx-auto my-4 max-w-3xl rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-center text-sm text-amber-900"
      >
        {t('previewFallback', { section: t(post ? 'articleSectionName' : 'listingSectionName') })}
      </div>
      <Magic {...props} />
    </>
  );
}
