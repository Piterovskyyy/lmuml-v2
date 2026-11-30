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
3. The application starts against the restored database without reseeding it. The original test account can sign in, read the same prediction, and see 10 points in the ranking. Player and prediction counts and the Flyway version match the source.

The script reports the backup and recovery durations and when it observed the test save succeed. Prediction rows have no stored write timestamp. The script removes the temporary archive and both projects' volumes after the rehearsal.

## Production recovery

A logical dump covers one database. Keep cluster roles and configuration in a separate recovery procedure so owners and grants can be restored. The local timings describe this fictional dataset. Production scheduling, encryption, off-site copies, and recovery objectives are covered separately in the deployment plan. [PostgreSQL 18 backup and restore](https://www.postgresql.org/docs/18/backup.html) · [Deployment plan](deployment-plan.md)
