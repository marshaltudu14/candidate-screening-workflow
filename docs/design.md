# Design system: recruiter dashboard

For recruiters and HR leads who open the app several times a day, often on a phone, to clear what needs them.
Calm, dense, readable. Use only the names and values below. There is no logo or brand: the header is plain text,
"Candidate screening".

## 1. Thesis

A quiet, monochrome business tool: white, thin light-grey borders, generous space, black primary buttons, and
**colour only in small status dots, icons and charts**. Bright orange means "needs you", green means done, red
means stopped. Status words are near-black on white or neutral grey.

**Light only**, on every device. **No blue anywhere** (also no cyan, teal, indigo or violet), **no brown, mustard,
amber or cream**: accent, links, focus, charts, statuses, banners, native form controls. No gradients, glow or glass.

## 2. Colour tokens

`web/src/app/styles/tokens.css`. Light only: `color-scheme: light` in CSS and the page meta, no dark tokens.

```css
:root {
  color-scheme: light;
  --bg: #FFFFFF;        --surface: #FFFFFF;     --surface-2: #F3F3F3;
  --line: #E5E5E5;      --line-strong: #8A8A8A;
  --text: #171717;      --text-2: #595959;
  --action: #000000;    --on-action: #FFFFFF;   --action-hover: #2E2E2E;
  --signal: #F25C05;    --on-signal: #000000;
  --good-fg: #15803D;
  --stop-fg: #C81E1E;   --on-stop: #FFFFFF;
  --bar: #525252;       --track-empty: #E5E5E5;
  --scrim: rgb(0 0 0 / .4);
}
a { color: var(--text); text-decoration: underline; text-underline-offset: 3px; }
:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; }
input, select, textarea, progress { accent-color: var(--action); }
::selection { background: var(--signal); color: var(--on-signal); }
```

Map them in Tailwind (v4 `@theme inline`, `--color-bg: var(--bg)` and so on) and switch off the default palette
(`--color-*: initial`) so no blue utility can be used.

Contrast on white: body text 17:1; secondary text 7:1; red 5.7:1; green 5:1; input borders 3.4:1. `--signal` is for
dots, icons and edges (3.3:1), never for text. Hover is `--surface-2`; disabled is `--text-2` on `--surface-2`.

## 3. Type

`Noto Sans` and `Noto Sans Devanagari` (call language Hindi), loaded with `next/font` so the static demo makes no
font requests. Weights 400, 600. Numbers in tables, stats, timers: `tabular-nums`. Hindi text carries `lang="hi"`.

| Role | size / line (px) | weight |
|---|---|---|
| Stat number | 32 / 40 | 600 |
| Page title (h1) | 24 / 32 | 600 |
| Section title (h2) | 15 / 24 | 600 |
| Body, table, buttons | 14 / 20 | 400 (buttons 600) |
| Reading text (resume evidence, transcript) | 16 / 26 | 400 |
| Label, chip, caption | 12 / 16 | 600 |

Inputs are 16px below 640px (stops phone zoom). Sentence case; no all-caps.

## 4. Layout

Unit 4px. Spacing: 4, 8, 12, 16, 24, 32, 48. Radius: 8 buttons, inputs and boxed text; 12 cards and dialogs;
10 the select list and toasts; 6 list options and rows; 4 the data end of a bar; full for chips and pills.
One container, max 1200px, centred beside the sidebar; side padding 32 (16 small). Breakpoints: `sm` 640, `lg` 1024.
Controls 36px high on wide, 44px below `lg`. No sideways page scrolling.

**Shell.** `lg` and up: 232px white sidebar with a right border: brand mark, Upload button, grouped nav
(Workspace: Overview, Openings, Candidates; Manage: Settings), active item filled grey. A slim top bar over the
content (section name; signed-in name and Sign out). Below `lg`: the top bar carries the brand mark and a bottom tab
bar (Overview, Openings, Upload, Candidates, Settings). The demo adds a slim neutral strip above everything.

