import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The request basket page and its form (store app `catalog_quote`, plans/
// namez-business/PHASE6-DESIGN.md, sections 3 and 6.1): server prices, the
// friendly validation, what the submit sends, and what happens with every
// answer of the API.

const api = vi.hoisted(() => ({ preview: vi.fn(), submit: vi.fn(), push: vi.fn(), captchaOn: false }));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: api.push }) }));
vi.mock('@/hooks/useMarket', () => ({ useMarket: () => null }));
vi.mock('@/components/auth/CustomerCaptcha', () => ({
  get CUSTOMER_CAPTCHA_ON() {
    return api.captchaOn;
  },
  CustomerCaptcha: ({ onToken, resetSignal }: { onToken: (t: string | null) => void; resetSignal?: number }) =>
    api.captchaOn ? (
      <button type="button" data-testid="captcha" data-reset={resetSignal} onClick={() => onToken('captcha-token')}>
        solve
      </button>
    ) : null,
}));
vi.mock('@/lib/quoteRequest/api', async (original) => ({
  ...(await original<typeof import('@/lib/quoteRequest/api')>()),
  previewQuote: (...args: unknown[]) => api.preview(...args),
  submitQuote: (...args: unknown[]) => api.submit(...args),
}));

import { RequestBasketPage } from './RequestBasketPage';
import { QuoteApiError } from '@/lib/quoteRequest/api';
import { quoteBasket, resetQuoteBasketsForTest } from '@/lib/quoteRequest/basketStore';
import { loadQuoteLabels } from '@/lib/quoteRequest/labels';
import { CATALOG_QUOTE_DEFAULTS, normalizeCatalogQuoteSettings, type CatalogQuoteSettings } from '@/lib/quoteRequest/settings';

const STORE_ID = '7a1d3c4e-0000-4000-8000-00000000aaaa';
const TSHIRT = '3f0c1c1e-0b7e-4a57-9a53-000000000001';
const HOODIE = '3f0c1c1e-0b7e-4a57-9a53-000000000002';
const V = (n: number) => `3f0c1c1e-0b7e-4a57-9a53-${String(n).padStart(12, '0')}`;
const CATALOG: Record<string, { product: string; title: string; size: string; price: number; slug?: string; image?: string }> = {
  [V(11)]: { product: TSHIRT, title: 'T-shirt Classic', size: 'S', price: 89, slug: 'tshirt-classic', image: 'https://cdn.example/tshirt.jpg' },
  [V(12)]: { product: TSHIRT, title: 'T-shirt Classic', size: 'M', price: 89, slug: 'tshirt-classic' },
  [V(21)]: { product: HOODIE, title: 'Hoodie Premium', size: 'L', price: 349 },
};
const labels = loadQuoteLabels('sv');

function previewOf(lines: { variant_id: string; quantity: number }[], gone: string[] = []) {
  const ok = lines.filter((l) => CATALOG[l.variant_id] && !gone.includes(l.variant_id));
  return {
    currency: 'SEK',
    lines: ok.map((l) => {
      const item = CATALOG[l.variant_id];
      return {
        variant_id: l.variant_id,
        product_id: item.product,
        quantity: l.quantity,
        title: item.title,
        product_slug: item.slug ?? null,
        supplier_ref: `REF-${item.size}`,
        model_ref: null,
        colour: 'Svart',
        size: item.size,
        options: [],
        image_url: item.image ?? null,
        list_unit_price: item.price,
        unit_price: item.price,
        tier_pct: 0,
        tier_label: null,
        line_total: item.price * l.quantity,
      };
    }),
    unavailable: lines.filter((l) => !ok.includes(l)).map((l) => l.variant_id),
    total_pieces: ok.reduce((n, l) => n + l.quantity, 0),
    estimated_total: ok.reduce((n, l) => n + l.quantity * CATALOG[l.variant_id].price, 0),
  };
}

function renderPage(settings: CatalogQuoteSettings = CATALOG_QUOTE_DEFAULTS, linkPrefix = '') {
  return render(
    <RequestBasketPage
      storeId={STORE_ID}
      storeSlug="demo"
      locale="sv"
      settings={settings}
      labels={{ basket: labels.basket, form: labels.form, errors: labels.errors }}
      linkPrefix={linkPrefix}
      vatNote="exkl. moms"
    />,
  );
}

