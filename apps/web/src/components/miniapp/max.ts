// MAX Mini App bridge helpers. Safe in a normal browser: every reader
// returns empty / false when the MAX WebApp object is missing.

export interface MaxWebAppLike {
  initData?: string;
  ready?: () => void;
  expand?: () => void;
  initDataUnsafe?: { user?: { language_code?: string } };
}

export function readMaxWebApp(root: unknown = globalThis): MaxWebAppLike | null {
  if (!root || typeof root !== 'object') return null;
  const candidate =
    (root as { WebApp?: MaxWebAppLike; max?: { WebApp?: MaxWebAppLike } }).WebApp ??
    (root as { max?: { WebApp?: MaxWebAppLike } }).max?.WebApp;
  if (!candidate || typeof candidate !== 'object') return null;
  return candidate;
}

export function readMaxInitData(root: unknown = globalThis, href?: string): string {
  const app = readMaxWebApp(root);
  const fromApp = app?.initData?.trim();
  if (fromApp) return fromApp;
  const url = href ?? (typeof window !== 'undefined' ? window.location.href : '');
  if (!url) return '';
  try {
    const parsed = new URL(url);
    const fromQuery = parsed.searchParams.get('initData') ?? parsed.searchParams.get('maxInitData');
    if (fromQuery?.trim()) return fromQuery.trim();
    const hash = parsed.hash.startsWith('#') ? parsed.hash.slice(1) : parsed.hash;
    const hashParams = new URLSearchParams(hash);
    return (hashParams.get('initData') ?? hashParams.get('maxInitData') ?? '').trim();
  } catch {
    return '';
  }
}

export function isMaxMiniAppContext(root: unknown = globalThis, href?: string): boolean {
  if (readMaxInitData(root, href)) return true;
  const app = readMaxWebApp(root);
  return Boolean(app);
}

export function maxMiniAppLocale(root: unknown = globalThis): string | null {
  const code = readMaxWebApp(root)?.initDataUnsafe?.user?.language_code;
  return code?.trim() || null;
}
