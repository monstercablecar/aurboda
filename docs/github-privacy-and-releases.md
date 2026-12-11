# GitHub, private data and deployments

GitHub is the source of truth for shared code. Put changes on a focused branch, open a PR into `feat/foghouse-customizations`, review the diff and passing checks, then merge without rebasing. Record the deployed commit separately from the branch head. An open PR or merged commit does not mean the server has been updated.

For this personal fork, completed bounded Astra review of the final substantive changes satisfies the review gate after findings are resolved. Do not wait for upstream's `needs-review` automation or require a duplicate GitHub-posted approval. A private-composite review covers a public feature delta only when the exact changed bytes are verified equivalent. Straightforward documentation and cosmetic changes keep their specialist-review exemption. Current-head CI and secret scans, actual review-thread resolution, merge authorization, clean merge state and GitHub-enforced protections still apply. See [the fork review policy](../AGENTS.md#personal-fork-review-and-merge-policy); upstream contributions retain upstream's review process.

Keep runtime environment files, database exports, uploaded Resources, account records, browser sessions and raw operational logs outside Git. Ignore rules prevent accidental adds; they do not remove files already committed. Never paste a suspected credential into an issue, PR, workflow log or screenshot.

Use portable server examples in documentation and GitHub no-reply attribution for fork contributions. Browser setup derives this installation's address from its current origin; a new Android installation requires an explicit server address. Existing saved server choices remain intact. Removing deployment-specific source or identifiers from the current tree does not erase earlier commits, other refs, PR discussions or distributed release assets; historical cleanup requires a separately coordinated scope. Source changes do not update an existing deployment.

## Checks

The Secret scan workflow uses a pinned, SHA-256-verified Gitleaks release. It scans all fetched Git history on pushes and PRs with a read-only token and does not persist checkout credentials. Findings fail the job. Public output contains only rule identifiers, file locations and commit fingerprints; secret values and raw reports are not uploaded. Do not make this pass by broadly excluding tests or accepting a whole baseline. Inspect each candidate and document any narrowly scoped false-positive exception.

This is a credential-pattern check, not proof that there is no personal information. Review docs, fixtures, images, commit metadata, PR text, logs and release artifacts too. Contributor attribution and the published server address are identifiable public metadata; they are not API credentials. Personal health, family, employment and account records do not belong in the repository.

If a real credential was exposed, revoke or rotate it first, then remove the source and address retained history/caches with the repository owner. A later deletion commit does not make a published secret private. Do not force-push rewritten history without explicit coordination.

## November 13 audit checkpoint

A local pattern scan inspected 2,665 distinct blobs across the initial Foghouse publication and each published integration snapshot. It found two credential-URL candidates: runtime string interpolation and an `example.com` rejection-test fixture, both non-secrets. No recognizable service tokens, private keys, JWTs or sensitive runtime filenames were found in that scope. This is not a complete scan of inherited upstream history; the GitHub full-history job covers the fetched branch/tag history separately.

The fork had no releases or release assets, one PR and no inline PR review comments at inspection. The PR body contains implementation and validation notes. Documentation and examples include contributor attribution, a local username/path and the public server hostname. Those identifiers remain public, including in commit history. No claim is made that the repository is anonymous or that all possible sensitive data can be detected automatically.

The first full-history Gitleaks run flagged 13 candidates. Each was inspected at its original commit: five public assessment catalog keys, one public exercise key, five UUID fixture references, and two uses of a synthetic test signing key. `.gitleaksignore` records only those exact commit/file/rule/line fingerprints with explanations. No file, rule or broad historical baseline is excluded. The scan must pass again after these exceptions are applied.

## Live update boundary

The tested application tree is the merge from PR #1, commit `b01a01c244790b52e06ef05c652f4c02e0bb9fde`. Its backend, web and Android CI passed. The server update is authorized but was not executed in the audit session: local service-manager and network-socket access were denied. Do not describe it as deployed until exact-version health checks succeed.

Deploy an immutable checkout of the reviewed commit, not the older dirty source folder. Preserve that folder, take and validate database and Resources-volume backups, retain the running image for rollback, then build with the commit as the release label. Verify local/public `/api/status`, authentication rejection on private APIs, migrations and custom-feature smoke tests. Keep operational evidence private. A code rollback does not reverse database migrations.

The merged upstream release can seed a public Feed relay on HTTPS instances. Review that setting as part of deployment; publishing code does not subscribe the running server. Official upstream APK and container publishing remain restricted to upstream. The separately authorized [fork APK channel](fork-android-releases.md) publishes only signed Android assets from reviewed public source; it does not publish a server image.

The Feature Control PR's full-history scan also inspected the concurrently published privacy branch. It flagged `docs/data-access.md` at `a1d6b317` line 42: a documentation table row describing client/code/token persistence and linking to the central database source file. The entire line is ordinary prose and a source path, with no credential. Its exact fingerprint is recorded in `.gitleaksignore`; no path, rule or commit range is excluded.

## November 23 integration scan

The all-fetched-history scan additionally inspected the released upstream source. Five candidates were reviewed at their original commits: one public VAPID application-server key in a base64 round-trip test (no private signing key), and the public GAD-7/PEG catalogue stable identifiers in two upstream snapshots after their move to the shared API package. Only the exact commit/file/rule/line fingerprints are added to `.gitleaksignore`; no file, rule or commit range is excluded. Runtime settings, synthetic browser sessions, screenshots and raw validation logs remain outside Git.
