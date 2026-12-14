// M185 3.5: builder-only placeholder of a blog magic section without data
// (sample not loaded yet, no posts, read failed): a bordered box with
// skeleton cards and a short text. Never rendered on the live store.

import { cx, ui } from '../ui';

export function BlogPreviewPlaceholder({ text, kind }: { text: string; kind: 'listing' | 'post' }) {
  return (
    <div className={ui.frame}>
      <div className={cx('my-10 border-2 border-dashed p-6 sm:p-10', ui.rlg, ui.border)} data-blog-placeholder={kind}>
        <p className={cx('mb-6 text-center text-sm', ui.muted)}>{text}</p>
        {kind === 'listing' ? (
          <div className="grid gap-6 sm:grid-cols-3" aria-hidden="true">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex flex-col gap-3">
                <div className={cx('aspect-[16/9]', ui.rlg, ui.surface)} />
                <div className={cx('h-4 w-3/4', ui.rsm, ui.surface)} />
                <div className={cx('h-3 w-1/2', ui.rsm, ui.surface)} />
              </div>
            ))}
          </div>
        ) : (
          <div className="mx-auto flex max-w-2xl flex-col gap-3" aria-hidden="true">
            <div className={cx('h-8 w-3/4', ui.rsm, ui.surface)} />
            <div className={cx('aspect-[16/9]', ui.rlg, ui.surface)} />
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className={cx('h-3', i === 3 ? 'w-2/3' : 'w-full', ui.rsm, ui.surface)} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
