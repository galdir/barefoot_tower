const NICKNAME_KEY = 'barefoot_tower.nickname';
export const MAX_NICKNAME_LENGTH = 12;

export function sanitizeNickname(raw: string): string {
  return raw.trim().slice(0, MAX_NICKNAME_LENGTH);
}

export function loadNickname(): string {
  try {
    return sanitizeNickname(localStorage.getItem(NICKNAME_KEY) ?? '');
  } catch {
    return '';
  }
}

export function saveNickname(raw: string): string {
  const clean = sanitizeNickname(raw);
  try {
    localStorage.setItem(NICKNAME_KEY, clean);
  } catch {
    // Ignore storage errors (private browsing / restricted iframes)
  }
  return clean;
}
