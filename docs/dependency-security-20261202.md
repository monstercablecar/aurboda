# December 2 dependency security update

The dependency graph uses patched releases for three advisories added or updated
in the advisory database on December 1:

| Package       | Resolved version | Affected use and advisory                                                                                                         |
| ------------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `cross-spawn` | 7.1.0            | MCP SDK and OpenAPI tooling; [Windows batch-file argument escaping](https://github.com/advisories/GHSA-ghv9-86vm-4v8m)            |
| `ws`          | 8.23.0           | jsdom; [unbounded automatic pong buffering](https://github.com/advisories/GHSA-37g9-w4hg-h9qr)                                    |
| `glob`        | 14.0.6           | Test-container archiving and OpenAPI tooling; [ignore-pattern expansion limit](https://github.com/advisories/GHSA-qxr8-q827-836c) |

Overrides cover the affected resolved versions, including both paths to `glob`.
The existing archiver override still supplies its required synchronous API. The
72-hour minimum release age, registry-only transitive dependencies and existing
PostgreSQL patch remain in force. The lockfile records registry integrity hashes.

The advisory severity describes the dependency issue; it does not establish that
every platform or application path is exploitable. In particular, the cross-spawn
issue concerns Windows command processing. Updating GitHub source does not update
an existing deployment or an already distributed Android application.
