__TDM__

**Warning**: this software is still in pre-pre-alpha version, do not use it in production!

## About

The TDM is a display manager for EPICS-based control system.

## Build and run

Use [Node.js](https://nodejs.org/) 24 and npm. From a checkout of this repository, run

```sh
npm ci
npm run build
npm run start:built
```

`npm run build` compiles TypeScript, builds the production renderer bundles and copies the required assets into `dist/`. A compilation error stops the build. Use `npm run typecheck` to check types without writing output.

`npm start` builds and launches the desktop app in one command. Use `npm run web` for web mode. TDM keeps its settings under `~/.tdm/`.

For development, run `npm run dev` and wait for webpack to finish its first build. Run `npm run start:built` in another terminal. Webpack watches renderer changes. For main-process changes, rerun `npm run compile` and restart Electron.

The packaging commands `npm run build-mac`, `npm run build-linux`, `npm run build-windows` and `npm run build-all` rebuild first and write to `out/`. Packaging and signing require the corresponding platform tools and credentials.

## Regression tests

| Command | Coverage |
| --- | --- |
| `npm test` | Compile and check process boundaries, independent channel classes, all four channel protocols, IPC, terminal requests, sequence transitions and widget data. No IOC or display server is required. |
| `npm run test:renderer` | Build and run a hidden Electron window against the production bundle. This requires a desktop session and a loopback socket. |
| `npm run test:renderer:dev` | Run the hidden Electron tests with React development diagnostics enabled. |
| `npm run test:ci` | Run the development renderer and Node tests, build an unsigned host application in a temporary directory, then repeat the Electron tests against its production archive. GitHub Actions uses this on pushes and pull requests. |
| `npm run test:epics` | Compile and exercise CA and PVA against a temporary PVXS soft IOC on loopback. |
| `python3 -B tests/integration/script_client.py` | After a build, check concurrent requests in the staged Python client. GitHub Actions runs this with the Python standard library. |

The live test requires **PVXS** binaries `softIocPVX`, `pvxget` and `pvxput`. Set `PVXS_BIN` to their directory, or put them together under `~/Tools/pvxs/bin/<EPICS_HOST_ARCH>` or on `PATH`. For example, on Apple silicon, run

```sh
PVXS_BIN="$HOME/Tools/pvxs/bin/darwin-aarch64" npm run test:epics
```

The live test creates its database and working files in a temporary directory, uses private PV names and dynamically selected ports, and stops its own IOC on exit. It uses PVXS for the PVA server and command-line checks. The tools directory is read-only to the test.

TDM preserves PVA 64-bit integers outside JavaScript's safe integer range as decimal strings on reads and monitor updates. The current `epics-tca` write encoder rounds those integers, so TDM rejects such writes.
