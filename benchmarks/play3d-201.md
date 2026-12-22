# Play 3D memory and GP timings (#201)

Compared with `fa2b8aa` on macOS 27.2.1. These are local measurements, not device-wide estimates.

## Browser heap

Production builds, fresh headless Brave profiles (Chromium 159, 500 × 783–804 CSS px, DPR 1). The numbers are whole-page JS heap in MiB from `performance.memory.usedJSHeapSize` with precise memory reporting. They exclude GPU and canvas backing storage. Each cell shows **before → after**, one run per build and configuration. Small changes can be noise.

| TPE settings | Trials | Comparison | Active | About, first visit | Restored, first visit | Reset, after third return |
| --- | ---: | --- | ---: | ---: | ---: | ---: |
| Default | 20 | Random | 7.49 → 7.44 | 3.43 → 3.43 | 7.74 → 7.56 | 8.15 → 7.92 |
| Default | 200 | Random | 9.06 → 8.74 | 4.75 → 4.47 | 9.38 → 8.90 | 9.59 → 8.33 |
| Independent, 128 | 200 | Random | 16.57 → 14.57 | 12.24 → 10.27 | 16.89 → 14.74 | 17.10 → 9.14 |
| Default | 20 | GP + CMA-ES | 7.85 → 7.79 | 3.65 → 3.64 | 7.93 → 7.74 | 8.32 → 8.06 |
| Default | 200 | GP + CMA-ES | 9.95 → 9.63 | 5.66 → 5.38 | 10.28 → 9.81 | 10.52 → 8.79 |
| Independent, 128 | 200 | GP + CMA-ES | 17.21 → 15.19 | 12.86 → 10.90 | 17.52 → 15.37 | 17.74 → 9.35 |

Start at `#play-3d?` (default settings, trial zero), optionally adding `mode=univariate&candidates=128` and/or `compare=gp,cmaes`. Seek to the target and wait for completion. Switch to About and back three times, then Reset and take a step. At each checkpoint wait for rendering to settle, run two explicit collections in separate tasks and sample the heap. In a separate independent-128 run, New seed gave 17.10 → 9.15 MiB. A fresh trial-zero page was about 6.5 MiB. The heap includes warmed code and rendering state.

A temporary effect in both builds exposed weak references to each playback's trials, proposal array and last trace. It was removed on unmount. Before the change, all populated histories remained reachable after Reset and another step. Afterwards, the proposal arrays, last traces and comparison trials were collectible at Reset. React's previous render still referenced the displayed trial array until the next step. About heap grew by about 0.35 MiB over two further visits in both builds. The weak references distinguish this drift from accumulating proposal histories.

Node/V8 heap snapshots with a temporary DOM harness helped trace retention through the route and initial state, closures shared by long-lived callbacks, scene inspection, camera cleanup and the canvas observer. Keep these callbacks independent of per-render data. The canonical TPE trace still owns its candidate data and settings. Only the displayed proposal needs the extra arrays.

## Mobile interactions

In a 390 × 844 CSS px iframe in the integrated browser, independent TPE at 200 trials restored Top view and a hidden Good layer. Rewind and stepping worked. Leaving during GP catch-up restored the committed TPE run. At GP trial 199 the 3D plot returned with the same next point, autoplay stopped while away and the next step completed trial 200. No prolonged blank state was apparent. In the separate headless independent-128 run, the first two animation frames after each return took 40–41 ms from the navigation click. This is a rough timing proxy. No physical phone or mobile CPU throttling was used.

A separate Node 22.14.0 / jsdom 26 stress check ran six independent 200-trial searches with 128 candidates, each with two About round trips. Each return reused the same trials, proposal array and last trace by identity. Alternating New seed and Reset released every tracked proposal array and trace after collection. Only the most recent trial array remained at each replacement. After navigating away at trial zero all 18 weak references were clear.

## GP computation

The automatic length-scale search evaluates the same training coordinates repeatedly. Preparing the pairwise distances once per fit lets all length scales reuse the distance array and matrix buffer. Each Cholesky factor remains independent. At 200 observations the packed distances occupy 159,200 bytes during the fit. A manual fit uses this temporary storage too, with no reuse benefit.

Using Node 22.14.0 and Vite SSR bundles of `src/twoParamGp.ts`, time
`moveTwoParamGpPlayback(emptyTwoParamGpPlayback(), 200)` with the default seed 42, objective and GP settings. Compare the entire returned playback with Node's `isDeepStrictEqual` outside the timed section. In one process, run order was A B B A A B.

| Build | 0–200 runs (seconds) | Median |
| --- | --- | ---: |
| A, baseline | 9.61, 9.34, 8.92 | 9.34 |
| B, revised | 7.65, 7.67, 4.51 | 7.65 |

All trials and proposal traces matched. These timings exclude React, drawing and worker messaging. The median was about 18% lower, with considerable run-to-run variation. A separate alternating test at 199 observations timed view preparation plus the next proposal (13 samples per build after three warmups). Medians were 140.8 and 110.6 ms. The GP can still block a frame late in a run.
