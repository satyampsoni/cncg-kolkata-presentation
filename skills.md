---
name: technical-talk-deck-design
description: Visual design rules for interactive, browser-based technical talk decks (a fixed 16:9 canvas, animated diagrams, simulators and a live demo that mirrors the slides). Use when designing, restyling or reviewing slides or the demo UI for a conference or meetup talk. Covers layout, type, colour, motion, data visuals, interaction and the demo screen. Design only, not content or speaking script.
---

# Technical talk deck: design

The look this produces is calm, precise and editorial: mostly black on white, generous space, one meaningful colour code, and diagrams that explain instead of decorate. If a slide could pass for a generic AI-generated template, it's wrong.

## 1. Principles

1. **One idea per slide.** The title states the idea, the visual proves it, and a single takeaway line says why it matters. Remove anything that doesn't serve that idea.
2. **Colour carries meaning, never decoration.** Every colour on screen maps to one concept, and that mapping is the same on every slide and in the demo.
3. **The demo is part of the deck.** It uses the same colours, type, terms and diagram shapes as the slides, so the audience recognises what they were taught.
4. **Show honesty visibly.** Illustrative values are labelled as illustrative and measured values as measured (with a date) on the slide itself, in a small footnote.
5. **Readable from the back row.** If it isn't legible at a 1600 × 900 canvas viewed from 15 metres, it's too small.

## 2. Canvas and layout

