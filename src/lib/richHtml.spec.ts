import { describe, expect, it } from 'vitest';
import { normalizeEmbedUrl } from '@multi-stores/core/rich-content';
import { renderRichHtml, stripIframes } from './richHtml';

// M176: storefront pass over stored rich text. Fixtures are synthetic; the
// "imported" ones follow the importer's allowlist (no class, no style,
// WordPress display width / height, relative /uploads/imports src).

const API = 'https://api.example.test';
const run = (html: string) => renderRichHtml(html, { apiOrigin: API });
const YT = 'https://www.youtube-nocookie.com/embed/abcdefghijk';
const VIMEO = 'https://player.vimeo.com/video/123456789?h=abcdef1234&amp;dnt=1';
const POSTER = '/uploads/video-posters/0f8fad5b-d9cb-469f-a165-70867728950e.webp';
const iframe = (src: string, extra = '') =>
  `<iframe src="${src}" width="560" height="315" title="Clip" loading="lazy" allowfullscreen${extra}></iframe>`;

/** Start and end tags balance (void elements aside). */
function balanced(html: string): boolean {
  const VOID = new Set(['img', 'br', 'hr', 'source', 'input', 'meta', 'link', 'col', 'wbr']);
  const stack: string[] = [];
  for (const m of html.matchAll(/<(\/?)([a-zA-Z][^\s/>]*)(?:"[^"]*"|'[^']*'|[^>"'])*>/g)) {
    const name = m[2].toLowerCase();
    if (VOID.has(name)) continue;
    if (m[1]) {
      if (stack.pop() !== name) return false;
    } else stack.push(name);
  }
  return stack.length === 0;
}

describe('renderRichHtml: images', () => {
  it('editor image: /uploads src on the API origin, classes and size attributes kept', () => {
    const out = run(
      '<img class="rte-img rte-align-center rte-size-50" src="/uploads/content/a.webp" alt="A" width="1200" height="800" loading="lazy" decoding="async">',
    );
    expect(out.html).toBe(
      `<img class="rte-img rte-align-center rte-size-50" src="${API}/uploads/content/a.webp" alt="A" width="1200" height="800" loading="lazy" decoding="async">`,
    );
    expect(out.embeds).toEqual([]);
  });

  it('imported image (no class): made absolute, lazy attributes added, no size class invented', () => {
    const out = run('<p>x<img src="/uploads/imports/x.webp" alt="" width="150" height="150">x<br>x <span>x</span></p>');
    expect(out.html).toBe(
      `<p>x<img src="${API}/uploads/imports/x.webp" alt="" width="150" height="150" loading="lazy" decoding="async">x<br>x <span>x</span></p>`,
    );
    expect(out.html).not.toContain('rte-size');
  });

  it('keeps an existing loading / decoding value', () => {
    const out = run('<img src="/uploads/content/a.webp" loading="eager" decoding="sync">');
    expect(out.html).toBe(`<img src="${API}/uploads/content/a.webp" loading="eager" decoding="sync">`);
  });

  it('captioned image', () => {
    const out = run(
      '<figure class="rte-figure rte-align-end rte-size-75"><img class="rte-img" src="/uploads/content/a.webp" alt="A" width="800" height="600" loading="lazy" decoding="async"><figcaption>Caption</figcaption></figure>',
    );
    expect(out.html).toBe(
      `<figure class="rte-figure rte-align-end rte-size-75"><img class="rte-img" src="${API}/uploads/content/a.webp" alt="A" width="800" height="600" loading="lazy" decoding="async"><figcaption>Caption</figcaption></figure>`,
    );
  });

  it('linked image: an /uploads href is made absolute too, other links untouched', () => {
    const out = run(
      '<a href="/uploads/content/big.webp"><img class="rte-img" src="/uploads/content/a.webp" alt=""></a><a href="https://shop.example.test/page?a=1&amp;b=2" target="_blank" rel="noopener">x</a><a href="/collections/all">y</a>',
    );
    expect(out.html).toContain(`<a href="${API}/uploads/content/big.webp">`);
    expect(out.html).toContain(`src="${API}/uploads/content/a.webp"`);
    expect(out.html).toContain('<a href="https://shop.example.test/page?a=1&amp;b=2" target="_blank" rel="noopener">x</a>');
    expect(out.html).toContain('<a href="/collections/all">y</a>');
  });

  it('upgrades an http image to https; https, data and the API origin stay', () => {
    expect(run('<img src="http://cdn.example.test/a.jpg" alt="">').html).toContain('src="https://cdn.example.test/a.jpg"');
    expect(run('<img src="HTTP://cdn.example.test/a.jpg">').html).toContain('src="https://cdn.example.test/a.jpg"');
    expect(run('<img src="https://cdn.example.test/a.jpg">').html).toContain('src="https://cdn.example.test/a.jpg"');
    expect(run('<img src="data:image/png;base64,AAAA">').html).toContain('src="data:image/png;base64,AAAA"');
    const local = renderRichHtml('<img src="http://localhost:3001/uploads/content/a.webp"><img src="/uploads/content/b.webp">', {
      apiOrigin: 'http://localhost:3001/',
    });
    expect(local.html).toContain('src="http://localhost:3001/uploads/content/a.webp"');
    expect(local.html).toContain('src="http://localhost:3001/uploads/content/b.webp"');
  });

  it('does not rewrite a path that is not a clean /uploads path', () => {
    expect(run('<img src="/uploads/../secret.png">').html).toContain('src="/uploads/../secret.png"');
    expect(run('<img src="/other/a.png">').html).toContain('src="/other/a.png"');
  });

  it('single-quoted and unquoted attributes are read and re-quoted safely', () => {
    const out = run(`<img src='/uploads/content/a.webp' alt='say "hi"' width=300>`);
    expect(out.html).toBe(
      `<img src="${API}/uploads/content/a.webp" alt="say &quot;hi&quot;" width="300" loading="lazy" decoding="async">`,
    );
  });

  it('imported shapes: linked image, table cell image, headings and lists pass through', () => {
    const one =
      '<h2>x</h2><p>x <strong>x</strong> <a href="https://host.example.test/x">x</a></p><p><a href="https://host.example.test/x.jpg"><img src="/uploads/imports/x.webp" alt="x" width="300" height="225"></a></p><ul><li>x</li><li>x</li></ul>';
    const two =
      '<div><h4>x</h4><table><thead><tr><th>x</th><th>x</th></tr></thead><tbody><tr><td>x</td><td><img src="/uploads/imports/x.webp" alt="x" width="64" height="64"></td></tr></tbody></table></div><hr><h5>x</h5><blockquote><p>x</p></blockquote>';
    for (const html of [one, two]) {
      const out = run(html);
      expect(out.html).toBe(
        html.replace(/src="(\/uploads\/[^"]+)"([^>]*)>/g, `src="${API}$1"$2 loading="lazy" decoding="async">`),
      );
      expect(balanced(out.html)).toBe(true);
    }
  });

  it('plain text HTML is returned byte for byte', () => {
    const html = '<p>Long <strong>text</strong> &amp; more</p><ul><li>a</li></ul>';
    expect(run(html)).toEqual({ html, embeds: [] });
    expect(run('')).toEqual({ html: '', embeds: [] });
    expect(renderRichHtml(null, { apiOrigin: API })).toEqual({ html: '', embeds: [] });
    expect(renderRichHtml(undefined, { apiOrigin: API })).toEqual({ html: '', embeds: [] });
  });
});

