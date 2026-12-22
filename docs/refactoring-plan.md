# Refactoring the playground

Baseline at `289558d`. The first independent changes cover [Play 2D search](https://github.com/Kaichi-Irie/tpe-playground/issues/166),
[Lab split feedback](https://github.com/Kaichi-Irie/tpe-playground/issues/167) and
[comparison metrics](https://github.com/Kaichi-Irie/tpe-playground/issues/168).
The second pass separates [audio lifetime](https://github.com/Kaichi-Irie/tpe-playground/issues/169) and [SVG geometry](https://github.com/Kaichi-Irie/tpe-playground/issues/170).
The largest longer-term risk is inconsistent Lab state when learners jump
between stages or start another round.

## What changed together at the baseline

| Change a contributor wants to make | Current coupling | Proposed owner |
| --- | --- | --- |
| Change what a seek or sampler switch commits | [Play2D](../src/Play2D.tsx) mixes search, cancellation, GP previews, inspection, SVG and settings callbacks. [Play 3D search](../src/usePlay3DSearch.ts) already separates most of these. | A search hook per page, using [staged publication](../src/seekPlayback.ts) |
| Add a Lab stage or chapter | [StepExplanation](../src/StepExplanation.tsx) coordinates progression, prediction, history, hints, audio, gestures and drawing. Four handlers independently update overlapping state. | Lesson transitions, then independent hooks for browser effects and focused plot components |
| Add a comparison series | [ComparisonPanel](../src/ProgressComparison.tsx) computes metrics inline. [ProgressPlot](../src/ProgressPlot.tsx) knows about `tpe` even when GP is active, plus `random`, `third` and `extraSeries`. | Pure per-run metrics, then one ordered set of display series |
| Change a surface interaction | [Play3DPlot](../src/Play3DPlot.tsx) handles camera input, projection, picking and focus. [Scene preparation](../src/usePlay3DScene.ts) and [painting](../src/drawPlay3DScene.ts) are already separate. | Keep those boundaries. Extract camera gestures only when changing that interaction. |
| Locate an extension point | 149 tracked files directly under `src/`, including tests. The development guide still attributes plot and playback to `App`. | Update the guide with each extraction. Group related files and colocated tests by feature when moving them becomes useful. |

## Dependency rules

1. [App](../src/App.tsx) owns routing, page lifetime and theme. Pages compose controls, search and plots. Settings changes enter through named actions. Components never receive setters for individual sampler histories.
2. Search hooks own committed histories and pending work. They call page adapters and the existing seek coordinator. Plots consume observations, model views and prepared geometry. Pointer and keyboard events express user intent. Pixel coordinates, focus and camera state stay outside search.
3. Adapters own objective evaluation and conversion between trial shapes and engine inputs. Preserve the [model contract](tpe-model.md), fixed-seed ordering, immutable snapshots and proposal history. A rewind truncates trials and proposals together. Keep engines independent of React, objective evaluators and view resolution.
4. Keep direct imports and the existing lazy Lab entry. Introduce a shared function only when both callers have the same semantics. Avoid a universal sampler interface, a new store, new dependencies and a repository-wide rename.

For a new sampler, start with its engine and typed page adapter. Declare page
availability and constraints in [samplers](../src/samplers.ts), then wire its
settings, [share codec](../src/shareSearch.ts), playback, plot and comparison
series. Test seeded replay, unknown values, old links and unsupported states.
Uniform Random is a first-class sampler in Play 2D and Play 3D (#208). GP and CMA-ES links can retain a constraint
so Play 3D can explain why playback is disabled and offer recovery.

## Delivery order

Steps 1–6 are implemented, including [comparison data](../src/ProgressComparison.tsx), the [progress plot](../src/ProgressPlot.tsx) and its [layout](../src/progressPlotLayout.ts). The TPE lesson now composes
[tutorial behavior](../src/useLabGuide.ts), [observation controls](../src/LabObservations.tsx),
[density lanes](../src/LabDensityLane.tsx) and [candidate rendering](../src/LabCandidateLayer.tsx).
Both lanes share [one canvas gesture](../src/useLabStrum.ts) and [one label layout](../src/labObservationLayout.ts).
Keep each subsequent change independently reviewable and reversible.
Keep behavior fixes and performance experiments in separate diffs.

1. **[Extract Play 2D search](../src/usePlay2DSearch.ts).** Add the page-level preview test first. Keep GP preparation and single-step advancement together to preserve trial array identity.
2. **[Separate Play 2D geometry](../src/play2dPaths.ts).** Move `plotLine`, `posteriorPath` and band construction into pure helpers. Test exact rounding, reversed lower bounds, endpoint tangents and empty inputs. Keep scale functions stable across inspection. Move SVG into a plot component only after checking which handlers the tests access.
3. **[Isolate Lab audio lifetime](../src/useLabAudio.ts).** Let `useLabAudio(visible)` own the existing audio instance, enable/pending/error state, visibility subscription, hash-change stop and disposal. Keep gesture-triggered playback synchronous in handlers. The page controls prompt dismissal and focus. Verify rapid hide/show, enable failure, navigation and unmount with [audio tests](../src/labAudio.test.ts) and audible browser checks.
4. **Separate Lab transitions.** Resolve the [prediction disclosure bug](https://github.com/Kaichi-Irie/tpe-playground/issues/164) in its own change before freezing scoring behavior. First test the table below. Extract a pure transition function for history, stage prerequisites and round state. Use distinct actions for the four entry points. Reuse [sampling](../src/labSampling.ts), [missions](../src/labMissions.ts), [prediction](../src/labPrediction.ts) and [stage definitions](../src/labStages.ts). Keep audio, timers, focus and animation commands in React.
5. **Separate Lab guidance and drawing.** Derive guide inputs from committed lesson state. Retire previous hints before recording new ones. Move observation layout and label placement to pure functions, preserving collision order and keyboard targets. Then split observation and candidate layers around the existing [density hook](../src/useLabDensityPlot.ts). Keep playhead position separate from the selected stage. This gives [future chapters](https://github.com/Kaichi-Irie/tpe-playground/issues/88) a concrete pattern without defining a chapter framework now.
6. **[Simplify comparison data](../src/ProgressComparison.tsx) (completed).** First derive metric values, best values and optional feasible counts once per displayed run in [comparison.ts](../src/comparison.ts). Then migrate plot inputs in a separate change to a series list with stable IDs and an explicit current series. Preserve legend versus drawing order, styles, button focus, pinned trials, null infeasible prefixes, relative 2D gaps, absolute 3D gaps and average regret. Keep the inactive-panel early return and 3D alternate-history scheduling.

### Adding GP and CMA-ES lessons

Keep the current split, kernels, density lanes and candidate ranking local
to the TPE lesson. A GP lesson could follow conditioning and acquisition.
A CMA-ES lesson could follow a population and a covariance update across
generations. Neither needs to implement TPE's stages or scoring rules.

When a second lesson lands, give it its own component and reuse the existing
navigation, sound controls or layout where they fit. Keep existing `#lab`
and `#lab?stage=…` links pointing to TPE. Extract a shared lesson interface
only when two working lessons demonstrate the same need.

### Lab transition cases to pin down

| Entry point | History and stage | What distinguishes it |
| --- | --- | --- |
| `startLab` | Load the preset example and jump to Observe | Initial inputs complete, settings retained, completed missions retained |
| `selectPreset` | Replace history and stay in intro if there, otherwise jump to Observe | Stop sound, retain settings and completed missions, invalidate the prediction batch |
| `restart` | Restore original example and intro | Reset settings, hints, predictions, missions and sampling |
| Forward from Evaluate | Append exactly one evaluated trial and return to Observe | Advance round, retain settings, clear split confirmation, kernel placement and sampling |

Also test deep links, backtracking and replay. Stage 3 is an animation
waypoint skipped by navigation. A link to Evaluate must be covered by the
scoring fix. Keep the [Lab and Play handoff](https://github.com/Kaichi-Irie/tpe-playground/issues/87)
separate from public share links, which start at trial zero.

## Performance decisions

Local baseline on Node 22.14.0, macOS arm64. `npm run check` passed 1,074
tests in 65 files, type checking and production build. These measurements
isolate JavaScript work. Browser latency and frame rates were not measured for that baseline; the later progress plot hover sweep is recorded below.

| Operation | Median time | Decision |
| --- | ---: | --- |
| Lab default example, full explanation vs split alone | 0.158 ms vs 0.0007 ms | Simplify the split feedback path before moving Lab transitions |
| Play 2D, format two 501-point density paths | 0.20 ms | Skip absent or hidden curves when separating geometry. Profile before caching. |
| Progress plot, layout and four 200-point step curves | 0.20 ms (p95 0.24 ms) | Keep layout and path formatting uncached; no memoization cache is justified |
| Two-parameter TPE, multivariate pointwise vs shared grid | 5.71 ms vs 2.49 ms | Retain existing shared grid |
| Two-parameter TPE, univariate pointwise vs shared grid | 8.83 ms vs 0.41 ms | Retain existing shared grid |

- **Before Lab extraction.** In `StepExplanation.change`, a gamma-only edit in Split builds an explanation for immediate feedback, sorts twice for sound and builds the explanation again during render. Use the current partition count and one `splitTrials(history, gamma)` result for both feedback and sound. Leave the full fit to render. Preserve winner-dependent paths, especially the prior mission. Check arrow keys, slider, ties, count boundaries, announcements and sound. Avoid inventing a second rounding rule.
- **During comparison cleanup.** In best-gap mode, reuse each best-so-far array for the scoreboard and gap calculation. Preserve finite-value checks and the positive-minimum guard for relative values. Avoid repeated slicing when a series is already the displayed prefix. Test rewind, an unavailable alternate run and a prefix with no feasible trial.
- **During Lab layout extraction.** [Observation layout](../src/labObservationLayout.ts) indexes kernels by trial ID when the model changes. Each animation frame projects the resulting list in history order. A local projection probe with 100 observations and an unchanged fit took about 0.061 ms per frame before extraction and 0.001 ms afterward. With 10 observations the difference was about 0.001 ms. These timings exclude label placement, rendering and model updates.
- **After comparison extraction.** An isolated Vite SSR measurement of `progressPlotLayout` and four 200-point `progressPath` step curves on Node 22 / macOS arm64 (100 warmups, 31 × 20-call batches) took a median 0.20 ms and p95 0.24 ms. In a foreground production preview of Play 3D with 200 trials × 4 series (TPE, CMA-ES, GP and Random), all 60 pointer positions swept across the SVG plot updated responsively: `mouse.move` median 12 ms / p95 14 ms, and move plus DOM inspection readout median 17 ms / p95 22 ms. Hover re-renders only `ProgressPlot`, without recomputing `ComparisonPanel` metrics. Keep layout and path formatting uncached; no memoization cache is justified. Keep the hover fraction because a stationary pointer must track the rescaled axis across trial 10 → 11.
- **Leave intact.** GP training versus scoring reuse, the shared prediction lattice, worker cancellation, hidden 3D layers, canvas rendering, deferred scenes and Lab density sampling already have dedicated paths. No additional worker, global cache or renderer rewrite is proposed.

### Repeating the measurements

- Run `npm ci` and `npm run bench:model` for the two grid rows. See [the benchmark protocol](../benchmarks/README.md) for the 200-observation, seed-42, 31 × 31 fixture and browser scenarios.
- For the Lab probe, use the Vite SSR build of [explanation](../src/explanation.ts) and [oneParamTpe](../src/oneParamTpe.ts). Vary only gamma via `fractionForCount(i, 10)` for counts 1–9 on `fixedExample` with `explanationDefaults`. Compare `buildExplanation(...).partition.good.length` and `splitTrials(...).good.length`. All nine counts matched. Alternate order, ten sweeps per batch, discard five batches and take the median per call over 31 more.
- The path probes used temporary copies of the formatters with deterministic synthetic curves, fixed scales, two decimal places and a checksum. Each used 100 warmups and 31 batches of 20 calls. Treat these as sizing estimates. Rerun with extracted helpers and actual histories before claiming improvements.
- For the projection probe, cycle through the fixed example with unique trial IDs and add `0.001 * i` to each x coordinate, starting at index zero. Fit once with default settings. Compare the original per-frame good-ID set and kernel search with projection using precomputed facts. Check equal output for 60 positions from Kernels toward Density, then alternate 1,200-call batches, discard five warmup batches and take the median of 31.
- For a performance PR, alternate baseline and candidate production builds in the same foreground browser at equal viewport and DPR. Record interaction, trial count, median and p95 frame gaps and the relevant work count. Check output equivalence and discard optimizations whose gains are indistinguishable from run variation. Avoid timing thresholds in CI.

## Review and rollout

Run focused tests, then `npm run check` per PR. Use [the playback checklist](development.md#playback-regression-checks)
in production preview for changes to effects. The server-rendered tests
exercise markup and selected callbacks. They cannot validate timer cleanup,
focus, browser audio or worker lifetime. Check keyboard and pointer input,
light and dark themes, and narrow and desktop layouts for UI extractions.
For 3D, inspect painted canvas output alongside focusable SVG targets.

Keep CSS import and cascade order stable, including lazy Lab styles. Land
the [CSS syntax guard](https://github.com/Kaichi-Irie/tpe-playground/issues/165)
before splitting stylesheets. Include moved files in [type scale coverage](../src/typeScale.test.ts)
and compare the emitted CSS before and after a mechanical move.
