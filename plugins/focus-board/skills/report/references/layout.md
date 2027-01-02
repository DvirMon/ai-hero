# Layout rules for report pages

Information design: the page must be readable in 5 seconds at the top
and complete when opened. Concepts: visual hierarchy, chunking,
scannability, Gestalt grouping, low cognitive load, overview first and
details on demand.

## Hierarchy

- One dominant element per screen: the verdict. Title 28-32px, verdict
  20-22px, body 15-16px, labels 12-13px. Use weight and colour before size.
- Bold lead words at the start of each item. The eye reads the left edge.
- Body text: max 70 characters wide, max 3 lines per paragraph.
- Whitespace separates groups. Use cards, not horizontal rules.

## Chunking

- Groups of 3-5. More than 7 items: show 5, fold the rest.
- Every card: a title, one line of why it matters, one action or status.
- One idea per sentence, 20 words at most. No paragraph longer than 3 lines.

## Colour carries meaning

| Colour | Meaning |
|---|---|
| Red | Blocked, failing, risk |
| Amber | Needs a decision, warning |
| Green | Done, verified |
| Blue | In progress, info |
| Grey | Skipped, not checked, neutral |

Never rely on colour alone: every chip has a word and an icon character.
Contrast 4.5:1 or better in light and dark. Define colours as tokens on
`:root` and redefine them for dark mode.

## Content to visual

| Content | Show as |
|---|---|
| Ranked findings | Cards with a severity chip, most severe first |
| One key number | Stat tile: big number, small label, small delta |
| Trend over time | Sparkline or line chart |
| Parts of a whole | One stacked bar, not a pie with more than 4 slices |
| Options compared | Table, recommended row highlighted, 3-5 columns |
| Before and after | Two columns side by side |
| Steps, flow, cause chain | Inline SVG diagram, 3-7 nodes, labels on the nodes |
| Status of many items | Compact table with status chips, sortable by severity |
| Long reasoning | `<details>` with a one-line summary |
| Sources and evidence | Collapsed list with link and one-line claim |
| Code or logs | Collapsed `<pre>`, monospace, copy-friendly |

A chart only when it answers a question text cannot. No decoration, no
3D, no gradients on data. Label values directly, not with a legend hunt.

## Collapsing

- Each `<details>` summary says what is inside and the count:
  "Options considered (4)", not "More".
- Keep the closed page under about two screens at phone width.
- Everything the reasoning used is inside a collapsed section. The user
  must be able to audit the verdict without asking again.

## Page mechanics

- Single HTML file, inline CSS, no external scripts unless a chart needs
  one (load only from cdnjs.cloudflare.com, exact version).
- 16px side gutter, no horizontal page scroll at 360px width.
- Works in light and dark mode. Body has an explicit background.
- Keyboard reachable: `<details>` and links only, no scripted widgets.
- `<title>` is a 2-4 word name in sentence case, not "Report: ...".
