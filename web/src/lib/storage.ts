/** Browser storage that may be blocked or full: a failure only loses a convenience. */
type Kind = "sessionStorage" | "localStorage";

export function read(kind: Kind, key: string): string | null {
  try {
    return globalThis[kind]?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

export function write(kind: Kind, key: string, value: string): void {
  try {
    globalThis[kind]?.setItem(key, value);
  } catch {}
}

export function remove(kind: Kind, key: string): void {
  try {
    globalThis[kind]?.removeItem(key);
  } catch {}
}
