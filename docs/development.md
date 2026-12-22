# Development and model notes

See the [README](../README.md) for an overview and planned features.

## Local development

Node.js 22.12+ and npm are required.

```sh
npm ci
npm run dev
```

Open http://127.0.0.1:5173/tpe-playground/.

For sound development, open [the dedicated audition pane](../sound-preview.html) at
http://127.0.0.1:5173/tpe-playground/sound-preview.html. It uses the Lab's own
synthesis and playback code. Every Lab sound is in C major:

- Split γ: a ratchet click per good-count step, slightly higher when the divider
  moves up and lower when it moves down; a confirming tap is neutral.
- Kernel: a soft "pop" on a C-major triad tone (C4–E5) chosen by the observation's x.
- Bandwidth h: a muted wooden note on C-major pentatonic notes (C3–C5), higher for narrower h.
- Roll the dice: a low claves tap, C4 → E4.
- Prior α: a warm pad chord built from C3 (C3, G3, C4, E4, G4) as α grows. Drag or
  hold an arrow key to sustain it; release to fade out. Button and assistive-technology
  edits fade after inactivity.

Adjust volume on your device. This separate entry point is excluded from production builds.

## Checks

```sh
npm run check
```

Runs TypeScript checking, numerical tests and a server-rendered React smoke test, and the production build. The smoke test checks page content, not browser behavior. Individual commands: `npm run typecheck`, `npm test`, `npm run build`. Use `npm run preview` to serve the production build locally.

## Deployment

GitHub Actions tests and builds pull requests. Pushes to `main` deploy `dist/` to GitHub Pages. Set repository Settings → Pages → Source to GitHub Actions.

Public URL: https://kaichi-irie.github.io/tpe-playground/

Vite's base path is `/tpe-playground/`. No backend, external fonts, or API credentials are required.

Keep secrets and personal data out of the source and examples. Environment variables exposed to frontend code (such as `VITE_*`) can be read in browser assets and cannot store secrets. If a credential is exposed, revoke or rotate it first; removing it from Git does not invalidate it.

See [CI and Pages protection](../docs/ci-security.md) for workflow permissions,
required PR checks, repository settings, and publication verification.

See [AGENTS.md](../AGENTS.md) for repository conventions, PR checks, and agent boundaries.

## References

The site's References section links to the papers behind the current single-objective TPE explorer:

