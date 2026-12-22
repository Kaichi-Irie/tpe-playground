import { TopBar } from "./TopBar";
import { ErrorBoundary } from "./ErrorBoundary";
import { ChunkLoadComplete } from "./chunkReload";
import Play2D from "./Play2D";
import Play3D, { type Play3DSession } from "./Play3D";
import { playPageHrefs, readRoute, type Route } from "./shareSearch";
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

const StepExplanation = lazy(() => import("./StepExplanation"));

function initialTheme(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const saved = localStorage.getItem("tpe-theme");
    if (saved === "dark" || saved === "light") return saved === "dark";
  } catch { /* System preference remains available when storage is blocked. */ }
  return window.matchMedia ? !window.matchMedia("(prefers-color-scheme: light)").matches : true;
}

export default function App({ initialRoute }: { initialRoute?: Route } = {}) {
  const [route, setRoute] = useState(() => {
    const start = initialRoute ?? readRoute(typeof window === "undefined" ? "" : window.location.hash);
    return { ...start, visit: 0, navigation: 0, visited2D: start.page === "play-2d", retained: null as Play3DSession | null };
  });
  const { page } = route;
  // Keep the Lab mounted after the first visit so its stage, progress, and settings survive tab switches.
  const [labVisited, setLabVisited] = useState(page === "lab");
  useEffect(() => { if (page === "lab") setLabVisited(true); }, [page]);
  // Play 3D unmounts when hidden so no search work keeps running; its committed run and view return on the next visit.
  const play3DSession = useRef<Play3DSession | null>(null);
  const retainPlay3D = useCallback((session: Play3DSession) => { play3DSession.current = session; }, []);
  const [algorithmContainer, setAlgorithmContainer] = useState<HTMLDivElement | null>(null);
  const syncRoute = useCallback(() => {
    const next = readRoute(window.location.hash);
    const retained = next.page === "play-3d" && !next.share ? play3DSession.current : null;
    setRoute((current) => ({
      ...next,
      retained,
      visited2D: current.visited2D || next.page === "play-2d",
      visit: current.page === next.page && !next.share ? current.visit : current.visit + 1,
      // Play 2D also pauses on hash changes that keep the same page and visit.
      navigation: current.navigation + 1,
    }));
  }, []);
  useLayoutEffect(() => {
    window.addEventListener("hashchange", syncRoute);
    return () => window.removeEventListener("hashchange", syncRoute);
  }, [syncRoute]);
  const [dark, setDark] = useState(initialTheme);
  useEffect(() => {
    const theme = dark ? "dark" : "light";
    if (document.documentElement.dataset.theme !== theme) document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#21252b" : "#f2f3f5");
  }, [dark]);
  return (
    <main className={`page-${page}`}>
      <TopBar page={page} dark={dark} onThemeChange={() => {
        const next = !dark;
        setDark(next);
        try { localStorage.setItem("tpe-theme", next ? "dark" : "light"); } catch { /* Theme still works without storage. */ }
      }} actionSlot={<div className="lab-header-actions" ref={setAlgorithmContainer} />} />
      <ErrorBoundary routeKey={`${page}:${route.visit}`} onError={() => { setLabVisited(false); play3DSession.current = null; }}>
      {(labVisited || page === "lab") && <div hidden={page !== "lab"} className="lab-page"><Suspense fallback={<p>Loading explanation…</p>}><StepExplanation visible={page === "lab"} initialStage={route.page === "lab" ? route.labStage : undefined} stageNavigation={route.navigation} algorithmContainer={page === "lab" ? algorithmContainer : null} />{page === "lab" && <ChunkLoadComplete />}</Suspense></div>}
      <div hidden={page === "about" || page === "lab"} className="play-page">
      {/* Only a new default visit opens after the startup trials; settings links and retained sessions (even at trial 0) do not. */}
      {page === "play-3d" && <Play3D key={route.visit} sharedSettings={route.share} retained={route.retained}
        startWithStartup={!route.share && !route.retained} onRetain={retainPlay3D} />}
      {route.visited2D && <Play2D active={page === "play-2d"} hidden={page !== "play-2d"} sharedSettings={page === "play-2d" ? route.share : null}
        visit={route.visit} navigation={route.navigation} />}
      </div>
      <article hidden={page !== "about"} className="about-page" aria-label="About">
        <figure className="tpe-mascot">
          <img src={new URL("./assets/fuwatane.webp", import.meta.url).href} width="640" height="585" alt="tippy, the fluffy TPE mascot holding red and blue crayons" decoding="async" />
          <figcaption>tippy</figcaption>
        </figure>
        <h2>About TPE Playground</h2>
        <p>TPE Playground is an interactive visual guide to <strong>TPE (Tree-structured Parzen Estimator)</strong> and how it compares with <strong>GP (Gaussian process)</strong> and <strong>CMA-ES</strong> on black-box optimization problems. Each evaluation can be expensive, and you have no formula or gradient to guide the search. For example, testing a new learning rate may require training a model from scratch.</p>
        <p>TPE is the default sampler in <a href="https://optuna.org/">Optuna</a>, a hyperparameter optimization framework. See the <a href="https://arxiv.org/abs/1907.10902">Optuna paper</a>, the <a href="https://optuna.readthedocs.io/en/stable/reference/samplers/generated/optuna.samplers.TPESampler.html">TPESampler docs</a>, and the <a href="https://github.com/optuna/optuna/blob/master/optuna/samplers/_tpe/sampler.py">sampler source</a>.</p>
        <p>This browser-only educational implementation covers single-objective optimization with continuous inputs. <a href="https://github.com/Kaichi-Irie/tpe-playground">View the playground’s source code on GitHub</a>.</p>
        <section className="algorithm-comparison" aria-labelledby="algorithms-heading">
          <h2 id="algorithms-heading">Algorithms</h2>
          <div className="algorithm-table-scroll" role="region" aria-label="Optimization algorithm comparison" tabIndex={0}>
            <table className="algorithm-table">
              <thead><tr><th scope="col">Method</th><th scope="col">How it searches</th><th scope="col">Typical use</th></tr></thead>
              <tbody>
                <tr><th scope="row">TPE<span className="algorithm-software"><a href="https://optuna.readthedocs.io/en/stable/reference/samplers/generated/optuna.samplers.TPESampler.html">Optuna</a> · <a href="https://hyperopt.github.io/hyperopt/">Hyperopt</a></span></th><td>Looks for inputs that are more common among good trials than among the rest.</td><td>Mixed search spaces with continuous, discrete, categorical, or conditional inputs.</td></tr>
                <tr><th scope="row">GP (Gaussian process)<span className="algorithm-software"><a href="https://optuna.readthedocs.io/en/stable/reference/samplers/generated/optuna.samplers.GPSampler.html">Optuna</a> · <a href="https://botorch.org/docs/introduction">BoTorch</a></span></th><td>Uses predictions and their uncertainty to decide where to evaluate next.</td><td>Expensive objectives with a small number of continuous inputs.</td></tr>
                <tr><th scope="row">CMA-ES<span className="algorithm-software"><a href="https://optuna.readthedocs.io/en/stable/reference/samplers/generated/optuna.samplers.CmaEsSampler.html">Optuna</a> · <a href="https://github.com/CMA-ES/pycma">pycma</a></span></th><td>Samples a population and adapts the search distribution using the best trials.</td><td>Continuous problems with interacting inputs.</td></tr>
                <tr><th scope="row">Random search</th><td>Draws each trial independently and uniformly across the search space.</td><td>A baseline for measuring the benefit of learning from past trials.</td></tr>
              </tbody>
            </table>
          </div>
          <ul className="explanation-steps">
            <li><strong>TPE.</strong> Split past trials into the best fraction γ (Good) and the rest (Bad). Fit a kernel density estimate (KDE) to each group, ℓ(x) for Good and g(x) for Bad, then draw candidates from ℓ(x) and choose the one with the highest ℓ(x)/g(x). See <a href="https://proceedings.neurips.cc/paper/2011/hash/86e8f7ab32cfd12577bc2619bc635690-Abstract.html">Bergstra et al. (2011)</a> and <a href="https://arxiv.org/abs/2304.11127">Watanabe’s TPE tutorial</a>.</li>
            <li><strong>Constrained TPE.</strong> In Play 3D, TPE learns where c(x) ≤ 0 from observed constraint values. Optuna’s <strong>joint</strong> ranking puts feasible trials first, ordered by objective. If Good still has open slots, <strong>Infeasible filling</strong> adds the trials with the smallest violations. One pair of densities, ℓ(x) and g(x), captures objective and feasibility together. The independent c-TPE method fits separate density ratios for the objective and constraints. See <a href="https://arxiv.org/abs/2606.09889">Watanabe &amp; Irie (2026) for the joint method used here</a> and <a href="https://ijcai.org/proceedings/2023/486">Watanabe &amp; Hutter (IJCAI 2023) for independent c-TPE</a>.</li>
            <li><strong>GP (Gaussian process).</strong> Use a covariance kernel to fit a surrogate that predicts the objective’s posterior mean and uncertainty. Choose the next point by maximizing an acquisition score such as UCB (LCB for minimization) or Expected Improvement.</li>
            <li><strong>CMA-ES.</strong> Draw λ samples per generation from a two-dimensional Gaussian. Use the best μ samples to adapt the distribution’s mean, step size σ, and covariance matrix.</li>
          </ul>
        </section>
        <h2>Explore the playground</h2>
        <ul className="explanation-steps">
          <li><strong><a href="#lab">Lab</a>.</strong> Step through one TPE decision from 10 observations to the next trial. Follow the split, kernels, densities, candidates, and final choice while adjusting γ, bandwidth, prior, weights, and candidate count.</li>
          <li><strong><a href={playPageHrefs["play-2d"]}>Play 2D</a>.</strong> Run TPE or GP on one-dimensional objectives. Watch the densities or posterior uncertainty evolve and compare the samplers with each other and with random search.</li>
          <li><strong><a href={playPageHrefs["play-3d"]}>Play 3D</a>.</strong> Run TPE, GP, or CMA-ES on two-dimensional surfaces. Compare multivariate and univariate TPE, add a constraint to TPE, and compare search progress side by side.</li>
        </ul>
        <p>In Play 2D and Play 3D, <strong>Settings → Share link</strong> copies a URL that opens the objective, sampler, seed, current settings, comparison selection, and any constraint at trial zero.</p>
        <section className="references" aria-labelledby="references-heading">
          <h2 id="references-heading">References</h2>
          <ol>
            <li>Bergstra et al. · NIPS 2011 · <a href="https://proceedings.neurips.cc/paper/2011/hash/86e8f7ab32cfd12577bc2619bc635690-Abstract.html">Original TPE</a></li>
            <li>Akiba et al. · KDD 2019 · <a href="https://arxiv.org/abs/1907.10902">Optuna framework</a></li>
            <li>Watanabe · 2023 · <a href="https://arxiv.org/abs/2304.11127">TPE components and design choices</a></li>
            <li>Watanabe &amp; Hutter · IJCAI 2023 · <a href="https://ijcai.org/proceedings/2023/486">Constrained TPE</a></li>
            <li>Watanabe &amp; Irie · 2026 preprint · <a href="https://arxiv.org/abs/2606.09889">Optuna’s joint-density constraint handling</a></li>
            <li>Rasmussen &amp; Williams · MIT Press 2006 · <a href="https://gaussianprocess.org/gpml/">Gaussian Processes for Machine Learning</a></li>
            <li>Hansen · 2016 tutorial · <a href="https://arxiv.org/abs/1604.00772">The CMA Evolution Strategy</a></li>
            <li>Rosenbrock · 1960 · The Computer Journal · An automatic method for finding the greatest or least value of a function</li>
            <li>Dixon &amp; Szegő · 1978 · Towards Global Optimisation 2 · The global optimization problem: an introduction (Branin function)</li>
            <li>Mühlenbein, Schomisch &amp; Born · 1991 · Parallel Computing · The parallel genetic algorithm as function optimizer (Rastrigin benchmark)</li>
            <li>Hansen et al. · 2009 · COCO / BBOB noiseless testbed (rotated ill-conditioned functions)</li>
          </ol>
        </section>
      </article>
      {page !== "lab" && <ChunkLoadComplete />}
      </ErrorBoundary>
      <footer><span>Browser-only computation</span></footer>
    </main>
  );
}
