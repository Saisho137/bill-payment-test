/**
 * Web Storage can throw (private mode, blocked site data, quota). Every access goes through
 * here so a storage failure degrades a convenience instead of breaking the app.
 */
export function readItem(storage: Storage, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

export function writeItem(storage: Storage, key: string, value: string | null): void {
  try {
    if (value === null) {
      storage.removeItem(key);
    } else {
      storage.setItem(key, value);
    }
  } catch {
    // Not persisted: the in-memory state still applies for this visit
  }
}
