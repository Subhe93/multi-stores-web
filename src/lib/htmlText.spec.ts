import { describe, expect, it } from 'vitest';
import { collapseWhitespace, stripHtmlToText } from './htmlText';

// M166 B: one tag strip for every SEO text (meta, JSON-LD).
describe('stripHtmlToText', () => {
  it('keeps block boundaries as spaces and decodes entities', () => {
    expect(stripHtmlToText('<p>NameZ är en webbutik</p><p>med presenter</p>')).toBe('NameZ är en webbutik med presenter');
    expect(stripHtmlToText('Kaffe &amp; te&nbsp;&#8211; &lt;3')).toBe('Kaffe & te – <3');
    expect(stripHtmlToText('<p>&nbsp;</p>')).toBe('');
    expect(stripHtmlToText(null)).toBe('');
  });

  // M176: media in descriptions.
  it('drops figcaption text and treats a figure as a break', () => {
    expect(
      stripHtmlToText(
        '<p>Before</p><figure class="rte-figure rte-align-center"><img class="rte-img" src="/uploads/content/a.webp" alt="Alt text"><figcaption>Caption <em>here</em></figcaption></figure><p>After</p>',
      ),
    ).toBe('Before After');
    expect(stripHtmlToText('one<figure><img src="/x.webp"></figure>two')).toBe('one two');
    expect(stripHtmlToText('<FIGCAPTION>a</FIGCAPTION>b<figcaption>c</figcaption >d')).toBe('b d');
  });

  it('a video or an embed adds no text', () => {
    expect(
      stripHtmlToText(
        '<p>Text</p><video class="rte-video" src="/uploads/products/a.mp4" controls></video><iframe src="https://www.youtube-nocookie.com/embed/abcdefghijk" title="Clip"></iframe>',
      ),
    ).toBe('Text');
  });
});

describe('collapseWhitespace', () => {
  it('collapses CR/LF and runs of spaces, never clips', () => {
    const long = 'a '.repeat(200).trim();
    expect(collapseWhitespace('Personligt\r\n3D  namnhalsband\n')).toBe('Personligt 3D namnhalsband');
    expect(collapseWhitespace(long)).toBe(long);
    expect(collapseWhitespace(undefined)).toBe('');
  });
});
