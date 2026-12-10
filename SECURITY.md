# Security Policy

**English** · [简体中文](SECURITY.zh-CN.md)

## Supported versions

ONI Canvas is currently in public beta. Security fixes target the live deployment on <https://onicanvas.com/> and the latest code on the `main` branch. Older commits, third-party forks, and self-hosted modifications are not separately maintained.

## Reporting a vulnerability privately

**Please do not disclose unpatched security vulnerabilities publicly** in GitHub issues, discussions, comment sections, group chats, or social media.

Use one of the following private channels:

1. **GitHub Private Vulnerability Reporting** (preferred when enabled): submit a private advisory via the repository's **Security → Advisories** tab on GitHub.
2. **In-app fallback:** open **Feedback & Discussion** in the top-right corner of <https://onicanvas.com/> and prefix your message with **`[Security]`**. Do **not** attach real user data, live secrets, or full credentials capable of taking over a system.

A helpful report includes:

- Affected page, API endpoint, and release or commit hash;
- Minimal reproduction steps and expected impact;
- Browser, operating system, and network environment used for testing;
- Any temporary workaround you identified;
- Redacted screenshots or request samples (with no sensitive data).

If both channels are unavailable, open a minimal public issue **without any vulnerability details** asking the maintainer to establish a private channel.

## Response process

Maintainers will make a best effort to:

1. Acknowledge receipt and assess severity and scope;
2. Coordinate with the reporter if additional details are needed;
3. Deploy a fix to the live service and commit the patch;
4. Publish a concise security note for broadly impactful issues, crediting the reporter with their permission.

During beta we do not commit to a fixed SLA, but we prioritize issues that could lead to remote code execution, authentication bypass, feedback attachment disclosure, arbitrary file access, cross-site scripting (XSS), or service abuse.

## Good-faith research boundaries

We welcome good-faith security testing against your own canvases and test data. Please do **not**:

- Access, modify, or disclose other users' feedback submissions, attachments, or shared canvases;
- Run high-frequency automated scans or load tests that disrupt normal users;
- Establish persistent access, move laterally, or read unrelated host data;
- Publicly release exploit details before a fix is deployed.

This policy is not a bug bounty program and does not authorize activity that violates applicable laws or third-party terms of service.
