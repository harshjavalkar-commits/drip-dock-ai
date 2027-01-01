/** A web address as someone types or pastes it, or null when it isn't one. Adds https:// if left out. */
export function shopLink(text: string | null | undefined): string | null {
  const typed = text?.trim();
  if (!typed || /\s/.test(typed)) return null;
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(typed) ? typed : `https://${typed}`);
    const real = /^https?:$/.test(url.protocol) && /^[^.].*\.[a-z\d-]{2,}$/i.test(url.hostname);
    return real && !url.username ? url.href : null;
  } catch {
    return null;
  }
}
