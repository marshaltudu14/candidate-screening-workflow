/** Only an address inside this app is followed after sign-in. */
export const safeNext = (next: string | null) =>
  // Browsers drop tabs and line breaks from addresses, which would turn "/\t/host" into another site.
  next && /^\/(?![/\\])/.test(next) && !/[\u0000-\u001f\u007f]/.test(next) && !next.startsWith("/login") ? next : "/";
