## Summary / 改动目的

<!-- Describe the problem this change solves and any user-visible impact. / 说明解决的问题及用户可见变化。 -->

## Verification / 验证

- [ ] `pnpm check:repo-hygiene` passed / 已通过公开仓库卫生检查
- [ ] `pnpm test:server` passed (or not applicable) / 已通过后端测试（或说明不适用）
- [ ] `pnpm check:i18n` passed (if UI copy or locales changed) / 已通过双语审计（若涉及文案变更）
- [ ] `pnpm typecheck`, `pnpm check`, and `pnpm build` passed (or note skipped checks for docs-only PRs) / 已通过类型检查、自动检查与构建（纯文档改动请说明跳过项）
- [ ] Verified desktop and touch/mobile flows (if UI changed, or N/A) / 界面改动已验证桌面端与触摸端（或不适用）

## Data, Assets & Compatibility / 数据、素材与兼容性

- Game data or formula sources / 数据或公式来源：
- New third-party dependencies or assets? / 是否新增第三方依赖或素材（如是，需同步更新 `NOTICE.md` / `THIRD_PARTY_ASSETS.md`）：
- Save format, privacy, network, or deployment impact? / 是否影响存档格式、隐私、网络请求或部署（如是，需同步更新 `PRIVACY.md` / 文档）：
- Screenshots (if UI changed — paste directly into this PR description; do **not** commit game-asset screenshots to Git) / 界面前后截图（请直接粘贴到 PR 描述中，勿提交至仓库）：

## DCO Sign-off / DCO 签署

- [ ] Every commit includes `Signed-off-by` (`git commit -s`), and I certify I have the right to submit this contribution under the project's license ([`DCO.txt`](https://github.com/jadevo1ce/onicanvas/blob/main/DCO.txt)). / 我的每个提交均包含 `Signed-off-by`，且我有权按项目许可提交这些内容。
