# Changelog

**English** · [简体中文](CHANGELOG.zh-CN.md)

This file records notable user-facing changes in ONI Canvas. Format inspired by [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), following [Semantic Versioning](https://semver.org/).

## [1.0.0] - 2026-12-10

First formal open-source release of ONI Canvas.

### Added

- One-time open-source welcome dialog with the two-tone brand wordmark and a direct GitHub Star link (persisted locally after dismissal), plus desktop and mobile top-right GitHub Star entries, a GitHub Issues card in **Feedback & Discussion**, and a source link in the Help dialog.
- Full bilingual (English & Simplified Chinese) documentation across README (with light/dark wordmarks and canvas screenshots), contributing guide, governance policies, data/asset guides, model docs, and GitHub issue/PR templates.
- Contributor Covenant Code of Conduct (`CODE_OF_CONDUCT.md` / `CODE_OF_CONDUCT.zh-CN.md`) and cross-platform build/deploy guide for the local dumper mod (`mod/README.md` / `mod/README.zh-CN.md`).

### Changed

- Graduated from beta to `1.0.0`, removing beta labels from UI copy and project documentation.
- Updated **Feedback & Discussion** channel cards to original brand colors (GitHub Issues & Bilibili wordmark) and unified all repository links to `jadevo1ce/onicanvas`.
- Fixed broken internal research links in the rocketry guide and refreshed showcase documentation for the public repository.

## [20261124-u60-b6fab52] - Public Source Snapshot

First public source snapshot corresponding to the live `20261124-u60-b6fab52` deployment.

### Added

- Cross-category search in the add palette (including personal custom systems), displaying category labels while searching and restoring the previous category when cleared on both desktop and mobile.
- *Spaced Out!* rocketry assembly, per-cycle propellant requirements, range/endurance calculations, and configuration validation.
- Shareable direct links for in-app guides, plus interactive balance-breakpoint demos and closed-loop refill examples.
- Support for marking specific inputs or outputs as ignored, preserved across the canvas and saved JSON files.
- Open-source governance suite: `AGPL-3.0-only` license, third-party asset boundaries, contributing guide, DCO 1.1, security policy, privacy policy, data sources, trademark policy, and dependency notices.
- Automated public repository hygiene checks preventing accidental commits of local paths, secrets, or generated artifacts.

### Changed

- Conflict diagnostics now pinpoint specific nodes where **Process all** lacks a sink, support jumping to and opening folded internals, distinguish confirmed blockers from suggested checks, and reuse diagnostics for unchanged graph components.
- Fixed Duplicant and Bionic Duplicant display names in conflict messages to avoid exposing internal IDs and to follow the canvas language.
- Added a persistent “Loop cannot balance” indicator when a cycle has active supply yet can only run at zero flow, backed by an independent feasibility check so normal shutdowns or unconstrained graphs are not misreported.
- Restored upstream heat-demand propagation through Liquid Tepidizers so existing heating chains do not request spurious external heat and stall.
- Prevented merging ports of the same folded subgraph from outside (including nested subgraphs) so inputs such as Sucrose cannot accidentally short-circuit into disappearing internal loops.
- Fixed accidental merges during light drags on folded subgraphs by checking actual material body overlap; extended scissor cuts to nested subgraphs and shared ports.
- Enabled balance breakpoints by default for Microchips and standalone consumable inputs on non-producing buildings, while preserving **Process all** usage counts, shared production branches, and manual overrides.
- Unified **Process all** support across heat and other canvas resources, checking full thermal surplus even when temperature is still solved dynamically.
- Refined fixed-condition solving on both sides of a balance-breakpoint cut so the unconstrained side inherits driving flow semantically.
- Improved save migration and startup recovery, preserving original local cache bytes if recovery fails.
- Removed legacy tracked debug/audit artifacts and replaced hardcoded personal paths in data extraction scripts with configurable arguments.

## 0.1.x test series

Rapidly evolving early public test builds prior to the public source snapshot. Save formats in this series are not guaranteed to remain forward-compatible and do not have formal GitHub Releases.

[1.0.0]: https://github.com/jadevo1ce/onicanvas/commits/main
