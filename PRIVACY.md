# Privacy Policy

**English** · [简体中文](PRIVACY.zh-CN.md)

Effective date: 2026-08-23 (last reviewed: 2026-12-30)

This policy applies to the official instance operated by the project maintainers at <https://onicanvas.com/>. Third-party self-hosted instances are operated independently and may have different logging, storage, and privacy practices.

## Normal local use (without explicit submission)

Your canvas is saved in your browser's local storage so you can continue editing across refreshes. Normal editing requires no account and does **not** automatically upload your canvas to official servers.

If you select “Don’t show again” on an announcement, your browser remembers that choice locally for that announcement. This preference is never sent to the server.

To prevent an older open browser tab from overwriting a newer save schema during version upgrades, different save versions use separate local storage keys. Upgrades read the older copy while preserving it untouched; edits across versions remain isolated and are never merged automatically. Clearing the active canvas does not remove older version copies; clearing all site data in your browser removes all local copies.

The app currently includes **no** advertising scripts, third-party behavioral analytics, or cross-site trackers. Infrastructure components (browser, CDN, Nginx, and cloud hosting) may still process standard technical logs—such as IP addresses, request timestamps, paths, User-Agent strings, and error logs—for delivery, security, rate limiting, and troubleshooting.

## In-app feedback

Only when you explicitly submit feedback through **Feedback & Discussion** does the server receive:

- The problem description you write;
- Up to 3 images you choose to attach;
- Page URL, browser User-Agent, viewport dimensions, and browser language;
- Your current canvas JSON **only if** you check the option to attach it.

The application does not write IP addresses into saved feedback records, though the server performs in-memory per-IP rate limiting and reverse proxies or cloud infrastructure may retain standard access logs. Feedback is used to reproduce bugs, verify game data, improve features, prevent abuse, and notify maintainers when email notifications are configured.

Feedback is currently retained until manually deleted by maintainers or until an explicit automated retention policy is introduced. The admin interface is restricted to maintainers with administrative credentials. Please do not include passwords, access tokens, private personal details, or content you do not have the right to share.

## Share links and official showcases

- **Official `/c/` showcases:** Maintained by project maintainers, do not expire automatically, and retain revision history for demonstration and rollback. Visitors cannot create or modify `/c/` showcases via public APIs; editing an opened showcase only modifies your local browser copy.
- **User `/s/` share links:** When you explicitly generate a share link, the server stores your canvas JSON along with creation time, expiration time, file size, save version, node count, and edge count. Share links:
  - Use unpredictable random IDs, but anyone with the link can view the canvas;
  - Expire after **180 days** by default and are automatically cleaned up;
  - Are not intended for secrets, personal data, or long-term archival backups;
  - Cannot currently be revoked by users ahead of expiry—contact the maintainers promptly if sensitive content was shared by mistake.

## Local data and user choices

You can clear locally stored canvases and unit/language preferences at any time via your browser's site-data settings. Clearing browser data, using private browsing, or schema migrations can result in loss of local data; back up important canvases by exporting JSON or PNG files.

You can opt out of attaching screenshots, uploading canvases with feedback, or creating share links. Core local calculation features do not depend on any server upload.

## Data sharing and security

We do not sell feedback or canvas data. Infrastructure providers (hosting, CDN, storage, email delivery, and DDoS/security tooling) may process data strictly as technical service providers. Maintainers may also use anonymized summaries of reported issues to improve automated tests, documentation, and public bug tracking.

We apply access controls, strict attachment type and size checks, rate limiting, and `no-store` headers on admin routes, though no internet service can guarantee absolute security.

## Access, deletion, and policy updates

To inquire about or request deletion of feedback or a share link you submitted, contact the maintainers via **Feedback & Discussion** in the top-right corner of <https://onicanvas.com/> and include the feedback ID or full share URL along with enough context to confirm ownership. Because the service has no user accounts, maintainers may be unable to verify anonymous ownership; when ownership cannot be confirmed, we prioritize preventing unauthorized disclosure.

Material changes to data handling will update this document and be noted in [`CHANGELOG.md`](CHANGELOG.md).
