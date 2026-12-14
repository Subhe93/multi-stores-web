import 'server-only';
import type { ComponentType } from 'react';
import { productLinkRewriter, type ProductLinkRewriter } from '../productLinkCanonical.server';
import { preloadSectionData } from '../preloadSections';
import { readProductCard } from '../productCard/settings';
import { blogFallbackLocale } from './paths';
import { blogMagicProps, type BlogMagicBase } from './templateContext';
import type { BlogRequest } from './page.server';
import type { BlogTemplateContext } from './templateTypes';
import { SectionRenderer } from '@/themes/SectionRenderer';
import { resolveTheme } from '@/themes/registry';
import { storeMotionOf } from '@/themes/creative/creativeAttrs';
import type { SectionInstance, SectionRenderProps } from '@/themes/types';

// The two branches of a blog route (M185, plans/blog/M185-BLOG-TEMPLATES-
// DESIGN.md D3, 3.4): a published template renders its sections through the
// store theme with the magic section receiving the context; without one (or
// without a visible magic section) the route renders the magic section
// itself with its default settings. Same component, same context, same
// props: the built-in page and a template holding only the magic section at
// its defaults give the same magic markup. SEO output is the route's own,
// outside this node, and identical in both branches.

/** Published template snapshot as the storefront endpoint answers it. */
export type PublishedBlogTemplate = { snapshot?: { sections?: SectionInstance[] } | null } | null;

export async function blogTemplateNode({
  req,
  ctx,
  locale,
  sections,
  Magic,
  defaults,
  rewriter,
}: {
  req: BlogRequest;
  ctx: BlogTemplateContext;
  /** Content locale of the page (post locale on a post). */
  locale: string;
  /** `blogTemplateSections(...)`: null = the built-in page. */
  sections: SectionInstance[] | null;
  Magic: ComponentType<SectionRenderProps>;
  defaults: Record<string, unknown>;
  /** The route's rewriter when it already made one for this locale. */
  rewriter?: ProductLinkRewriter;
}) {
  const base: BlogMagicBase = {
    locale,
    primaryLocale: req.primaryLocale,
    pathPrefix: req.pathPrefix,
    storeSlug: req.storeSlug,
    currency: req.currency,
  };
  if (!sections) return <Magic {...blogMagicProps(ctx, defaults, base)} />;
  const links = rewriter ?? (await productLinkRewriter(req.storeSlug, req.store, locale));
  const rewritten = await links.sections(sections);
  const preloaded = await preloadSectionData(req.storeSlug, rewritten, {
    locale,
    refSlug: links.refSlug,
    fallbackLocale: blogFallbackLocale(req.store),
    marketRef: req.marketKey,
    card: readProductCard(req.store.theme_customizations, req.store.apps),
    apps: req.store.apps,
  });
  return (
    <SectionRenderer
      theme={resolveTheme(req.store.theme_key)}
      sections={rewritten}
      locale={base.locale}
      primaryLocale={base.primaryLocale}
      pathPrefix={base.pathPrefix}
      storeSlug={base.storeSlug}
      motion={storeMotionOf(req.store)}
      currency={base.currency}
      blog={ctx}
      preloaded={preloaded}
    />
  );
}
