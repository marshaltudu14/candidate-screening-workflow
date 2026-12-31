/** All times are shown in India time, the zone the calling hours are set in. */
const ZONE = "Asia/Kolkata";
const clockFormat = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: ZONE });
const dayFormat = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: ZONE });

export const clockTime = (iso: string) => clockFormat.format(new Date(iso));

export function when(iso: string, now: number): string {
  const sameDay = dayFormat.format(new Date(iso)) === dayFormat.format(new Date(now));
  return sameDay ? clockTime(iso) : `${dayFormat.format(new Date(iso))}, ${clockTime(iso)}`;
}

export function age(iso: string, now: number): string {
  const minutes = Math.max(0, Math.floor((now - Date.parse(iso)) / 60000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "1 day" : `${days} days`;
}
