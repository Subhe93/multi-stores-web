'use client';

// ── Designer inline: session host, canvas and form (M5.5, NPP parity) ─────
// What namez.se's NPP plugin does on the product page, as React: the live
// canvas replaces the gallery, the form (photo slots → text fields → CTA)
// replaces the add-to-cart form, nothing is modal and nothing is reviewed in
// a second step. One click on the CTA validates (`requireComplete`), saves
// the draft, adds the line to the cart and asks the server for the proof in
// the background (the cart shows it when it lands). The draft resumes from
// `?design=<id>` (edit from the cart) or from the product's stored draft and
// autosaves while typing.
//
// M5.6 double-sided: ticking an add-on that enables the back opens the
// "Baksida" block (./DesignerBack): "Samma design" (the front again) or
// "Annan mall" (a template of the product's back gallery, loaded on pick,
// with its own photo slots / texts bound to `draft.back.state`). The back
// canvas renders under the front canvas (desktop) or under the back fields
// (mobile); both sides are validated before the add and both proofs are
// asked for after it.
//
// This is the heavy chunk (renderer, draft hook, gestures). It is reached
// only through `./DesignerSession` (next/dynamic, ssr:false), so a product
// page without a design template never downloads it.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Loader2, RefreshCw, ShoppingCart } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useCart, type CartCustomFieldDisplay } from '@/hooks/useCart';
import { useLocalePath } from '@/hooks/useLocalePath';
import { useApiError } from '@/lib/useApiError';
import { abRouterPush } from '@/lib/abTesting/navigation';
import {
  DEFAULT_ADJ,
  pickI18n,
  validateState,
  type DesignStateV1,
  type FontLookup,
  type ImageLookup,
  type ImageSlotElement,
  type PhotoAdj,
  type RenderReport,
  type TemplateSpecV1,
  type TextElement,
} from '@multi-stores/core/designer';
import {
  addonsTotal as sumAddons,
  backEnabledBy,
  createDesignerClient,
  designerClientOptions,
  normalizeAddonSelection,
  type AddonSelection,
  type BackTemplateOption,
  type BackTemplatePayload,
  type DesignBack,
  type DesignerAddon,
  type DesignerClient,
  getDesignToken,
  getDraftFor,
  isUploadNetworkError,
  setDraftFor,
} from '@/lib/designer/api';
import { loadDesignerFonts, missingFontKeys, payloadFontLookup } from '@/lib/designer/fonts';
import { dropDesignParam, readDesignParam } from '@/lib/designer/storefront';
import { clearCartDesignCache } from './useCartDesign';
import { DesignerCanvas } from './DesignerCanvas';
import { PhotoSlotControl, ACCEPTED_TYPES, type PhotoSlotHandle } from './PhotoSlotControl';
import { TextFieldControl } from './TextFieldControl';
import { useDesignDraft, type DesignDraft } from './useDesignDraft';
import { downscaleForPreview, useDesignerImages } from './useDesignerImages';
import { DesignerBackBlock, DesignerBackCanvas } from './DesignerBack';
import { CanvasSkeleton, FormSkeleton, useDesignerConfig, useDesignerHeading, useDesignerSession } from './DesignerSession';

/** What the host page adds to the cart: the saved design as the line. */
export interface DesignedLine {
  designId: string;
  /** Guest token (null for logged-in customers). */
  token: string | null;
  /** Signed proof path (relative); null until the background render landed. */
  proofUrl: string | null;
  /** Text values as cart display lines ("Name: Anna"), then the chosen add-ons. */
  display: CartCustomFieldDisplay[];
  /** M5.5: per-unit price of the chosen add-ons (display only; 0/absent without). */
  addonsUnitPrice?: number;
  /** M5.6: set on a double-sided line (the back proof lands with the front one). */
  doubleSided?: true;
  proofBackUrl?: string | null;
}

export interface SubmitOptions {
  /** Why the line cannot be added yet (e.g. no variant picked); null when it can. */
  blockedReason?: string | null;
  onAddToCart: (line: DesignedLine) => Promise<void>;
  /** After the line was added (or the changes of a cart line were saved). */
  onDone?: (kind: 'added' | 'saved') => void;
  /** Formats an amount in the page currency (add-on display lines). */
  formatMoney?: (amount: number) => string;
}

/** Plain fallback when the host passes no money formatter. */
const plainMoney = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

/** Everything the canvas and the form read from the shared session. */
export interface DesignerSession {
  spec: TemplateSpecV1;
  draft: DesignDraft;
  slots: ImageSlotElement[];
  texts: TextElement[];
  /** The draft state plus local previews of photos still uploading. */
  renderState: DesignStateV1;
  images: ImageLookup;
  fonts: FontLookup;
  renderKey: string;
  /** Fonts, template images, resume and session restored: the canvas can show. */
  ready: boolean;
  fontsMissing: boolean;
  fontsSlow: boolean;
  retryFonts: () => void;
  activeSlotId: string | null;
  setActiveSlotId: (id: string | null) => void;
  toggleActiveSlot: (id: string) => void;
  /** 0..1 per slot while uploading. */
  progress: Record<string, number>;
  slotErrors: Record<string, string>;
  hasRetry: (slotId: string) => boolean;
  pick: (slotId: string, file: File) => void;
  cancelUpload: (slotId: string) => void;
  retry: (slotId: string) => void;
  remove: (slotId: string) => void;
  adjust: (slotId: string, adj: PhotoAdj) => void;
  fitted: Record<string, number>;
  onReport: (r: RenderReport) => void;
  /** First failing rule per element (always-on rules: length, characters, asset). */
  errorFor: Record<string, string>;
  /** Required elements still empty, shown after a submit attempt. */
  missing: Set<string>;
  /** Number of `requireComplete` errors after a submit attempt (0 before). */
  errorCount: number;
  /** The customer dragged a photo on the canvas at least once (hides the hint). */
  dragged: boolean;
  markDragged: () => void;
  registerSlot: (id: string, handle: PhotoSlotHandle | null) => void;
  registerText: (id: string, el: HTMLInputElement | null) => void;
  openPicker: (slotId: string) => void;
  focusText: (id: string) => void;
  /** The design is a cart line: the CTA saves the changes instead of adding. */
  inCart: boolean;
  uploading: boolean;
  submitting: boolean;
  submitError: string;
  submit: (o: SubmitOptions) => Promise<void>;
  /** M5.5 paid add-ons of the product (enabled only, display order). */
  addons: DesignerAddon[];
  /** The draft's add-on choice, limited to `addons`. */
  addonSelection: AddonSelection;
  /** Per-unit price of the chosen add-ons (page currency). */
  addonsTotal: number;
  setAddon: (key: string, qty: number) => void;
  restarting: boolean;
  startAgain: () => Promise<void>;
  // ── M5.6 back side ──
  /** An add-on that enables the back is selected. */
  backEnabled: boolean;
  back: DesignBack | null;
  backTemplates: BackTemplateOption[];
  /** The back's template spec ('same': the front's); null until an 'other' template loaded. */
  backSpec: TemplateSpecV1 | null;
  backLoading: boolean;
  backLoadError: string;
  retryBackTemplate: () => void;
  backSlots: ImageSlotElement[];
  backTexts: TextElement[];
  backRenderState: DesignStateV1;
  backImages: ImageLookup;
  backFonts: FontLookup;
  backRenderKey: string;
  backReady: boolean;
  setBackMode: (mode: 'same' | 'other') => void;
  pickBackTemplate: (templateId: string) => void;
  setBackText: (id: string, value: string) => void;
  adjustBack: (slotId: string, adj: PhotoAdj) => void;
  pickBack: (slotId: string, file: File) => void;
  cancelBackUpload: (slotId: string) => void;
  retryBack: (slotId: string) => void;
  hasBackRetry: (slotId: string) => boolean;
  removeBack: (slotId: string) => void;
  backProgress: Record<string, number>;
  backSlotErrors: Record<string, string>;
  backErrorFor: Record<string, string>;
  backMissing: Set<string>;
  /** 'template' when "Annan mall" has no template picked (after a submit attempt). */
  backError: '' | 'template';
  backFitted: Record<string, number>;
  onBackReport: (r: RenderReport) => void;
  activeBackSlotId: string | null;
  setActiveBackSlotId: (id: string | null) => void;
  toggleActiveBackSlot: (id: string) => void;
  registerBackSlot: (id: string, handle: PhotoSlotHandle | null) => void;
  registerBackText: (id: string, el: HTMLInputElement | null) => void;
  registerBackGallery: (el: HTMLDivElement | null) => void;
  openBackPicker: (slotId: string) => void;
  focusBackText: (id: string) => void;
}

