# Rolling back

> **First Responder:** You bring back the last version that worked, and look for the cause once it runs.

The backups are in `.local/backups/live-<time>-<version>/`: `babavoss`, `babavoss.service`, and `data/`.

## When the new version does not serve

- ~~Mend it and build again~~ → **Put the old binary back:** Copy it over `~/.local/bin/babavoss` and run `systemctl --user restart babavoss`. The backup is minutes old, and a mended build is checked by nobody.
- **Attend — Whether the old version reads the new database:** `scripts/try-migration.sh` said so before the release. If it does not, the data has to go back too, and what was done since is lost: ask first.
- **Mute — Reset and delete as repairs:** A session in `error` has its state untouched. Either one destroys what you are trying to bring back.
