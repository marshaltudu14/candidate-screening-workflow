/** The list the recruiter came from, for "Next" on the candidate page and for going back. */
import { read, write } from "./storage";

const QUEUE = "screening-queue";

export function rememberQueue(ids: string[]) {
  write("sessionStorage", QUEUE, JSON.stringify({ ids, from: location.search, path: location.pathname }));
}

export function recallQueue(): { ids: string[]; from: string; path: string } | null {
  try {
    return JSON.parse(read("sessionStorage", QUEUE) ?? "null");
  } catch {
    return null;
  }
}
