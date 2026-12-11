type UnsavedGuardFn = () => string | null;

let activeGuard: UnsavedGuardFn | null = null;

export function setUnsavedNavigationGuard(guard: UnsavedGuardFn | null): void {
  activeGuard = guard;
}

export function confirmNavigationIfDirty(): boolean {
  if (!activeGuard) return true;
  const message = activeGuard();
  if (!message) return true;
  return window.confirm(message);
}
