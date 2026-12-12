import type { Theme } from '../types';
import { minimalTokens } from './tokens';
import { MinimalLayout } from './Layout';
import { heroBannerSection } from './sections/HeroBanner';
import { heroSliderSection } from './sections/HeroSlider';
import { auroraHeroSection } from './sections/AuroraHero';
import { heroVideoSection } from './sections/HeroVideo';
import { parallaxBannerSection } from './sections/ParallaxBanner';
import { brandBandSection } from './sections/BrandBand';
import { beforeAfterSection } from './sections/BeforeAfter';
import { imageHotspotsSection } from './sections/ImageHotspots';
import { masonryGallerySection } from './sections/MasonryGallery';
import { bentoGridSection } from './sections/BentoGrid';
import { animatedFeaturesSection } from './sections/AnimatedFeatures';
import { marqueeTextSection } from './sections/MarqueeText';
import { richTextSection } from './sections/RichText';
import { imageGallerySection } from './sections/ImageGallery';
import { gallerySliderSection } from './sections/GallerySlider';
import { faqListSection } from './sections/FaqList';
import { callToActionSection } from './sections/CallToAction';
import { imageWithTextSection } from './sections/ImageWithText';
import { singleImageSection } from './sections/SingleImage';
import { trustBadgesSection } from './sections/TrustBadges';
import { newsletterSignupSection } from './sections/NewsletterSignup';
import { socialIconsSection } from './sections/SocialIcons';
import { headerBarSection } from './sections/chrome/HeaderBar';
import { footerColumnsSection } from './sections/chrome/FooterColumns';
import { copyrightBarSection } from './sections/chrome/CopyrightBar';
import { announcementBarSection } from './sections/chrome/AnnouncementBar';
import { megaMenuSection } from './sections/chrome/MegaMenu';
import { mobileBottomNavSection } from './sections/chrome/MobileBottomNav';
import { testimonialsSection } from './sections/Testimonials';
import { heroSplitSection } from './sections/HeroSplit';
import { testimonialCarouselSection } from './sections/TestimonialCarousel';
import { teamGridSection } from './sections/TeamGrid';
import { timelineSection } from './sections/Timeline';
import { pricingTableSection } from './sections/PricingTable';
import { quoteBannerSection } from './sections/QuoteBanner';
import { logoListSection } from './sections/LogoList';
import { logoMarqueeSection } from './sections/LogoMarquee';
import { stickyCtaBarSection } from './sections/StickyCtaBar';
import { statsBarSection } from './sections/StatsBar';
import { featureGridSection } from './sections/FeatureGrid';
import { stepsSection } from './sections/Steps';
import { comparisonTableSection } from './sections/ComparisonTable';
import { spacerSection } from './sections/Spacer';
import { countdownSection } from './sections/Countdown';
import { videoEmbedSection } from './sections/VideoEmbed';
import { layoutColumnsSection } from './sections/LayoutColumns';
import { embedCodeSection } from './sections/EmbedCode';
import { mapSection } from './sections/MapSection';
import { featuredProductsSection } from './sections/FeaturedProducts';
import { productSliderSection } from './sections/ProductSlider';
import { collectionProductsSection } from './sections/CollectionProducts';
import { categoryTilesSection } from './sections/CategoryTiles';
import { progressSpotlightSection } from './sections/ProgressSpotlight';
import { projectCardsSection } from './sections/ProjectCards';
import { productPageMagicSection } from './sections/product/ProductPageMagic';
import { productContentSlotSection } from './sections/product/ProductContentSlot';
import { registryB1 } from './sections/product/blocks/registryB1';
import { productBlocksB2 } from './sections/product/blocks/registryB2';
import { productBlocksB3 } from './sections/product/blocks/registryB3';
import { catalogQuoteSections } from '@/components/quoteRequest/sections/registry';
import { blogSections } from '@/components/blog/sections/registry';
import { productListingMagicSection } from './sections/listing/ProductListingMagic';
import { layoutRowSection } from './sections/layout/LayoutRow';
import { layoutColumnSection } from './sections/layout/LayoutColumn';
import { layoutGridSection } from './sections/layout/LayoutGrid';
import { heroOutlineSection } from '../creative/sections/HeroOutline';
import { heroSunriseSection } from '../creative/sections/HeroSunrise';
import { heroDawnSection } from '../creative/sections/HeroDawn';
import { promiseBandSection } from '../creative/sections/PromiseBand';
import { stageScenesSection } from '../creative/sections/StageScenes';
import { storyPinnedSection } from '../creative/sections/StoryPinned';
import { stickyStepsSection } from '../creative/sections/StickySteps';
import { motionPathSection } from '../creative/sections/MotionPath';
import { marqueeBandSection } from '../creative/sections/MarqueeBand';
import { ornamentLineSection } from '../creative/sections/OrnamentLine';
import { coverHeroSection } from '../creative/sections/CoverHero';
import { lookSpreadSection } from '../creative/sections/LookSpread';
import { objectStudySection } from '../creative/sections/ObjectStudy';
import { scriptManifestoSection } from '../creative/sections/ScriptManifesto';
import { impactArcSection } from '../creative/sections/ImpactArc';
import { patternBandSection } from '../creative/sections/PatternBand';

