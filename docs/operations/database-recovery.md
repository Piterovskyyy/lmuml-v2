# PostgreSQL recovery rehearsal

This rehearsal verifies that a PostgreSQL backup can restore a player's account, saved prediction, and ranking. It uses fictional data and two disposable Compose projects. Each project gets its own PostgreSQL instance and a randomly assigned loopback HTTPS port.

## Run the rehearsal

With Docker running, run these commands from the repository root.

```sh
docker compose -f deploy/rehearsal/compose.yaml build
mise exec node -- node scripts/rehearse-database-recovery.mjs
```

## What the rehearsal checks

1. The application registers a test player and saves a 2:1 prediction through its HTTPS API. The script sets the fixture result to 2:1, then records the prediction, ranking, row counts, and Flyway version.
2. `pg_dump` creates a custom-format archive. The script loads it into an empty database on a fresh PostgreSQL instance with the same test roles. `pg_restore --single-transaction --exit-on-error` gives the restore a single commit. [PostgreSQL 18 pg_dump](https://www.postgresql.org/docs/18/app-pgdump.html) · [PostgreSQL 18 pg_restore](https://www.postgresql.org/docs/18/app-pgrestore.html)
3. The script replays a second player's post-backup closure before startup. It checks that login data is erased and a second replay makes no change.
4. The application starts against the restored database without reseeding it. The original test account can sign in, read the same prediction, and see 10 points in the ranking. Player and prediction counts and the Flyway version match the source.

The script reports the backup and recovery durations and when it observed the test save succeed. Prediction rows have no stored write timestamp. The script removes the temporary archive and both projects' volumes after the rehearsal.

## Production recovery

A logical dump covers one database. Keep cluster roles and configuration in a separate recovery procedure so owners and grants can be restored. The local timings describe this fictional dataset. Production scheduling, encryption, off-site copies, and recovery objectives are covered separately in the deployment plan. [PostgreSQL 18 backup and restore](https://www.postgresql.org/docs/18/backup.html) · [Deployment plan](deployment-plan.md)

## Reconcile closures before opening a restored database

A backup predating an account closure still contains that player's old credentials. Keep the application, workers and ingress stopped. Identify every closure after the backup checkpoint from an independent recovery record such as a surviving source or a separately retained PostgreSQL recovery stream. Match immutable player UUIDs only. Never infer identity from a reused email or display name.

1. Restore into an isolated database and confirm its schema version. If the restored schema predates V55, complete the migration checks first.
2. Load the verified UUIDs into a temporary table `later_closures(player_id uuid primary key)` in a restricted maintenance session. Keep the records separate from the backup. Retain them only while a restorable backup can predate the closure.
3. In a transaction, replay the following query and verify that the second query returns no rows. A UUID absent from the backup can belong to a player created after the checkpoint. Resolve each such case against the recovery record.

```sql
SELECT lmuml.close_player(p.id, p.credential_version)
FROM later_closures c JOIN lmuml.players p ON p.id = c.player_id
WHERE p.closed_at IS NULL;

SELECT p.id FROM later_closures c JOIN lmuml.players p ON p.id = c.player_id
WHERE p.closed_at IS NULL OR p.email IS NOT NULL OR p.password_hash IS NOT NULL
   OR EXISTS (SELECT FROM lmuml.player_device_sessions s WHERE s.player_id = p.id)
   OR EXISTS (SELECT FROM lmuml.prediction_changes h WHERE h.player_id = p.id);
```

4. Invalidate restored sessions and outstanding reset tokens before reopening. Check one unaffected player and their settled points. If the independent record is missing or incomplete, keep public access closed and restore from a later verified checkpoint.

The release rehearsal simulates a closure after the dump, replays it twice and checks the surviving player's score. Production still requires independent retention and monitoring.
