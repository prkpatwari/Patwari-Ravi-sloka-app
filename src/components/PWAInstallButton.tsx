import { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from './usePWAInstall';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        aria-label="Install Patwari Ravi Sloka Player app"
        title="Install as Web App (Chrome / Edge)"
        className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[var(--accent-saffron)] bg-saffron-soft px-2 text-xs font-semibold text-saffron transition-colors hover:bg-saffron hover:text-white sm:px-2.5"
      >
        <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="hidden lg:inline">Install</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          aria-label="Install app on iPhone or iPad"
          title="Add to Home Screen"
          className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-line bg-surface px-2 text-xs font-medium text-ink transition-colors hover:bg-subtle sm:px-2.5"
        >
          <Share className="h-4 w-4 shrink-0 text-saffron" aria-hidden="true" />
          <span className="hidden lg:inline">Install</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowIOSGuide(false);
            }}
          >
            <div className="w-full max-w-sm rounded-2xl border border-line bg-surface p-5 shadow-xl">
              <div className="flex items-start justify-between gap-2">
                <h2 id="ios-install-title" className="font-display text-lg font-semibold text-ink">
                  Install on iPhone / iPad
                </h2>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close install instructions"
                  className="rounded-lg p-1 text-muted hover:bg-subtle hover:text-ink"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <ol className="mt-3 space-y-2 text-sm text-muted">
                <li>
                  1. Tap the <strong className="text-ink">Share</strong> button in your Safari
                  toolbar.
                </li>
                <li>
                  2. Scroll down and tap{' '}
                  <strong className="text-ink">Add to Home Screen</strong>.
                </li>
                <li>
                  3. Tap <strong className="text-ink">Add</strong> to open as a standalone app.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full rounded-lg bg-saffron py-2.5 text-sm font-semibold text-white transition-colors hover:bg-saffron-hover"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
