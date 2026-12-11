# ADR-004: Local-only `ai` target for the private AI models

**Status:** Accepted
**Date:** 2026-12-10
**Deciders:** Kenneth Lei (owner)

## Context

The owner wants the Advanced-AI-Technique-Models pipeline (version 2.1) to run inside this image:

- the seven pipeline models;
- the engineering solver;
- the MCP tools, skills and Claude Code plugin;
- the local transformer.

It must start with one click and then take prompts normally. Three constraints shape the design:

1. **The models repository is private and proprietary** ("no license is granted"). This repository is public, and its
   CI pushes every image it builds to GHCR, where public-repository packages are public.
2. **Model calls must stay on the owner's claude.ai Max plan.** There must be no API-key billing.
3. **The owner develops on Windows 11** with Docker Desktop.

## Decision

- **A new `ai` Dockerfile target, built locally only.**
  - It starts from the published `base` image and copies the models from a named build context, `models`. Compose
    points that context at the owner's private clone (`AI_MODELS_DIR`, default `../Advanced AI Technique Models`).
  - This repository holds only integration code: the `ai/` chat page, scripts and compose service.
  - CI never builds the target. The image is tagged `mpd-ai:local` with `pull_policy: never`, so it can't be pushed
    to GHCR by the existing workflow or pulled by mistake.
- **Model calls go through Claude Code signed in with claude.ai.**
  - The models' `ClaudeCodeLLM` backend strips API credentials from the `claude` process and refuses unless
    `claude auth status` reports an allowed plan (Max by default).
  - The `ai` service does not load `.env` (where competition API keys live).
  - `mpd-ai` clears API variables before starting anything.
  - The sign-in is done once, inside the container, and kept in the `mpd-home` volume.
- **The prompt surface is a Gradio page on 127.0.0.1:7860**, with five tabs:
  - **chat**, in five modes: plain chat, engineering solver, ask my documents, all six models, multi-part planning;
  - **build a project** (the plugin's `build-project` skill, headless);
  - **check an answer** (deterministic, no model call);
  - **local language model**;
  - **about**.

  `claude` in the container has the plugin registered for terminal use.
- **One click.** `Start-AI.cmd` (or a desktop shortcut from `-CreateShortcut`) runs `tools/start-ai.ps1`, which:
  1. starts Docker Desktop;
  2. finds the clone;
  3. builds and starts the service;
  4. runs `claude auth login --claudeai` on the first start;
  5. opens the page.

## Options considered

| Option | Verdict |
| --- | --- |
| Copy the models into this repository | Rejected: publishes proprietary code, and CI would push it to a public registry |
| Clone the private repository during `docker build` (build secret) | Rejected: needs a GitHub token in every build. CI would also need the secret, and the image would still be pushed publicly |
| **Named build context from the local clone (chosen)** | No secret, no publication; the build always uses the code you have checked out |
| API key in `.env` for the pipeline | Rejected: bills per token outside the Max plan |
| Mount the host's Claude Code credentials into the container | Rejected: shares a refreshable OAuth token between two clients. A separate sign-in inside the container is cleaner |

## Consequences

- The first start downloads the public base image (several GB); later starts take seconds.
- A collaborator needs their own access to the private repository and their own Claude sign-in.
- Docker Desktop must be installed on the host. `Start-AI.cmd` explains what to do when it isn't.
- Changes to the models are picked up by the next `Start-AI.cmd` (the build cache invalidates on changed files);
  `-Rebuild` forces a clean build.
