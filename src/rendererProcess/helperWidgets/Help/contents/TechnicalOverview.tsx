import * as React from "react";
import { LINK, IMG, ARTICLE, P, H2, H3, CODE, parseTree, TREEWRAP } from "../Elements"

const treeStr = `

├── common
│   ├── bits.ts
│   ├── Dbd.ts
│   ├── Epics.ts
│   ├── EpicsDate.ts
│   ├── filePath.ts
│   ├── formatNumber.ts
│   ├── GlobalMethods.ts
│   ├── GlobalVariables.ts
│   ├── hexadecimal.ts
│   ├── isPathInside.ts
│   ├── Log.ts
│   ├── Macros.ts
│   ├── mergePvaData.ts
│   ├── phoebusFunctions.ts
│   ├── ProfileCategoryGenerators.ts
│   ├── resources
│   │   ├── css
│   │   │   ├── fonts
│   │   │   │   ├── KaTeX_AMS-Regular.ttf
│   │   │   │   ├── KaTeX_AMS-Regular.woff
│   │   │   │   ├── KaTeX_AMS-Regular.woff2
│   │   │   │   ├── KaTeX_Caligraphic-Bold.ttf
│   │   │   │   ├── KaTeX_Caligraphic-Bold.woff
│   │   │   │   ├── KaTeX_Caligraphic-Bold.woff2
│   │   │   │   ├── KaTeX_Caligraphic-Regular.ttf
│   │   │   │   ├── KaTeX_Caligraphic-Regular.woff
│   │   │   │   ├── KaTeX_Caligraphic-Regular.woff2
│   │   │   │   ├── KaTeX_Fraktur-Bold.ttf
│   │   │   │   ├── KaTeX_Fraktur-Bold.woff
│   │   │   │   ├── KaTeX_Fraktur-Bold.woff2
│   │   │   │   ├── KaTeX_Fraktur-Regular.ttf
│   │   │   │   ├── KaTeX_Fraktur-Regular.woff
│   │   │   │   ├── KaTeX_Fraktur-Regular.woff2
│   │   │   │   ├── KaTeX_Main-Bold.ttf
│   │   │   │   ├── KaTeX_Main-Bold.woff
│   │   │   │   ├── KaTeX_Main-Bold.woff2
│   │   │   │   ├── KaTeX_Main-BoldItalic.ttf
│   │   │   │   ├── KaTeX_Main-BoldItalic.woff
│   │   │   │   ├── KaTeX_Main-BoldItalic.woff2
│   │   │   │   ├── KaTeX_Main-Italic.ttf
│   │   │   │   ├── KaTeX_Main-Italic.woff
│   │   │   │   ├── KaTeX_Main-Italic.woff2
│   │   │   │   ├── KaTeX_Main-Regular.ttf
│   │   │   │   ├── KaTeX_Main-Regular.woff
│   │   │   │   ├── KaTeX_Main-Regular.woff2
│   │   │   │   ├── KaTeX_Math-BoldItalic.ttf
│   │   │   │   ├── KaTeX_Math-BoldItalic.woff
│   │   │   │   ├── KaTeX_Math-BoldItalic.woff2
│   │   │   │   ├── KaTeX_Math-Italic.ttf
│   │   │   │   ├── KaTeX_Math-Italic.woff
│   │   │   │   ├── KaTeX_Math-Italic.woff2
│   │   │   │   ├── KaTeX_SansSerif-Bold.ttf
│   │   │   │   ├── KaTeX_SansSerif-Bold.woff
│   │   │   │   ├── KaTeX_SansSerif-Bold.woff2
│   │   │   │   ├── KaTeX_SansSerif-Italic.ttf
│   │   │   │   ├── KaTeX_SansSerif-Italic.woff
│   │   │   │   ├── KaTeX_SansSerif-Italic.woff2
│   │   │   │   ├── KaTeX_SansSerif-Regular.ttf
│   │   │   │   ├── KaTeX_SansSerif-Regular.woff
│   │   │   │   ├── KaTeX_SansSerif-Regular.woff2
│   │   │   │   ├── KaTeX_Script-Regular.ttf
│   │   │   │   ├── KaTeX_Script-Regular.woff
│   │   │   │   ├── KaTeX_Script-Regular.woff2
│   │   │   │   ├── KaTeX_Size1-Regular.ttf
│   │   │   │   ├── KaTeX_Size1-Regular.woff
│   │   │   │   ├── KaTeX_Size1-Regular.woff2
│   │   │   │   ├── KaTeX_Size2-Regular.ttf
│   │   │   │   ├── KaTeX_Size2-Regular.woff
│   │   │   │   ├── KaTeX_Size2-Regular.woff2
│   │   │   │   ├── KaTeX_Size3-Regular.ttf
│   │   │   │   ├── KaTeX_Size3-Regular.woff
│   │   │   │   ├── KaTeX_Size3-Regular.woff2
│   │   │   │   ├── KaTeX_Size4-Regular.ttf
│   │   │   │   ├── KaTeX_Size4-Regular.woff
│   │   │   │   ├── KaTeX_Size4-Regular.woff2
│   │   │   │   ├── KaTeX_Typewriter-Regular.ttf
│   │   │   │   ├── KaTeX_Typewriter-Regular.woff
│   │   │   │   └── KaTeX_Typewriter-Regular.woff2
│   │   │   ├── katex.min.css
│   │   │   └── prism.css
│   │   ├── dbd
│   │   │   ├── aaiRecord.dbd
│   │   │   ├── aaoRecord.dbd
│   │   │   ├── aiRecord.dbd
│   │   │   ├── aoRecord.dbd
│   │   │   ├── aSubRecord.dbd
│   │   │   ├── biRecord.dbd
│   │   │   ├── boRecord.dbd
│   │   │   ├── calcoutRecord.dbd
│   │   │   ├── calcRecord.dbd
│   │   │   ├── compressRecord.dbd
│   │   │   ├── dbCommon.dbd
│   │   │   ├── dfanoutRecord.dbd
│   │   │   ├── eventRecord.dbd
│   │   │   ├── fanoutRecord.dbd
│   │   │   ├── histogramRecord.dbd
│   │   │   ├── int64inRecord.dbd
│   │   │   ├── int64outRecord.dbd
│   │   │   ├── longinRecord.dbd
│   │   │   ├── longoutRecord.dbd
│   │   │   ├── lsiRecord.dbd
│   │   │   ├── lsoRecord.dbd
│   │   │   ├── mbbiDirectRecord.dbd
│   │   │   ├── mbbiRecord.dbd
│   │   │   ├── mbboDirectRecord.dbd
│   │   │   ├── mbboRecord.dbd
│   │   │   ├── menuAlarmSevr.dbd
│   │   │   ├── menuAlarmStat.dbd
│   │   │   ├── menuConvert.dbd
│   │   │   ├── menuFtype.dbd
│   │   │   ├── menuGlobal.dbd
│   │   │   ├── menuIvoa.dbd
│   │   │   ├── menuOmsl.dbd
│   │   │   ├── menuPini.dbd
│   │   │   ├── menuPost.dbd
│   │   │   ├── menuPriority.dbd
│   │   │   ├── menuScan.dbd
│   │   │   ├── menuSimm.dbd
│   │   │   ├── menuYesNo.dbd
│   │   │   ├── permissiveRecord.dbd
│   │   │   ├── printfRecord.dbd
│   │   │   ├── pvdbcrAddRecord.dbd
│   │   │   ├── pvdbcrAllRecords.dbd
│   │   │   ├── pvdbcrProcessRecord.dbd
│   │   │   ├── pvdbcrRemoveRecord.dbd
│   │   │   ├── pvdbcrScalarArrayRecord.dbd
│   │   │   ├── pvdbcrScalarRecord.dbd
│   │   │   ├── pvdbcrTraceRecord.dbd
│   │   │   ├── selRecord.dbd
│   │   │   ├── seqRecord.dbd
│   │   │   ├── stateRecord.dbd
│   │   │   ├── stdRecords.dbd
│   │   │   ├── stringinRecord.dbd
│   │   │   ├── stringoutRecord.dbd
│   │   │   ├── subArrayRecord.dbd
│   │   │   ├── subRecord.dbd
│   │   │   └── waveformRecord.dbd
│   │   ├── deploy
│   │   │   └── tdm.desktop
│   │   ├── fonts
│   │   │   ├── CourierPrime
│   │   │   │   ├── CourierPrime.ttf
│   │   │   │   ├── CourierPrimeBold.ttf
│   │   │   │   ├── CourierPrimeBoldItalic.ttf
│   │   │   │   └── CourierPrimeItalic.ttf
│   │   │   ├── IBM_Plex_Mono
│   │   │   │   ├── IBMPlexMono-Bold.ttf
│   │   │   │   ├── IBMPlexMono-BoldItalic.ttf
│   │   │   │   ├── IBMPlexMono-Italic.ttf
│   │   │   │   └── IBMPlexMono-Regular.ttf
│   │   │   ├── Inter
│   │   │   │   ├── Inter-Italic-VariableFont_opsz,wght.ttf
│   │   │   │   └── Inter-VariableFont_opsz.ttf
│   │   │   ├── LiberationSans
│   │   │   │   ├── LiberationSans-Bold.ttf
│   │   │   │   ├── LiberationSans-BoldItalic.ttf
│   │   │   │   ├── LiberationSans-Italic.ttf
│   │   │   │   └── LiberationSans-Regular.ttf
│   │   │   └── nimbus-roman-no9-l
│   │   │       ├── GNU General Public License.txt
│   │   │       ├── NimbusRomNo9L-Med.otf
│   │   │       ├── NimbusRomNo9L-MedIta.otf
│   │   │       ├── NimbusRomNo9L-Reg.otf
│   │   │       └── NimbusRomNo9L-RegIta.otf
│   │   ├── help
│   │   │   ├── architect.png
│   │   │   ├── architect2.png
│   │   │   ├── edit-01.gif
│   │   │   ├── edit-02.gif
│   │   │   ├── edit-03.png
│   │   │   ├── edit-04.gif
│   │   │   ├── edit-05.gif
│   │   │   ├── empty-display-window-editing.png
│   │   │   ├── getStarted-00.png
│   │   │   ├── getStarted-01.gif
│   │   │   ├── getStarted-02.gif
│   │   │   ├── getStarted-03.png
│   │   │   ├── getStarted-04.gif
│   │   │   ├── getStarted-05.gif
│   │   │   ├── getStarted-06.gif
│   │   │   ├── getStarted-07.png
│   │   │   ├── getStarted-08.gif
│   │   │   ├── getStarted-09.gif
│   │   │   ├── getStarted-casnooper.png
│   │   │   ├── getStarted-casw.png
│   │   │   ├── getStarted-channelgraph.png
│   │   │   ├── getStarted-dataviewer.png
│   │   │   ├── getStarted-file-converter.png
│   │   │   ├── getStarted-probe.png
│   │   │   ├── getStarted-profile-runtime-info.png
│   │   │   ├── getStarted-pvtable.png
│   │   │   ├── getStarted-seqgraph.png
│   │   │   ├── open-profiles-file.gif
│   │   │   ├── operation-01.png
│   │   │   ├── Profile-01.png
│   │   │   ├── tdm-chatbase.gif
│   │   │   ├── usage-example-01.png
│   │   │   ├── usage-example-02.png
│   │   │   ├── usage-example-03.gif
│   │   │   ├── usage-example-04.gif
│   │   │   ├── usage-example-05.gif
│   │   │   ├── usage-example-06.png
│   │   │   ├── usage-example-07.gif
│   │   │   └── usage-example-08.png
│   │   ├── js
│   │   │   └── prism.js
│   │   ├── profiles
│   │   │   ├── profiles-sns-office-user.json
│   │   │   ├── server.cert
│   │   │   └── server.key
│   │   ├── symbolGallery
│   │   │   └── pnid
│   │   │       ├── Actuator.svg
│   │   │       ├── Cone_type.svg
│   │   │       └── Knock-out_drum.svg
│   │   ├── tdls
│   │   │   └── blank.html
│   │   └── webpages
│   │       ├── add-child-symbol.svg
│   │       ├── add-symbol.svg
│   │       ├── arrowDown-2.svg
│   │       ├── arrowDown-thin.svg
│   │       ├── arrowDown.svg
│   │       ├── arrowRight-thin-white.svg
│   │       ├── arrowUp-2.svg
│   │       ├── arrowUp-thin.svg
│   │       ├── arrowUp.svg
│   │       ├── atom.svg
│   │       ├── blank.svg
│   │       ├── chemistry.svg
│   │       ├── context-menu-web-mode-reload-display.png
│   │       ├── copy-symbol.svg
│   │       ├── delete-symbol.svg
│   │       ├── details-symbol.svg
│   │       ├── dna.svg
│   │       ├── document-symbol.svg
│   │       ├── download-from-cloud-symbol.svg
│   │       ├── folder-symbol.svg
│   │       ├── gallery.svg
│   │       ├── gridlines.svg
│   │       ├── horizontal-pan-left.svg
│   │       ├── horizontal-pan-right.svg
│   │       ├── horizontal-zoom-in.svg
│   │       ├── horizontal-zoom-out.svg
│   │       ├── icon-linux.png
│   │       ├── icon-linux.svg
│   │       ├── icon-macos.png
│   │       ├── icon-macos.svg
│   │       ├── icon-windows.ico
│   │       ├── icon-windows.png
│   │       ├── icon-windows.svg
│   │       ├── icons-linux
│   │       │   ├── 1024x1024.png
│   │       │   ├── 128x128.png
│   │       │   ├── 16x16.png
│   │       │   ├── 24x24.png
│   │       │   ├── 256x256.png
│   │       │   ├── 32x32.png
│   │       │   ├── 48x48.png
│   │       │   ├── 512x512.png
│   │       │   └── 64x64.png
│   │       ├── legend-symbol.svg
│   │       ├── login.html
│   │       ├── modify-symbol.svg
│   │       ├── opacity-bar.png
│   │       ├── open-file-symbol.svg
│   │       ├── open-link-symbol.svg
│   │       ├── pause.svg
│   │       ├── play.svg
│   │       ├── refresh-symbol.svg
│   │       ├── save-to-file.svg
│   │       ├── scale-2y.svg
│   │       ├── scale-y.svg
│   │       ├── settings.svg
│   │       ├── Spallation_neutron_source_logo.png
│   │       ├── star.svg
│   │       ├── trend.svg
│   │       ├── vertical-pan-down.svg
│   │       ├── vertical-pan-up.svg
│   │       ├── vertical-zoom-in.svg
│   │       ├── vertical-zoom-out.svg
│   │       ├── view-file-symbol.svg
│   │       └── web-symbol.svg
│   └── types
│       ├── IpcEventArgType.ts
│       ├── ipcSchema.ts
│       ├── static-assets.d.ts
│       ├── type_checker.ts
│       ├── type_dbd.ts
│       ├── type_Files.ts
│       ├── type_schema.ts
│       ├── type_utilityWindow.ts
│       └── type_widget_tdl.ts
├── mainProcess
│   ├── archive
│   │   ├── ArchiverAppliance.ts
│   │   ├── ArchiverAppliances.ts
│   │   ├── arrangeSamples.ts
│   │   ├── requestArchiveData.ts
│   │   └── Sql.ts
│   ├── arg
│   │   └── ArgParser.ts
│   ├── channel
│   │   ├── CaChannelAgent.ts
│   │   ├── ChannelAgentsManager.ts
│   │   ├── EpicsConnection.ts
│   │   ├── EpicsMonitor.ts
│   │   ├── GlobalChannelAgent.ts
│   │   ├── internalChannelSample.ts
│   │   ├── LocalChannelAgent.ts
│   │   ├── PropertyMonitor.ts
│   │   ├── PropertyMonitorQueue.ts
│   │   └── PvaChannelAgent.ts
│   ├── epics-tca
│   │   ├── Beacon
│   │   │   └── Beacon.ts
│   │   ├── CARepeater
│   │   │   ├── CARepeater.ts
│   │   │   ├── CARepeaterClient.ts
│   │   │   ├── CARepeaterLauncher.ts
│   │   │   └── runCARepeater.ts
│   │   ├── Channel
│   │   │   ├── Channel.ts
│   │   │   ├── ChannelMonitor.ts
│   │   │   ├── Dbr.ts
│   │   │   └── DbrStruct.ts
│   │   ├── Context
│   │   │   ├── Context.ts
│   │   │   └── ReadWriteIos.ts
│   │   ├── ECA
│   │   │   └── ECA.ts
│   │   ├── Global
│   │   │   ├── Constants.ts
│   │   │   ├── Environment.ts
│   │   │   └── GlobalMethods.ts
│   │   ├── index.ts
│   │   ├── Intervals
│   │   │   └── Intervals.ts
│   │   ├── NetworkStats
│   │   │   └── NetworkStats.ts
│   │   ├── Promises
│   │   │   └── Promises.ts
│   │   ├── PvaData
│   │   │   ├── DataDecoder.ts
│   │   │   ├── DataEncoder.ts
│   │   │   ├── PvaData_typeEncoding.ts
│   │   │   ├── PvaMethods.ts
│   │   │   ├── PvRequest.ts
│   │   │   ├── README.PvaData.md
│   │   │   ├── TypeDecoder.ts
│   │   │   └── TypeEncoder.ts
│   │   ├── TCPTransport
│   │   │   ├── ReceiveBuffer.ts
│   │   │   ├── TCPTransport.ts
│   │   │   └── TCPTransports.ts
│   │   ├── Timeouts
│   │   │   └── Timeouts.ts
│   │   └── UDPTransport
│   │       ├── portIsBoundInUdp.ts
│   │       ├── SearchAddresses.ts
│   │       └── UDPTransport.ts
│   ├── file
│   │   ├── BobExpressionParser.ts
│   │   ├── BobFormulaParser.ts
│   │   ├── BobMacroReplacer.ts
│   │   ├── BobPropertyConverter.ts
│   │   ├── BobRuleConverter.ts
│   │   ├── bobRuleNames.ts
│   │   ├── bobs
│   │   │   ├── 3dViewer.bob
│   │   │   ├── ActionButton.bob
│   │   │   ├── Arc.bob
│   │   │   ├── Array.bob
│   │   │   ├── BooleanButton.bob
│   │   │   ├── ByteMonitor.bob
│   │   │   ├── CheckBox.bob
│   │   │   ├── ChoiceButton.bob
│   │   │   ├── Clock.bob
│   │   │   ├── ComboBox.bob
│   │   │   ├── DataBrowser.bob
│   │   │   ├── DigitalClock.bob
│   │   │   ├── Ellipse.bob
│   │   │   ├── EmbeddedDisplay.bob
│   │   │   ├── FileSelector.bob
│   │   │   ├── Group.bob
│   │   │   ├── Image.bob
│   │   │   ├── Knob.bob
│   │   │   ├── Label.bob
│   │   │   ├── LED.bob
│   │   │   ├── LEDMultiState.bob
│   │   │   ├── Meter.bob
│   │   │   ├── NavigationTabs.bob
│   │   │   ├── Picture.bob
│   │   │   ├── Polygon.bob
│   │   │   ├── Polyline.bob
│   │   │   ├── ProgressBar.bob
│   │   │   ├── RadioButton.bob
│   │   │   ├── Rectangle.bob
│   │   │   ├── ScaledSlider.bob
│   │   │   ├── Scrollbar.bob
│   │   │   ├── SlideButton.bob
│   │   │   ├── Spinner.bob
│   │   │   ├── StripChart.bob
│   │   │   ├── Symbol.bob
│   │   │   ├── Table.bob
│   │   │   ├── Tabs.bob
│   │   │   ├── Tank.bob
│   │   │   ├── TemplateInstance.bob
│   │   │   ├── TextEntry.bob
│   │   │   ├── TextSymbol.bob
│   │   │   ├── TextUpdate.bob
│   │   │   ├── Thermometer.bob
│   │   │   ├── WebBrowser.bob
│   │   │   └── XYPlot.bob
│   │   ├── bobTerms.ts
│   │   ├── convertBobPvName.ts
│   │   ├── DbdReader.ts
│   │   ├── DbParser.ts
│   │   ├── EdlConverter.ts
│   │   ├── EdlFileConverterThread.ts
│   │   ├── estimateTextWidth.ts
│   │   ├── fileAccess.ts
│   │   ├── FileReader.ts
│   │   ├── getSeverityPvName.ts
│   │   ├── listFolder.ts
│   │   ├── LocalFontsReader.ts
│   │   ├── readRemoteText.ts
│   │   ├── splitBobGroup.ts
│   │   ├── StpConverter.ts
│   │   ├── upgradeBobWidget.ts
│   │   ├── widgetConverters
│   │   │   ├── ActionButton
│   │   │   │   └── ActionButtonHelper.ts
│   │   │   ├── Arc
│   │   │   │   └── ArcHelper.ts
│   │   │   ├── BaseWidget
│   │   │   │   └── BaseWidgetHelper.ts
│   │   │   ├── BooleanButton
│   │   │   │   └── BooleanButtonHelper.ts
│   │   │   ├── ByteMonitor
│   │   │   │   └── ByteMonitorHelper.ts
│   │   │   ├── Canvas
│   │   │   │   └── CanvasHelper.ts
│   │   │   ├── CheckBox
│   │   │   │   └── CheckBoxHelper.ts
│   │   │   ├── ChoiceButton
│   │   │   │   └── ChoiceButtonHelper.ts
│   │   │   ├── ComboBox
│   │   │   │   └── ComboBoxHelper.ts
│   │   │   ├── DataViewer
│   │   │   │   └── DataViewerHelper.ts
│   │   │   ├── EdmSymbol
│   │   │   │   └── EdmSymbolHelper.tsx
│   │   │   ├── EmbeddedDisplay
│   │   │   │   └── EmbeddedDisplayHelper.ts
│   │   │   ├── Group
│   │   │   │   └── GroupHelper.tsx
│   │   │   ├── Image
│   │   │   │   └── ImageHelper.tsx
│   │   │   ├── Label
│   │   │   │   └── LabelHelper.ts
│   │   │   ├── LED
│   │   │   │   └── LEDHelper.ts
│   │   │   ├── LEDMultiState
│   │   │   │   └── LEDMultiStateHelper.ts
│   │   │   ├── Media
│   │   │   │   └── MediaHelper.ts
│   │   │   ├── Meter
│   │   │   │   └── MeterHelper.ts
│   │   │   ├── Polyline
│   │   │   │   └── PolylineHelper.ts
│   │   │   ├── RadioButton
│   │   │   │   └── RadioButtonHelper.ts
│   │   │   ├── Rectangle
│   │   │   │   └── RectangleHelper.ts
│   │   │   ├── Repeater
│   │   │   │   └── RepeaterHelper.tsx
│   │   │   ├── ScaledSlider
│   │   │   │   └── ScaledSliderHelper.ts
│   │   │   ├── SlideButton
│   │   │   │   └── SlideButtonHelper.tsx
│   │   │   ├── Spinner
│   │   │   │   └── SpinnerHelper.tsx
│   │   │   ├── Symbol
│   │   │   │   └── SymbolHelper.ts
│   │   │   ├── Tank
│   │   │   │   └── TankHelper.ts
│   │   │   ├── TextEntry
│   │   │   │   └── TextEntryHelper.ts
│   │   │   ├── TextSymbol
│   │   │   │   └── TextSymbolHelper.ts
│   │   │   ├── TextUpdate
│   │   │   │   └── TextUpdateHelper.ts
│   │   │   ├── Thermometer
│   │   │   │   └── ThermometerHelper.tsx
│   │   │   └── XYPlot
│   │   │       └── XYPlotHelper.ts
│   │   └── writeFileSafely.ts
│   ├── global
│   │   ├── GlobalMethods.ts
│   │   ├── GlobalVariables.ts
│   │   ├── tdmInstances.ts
│   │   └── withTimeLimit.ts
│   ├── helpers
│   │   ├── EdlFileConverter.ts
│   │   └── EdlFileConverterThread.ts
│   ├── mainProcess
│   │   ├── ApplicationMenu.ts
│   │   ├── caMessages.ts
│   │   ├── CameraStreams.ts
│   │   ├── CaSnooperServer.ts
│   │   ├── CaswServer.ts
│   │   ├── DisconnectedDisplays.ts
│   │   ├── IpcManagerOnMainProcess.ts
│   │   ├── LogViewers.ts
│   │   ├── MainProcess.ts
│   │   ├── processUsage.ts
│   │   ├── Rpc.ts
│   │   ├── splitCommand.ts
│   │   ├── SymbolGallery.ts
│   │   ├── webFiles.ts
│   │   ├── webRequests.ts
│   │   ├── WebServer.ts
│   │   ├── webSocketOrigin.ts
│   │   ├── WsOpenerServer.ts
│   │   ├── WsPvClient.py
│   │   ├── WsPvClient.ts
│   │   └── WsPvServer.ts
│   ├── profile
│   │   ├── hideOraclePassword.ts
│   │   ├── Profile.ts
│   │   └── Profiles.ts
│   ├── standaloneTools
│   │   └── tget.ts
│   ├── startMainProcess.ts
│   └── windows
│       ├── DisplayWindow
│       │   ├── ContextMenuDesktop.ts
│       │   ├── createWebPageWindow.ts
│       │   ├── DisplayWindow.html
│       │   ├── DisplayWindowAgent.ts
│       │   ├── DisplayWindowAttachedScript.ts
│       │   ├── DisplayWindowChannel.ts
│       │   ├── DisplayWindowChannelsManager.ts
│       │   ├── DisplayWindowEmbeddedDisplay.ts
│       │   ├── DisplayWindowFile.ts
│       │   ├── DisplayWindowFileBrowser.ts
│       │   ├── DisplayWindowIpc.ts
│       │   ├── DisplayWindowLifeCycleManager.ts
│       │   ├── DisplayWindowTerminal.ts
│       │   ├── DisplayWindowTextEditor.ts
│       │   ├── DisplayWindowUtilities.ts
│       │   ├── HeldPushButtons.ts
│       │   ├── preload.ts
│       │   ├── SampleQueue.ts
│       │   └── ScriptMonitors.ts
│       ├── HelpWindow
│       │   └── HelpWindow.html
│       ├── MainWindow
│       │   ├── MainWindow.html
│       │   ├── MainWindowAgent.ts
│       │   ├── MainWindowFile.ts
│       │   ├── MainWindowIpc.ts
│       │   ├── MainWindowLifeCycleManager.ts
│       │   ├── MainWindowUtilities.ts
│       │   └── preload.ts
│       ├── TdlPreviewer.ts
│       ├── UtilityWindow
│       │   └── UtilityWindowFactory.ts
│       ├── WindowAgentsManager.ts
│       ├── WindowFileAccess.ts
│       ├── askToDiscardChanges.ts
│       └── windowOptions.ts
├── rendererProcess
│   ├── channel
│   │   ├── CaChannel.ts
│   │   ├── ChannelConnector.ts
│   │   ├── ChannelCreator.ts
│   │   ├── ChannelPropertyGetters.ts
│   │   ├── ChannelsManager.ts
│   │   ├── ChannelUpdates.ts
│   │   ├── characterText.ts
│   │   ├── findFirstChannelName.ts
│   │   ├── GlbChannel.ts
│   │   ├── LocChannel.ts
│   │   ├── parseCaInput.ts
│   │   ├── parseEnumInput.ts
│   │   ├── parseInternalInput.ts
│   │   ├── parseNumberText.ts
│   │   ├── parsePvaInput.ts
│   │   ├── Promises.ts
│   │   ├── PvaChannel.ts
│   │   ├── ReadWriteIos.ts
│   │   ├── signedIntegerSize.ts
│   │   ├── splitChannelNames.ts
│   │   ├── type_inputOptions.ts
│   │   └── WrittenWords.ts
│   ├── global
│   │   ├── copyText.ts
│   │   ├── followMouse.ts
│   │   ├── FontsData_HelpWindow.ts
│   │   ├── FontsData.ts
│   │   ├── GlobalVariables.tsx
│   │   ├── highlightCode.ts
│   │   ├── HoldRepeat.ts
│   │   ├── leaveInputField.ts
│   │   ├── PlotCanvas.ts
│   │   ├── PlotHelpers.ts
│   │   ├── snapToGrid.ts
│   │   └── WebGlStarter.ts
│   ├── helperWidgets
│   │   ├── Canvas
│   │   │   ├── Canvas.tsx
│   │   │   └── CanvasSidebar.tsx
│   │   ├── ChannelNameHint
│   │   │   ├── ChannelNameHint.tsx
│   │   │   ├── ChannelNameLookup.ts
│   │   │   └── useChannelNameHint.tsx
│   │   ├── ColorPicker
│   │   │   ├── Collapsible.tsx
│   │   │   ├── ColorPicker.tsx
│   │   │   ├── getElementAbsolutePosition.ts
│   │   │   ├── Helper.tsx
│   │   │   ├── HexInput.tsx
│   │   │   ├── HSVPicker.tsx
│   │   │   ├── OpacityPicker.tsx
│   │   │   ├── PresetColor.tsx
│   │   │   ├── PresetColors.tsx
│   │   │   ├── RGBInput.tsx
│   │   │   └── TransparencyPattern.tsx
│   │   ├── ErrorBoundary
│   │   │   └── ErrorBoundary.tsx
│   │   ├── GroupSelection
│   │   │   ├── GroupSelection2.tsx
│   │   │   └── GroupSelectionSidebar2.tsx
│   │   ├── Help
│   │   │   ├── contents
│   │   │   │   ├── ConfigureWebServer.tsx
│   │   │   │   ├── Dummy.tsx
│   │   │   │   ├── Edit.tsx
│   │   │   │   ├── GetStarted.tsx
│   │   │   │   ├── Macro.tsx
│   │   │   │   ├── Operation.tsx
│   │   │   │   ├── Overview.tsx
│   │   │   │   ├── Profile.tsx
│   │   │   │   └── TechnicalOverview.tsx
│   │   │   ├── Elements.tsx
│   │   │   └── Help.tsx
│   │   ├── MouseSelectionRegion
│   │   │   └── MouseSelectionRegion.tsx
│   │   ├── PacketBuffer
│   │   │   └── PacketBuffer.ts
│   │   ├── PeekComponents
│   │   │   └── PeekComponents.ts
│   │   ├── Prompt
│   │   │   ├── Prompt.tsx
│   │   │   ├── PromptInputBoxHandlers.ts
│   │   │   ├── PromptOnDisplayWindow.tsx
│   │   │   └── PromptOnMainWindow.tsx
│   │   ├── Root
│   │   │   ├── Root.tsx
│   │   │   └── WidgetChunks.ts
│   │   ├── RuleComponents
│   │   │   ├── RuleAngle.tsx
│   │   │   ├── RuleCheckBoxComponent.tsx
│   │   │   ├── RuleChoicesComponent.tsx
│   │   │   ├── RuleColorComponent.tsx
│   │   │   ├── RuleComponent.tsx
│   │   │   ├── RuleEmbeddedDisplaySelectTabIndex.tsx
│   │   │   └── RuleInputComponent.tsx
│   │   ├── SharedElements
│   │   │   ├── DropDownMenu.tsx
│   │   │   ├── GridLines.tsx
│   │   │   ├── isEnterKey.ts
│   │   │   ├── JsonViewer.tsx
│   │   │   ├── MacrosTable.tsx
│   │   │   ├── parseNumberField.ts
│   │   │   ├── RectangleButton.tsx
│   │   │   ├── Scale.tsx
│   │   │   ├── SidebarBlocks.tsx
│   │   │   ├── StepSettings.tsx
│   │   │   └── useSliderDrag.ts
│   │   ├── SidebarComponents
│   │   │   ├── commitSidebarEdit.ts
│   │   │   ├── moveEntry.ts
│   │   │   ├── selectSidebarFile.ts
│   │   │   ├── SidebarActionCheckBox.tsx
│   │   │   ├── SidebarActionCloseDisplayWindowItem.tsx
│   │   │   ├── SidebarActionConfirmOnWrite.tsx
│   │   │   ├── SidebarActionExecuteCommandItem.tsx
│   │   │   ├── SidebarActionItems.tsx
│   │   │   ├── SidebarActionOpenDisplayItem.tsx
│   │   │   ├── SidebarActionOpenWebpageItem.tsx
│   │   │   ├── SidebarActionWritePvItem.tsx
│   │   │   ├── SidebarAngle.tsx
│   │   │   ├── SidebarByteMonitorBitNamesTable.tsx
│   │   │   ├── SidebarByteMonitorBitValueColors.tsx
│   │   │   ├── SidebarCanvasScript.tsx
│   │   │   ├── SidebarChannelName.tsx
│   │   │   ├── SidebarChannelNames.tsx
│   │   │   ├── SidebarCheckBox.tsx
│   │   │   ├── SidebarColor.tsx
│   │   │   ├── SidebarComponent.tsx
│   │   │   ├── SidebarDataViewerChannelNames.tsx
│   │   │   ├── SidebarDiscreteStateItem.tsx
│   │   │   ├── SidebarDiscreteStateItems.tsx
│   │   │   ├── SidebarEmbeddedDisplayItem.tsx
│   │   │   ├── SidebarEmbeddedDisplayItems.tsx
│   │   │   ├── SidebarFileBrowserPath.tsx
│   │   │   ├── SidebarGroupItem.tsx
│   │   │   ├── SidebarGroupItems.tsx
│   │   │   ├── SidebarImageRegionsOfInterest.tsx
│   │   │   ├── SidebarItemButtons.tsx
│   │   │   ├── SidebarItemMacros.tsx
│   │   │   ├── SidebarItemTextInput.tsx
│   │   │   ├── SidebarMediaOpenFile.tsx
│   │   │   ├── SidebarNumberChoices.tsx
│   │   │   ├── SidebarNumberInput.tsx
│   │   │   ├── SidebarPictureOpacity.tsx
│   │   │   ├── SidebarPolylinePointsTable.tsx
│   │   │   ├── SidebarPvTableProperties.tsx
│   │   │   ├── SidebarRepeaterRowsConfig.tsx
│   │   │   ├── SidebarStringChoices.tsx
│   │   │   ├── SidebarStringInput.tsx
│   │   │   ├── SidebarSymbolItem.tsx
│   │   │   ├── SidebarSymbolItems.tsx
│   │   │   ├── SidebarWidgetsList.tsx
│   │   │   ├── SidebarXYPlotIconButton.tsx
│   │   │   ├── SidebarXYPlotNumberInput.tsx
│   │   │   ├── SidebarXYPlotXAxis.tsx
│   │   │   ├── SidebarXYPlotYAxes.tsx
│   │   │   └── SidebarXYPlotYAxis.tsx
│   │   ├── SymbolGallery
│   │   │   └── SymbolGallery.tsx
│   │   ├── Table
│   │   │   ├── Table.tsx
│   │   │   └── visibleLines.ts
│   │   └── VideoRecorder
│   │       └── VideoRecorder.ts
│   ├── history
│   │   └── ActionHistory.ts
│   ├── keyboard_mouse
│   │   ├── Keyboard.ts
│   │   └── Mouse.ts
│   ├── lazy
│   │   ├── codeMirror.ts
│   │   ├── dom-to-image-more.d.ts
│   │   ├── domToImage.ts
│   │   ├── hls.ts
│   │   ├── katex.ts
│   │   ├── lazyLibraries.ts
│   │   ├── mathjs.ts
│   │   ├── pegjs.ts
│   │   ├── three.ts
│   │   ├── visNetwork.ts
│   │   └── xterm.ts
│   ├── mainWindow
│   │   ├── MainWindowProfileEditPage.tsx
│   │   ├── MainWindowProfilePropertyEditor.tsx
│   │   ├── MainWindowProfileRunPage.tsx
│   │   ├── MainWindowStartupPage.tsx
│   │   ├── MainWindowStyledComponents.tsx
│   │   └── moveShownProperty.ts
│   ├── widgets
│   │   ├── ActionButton
│   │   │   ├── ActionButton.tsx
│   │   │   ├── ActionButtonRule.tsx
│   │   │   └── ActionButtonSidebar.tsx
│   │   ├── Arc
│   │   │   ├── Arc.tsx
│   │   │   ├── ArcRule.tsx
│   │   │   └── ArcSidebar.tsx
│   │   ├── BaseWidget
│   │   │   ├── BaseWidget.tsx
│   │   │   ├── BaseWidgetRule.tsx
│   │   │   ├── BaseWidgetRules.tsx
│   │   │   ├── BaseWidgetSidebar.tsx
│   │   │   ├── button3dStyle.ts
│   │   │   ├── confirmAction.ts
│   │   │   ├── currentTdlFolder.ts
│   │   │   ├── findListedStates.ts
│   │   │   ├── phoebusState.ts
│   │   │   ├── PvExpression.ts
│   │   │   ├── resizerStyles.ts
│   │   │   ├── ruleComponentCreators.ts
│   │   │   ├── showPrimaryInfoInput.ts
│   │   │   ├── SidebarLargeInput.tsx
│   │   │   ├── twoStateWrite.ts
│   │   │   ├── useSidebarUpdates.ts
│   │   │   └── writeChosenItem.ts
│   │   ├── BinaryImage
│   │   │   ├── BinaryImage.tsx
│   │   │   ├── BinaryImageRule.tsx
│   │   │   └── BinaryImageSidebar.tsx
│   │   ├── BooleanButton
│   │   │   ├── BooleanButton.tsx
│   │   │   ├── BooleanButtonRule.tsx
│   │   │   └── BooleanButtonSidebar.tsx
│   │   ├── ByteMonitor
│   │   │   ├── ByteMonitor.tsx
│   │   │   ├── ByteMonitorRule.tsx
│   │   │   └── ByteMonitorSidebar.tsx
│   │   ├── calcButtonOutline.ts
│   │   ├── calcSelectionOutlineColor.ts
│   │   ├── calcTextAlign.ts
│   │   ├── Calculator
│   │   │   ├── Calculator.tsx
│   │   │   ├── CalculatorSidebar.tsx
│   │   │   └── evaluateExpression.ts
│   │   ├── canWriteNow.ts
│   │   ├── CaSnooper
│   │   │   ├── CaSnooper.tsx
│   │   │   └── packetTool.tsx
│   │   ├── Casw
│   │   │   └── Casw.tsx
│   │   ├── ChannelGraph
│   │   │   ├── ChannelGraph.tsx
│   │   │   ├── ChannelGraphSidebar.tsx
│   │   │   ├── channelLinks.ts
│   │   │   └── ChannelNetworkData.ts
│   │   ├── CheckBox
│   │   │   ├── CheckBox.tsx
│   │   │   ├── CheckBoxRule.tsx
│   │   │   └── CheckBoxSidebar.tsx
│   │   ├── ChoiceButton
│   │   │   ├── ChoiceButton.tsx
│   │   │   ├── ChoiceButtonRule.tsx
│   │   │   └── ChoiceButtonSidebar.tsx
│   │   ├── ComboBox
│   │   │   ├── ComboBox.tsx
│   │   │   ├── ComboBoxRule.tsx
│   │   │   └── ComboBoxSidebar.tsx
│   │   ├── coversWidget.ts
│   │   ├── DataViewer
│   │   │   ├── DataViewer.tsx
│   │   │   ├── DataViewerMainSettings.tsx
│   │   │   ├── DataViewerPlot.tsx
│   │   │   ├── DataViewerPlotControls.tsx
│   │   │   ├── DataViewerPlotDataHelper.tsx
│   │   │   ├── DataViewerPlotMouseHelper.tsx
│   │   │   ├── DataViewerPlotTraceHelper.tsx
│   │   │   ├── DataViewerPlotWebGl.tsx
│   │   │   ├── DataViewerSidebar.tsx
│   │   │   ├── DataViewerTraceSetting.tsx
│   │   │   └── traceData.ts
│   │   ├── EmbeddedDisplay
│   │   │   ├── EmbeddedDisplay.tsx
│   │   │   ├── EmbeddedDisplayRule.tsx
│   │   │   └── EmbeddedDisplaySidebar.tsx
│   │   ├── ErrorBox
│   │   │   ├── ErrorBox.tsx
│   │   │   └── ErrorBoxSidebar.tsx
│   │   ├── FileBrowser
│   │   │   ├── FileBrowser.tsx
│   │   │   ├── FileBrowserSidebar.tsx
│   │   │   ├── findStartFolder.ts
│   │   │   └── folderItems.ts
│   │   ├── FileConverter
│   │   │   └── FileConverter.tsx
│   │   ├── findStepStart.ts
│   │   ├── Group
│   │   │   ├── Group.tsx
│   │   │   ├── GroupItem.tsx
│   │   │   └── GroupSidebar.tsx
│   │   ├── Image
│   │   │   ├── Image.tsx
│   │   │   ├── ImageColorMapData.ts
│   │   │   ├── ImageConfigPage.tsx
│   │   │   ├── ImagePlot.tsx
│   │   │   ├── ImageRoi.tsx
│   │   │   └── ImageSidebar.tsx
│   │   ├── isHotSpot.ts
│   │   ├── isWidgetAt.ts
│   │   ├── Label
│   │   │   ├── Label.tsx
│   │   │   ├── LabelRule.tsx
│   │   │   └── LabelSidebar.tsx
│   │   ├── LED
│   │   │   ├── LED.tsx
│   │   │   ├── LEDRule.tsx
│   │   │   └── LEDSidebar.tsx
│   │   ├── LEDMultiState
│   │   │   ├── LEDMultiState.tsx
│   │   │   ├── LEDMultiStateRule.tsx
│   │   │   └── LEDMultiStateSidebar.tsx
│   │   ├── LogViewer
│   │   │   └── LogViewer.tsx
│   │   ├── Media
│   │   │   ├── Media.tsx
│   │   │   ├── MediaRule.tsx
│   │   │   ├── MediaSidebar.tsx
│   │   │   └── playHlsStream.ts
│   │   ├── Meter
│   │   │   ├── Meter.tsx
│   │   │   ├── MeterDial.tsx
│   │   │   ├── MeterRule.tsx
│   │   │   └── MeterSidebar.tsx
│   │   ├── Polyline
│   │   │   ├── Polyline.tsx
│   │   │   ├── PolylineRule.tsx
│   │   │   ├── PolylineSidebar.tsx
│   │   │   ├── PolylineSmoother.tsx
│   │   │   └── roundCoordinate.ts
│   │   ├── Probe
│   │   │   ├── Probe.tsx
│   │   │   ├── ProbeSidebar.tsx
│   │   │   ├── PvaHelper.ts
│   │   │   └── recordDefinition.ts
│   │   ├── ProfilesViewer
│   │   │   ├── EpicsEnvPage.tsx
│   │   │   ├── EpicsStatsPage.tsx
│   │   │   ├── ProcessesPage.tsx
│   │   │   ├── ProfilesPage.tsx
│   │   │   └── ProfilesViewer.tsx
│   │   ├── PvMonitor
│   │   │   ├── PvMonitor.tsx
│   │   │   ├── PvMonitorLog.ts
│   │   │   └── PvMonitorSidebar.tsx
│   │   ├── PvTable
│   │   │   ├── PvTable.tsx
│   │   │   ├── PvTableRows.ts
│   │   │   ├── PvTableSettings.tsx
│   │   │   └── PvTableSidebar.tsx
│   │   ├── RadioButton
│   │   │   ├── RadioButton.tsx
│   │   │   ├── RadioButtonRule.tsx
│   │   │   └── RadioButtonSidebar.tsx
│   │   ├── Rectangle
│   │   │   ├── Rectangle.tsx
│   │   │   ├── RectangleRule.tsx
│   │   │   └── RectangleSidebar.tsx
│   │   ├── renewWidgetKeys.ts
│   │   ├── Repeater
│   │   │   ├── Repeater.tsx
│   │   │   └── RepeaterSidebar.tsx
│   │   ├── ScaledSlider
│   │   │   ├── ScaledSlider.tsx
│   │   │   ├── ScaledSliderRule.tsx
│   │   │   └── ScaledSliderSidebar.tsx
│   │   ├── SeqGraph
│   │   │   ├── buildStateSets.ts
│   │   │   ├── Condition.ts
│   │   │   ├── findInCode.ts
│   │   │   ├── SeqAwaitedValues.ts
│   │   │   ├── SeqChanges.ts
│   │   │   ├── SeqGraph.tsx
│   │   │   ├── SeqGraphConfigPage.tsx
│   │   │   ├── SeqGraphLog.tsx
│   │   │   ├── SeqGraphSidebar.tsx
│   │   │   ├── SeqNetworkData.ts
│   │   │   ├── SeqParser.ts
│   │   │   ├── SeqProgram.ts
│   │   │   ├── SeqRun.ts
│   │   │   ├── SeqState.ts
│   │   │   └── SeqStateSet.ts
│   │   ├── setWidgetsHidden.ts
│   │   ├── SlideButton
│   │   │   ├── SlideButton.tsx
│   │   │   ├── SlideButtonRule.tsx
│   │   │   └── SlideButtonSidebar.tsx
│   │   ├── Spinner
│   │   │   ├── Spinner.tsx
│   │   │   ├── SpinnerRule.tsx
│   │   │   └── SpinnerSidebar.tsx
│   │   ├── strokeDasharray.ts
│   │   ├── Symbol
│   │   │   ├── Symbol.tsx
│   │   │   ├── SymbolRule.tsx
│   │   │   └── SymbolSidebar.tsx
│   │   ├── Table
│   │   │   ├── Table.tsx
│   │   │   └── TableSidebar.tsx
│   │   ├── Talhk
│   │   │   ├── client
│   │   │   │   ├── AreaPage.tsx
│   │   │   │   ├── BasePage.tsx
│   │   │   │   ├── ConfigPage.tsx
│   │   │   │   ├── GlobalMethod.ts
│   │   │   │   ├── MainPage.tsx
│   │   │   │   ├── PA.ts
│   │   │   │   ├── RectangleButton.tsx
│   │   │   │   ├── Table.tsx
│   │   │   │   ├── TablePage.tsx
│   │   │   │   └── TreePage.tsx
│   │   │   └── Talhk.tsx
│   │   ├── Tank
│   │   │   ├── Tank.tsx
│   │   │   ├── TankRule.tsx
│   │   │   └── TankSidebar.tsx
│   │   ├── TdlViewer
│   │   │   └── TdlViewer.tsx
│   │   ├── Terminal
│   │   │   ├── Terminal.tsx
│   │   │   ├── TerminalCommands.ts
│   │   │   ├── TerminalFiles.ts
│   │   │   ├── TerminalIos.ts
│   │   │   ├── TerminalLineEditor.ts
│   │   │   ├── TerminalMineSweeper.tsx
│   │   │   └── TerminalSidebar.tsx
│   │   ├── TextEditor
│   │   │   └── TextEditor.tsx
│   │   ├── TextEntry
│   │   │   ├── TextEntry.tsx
│   │   │   ├── TextEntryRule.tsx
│   │   │   └── TextEntrySidebar.tsx
│   │   ├── TextSymbol
│   │   │   ├── TextSymbol.tsx
│   │   │   ├── TextSymbolRule.tsx
│   │   │   └── TextSymbolSidebar.tsx
│   │   ├── TextUpdate
│   │   │   ├── TextUpdate.tsx
│   │   │   ├── TextUpdateRule.tsx
│   │   │   └── TextUpdateSidebar.tsx
│   │   ├── Thermometer
│   │   │   ├── Thermometer.tsx
│   │   │   ├── ThermometerRule.tsx
│   │   │   ├── ThermometerScale.tsx
│   │   │   └── ThermometerSidebar.tsx
│   │   ├── ThumbWheel
│   │   │   ├── ThumbWheel.tsx
│   │   │   ├── ThumbWheelRule.tsx
│   │   │   └── ThumbWheelSidebar.tsx
│   │   ├── UtilityWindows.ts
│   │   ├── valueDraft.ts
│   │   ├── WidgetCreator.ts
│   │   ├── WidgetEditor.ts
│   │   ├── WidgetMouseCreator.ts
│   │   ├── WidgetsManager.ts
│   │   ├── WidgetsSidebar.ts
│   │   ├── WidgetTdl.ts
│   │   └── XYPlot
│   │       ├── XYPlot.tsx
│   │       ├── XYPlotPlot.tsx
│   │       ├── XYPlotPlotLegend.tsx
│   │       ├── XYPlotPlotSettings.tsx
│   │       ├── XYPlotPlotWebGl.tsx
│   │       └── XYPlotSidebar.tsx
│   └── windows
│       ├── DisplayWindow
│       │   ├── appendUtilityWidgetTdl.ts
│       │   ├── ContextMenu.tsx
│       │   ├── DisplayWindowClient.tsx
│       │   ├── DisplayWindowEvent.ts
│       │   ├── DisplayWindowFile.ts
│       │   ├── FileDragAndDrop.ts
│       │   ├── IpcHeartbeat.ts
│       │   ├── IpcManagerOnDisplayWindow.ts
│       │   ├── runContextMenuCommand.ts
│       │   ├── WindowAttachedScript.ts
│       │   ├── WindowModeController.tsx
│       │   └── WindowState.ts
│       ├── HelpWindow
│       │   └── HelpWindowClient.tsx
│       ├── isFileDragEvent.ts
│       ├── LostConnectionMessage.ts
│       └── MainWindow
│           ├── IpcManagerOnMainWindow.ts
│           └── MainWindowClient.tsx
└── test
    ├── phoebus_label_all_properties.bob
    ├── profiles.json
    ├── seq_graph.db
    ├── tdmDemo
    │   ├── arithmatic.py
    │   ├── binaryImage.py
    │   ├── demo-01.tdl
    │   ├── demo-02.tdl
    │   ├── demo-03.tdl
    │   ├── demo-04.tdl
    │   ├── letterA_img.png
    │   ├── letterB_img.png
    │   ├── letterC_img.png
    │   ├── letterD_img.png
    │   ├── main.tdl
    │   ├── README.md
    │   ├── sns_logo.png
    │   ├── tdm-demo.db
    │   ├── tdm-demo.tdl
    │   └── traffic.st
    ├── testb1_css.py
    ├── testb1_edm.py
    ├── testb1_tdm.py
    ├── testWebSocket.py
    └── testWebSocket.ts

170 directories, 876 files
`;

