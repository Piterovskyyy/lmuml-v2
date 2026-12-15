# Publishing a release

A release pairs the backend and frontend container images from one Git commit with the Flyway version verified in rehearsal. The release manifest records immutable image references for deployment.

## Run the workflow

1. Open the **CI** workflow in GitHub Actions and choose **Run workflow**.
2. Select `main` and enable `publish_release`. Start the run.
3. Download the `release-manifest-<sha>-<attempt>` artifact from the completed run. It contains `release-manifest.json`.

CI runs the frontend, Node, and backend tests before it builds the two Linux amd64 images. A fresh [deployment rehearsal](rehearsal.md) then runs Flyway and checks HTTPS, WebSocket reconnect, and prediction persistence. CI reads the latest successful versioned migration from the rehearsal database. It passes that version and the tested images to the publisher in an artifact retained for one day.

The publisher uses the workflow token with `packages: write` to push the images to `ghcr.io/<owner>/<repo>-backend` and `ghcr.io/<owner>/<repo>-web`. Each receives a `sha-<sha>-<run-id>-<attempt>` tag. GitHub Container Registry controls package visibility and access separately. If publication is denied, check that the workflow repository can write to both packages. [GitHub Container Registry documentation](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry).

If a run fails, inspect its logs and start a fresh manual run after addressing the failure. A failed attempt may have pushed one image. Use the manifest artifact from a successful run to identify a complete pair.

## Read the manifest

| Field | Meaning |
| --- | --- |
| `schemaVersion` | Version of the manifest format |
| `gitCommit` | Full Git SHA checked out for the build and rehearsal |
| `workflowRun` | GitHub Actions run that verified and published the images |
| `flywayVersion` | Latest successful versioned migration in the rehearsal database |
| `images.backend` | Registry reference ending in the backend manifest digest |
| `images.frontend` | Registry reference ending in the frontend manifest digest |

Use the `@sha256:…` references from the manifest to pull the pair. Keep the manifests for the deployed and previous versions with the deployment records so they remain available after the Actions artifacts expire.

## Deploy and roll back

Publishing ends at the registry and manifest. Deployment is a separate operation covered by the [deployment plan](deployment-plan.md). The web image defaults to Caddy with a local certificate authority. Public HTTPS requires the target proxy and certificate configuration.

An image rollback can restore the previous backend and frontend when that backend supports the current database schema. Applied Flyway migrations and player writes remain in place. Rehearse schema compatibility and database recovery separately before relying on either procedure.

V26 requires the matching backend and frontend for prediction writes. The updated client submits both team IDs, and the backend persists them with the pick. Treat a rollback to a pre-V26 writer as a database recovery scenario and account for predictions recorded after migration.

For V48, pause prediction writes and catalog workers during the rollout. Apply Flyway, replace the backend and workers, then serve the matching frontend before resuming writes. A pre-V48 backend can update a prediction without advancing its revision. Old browser tabs must reload to use the new write contract.