- James S. Bergstra, Rémi Bardenet, Yoshua Bengio, and Balázs Kégl. [Algorithms for Hyper-Parameter Optimization](https://proceedings.neurips.cc/paper/2011/hash/86e8f7ab32cfd12577bc2619bc635690-Abstract.html). NIPS, 2011. Original TPE paper.
- Shuhei Watanabe. [Tree-Structured Parzen Estimator: Understanding Its Algorithm Components and Their Roles for Better Empirical Performance](https://arxiv.org/abs/2304.11127). arXiv:2304.11127, 2023. Review and empirical study of TPE algorithm components.

## Structure

- [App](../src/App.tsx) owns routing and theme. Play 2D and the Lab stay mounted after the first visit. Play 3D unmounts when you leave it, and App keeps its committed run, settings, comparison, view mode, layers, camera, Top pan and zoom, and height scale for the next visit. Pending seeks, autoplay, drafts, overlays and in-progress drags are dropped. A settings link starts a fresh Play 3D run at trial zero, including when revisited with the browser Back button.
- [Play 2D](../src/Play2D.tsx) and [Play 3D](../src/Play3D.tsx) compose the plots, settings and guides. Their [2D](../src/usePlay2DSearch.ts) and [3D](../src/usePlay3DSearch.ts) search hooks own playback, sampler changes and cancellation. Both use [staged seeks](../src/seekPlayback.ts) to publish histories together.
- [StepExplanation](../src/StepExplanation.tsx) coordinates interactions, focus, audio and animation for the TPE lesson. [Lesson transitions](../src/labLesson.ts) own history, round progress and stage prerequisites. [Prediction](../src/labPrediction.ts) handles guesses and skips.
- [Lab guide rules](../src/labHints.ts) decide which task or control comes next. [useLabGuide](../src/useLabGuide.ts) tracks which hints the learner has seen and handles dismissal, replay and announcements.
- The [lesson model](../src/explanation.ts) derives the split, kernels and candidates from the same engine as Play 2D. [Observation layout](../src/labObservationLayout.ts) matches trials to kernels once per fit, then projects points and places labels for each frame.
- [LabObservations](../src/LabObservations.tsx) renders each lane's dots in history order. Both lanes share [one drag gesture](../src/useLabStrum.ts) so the pointer can cross between them. The page decides when to place a kernel or play its sound.
- [useLabDensityPlot](../src/useLabDensityPlot.ts) samples the model and builds paths for both lanes. [LabDensityLane](../src/LabDensityLane.tsx) translates each lane once, draws its axis, curves and inspection probe, then renders its observation controls on top.
- [LabCandidateLayer](../src/LabCandidateLayer.tsx) draws the acquisition axis, candidates and next trial. It reports inspection and selection to the lesson so drawing order can change without changing candidate identity.
- [Comparison metrics](../src/comparison.ts) feed the [performance panel](../src/ProgressComparison.tsx), [interactive plot](../src/ProgressPlot.tsx), [3D performance view](../src/Play3DPerformance.tsx) and [sparkline](../src/PerformanceSparkline.tsx). `ComparisonPanel` builds one ordered `ProgressSeries[]` in legend order: current, optional alternate filling run, then `comparedTrials` in selection order, using `comparisonRun` and [sampler metadata](../src/samplers.ts). The sampler-agnostic `ProgressPlot` computes axes and paths with [progressPlotLayout](../src/progressPlotLayout.ts), paints series in reverse so current stays on top, and restores keyboard focus by series ID across swaps, including alternate row appearance or removal. To add a compared sampler, declare it in `samplers.ts` and include its trials in `comparedTrials` from [usePlay2DSearch](../src/usePlay2DSearch.ts) or [usePlay3DSearch](../src/usePlay3DSearch.ts); no plot props or CSS changes are needed. For a non-sampler run such as an alternate setting, pass `alternate` with `role: "alternate"` to `ComparisonPanel`.
- [src/model/](../src/model/): shared numerical engine, model snapshots, proposal traces and field evaluation
- [src/oneParamTpe.ts](../src/oneParamTpe.ts) and [src/twoParamTpe.ts](../src/twoParamTpe.ts): one- and two-parameter adapters for the common engine
- [Shared model contract](../docs/tpe-model.md): data ownership, group semantics, provenance and extension boundaries
- [src/oneParamTpe.test.ts](../src/oneParamTpe.test.ts): numerical and proposal-loop tests
- [src/main.tsx](../src/main.tsx): React entry point
- [src/style.css](../src/style.css): responsive styles
- [src/App.test.tsx](../src/App.test.tsx): smoke test
- [.github/workflows/deploy.yml](../.github/workflows/deploy.yml): validation and deployment

The live controls below the plot adjust the Good fraction γ (5–50%) and Gaussian bandwidth. In both Play 2D and Play 3D, choose Constant (the default), Scott, or Optuna under Settings → Model → Bandwidth rule. Dragging the Bandwidth slider switches to Constant and uses the selected width for the observation kernels in both KDEs. Automatic rules resolve widths separately for ℓ and g as observations change. The slider follows the median observation width of the first coordinate of ℓ. The readout shows a min–max range when widths vary, with a separate readout per coordinate in Play 3D. Until Good has observation kernels, the automatic width display is unavailable and the slider retains the manual value.

Scott uses `s n^(-1/5)`. Here `s` is the sample standard deviation and `n` is the group's observation count. The rule uses unweighted observation locations and exclude the prior; observation weights affect the mixture proportions only. Magic clipping bounds automatic widths between `range / min(100, 1 + n + priorKernelCount)` and `range`. Here `priorKernelCount` is 1 when the prior is enabled and 0 otherwise. Clipping is applied separately for each density and coordinate within a parameter group. For Scott, a singleton has no estimable standard deviation; its raw width is zero, so it uses the same lower bound as coincident observations. There is no separate spread fallback or temporal smoothing. For seed 50 with γ = 0.1 and the prior enabled, the good group's width changes from 3.333 to 2.5 when its count increases from one to two. This is a clipped Scott rule rather than unrestricted rule-of-thumb estimates. Constant widths are applied directly without automatic clipping. The prior retains its existing width. In Play 2D, the density axis follows the largest truncated kernel peak. Under Constant it stays stable during playback except when a kernel is near ±5.

The Optuna rule assigns each observation kernel the larger gap to its neighboring centers within its group and coordinate. With at least two centers, each outermost center uses only the gap to the next observation inside the box. A singleton uses the larger gap to the box edges. The prior is excluded from the gap calculation.

Optuna weights give the newest 25 observations in each group weight 1 and ramp the older weights linearly from `1 / n` to 1. If there is only one older observation, it gets `1 / n`. The raw weights and prior weight are normalized together. The **Optuna preset** button applies both options and the rest of Optuna’s model settings. Its share link uses `tpe=optuna`. See [Optuna parity](tpe-model.md#optuna-parity).

Changing settings or resetting defaults preserves evaluated observations and affects future proposals; densities, acquisition, and candidate sampling use the selected settings.

Searches run for 200 evaluations.

Each Play 2D objective is shifted by a constant so its minimum is 1. The comparison selector shows either the relative best-so-far error or average regret (cumulative objective gaps divided by evaluation count), on a logarithmic axis.

Play 3D switches between multivariate joint kernels and univariate independent axes. Switching keeps observations and historical proposal settings; future proposals use the new mode.

Play 3D includes Multimodal, Quadratic, and Rosenbrock objectives; changing the objective or choosing Settings → New seed restarts the search. New seed draws an integer from 0 to 99. Good fraction, bandwidth, weights, prior weight, startup trials, and candidate count preserve observations and change future proposals. Objective contours overlay a faint translucent surface. Linear height preserves relative function heights; optional Log1p height expands the valley bottom without changing optimization. Rosenbrock contours are computed directly from its level-curve equation to resolve the narrow valley. The diamond marks the optimum, numerically estimated for Multimodal. Performance compares against reproducible random search using absolute best-so-far gaps and average regret, supporting objectives with zero minima.

## GP fit lifetime

Each Play view keeps one conditioned GP for the current observation array,
objective, kernel, noise, length scale and length-scale rule. Replace the
array when observations change. Acquisition, β, ξ and the startup threshold
can change independently. `withScoring` shares the training factors while
giving the scored model the same snapshot and proposal provenance as a fresh
fit. Play 2D also keeps the posterior draws for its grid and sample seed.

Play 2D uses `prepare` to condition its display points once for each fit and
grid. Play 3D shares a lazy 25 × 25 table of posterior means and standard
deviations between `predictLattice` and proposal search. Both use the
optimizer's coordinate arithmetic and iteration order. The display regression
test compares the former grid to the new one within an absolute tolerance of
1e-10 on its fixed fixture. Random candidates, refinement and arbitrary
queries still evaluate the requested points directly.

## Playback regression checks

Run `npm run check`, then `npm run preview`. Use a foreground tab under
`/tpe-playground/` to exercise React cleanup and the bundled module worker.

1. In both Play views choose GP, seed 42, Multimodal and 100 startup trials.
   Move to 196. Seek to 200 and press Cancel while the status is pending.
   Verify that trial 196 remains visible. Repeat and let the run finish.
2. Reset, then retarget 200 → 150 → 12 before either long seek finishes.
   Check that only trial 12 commits. Start another long seek, navigate to
   About and return using the plain Play route. Both Play views retain
   trial 12, paused, with no pending seek. In Play 3D, also check that the
   sampler, comparison, layer toggles, rotated and zoomed 3D camera, Log1p
   or Linear height, and a zoomed and panned Top view survive, and that opening
   a share link (even the same one twice) starts at trial zero.
3. In Play 3D with CMA-ES, seek to 200. Change the population size, then
   cancel. The controls and history should return to the committed values.
   Set the population to 12, 10 and 8 in quick succession. The final run
   should use 8. While a replay is pending, share links use committed settings.
4. In Play 3D with TPE and the disk constraint, seek to 100. Open Performance,
   close it during alternate-history catch-up, rewind to 3 and reopen it.
   Pin trial 2, then rewind to 1. Verify the pin clears and the panel shows
   only the current prefix.

### Local measurements for #156–#161

These are diagnostic observations on macOS, without CI timing thresholds.
The Node 22.14 measurements used the median of 11 runs after two warmups.
For each dimension, generate 200 Multimodal trials with seed 42 and
`startupTrials: 200`, then fit with `gpDefaults` (automatic length scale).
For rescoring, reuse the prepared view and change β by 0.1 each round.
For combined timing, start each round with a fresh fit, read the grid and
call `fitted.propose(42)`. Exclude training and browser rendering.

| Operation | c390cc2 | With prediction reuse and shared lattice |
| --- | ---: | ---: |
| Play 2D rescore, 501 points | 11.19 ms | 0.07 ms |
| Play 3D rescore, 625 points | 18.79 ms | 0.17 ms |
| Play 3D grid and proposal | 50.66 ms | 32.68 ms |

For CMA-ES, rebuilding 200 trials from empty with population 8 and seed 42
took 15.79 ms synchronously. With `seekPlayback`, the median longest chunk
was 1.17 ms and total elapsed time was 44.09 ms. Measure chunks from the
first move through the last move between yields. The total includes timer
delays, which allow other tasks to run.

A foreground Brave run (Chromium 159) used the production build and the
first two sequences above. An 8 ms timer sampled the playback slider's
accessible value. Each row reports one cancellation and one completed
seek. The polling gaps include main-thread work to update the view.
Play 3D may render its deferred scene after the slider commits.

| View | Cancel requested after | Prior trial visible within | 196 → 200 elapsed | Longest polling gap |
| --- | ---: | ---: | ---: | ---: |
| Play 2D | 70 ms | 10 ms | 286 ms | 68 ms |
| Play 3D | 66 ms | 10 ms | 403 ms | 12 ms |
