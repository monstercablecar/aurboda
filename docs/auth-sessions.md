# Revocable sessions and connected MCP clients

This source repair is prepared for the public fork and changes the authentication contract. Publishing it does not deploy it to existing installations.

Login, signup, passkeys, recovery and OIDC return opaque revocable session credentials. The central database stores their SHA-256 hashes, account generation, creation time and revocation time. Every REST and MCP request checks durable state; private media cookies revalidate their original bearer through the same middleware. No positive session cache can outlive revocation. Database unavailability refuses access. Existing account plan, deleted-username, media ownership and browser account-switch fences remain in force.

Direct sessions have no automatic idle or absolute expiry in this repair, preserving long-running native and push-client operation. Their lifetime ends on current-session logout, account recovery/reset, or account deletion. A separately generated API token is independent of its parent after issuance. Minting it revalidates the parent's current session inside the account transaction, so a completed logout prevents subsequent minting.

Password reset and recovery sign-in both invalidate all prior direct sessions, MCP grants and pending OAuth codes. Recovery token validation/consumption, verified-email checks, password update when requested, generation increment, invalidation, and replacement session are one central PostgreSQL transaction. No production role privilege is widened. A rollback retains the old password, credentials and recovery link. A committed reset is not reported as a failure merely because its audit notification cannot be written. A lost commit response requires fresh authentication/recovery, never restoring old credentials.

OIDC flows carry a database-issued start timestamp. Callback authentication rejects flows started at or before the last account reset, including legacy flows without that timestamp; login codes carry the generation validated under the account lock. Explicit link insertion checks that captured generation again. Missing legacy generation is rejected. Password, passkey and OAuth consent proofs cannot be upgraded across a reset; issuance validates the captured generation under the account lock.

Connected apps in Settings lists account-owned MCP authorizations and permits revocation. Client names are self-reported; consent also shows client ID and destination. Consent explicitly discloses private Journal data and broad read/create/update/delete capabilities, including applicable sharing, account and administrator actions. Existing plan/account restrictions apply; no new granular scopes are implied. OAuth remains MCP-only.

OAuth access tokens retain one-hour expiry and refresh tokens thirty-day expiry. Refresh consumes the old token and inserts both successors in one PostgreSQL transaction. The linked old access token is revoked at the same time. Code exchange validates client, redirect and PKCE before consumption. Account then grant then token/code locks coordinate exchange, refresh, reset and revocation. A concurrent losing refresh receives invalid_grant without invalidating the winning successor. Grants and generations survive process restart.

Requests that have already begun an authorized operation cannot be undone by revocation. MCP validates again immediately before each actual callback. Neither this check nor logout can retract data already delivered to a client.

## Compatibility and operation

Activation rejects all old username-only AES tokens and grantless OAuth tokens. Every web/native user signs in once; manually configured integrations replace copied API tokens; OAuth clients reconnect and explicitly authorize. The login response shape is unchanged. No secret values, bearer credentials, journal text or photo records are added to logs or connection-list responses.

Do not run old and new accepting binaries concurrently at activation. Before any separately authorized deployment, recheck the live immutable source/image, preserve all latest private overlays, make matched protected backups, rehearse additive migrations against an isolated restoration, and approve the reauthentication cost. This implementation has only synthetic database validation; it has not migrated production or restored a production backup.

Ordinary rollback to the prior binary is unsafe: it accepts legacy credentials and ignores durable revocations. Use a forward fix or a reviewed compatibility build that enforces the persistent state. Retain generations/revocations and newer user data. Never restore an older authentication database or delete new metadata to make old tokens work again.