describe('renderRichHtml: uploaded video', () => {
  it('stays a native element with controls, preload=metadata, playsinline and resolved URLs', () => {
    const out = run(
      '<video class="rte-video" src="/uploads/products/v.mp4" controls preload="metadata" playsinline poster="/uploads/video-posters/p.webp" width="1280" height="720"></video>',
    );
    expect(out.html).toBe(
      `<video class="rte-video" src="${API}/uploads/products/v.mp4" controls preload="metadata" playsinline poster="${API}/uploads/video-posters/p.webp" width="1280" height="720"></video>`,
    );
    expect(out.embeds).toEqual([]);
  });

  it('never autoplay, loop or muted; missing playback attributes are added', () => {
    const out = run('<video src="/uploads/products/v.mp4" autoplay loop muted preload="auto"></video>');
    expect(out.html).toBe(`<video src="${API}/uploads/products/v.mp4" preload="metadata" controls playsinline></video>`);
  });

  it('resolves own <source> children and drops a foreign src', () => {
    const out = run('<video controls><source src="/uploads/products/v.mp4" type="video/mp4"><source src="http://cdn.example.test/v.webm"></video>');
    expect(out.html).toContain(`<source src="${API}/uploads/products/v.mp4" type="video/mp4">`);
    expect(out.html).not.toContain('cdn.example.test');
  });

  it('never keeps a video src or poster outside our own storage', () => {
    const out = run('<video src="https://evil.example/t.mp4" poster="https://evil.example/p.png" controls></video>');
    expect(out.html).toBe('<video controls preload="metadata" playsinline></video>');
    expect(run('<video src="/uploads/../x.mp4" poster="/uploads/video-posters/p.webp"></video>').html).toBe(
      `<video poster="${API}/uploads/video-posters/p.webp" controls preload="metadata" playsinline></video>`,
    );
    // An absolute URL on the API origin is our own storage too.
    expect(run(`<video src="${API}/uploads/content/v.mp4"></video>`).html).toBe(
      `<video src="${API}/uploads/content/v.mp4" controls preload="metadata" playsinline></video>`,
    );
  });
});

