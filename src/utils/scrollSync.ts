type VoidCallback = () => void;

let registeredUpdate: VoidCallback | null = null;
let registeredRefresh: VoidCallback | null = null;

/**
 * Lightweight dependency-free coordinator allowing RootLayout (Lenis), PageTransition,
 * and route transitions to drive/refresh ScrollTrigger without statically importing `gsap` into
 * the initial entry bundle.
 */
export function registerScrollTriggerBridge(bridge: {
  update: VoidCallback;
  refresh: VoidCallback;
}): () => void {
  registeredUpdate = bridge.update;
  registeredRefresh = bridge.refresh;
  return () => {
    if (registeredUpdate === bridge.update) registeredUpdate = null;
    if (registeredRefresh === bridge.refresh) registeredRefresh = null;
  };
}

export function notifyScrollSyncUpdate(): void {
  registeredUpdate?.();
}

export function scheduleScrollSyncRefresh(): void {
  registeredRefresh?.();
}