/** A spec with nothing to draw: the back image hook's input while no back template is loaded. */
const EMPTY_SPEC: TemplateSpecV1 = {
  schema: 'designer.template/1',
  unit: 'mm',
  width: 500,
  height: 700,
  bleed_mm: 0,
  render: { preview_px_per_mm: 2, print_px_per_mm: 6, fit_ref_px_per_mm: 6 },
  fonts: [],
  surfaces: [],
};
const EMPTY_STATE: DesignStateV1 = { v: 1, texts: {}, photos: {} };

/**
 * M5.6: loads (and caches) the template of an 'other' back on pick, with its
 * fonts. Returns the payload of the currently picked template, or null while
 * it loads / failed / none is picked.
 */
function useBackTemplate(client: DesignerClient | null, productId: string, back: DesignBack | null, onFontsChange: () => void) {
  const cache = useRef(new Map<string, BackTemplatePayload>());
  const [loaded, setLoaded] = useState<BackTemplatePayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const wanted = back?.mode === 'other' ? back.template_id : null;
  useEffect(() => {
    if (!wanted) {
      setLoaded(null);
      setFailed(null);
      return;
    }
    const hit = cache.current.get(wanted);
    if (hit) {
      setLoaded(hit);
      setFailed(null);
      return;
    }
    if (!client) return;
    let cancelled = false;
    setLoading(true);
    setFailed(null);
    client
      .backTemplate(productId, wanted)
      .then(async (payload) => {
        cache.current.set(wanted, payload);
        await loadDesignerFonts(payload.fonts, { onLate: () => !cancelled && onFontsChange() });
        if (cancelled) return;
        setLoaded(payload);
        onFontsChange();
      })
      .catch((err) => {
        if (!cancelled) setFailed(err);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // The font tick callback is stable enough; re-run on template / client / retry only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, productId, wanted, attempt]);
  const current = wanted && loaded?.template_id === wanted ? loaded : null;
  return { template: current, loading: !!wanted && !current && loading, failed, retry: () => setAttempt((n) => n + 1) };
}

function scrollAndFocus(el: HTMLElement | null | undefined): void {
  if (!el) return;
  if (typeof el.scrollIntoView === 'function') {
    const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
  }
  el.focus({ preventScroll: true });
}

// ── Host: owns the session and publishes it to the context ────────────────

export function DesignerSessionHost() {
  const { payload, productId, locale, storeSlug, publish } = useDesignerConfig();
  const t = useTranslations('designer');
  const apiError = useApiError();
  const router = useRouter();
  const lp = useLocalePath();
  const { token: authToken, loading: authLoading } = useAuth();
  const { items: cartItems, refreshDesignLine, replaceDesignLine } = useCart();
  const spec = payload.spec_public;
  // No client until the session is restored: a claimed design answers to the JWT only.
  const client = useMemo(() => {
    const o = designerClientOptions(storeSlug, { token: authToken, loading: authLoading });
    return o ? createDesignerClient(o) : null;
  }, [storeSlug, authToken, authLoading]);

  // Deep link from the cart (`?design=<id>`), else the product's stored draft.
  // Read once on mount (this host only renders in the browser).
  const [initialDesignId] = useState<string | null>(() => readDesignParam() ?? getDraftFor(productId));
  useEffect(() => {
    dropDesignParam();
  }, []);

  const draft = useDesignDraft({ client, productId, templateVersionId: payload.template_version_id, spec, initialDesignId });
  const imgs = useDesignerImages(spec, draft.design?.photos);

  // ── Back side (M5.6): gate, template, images ───────────────────────────
  const addonList = payload.addons;
  const addonSelection = useMemo(() => normalizeAddonSelection(addonList, draft.addons), [addonList, draft.addons]);
  const backEnabled = useMemo(() => backEnabledBy(addonList, addonSelection), [addonList, addonSelection]);
  const back = backEnabled ? draft.back : null;
  // Ticking the enabling add-on opens the block with "Samma design" (NPP's
  // default); unticking it drops the back (the server does the same).
  const setBack = draft.setBack;
  useEffect(() => {
    if (backEnabled && !draft.back) setBack({ mode: 'same' });
    else if (!backEnabled && draft.back) setBack(null);
  }, [backEnabled, draft.back, setBack]);
  const [backFontTick, setBackFontTick] = useState(0);
  const bumpBackFonts = useCallback(() => setBackFontTick((n) => n + 1), []);
  const backTpl = useBackTemplate(client, productId, back, bumpBackFonts);
  const backSpec: TemplateSpecV1 | null = back?.mode === 'same' ? spec : back?.mode === 'other' ? (backTpl.template?.spec_public ?? null) : null;
  const backFontList = useMemo(
    () => (back?.mode === 'same' ? payload.fonts : (backTpl.template?.fonts ?? [])),
    [back?.mode, payload.fonts, backTpl.template],
  );
  const backImgs = useDesignerImages(back?.mode === 'other' ? (backSpec ?? EMPTY_SPEC) : EMPTY_SPEC, back?.mode === 'other' ? draft.design?.back_photos : undefined);

  // ── Fonts ───────────────────────────────────────────────────────────────
  const [fontsReady, setFontsReady] = useState(payload.fonts.length === 0);
  const [fontsSlow, setFontsSlow] = useState(false);
  const [fontTick, setFontTick] = useState(0);
  const [fontAttempt, setFontAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    loadDesignerFonts(payload.fonts, { onLate: () => !cancelled && setFontTick((n) => n + 1) }).then((r) => {
      if (cancelled) return;
      setFontsReady(true);
      setFontsSlow(r.pending.length > 0);
      setFontTick((n) => n + 1);
    });
    return () => {
      cancelled = true;
    };
  }, [payload.fonts, fontAttempt]);
  // The renderer skips (and reports) text whose template face has not loaded
  // instead of fitting it with a fallback font.
  const fontLookup = useMemo(() => payloadFontLookup(payload.fonts), [payload.fonts]);
  const missingFonts = useMemo(
    () => missingFontKeys(payload.fonts),
    // fontTick bumps whenever a face finished loading.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [payload.fonts, fontTick],
  );
  const fontsMissing = missingFonts.length > 0;
  const retryFonts = useCallback(() => {
    setFontsSlow(false);
    setFontAttempt((n) => n + 1);
  }, []);

  // ── Elements ────────────────────────────────────────────────────────────
  const elements = useMemo(() => (spec.surfaces || []).find((s) => s.key === 'front')?.elements ?? [], [spec]);
  const slots = useMemo(() => elements.filter((e): e is ImageSlotElement => e.type === 'image_slot'), [elements]);
  const texts = useMemo(() => elements.filter((e): e is TextElement => e.type === 'text' && e.editable), [elements]);
  const backElements = useMemo(() => (back?.mode === 'other' && backSpec ? (backSpec.surfaces || []).find((s) => s.key === 'front')?.elements ?? [] : []), [back?.mode, backSpec]);
  const backSlots = useMemo(() => backElements.filter((e): e is ImageSlotElement => e.type === 'image_slot'), [backElements]);
  const backTexts = useMemo(() => backElements.filter((e): e is TextElement => e.type === 'text' && e.editable), [backElements]);

  // ── Photos: local previews while uploading, progress, errors ───────────
  const [pending, setPending] = useState<Record<string, { width: number; height: number }>>({});
  const [progress, setProgress] = useState<Record<string, number>>({});
  const [slotErrors, setSlotErrors] = useState<Record<string, string>>({});
  // The picked file of a failed upload, so "Try again" needs no new pick (D14).
  const [retryFiles, setRetryFiles] = useState<Record<string, File>>({});
  const uploadAborts = useRef<Record<string, AbortController>>({});
  const [activeSlotId, setActiveSlotId] = useState<string | null>(null);
  const [dragged, setDragged] = useState(false);

  const renderState: DesignStateV1 = useMemo(() => {
    if (Object.keys(pending).length === 0) return draft.state;
    const photos = { ...draft.state.photos };
    for (const [slotId, p] of Object.entries(pending)) {
      const slot = slots.find((s) => s.id === slotId);
      photos[slotId] = { asset_id: `local:${slotId}`, width: p.width, height: p.height, adj: { ...(slot?.default_adj ?? DEFAULT_ADJ) } };
    }
    return { ...draft.state, photos };
  }, [draft.state, pending, slots]);

  const slotRefs = useRef<Record<string, PhotoSlotHandle | null>>({});
  const textRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const registerSlot = useCallback((id: string, h: PhotoSlotHandle | null) => {
    slotRefs.current[id] = h;
  }, []);
  const registerText = useCallback((id: string, el: HTMLInputElement | null) => {
    textRefs.current[id] = el;
  }, []);
  const openPicker = useCallback((id: string) => slotRefs.current[id]?.openPicker(), []);
  const focusText = useCallback((id: string) => textRefs.current[id]?.focus(), []);
  const focusElement = useCallback((id: string) => {
    if (slotRefs.current[id]) slotRefs.current[id]!.focus();
    else scrollAndFocus(textRefs.current[id]);
  }, []);

  const forgetRetry = useCallback((slotId: string) => {
    setRetryFiles((r) => {
      if (!(slotId in r)) return r;
      const n = { ...r };
      delete n[slotId];
      return n;
    });
  }, []);

  const pick = useCallback(
    async (slotId: string, file: File) => {
      setSlotErrors((e) => ({ ...e, [slotId]: '' }));
      forgetRetry(slotId);
      if (file.type && !ACCEPTED_TYPES.split(',').includes(file.type)) {
        setSlotErrors((e) => ({ ...e, [slotId]: t('fileType') }));
        return;
      }
      if (file.size > payload.settings.max_upload_mb * 1024 * 1024) {
        setSlotErrors((e) => ({ ...e, [slotId]: t('fileTooLarge', { max: payload.settings.max_upload_mb }) }));
        return;
      }
      // A new pick replaces an upload still running for the slot.
      uploadAborts.current[slotId]?.abort();
      const controller = new AbortController();
      uploadAborts.current[slotId] = controller;
      setProgress((p) => ({ ...p, [slotId]: 0 }));
      let preview: Awaited<ReturnType<typeof downscaleForPreview>> | null = null;
      try {
        // Instant on-screen preview; the original file is what is uploaded.
        preview = await downscaleForPreview(file);
        imgs.setLocal(`local:${slotId}`, preview.bitmap);
        setPending((p) => ({ ...p, [slotId]: { width: preview!.width, height: preview!.height } }));
      } catch {
        preview = null; // undecodable here (e.g. HEIC): the server decides
      }
      try {
        const res = await draft.uploadPhoto(slotId, file, (f) => setProgress((p) => ({ ...p, [slotId]: f })), controller.signal);
        if (preview) imgs.setLocal(res.asset_id, preview.bitmap);
        setActiveSlotId(slotId);
      } catch (err) {
        // Cancelled by the customer (or superseded by a new pick): no error.
        if (!controller.signal.aborted) {
          // A network failure never reached the API: no API code.
          setSlotErrors((e) => ({ ...e, [slotId]: isUploadNetworkError(err) ? t('uploadFailed') : apiError(err) }));
          setRetryFiles((r) => ({ ...r, [slotId]: file }));
        }
      } finally {
        if (uploadAborts.current[slotId] === controller) delete uploadAborts.current[slotId];
        setPending((p) => {
          const n = { ...p };
          delete n[slotId];
          return n;
        });
        setProgress((p) => {
          const n = { ...p };
          delete n[slotId];
          return n;
        });
        imgs.setLocal(`local:${slotId}`, null);
      }
    },
    [draft, imgs, payload.settings.max_upload_mb, apiError, t, forgetRetry],
  );

  const cancelUpload = useCallback((slotId: string) => {
    uploadAborts.current[slotId]?.abort();
  }, []);

  const retry = useCallback(
    (slotId: string) => {
      const file = retryFiles[slotId];
      if (file) void pick(slotId, file);
    },
    [retryFiles, pick],
  );

  // Uploads still running when the page unmounts are dropped.
  useEffect(() => {
    const aborts = uploadAborts.current;
    return () => {
      for (const c of Object.values(aborts)) c.abort();
    };
  }, []);

  const remove = useCallback(
    async (slotId: string) => {
      setSlotErrors((e) => ({ ...e, [slotId]: '' }));
      try {
        await draft.removePhoto(slotId);
        setActiveSlotId((cur) => (cur === slotId ? null : cur));
      } catch (err) {
        setSlotErrors((e) => ({ ...e, [slotId]: apiError(err) }));
      }
    },
    [draft, apiError],
  );

  const adjust = useCallback(
    (slotId: string, adj: PhotoAdj) => {
      if (pending[slotId]) return; // adjust after the upload landed
      draft.setAdj(slotId, adj);
    },
    [draft, pending],
  );

  const toggleActiveSlot = useCallback((id: string) => setActiveSlotId((cur) => (cur === id ? null : id)), []);
  const markDragged = useCallback(() => setDragged(true), []);

  // ── Back photos / fields (M5.6): the front's machinery, bound to back.state ──
  const [backPending, setBackPending] = useState<Record<string, { width: number; height: number }>>({});
  const [backProgress, setBackProgress] = useState<Record<string, number>>({});
  const [backSlotErrors, setBackSlotErrors] = useState<Record<string, string>>({});
  const [backRetryFiles, setBackRetryFiles] = useState<Record<string, File>>({});
  const backAborts = useRef<Record<string, AbortController>>({});
  const [activeBackSlotId, setActiveBackSlotId] = useState<string | null>(null);
  const backSlotRefs = useRef<Record<string, PhotoSlotHandle | null>>({});
  const backTextRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const backGalleryRef = useRef<HTMLDivElement | null>(null);
  const registerBackSlot = useCallback((id: string, h: PhotoSlotHandle | null) => {
    backSlotRefs.current[id] = h;
  }, []);
  const registerBackText = useCallback((id: string, el: HTMLInputElement | null) => {
    backTextRefs.current[id] = el;
  }, []);
  const registerBackGallery = useCallback((el: HTMLDivElement | null) => {
    backGalleryRef.current = el;
  }, []);
  const openBackPicker = useCallback((id: string) => backSlotRefs.current[id]?.openPicker(), []);
  const focusBackText = useCallback((id: string) => backTextRefs.current[id]?.focus(), []);
  const toggleActiveBackSlot = useCallback((id: string) => setActiveBackSlotId((cur) => (cur === id ? null : id)), []);

  const backRenderState: DesignStateV1 = useMemo(() => {
    if (back?.mode === 'same') return renderState;
    if (back?.mode !== 'other') return EMPTY_STATE;
    if (Object.keys(backPending).length === 0) return back.state;
    const photos = { ...back.state.photos };
    for (const [slotId, p] of Object.entries(backPending)) {
      const slot = backSlots.find((s) => s.id === slotId);
      photos[slotId] = { asset_id: `local:back:${slotId}`, width: p.width, height: p.height, adj: { ...(slot?.default_adj ?? DEFAULT_ADJ) } };
    }
    return { ...back.state, photos };
  }, [back, renderState, backPending, backSlots]);

  const pickBack = useCallback(
    async (slotId: string, file: File) => {
      setBackSlotErrors((e) => ({ ...e, [slotId]: '' }));
      setBackRetryFiles((r) => {
        if (!(slotId in r)) return r;
        const n = { ...r };
        delete n[slotId];
        return n;
      });
      if (file.type && !ACCEPTED_TYPES.split(',').includes(file.type)) {
        setBackSlotErrors((e) => ({ ...e, [slotId]: t('fileType') }));
        return;
      }
      if (file.size > payload.settings.max_upload_mb * 1024 * 1024) {
        setBackSlotErrors((e) => ({ ...e, [slotId]: t('fileTooLarge', { max: payload.settings.max_upload_mb }) }));
        return;
      }
      backAborts.current[slotId]?.abort();
      const controller = new AbortController();
      backAborts.current[slotId] = controller;
      setBackProgress((p) => ({ ...p, [slotId]: 0 }));
      let preview: Awaited<ReturnType<typeof downscaleForPreview>> | null = null;
      try {
        preview = await downscaleForPreview(file);
        backImgs.setLocal(`local:back:${slotId}`, preview.bitmap);
        setBackPending((p) => ({ ...p, [slotId]: { width: preview!.width, height: preview!.height } }));
      } catch {
        preview = null;
      }
      try {
        const res = await draft.uploadPhoto(slotId, file, (f) => setBackProgress((p) => ({ ...p, [slotId]: f })), controller.signal, 'back');
        if (preview) backImgs.setLocal(res.asset_id, preview.bitmap);
        setActiveBackSlotId(slotId);
      } catch (err) {
        if (!controller.signal.aborted) {
          setBackSlotErrors((e) => ({ ...e, [slotId]: isUploadNetworkError(err) ? t('uploadFailed') : apiError(err) }));
          setBackRetryFiles((r) => ({ ...r, [slotId]: file }));
        }
      } finally {
        if (backAborts.current[slotId] === controller) delete backAborts.current[slotId];
        setBackPending((p) => {
          const n = { ...p };
          delete n[slotId];
          return n;
        });
        setBackProgress((p) => {
          const n = { ...p };
          delete n[slotId];
          return n;
        });
        backImgs.setLocal(`local:back:${slotId}`, null);
      }
    },
    [draft, backImgs, payload.settings.max_upload_mb, apiError, t],
  );
  const cancelBackUpload = useCallback((slotId: string) => backAborts.current[slotId]?.abort(), []);
  const retryBack = useCallback(
    (slotId: string) => {
      const file = backRetryFiles[slotId];
      if (file) void pickBack(slotId, file);
    },
    [backRetryFiles, pickBack],
  );
  useEffect(() => {
    const aborts = backAborts.current;
    return () => {
      for (const c of Object.values(aborts)) c.abort();
    };
  }, []);
  const removeBack = useCallback(
    async (slotId: string) => {
      setBackSlotErrors((e) => ({ ...e, [slotId]: '' }));
      try {
        await draft.removePhoto(slotId, 'back');
        setActiveBackSlotId((cur) => (cur === slotId ? null : cur));
      } catch (err) {
        setBackSlotErrors((e) => ({ ...e, [slotId]: apiError(err) }));
      }
    },
    [draft, apiError],
  );
  const adjustBack = useCallback(
    (slotId: string, adj: PhotoAdj) => {
      if (backPending[slotId]) return;
      draft.setBackAdj(slotId, adj);
    },
    [draft, backPending],
  );
  const setBackMode = useCallback(
    (mode: 'same' | 'other') => {
      if (mode === 'same') setBack({ mode: 'same' });
      else if (draft.back?.mode !== 'other') {
        // Like NPP: "Annan mall" waits for a pick; a product with a single
        // (own) template offers it right away.
        const only = payload.back_templates.length === 1 ? payload.back_templates[0] : null;
        setBack({ mode: 'other', template_id: only?.template_id ?? '', template_version_id: only?.template_version_id ?? '', state: { v: 1, texts: {}, photos: {} } });
      }
    },
    [setBack, draft.back?.mode, payload.back_templates],
  );
  const pickBackTemplate = useCallback(
    (templateId: string) => {
      const tpl = payload.back_templates.find((x) => x.template_id === templateId);
      if (!tpl || (draft.back?.mode === 'other' && draft.back.template_id === templateId)) return;
      setActiveBackSlotId(null);
      // A new template starts with its own empty state (its photos are its own).
      setBack({ mode: 'other', template_id: tpl.template_id, template_version_id: tpl.template_version_id, state: { v: 1, texts: {}, photos: {} } });
    },
    [payload.back_templates, draft.back, setBack],
  );
  const [backFitted, setBackFitted] = useState<Record<string, number>>({});
  const onBackReport = useCallback((r: RenderReport) => {
    setBackFitted((prev) => {
      const keys = Object.keys(r.fitted);
      if (keys.length === Object.keys(prev).length && keys.every((k) => prev[k] === r.fitted[k])) return prev;
      return { ...r.fitted };
    });
  }, []);
  const backFontLookup = useMemo(() => payloadFontLookup(backFontList), [backFontList]);
  const backFontsMissing = useMemo(
    () => missingFontKeys(backFontList).length > 0,
    // backFontTick bumps whenever a back face finished loading.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [backFontList, backFontTick],
  );

  // ── Render report (text fitting hints) ─────────────────────────────────
  const [fitted, setFitted] = useState<Record<string, number>>({});
  const onReport = useCallback((r: RenderReport) => {
    setFitted((prev) => {
      const keys = Object.keys(r.fitted);
      if (keys.length === Object.keys(prev).length && keys.every((k) => prev[k] === r.fitted[k])) return prev;
      return { ...r.fitted };
    });
  }, []);

  // ── Validation ─────────────────────────────────────────────────────────
  const [showAll, setShowAll] = useState(false);
  const errorFor = useMemo(() => {
    const map: Record<string, string> = {};
    for (const e of draft.validation.errors) if (!map[e.element_id]) map[e.element_id] = e.rule;
    return map;
  }, [draft.validation]);
  const complete = useMemo(() => validateState(spec, draft.state, { requireComplete: true }), [spec, draft.state]);
  const missing = useMemo(() => {
    const m = new Set<string>();
    if (!showAll) return m;
    for (const s of slots) if (s.required && !renderState.photos[s.id]) m.add(s.id);
    for (const tx of texts) if (tx.required && !(draft.state.texts[tx.id] || '').trim()) m.add(tx.id);
    return m;
  }, [showAll, slots, texts, renderState.photos, draft.state.texts]);
  // The back ('other') is validated against its own template; its errors
  // count with the front's ("3 fields need your attention").
  const backValidation = useMemo(
    () => (back?.mode === 'other' && backSpec ? validateState(backSpec, back.state) : null),
    [back, backSpec],
  );
  const backErrorFor = useMemo(() => {
    const map: Record<string, string> = {};
    for (const e of backValidation?.errors ?? []) if (!map[e.element_id]) map[e.element_id] = e.rule;
    return map;
  }, [backValidation]);
  const backComplete = useMemo(
    () => (back?.mode === 'other' && backSpec ? validateState(backSpec, back.state, { requireComplete: true }) : null),
    [back, backSpec],
  );
  const backMissing = useMemo(() => {
    const m = new Set<string>();
    if (!showAll || back?.mode !== 'other') return m;
    for (const s of backSlots) if (s.required && !backRenderState.photos[s.id]) m.add(s.id);
    for (const tx of backTexts) if (tx.required && !(back.state.texts[tx.id] || '').trim()) m.add(tx.id);
    return m;
  }, [showAll, back, backSlots, backTexts, backRenderState.photos]);
  const backTemplateMissing = back?.mode === 'other' && !back.template_id;
  const backError: '' | 'template' = showAll && backTemplateMissing ? 'template' : '';
  const errorCount = showAll ? complete.errors.length + (backComplete?.errors.length ?? 0) + (backTemplateMissing ? 1 : 0) : 0;

  // ── Add to cart / save ─────────────────────────────────────────────────
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  // Same-tick re-entry guard (two clicks before the disabled button re-rendered).
  const submittingRef = useRef(false);
  const uploading = Object.keys(progress).length > 0;
  const designId = draft.design?.id ?? null;
  const inCart = Boolean(designId && (draft.design?.status === 'IN_CART' || cartItems.some((i) => i.designId === designId)));

  // ── Add-ons (M5.5) ─────────────────────────────────────────────────────
  const addonsTotal = useMemo(() => sumAddons(addonList, addonSelection), [addonList, addonSelection]);
  const setAddon = draft.setAddon;

  // Text values as cart display lines ("Name: Anna"), then the chosen add-ons
  // ("Dubbelsidig: +149 kr", "Poster: × 2 (+358 kr)").
  const displayLines = useCallback(
    (formatMoney: (n: number) => string = plainMoney): CartCustomFieldDisplay[] => [
      ...texts
        .map((el) => ({
          id: el.id,
          label: pickI18n(el.label, locale) || el.source_label || el.id,
          value: draft.state.texts[el.id] ?? '',
        }))
        .filter((l) => l.value !== ''),
      ...addonList
        .filter((a) => (addonSelection[a.key] ?? 0) > 0)
        .map((a) => {
          const qty = addonSelection[a.key];
          const amount = formatMoney(Math.round(a.price * qty * 100) / 100);
          return {
            id: `addon:${a.key}`,
            label: pickI18n(a.label, locale) || a.key,
            value: a.type === 'quantity' ? `× ${qty} (+${amount})` : `+${amount}`,
          };
        }),
    ],
    [texts, locale, draft.state.texts, addonList, addonSelection],
  );

  // The proof is rendered after the add, never before it (NPP blocked the
  // button meanwhile; here the cart shows the line at once and the proof
  // when it lands). A 503 (render engine busy) or a failure keeps the line's
  // own image; the cart re-reads the design later.
  const requestProof = useCallback(
    (id: string, display: CartCustomFieldDisplay[]) => {
      if (!client) return;
      client
        .proof(id)
        .then((res) => {
          clearCartDesignCache(id);
          // M5.6: the back proof travels with the front one (double-sided only).
          return refreshDesignLine(id, {
            display,
            proofUrl: res.proof_url,
            ...(res.proof_back_url ? { proofBackUrl: res.proof_back_url } : {}),
          });
        })
        .catch(() => undefined);
    },
    [client, refreshDesignLine],
  );

  const submit = useCallback(
    async ({ blockedReason, onAddToCart, onDone, formatMoney }: SubmitOptions) => {
      if (submittingRef.current) return;
      setSubmitError('');
      const full = validateState(spec, draft.state, { requireComplete: true });
      if (!full.ok) {
        // Inline messages under the fields, a summary above the CTA, focus on the first.
        setShowAll(true);
        const first = full.errors[0]?.element_id;
        if (first) focusElement(first);
        return;
      }
      // M5.6: the back must be complete too ('other': a picked, loaded
      // template whose required slots / texts are filled).
      if (back?.mode === 'other') {
        if (!back.template_id) {
          setShowAll(true);
          scrollAndFocus(backGalleryRef.current?.querySelector<HTMLElement>('button') ?? backGalleryRef.current);
          return;
        }
        if (!backSpec) {
          setSubmitError(backTpl.failed ? apiError(backTpl.failed) : t('backLoading'));
          return;
        }
        const backFull = validateState(backSpec, back.state, { requireComplete: true });
        if (!backFull.ok) {
          setShowAll(true);
          const first = backFull.errors[0]?.element_id;
          if (first) {
            if (backSlotRefs.current[first]) backSlotRefs.current[first]!.focus();
            else scrollAndFocus(backTextRefs.current[first]);
          }
          return;
        }
      }
      if (!inCart && blockedReason) {
        setSubmitError(blockedReason);
        return;
      }
      submittingRef.current = true;
      setSubmitting(true);
      try {
        // Pending edits (or an existing design) are flushed; a template
        // without required inputs can be added untouched, so the draft is
        // created then. A flush that resolves null failed (network, or the
        // design got locked / lost meanwhile and the hook started a fresh
        // state): stop here rather than create and add a blank design that
        // never passed the completeness check above.
        const saved =
          draft.design || draft.isDirty() ? await draft.flush() : await draft.ensureDesign().catch(() => null);
        if (!saved || draft.isDirty()) {
          setSubmitError(draft.saveError ? apiError(draft.saveError) : t('saveFailed'));
          return;
        }
        const display = displayLines(formatMoney);
        if (inCart) {
          clearCartDesignCache(saved.id);
          try {
            await refreshDesignLine(saved.id, { display, addonsUnitPrice: addonsTotal });
          } catch {
            // The cart re-reads itself on the next visit.
          }
          requestProof(saved.id, display);
          onDone?.('saved');
          // M181: a plain router.push unless experiment JS ran on this page.
          abRouterPush(router, lp('/cart'));
          return;
        }
        await onAddToCart({
          designId: saved.id,
          token: getDesignToken(saved.id),
          proofUrl: null,
          display,
          ...(addonsTotal > 0 ? { addonsUnitPrice: addonsTotal } : {}),
          // M5.6: the line shows "Dubbelsidig" + both thumbnails once the proofs land.
          ...(saved.back ? { doubleSided: true as const, proofBackUrl: null } : {}),
        });
        // The design lives in the cart now; a later visit starts a new one.
        setDraftFor(productId, null);
        requestProof(saved.id, display);
        onDone?.('added');
      } catch (err) {
        setSubmitError(apiError(err));
      } finally {
        submittingRef.current = false;
        setSubmitting(false);
      }
    },
    [spec, draft, inCart, focusElement, apiError, t, displayLines, addonsTotal, refreshDesignLine, requestProof, router, lp, productId, back, backSpec, backTpl.failed],
  );

  // ── Start again from an ordered design ─────────────────────────────────
  const [restarting, setRestarting] = useState(false);
  const startAgain = useCallback(async () => {
    const source = draft.lockedFrom;
    if (!source || restarting) return;
    setRestarting(true);
    setSubmitError('');
    try {
      const view = await draft.duplicateFrom(source);
      // The ordered design's cart line (e.g. after a failed payment) moves to the copy.
      if (cartItems.some((i) => i.designId === source)) {
        await replaceDesignLine(source, {
          id: view.id,
          token: getDesignToken(view.id),
          proofUrl: view.proof_url,
          productSlug: view.product_slug ?? null,
        });
        clearCartDesignCache(source);
      }
    } catch (err) {
      setSubmitError(apiError(err));
    } finally {
      setRestarting(false);
    }
  }, [draft, restarting, cartItems, replaceDesignLine, apiError]);

  // Editing needs the session (D2): before it is restored, a PATCH or an
  // upload could not be sent, so the canvas stays a skeleton.
  const ready = fontsReady && !imgs.templatePending && !draft.loading && draft.clientReady;
  const backReady = ready && !!backSpec && (back?.mode === 'same' || (!backImgs.templatePending && !backTpl.loading));
  const backLoadError = backTpl.failed ? apiError(backTpl.failed) : '';

  const session: DesignerSession = {
    spec,
    draft,
    slots,
    texts,
    renderState,
    images: imgs.images,
    fonts: fontLookup,
    renderKey: `${imgs.version}:${fontTick}:${fontsReady ? 1 : 0}`,
    ready,
    fontsMissing,
    fontsSlow,
    retryFonts,
    activeSlotId,
    setActiveSlotId,
    toggleActiveSlot,
    progress,
    slotErrors,
    hasRetry: (id) => Boolean(retryFiles[id]),
    pick: (id, file) => void pick(id, file),
    cancelUpload,
    retry,
    remove: (id) => void remove(id),
    adjust,
    fitted,
    onReport,
    errorFor,
    missing,
    errorCount,
    dragged,
    markDragged,
    registerSlot,
    registerText,
    openPicker,
    focusText,
    inCart,
    uploading,
    submitting,
    submitError,
    submit,
    addons: addonList,
    addonSelection,
    addonsTotal,
    setAddon,
    restarting,
    startAgain,
    backEnabled,
    back,
    backTemplates: payload.back_templates,
    backSpec,
    backLoading: backTpl.loading,
    backLoadError,
    retryBackTemplate: backTpl.retry,
    backSlots,
    backTexts,
    backRenderState,
    backImages: back?.mode === 'same' ? imgs.images : backImgs.images,
    backFonts: back?.mode === 'same' ? fontLookup : backFontLookup,
    backRenderKey: back?.mode === 'same' ? `${imgs.version}:${fontTick}:${fontsReady ? 1 : 0}` : `${backImgs.version}:${backFontTick}:${backFontsMissing ? 0 : 1}`,
    backReady,
    setBackMode,
    pickBackTemplate,
    setBackText: draft.setBackText,
    adjustBack,
    pickBack: (id, file) => void pickBack(id, file),
    cancelBackUpload,
    retryBack,
    hasBackRetry: (id) => Boolean(backRetryFiles[id]),
    removeBack: (id) => void removeBack(id),
    backProgress,
    backSlotErrors,
    backErrorFor,
    backMissing,
    backError,
    backFitted,
    onBackReport,
    activeBackSlotId,
    setActiveBackSlotId,
    toggleActiveBackSlot,
    registerBackSlot,
    registerBackText,
    registerBackGallery,
    openBackPicker,
    focusBackText,
  };

  // Published after every render (the host never reads the session context,
  // so this cannot loop); consumers in any section re-render with it.
  useLayoutEffect(() => {
    publish(session);
  });
  useEffect(() => () => publish(null), [publish]);

  return null;
}

// ── Canvas (gallery column) ───────────────────────────────────────────────

export function DesignerCanvasInline() {
  const ctx = useDesignerSession();
  const t = useTranslations('designer');
  const emptySlotText = useCallback(() => t('tapToUpload'), [t]);
  const s = ctx?.session;
  if (!ctx || !s) return <CanvasSkeleton />;
  const ratio = s.spec.width / s.spec.height;
  const hasPhoto = s.slots.some((sl) => Boolean(s.renderState.photos[sl.id]));
  return (
    // data-clarity-mask: the preview shows the customer's photos and texts.
    <div data-designer-ui data-clarity-mask="True">
      <div className="relative w-full overflow-hidden rounded-xl bg-gray-100" style={{ aspectRatio: String(ratio) }}>
        <DesignerCanvas
          spec={s.spec}
          state={s.renderState}
          images={s.images}
          fonts={s.fonts}
          renderKey={s.renderKey}
          mode="edit"
          locale={ctx.locale}
          activeSlotId={s.activeSlotId}
          onActivate={s.setActiveSlotId}
          onAdjChange={s.adjust}
          onDragStart={s.markDragged}
          onEmptySlotTap={s.openPicker}
          onTextTap={s.focusText}
          onReport={s.onReport}
          emptySlotText={emptySlotText}
          label={t('canvasLabel')}
          keyboardHelp={t('keyboardHelp')}
          className={`absolute inset-0 transition-opacity duration-300 motion-reduce:transition-none ${s.ready ? 'opacity-100' : 'opacity-0'}`}
        />
        {!s.ready && (
          <div className="absolute inset-0 flex items-center justify-center animate-pulse bg-gray-100 motion-reduce:animate-none" aria-live="polite">
            <Loader2 className="h-6 w-6 animate-spin text-gray-400 motion-reduce:animate-none" aria-label={t('loading')} />
          </div>
        )}
      </div>
      {s.ready && hasPhoto && !s.dragged && (
        <p className="mt-2 text-center text-xs italic text-gray-400">{t('dragHint')}</p>
      )}
      {/* M5.6: the back canvas under the front one on desktop (mobile: under the back fields). */}
      {s.backEnabled && s.back && (
        <div className="mt-4 hidden md:block">
          <p className="mb-2 text-center text-xs font-medium text-gray-600">{t('backSide')}</p>
          <DesignerBackCanvas />
        </div>
      )}
      {s.ready && s.fontsMissing && (
        <p className="mt-2 flex flex-wrap items-center justify-center gap-x-2 text-center text-xs text-gray-500" aria-live="polite">
          {s.fontsSlow ? (
            <>
              <span>{t('fontsSlow')}</span>
              <button type="button" onClick={s.retryFonts} className="inline-flex min-h-11 items-center px-2 font-medium underline">
                {t('retryFonts')}
              </button>
            </>
          ) : (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
              <span>{t('loadingFonts')}</span>
            </>
          )}
        </p>
      )}
    </div>
  );
}

// ── Form (summary column) ─────────────────────────────────────────────────

export interface DesignerFormProps {
  /** Formatted line total (unit × quantity) shown in the CTA label. */
  totalLabel: string;
  /** The page's quantity picker, placed next to the CTA. */
  quantitySelector?: ReactNode;
  /** Why the line cannot be added yet (e.g. no variant picked); null when it can. */
  blockedReason?: string | null;
  /** Replaces the CTA row while the page shows its "added" confirmation. */
  addedContent?: ReactNode;
  onAddToCart: (line: DesignedLine) => Promise<void>;
  onDone?: (kind: 'added' | 'saved') => void;
  /** Formats an amount in the page currency (add-on prices, M5.5). */
  formatMoney?: (amount: number) => string;
  buttonClassName?: string;
  buttonStyle?: CSSProperties;
}

export function DesignerFormInline({
  totalLabel,
  quantitySelector,
  blockedReason,
  addedContent,
  onAddToCart,
  onDone,
  formatMoney,
  buttonClassName,
  buttonStyle,
}: DesignerFormProps) {
  const ctx = useDesignerSession();
  const t = useTranslations('designer');
  const heading = useDesignerHeading(ctx?.locale ?? 'en');
  const s = ctx?.session;
  if (!ctx || !s) return <FormSkeleton />;
  const { draft } = s;
  const noticeText =
    draft.notice === 'stale'
      ? t('noticeStale')
      : draft.notice === 'locked'
        ? t('noticeLocked')
        : draft.notice === 'outdated'
          ? t('noticeOutdated')
          : draft.notice === 'notFound'
            ? t('noticeNotFound')
            : null;
  const blocked = !s.inCart && Boolean(blockedReason);
  const busy = s.submitting || s.uploading;
  const saveState = draft.saving ? t('saving') : draft.saveError ? t('saveFailed') : draft.design ? t('savedShort') : '';

  return (
    // data-clarity-mask: typed texts, uploaded photos and proof thumbnails
    // are customer data, masked in Clarity session recordings.
    <div className="space-y-5" data-designer-form data-designer-ui data-clarity-mask="True">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-gray-900">
        <span className="h-4 w-1 rounded-full" style={{ backgroundColor: 'var(--store-primary, #2563eb)' }} aria-hidden="true" />
        {heading}
      </h3>

      {noticeText && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 rounded-lg bg-amber-50 px-3 py-1 text-xs text-amber-900" role="status">
          <span className="py-2">{noticeText}</span>
          <div className="flex shrink-0 items-center gap-1">
            {draft.notice === 'locked' && draft.lockedFrom && (
              <button
                type="button"
                onClick={() => void s.startAgain()}
                disabled={s.restarting}
                className="inline-flex min-h-11 items-center gap-1 px-2 font-semibold underline disabled:opacity-50"
              >
                {s.restarting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {t('startAgain')}
              </button>
            )}
            <button type="button" onClick={draft.clearNotice} className="inline-flex min-h-11 items-center px-2 underline">
              {t('dismiss')}
            </button>
          </div>
        </div>
      )}

      {s.inCart && (
        <p className="rounded-lg bg-blue-50 px-3 py-2 text-xs text-blue-900" role="status">
          {t('editingCartLine')}
        </p>
      )}

      {s.slots.map((el) => (
        <PhotoSlotControl
          key={el.id}
          ref={(h) => s.registerSlot(el.id, h)}
          el={el}
          photo={draft.state.photos[el.id]}
          locale={ctx.locale}
          active={s.activeSlotId === el.id}
          progress={s.progress[el.id] ?? null}
          error={s.slotErrors[el.id] || (s.errorFor[el.id] && s.errorFor[el.id] !== 'photo_required' ? t('photoInvalid') : null)}
          missing={s.missing.has(el.id)}
          maxUploadMb={ctx.payload.settings.max_upload_mb}
          minDpi={ctx.payload.settings.min_effective_dpi_warning}
          onPick={(f) => s.pick(el.id, f)}
          onCancelUpload={() => s.cancelUpload(el.id)}
          onRetry={s.hasRetry(el.id) ? () => s.retry(el.id) : undefined}
          onAdj={(adj) => s.adjust(el.id, adj)}
          onRemove={() => s.remove(el.id)}
          onActivate={() => s.toggleActiveSlot(el.id)}
        />
      ))}

      {s.texts.length > 0 && (
        <div className="space-y-3">
          {s.slots.length > 0 && <h4 className="text-sm font-semibold text-gray-900">{t('fillDetails')}</h4>}
          {s.texts.map((el) => (
            <TextFieldControl
              key={el.id}
              ref={(node) => s.registerText(el.id, node)}
              el={el}
              value={draft.state.texts[el.id] ?? ''}
              locale={ctx.locale}
              fitted={s.fitted[el.id]}
              error={s.missing.has(el.id) ? 'required' : (s.errorFor[el.id] ?? null)}
              onChange={(v) => draft.setText(el.id, v)}
            />
          ))}
        </div>
      )}

      {s.addons.length > 0 && (
        <AddonsBlock
          addons={s.addons}
          selection={s.addonSelection}
          locale={ctx.locale}
          formatMoney={formatMoney ?? plainMoney}
          onChange={s.setAddon}
          backBlock={
            s.backEnabled && s.back ? (
              <DesignerBackBlock session={s} locale={ctx.locale} maxUploadMb={ctx.payload.settings.max_upload_mb} minDpi={ctx.payload.settings.min_effective_dpi_warning} />
            ) : null
          }
        />
      )}

      <div className="space-y-3">
        {s.errorCount > 0 && (
          <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
            {t('errorsSummary', { count: s.errorCount })}
          </p>
        )}
        {s.submitError && (
          <p className="text-sm text-red-600" role="alert">
            {s.submitError}
          </p>
        )}
        {addedContent ?? (
          <div className="flex flex-wrap items-center gap-3">
            {quantitySelector}
            <button
              type="button"
              onClick={() => void s.submit({ blockedReason, onAddToCart, onDone, formatMoney })}
              disabled={!s.ready || busy || s.fontsMissing || blocked}
              aria-busy={busy || undefined}
              className={
                buttonClassName ??
                'flex min-h-11 min-w-48 flex-1 items-center justify-center gap-2.5 rounded-full px-6 py-3.5 text-sm font-semibold text-white transition-all duration-300 hover:opacity-90 hover:shadow-lg active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none'
              }
              style={buttonStyle ?? { backgroundColor: 'var(--store-primary, #2563eb)' }}
              data-designer-cta
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
              ) : (
                <ShoppingCart className="h-4 w-4" aria-hidden="true" />
              )}
              <span className="tabular-nums">{s.inCart ? t('saveChanges') : t('addToCartWithPrice', { price: totalLabel })}</span>
            </button>
          </div>
        )}
        <p className="min-h-4 text-xs text-gray-400" aria-live="polite">
          {saveState}
        </p>
      </div>
    </div>
  );
}

// ── Add-ons ("Tillval", M5.5, NPP parity) ─────────────────────────────────

interface AddonsBlockProps {
  addons: DesignerAddon[];
  selection: AddonSelection;
  locale: string;
  formatMoney: (amount: number) => string;
  onChange: (key: string, qty: number) => void;
  /** M5.6: the "Baksida" block, rendered right under the add-on that enables it. */
  backBlock?: ReactNode;
}

/**
 * NPP-style add-on cards between the fields and the CTA: a checkbox per
 * add-on with its price; a quantity add-on shows a 1..max select once
 * chosen. The CTA total follows through `useDesignerAddonsTotal()`.
 */
function AddonsBlock({ addons, selection, locale, formatMoney, onChange, backBlock }: AddonsBlockProps) {
  const t = useTranslations('designer');
  // The block follows the first selected add-on that enables the back.
  const backAfter = addons.find((a) => a.enables_back && (selection[a.key] ?? 0) > 0)?.key ?? null;
  return (
    <fieldset className="space-y-2" data-designer-addons>
      <legend className="mb-2 text-sm font-semibold text-gray-900">{t('addonsTitle')}</legend>
      {addons.map((a) => {
        const qty = selection[a.key] ?? 0;
        const checked = qty > 0;
        const label = pickI18n(a.label, locale) || a.key;
        const price = formatMoney(a.price);
        const inputId = `designer-addon-${a.key}`;
        const qtyId = `${inputId}-qty`;
        return (
          <div
            key={a.key}
            className={`rounded-xl border p-3 transition-colors motion-reduce:transition-none ${checked ? 'bg-gray-50' : 'border-gray-200 bg-white'}`}
            style={checked ? { borderColor: 'var(--store-primary, #2563eb)' } : undefined}
          >
            <label htmlFor={inputId} className="flex min-h-11 cursor-pointer items-center gap-3">
              <input
                id={inputId}
                type="checkbox"
                className="h-5 w-5 shrink-0 cursor-pointer rounded"
                style={{ accentColor: 'var(--store-primary, #2563eb)' }}
                checked={checked}
                onChange={(e) => onChange(a.key, e.target.checked ? 1 : 0)}
                data-addon={a.key}
              />
              <span className="min-w-0 flex-1 text-sm text-gray-900" dir="auto">
                {label}
              </span>
              <span className="shrink-0 text-sm font-medium tabular-nums text-gray-700">
                {a.type === 'quantity' ? t('addonEach', { price }) : t('addonPrice', { price })}
              </span>
            </label>
            {a.type === 'quantity' && checked && (
              <div className="mt-2 flex flex-wrap items-center gap-2 ps-8">
                <label htmlFor={qtyId} className="text-xs text-gray-600">
                  {t('addonQuantity')}
                </label>
                <select
                  id={qtyId}
                  className="min-h-11 rounded-lg border border-gray-300 bg-white px-3 text-sm tabular-nums"
                  value={qty}
                  onChange={(e) => onChange(a.key, Number(e.target.value))}
                  aria-label={t('addonQuantityFor', { label })}
                  data-addon-qty={a.key}
                >
                  {Array.from({ length: a.max_qty ?? 1 }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
                <span className="text-xs tabular-nums text-gray-500">{t('addonPrice', { price: formatMoney(Math.round(a.price * qty * 100) / 100) })}</span>
              </div>
            )}
            {backBlock && backAfter === a.key && <div className="mt-3">{backBlock}</div>}
          </div>
        );
      })}
    </fieldset>
  );
}
