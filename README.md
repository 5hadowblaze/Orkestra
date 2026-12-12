# Orkestra

**Teach a job once. Check it against history. Decide what changes.**

A claims clerk demonstrates a payment. Orkestra learns the steps, tests a missing investigation check against past payments, looks for counterexamples and asks the clerk whether to enable it. The mock payment desk shows what was paid, returned or held for review.

Built for the [Orchestra hackathon](https://luma.com/qga6hf4t). The insurer and claims come from the fictional [TuringDB Orchestra datasets](https://github.com/turing-db/orchestra-datasets). This project builds on the team's pre-event template and benchmark runs.

[AI coding instructions](AGENTS.md) · [Team demo plan](TEAM.md) · [Historical benchmarks](bench/RESULTS.md)

## Local preview

From the repository root with Python 3.12 installed, run these commands.

```sh
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements-preview.txt
python -m backend.preview
```

Open [Orkestra](http://127.0.0.1:8765/app) and choose **Try now → Use sample walkthrough**. Confirm the steps, run the check, choose which workflow to use, then explicitly start work. Preview uses saved steps, simulated agent events and the bundled 24-claim desk. It ignores live credentials. Each new run resets the local queue and log.

## Live agent setup

Use a separate environment for live runs. Start with the preview dependencies above. Install the graph and model dependencies and the browser.

```sh
python -m pip install turingdb==3.1 pandas faster-whisper playwright
python -m playwright install chromium
cp -n keys.env.example keys.env
```

Set the model key in the ignored `keys.env` file. The template uses Featherless for the Watcher, ensemble and worker. Check model availability before a live demo. Use environment variables for model overrides. Optional `FAL_KEY` enables transcription of uploaded audio. Optional `FIRECRAWL_API_KEY` enables retrieval of an HTTPS handbook. Use only sample material suitable for those providers.

Load the `insurance_claims` graph using the TuringDB dataset instructions, or set `ORKESTRA_DATASETS` to the absolute path of the dataset checkout for local startup. Stop the preview, then run each command in its own terminal with the environment activated.

```sh
python -m uvicorn backend.payments:site --port 8766
DESK_URL=http://127.0.0.1:8766 python -m uvicorn backend.server:web --port 8765
python -m uvicorn backend.docs:docs --port 8767
```

Check [status](http://127.0.0.1:8765/api/status) and [the mock desk](http://127.0.0.1:8766/). A configured key is not proof that a model call succeeded. Scripted mode outside preview still needs the graph. The local handbook is for inspection. Give Firecrawl a reachable HTTPS copy of the sample handbook.

## Deployment and checks

GitHub Actions runs the checks in [.github/workflows/checks.yml](.github/workflows/checks.yml). The [Modal workflow](.github/workflows/deploy.yml) skips deployment until the repository variable `DESK_URL` points at your team's desk. Set the Modal token pair and provider keys in GitHub Actions secrets. The app uses the Modal name `orkestra` and secret `orkestra-keys`. A new project does not inherit earlier cloud resources.

```sh
python3 scripts/context.py --check
python -m pytest -q tests/frontend tests/backend
node --test tests/frontend/*.test.cjs
```

For graph-backed checks, use the live setup and run `python -m pytest -q -rs`. See [TEAM.md](TEAM.md) for sponsor verification and the difference between benchmark and preview numbers.

This is a single-session hackathon demo with in-memory state and a simulated payment system. Use only a team-controlled instance. Do not connect it to real payments or real customer records.

## Automatic PR merges

Open a PR to `main` from a branch in this repo with a team write account. The [merge workflow](.github/workflows/merge.yml) queues ready PRs one at a time. Keep work in draft or add the `hold` label to pause. Mark it ready or remove the label to queue it again. Forks, changes to workflows or the merge helper, and outstanding requests for changes need human review.

The queue runs Python and Node tests against the combined files and waits for existing PR checks. For adjacent line replacements it can push a merge commit to the source branch preserving both edits. Fetch before continuing work. For competing edits, agree on the result with the other author, merge `origin/main` into the PR branch and push the resolution. To retry after a check or review clears, choose **Actions → Merge team PR → Run workflow**, select `main` and enter the PR number.

The built-in Actions token merges the PR. Its push does not trigger the separate deployment workflow. No personal token or sponsor credentials are required.