describe('renderRichHtml: embeds', () => {
  it('YouTube iframe becomes an inert placeholder; no iframe is left', () => {
    const out = run(`<p>before</p>${iframe(YT)}<p>after</p>`);
    expect(out.html).toBe(
      '<p>before</p><span class="rte-embed not-prose" data-rte-embed="0" data-rte-kind="youtube"><a class="rte-embed-link" href="https://www.youtube.com/watch?v=abcdefghijk" target="_blank" rel="noopener noreferrer">Clip</a></span><p>after</p>',
    );
    expect(out.html).not.toMatch(/<iframe/i);
    expect(out.html).not.toContain('youtube-nocookie.com');
    expect(out.embeds).toEqual([
      {
        index: 0,
        kind: 'youtube',
        id: 'abcdefghijk',
        embedUrl: YT,
        watchUrl: 'https://www.youtube.com/watch?v=abcdefghijk',
        poster: null,
        title: 'Clip',
      },
    ]);
  });

  it('Vimeo: the privacy hash survives (review R4) and the poster is an <img> on the API origin', () => {
    const out = run(iframe(VIMEO, ` data-poster="${POSTER}"`));
    expect(out.embeds[0]).toMatchObject({
      kind: 'vimeo',
      id: '123456789',
      hash: 'abcdef1234',
      embedUrl: 'https://player.vimeo.com/video/123456789?h=abcdef1234&dnt=1',
      watchUrl: 'https://vimeo.com/123456789/abcdef1234',
      poster: `${API}${POSTER}`,
    });
    // Round trip with the shared module: the stored src is canonical.
    expect(normalizeEmbedUrl(out.embeds[0].embedUrl)).toBe(out.embeds[0].embedUrl);
    expect(out.html).toContain(`<img class="rte-embed-poster" src="${API}${POSTER}" alt="" loading="lazy" decoding="async">`);
    expect(out.html).not.toContain('style=');
  });

  it('a poster outside the strict pattern is ignored', () => {
    for (const bad of [
      '/uploads/../x.webp',
      '/uploads/video-posters/x.webp',
      'https://evil.example.test/p.webp',
      '/uploads/video-posters/0f8fad5b-d9cb-469f-a165-70867728950e.webp);background:url(x',
    ]) {
      const out = run(iframe(YT, ` data-poster="${bad}"`));
      expect(out.embeds[0].poster).toBeNull();
      expect(out.html).not.toContain('rte-embed-poster');
    }
  });

  it('nested in p / figure / td / li: same position, balanced markup, the string is not split', () => {
    const cases: Array<[string, string]> = [
      [`<p>a ${iframe(YT)} b</p>`, '<p>a <span'],
      [`<figure class="rte-figure">${iframe(YT)}<figcaption>c</figcaption></figure>`, '<figure class="rte-figure"><span'],
      [`<table><tbody><tr><td>${iframe(YT)}</td><td>x</td></tr></tbody></table>`, '<td><span'],
      [`<ul><li>one</li><li>${iframe(YT)}</li></ul>`, '<li><span'],
      [`<div><div>${iframe(YT)}</div></div>`, '<div><div><span'],
    ];
    for (const [html, lead] of cases) {
      const out = run(html);
      expect(out.html).toContain(lead);
      expect(out.html).not.toMatch(/<iframe/i);
      expect(balanced(out.html)).toBe(true);
      expect(out.embeds).toHaveLength(1);
      // Everything around the iframe is unchanged.
      const [head, tail] = html.split(iframe(YT));
      expect(out.html.startsWith(head)).toBe(true);
      expect(out.html.endsWith(tail)).toBe(true);
    }
  });

  it('several embeds are numbered in document order', () => {
    const out = run(`${iframe(YT)}<p>x</p>${iframe(VIMEO)}`);
    expect(out.embeds.map((e) => [e.index, e.kind])).toEqual([
      [0, 'youtube'],
      [1, 'vimeo'],
    ]);
    expect(out.html).toContain('data-rte-embed="0"');
    expect(out.html).toContain('data-rte-embed="1"');
  });

  it('an iframe the shared parser cannot parse is removed, with its content', () => {
    for (const bad of [
      '<iframe src="https://evil.example.test/embed/abcdefghijk"></iframe>',
      '<iframe src="https://www.youtube.com/embed/videoseries?list=PL123"></iframe>',
      '<iframe src="javascript:alert(1)"></iframe>',
      '<iframe></iframe>',
      '<iframe srcdoc="&lt;script&gt;1&lt;/script&gt;">fallback <b>text</b></iframe>',
      '<IFRAME SRC="https://maps.example.test/x"></IFRAME>',
    ]) {
      const out = run(`<p>a</p>${bad}<p>b</p>`);
      expect(out.html).toBe('<p>a</p><p>b</p>');
      expect(out.embeds).toEqual([]);
    }
  });

  it('a legacy youtube.com embed URL is accepted and normalised to the no-cookie host', () => {
    const out = run('<iframe src="https://www.youtube.com/embed/abcdefghijk?start=30"></iframe>');
    expect(out.embeds[0].embedUrl).toBe(YT);
    expect(out.html).toContain('>YouTube</a>');
  });

  it('title text is escaped; align / size classes move to the placeholder', () => {
    const out = run(
      '<iframe class="rte-align-center rte-size-75 other" src="https://www.youtube-nocookie.com/embed/abcdefghijk" title="A &amp; B &lt;i&gt; &quot;q&quot;"></iframe>',
    );
    expect(out.embeds[0].title).toBe('A & B <i> "q"');
    expect(out.html).toContain('>A &amp; B &lt;i&gt; &quot;q&quot;</a>');
    expect(out.html).toContain('class="rte-embed not-prose rte-align-center rte-size-75"');
  });

  it('inside a link: no nested <a> in the placeholder', () => {
    const out = run(`<a href="https://shop.example.test/x">${iframe(YT)}</a><p>${iframe(YT)}</p>`);
    expect(out.html).toContain('<a href="https://shop.example.test/x"><span class="rte-embed not-prose" data-rte-embed="0" data-rte-kind="youtube"></span></a>');
    expect(out.html).toContain('data-rte-embed="1" data-rte-kind="youtube"><a class="rte-embed-link"');
    expect(balanced(out.html)).toBe(true);
  });

  it('stray end tag, missing end tag and comments never leave an iframe', () => {
    expect(run('<p>a</p></iframe><p>b</p>').html).toBe('<p>a</p><p>b</p>');
    const open = run(`<p>a</p><iframe src="${YT}"><p>b</p>`);
    expect(open.html).not.toMatch(/<iframe/i);
    expect(open.html).toContain('<p>b</p>');
    expect(run(`<p>a</p><!-- ${iframe(YT)} --><p>b</p>`).html).toBe('<p>a</p><p>b</p>');
  });
});