function fillRequired() {
  fireEvent.change(screen.getByLabelText(/^Namn/), { target: { value: 'Anna Berg' } });
  fireEvent.change(screen.getByLabelText(/^Företag/), { target: { value: 'Berg Bygg AB' } });
  fireEvent.change(screen.getByLabelText(/^E-post/), { target: { value: 'anna@berg.example' } });
}
const send = () => fireEvent.click(screen.getByRole('button', { name: 'Skicka förfrågan' }));
const lastBody = () => api.submit.mock.calls[api.submit.mock.calls.length - 1][1] as Record<string, unknown>;

beforeEach(() => {
  window.localStorage.clear();
  resetQuoteBasketsForTest();
  api.captchaOn = false;
  api.push.mockReset();
  api.preview.mockReset();
  api.preview.mockImplementation(async (_slug: string, body: { lines: { variant_id: string; quantity: number }[] }) => previewOf(body.lines));
  api.submit.mockReset();
  api.submit.mockResolvedValue({ ok: true, number: 'OF-2026-0007', currency: 'SEK', total_pieces: 1, estimated_total: 1 });
  quoteBasket.add(STORE_ID, { variant_id: V(11), product_id: TSHIRT, quantity: 10 });
  quoteBasket.add(STORE_ID, { variant_id: V(21), product_id: HOODIE, quantity: 4 });
  quoteBasket.add(STORE_ID, { variant_id: V(12), product_id: TSHIRT, quantity: 5 });
});

