const TOKEN_KEY = 'nb_internal_token';

export function getInternalToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setInternalToken(token: string | null | undefined): void {
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, token);
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function clearInternalToken(): void {
  setInternalToken(null);
}

export function getInternalAuthHeaders(extra?: Record<string, string>): Record<string, string> {
  const token = getInternalToken();
  return {
    ...(extra || {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}
