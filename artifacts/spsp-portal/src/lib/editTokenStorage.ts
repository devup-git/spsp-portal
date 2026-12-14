const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function getInitialEditToken(storageKey: string): string | null {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  const fromUrl = params.get("edit")?.trim() || "";
  if (UUID_REGEX.test(fromUrl)) {
    try {
      window.localStorage.setItem(storageKey, fromUrl);
    } catch {
      // Ignore storage quota errors
    }
    return fromUrl;
  }

  try {
    const stored = window.localStorage.getItem(storageKey)?.trim() || "";
    if (UUID_REGEX.test(stored)) {
      return stored;
    }
  } catch {
    // Ignore storage access errors
  }

  return null;
}

export function persistEditToken(storageKey: string, token?: string | null): void {
  if (typeof window === "undefined" || !token || !UUID_REGEX.test(token)) return;
  try {
    window.localStorage.setItem(storageKey, token);
  } catch {
    // Ignore storage quota errors
  }
}

export function syncEditTokenToUrl(token?: string | null): void {
  if (typeof window === "undefined" || !token || !UUID_REGEX.test(token)) return;
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.get("edit") !== token) {
      url.searchParams.set("edit", token);
      window.history.replaceState({}, "", url.toString());
    }
  } catch {
    // Ignore history API errors
  }
}