describe('the lines', () => {
  it('an empty basket: a message and a link to the products, no form, no request', async () => {
    quoteBasket.clear(STORE_ID);
    renderPage(CATALOG_QUOTE_DEFAULTS, '/sv');
    expect(screen.getByRole('heading', { level: 1, name: 'Offertförfrågan' })).toBeInTheDocument();
    expect(screen.getByText('Din förfrågan är tom.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Se produkter' })).toHaveAttribute('href', '/sv/products');
    expect(screen.queryByRole('button', { name: 'Skicka förfrågan' })).toBeNull();
    await new Promise((r) => setTimeout(r, 450));
    expect(api.preview).not.toHaveBeenCalled();
  });

  it('groups the lines by model with the names and prices of the server', async () => {
    renderPage();
    const tshirt = (await screen.findByRole('heading', { level: 2, name: 'T-shirt Classic' })).closest('[data-quote-group]') as HTMLElement;
    const hoodie = screen.getByRole('heading', { level: 2, name: 'Hoodie Premium' }).closest('[data-quote-group]') as HTMLElement;
    expect(within(tshirt).getAllByRole('listitem')).toHaveLength(2);
    expect(within(hoodie).getAllByRole('listitem')).toHaveLength(1);
    expect(within(tshirt).getByText('Art.nr REF-S')).toBeInTheDocument();
    expect(within(tshirt).getByLabelText('Antal av T-shirt Classic – Svart / S')).toHaveValue(10);
    const totals = document.querySelector('[data-quote-totals]') as HTMLElement;
    expect(totals).toHaveTextContent('Antal totalt19');
    expect(totals).toHaveTextContent('Beräknad summa (exkl. moms)');
    // 15 x 89 + 4 x 349 = 2731
    expect(totals.textContent?.replace(/\s/g, '')).toContain('2731');
    expect(screen.getByText('Priserna är uppskattningar tills du får vår offert.')).toBeInTheDocument();
  });

  it('asks the server with ids and quantities only', async () => {
    renderPage();
    await screen.findByRole('heading', { level: 2, name: 'Hoodie Premium' });
    expect(api.preview).toHaveBeenCalledTimes(1);
    expect(api.preview.mock.calls[0][0]).toBe('demo');
    expect(api.preview.mock.calls[0][1]).toEqual({
      lines: [
        { variant_id: V(11), quantity: 10 },
        { variant_id: V(21), quantity: 4 },
        { variant_id: V(12), quantity: 5 },
      ],
      locale: 'sv',
    });
  });

  it('a changed quantity is stored and priced again by the server', async () => {
    renderPage();
    const field = await screen.findByLabelText('Antal av Hoodie Premium – Svart / L');
    fireEvent.change(field, { target: { value: '20' } });
    expect(quoteBasket.getSnapshot(STORE_ID).lines.find((l) => l.variant_id === V(21))?.quantity).toBe(20);
    await waitFor(() => expect(api.preview).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(document.querySelector('[data-quote-totals]')).toHaveTextContent('Antal totalt35'));
  });

  it('removes a line', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Ta bort Hoodie Premium – Svart / L' }));
    expect(quoteBasket.getSnapshot(STORE_ID).lines.map((l) => l.variant_id)).toEqual([V(11), V(12)]);
    expect(screen.queryByRole('heading', { level: 2, name: 'Hoodie Premium' })).toBeNull();
  });

  it('lines the server no longer offers: a notice, one button removes them, and the submit is held back', async () => {
    api.preview.mockImplementation(async (_s: string, body: { lines: { variant_id: string; quantity: number }[] }) => previewOf(body.lines, [V(21)]));
    renderPage();
    const notice = (await screen.findByText('Några artiklar finns inte längre')).closest('[data-quote-unavailable]') as HTMLElement;
    fillRequired();
    send();
    expect(await screen.findByText('Några artiklar finns inte längre. Ta bort dem och skicka igen.')).toBeInTheDocument();
    expect(api.submit).not.toHaveBeenCalled();
    fireEvent.click(within(notice).getByRole('button', { name: 'Ta bort artiklar som inte finns' }));
    expect(quoteBasket.getSnapshot(STORE_ID).lines.map((l) => l.variant_id)).toEqual([V(11), V(12)]);
    await waitFor(() => expect(document.querySelector('[data-quote-unavailable]')).toBeNull());
  });

  it('each model shows its thumbnail and links to its product page', async () => {
    renderPage(CATALOG_QUOTE_DEFAULTS, '/sv');
    const tshirt = (await screen.findByRole('heading', { level: 2, name: 'T-shirt Classic' })).closest('[data-quote-group]') as HTMLElement;
    expect(within(tshirt).getByRole('link', { name: 'T-shirt Classic' })).toHaveAttribute('href', '/sv/products/tshirt-classic');
    expect(tshirt.querySelector('img[data-quote-thumb]')).toHaveAttribute('src', 'https://cdn.example/tshirt.jpg');
    // No slug and no image: a plain title, no broken image.
    const hoodie = screen.getByRole('heading', { level: 2, name: 'Hoodie Premium' }).closest('[data-quote-group]') as HTMLElement;
    expect(within(hoodie).queryByRole('link')).toBeNull();
    expect(hoodie.querySelector('img')).toBeNull();
  });

  it('colours come from the theme tokens, not fixed greys', async () => {
    renderPage();
    await screen.findByRole('heading', { level: 2, name: 'Hoodie Premium' });
    const root = document.querySelector('[data-quote-basket]') as HTMLElement;
    expect(root.style.getPropertyValue('--qb-ink')).toContain('--theme-colors-text');
    expect(root.style.getPropertyValue('--qb-line')).toContain('--theme-colors-border');
    // The page's own parts (the contact form is its own component).
    for (const part of [root.querySelector('header'), screen.getByRole('region', { name: 'Artiklar' }), root.querySelector('[data-quote-how]')]) {
      expect(part?.outerHTML).not.toMatch(/\b(text|bg|border|divide|ring)-gray-/);
    }
  });

  it('explains the steps of a quote request', async () => {
    renderPage();
    const box = (await screen.findByRole('heading', { level: 2, name: 'Så går det till' })).closest('[data-quote-how]') as HTMLElement;
    expect(within(box).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      `1${labels.basket.howStep1}`,
      `2${labels.basket.howStep2}`,
      `3${labels.basket.howStep3}`,
    ]);
  });

  it('a failed first price read still lists the lines with quantity and remove', async () => {
    api.preview.mockRejectedValue(new Error('offline'));
    renderPage();
    await screen.findByText('Priserna kunde inte hämtas.');
    const box = document.querySelector('[data-quote-unpriced]') as HTMLElement;
    expect(within(box).getAllByRole('listitem')).toHaveLength(3);
    expect(within(box).getByLabelText('Antal av Artikel 2')).toHaveValue(4);
    fireEvent.click(within(box).getByRole('button', { name: 'Ta bort Artikel 2' }));
    expect(quoteBasket.getSnapshot(STORE_ID).lines.map((l) => l.variant_id)).toEqual([V(11), V(12)]);
    expect(document.querySelector('[data-quote-totals]')).toHaveTextContent('Antal totalt15');
    // The submit is not held back by a failed preview: the server prices it.
    expect(screen.getByRole('button', { name: 'Skicka förfrågan' })).not.toBeDisabled();
  });

  it('a failed price read keeps the page usable and offers a retry', async () => {
    api.preview.mockRejectedValueOnce(new Error('offline'));
    renderPage();
    const alert = await screen.findByText('Priserna kunde inte hämtas.');
    fireEvent.click(within(alert.parentElement as HTMLElement).getByRole('button', { name: 'Försök igen' }));
    expect(await screen.findByRole('heading', { level: 2, name: 'Hoodie Premium' })).toBeInTheDocument();
  });
});

