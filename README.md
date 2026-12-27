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

`npm start` builds and launches the desktop app in one command. Use `npm run web` for web mode. TDM keeps its settings under `~/.tdm/`. In web mode the visitors cannot run commands, and they can use only the files in the folders of the default displays, the search paths and the File Browser bookmarks of the profile. The option `--web-full-access` removes both limits. TDM prints all its command line options at each start.

For development, run `npm run dev` and wait for webpack to finish its first build. Run `npm run start:built` in another terminal. Webpack watches renderer changes. For main-process changes, rerun `npm run compile` and restart Electron.

The packaging commands `npm run build-mac`, `npm run build-linux`, `npm run build-windows` and `npm run build-all` rebuild first and write to `out/`. Packaging and signing require the corresponding platform tools and credentials.

## Regression tests

| Command | Coverage |
| --- | --- |
| `npm test` | Compile and run the unit tests: the CA and PVA library against small test servers on loopback, all four channel protocols, IPC, the windows and files of the main process, web mode, the converters, and the behavior of the widgets. No IOC or display server is required. |
| `npm run test:renderer` | Build and run the hidden Electron tests against the production bundle: the complete program from start to quit with a temporary home folder, every type of widget in all states, what the widgets draw and how they react to a real mouse and keyboard, converted Phoebus displays, the memory that a page holds after many changes, the main window, the display windows and their tools. This requires a desktop session and loopback sockets. After a build, `node scripts/run-integration.cjs windows` runs only `tests/integration/windows.cjs`. |
| `npm run test:renderer:dev` | Run the hidden Electron tests with React development diagnostics enabled. |
| `npm run test:ci` | Run the development renderer and Node tests, build an unsigned host application in a temporary directory, then repeat the Electron tests against its production archive. GitHub Actions uses this on pushes and pull requests. |
| `npm run test:epics` | Compile and exercise CA and PVA against a temporary PVXS soft IOC on loopback. |
| `node tests/long-run/start.cjs --hours 10 --out <folder>` | After a build: the complete program in real operation for hours, hidden, with about 30 large displays and three PVXS soft IOCs on loopback that fail and come back. Every two minutes all displays must show the right values. Each run needs a folder of its own, and ends with exit code 1 if there was a fault. `node tests/long-run/report.cjs <folder>` shows how memory, processor time and speed have changed. |
| `python3 -B tests/integration/script_client.py` | After a build, check concurrent requests in the staged Python client. GitHub Actions runs this with the Python standard library. |

The live test requires **PVXS** binaries `softIocPVX`, `pvxget` and `pvxput`. Set `PVXS_BIN` to their directory, or put them together under `~/Tools/pvxs/bin/<EPICS_HOST_ARCH>` or on `PATH`. For example, on Apple silicon, run

```sh
PVXS_BIN="$HOME/Tools/pvxs/bin/darwin-aarch64" npm run test:epics
```

The live test creates its database and working files in a temporary directory, uses private PV names and dynamically selected ports, and stops its own IOC on exit. It uses PVXS for the PVA server and command-line checks. The tools directory is read-only to the test.

TDM preserves PVA 64-bit integers outside JavaScript's safe integer range as decimal strings on reads and monitor updates. It rejects writes of such integers, because the value could be rounded on the way.

## The EPICS client library

`src/mainProcess/epics-tca` is TDM's own copy of the `epics-tca` library (Channel Access and PV Access in TypeScript). It started from version 1.1.33 and is developed here, together with its tests in `tests/epics-tca`; the npm package is not used. The reference for its behavior is the source code of EPICS base for Channel Access and of PVXS for PV Access.