**Page header**: title, one line of description, actions on the right, one primary button. Every page has the same
header and the same left edge.
**Cards** (`ui/Card`): title and description above a divider. **Forms**: a 720px column under the header, on the
page's left edge, grouped in cards, related short fields side by side, a footer bar with Cancel and Save on the right. Skills are tags
in one input (`openings/SkillsInput`). **Tabs and step filters** are pills; the chosen one is black.

| Page | Wide (`lg`) | Small |
|---|---|---|
| Overview | "Needs you" table, calls in progress card, four stat cards (needs you, calls in progress, shortlisted, candidates), funnel beside outcomes | the same order, two stat cards a row |
| Openings | table in a card; create/edit cards Role, Skills, Screening filters, Call script, Questions | stacked rows; save bar after the last card |
| Upload | centred dialog, max 720px; no opening chosen unless one is being viewed; earlier uploads folded under the newest | "Choose files" button instead of drop wording |
| Candidates | card with step chips and filter toolbar, table (name, opening, status, track, age, action), 25 a page | rows: name, status on its own line, track, age; one Filters button (step, opening, sort) |
| Candidate detail | reasons, answers, calls (8) beside one card with status, track, details and actions (4, sticky): next step, other choices, then destructive | card first, actions in a bottom bar |
| Settings, Sign in | cards in the 720px column; sign in is a small centred card | stacked |

Narrow cards (calls in progress) put name and opening on their own line, status and age below. An opening's own
candidate table has no Opening column.

Order "Needs you" by longest waiting first and show the age on each row.

## 5. Surface and motion

Flat: 1px `--line` borders, no shadow on cards. Only dialogs and toasts get `0 8px 24px rgb(0 0 0 / .18)`.
Headline counts are stat cards with a small coloured dot.

Motion (framer-motion) only when data changes. Durations 120ms (chip), 200ms (rows, segments), 260ms (sheet);
ease `[0.2, 0, 0, 1]`; no springs, bounce, count-ups, page transitions or load-in animation.

| Change | Motion |
|---|---|
| Status changes | chip cross-fades; track segment fills left to right |
| Row enters or leaves a list | fade plus 8px; neighbours reposition (`layout`) |
| Chart value changes | bar width eases |
| Call is live | dot in the Calling chip pulses opacity, 1.6s |

Never block a click on an animation, and never move a row under the pointer: queue updates to "Needs you" while it
is hovered or focused. Reduced motion: wrap in `<MotionConfig reducedMotion="user">`, set durations to 0, and
disable the CSS pulse with `@media (prefers-reduced-motion: reduce)`. The words still say what is happening.

## 6. Signature: the Track

Four equal segments in order, **Read, Matched, Called, Shortlisted**, 6px high, 3px gaps, rounded ends. It shows
where a candidate stands and where they stopped.

- Done: `--bar`. All four done (shortlisted): all `--good-fg`.
- Current and running: `--action`.
- Waiting for the recruiter: `--signal` at the step that waits.
- Stopped (do not call, unreachable): `--stop-fg` at that step; not matched: `--text-2` at Matched.
- Not reached: `--track-empty`.

Rows show it 96px wide without labels, with `aria-label` such as "Called, waiting for you". Candidate detail
shows it full width with the four labels and the time under each. Rows that need a person also get a 4px
`--signal` left edge. This is the only decorative-looking element in the product.

## 7. Candidate statuses

Always icon plus words, never colour alone. One icon set (lucide). One map in `web/lib/status.ts`.

| Label shown | Tone | Icon | Track stops at |
|---|---|---|---|
| Reading | quiet, outlined | loader (static) | Read |
| Could not read | need | file-x | Read |
| Already uploaded (file result only) | quiet | copy | none |
| Check | need | circle-help | Matched |
| Matched | good outline | check | Matched |
| Not matched | quiet | minus | Matched |
| No phone number | need | phone-missed | Called |
| Not queued | quiet | pause | Called |
| Queued | ink outline | clock | Called |
| Calling | ink fill (`--action`) with pulse dot | phone | Called |
| Call later, with time | quiet | calendar | Called |
| No answer, attempt 2 of 3 | quiet | rotate-cw | Called |
| No call result | need | triangle-alert | Called |
| Wants a person | need | hand | Called |
| Check answers | need | circle-help | Shortlisted |
| Unreachable | stop outline | phone-off | Called |
| Do not call | stop | ban | Called |
| Shortlisted | good fill (`--good-fg`, `--on-good`) | check-check | complete |

