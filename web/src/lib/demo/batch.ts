/** The sample pile behind "Add sample resumes". Nothing is read from the visitor's computer. */
import { person, samplePhone, type BatchItem, type DemoOpening, type DemoState, type Script } from "./fixtures";

type Line = [name: string | null, digits: number, level: number, script: Script, kind?: "duplicate" | "unreadable" | "no_phone"];

const LINES: Line[] = [
  ["Priya Das", 50, 2, "pass"],
  ["Aman Saxena", 2, 2, "miss"],
  ["Nisha Kapoor", 3, 2, "no_answer"],
  ["Varun Reddy", 4, 2, "busy_once"],
  ["Sneha Kulkarni", 5, 2, "later"],
  ["Harish Menon", 6, 2, "wrong"],
  ["Gauri Shah", 7, 2, "not_interested"],
  ["Yusuf Sheikh", 8, 2, "dnc"],
  ["Divya Krishnan", 9, 2, "person"],
  ["Sachin More", 10, 2, "failed"],
  ["Bhavna Sen", 11, 2, "no_result"],
  ["Kiran Thomas", 51, 1, "pass"],
  ["Mohit Arora", 52, 0, "pass"],
  ["Rekha Nambiar", 99, 2, "pass", "no_phone"],
  ["Priya Das", 50, 2, "pass", "duplicate"],
  [null, 98, 0, "pass", "unreadable"],
];

export function sampleBatch(state: DemoState, open: DemoOpening, uploadId: string): BatchItem[] {
  const used = new Set(state.candidates.map((c) => c.phone));
  const free = (wanted: number) => {
    let n = wanted;
    for (let tried = 0; tried < 100 && used.has(samplePhone(n)); tried += 1) n = (n + 1) % 100;
    used.add(samplePhone(n));
    return samplePhone(n);
  };
  const names = new Set(state.candidates.filter((c) => c.opening_id === open.id).map((c) => c.name));
  return LINES.map(([name, digits, level, script, kind], index): BatchItem => {
    const filename = name ? `${name.replace(/ /g, "_")}_resume.pdf` : "scan_0107.pdf";
    const fileId = `${uploadId}-f${index + 1}`;
    if (kind === "duplicate" || (name && names.has(name))) return { fileId, filename, person: null, kind: "duplicate" };
    const phone = kind === "no_phone" || kind === "unreadable" ? null : free(digits);
    const who = person(open, `${uploadId}-c${index + 1}`, name, phone, level, state.clock);
    who.script = script;
    if (kind === "unreadable") who.unread = true;
    return { fileId, filename, person: who, kind: kind === "unreadable" ? "unreadable" : "added" };
  });
}