export const minimalTheme: Theme = {
  key: 'minimal',
  label: { en: 'Minimal', ar: 'بسيط' },
  description: {
    en: 'Clean, spacious layout with serif headings. Suits boutique and editorial brands.',
    ar: 'تصميم بسيط ومريح للعين مع عناوين بخط Serif. يناسب العلامات البوتيكية والتحريرية.',
  },
  tokens: minimalTokens,
  Layout: MinimalLayout,
  sections: {
    // Generic content/showcase sections — work on any page type.
    'hero-banner': heroBannerSection,
    'hero-slider': heroSliderSection,
    'aurora-hero': auroraHeroSection,
    'hero-video': heroVideoSection,
    'parallax-banner': parallaxBannerSection,
    'brand-band': brandBandSection,
    'before-after': beforeAfterSection,
    'image-hotspots': imageHotspotsSection,
    'masonry-gallery': masonryGallerySection,
    'bento-grid': bentoGridSection,
    'category-tiles': categoryTilesSection,
    'animated-features': animatedFeaturesSection,
    'marquee-text': marqueeTextSection,
    'rich-text': richTextSection,
    'image-gallery': imageGallerySection,
    'gallery-slider': gallerySliderSection,
    'image-with-text': imageWithTextSection,
    'single-image': singleImageSection,
    'faq-list': faqListSection,
    'call-to-action': callToActionSection,
    'trust-badges': trustBadgesSection,
    'testimonials': testimonialsSection,
    'hero-split': heroSplitSection,
    'testimonial-carousel': testimonialCarouselSection,
    'team-grid': teamGridSection,
    'progress-spotlight': progressSpotlightSection,
    'project-cards': projectCardsSection,
    'timeline': timelineSection,
    'pricing-table': pricingTableSection,
    'quote-banner': quoteBannerSection,
    'logo-list': logoListSection,
    'logo-marquee': logoMarqueeSection,
    'sticky-cta-bar': stickyCtaBarSection,
    'stats-bar': statsBarSection,
    'feature-grid': featureGridSection,
    'steps': stepsSection,
    'comparison-table': comparisonTableSection,
    'countdown': countdownSection,
    'video': videoEmbedSection,
    'spacer': spacerSection,
    'layout-columns': layoutColumnsSection,
    'embed-code': embedCodeSection,
    'map': mapSection,
    'newsletter-signup': newsletterSignupSection,
    'social-icons': socialIconsSection,
    // Motion engine (themes/creative): the ornament divider. Opt-in, a page
    // that does not place it loads none of its CSS or JavaScript.
    'hero-outline': heroOutlineSection,
    'hero-sunrise': heroSunriseSection,
    'hero-dawn': heroDawnSection,
    'promise-band': promiseBandSection,
    'stage-scenes': stageScenesSection,
    'story-pinned': storyPinnedSection,
    'sticky-steps': stickyStepsSection,
    'motion-path': motionPathSection,
    'marquee-band': marqueeBandSection,
    'ornament-line': ornamentLineSection,
    // Brand sections (themes/creative): opt-in like the divider, each with
    // its own recipes and stylesheet.
    'cover-hero': coverHeroSection,
    'look-spread': lookSpreadSection,
    'object-study': objectStudySection,
    'script-manifesto': scriptManifestoSection,
    'impact-arc': impactArcSection,
    'pattern-band': patternBandSection,
    // Curated product list — works on HOME/LANDING (fetches from API).
    'featured-products': featuredProductsSection,
    'product-slider': productSliderSection,
    'collection-products': collectionProductsSection,
    // Magic sections — read from product context, only useful on PRODUCT_TEMPLATE.
    // `product-page` is the full-fidelity body (matches the standalone design);
    // The separate product blocks below all read the shared product page
    // state. registryB1 also carries the rebuilt split sections that keep
    // their keys (product-gallery, product-details, add-to-cart) and
    // productBlocksB2 carries product-tabs, so older templates keep working.
    'product-page': productPageMagicSection,
    // Slot of per-product page content (M180): draws nothing on the live
    // store, a placeholder in the builder preview of the template.
    'product-content': productContentSlotSection,
    ...registryB1,
    ...productBlocksB2,
    // Standalone pieces of product-tabs (description, specs, FAQ, shipping & returns).
    ...productBlocksB3,
    // Product blocks of the store app `catalog_quote` (each gates itself).
    ...catalogQuoteSections,
    // Latest posts of the store app `blog` (M184, gates itself).
    ...blogSections,
    // Layout containers — hold child sections (parent_id), PRODUCT_TEMPLATE only.
    'layout-row': layoutRowSection,
    'layout-column': layoutColumnSection,
    'layout-grid': layoutGridSection,
    // Listing magic section — reads from the listing context injected by the
    // /products and /collections/[handle] routes. Only useful on
    // CATALOG_TEMPLATE / COLLECTION_TEMPLATE (scoped via schema.pageTypes).
    'product-listing': productListingMagicSection,
    // Chrome sections — restricted to HEADER/FOOTER pages via schema.pageTypes.
    'header-bar': headerBarSection,
    'footer-columns': footerColumnsSection,
    'copyright-bar': copyrightBarSection,
    'announcement-bar': announcementBarSection,
    'mega-menu': megaMenuSection,
    'mobile-bottom-nav': mobileBottomNavSection,
  },
  defaultHomeSections: [
    {
      section_key: 'hero-banner',
      settings: { layout: 'centered', alignment: 'center' },
      content: {
        heading: 'Welcome to our store',
        subheading: 'Discover our latest collection',
        cta_text: 'Shop now',
      },
    },
    {
      section_key: 'featured-products',
      settings: { filter: 'newest', limit: 4, columns: 4 },
      content: { heading: 'New arrivals' },
    },
    {
      section_key: 'trust-badges',
      settings: { layout: 'cards' },
      content: {
        items: [
          { icon: 'shield', label: 'Secure payment' },
          { icon: 'refresh', label: 'Easy returns' },
          { icon: 'shield', label: 'Secure payment' },
        ],
      },
    },
  ],
};
