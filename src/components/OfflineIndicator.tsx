import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from './usePWAInstall';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-32 left-3 z-40 flex items-center gap-2 rounded-lg border border-amber-600/30 bg-amber-700 px-3 py-1.5 text-xs font-medium text-white shadow-lg sm:left-6"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>Offline mode — changes will sync when back online</span>
    </div>
  );
}