const tree = parseTree(treeStr);

export const TechnicalOverview = (linkPath: string) => {
    return <Element linkPath={linkPath}></Element>
}

const Element = ({ linkPath }: { linkPath: string }) => {
    const registry = React.useRef<Record<string, string[]>>({});

    return (<ARTICLE registry={registry} linkPath={linkPath} title={"Technical Overview"}>

        <H2 registry={registry}>Technology choices</H2>

        <P>
            TDM is based on the stack of several web technologies.
            These technologies are widely used in the industry and have been proven to be reliable and efficient.
            The main goal of using these technologies is to provide a cross-platform desktop application that can run on
            Windows, Linux and MacOS.
            The secondary goal is to provide a modern and user-friendly interface for the users.
        </P>



        <P>
            The primary development language for TDM is <LINK link={"https://www.typescriptlang.org/"}>TypeScript</LINK>,
            a superset of JavaScript that adds static type definitions. The user interface is built with
            <LINK link={"https://react.dev/"}>React</LINK>, a widely adopted JavaScript library for building modern webpages.
            The desktop application leverages <LINK link={"https://www.electronjs.org/"}>Electron</LINK>,
            a <LINK link={"https://www.chromium.org/chromium-projects/"}>Chromium</LINK> based architecture to enable cross-platform
            desktop applications.
            As a result, TDM can run on any platform that supports Chromium.
            TDM uses <b><LINK link={"https://indico.fnal.gov/event/58280/contributions/264787/"}>epics-tca</LINK></b> for the EPICS Channel Access and PV Access communication.
            This library is purely based on JavaScript, without the need of third-party library.
            This technology stack ensures cross-platform compatibility, reduces development effort, and provides a consistent
            user experience across different platforms.
        </P>


        <H2 registry={registry}>Build</H2>

        <P>
            TDM supports building and running on all major platforms,
            including Windows, Linux, and macOS.
            The build process is designed to be cross-platform, ensuring a consistent experience regardless of the operating system.
        </P>

        <H3 registry={registry}>Node Package Manager (npm)</H3>

        <P>
            To build TDM from source code, you need to set up the Node development environment first. It is recommended to use <LINK link={"https://www.npmjs.com/"}>npm</LINK>.
            Please follow this <LINK link={"https://docs.npmjs.com/downloading-and-installing-node-js-and-npm"}>instruction</LINK> to install Node and npm.
        </P>

        <H3 registry={registry}>TypeScript Compiler (tsc)</H3>
        <P>
            TypeScript compiler (<code>tsc</code>) is required to transpile the TypeScript code to JavaScript.
            It is one of the libraries that are installed in the next step, there is no need to install it separately.
        </P>

        <H3 registry={registry}>Download and compile TDM</H3>

        <P>
            Download the TDM source code:
        </P>

        <CODE>git clone https://github.com/diverhao/tdm.git</CODE>

        <P>
            All the source code are in <code>src</code> folder. Most code are TypeScript files with suffix <code>ts</code> or <code>tsx</code>.
            We should download the dependent libraries to compile TDM. On the top level folder of TDM, run
        </P>

        <CODE>npm i</CODE>

        <P>
            This command installs the necessary libraries for building and running TDM in development environment, as well as
            the tools for developing, building and packaging the software.
            All the dependent libraries are installed to the <code>node_modules</code> folder.
        </P>

        <P>
            Next, we transpile the TypeScript code to JavaScript code. To improve the performance of the software, we also bundle
            the JavaScript files of each type of window into one file using <LINK link={"https://webpack.js.org/"}>webpack</LINK>.
            On the top level folder of TDM, run
        </P>

        <CODE>
            npm run build
        </CODE>

        <P>
            Now we can run TDM:
        </P>

        <CODE>
            npm run start:built
        </CODE>

        <P>
            Or run <code>npm start</code> to build and run TDM with one command.
        </P>

        <H3 registry={registry}>Packaging</H3>
        <P>
            Electron has the cross compilation capability on various host operating systems.
            We can package TDM to standalone and portable software that run on different platforms from one host.
        </P>

        <P>
            These commands generate the applications for MacOS, Windows, and Linux:
        </P>

        <CODE>{`npm run build-mac\nnpm run build-windows\nnpm run build-linux`}</CODE>


        <P>
            Or run <code>npm run build-all</code> to build all the above targets.
            You can find the software for different platforms in <code>out</code> folder.
        </P>


        <H2 registry={registry}>Architecture</H2>

        <IMG src={"resources/help/architect.png"}></IMG>

        <P>
            TDM is based on Electron to build the desktop application. As shown in the above figure, there is one main process and multiple renderer processes
            in an TDM instance. The main process handles the logic behind the scene: realizes the Channel Access protocol, processes
            data, manages and communicate with renderer processes, reads and writes files, hosts the Local PV server, manage profiles, etc.
            Each renderer process corresponds to a window seen by the user. The renderer process loads an html file and display it in the
            GUI window. The html file contains the elements and JavaScript programs for the users to interface and interact.
        </P>
        <P>
            Each main process or renderer process runs in a separate operating system process. Instead of using the Electron's native inter-process communication (IPC)
            mechanism, a WebSocket-based layer is created to realize the IPC. In this way,
            the TDM can expand its functionalities by adopting the current IPC architecture.
        </P>

        <H2 registry={registry}>Source code structure</H2>


        <P>
            The source code is organized into several folders, each folder contains the code for a specific functionality.
            The main process code is in <code>mainProcess</code> folder, while the renderer process code is in <code>rendererProcess</code> folder.
            The <code>test</code> folder contains the demo displays and scripts.
        </P>


        <TREEWRAP
            tree={tree}
            sideNote={{
                "/common": "code shared by the main and renderer processes",
                "/common/bits.ts": "read and set one bit of an integer",
                "/common/Dbd.ts": "parsed EPICS record and menu definitions",
                "/common/Epics.ts": "channel data types and protocol helpers",
                "/common/EpicsDate.ts": "EPICS and Unix time conversion",
                "/common/filePath.ts": "file names of Linux, macOS and Windows",
                "/common/formatNumber.ts": "number formats offered by the widgets",
                "/common/GlobalMethods.ts": "shared functions for colors, angles, maps and objects",
                "/common/GlobalVariables.ts": "default fonts and preset colors",
                "/common/hexadecimal.ts": "write and read hexadecimal numbers",
                "/common/isPathInside.ts": "whether a file is in a folder",
                "/common/Log.ts": "log utility for all processes",
                "/common/Macros.ts": "list of macros and their expansion",
                "/common/mergePvaData.ts": "put a partial PVA update into the data received so far",
                "/common/phoebusFunctions.ts": "functions for the formulas and rules of .bob files",
                "/common/ProfileCategoryGenerators.ts": "contents of a new profile",
                "/common/resources": "static resources",
                "/common/resources/css": "CSS files and KaTeX fonts",
                "/common/resources/dbd": ".dbd files for record types from EPICS 7 base",
                "/common/resources/deploy": "desktop entry for Linux",
                "/common/resources/fonts": "fonts shipped with TDM",
                "/common/resources/help": "pictures and other resources for Help window",
                "/common/resources/js": "3rd party JavaScript libs that are modified for TDM",
                "/common/resources/profiles": "TDM profiles file example",
                "/common/resources/symbolGallery": "symbols shipped with TDM, each folder is a page of the symbol gallery",
                "/common/resources/tdls": "template for blank windows",
                "/common/resources/webpages": "icons and other static resources for the windows",
                "/common/types": "types shared by the main and renderer processes",
                "/common/types/IpcEventArgType.ts": "all IPC messages between the main and renderer processes",
                "/common/types/ipcSchema.ts": "describe and check the data of the IPC messages",
                "/common/types/type_checker.ts": "check an object against its type at runtime",
                "/common/types/type_dbd.ts": "record and menu definitions",
                "/common/types/type_Files.ts": "file types and their extensions",
                "/common/types/type_schema.ts": "describe a type so that it can be checked at runtime",
                "/common/types/type_utilityWindow.ts": "names of the utility windows",
                "/common/types/type_widget_tdl.ts": "TDL definition and default properties of each widget",
                "/mainProcess": "main process for the backend logic",
                "/mainProcess/archive": "communication with EPICS Archive",
                "/mainProcess/archive/ArchiverAppliance.ts": "read data from one archiver appliance",
                "/mainProcess/archive/ArchiverAppliances.ts": "all archiver appliances in a profile",
                "/mainProcess/archive/arrangeSamples.ts": "put archived samples in order, and keep time bins apart from other samples",
                "/mainProcess/archive/requestArchiveData.ts": "read the data of a channel from all archives in the profile",
                "/mainProcess/archive/Sql.ts": "read data from an Oracle database",
                "/mainProcess/arg": "command line arguments",
                "/mainProcess/channel": "TDM abstraction of CA and PVA protocols, as well as the virtual PV",
                "/mainProcess/channel/CaChannelAgent.ts": "Channel Access connections",
                "/mainProcess/channel/ChannelAgentsManager.ts": "manage the life cycle of all the channels",
                "/mainProcess/channel/EpicsConnection.ts": "network connection shared by subscriptions to a PV",
                "/mainProcess/channel/EpicsMonitor.ts": "deliver channel samples to subscribed windows",
                "/mainProcess/channel/GlobalChannelAgent.ts": "global channels shared between windows",
                "/mainProcess/channel/internalChannelSample.ts": "validate and timestamp local and global values",
                "/mainProcess/channel/LocalChannelAgent.ts": "channels local to a single window",
                "/mainProcess/channel/PropertyMonitor.ts": "tell when the unit, limits, precision or state names of a CA PV are changed",
                "/mainProcess/channel/PropertyMonitorQueue.ts": "start these subscriptions in small groups after the values",
                "/mainProcess/channel/PvaChannelAgent.ts": "PV Access connections and field subscriptions",
                "/mainProcess/epics-tca": "client library for Channel Access and PV Access",
                "/mainProcess/epics-tca/Beacon": "beacons of the Channel Access servers",
                "/mainProcess/epics-tca/CARepeater": "forwards the beacons to all CA clients on this computer",
                "/mainProcess/epics-tca/Channel": "channels, their monitors and the CA data types",
                "/mainProcess/epics-tca/Context": "the client with all its channels and connections",
                "/mainProcess/epics-tca/ECA": "status codes of Channel Access",
                "/mainProcess/epics-tca/Global": "constants and environment variables",
                "/mainProcess/epics-tca/index.ts": "access point of the library",
                "/mainProcess/epics-tca/Intervals": "periodic timers",
                "/mainProcess/epics-tca/NetworkStats": "network traffic of the client",
                "/mainProcess/epics-tca/Promises": "wait for messages from the servers",
                "/mainProcess/epics-tca/PvaData": "encode and decode PV Access types and data",
                "/mainProcess/epics-tca/TCPTransport": "TCP connections to the servers",
                "/mainProcess/epics-tca/Timeouts": "one-shot timers",
                "/mainProcess/epics-tca/UDPTransport": "search the channels and listen to the beacons",
                "/mainProcess/file": "read and convert .tdl, .bob, .edl, .stp, .db and .dbd files, and local font loader",
                "/mainProcess/file/BobExpressionParser.ts": "translate the expressions of Phoebus rules from Python to mathjs",
                "/mainProcess/file/BobFormulaParser.ts": "translate the formulas of calculated Phoebus PVs",
                "/mainProcess/file/BobMacroReplacer.ts": "macros of Phoebus groups and widgets, and default values of macros",
                "/mainProcess/file/BobPropertyConverter.ts": ".bob file converter",
                "/mainProcess/file/BobRuleConverter.ts": "convert the rules of Phoebus widgets",
                "/mainProcess/file/bobRuleNames.ts": "the TDM rule for each setting of a widget",
                "/mainProcess/file/bobTerms.ts": "build mathjs expressions that calculate like Python",
                "/mainProcess/file/bobs": "Phoebus displays for testing the .bob file converter",
                "/mainProcess/file/convertBobPvName.ts": "names of Phoebus PVs, for example local PVs with an initial value",
                "/mainProcess/file/DbdReader.ts": "read the .dbd files shipped with TDM",
                "/mainProcess/file/DbParser.ts": "read the records in a .db file",
                "/mainProcess/file/EdlConverter.ts": ".edl file converter",
                "/mainProcess/file/EdlFileConverterThread.ts": "start and stop the thread of the File Converter",
                "/mainProcess/file/estimateTextWidth.ts": "about how wide a text is on a converted button",
                "/mainProcess/file/fileAccess.ts": "files that a web page may read and write",
                "/mainProcess/file/FileReader.ts": "find, read and convert files",
                "/mainProcess/file/getSeverityPvName.ts": "the PV with the alarm severity of another PV",
                "/mainProcess/file/listFolder.ts": "files and folders in a folder",
                "/mainProcess/file/LocalFontsReader.ts": "names of the fonts on this computer",
                "/mainProcess/file/readRemoteText.ts": "read a display from a web address",
                "/mainProcess/file/splitBobGroup.ts": "Phoebus groups whose lines and title follow a rule",
                "/mainProcess/file/StpConverter.ts": ".stp file converter",
                "/mainProcess/file/upgradeBobWidget.ts": "read the widgets in the oldest .bob files",
                "/mainProcess/file/widgetConverters": "convert .edl and .bob widgets to .tdl, each folder is a widget",
                "/mainProcess/file/writeFileSafely.ts": "write a file without losing its old contents on a failure",
                "/mainProcess/global": "methods and variables shared by the main process code",
                "/mainProcess/global/tdmInstances.ts": "open files in a running or in a new TDM process",
                "/mainProcess/global/withTimeLimit.ts": "wait for a result with a time limit",
                "/mainProcess/helpers": "EDM file conversion",
                "/mainProcess/helpers/EdlFileConverter.ts": "convert all changed files in a folder",
                "/mainProcess/helpers/EdlFileConverterThread.ts": "code that runs in the thread of the File Converter",
                "/mainProcess/mainProcess": "top-level main process code",
                "/mainProcess/mainProcess/ApplicationMenu.ts": "application menu",
                "/mainProcess/mainProcess/caMessages.ts": "read the messages in Channel Access packets",
                "/mainProcess/mainProcess/CameraStreams.ts": "tells the display windows when the video of a camera has ended",
                "/mainProcess/mainProcess/CaSnooperServer.ts": "snoops the CA search packets",
                "/mainProcess/mainProcess/CaswServer.ts": "listens to the server beacons",
                "/mainProcess/mainProcess/DisconnectedDisplays.ts": "releases the displays whose web page was closed",
                "/mainProcess/mainProcess/IpcManagerOnMainProcess.ts": "handles IPC messages from renderer processes",
                "/mainProcess/mainProcess/LogViewers.ts": "sends the log to the Log Viewer windows",
                "/mainProcess/mainProcess/MainProcess.ts": "the main process",
                "/mainProcess/mainProcess/processUsage.ts": "CPU and memory usage of the processes",
                "/mainProcess/mainProcess/Rpc.ts": "run operating system commands for the displays",
                "/mainProcess/mainProcess/splitCommand.ts": "split a command line into the program and its arguments",
                "/mainProcess/mainProcess/SymbolGallery.ts": "read the pictures of the symbol gallery",
                "/mainProcess/mainProcess/webFiles.ts": "files that the web server sends to the web pages",
                "/mainProcess/mainProcess/webRequests.ts": "requests that a web page may send",
                "/mainProcess/mainProcess/WebServer.ts": "web server for web mode",
                "/mainProcess/mainProcess/webSocketOrigin.ts": "web pages that may connect to TDM",
                "/mainProcess/mainProcess/WsOpenerServer.ts": "handles opening tdl files from another process",
                "/mainProcess/mainProcess/WsPvClient.py": "PV client for Python scripts",
                "/mainProcess/mainProcess/WsPvClient.ts": "PV client for JavaScript scripts",
                "/mainProcess/mainProcess/WsPvServer.ts": "WebSocket server that gives the scripts access to PVs",
                "/mainProcess/profile": "about the profiles",
                "/mainProcess/profile/hideOraclePassword.ts": "remove the database password from a profile that is sent to a web page",
                "/mainProcess/profile/Profile.ts": "represents a profile",
                "/mainProcess/profile/Profiles.ts": "all the profiles",
                "/mainProcess/standaloneTools": "command line tools that run without Electron",
                "/mainProcess/startMainProcess.ts": "access point of TDM",
                "/mainProcess/windows": "renderer process windows representation in main process",
                "/mainProcess/windows/DisplayWindow": "regular display window",
                "/mainProcess/windows/DisplayWindow/ContextMenuDesktop.ts": "right-click context menu in desktop mode",
                "/mainProcess/windows/DisplayWindow/createWebPageWindow.ts": "window that shows a web page",
                "/mainProcess/windows/DisplayWindow/DisplayWindow.html": "html file of the display window",
                "/mainProcess/windows/DisplayWindow/DisplayWindowAgent.ts": "represents a display window",
                "/mainProcess/windows/DisplayWindow/DisplayWindowAttachedScript.ts": "Python or JavaScript program that runs together with a display",
                "/mainProcess/windows/DisplayWindow/DisplayWindowChannel.ts": "channel requests of a display window",
                "/mainProcess/windows/DisplayWindow/DisplayWindowChannelsManager.ts": "channels used by a display window",
                "/mainProcess/windows/DisplayWindow/DisplayWindowEmbeddedDisplay.ts": "read the files for the Embedded Display widgets",
                "/mainProcess/windows/DisplayWindow/DisplayWindowFile.ts": "open and save files",
                "/mainProcess/windows/DisplayWindow/DisplayWindowFileBrowser.ts": "file operations of the File Browser",
                "/mainProcess/windows/DisplayWindow/DisplayWindowIpc.ts": "sends IPC messages to a display window",
                "/mainProcess/windows/DisplayWindow/DisplayWindowLifeCycleManager.ts": "creates, shows and closes a display window",
                "/mainProcess/windows/DisplayWindow/DisplayWindowTerminal.ts": "file commands of the Terminal",
                "/mainProcess/windows/DisplayWindow/DisplayWindowTextEditor.ts": "files of the Text Editor",
                "/mainProcess/windows/DisplayWindow/DisplayWindowUtilities.ts": "messages, zoom, printing and pictures of a display window",
                "/mainProcess/windows/DisplayWindow/HeldPushButtons.ts": "writes the release value of a push button if the page goes away while it is held down",
                "/mainProcess/windows/DisplayWindow/preload.ts": "gives the display window the full names of dropped files",
                "/mainProcess/windows/DisplayWindow/SampleQueue.ts": "collect the samples of the PVs and send them together",
                "/mainProcess/windows/DisplayWindow/ScriptMonitors.ts": "PVs that the scripts of a display monitor",
                "/mainProcess/windows/HelpWindow": "Help window html file",
                "/mainProcess/windows/MainWindow": "main window representation in main process",
                "/mainProcess/windows/MainWindow/MainWindow.html": "html file of the main window",
                "/mainProcess/windows/MainWindow/MainWindowAgent.ts": "represents the main window",
                "/mainProcess/windows/MainWindow/MainWindowFile.ts": "open and save files, including the profiles",
                "/mainProcess/windows/MainWindow/MainWindowIpc.ts": "sends IPC messages to the main window",
                "/mainProcess/windows/MainWindow/MainWindowLifeCycleManager.ts": "creates, shows and closes the main window",
                "/mainProcess/windows/MainWindow/MainWindowUtilities.ts": "messages, title and context menu of the main window",
                "/mainProcess/windows/MainWindow/preload.ts": "gives the main window the full names of dropped files",
                "/mainProcess/windows/TdlPreviewer.ts": "takes the pictures of displays for the File Browser",
                "/mainProcess/windows/UtilityWindow": "utility windows, such as Probe and Data Viewer",
                "/mainProcess/windows/UtilityWindow/UtilityWindowFactory.ts": "opens the utility windows",
                "/mainProcess/windows/WindowAgentsManager.ts": "manages all the renderer process windows",
                "/mainProcess/windows/WindowFileAccess.ts": "lets the user choose files, and opens displays",
                "/mainProcess/windows/askToDiscardChanges.ts": "asks before a window closes whose page cannot ask by itself",
                "/mainProcess/windows/windowOptions.ts": "settings shared by all windows",
                "/rendererProcess": "renderer process for the frontend GUI",
                "/rendererProcess/channel": "CA/PVA/virtual channels in renderer process",
                "/rendererProcess/channel/CaChannel.ts": "Channel Access",
                "/rendererProcess/channel/ChannelConnector.ts": "read channel metadata, start monitors and repeat failed attempts",
                "/rendererProcess/channel/ChannelCreator.ts": "choose a channel type and create a channel",
                "/rendererProcess/channel/ChannelPropertyGetters.ts": "read channel properties for widgets",
                "/rendererProcess/channel/ChannelsManager.ts": "channel registry for one display",
                "/rendererProcess/channel/ChannelUpdates.ts": "handle channel replies and refresh widgets",
                "/rendererProcess/channel/characterText.ts": "text in arrays of characters",
                "/rendererProcess/channel/findFirstChannelName.ts": "the PV that is shown for a widget with several channel names",
                "/rendererProcess/channel/GlbChannel.ts": "global channels",
                "/rendererProcess/channel/LocChannel.ts": "local channels",
                "/rendererProcess/channel/parseCaInput.ts": "turn an input into a value for a CA channel",
                "/rendererProcess/channel/parseEnumInput.ts": "find an enum state by its number or label",
                "/rendererProcess/channel/parseInternalInput.ts": "parse edits to local and global channels",
                "/rendererProcess/channel/parseNumberText.ts": "parse a decimal or hexadecimal number with its unit",
                "/rendererProcess/channel/parsePvaInput.ts": "turn an input into a value for a PVA channel",
                "/rendererProcess/channel/Promises.ts": "pending IPC requests and timeouts",
                "/rendererProcess/channel/PvaChannel.ts": "PV Access",
                "/rendererProcess/channel/ReadWriteIos.ts": "pending channel reads and writes",
                "/rendererProcess/channel/signedIntegerSize.ts": "number of bits of a signed integer PV",
                "/rendererProcess/channel/splitChannelNames.ts": "split a list of channel names",
                "/rendererProcess/channel/type_inputOptions.ts": "how the text for a PV is read",
                "/rendererProcess/channel/WrittenWords.ts": "numbers that were written and did not come back from the PV yet",
                "/rendererProcess/global": "shared data/methods for each renderer process",
                "/rendererProcess/global/copyText.ts": "copy text to the clipboard",
                "/rendererProcess/global/followMouse.ts": "follow the mouse until its button goes up",
                "/rendererProcess/global/FontsData_HelpWindow.ts":"definitions of fonts used in Help window",
                "/rendererProcess/global/FontsData.ts": "definitions of fonts used in renderer process",
                "/rendererProcess/global/GlobalVariables.tsx": "shared variables in renderer process",
                "/rendererProcess/global/highlightCode.ts": "color program code",
                "/rendererProcess/global/HoldRepeat.ts": "repeat an action while a button or key is held down",
                "/rendererProcess/global/leaveInputField.ts": "take the focus from an input field",
                "/rendererProcess/global/PlotHelpers.ts": "axes, ticks and curves of the plots",
                "/rendererProcess/global/snapToGrid.ts": "move a position or size to the grid",
                "/rendererProcess/helperWidgets": "widgets and components that have special purposes",
                "/rendererProcess/helperWidgets/Canvas": "Canvas of the display window",
                "/rendererProcess/helperWidgets/Canvas/Canvas.tsx": "Canvas of the display window",
                "/rendererProcess/helperWidgets/Canvas/CanvasSidebar.tsx": "Canvas sidebar",
                "/rendererProcess/helperWidgets/ChannelNameHint": "suggest channel names while the user types",
                "/rendererProcess/helperWidgets/ColorPicker": "color picker component",
                "/rendererProcess/helperWidgets/ErrorBoundary": "error boundary component wrapping the widget",
                "/rendererProcess/helperWidgets/GroupSelection": "a group of widgets that are being selected",
                "/rendererProcess/helperWidgets/GroupSelection/GroupSelection2.tsx": "data for the group",
                "/rendererProcess/helperWidgets/GroupSelection/GroupSelectionSidebar2.tsx": "sidebar in the display window when multiple widgets are selected",
                "/rendererProcess/helperWidgets/Help": "Help window component and content",
                "/rendererProcess/helperWidgets/Help/contents": "Help window content",
                "/rendererProcess/helperWidgets/Help/Elements.tsx": "Help window components",
                "/rendererProcess/helperWidgets/Help/Help.tsx": "access point of Help window",
                "/rendererProcess/helperWidgets/MouseSelectionRegion": "the mouse search region in display window",
                "/rendererProcess/helperWidgets/PacketBuffer": "newest packets seen by CA Snooper and Casw",
                "/rendererProcess/helperWidgets/PeekComponents": "pop-up that shows a channel name in a display",
                "/rendererProcess/helperWidgets/Prompt": "info/warning/error prompt component in renderer process window",
                "/rendererProcess/helperWidgets/Prompt/Prompt.tsx": "shows the prompts of a window",
                "/rendererProcess/helperWidgets/Prompt/PromptInputBoxHandlers.ts": "shows the input boxes",
                "/rendererProcess/helperWidgets/Prompt/PromptOnDisplayWindow.tsx": "components for the prompt in display window",
                "/rendererProcess/helperWidgets/Prompt/PromptOnMainWindow.tsx": "components for the prompt in main window",
                "/rendererProcess/helperWidgets/Root": "the root component of the display window, it wraps the widgets",
                "/rendererProcess/helperWidgets/Root/WidgetChunks.ts": "divides the widgets of a display into small groups, each has its own element in the page",
                "/rendererProcess/helperWidgets/RuleComponents": "Rule for various widgets",
                "/rendererProcess/helperWidgets/SharedElements": "shared components in renderer process windows",
                "/rendererProcess/helperWidgets/SharedElements/DropDownMenu.tsx": "drop down menu component",
                "/rendererProcess/helperWidgets/SharedElements/isEnterKey.ts": "whether a key completes the text in an input box",
                "/rendererProcess/helperWidgets/SharedElements/JsonViewer.tsx": "shows structured data",
                "/rendererProcess/helperWidgets/SharedElements/MacrosTable.tsx": "macros table component",
                "/rendererProcess/helperWidgets/SharedElements/RectangleButton.tsx": "rectangle button for OK/Cancel/Confirm",
                "/rendererProcess/helperWidgets/SharedElements/Scale.tsx": "ticks and labels along a widget",
                "/rendererProcess/helperWidgets/SharedElements/SidebarBlocks.tsx": "parts that the sidebars are made of",
                "/rendererProcess/helperWidgets/SharedElements/StepSettings.tsx": "step size settings of Spinner and Scaled Slider",
                "/rendererProcess/helperWidgets/SidebarComponents": "components in the sidebar for each widget in editing mode of display window",
                "/rendererProcess/helperWidgets/SymbolGallery": "dialog to choose a symbol",
                "/rendererProcess/helperWidgets/Table": "table component in the display window",
                "/rendererProcess/helperWidgets/VideoRecorder": "video recorder functionality",
                "/rendererProcess/history": "history of user actions when editing the display window",
                "/rendererProcess/keyboard_mouse": "shortcut keys and mouse behavior of the windows",
                "/rendererProcess/keyboard_mouse/Keyboard.ts": "shortcut keys for the display window",
                "/rendererProcess/keyboard_mouse/Mouse.ts": "mouse behavior shared by the windows",
                "/rendererProcess/lazy": "large libraries that are loaded when they are used the first time",
                "/rendererProcess/lazy/lazyLibraries.ts": "load a library when it is used the first time",
                "/rendererProcess/mainWindow": "main window components in renderer process",
                "/rendererProcess/mainWindow/MainWindowProfileEditPage.tsx": "profile editor page in main window",
                "/rendererProcess/mainWindow/MainWindowProfilePropertyEditor.tsx": "properties on the profile editor page",
                "/rendererProcess/mainWindow/MainWindowProfileRunPage.tsx": "main window page after the profile is run",
                "/rendererProcess/mainWindow/MainWindowStartupPage.tsx": "main window page when TDM is started",
                "/rendererProcess/mainWindow/MainWindowStyledComponents.tsx": "shared components for main window",
                "/rendererProcess/mainWindow/moveShownProperty.ts": "move a profile or property up and down",
                "/rendererProcess/widgets": "all widgets in TDM, each folder is a widget",
                "/rendererProcess/widgets/ActionButton": "Action Button widget",
                "/rendererProcess/widgets/ActionButton/ActionButton.tsx": "widget component",
                "/rendererProcess/widgets/ActionButton/ActionButtonRule.tsx": "each rule for Action Button widget",
                "/rendererProcess/widgets/ActionButton/ActionButtonSidebar.tsx": "sidebar component of Action Button widget",
                "/rendererProcess/widgets/Arc": "draws an arc or ellipse",
                "/rendererProcess/widgets/BaseWidget": "code shared by the widgets",
                "/rendererProcess/widgets/BaseWidget/BaseWidget.tsx": "base class of the widgets",
                "/rendererProcess/widgets/BaseWidget/BaseWidgetRule.tsx": "one rule of a widget",
                "/rendererProcess/widgets/BaseWidget/BaseWidgetRules.tsx": "all rules of a widget",
                "/rendererProcess/widgets/BaseWidget/BaseWidgetSidebar.tsx": "common part of the sidebars",
                "/rendererProcess/widgets/BaseWidget/button3dStyle.ts": "3D look of the buttons",
                "/rendererProcess/widgets/BaseWidget/confirmAction.ts": "ask before an action if the widget is set to do so",
                "/rendererProcess/widgets/BaseWidget/currentTdlFolder.ts": "folder for the relative file names of a widget",
                "/rendererProcess/widgets/BaseWidget/findListedStates.ts": "states of a PV that a .bob file lists for a Choice Button or Combo Box",
                "/rendererProcess/widgets/BaseWidget/phoebusState.ts": "state of a button or an LED that was converted from a .bob file",
                "/rendererProcess/widgets/BaseWidget/PvExpression.ts": "calculate an expression with PV names in it",
                "/rendererProcess/widgets/BaseWidget/resizerStyles.ts": "the 8 resizers around a selected widget",
                "/rendererProcess/widgets/BaseWidget/ruleComponentCreators.ts": "all properties that a rule can change",
                "/rendererProcess/widgets/BaseWidget/showPrimaryInfoInput.ts": "input for the most important property after a double click",
                "/rendererProcess/widgets/BaseWidget/SidebarLargeInput.tsx": "large text input",
                "/rendererProcess/widgets/BaseWidget/twoStateWrite.ts": "values that a widget with two states writes",
                "/rendererProcess/widgets/BaseWidget/useSidebarUpdates.ts": "redraw a sidebar after a change",
                "/rendererProcess/widgets/BaseWidget/writeChosenItem.ts": "write the item that was chosen in a list",
                "/rendererProcess/widgets/BinaryImage": "shows a picture that is stored in a PV",
                "/rendererProcess/widgets/BooleanButton": "switches a PV between two states",
                "/rendererProcess/widgets/ByteMonitor": "shows the bits of an integer",
                "/rendererProcess/widgets/calcButtonOutline.ts": "thin line around a button",
                "/rendererProcess/widgets/calcSelectionOutlineColor.ts": "outline color of a selected LED",
                "/rendererProcess/widgets/calcTextAlign.ts": "alignment of the lines in a text",
                "/rendererProcess/widgets/Calculator": "calculator",
                "/rendererProcess/widgets/Calculator/evaluateExpression.ts": "calculate the input",
                "/rendererProcess/widgets/canWriteNow.ts": "whether a widget may write to its PV now",
                "/rendererProcess/widgets/CaSnooper": "shows the CA search packets on the network",
                "/rendererProcess/widgets/CaSnooper/packetTool.tsx": "parts shared by CA Snooper and Casw",
                "/rendererProcess/widgets/Casw": "shows the beacons of the CA servers on the network",
                "/rendererProcess/widgets/ChannelGraph": "shows the links between records",
                "/rendererProcess/widgets/ChannelGraph/channelLinks.ts": "read the link fields of a record",
                "/rendererProcess/widgets/ChannelGraph/ChannelNetworkData.ts": "records and links in the graph",
                "/rendererProcess/widgets/CheckBox": "switches a PV with a check box",
                "/rendererProcess/widgets/ChoiceButton": "one button for each state of a PV",
                "/rendererProcess/widgets/ComboBox": "drop down menu for the states of a PV",
                "/rendererProcess/widgets/coversWidget.ts": "whether a widget lies completely inside another one",
                "/rendererProcess/widgets/DataViewer": "shows the history of PVs",
                "/rendererProcess/widgets/DataViewer/DataViewerMainSettings.tsx": "settings page",
                "/rendererProcess/widgets/DataViewer/DataViewerPlot.tsx": "the plot",
                "/rendererProcess/widgets/DataViewer/DataViewerPlotControls.tsx": "buttons below the plot",
                "/rendererProcess/widgets/DataViewer/DataViewerPlotDataHelper.tsx": "collect the data of the plot",
                "/rendererProcess/widgets/DataViewer/DataViewerPlotMouseHelper.tsx": "move and zoom the plot with the mouse",
                "/rendererProcess/widgets/DataViewer/DataViewerPlotTraceHelper.tsx": "add, rename and remove traces",
                "/rendererProcess/widgets/DataViewer/DataViewerPlotWebGl.tsx": "draw the traces with WebGL",
                "/rendererProcess/widgets/DataViewer/DataViewerTraceSetting.tsx": "settings of one trace",
                "/rendererProcess/widgets/DataViewer/traceData.ts": "merge archived and live data",
                "/rendererProcess/widgets/EmbeddedDisplay": "shows other displays inside a display",
                "/rendererProcess/widgets/ErrorBox": "shown in place of a widget that cannot be created",
                "/rendererProcess/widgets/FileBrowser": "browse files and preview displays",
                "/rendererProcess/widgets/FileBrowser/findStartFolder.ts": "folder that is shown first",
                "/rendererProcess/widgets/FileBrowser/folderItems.ts": "kinds, order and new names of files",
                "/rendererProcess/widgets/FileConverter": "convert .edl, .bob, .plt and .stp files to .tdl",
                "/rendererProcess/widgets/findStepStart.ts": "the number from which a Spinner or Scaled Slider makes a step",
                "/rendererProcess/widgets/Group": "group of widgets, with or without tabs",
                "/rendererProcess/widgets/Group/GroupItem.tsx": "one tab of a group",
                "/rendererProcess/widgets/Image": "shows a 2-dimensional array, such as a camera image",
                "/rendererProcess/widgets/Image/ImageColorMapData.ts": "color maps",
                "/rendererProcess/widgets/Image/ImageConfigPage.tsx": "tool bar and settings page",
                "/rendererProcess/widgets/Image/ImagePlot.tsx": "the plot",
                "/rendererProcess/widgets/Image/ImageRoi.tsx": "regions of interest",
                "/rendererProcess/widgets/isHotSpot.ts": "whether a button is a hidden place to click on",
                "/rendererProcess/widgets/isWidgetAt.ts": "whether a widget is shown at a place of the display",
                "/rendererProcess/widgets/Label": "shows a text or formula",
                "/rendererProcess/widgets/LED": "LED with two states",
                "/rendererProcess/widgets/LEDMultiState": "LED with any number of states",
                "/rendererProcess/widgets/LogViewer": "shows the log of TDM",
                "/rendererProcess/widgets/Media": "shows a picture, video or PDF file",
                "/rendererProcess/widgets/Media/playHlsStream.ts": "play a video stream",
                "/rendererProcess/widgets/Meter": "meter with a pointer",
                "/rendererProcess/widgets/Meter/MeterDial.tsx": "dial with ticks and labels",
                "/rendererProcess/widgets/Polyline": "draws a line or polygon",
                "/rendererProcess/widgets/Polyline/PolylineSmoother.tsx": "make a smooth curve",
                "/rendererProcess/widgets/Polyline/roundCoordinate.ts": "remove rounding errors from the coordinates of a point",
                "/rendererProcess/widgets/Probe": "shows all details of a PV",
                "/rendererProcess/widgets/Probe/PvaHelper.ts": "merge the types and values of a PVA channel",
                "/rendererProcess/widgets/Probe/recordDefinition.ts": "fields of a record and their values",
                "/rendererProcess/widgets/ProfilesViewer": "shows the profile and the runtime information",
                "/rendererProcess/widgets/ProfilesViewer/EpicsEnvPage.tsx": "EPICS environment variables",
                "/rendererProcess/widgets/ProfilesViewer/EpicsStatsPage.tsx": "network traffic",
                "/rendererProcess/widgets/ProfilesViewer/ProcessesPage.tsx": "windows and processes",
                "/rendererProcess/widgets/ProfilesViewer/ProfilesPage.tsx": "profiles and the files that TDM uses",
                "/rendererProcess/widgets/PvMonitor": "logs the values of a PV",
                "/rendererProcess/widgets/PvMonitor/PvMonitorLog.ts": "logged values",
                "/rendererProcess/widgets/PvTable": "table of PVs",
                "/rendererProcess/widgets/PvTable/PvTableRows.ts": "lines of the table",
                "/rendererProcess/widgets/PvTable/PvTableSettings.tsx": "settings page",
                "/rendererProcess/widgets/RadioButton": "radio buttons for the states of a PV",
                "/rendererProcess/widgets/Rectangle": "draws a rectangle",
                "/rendererProcess/widgets/renewWidgetKeys.ts": "new keys for copied widgets",
                "/rendererProcess/widgets/Repeater": "repeats a set of widgets with different macros",
                "/rendererProcess/widgets/ScaledSlider": "changes a PV with a slider",
                "/rendererProcess/widgets/SeqGraph": "shows and runs a sequencer program",
                "/rendererProcess/widgets/SeqGraph/buildStateSets.ts": "create the state sets from the source code",
                "/rendererProcess/widgets/SeqGraph/Condition.ts": "transition between two states",
                "/rendererProcess/widgets/SeqGraph/findInCode.ts": "find a text in the source code",
                "/rendererProcess/widgets/SeqGraph/SeqGraphConfigPage.tsx": "settings page",
                "/rendererProcess/widgets/SeqGraph/SeqGraphLog.tsx": "log of the program",
                "/rendererProcess/widgets/SeqGraph/SeqNetworkData.ts": "states and transitions in the graph",
                "/rendererProcess/widgets/SeqGraph/SeqParser.ts": "read the source code",
                "/rendererProcess/widgets/SeqGraph/SeqProgram.ts": "a sequencer program",
                "/rendererProcess/widgets/SeqGraph/SeqRun.ts": "one run of the program",
                "/rendererProcess/widgets/SeqGraph/SeqState.ts": "a state",
                "/rendererProcess/widgets/SeqGraph/SeqStateSet.ts": "a state set",
                "/rendererProcess/widgets/setWidgetsHidden.ts": "hide or show widgets",
                "/rendererProcess/widgets/SlideButton": "switches a PV with a slide button",
                "/rendererProcess/widgets/Spinner": "changes a PV in steps",
                "/rendererProcess/widgets/strokeDasharray.ts": "dash pattern of a line style",
                "/rendererProcess/widgets/Symbol": "shows a picture for each state of a PV",
                "/rendererProcess/widgets/Table": "shows the table of a PVA channel",
                "/rendererProcess/widgets/Talhk": "alarm handler",
                "/rendererProcess/widgets/Tank": "shows a level in a tank",
                "/rendererProcess/widgets/TdlViewer": "shows the contents of a TDL file",
                "/rendererProcess/widgets/Terminal": "terminal with commands for PVs",
                "/rendererProcess/widgets/Terminal/TerminalCommands.ts": "the commands",
                "/rendererProcess/widgets/Terminal/TerminalFiles.ts": "current folder and files",
                "/rendererProcess/widgets/Terminal/TerminalIos.ts": "pending requests",
                "/rendererProcess/widgets/Terminal/TerminalLineEditor.ts": "input line and history",
                "/rendererProcess/widgets/Terminal/TerminalMineSweeper.tsx": "minesweeper game",
                "/rendererProcess/widgets/TextEditor": "text editor",
                "/rendererProcess/widgets/TextEntry": "shows and changes the value of a PV",
                "/rendererProcess/widgets/TextSymbol": "shows a text for each state of a PV",
                "/rendererProcess/widgets/TextUpdate": "shows the value of a PV",
                "/rendererProcess/widgets/Thermometer": "shows a temperature on a thermometer",
                "/rendererProcess/widgets/Thermometer/ThermometerScale.tsx": "ticks and labels beside the tube",
                "/rendererProcess/widgets/ThumbWheel": "changes each digit of a PV",
                "/rendererProcess/widgets/UtilityWindows.ts": "open utility windows from a display",
                "/rendererProcess/widgets/valueDraft.ts": "the text that is typed in a Text Entry or Spinner",
                "/rendererProcess/widgets/WidgetCreator.ts": "widget creation and removal",
                "/rendererProcess/widgets/WidgetEditor.ts": "selection and editing operations",
                "/rendererProcess/widgets/WidgetMouseCreator.ts": "create a widget by drawing it with the mouse",
                "/rendererProcess/widgets/WidgetsManager.ts": "widget registry for a display window",
                "/rendererProcess/widgets/WidgetsSidebar.ts": "sidebar that is shown in a display",
                "/rendererProcess/widgets/WidgetTdl.ts": "supply missing properties of a widget",
                "/rendererProcess/widgets/XYPlot": "plots an array against another array",
                "/rendererProcess/widgets/XYPlot/XYPlotPlot.tsx": "the plot",
                "/rendererProcess/widgets/XYPlot/XYPlotPlotSettings.tsx": "settings page",
                "/rendererProcess/widgets/XYPlot/XYPlotPlotWebGl.tsx": "draw the curves with WebGL",
                "/rendererProcess/windows": "access points of the windows in renderer process",
                "/rendererProcess/windows/DisplayWindow": "regular display window",
                "/rendererProcess/windows/DisplayWindow/appendUtilityWidgetTdl.ts": "create the widget of a utility window",
                "/rendererProcess/windows/DisplayWindow/ContextMenu.tsx": "right-click context menu in web mode",
                "/rendererProcess/windows/DisplayWindow/DisplayWindowClient.tsx": "the access point of JavaScript code in display window",
                "/rendererProcess/windows/DisplayWindow/DisplayWindowEvent.ts": "mouse and window events",
                "/rendererProcess/windows/DisplayWindow/DisplayWindowFile.ts": "load and save the display",
                "/rendererProcess/windows/DisplayWindow/FileDragAndDrop.ts": "open the files that are dropped on a display",
                "/rendererProcess/windows/DisplayWindow/IpcHeartbeat.ts": "checks the connection to the main process",
                "/rendererProcess/windows/DisplayWindow/IpcManagerOnDisplayWindow.ts": "handles IPC messages from/to this display window",
                "/rendererProcess/windows/DisplayWindow/runContextMenuCommand.ts": "run the commands of the context menu",
                "/rendererProcess/windows/DisplayWindow/WindowAttachedScript.ts": "start and stop the script of a display",
                "/rendererProcess/windows/DisplayWindow/WindowModeController.tsx": "switch between editing and operating mode",
                "/rendererProcess/windows/DisplayWindow/WindowState.ts": "editing or operating state of a display",
                "/rendererProcess/windows/HelpWindow": "Help window",
                "/rendererProcess/windows/isFileDragEvent.ts": "whether files are dragged over the window",
                "/rendererProcess/windows/LostConnectionMessage.ts": "message shown when the main process cannot be reached",
                "/rendererProcess/windows/MainWindow": "main window",
                "/rendererProcess/windows/MainWindow/IpcManagerOnMainWindow.ts": "handles IPC messages from/to the main window",
                "/rendererProcess/windows/MainWindow/MainWindowClient.tsx": "the access point of JavaScript code in main window",
                "/test": "for test",
                "/test/tdmDemo": "demo displays and scripts of TDM",
            }}

        ></TREEWRAP>

        <P>
            The main process and renderer process code are cleanly separated. The main process code is written in TypeScript,
            while the renderer process code is written in JSX style TypeScript.
            The renderer process code of each type of window is transpiled by WebPack to a single JavaScript file to improve the performance.
            The "bridge" between the main process and renderer process is
        </P>
        <CODE>
            rendererProcess/windows/DisplayWindow/DisplayWindowClient.tsx
        </CODE>
        <P>

            It is loaded in the html file, which is opened by the main process Electron.js API.
            Meanwhile, it contains all the renderer process code for the display window.
        </P>



        <P>
            Updated August 4, 2025
        </P>

    </ARTICLE >)
};