- A fixed **1600 × 900** canvas, scaled to fit the window (letterboxed). Design in canvas pixels and never reflow to the window.
- Slide padding: **64px top, 88px left and right, 72px bottom**.
- A fixed anatomy, top to bottom:
  1. **Eyebrow row:** the section name on the left (16px, grey) and the slide number on the right (mono, grey).
  2. **Title:** 48px, weight 600, letter-spacing −0.02em, one line where possible. Phrase it as a question or a claim.
  3. **Lede** (optional): 24px, grey, at most 2 lines, max-width about 1300px.
  4. **Body:** the visual. Usually a 2-column grid: the visual takes 60–65%, controls and explanation 35–40%.
  5. **Takeaway or question** (21px), then a **footnote** (15px, #737373) at the bottom.
- Space comes from a few gap sizes (8, 12, 16, 24, 32, 48). Align everything to a shared left edge.
- Keep a few slides **bare** (the title, closing and thank-you slides): no chrome, a large type statement, lots of white space.
- Never let text collide with the page number or footer. Check every slide at the actual canvas size.

## 3. Type

- **Sans:** a characterful but quiet grotesk for everything (here, the stack `"RoundHog", -apple-system, Inter, "Segoe UI", Roboto, sans-serif`). Check the font's licence: if you can't redistribute it, don't bundle it. Put it first in the stack and rely on a good system fallback.
- **Mono:** Source Code Pro (400/500/600) for code, numbers on axes, durations, JSON, span names, kbd keys and slide numbers.
- **Scale (canvas px):** title slide 86 · slide title 48 · big numbers 32–40 · lede 24 · takeaway 21 · body 16–18 · labels and footnotes 14–15. Nothing below 13.
- **Panel labels:** 14px, uppercase, letter-spacing 0.08em, grey, weight 500, above every panel and chart.
- Two weights do the work: 400 and 600 (500 for UI). No italics except for a coined term on first use.
- Write numbers with units and thousands separators (2,493 tokens, 8.63 s, 120 ms) and align figures in tables to the right.

## 4. Colour

The base is near-black ink (#111) on white, greys for hierarchy (#404040 body, #737373 secondary, #a3a3a3 tertiary, #e5e5e5 lines, #f5f5f5 fills). On top of that, one semantic code, defined once as CSS variables:

| Role | Strong | Tint (fill) | Line | Used for |
|---|---|---|---|---|
| Model / GPU | `#1d4ed8` | `#eff4ff` | `#bfd0fb` | inference, model requests, "think" steps, tokens |
| CPU work | `#b45309` | `#fff8eb` | `#f5cf8f` | agent runtime, MCP server, tools, "act" steps (lighter amber `#e3a23f` for a second CPU tier) |
| External systems | `#047857` | `#ecfaf3` | `#a7e3c8` | Kubernetes API, databases, Prometheus, SaaS |
| Observability | `#6d28d9` | `#f5f0ff` | – | OpenTelemetry, metrics, tracing stack |
| Network | grey hatch (135°, #a3a3a3 / #e5e5e5) | | | network I/O, protocol overhead |
| Problem | `#b91c1c` | red hatch | | only the fault: an injected delay, a throttled service, a failure |

Rules:
- **Introduce the code once** (here, on the "GPUs think, CPUs act" slide) with a legend, then use it everywhere without re-explaining. Every chart still gets a small legend with swatches.
- Use **tints for areas and strong colours for marks and text**. A box is tint plus line; a bar or dot is the strong colour.
- **Red is reserved.** If red appears, it must be the thing the audience should look at.
- No gradients, glows, neon, drop shadows or emoji. No second accent colour for "branding". The primary button is black, not coloured.
- Dark mode: author light values only and flip with `filter: invert(1) hue-rotate(180deg)` on the slide container. Re-invert images and QR codes, and check the hues survive the flip.

## 5. Components

- **Panel:** 1px #e5e5e5 border, radius 12–14px, padding 18–28px, panel label on top. No shadows.
- **Concept box** (a pod, server or node pool): tint background, 1px line colour, radius 8–10px, title 18px weight 600, mono metadata line underneath.
- **Buttons:** the primary is black with white text, radius 8px. The secondary ("subtle") is white with a #dcdcdc border; its "on" state uses the GPU tint. Use icons only with labels (lucide, 16px).
- **Segmented toggle** for switching views ("By resource / As one timeline"): two to three options, the selected one white on a grey track.
- **Sliders:** a thin grey track, a thumb in the colour of what it drives (blue for inference traffic, amber for tool traffic), with the label on the left and the live value on the right in large type plus a small unit.
- **Stat tile:** swatch, a big number (32–40px), a label underneath. Keep a row to four tiles.
- **Pills/chips:** radius 999px, a 1px border, 15–16px, for lists of concerns (rate limits, backpressure…).
- **Code/JSON:** mono 14–15px on #f6f6f6, radius 8px, with the key fields highlighted in the semantic colour (for example, `_meta.traceparent`).
- **kbd keys:** mono 14px, a 1px border and a 2px bottom border, for keyboard hints.
- **Footnote:** 15px grey, always present when numbers are shown: "Illustrative …" or "Measured: …, date, setup".

## 6. Data visuals

- **Timelines and waterfalls** are the core visual: one row per span, a name column in mono, bars on a shared time axis with ticks in mono, and the duration label right after the bar (never on top of a dark bar).
- A bar's colour is its kind (model, runtime, server, external, protocol); a red hatch overlays an injected or faulty portion.
- **Split bars** for "where did the time go": one horizontal 100% bar plus a legend with absolute numbers.
- **Before/after bars** for growth (for example, context per request): the repeated part as a tint, the new part as a strong colour, with the total right-aligned in big type.
- **Flow diagrams:** boxes plus arrows (SVG), drawn step by step in reading order. Arrowheads are small, and lines are 1.5px grey unless they carry a concept colour.
- Show the **critical path** on demand with a toggle: dim everything else to 25–35% opacity instead of adding new colour.
- Prefer a few labelled values over gridlines. Charts need no titles, because the panel label does that job.

## 7. Motion

- framer-motion. Elements enter with **opacity 0 → 1 and y 14 → 0 over 0.6 s**; small UI changes take 0.25–0.35 s. Stagger sequential items by 0.1–0.4 s.
- Animation shows causality: a request travels, a bar grows as time passes, a queue fills. Never animate for decoration.
- Each animated slide runs once on entry, then offers a **Play again** button. Pressing R replays the slide.
- Sequences that teach (such as the agent loop) advance on a click or key press, so the presenter controls the pace.
- Respect `prefers-reduced-motion` (set it globally in CSS): jump to the final state.

## 8. Interaction

- The whole deck is keyboard driven: ← → and Home/End to navigate, R to replay, O for the overview grid, G to go to a slide, P (or N) for the presenter window with notes, T for the timer, B for the light/dark theme, F for fullscreen, D to open the demo, ? for help. Show the keys in a help dialog, not on the slides.
- Interactive slides (poll, quiz, simulator, sliders) work with a mouse and finish in under 60 seconds.
- Put controls on the right or under the visual, never on top of it. The visual updates live as the control moves.
- Hover and click reveal details (a span's attributes, a segment's label) in a fixed detail area, never in floating tooltips that cover the data.
- Chrome around the canvas: a thin top bar (section · event name), a bottom bar (slide x / N, section, icon controls, prev/next) and a thin progress line. All grey, all quiet.

## 9. The demo screen

- **Mirror the talk's structure in the layout.** For an agent demo: left, the agent loop (prompt → discover → think → act → answer); middle, the summary split bar and the trace waterfall; right, the detail of the selected step.
- **The same colour code** as the slides: blue for model requests, amber for runtime and MCP server spans, green for Kubernetes API and Prometheus, grey for protocol setup, red only for the injected fault.
- Every step's detail links back to **the slide that explained it** ("Slide 6 · What actually happens during an MCP call?").
- Show raw evidence, such as the exact JSON-RPC request and the trace ID, instead of paraphrased summaries.
- A command bar holds the question, the experiment cards (A/B, each with a one-line description) and a Run button. Number keys select experiments, Enter runs, ↑/↓ walk through the steps.
- **Live and Replay** have the same UI. Replay states the recording date. A status dot shows "cluster connected" or "replay only".
- A footer line states the security posture (read-only, no secrets) and the measurement caveat (API latency, not GPU time).

## 10. Avoid

- Rainbow palettes, competing accent colours, gradient headers, glassmorphism, emoji bullets, stock illustrations.
- Bullet-point slides with more than three bullets, and paragraphs on slides (put them in the speaker notes).
- Decorative 3D, perspective tilts, parallax.
- Numbers without a unit, a source or an "illustrative" label.
- A demo that looks like a different product from the slides.

## 11. Review checklist

- [ ] Each slide has one idea, a claim or question title, and at most one takeaway line.
- [ ] Every colour maps to the code; red appears only where something is wrong.
- [ ] Every chart has a legend; every number has a unit and a footnote (illustrative or measured, with a date).
- [ ] Nothing is under 13px; titles are on one line; nothing overlaps the page number or footer.
- [ ] Animations run once, can be replayed, and respect reduced motion.
- [ ] Light and dark themes both read well; images and QR codes aren't inverted.
- [ ] The demo uses the same colours, terms and shapes as the slides, and links back to them.
- [ ] Screenshot every slide at 1600 × 900 and look at them side by side for consistency.
