# TDM

TDM is a display manager for [EPICS](https://epics-controls.org/) control systems. You draw displays with the mouse, connect their widgets to process variables (PVs), and use them to watch and control your equipment. TDM runs as a desktop program on Windows, macOS and Linux, or as a web server for the browser.

> **Warning:** TDM is still at an early stage of development. Do not use it in production.

![Some of the widgets of TDM in the demo display](images/widgets.png)

**Contents:** [Features](#features) · [Install](#install) · [First steps](#first-steps) · [PV names](#pv-names) · [Files](#files-that-tdm-opens) · [Tools](#tools) · [Rules, macros and scripts](#rules-macros-and-scripts) · [Command line](#command-line) · [Web mode](#web-mode) · [Build from source](#build-from-source) · [Source code](#source-code) · [Help and contact](#help-and-contact)

## Features

- **Channel Access and PV Access.** Both clients are part of TDM. You do not need to install EPICS on the computer.
- **More than 30 kinds of widgets,** from texts, meters and sliders to tables, plots, camera images and embedded displays.
- **An editor in every display window.** Switch between operating and editing with the right mouse button. There is undo and redo, a grid, and tools to align widgets.
- **Displays of other programs.** TDM opens files from EDM, Phoebus and StripTool and converts them on the fly.
- **Profiles.** Each profile holds the EPICS addresses and settings for one environment, for example the control room or a test stand.
- **Tools for PVs:** Probe, Data Viewer with archived data, PV Table, PV Monitor, Channel Graph and more.
- **Rules, macros, formulas and scripts** make displays react to values. Scripts are written in Python or JavaScript.
- **One process for each display window.** A display that hangs does not stop the others.

## Install

Download the file for your computer from the [releases page](https://github.com/diverhao/tdm/releases).

| System | File | How to start TDM |
| --- | --- | --- |
| macOS, Apple silicon | `TDM-<version>-arm64.dmg` | Open it, drag `TDM.app` into the Applications folder, then open TDM |
| macOS, Intel | `TDM-<version>.dmg` | The same |
| Windows, Intel or AMD | `win-unpacked.zip` | Unzip it into any folder, then open `TDM.exe` |
| Windows, ARM | `win-arm64-unpacked.zip` | The same |
| Linux, Intel or AMD | `linux-unpacked.zip` | Unzip it into any folder, then run `./tdm` |
| Linux, ARM | `linux-arm64-unpacked.zip` | The same |

TDM runs on macOS 13 or later, Windows 10 or later, and on the Linux distributions that Chromium supports.

Everything that TDM needs is in the package. Only Python scripts of displays need Python on the computer, see [below](#rules-macros-and-scripts).

## First steps

1. **Create a profile.** Click **+** in the first window. Open its menu with the three dots and choose **Edit**.
2. **Tell TDM where your IOCs are.** Add their addresses to `EPICS_CA_ADDR_LIST` in the category *EPICS CA Settings*. For PV Access use the category *EPICS PVA Settings*. Then save.
3. **Click the profile to run it.** The main window opens. It has a button for each tool, and shows small pictures of the open displays.
4. **Click "Create new display".** The new window is in editing mode.
5. **Add a widget.** Click the background with the right mouse button, choose for example **Create Monitor Widget → Text Update**, and draw a rectangle.
6. **Connect it to a PV.** Click the widget, enter the PV name under **Channel** in the sidebar, and press Enter.
7. **Run the display.** Click the background with the right mouse button and choose **Execute Display**.

The folder [`src/test/tdmDemo`](src/test/tdmDemo) has a demo of nearly all widgets. Start a soft IOC with `tdm-demo.db`, then open `tdm-demo.tdl` in TDM.

## PV names

| Name | Meaning |
| --- | --- |
| `ca://SYS:TEMP` | A PV over Channel Access |
| `pva://SYS:TEMP` | A PV over PV Access |
| `pva://SYS:GROUP/temperature` | One field of a PV Access structure |
| `SYS:TEMP` | A PV over the *Default Protocol* of the profile, normally Channel Access |
| `loc://count = 3` | A variable that exists only in this display window, here with 3 as its first value |
| `glb://count` | A variable that all display windows of this TDM share |
| `=[SYS:A] + 2 * [SYS:B]` | A formula of other PVs |

A local or global variable can also be a list of states: `loc://valve:["Closed", "Open"] = 1`.

PV Access has integers with 64 bits, which JavaScript cannot hold exactly when they are very large. TDM shows such a number as it is, but it does not write one, because the value could be rounded on the way.

## Files that TDM opens

| File | Origin |
| --- | --- |
| `.tdl` | TDM's own displays, in JSON |
| `.edl` | [EDM](https://github.com/gnartohl/edm) displays |
| `.bob`, `.plt` | [Phoebus](https://github.com/ControlSystemStudio/phoebus) displays and Data Browser plots |
| `.stp` | StripTool plots |
| `.db`, `.template` | EPICS databases, their PVs are shown in a PV Table |

Files of other programs are converted when they are opened, and the original file is not changed. The **File Converter** in the main window converts whole folders into `.tdl` files, and copies the other files in them. Files that are already in the destination folder are replaced.

## Tools

All tools start from the main window. Probe, Data Viewer, PV Table and PV Monitor can also be opened for the PVs of a widget with the right mouse button.

| Tool | Use |
| --- | --- |
| Probe | Everything about one PV: value, limits, alarm state and record fields |
| Data Viewer | Values over time, live and from the archive |
| PV Table | Many PVs in a list, to compare and set their values |
| PV Monitor | A log of every new value of a PV |
| Channel Graph | The records that are linked to a PV, as a graph |
| Seq Graph | Paste the code of a sequencer program to see its states as a graph |
| CaSnooper, Casw | Who searches for PVs on the network, and which Channel Access servers announce themselves |
| File Browser, Text Editor, Calculator | Small helpers for daily work |
| Profile and runtime info, TDM Log | The settings in use, and what TDM is doing |

**Archived data:** the Data Viewer reads old values from an [EPICS Archiver Appliance](https://epicsarchiver.readthedocs.io/) or an Oracle database. For the appliance, enter the *Archiver Appliance Retrieval Address* in the category *EPICS Custom Environment* of the profile. The settings for Oracle are in the category *Archive*, which only the profiles made for SNS have from the start.

## Rules, macros and scripts

**Rules** change a widget while the display runs, for example its color, its size, or whether it is visible. A rule has a condition such as `[SYS:TEMP] > 50`. While a PV in the condition is not connected, the condition is false, except if it asks for that itself: `[SYS:TEMP] == undefined`.

**Macros** let one display serve many devices. Write `$(NAME)` or `${NAME}` in PV names and texts. Define the values in the display, in an Action Button that opens the display, or with `--macros` on the command line.

**Scripts** belong to a display. They run while the display is in operating mode. This one watches one PV and writes to another:

```python
import sys
# the folder with WsPvClient.py in the TDM package
sys.path.append("<TDM package>/resources/app.asar.unpacked/dist/mainProcess/mainProcess")
import WsPvClient

client = WsPvClient.WsPvClient()

def on_change(data):
    value = data.get("value")
    if value is not None:
        client.put("loc://double", 2 * value)

client.monitor("SYS:TEMP", on_change)
client.run()
```

On macOS the folder `resources` is `TDM.app/Contents/Resources`. The Python packages `websocket-client` and `rel` must be installed. *Python Command* in the profile sets which Python is used.

## Command line

```text
TDM [options] [display files]
```

| Option | Effect |
| --- | --- |
| `--profile "Control Room"` | Run this profile without asking |
| `--settings <file>` | Use another file with profiles. The normal one is `~/.tdm/profiles.json` |
| `--macros "SYS=ring, SUB_SYS=bpm"` | Macros for all displays, also for files that you open by hand. A link in a display passes them on with *Use Parent Macros* |
| `--also-open-defaults` | Open the default displays of the profile, too |
| `--attach` | Open the files in a TDM that is already running. Without it, `--profile` and `--settings` always start a new TDM |
| `--attach <port>` | The same for a certain TDM. Its number is in its main window |
| `--log-level <level>` | `fatal`, `error`, `warn`, `info`, `debug` or `trace` |
| `--main-process-mode web` | Run as a web server |
| `--http-server-port <port>` | Port of the web server, 3000 if not given |
| `--help` | Show all options |

The program is `TDM.app/Contents/MacOS/TDM` on macOS, `TDM.exe` on Windows and `tdm` on Linux. For example:

```sh
/Applications/TDM.app/Contents/MacOS/TDM --profile "Control Room" --macros "SYS=ring" main.tdl
```

## Web mode

```sh
/Applications/TDM.app/Contents/MacOS/TDM --main-process-mode web --profile "Control Room"
```

Then open `http://localhost:3000`. The first page is the first of the *Default TDL Files* in the profile. Without `--profile`, TDM uses the first profile.

- **TDM only answers its own computer.** For other computers, put a web server such as nginx in front of it. It must forward WebSocket connections, too.
- **TDM has no login.** The web server in front must decide who may come in.
- **Visitors can write to PVs.** Set *Disable PUT* to `YES` in the profile if they should only watch.
- **Visitors cannot run commands or scripts.** They can only use files in the folders of the default displays, the *Default Search Paths* and the *File Browser Bookmarks* of the profile. The option `--web-full-access` removes both limits, so use it only if you trust everyone who can reach the server.

## Build from source

You need [Node.js](https://nodejs.org/) 24 with npm.

```sh
git clone https://github.com/diverhao/tdm.git
cd tdm
npm ci
npm start
```

The first start downloads Electron. To download it earlier, for example before you disconnect from the internet, run `npx install-electron --no`.

| Command | Effect |
| --- | --- |
| `npm start` | Build TDM and start it |
| `npm run web` | Build TDM and start it as a web server |
| `npm run build` | Only build, the result is in `dist/` |
| `npm run start:built` | Start what was built before. Options follow after `--`, for example `npm run start:built -- --profile "Test"` |
| `npm run typecheck` | Check the types without writing files |
| `npm run dev` | Watch the source of the windows and build it again after each change |
| `npm run build-mac`, `build-linux`, `build-windows`, `build-all` | Build the packages, the result is in `out/` |

For development, start `npm run dev`, wait for its first build, and run `npm run start:built` in another terminal. After a change in the main process, run `npm run compile` and start TDM again.

A package that is signed needs your own signing certificate.

## Source code

TDM is written in TypeScript with [Electron](https://www.electronjs.org/) and React. The main process talks to the IOCs, the files and the archive. Each display window draws one display. They exchange messages, and neither uses code of the other.

| Folder | Content |
| --- | --- |
| `src/mainProcess` | The main process: windows, files, PVs, web server |
| `src/mainProcess/file` | Reading displays, and the converters for EDM, Phoebus and StripTool |
| `src/rendererProcess` | The windows: widgets, sidebars, tools and help pages |
| `src/common` | What both sides use, for example the form of the messages |
| `src/test/tdmDemo` | The demo displays, their database and scripts |
| `scripts` | Helpers for the build |
| `vendor` | The package file of the EPICS client |

The Channel Access and PV Access client is [epics-tca](https://github.com/diverhao/epics-tca). It has its own repository and its own tests. TDM does not get it from npm, but from the file `vendor/epics-tca-2.0.3.tgz` in this project. After a change in the library, make a new file and install it:

```sh
cd ../epics-tca
npm ci
npm test
npm pack --pack-destination ../tdm/vendor
cd ../tdm
npm install ./vendor/epics-tca-<version>.tgz
```

Please read [AGENTS.md](AGENTS.md) for the coding conventions before you change something.

## Help and contact

- **Documentation:** click **Help** in the main window, or read it [online](https://diverhao.github.io/misc/tdm/help/HelpWindow.html).
- **Questions and problems:** Hao Hao, Oak Ridge National Laboratory, haoh@ornl.gov
- **Developers:** Hao Hao and Bixiao Zhao

## License

[MIT](https://opensource.org/license/mit)
