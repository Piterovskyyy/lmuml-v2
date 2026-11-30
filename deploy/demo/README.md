# Public portfolio demo

The demo runs the regular release images with a separate PostgreSQL database. It includes three rounds, standings, a leaderboard, revealed picks, and a populated match centre. All teams, results, and player records in the demo database are fictional. Visitors can try the in-browser prediction preview at `/?demo=1#typy`.

Caddy routes the public read API and WebSocket. It blocks account, administration, and prediction writes. The real football provider and password-reset mail are disabled. Use the [local rehearsal](../../docs/operations/rehearsal.md) to try registration and persistent predictions.

## Start the demo on a host

1. Use a Linux host with Docker Compose. Point a demo hostname at it and allow HTTP and HTTPS on ports 80 and 443. Run the demo separately from any database that contains real player data.
2. Take `images.backend` and `images.frontend` from the [release manifest](../../docs/operations/release.md). Configure these digest references and a domain in a private env file. Generate unique values for the three database passwords and keep the file readable only by the operator.

   | Variable | Value |
   | --- | --- |
   | `LMUML_DEMO_BACKEND_IMAGE` | Backend reference from the manifest |
   | `LMUML_DEMO_WEB_IMAGE` | Frontend reference from the manifest |
   | `LMUML_DEMO_SITE` | Public HTTPS origin |
   | `LMUML_DEMO_ADMIN_PASSWORD` | Dedicated PostgreSQL administrator password |
   | `LMUML_DEMO_MIGRATOR_PASSWORD` | Dedicated PostgreSQL migration password |
   | `LMUML_DEMO_APP_PASSWORD` | Dedicated PostgreSQL runtime password |

3. Pull and start the stack from the repository root.

```sh
docker compose --env-file /path/to/demo.env -f deploy/demo/compose.yaml pull
docker compose --env-file /path/to/demo.env -f deploy/demo/compose.yaml up --detach --wait
mise exec node -- node deploy/demo/check-demo.mjs https://demo.example.com
```

With a public DNS name and both ports reachable, Caddy manages the certificate. For a loopback rehearsal, use the local rehearsal image tags, set `LMUML_DEMO_SITE=https://localhost`, `LMUML_DEMO_TLS='tls internal'`, `LMUML_DEMO_BIND_ADDRESS=127.0.0.1`, and `LMUML_DEMO_HTTP_PORT=0` / `LMUML_DEMO_HTTPS_PORT=0`. Use `docker compose port web 443` to read the published port. Copy the public CA certificate to a temporary file and pass its path as `NODE_EXTRA_CA_CERTS` when invoking the smoke check. The [HTTPS rehearsal](../../docs/operations/rehearsal.md#verify-https-and-websocket) shows both commands.

Test `/#ranking`, `/#typy-graczy`, `/#tabela`, and `/?demo=1#typy` on mobile. The first finished match, FC Północ versus KS Południe, includes the match timeline, lineups, and both kinds of statistics.