describe('the form', () => {
  it('a request the server calls too large says so in the page language and offers no pointless retry', async () => {
    api.preview.mockRejectedValue(new QuoteApiError(422, { code: 'QUOTE_LIMIT_EXCEEDED', message: 'RAW', limit: 'amount' }));
    renderPage();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(labels.errors.limit);
    expect(alert).not.toHaveTextContent('RAW');
    expect(alert).not.toHaveTextContent(labels.basket.previewError);
    expect(within(alert).queryByRole('button')).toBeNull();
  });

  it('every field has a label; optional ones say so; the settings shape it', () => {
    const { unmount } = renderPage();
    for (const name of [/^Namn/, /^Företag/, /^Organisationsnummer/, /^E-post/, /^Telefon/, /^Önskat leveransdatum/, /^Tryck eller brodyr/, /^Meddelande/]) {
      expect(screen.getByLabelText(name)).toBeInTheDocument();
    }
    expect(screen.getByLabelText(/^Namn/)).toBeRequired();
    expect(screen.getByLabelText(/^Organisationsnummer/)).not.toBeRequired();
    expect(screen.getByText('Vi säljer endast till företag och organisationer.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'integritetspolicy' })).toHaveAttribute('href', '/legal/privacy');
    expect(document.querySelector('form[data-quote-form]')).toHaveAttribute('data-clarity-mask', 'True');
    expect(within(screen.getByLabelText(/^Tryck eller brodyr/)).getAllByRole('option').map((o) => o.getAttribute('value'))).toEqual(['', 'NONE', 'PRINT', 'EMBROIDERY', 'UNSURE']);
    unmount();

    renderPage(normalizeCatalogQuoteSettings({ org_number_required: true, form: { phone: 'hidden', needed_by: false, print_choice: false }, privacy_path: '/integritet' }), '/sv');
    expect(screen.getByLabelText(/^Organisationsnummer/)).toBeRequired();
    expect(screen.queryByLabelText(/^Telefon/)).toBeNull();
    expect(screen.queryByLabelText(/^Önskat leveransdatum/)).toBeNull();
    expect(screen.queryByLabelText(/^Tryck eller brodyr/)).toBeNull();
    expect(screen.getByRole('link', { name: 'integritetspolicy' })).toHaveAttribute('href', '/sv/integritet');
  });

  it('an incomplete form: a message under each field, the first one focused, nothing sent', async () => {
    renderPage();
    fireEvent.change(screen.getByLabelText(/^E-post/), { target: { value: 'anna@' } });
    fireEvent.change(screen.getByLabelText(/^Organisationsnummer/), { target: { value: '556012-5791' } });
    send();
    const name = screen.getByLabelText(/^Namn/);
    expect(name).toHaveFocus();
    expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(document.getElementById(name.getAttribute('aria-describedby')!.split(' ')[0])).toHaveTextContent('Fältet är obligatoriskt.');
    const email = screen.getByLabelText(/^E-post/);
    expect(document.getElementById(email.getAttribute('aria-describedby')!)).toHaveTextContent('Ange en giltig e-postadress.');
    const org = screen.getByLabelText(/^Organisationsnummer/);
    expect(document.getElementById(org.getAttribute('aria-describedby')!.split(' ')[0])).toHaveTextContent('Organisationsnumret stämmer inte. Kontrollera siffrorna.');
    expect(screen.getAllByRole('alert')).toHaveLength(4);
    expect(api.submit).not.toHaveBeenCalled();
    // Correcting a field removes its message.
    fireEvent.change(name, { target: { value: 'Anna' } });
    expect(name).not.toHaveAttribute('aria-invalid');
  });

  it('sends variant ids, quantities and the contact fields: no price, name or total', async () => {
    renderPage();
    await screen.findByRole('heading', { level: 2, name: 'Hoodie Premium' });
    fillRequired();
    fireEvent.change(screen.getByLabelText(/^Telefon/), { target: { value: '+46 70 123 45 67' } });
    fireEvent.change(screen.getByLabelText(/^Tryck eller brodyr/), { target: { value: 'EMBROIDERY' } });
    fireEvent.change(screen.getByLabelText(/^Meddelande/), { target: { value: 'Logo on the chest' } });
    send();
    await waitFor(() => expect(api.submit).toHaveBeenCalledTimes(1));
    expect(api.submit.mock.calls[0][0]).toBe('demo');
    const body = lastBody();
    expect(Object.keys(body).sort()).toEqual(['contact', 'hostname', 'idempotency_key', 'lines', 'locale']);
    expect(body.lines).toEqual([
      { variant_id: V(11), quantity: 10 },
      { variant_id: V(21), quantity: 4 },
      { variant_id: V(12), quantity: 5 },
    ]);
    expect(body.contact).toEqual({
      name: 'Anna Berg',
      company: 'Berg Bygg AB',
      email: 'anna@berg.example',
      phone: '+46 70 123 45 67',
      print_choice: 'EMBROIDERY',
      message: 'Logo on the chest',
    });
    expect(body.locale).toBe('sv');
    expect(body.idempotency_key).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
    expect(JSON.stringify(body)).not.toMatch(/price|total|title|T-shirt|Hoodie/);
  });

  it('accepted: the basket is emptied and the visitor goes to the sent page with the number', async () => {
    renderPage(CATALOG_QUOTE_DEFAULTS, '/sv');
    fillRequired();
    send();
    await waitFor(() => expect(api.push).toHaveBeenCalledWith('/sv/request/sent?number=OF-2026-0007'));
    expect(quoteBasket.getSnapshot(STORE_ID).lines).toEqual([]);
  });

  it('an answer without a usable number still leads to the sent page, and the basket is kept', async () => {
    // The server answers like this for a post it dropped as automated (the
    // hidden field was filled). If a form filler did that for a real person,
    // the lines must still be there.
    api.submit.mockResolvedValue({ ok: true, number: null });
    renderPage();
    const before = quoteBasket.getSnapshot(STORE_ID).lines;
    expect(before.length).toBeGreaterThan(0);
    fillRequired();
    send();
    await waitFor(() => expect(api.push).toHaveBeenCalledWith('/request/sent'));
    expect(quoteBasket.getSnapshot(STORE_ID).lines).toEqual(before);
  });

  it('the honeypot is hidden from people and travels only when something filled it', async () => {
    renderPage();
    const trap = document.querySelector('input[name="website"]') as HTMLInputElement;
    expect(trap.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(trap).toHaveAttribute('tabindex', '-1');
    fillRequired();
    fireEvent.change(trap, { target: { value: 'http://spam.example' } });
    send();
    await waitFor(() => expect(api.submit).toHaveBeenCalledTimes(1));
    expect(lastBody().website).toBe('http://spam.example');
  });

  it('field errors of the server land on their fields; the same content keeps its key, a change gets a new one', async () => {
    api.submit.mockRejectedValueOnce(new QuoteApiError(422, { code: 'QUOTE_CONTACT_INVALID', message: 'RAW', fields: { email: 'FORMAT', org_number: 'CHECKSUM' } }));
    renderPage();
    fillRequired();
    send();
    expect(await screen.findByText('Kontrollera de markerade fälten.')).toBeInTheDocument();
    expect(screen.queryByText('RAW')).toBeNull();
    expect(screen.getByLabelText(/^E-post/)).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText(/^Organisationsnummer/)).toHaveFocus();
    expect(quoteBasket.getSnapshot(STORE_ID).lines).toHaveLength(3);
    const firstKey = lastBody().idempotency_key;

    // A retry of exactly the same content: the same key.
    api.submit.mockRejectedValueOnce(new QuoteApiError(500, { code: 'QUOTE_SUBMIT_FAILED' }));
    send();
    await waitFor(() => expect(api.submit).toHaveBeenCalledTimes(2));
    expect(lastBody().idempotency_key).toBe(firstKey);
    expect(await screen.findByText('Förfrågan kunde inte skickas. Försök igen.')).toBeInTheDocument();

    // Changed content: a new key.
    fireEvent.change(screen.getByLabelText(/^E-post/), { target: { value: 'anna@bergbygg.example' } });
    send();
    await waitFor(() => expect(api.submit).toHaveBeenCalledTimes(3));
    expect(lastBody().idempotency_key).not.toBe(firstKey);
  });

  it.each([
    [new QuoteApiError(429, { code: 'QUOTE_DAILY_LIMIT', message: 'RAW' }), 'För många förfrågningar i dag. Försök igen i morgon.'],
    [new QuoteApiError(429, {}), 'För många försök. Vänta en minut och försök igen.'],
    [new QuoteApiError(422, { code: 'QUOTE_LIMIT_EXCEEDED', limit: 'lines' }), 'Förfrågan är för stor. Minska antalet artiklar eller antalen.'],
    [new QuoteApiError(404, { code: 'QUOTE_REQUESTS_NOT_AVAILABLE' }), 'Offertförfrågningar är inte tillgängliga just nu.'],
    [new QuoteApiError(409, { code: 'QUOTE_IDEMPOTENCY_CONFLICT' }), 'Förfrågan kunde inte skickas. Försök igen.'],
    [new TypeError('Failed to fetch'), 'Ingen kontakt med servern. Kontrollera din anslutning och försök igen.'],
  ])('a refused submit shows its own friendly text and keeps the basket (%#)', async (error, text) => {
    api.submit.mockRejectedValueOnce(error);
    renderPage();
    fillRequired();
    send();
    const box = await screen.findByText(text);
    expect(box).toHaveAttribute('role', 'alert');
    expect(screen.queryByText('RAW')).toBeNull();
    expect(quoteBasket.getSnapshot(STORE_ID).lines).toHaveLength(3);
    expect(api.push).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Skicka förfrågan' })).not.toBeDisabled();
  });

  it('lines refused by the server are priced again so the page shows which ones', async () => {
    api.submit.mockRejectedValueOnce(new QuoteApiError(422, { code: 'QUOTE_LINES_UNAVAILABLE', unavailable: [V(21)] }));
    renderPage();
    await screen.findByRole('heading', { level: 2, name: 'Hoodie Premium' });
    api.preview.mockImplementation(async (_s: string, body: { lines: { variant_id: string; quantity: number }[] }) => previewOf(body.lines, [V(21)]));
    fillRequired();
    send();
    expect(await screen.findByText('Några artiklar finns inte längre')).toBeInTheDocument();
    expect(api.preview).toHaveBeenCalledTimes(2);
  });

  it('a second click while sending does not send twice', async () => {
    let release: (value: unknown) => void = () => {};
    api.submit.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
    renderPage();
    fillRequired();
    send();
    const button = await screen.findByRole('button', { name: 'Skickar…' });
    expect(button).toBeDisabled();
    fireEvent.submit(document.querySelector('form[data-quote-form]')!);
    expect(api.submit).toHaveBeenCalledTimes(1);
    await act(async () => {
      release({ ok: true, number: 'OF-2026-0008' });
    });
  });

  it('with the platform captcha on: no submit without an answer, the token travels, a failure resets it', async () => {
    api.captchaOn = true;
    api.submit.mockRejectedValueOnce(new QuoteApiError(400, { code: 'AUTH_CAPTCHA_FAILED' }));
    renderPage();
    fillRequired();
    send();
    expect(await screen.findByText('Slutför säkerhetskontrollen.')).toBeInTheDocument();
    expect(api.submit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('captcha'));
    send();
    expect(await screen.findByText('Säkerhetskontrollen misslyckades. Försök igen.')).toBeInTheDocument();
    expect(lastBody().turnstile_token).toBe('captcha-token');
    expect(screen.getByTestId('captcha')).toHaveAttribute('data-reset', '1');
    // The used answer is gone: a new one is needed.
    send();
    expect(await screen.findByText('Slutför säkerhetskontrollen.')).toBeInTheDocument();
    expect(api.submit).toHaveBeenCalledTimes(1);
  });
});
