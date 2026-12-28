# Steps of a release

A release is a push to `main` with a version in `package.json` that has no tag. The Release workflow checks it, tags it, and publishes the binaries. The site follows on its own.

1. Name the version in `package.json`, and give `CHANGELOG.md` a section `## X.Y.Z`. The workflow fails without that section, and uses it as the notes of the release.
2. Check that tree:

   ```bash
   bun run build
   bun run test:go & bun run check & bun test & wait
   ```

3. When `host/internal/adapters/outbound/sqlite/schema.go` changed since the last tag, try the new build on a copy of the live data:

   ```bash
   .agents/skills/release/scripts/try-migration.sh
   ```

   It fails when a row is lost, and says whether the live version can still read the result.

4. Commit the work, then the version on its own: `chore: raise the version to X.Y.Z`. Push `main`.
5. Wait for the workflow: `gh run watch <id> --exit-status`. About 4 minutes.
6. Put it live:

   ```bash
   .agents/skills/release/scripts/go-live.sh
   ```

   It backs up the binary, the unit and the data, runs `babavoss update`, and holds the binary against the published checksum.

7. Look at Home and one session on `http://127.0.0.1:7777`.
