// M185 (plans/blog/M185-BLOG-TEMPLATES-DESIGN.md 4.1, 4.2): default settings
// of the two blog template magic sections. Also the seed of the API ensure
// endpoints and the dashboard mirror; parity tests in the API and the
// dashboard evaluate this file as plain JavaScript, so it keeps NO imports and
// NO type annotations: only `export const X = { ... };`.

export const BLOG_LISTING_DEFAULT_SETTINGS = {
  header_style: 'band',
  header_align: 'start',
  show_description: true,
  show_chips: true,
  show_breadcrumb: true,
  featured_style: 'hero',
  card_style: 'grid',
  columns: 3,
  columns_tablet: 2,
  columns_mobile: 1,
  image_aspect: 'landscape',
  show_image: true,
  show_category: true,
  show_excerpt: true,
  show_date: true,
  show_reading_time: true,
  sidebar: 'end',
  extra_sections: 'first_page',
};

export const BLOG_ARTICLE_DEFAULT_SETTINGS = {
  header_layout: 'classic',
  cover_width: 'wide',
  content_width: 'medium',
  font_size: 'md',
  show_progress: true,
  toc: 'inline',
  show_breadcrumb: true,
  show_excerpt: true,
  show_author: true,
  show_date: true,
  show_reading_time: true,
  show_tags: true,
  show_share: true,
  show_prev_next: true,
  show_related_products: true,
  show_related_posts: true,
  sidebar: 'end',
  show_author_box: true,
};