Every chip is near-black text with a `--line` border on white (`--surface-2` for quiet). The tone colours the icon
only: need = `--signal`, good = `--good-fg`, stop = `--stop-fg`, quiet = `--text-2`, ink = `--text`. The "Tone"
column above names that colour; no chip is filled. A status a recruiter set adds "Set by Asha, 11:02" beside it.

## 8. Charts

Two bar charts drawn with Recharts, one small chart per row; horizontal, so labels fit on a phone.

- **Funnel** "Candidates by step": Uploaded, Read, Matched, Called, Shortlisted. All `--bar`, last bar
  `--good-fg`. Each row: name, bar, count, and share of uploaded in `--text-2`.
- **Call outcomes**: counts calls, one row each, fixed order: Completed (`--good-fg`), Needs follow-up (`--signal`),
  No answer or later (`--bar`), Declined (`--stop-fg`). Count and percent on every row, so no legend and no donut.
- Bars 16px high, 4px rounded at the data end, one shared scale per chart, 8px row gap. Zero shows "0" and no bar.
- A row links to Candidates only when the list can show exactly what it counts (Uploaded, Shortlisted), with a
  hover and focus state; the other rows are plain. The visible numbers are the table view.
- Green and red are hard to tell apart for some readers, so a row is always identified by its label. Never put
  these colours in a stacked bar or a pie.

## 9. Components

Under `web/components/`, one file each:
`shell/AppNav`, `shell/DemoStrip`, `shell/PauseCalling`;
`ui/Card`, `ui/StatCard`, `ui/Button` (primary black, secondary outlined; a destructive act is outlined with red
text on the page and filled `--stop-fg` in the dialog that confirms it), `ui/Field`, `ui/Sheet`, `ui/ConfirmDialog`,
`ui/Toast`, `ui/Pagination`, `ui/States` (empty, loading, error, no permission);
`candidate/StatusChip`, `candidate/Track`, `candidate/CandidateList`, `candidate/Reasons` (criterion, met or not,
resume line quoted), `candidate/CallSummary` (answers, transcript), `candidate/Actions`;
`overview/NeedsYou`, `overview/LiveCalls`, `overview/Funnel`, `overview/CallOutcomes`;
`openings/OpeningForm`, `upload/FileDrop`, `upload/FileResults`.

Loading is a static skeleton in `--surface-2`, no shimmer.

## 10. Words

Plain, short, about what to do. Buttons name the act: "Upload resumes", "Move to Matched", "Queue a call",
"Shortlist", "Mark not matched", "Do not call", "Pause calling", "Export shortlist".

| Case | Text |
|---|---|
| Nothing needs you | "Nothing needs you. New items appear here." |
| No openings | "No openings yet. Create one to start uploading resumes." |
| No filter results | "No candidates match these filters." + "Clear filters" |
| Unreadable file | "We could not read this file. Upload a clearer copy, PDF or DOCX." |
| Upload confirmation | "These candidates have agreed to be contacted about this job." |
| Save or load failed | "That did not save. Try again." |
| Changed by someone else | "Ravi changed this candidate just now. Reload to see it." |
| No permission | "Sign in to see candidates." |
| Demo strip | "Demo with invented people. No real calls are made." |

Toasts confirm the result: "Moved to Matched". Destructive acts (delete, do not call) name the person and ask once.
Never show scores' inner workings, model or provider names, or status codes.

## 11. Do and do not

- Do keep one primary button per view, and show why (reasons and resume line) beside every match result.
- Do check every page wide and small, keyboard only, and with reduced motion, on a dark-mode device too (it must
  stay white).
- Do not add a dark theme. Do not use brown, amber or cream, blue, gradients, glow, emoji, icon-only actions without a label, or colour as the only cue.
- Do not add charts, cards or motion that answer no recruiter question.
