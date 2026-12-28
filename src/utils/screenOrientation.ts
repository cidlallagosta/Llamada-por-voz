import { useEffect, useState } from 'react';

export type ScreenOrientationMode = 'coche' | 'auto';

interface CapacitorScreenOrientationPlugin {
  lock?: (options: { orientation: string }) => Promise<void> | void;
  unlock?: () => Promise<void> | void;
}

interface CapacitorWindow extends Window {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    Plugins?: {
      ScreenOrientation?: CapacitorScreenOrientationPlugin;
    };
  };
}

export function isCapacitorOrLocalhost(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as CapacitorWindow).Capacitor;
  if (typeof cap?.isNativePlatform === 'function' && cap.isNativePlatform()) {
    return true;
  }
  return window.location.hostname === 'localhost';
}

interface LockableScreenOrientation {
  lock?: (orientation: 'landscape' | 'portrait' | 'any') => Promise<void>;
  unlock?: () => void;
}

/**
 * Applies screen orientation lock/unlock across standard browsers (PWA)
 * and Capacitor Android runtime when @capacitor/screen-orientation is present.
 * Never throws if the platform rejects locking (e.g., non-fullscreen desktop browsers).
 */
export async function applyScreenOrientation(mode: ScreenOrientationMode): Promise<void> {
  if (typeof window === 'undefined') return;

  const capOrientation = (window as CapacitorWindow).Capacitor?.Plugins?.ScreenOrientation;
  const webOrientation = (
    typeof screen !== 'undefined' ? screen.orientation : undefined
  ) as LockableScreenOrientation | undefined;

  if (mode === 'auto') {
    try {
      await capOrientation?.unlock?.();
    } catch {
      // Ignore if plugin is unavailable or locked by OS
    }
    try {
      webOrientation?.unlock?.();
    } catch {
      // Ignore if unsupported
    }
    return;
  }

  // mode === 'coche' -> lock to landscape
  try {
    await capOrientation?.lock?.({ orientation: 'landscape' });
  } catch {
    // Ignore if plugin is unavailable
  }
  try {
    if (typeof webOrientation?.lock === 'function') {
      await webOrientation.lock('landscape');
    }
  } catch {
    // Desktop and non-fullscreen mobile browsers commonly reject lock()
  }
}

function readIsPortrait(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerHeight > window.innerWidth || window.innerWidth < 768;
}

export function useIsPortrait(): boolean {
  const [isPortrait, setIsPortrait] = useState<boolean>(() => readIsPortrait());

  useEffect(() => {
    const update = () => setIsPortrait(readIsPortrait());
    update();
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);

  return isPortrait;
}