describe('renderRichHtml: fallback', () => {
  it('markup the scanner cannot read falls back to "strip every iframe", never the raw HTML', () => {
    // Unbalanced quote: the tag is not readable as a tag.
    const broken = `<p>a</p><iframe src="${YT} title='x></iframe><p>b</p>${iframe(YT)}<img src="/uploads/content/a.webp">`;
    const out = run(broken);
    expect(out.html).not.toMatch(/<\/?iframe/i);
    expect(out.embeds).toEqual([]);
    expect(out.html).toContain('<p>a</p>');
    expect(out.html).toContain('<p>b</p>');
  });

  it('stripIframes removes pairs, lone tags, nested tricks and an unclosed tail', () => {
    expect(stripIframes(`<p>a</p>${iframe(YT)}<p>b</p>`)).toBe('<p>a</p><p>b</p>');
    expect(stripIframes('<p>a</p><iframe src="x"><p>b</p>')).toBe('<p>a</p><p>b</p>');
    expect(stripIframes('a</iframe>b')).toBe('ab');
    expect(stripIframes('<ifr<iframe></iframe>ame src="https://evil.example.test">x')).toBe('x');
    expect(stripIframes('a<iframe src="x')).toBe('a');
    expect(stripIframes('<IFRAME\nsrc="x"></IFRAME >b')).toBe('b');
    expect(stripIframes(null)).toBe('');
    // A different element whose name only starts the same way is not touched.
    expect(stripIframes('<iframes>x</iframes>')).toBe('<iframes>x</iframes>');
  });
});

describe('renderRichHtml: server and client agree', () => {
  it('is deterministic and idempotent for every contract shape', () => {
    const html = [
      '<h2>x</h2><p>x <a href="/uploads/content/doc.webp">x</a></p>',
      '<img class="rte-img rte-align-start rte-size-25" src="/uploads/content/a.webp" alt="" width="10" height="10" loading="lazy" decoding="async">',
      '<figure class="rte-figure rte-size-100"><img class="rte-img" src="/uploads/content/b.webp" alt=""><figcaption>c</figcaption></figure>',
      `<p>${iframe(YT, ` data-poster="${POSTER}"`)}</p>`,
      iframe(VIMEO),
      '<video class="rte-video" src="/uploads/products/v.mp4" controls preload="metadata" playsinline poster="/uploads/video-posters/p.webp" width="1280" height="720"></video>',
      '<img src="http://cdn.example.test/a.jpg">',
    ].join('');
    const server = run(html);
    const client = run(html);
    expect(client).toEqual(server);
    expect(balanced(server.html)).toBe(true);
    // A second pass over the output changes nothing (no double origin).
    expect(run(server.html).html).toBe(server.html);
    expect(server.html).not.toContain(`${API}${API}`);
  });
});
