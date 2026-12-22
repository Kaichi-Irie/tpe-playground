# <img src="public/favicon.svg" width="40" height="40" alt="TPE Playground favicon"> TPE Playground

[**Open TPE Playground →**](https://kaichi-irie.github.io/tpe-playground/)

[![TPE Playground banner with the mascot tippy beside blue and orange density surfaces and a contour plot](public/social-card.png)](https://kaichi-irie.github.io/tpe-playground/)

Explore how black-box optimizers choose their next point. Play 3D opens paused after 10 startup evaluations, so you can inspect the observations, Good/Bad density surfaces, and TPE’s first proposal right away. Use Reset or a settings link to start from trial zero. All simulations run in your browser.

- [Watch four samplers race](https://kaichi-irie.github.io/tpe-playground/#play-3d?seed=42&preset=multimodal&compare=cmaes,gp,random). Open Performance and compare TPE, GP, CMA-ES and Random at trials 20 and 21.
- [Find a feasible point](https://kaichi-irie.github.io/tpe-playground/#play-3d?seed=42&preset=multimodal&constraint=disk). See how TPE searches when only a small disk is feasible.
- [Follow one decision in Lab](https://kaichi-irie.github.io/tpe-playground/#lab). See how the Tree-structured Parzen Estimator (TPE) splits observations and uses two densities to propose a point.
- [Explore one input in Play 2D](https://kaichi-irie.github.io/tpe-playground/#play-2d). Compare TPE and GP with random search.

## Share a search

- **Settings → Copy settings** opens the objective, seed, primary sampler settings, comparison selection and any constraint at trial zero. Settings links made with v1.0.0 or later keep working in future versions.
- **Settings → Copy replay** records the evaluated points for the active sampler and selected comparisons. Scrub or replay the run without discarding later observations. The link contains the coordinates, so share the full URL. A 200-trial, four-sampler replay can exceed 17,000 characters and some messaging apps may truncate it.

## Future work

- Independent c-TPE: the original [c-TPE](https://ijcai.org/proceedings/2023/486) formulation, which fits a separate density ratio to each constraint and multiplies them, for comparison with the joint approach.
- Multi-objective optimization (MOTPE)

## Run locally

Node.js 22.12+ and npm.

```sh
npm ci
npm run dev
```

Open http://127.0.0.1:5173/tpe-playground/. Run `npm run check` for type checking, tests, and a production build.

The [one-parameter adapter](src/oneParamTpe.ts) serves Play 2D and the Lab. The [two-parameter adapter](src/twoParamTpe.ts) serves Play 3D.

[Development and model notes](docs/development.md) · [Model architecture](docs/tpe-model.md)

## License

[MIT](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md)
