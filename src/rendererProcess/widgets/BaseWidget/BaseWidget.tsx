import * as React from "react";
import { Channel_ACCESS_RIGHTS, ChannelSeverity, isNumericText, stripIaDeclaration } from "../../../common/Epics";
import { g_widgets1, getMouseEventClientX, getMouseEventClientY } from "../../global/GlobalVariables";
import { g_flushWidgets } from "../../helperWidgets/Root/Root";
import * as GlobalMethods from "../../../common/GlobalMethods";
import { Canvas } from "../../helperWidgets/Canvas/Canvas";
import { BaseWidgetSidebar } from "./BaseWidgetSidebar";
import { rendererWindowState } from "../../windows/DisplayWindow/WindowState";
import { BaseWidgetRules, type_rules_tdl } from "../BaseWidget/BaseWidgetRules";
import { Log } from "../../../common/Log";
import { getBit } from "../../../common/bits";
import { confirmAction } from "./confirmAction";
import { calcStateValue, expandCaption, expandItemValue, isPhoebusOnOffWidget, isPhoebusWidget } from "./phoebusState";
import { findOwnedBit, findTwoStateItem, isTwoStateWidget } from "./twoStateWrite";
import { formatNumber } from "../../../common/formatNumber";
import { decodeText, findCharacterArray } from "../../channel/characterText";
import type { type_bitChange } from "../../../common/bits";
import { isPartOfArray } from "../../channel/isPartOfArray";
import type { type_inputOptions } from "../../channel/type_inputOptions";
import { signedIntegerSize } from "../../channel/signedIntegerSize";
import { lazyKatex } from "../../lazy/lazyLibraries";
import { evaluatePvExpression, isComplexNumber, parsePvExpression, type type_pv_expression } from "./PvExpression";
import { type_base_widget_tdl, verifyWidgetTdl } from "../../../common/types/type_widget_tdl";
import { Macros } from "../../../common/Macros";
import { calcResizerStyles, resizerNames, turnResizer, type type_resizer_name } from "./resizerStyles";
import { followMouse } from "../../global/followMouse";
import { leaveInputField } from "../../global/leaveInputField";
import { calc3dButtonStyle } from "./button3dStyle";
import { showPrimaryInfoInput } from "./showPrimaryInfoInput";


/** The widgets that show nothing of a PV but its severity and the results of their rules */
const typesWithoutValue = new Set(["Rectangle", "Arc", "Polyline", "Label", "Media", "ActionButton"]);

const hasSameFields = (fields1: Record<string, unknown>, fields2: Record<string, unknown>): boolean => {
    const names = Object.keys(fields1);
    return names.length === Object.keys(fields2).length && names.every((name) => fields1[name] === fields2[name]);
};

/**
 * Border styles that correspond to `enum ChannelSeverity`
 */
export enum AlarmOutlineStyle {
    "none",
    "solid 1.5px red",
    "double red medium",
    "dashed 1.5px rgba(255,0,255,1)",
    "dotted 1.5px rgba(200,0,200,1)",
}

/**
 * Colors that correspond to `enum ChannelSeverity`
 */
export enum AlarmColor {
    "rgba(0,0,0,0)",
    "rgba(255,128,0,1)",
    "rgba(255,0,0,1)",
    "rgba(255,0,255,1)",
    "rgba(200,0,200,1)",
}

/**
 * A PV name for some elements of a waveform, such as "wf.VAL[2:5]", "wf[0]" or `wf[0:2:9]{"dbnd":{"d":1}}`. It is no
 * formula. An IOC only uses this range to read: a value that is written always goes to the first elements.
 */
const partOfArrayPattern = /^\s*(?!(?:loc|glb):)(?=[^[]*[a-z])[^\s[\]*^%=,?&|!~"']*[\w)}>]\[(?=[-\d:])-?\d*(?::-?\d*){0,2}\]\s*(?:\{.*\})?\s*$/i;

/** What a widget shows for a PV that has no value, for example a disconnected one. */
export const textWithoutValue = (channelName: string | undefined): string => `<${channelName}>`;

/**
 * Abstract base class for regular widgets, e.g. TextUpdate and Probe <br>
 *
 * 3 widgets are not derived from this class: Canvas, MouseSelectionRegion, and GroupSelection2 <br>
 *
 * To add a new widget, e.g. `NewWidget`: <br>
 *
 * (1) Create a folder `src/rendererProcess/widgets/NewWidget` <br>
 *
 * (2) Create two files `NewWidget.tsx` and `NewWidgetSidebar.tsx`, and define corresponding classes in these two files.
 * Pay attention to widgetTdl related variables and methods. <br>
 *
 * (3) In `type_widget_tdl.ts` add the schema, the type and the default definition, and register the schema in
 * `type_widget_tdl_schema_registry` <br>
 *
 * (4) In `WidgetCreator.ts` add the new widget to `createBaseWidgetDefaultTdl()` and `_createBaseWidgetObj()` <br>
 *
 * (5) In `ContextMenu.tsx`, `ContextMenuDesktop.ts` and `runContextMenuCommand.ts` add the menu entry that creates it
 */
export abstract class BaseWidget {
    // top level properties in tdl file
    _type: string;
    _widgetKey: string;
    _style: Record<string, any> = {};
    _text: Record<string, any> = {};
    _groupNames: string[] = [];
    _rules: BaseWidgetRules | undefined;
    // for the types that have no rules: they have no effect, but saving the display must not drop them
    private readonly _rulesInFile: type_rules_tdl;

    // style and text computed from rules, see updateAllStyleAndText()
    _rulesStyle: Record<string, any> = {};
    _rulesText: Record<string, any> = {};
    // the severity at that time
    private _drawnSeverity: ChannelSeverity | undefined = undefined;

    // the original style and text together with those of the rules
    _allStyle: Record<string, any> = {};
    _allText: Record<string, any> = {};

    /** Sets the cursor again while the mouse is on this control, see showCursor() */
    private _updateCursor: (() => void) | undefined = undefined;

    /**
     * channel names from widgetTdl.channelNames as they are written: regular channel names or a formula
     */
    _channelNamesLevel0: string[] = [];
    /**
     * the regular channel names, the names in the formula and the names in the rules, as they are written
     *
     * all higher level channel names are based on this
     */
    _channelNamesLevel1: string[] = [];
    /**
     * macros expanded, the initial value and the choices of a local or global channel are kept
     */
    _channelNamesLevel3: string[] = [];
    /**
     * macros expanded, the initial value and the choices of a local or global channel are removed
     */
    _channelNamesLevel4: string[] = [];

    /**
     * The formula, if the main channel name is one. Its PV names are expanded to level 4.
     */
    private _formula: type_pv_expression | undefined = undefined;
    /** The last result of the formula, and the values of its PVs that gave it */
    private _formulaResult: { values: unknown[]; result: string | number | string[] | number[] | undefined } | undefined = undefined;
    /** Whether the formula is in a display from a .bob file */
    private _isFormulaFromPhoebus: boolean = false;
    /** The main channel name only has constants, as "[1] + [2]", or its brackets are not balanced */
    private _isFormulaWithoutPv: boolean = false;
    /** The main channel name stands for some elements of a waveform. See partOfArrayPattern */
    private _isPartOfArray: boolean = false;

    /**
     * Whether the first name in getChannelNames() is a PV of the widget itself. Without one, the PVs of the
     * rules come first. These are only read, the widget must never write to them.
     */
    private _hasOwnPv: boolean = false;
    // see processChannelNames()
    private _hasOnlyAdditionalNames: boolean = false;

    // a widget does not have dedicated macros
    // this variable contains the macros from special purposes, 
    // by far, 2 widgets, EmbeddedDisplay and Repeater, assign the temp macros to its children widgets
    //         2 widgets, PvTable and SeqGraph, are using this _macros to define pv names inside
    _macros: Macros = new Macros([]);

    /**
     * inside an EmbeddedDisplay, the parent widget's key
     */
    _embeddedDisplayWidgetKey: string = "";

    // type of the widget: a readback type, or write type
    // if it is a "read" type, in operating mode, the mouse events are ignored, but the right click still works (if there is no "write" element behind it)
    _readWriteType: "read" | "write" = "write";

    // sidebar
    _sidebar: BaseWidgetSidebar | undefined;

    /**
     * Guard the widget so that it won't be re-rendered 
     * when it is being rendered
     */
    widgetBeingRendered = false;

    // stops following the mouse, undefined when this widget is not moved or resized with it
    private _stopDrag: (() => void) | undefined = undefined;

    // used in the situation when shift key is pressed and mouse is down on a selected widget,
    // so that when the mouse is up, this widget is de-selected
    // it is set in this.selectOnMouseDown(), a movement or the next press of a mouse button clears it
    _readyToDeselect: boolean = false;

    /**
     * number of selected widgets when mouse button down
     * 
     * used for determining if need to show the primary info input box
     */
    private _numSelectedWidgetsOnMouseDown = 0;

    /**
     * last cursor position while the widget is moved or resized with the mouse
     */
    private _dragCursor = { x: 0, y: 0 };
    // whether something was moved or resized since the mouse button went down
    private _isDragged = false;

    // setTimeout and setInterval in this widget
    _schedules: ReturnType<typeof setTimeout>[] = [];

    // what else has to be undone when this widget is removed, see addCleanup()
    private _cleanups: (() => void)[] = [];
    // when the user was told about a failed write to a PV, by performance.now()
    private readonly _writeProblemTimes = new Map<string, number>();

    constructor(widgetTdl: type_base_widget_tdl) {
        // throw if verification does not pass
        verifyWidgetTdl(widgetTdl);
        this._type = widgetTdl.type;
        this._widgetKey = widgetTdl.widgetKey;

        this._channelNamesLevel0 = widgetTdl.channelNames;
        this._groupNames = widgetTdl.groupNames;
        this._rulesInFile = ("rules" in widgetTdl ? widgetTdl.rules : undefined) ?? [];
    }

    // --------------------------- life cycle ---------------------------

    jobsAsEditingModeBegins() {
        this.deactivateRules();
        this.processChannelNames();
    }
    jobsAsOperatingModeBegins() {
        this.activateRules();
        this.processChannelNames();
    }

    activateRules = () => {
        let rules = this.getRules();
        if (rules !== undefined) {
            rules.activate();
        }
    };
    deactivateRules = () => {
        let rules = this.getRules();
        if (rules !== undefined) {
            rules.deactivate();
        }
    };

    /**
     * callback function for window resize event, only for Utility windows where
     * the widget width and height should fit into the browser window
     * 
     * this registrar 
     * 
     *  (1) calculates and change the style width and height
     * 
     *  (2) invoke the callback function
     */
    registerUtilityWindowResizeCallback = (func: (event: UIEvent) => void) => {
        const handleResize = (event: UIEvent) => {
            const isUtilityWindow = g_widgets1.getRoot().getDisplayWindowClient().getIsUtilityWindow()
            if (isUtilityWindow === false) {
                return;
            }
            const style = this.getStyle();
            style.width = window.innerWidth;
            style.height = window.innerHeight;
            func(event);
        };
        window.addEventListener("resize", handleResize);
        this.addCleanup(() => window.removeEventListener("resize", handleResize));
    }

    /** Invoked when a channel of this widget is disconnected. Most widgets need only the redraw that follows. */
    handleChannelDisconnected() { }

    /** Invoked when a write is not possible. What goes on writing by itself must end, such as a held arrow or a drag. */
    handleWriteProblem() { }

    addSchedule = (newSchedule: ReturnType<typeof setTimeout>) => {
        this._schedules.push(newSchedule);
    }

    clearSchedule = () => {
        // timeouts and intervals share one list of IDs
        this._schedules.splice(0).forEach((schedule) => clearTimeout(schedule));
    }

    /**
     * Register a function that runs when this widget is removed, for example to remove a listener from the window.
     */
    addCleanup = (cleanup: () => void) => {
        this._cleanups.push(cleanup);
    }

    /**
     * Release everything that would outlive this widget. Invoked when the widget is removed or the display is replaced.
     */
    dispose = () => {
        this.cancelDrag();
        this.clearSchedule();
        for (const cleanup of this._cleanups.splice(0)) {
            try {
                cleanup();
            } catch (e) {
                Log.error(e);
            }
        }
    }

    // ------------------- definition in the tdl file -------------------

    abstract generateDefaultTdl: () => any;

    // the definition is private to this widget and complete: WidgetCreator passes it through normalizeWidgetTdl()
    initStyle = (widgetTdl: Record<string, any>) => {
        this.setStyle(widgetTdl.style);
        // the outline marks a selected widget, a new one is never selected
        this.getStyle().outlineStyle = "none";
    }

    initText = (widgetTdl: Record<string, any>) => {
        this.setText(widgetTdl.text);
    }

    /**
     * Generate the JSON representation for this widget
     * @param {boolean} newKey if given a new widget key
     * @returns {Record<string, any>} JSON representation of this widget
     */
    getTdlCopy(newKey: boolean = true): Record<string, any> {
        const result: Record<string, any> = {
            type: this.getType(),
            widgetKey: this.getWidgetKey(),
            key: this.getWidgetKey(),
            style: { ...this.getStyle() },
            text: { ...this.getText() },
            // the un-processed channel names
            channelNames: [...this.getChannelNamesLevel0()],
            groupNames: [...this.getGroupNames()],
            // the rule editor changes the rule objects in place, the copy must not follow
            rules: (this.getRules() === undefined ? this._rulesInFile : this.getRulesTdl()).map((rule) => ({ ...rule })),
        };
        // deselect tdl
        result.style.outlineStyle = "none";
        // new key
        if (newKey) {
            const widgetKey = GlobalMethods.generateWidgetKey(this.getType());
            result.widgetKey = widgetKey;
            result.key = widgetKey;
        }
        return result;
    }

    // ------------------- mouse events on the widget -------------------

    /**
     * Move or resize this widget with the mouse until its button goes up, or until this widget is removed.
     *
     * @param onMove the cursor is at another position of the display
     * @param onEnd the button is up
     */
    private startDrag = (event: React.MouseEvent, onMove: (x: number, y: number) => void, onEnd: () => void) => {
        this._stopDrag?.();
        this._isDragged = false;
        this._dragCursor = { x: getMouseEventClientX(event), y: getMouseEventClientY(event) };
        this._stopDrag = followMouse(event, (event) => {
            const x = getMouseEventClientX(event);
            const y = getMouseEventClientY(event);
            if (x !== this._dragCursor.x || y !== this._dragCursor.y) {
                onMove(x, y);
                this._dragCursor = { x, y };
            }
        }, () => {
            this._stopDrag = undefined;
            onEnd();
        });
    };

    /** This widget is removed while the mouse moves or resizes it: nothing must wait for the end of that. */
    private cancelDrag = () => {
        if (this._stopDrag === undefined) {
            return;
        }
        this._stopDrag();
        this._stopDrag = undefined;
        if (/movingWidget|resizingWidget/.test(rendererWindowState[g_widgets1.getRendererWindowStatus()])) {
            g_widgets1.setRendererWindowStatus(rendererWindowState.editing);
        }
        g_widgets1.getGroupSelection2().reset(false);
    };

    /**
     * handler for mouse down event on this widget, it does something only in editing mode
     *
     * left mouse button down (button code 0)
     * (1) select the widget according to the widget's status, no flush yet, sidebar is updated if needed
     * (2) change window status to "movingWidget"
     * (3) let the window to listen to "mouse move" and "mouse up" events
     * (4) reset real and virtual styles of this widget, flush
     * (5) remember how many widgets are selected, a double click may follow
     * right mouse button down (button code 2)
     * (1) select this widget or whole group, flush widgets
     * (2) tell main process to show context menu
     */
    _handleMouseDown = (event: React.MouseEvent): void => {
        // hide context menu
        g_widgets1.getRoot().getDisplayWindowClient().getContextMenu().hideElement();

        // Do not preventDefault in operating mode, otherwise the input box cannot be blurred.
        // The right and middle buttons are handled for the whole window in DisplayWindowEvent then: the widgets that
        // only show something ignore the mouse, so that they do not block a control behind them. See getElementBodyRawStyle().
        if (!g_widgets1.isEditing()) {
            return;
        }
        event.preventDefault();
        leaveInputField();

        // do nothing when we are creating widget
        if (g_widgets1.getRendererWindowStatus() === rendererWindowState.creatingWidget) {
            return;
        }

        this._readyToDeselect = false;
        if (event.button === 0) {
            // (1)
            this.selectOnMouseDown(false, event.shiftKey);
            // (2)
            g_widgets1.setRendererWindowStatus(rendererWindowState.movingWidget);
            // (3)
            this.startDrag(event, this.moveWithMouse, this.finishMoving);
            // (4)
            let group = g_widgets1.getGroupSelection2();
            group.reset(true);
            // (5)
            this.setNumSelectedWidgetsOnMouseDown(group.getWidgets().size);
        } else if (event.button === 2) {
            // (1)
            this.selectOnMouseDown(true, event.shiftKey);
            // (2)
            g_widgets1.getRoot().getDisplayWindowClient().showContextMenu(this.getWidgetKey(), [event.clientX, event.clientY]);
        }
    };

    // this widget is being moved by mouse, the window state should be "movingWidget"
    // the mouse left button has been pushed down
    // (1) set the this._readyToDeselect bit to false: once the widget moves, the widget is not deselected when shift is pressed down
    // (2) move "GroupSelection2" as a whole, do not flush
    // (3) update sidebar with flush
    private moveWithMouse = (x: number, y: number) => {
        if (!(g_widgets1.getRendererWindowStatus() === rendererWindowState.movingWidget)) {
            return;
        }

        // (1)
        this._readyToDeselect = false;
        this._isDragged = true;
        // (2)
        // not event.movementX: in a zoomed window it is in screen pixels, not in the pixels of the widgets
        g_widgets1.getGroupSelection2().move(x - this._dragCursor.x, y - this._dragCursor.y, false);

        // (3)
        g_widgets1.updateSidebar(true);
    };

    // the mouse button goes up after the widget was pressed or moved
    // (1) set window status back to "editing"
    // (2) hide the channel name that the middle button has shown
    // (3) if shift key is being pressed and this widget is selected, deselect it
    // (4) update individual widgets' coordinates, do not flush
    // (5) reset real and virtual styles of the GroupSelection2, do not flush
    // (6) update sidebar with flush
    // (7) save history if widgets are moved
    private finishMoving = () => {
        // (1)
        // the display may have started to run while the mouse button was down
        const isMoving = g_widgets1.getRendererWindowStatus() === rendererWindowState.movingWidget;
        if (isMoving) {
            g_widgets1.setRendererWindowStatus(rendererWindowState.editing);
        }
        // (2)
        const channelNamePeekDivId = g_widgets1.getRoot().getPeekComponents().getChannelNamePeekDivId();
        g_widgets1.getRoot().getPeekComponents().setChannelNamePeekDivId("");
        const channelNamePeekDiv = document.getElementById(channelNamePeekDivId);
        channelNamePeekDiv?.remove();

        // (3)
        if (this._readyToDeselect && isMoving) {
            this.deselectOnMouseUp();
        }
        this._readyToDeselect = false;

        // (4)
        const group = g_widgets1.getGroupSelection2();
        group.applyMove();
        // (5)
        group.reset(false);
        // (6)
        g_widgets1.updateSidebar(true);
        // (7)
        if (this._isDragged) {
            const history = g_widgets1.getRoot().getDisplayWindowClient().getActionHistory();
            history.registerAction();
        }
    };

    /** Shift + click on a selected widget takes it out of the selection. */
    deselectOnMouseUp() {
        this.simpleDeselect(false);
    }

    _handleMouseDoubleClick = (event: React.MouseEvent<HTMLElement, MouseEvent>): void => {
        if (g_widgets1.isEditing()) {
            this.selectOnMouseDoubleClick(true);
        }
    };

    /**
     * Show a thick light gray outline when mouse enters the write widget
     */
    hanldeMouseEnterWriteWidget = (event: React.MouseEvent<Element>, elementRef: React.RefObject<HTMLElement | null>, checkWritePermission: boolean = true) => {
        event.preventDefault();
        if (!g_widgets1.isEditing() && elementRef.current !== null) {
            elementRef.current.style["outlineStyle"] = "solid";
            elementRef.current.style["outlineWidth"] = "3px";
            elementRef.current.style["outlineColor"] = "rgba(105,105,105,1)";
            this.showCursor(elementRef.current, () => {
                const isReadOnly = this._getChannelAccessRight() < Channel_ACCESS_RIGHTS.READ_WRITE && checkWritePermission === true;
                return this.isDisabled() || isReadOnly ? "not-allowed" : "pointer";
            });
        }
    };

    /**
     * hide the thick light gray outline when mouse leaves the write widget
     */
    handleMouseLeaveWriteWidget = (event: React.MouseEvent<Element>, elementRef: React.RefObject<HTMLElement | null>) => {
        event.preventDefault();
        if (!g_widgets1.isEditing() && elementRef.current !== null) {
            elementRef.current.style["outline"] = "none";
            this.resetCursor(elementRef.current);
        }
    };

    /** Set the cursor of an element when the mouse enters it, and again when a rule disables or enables this control. */
    showCursor = (element: HTMLElement, calcCursor: () => string) => {
        this._updateCursor = () => {
            element.style["cursor"] = calcCursor();
        };
        this._updateCursor();
    };

    resetCursor = (element: HTMLElement) => {
        this._updateCursor = undefined;
        element.style["cursor"] = "default";
    };

    // ------------------ mouse events on the resizers ------------------

    // (1) set window state to "resizingX"
    // (2) let the window to listen to "mouse move" and "mouse up" events
    // (3) reset real and virtual styles of GroupSelection2, no flush,
    // (4) save init virtual values in GroupSelection2, ready to resize
    //     no flush in this function
    _handleMouseDownOnResizer(event: React.MouseEvent<HTMLElement, MouseEvent>, index: type_resizer_name) {
        event.preventDefault();
        if (event.ctrlKey === true && event.button === 0) {
            this._handleMouseDown(event);
            return;
        }
        if (event.button === 2) { // right click on resizer
            this._handleMouseDown(event)
            return;
        }
        if (event.button !== 0) {
            // the middle button moves the window, see DisplayWindowEvent
            return;
        }
        leaveInputField();

        // (1)
        g_widgets1.setRendererWindowStatus(rendererWindowState[`resizingWidget${index}`]);
        // (2)
        this.startDrag(event, (x, y) => this.resizeWithMouse(x, y, index), () => this.finishResizing());
        // (3)
        let group = g_widgets1.getGroupSelection2();
        group.reset(false);
        // (4)
        group.saveInitValues(getMouseEventClientX(event), getMouseEventClientY(event));
    }

    // (1) resize all elements in GroupSelection2
    // (2) update sidebar with flush
    private resizeWithMouse = (x: number, y: number, index: type_resizer_name) => {
        if (!rendererWindowState[g_widgets1.getRendererWindowStatus()].includes("resizingWidget")) {
            return;
        }

        // (1)
        let group = g_widgets1.getGroupSelection2();
        // a single widget is resized along its own sides, a selection of several widgets along those of the window
        const resizer = group.getResizedWidgets().length > 1 ? turnResizer(index, GlobalMethods.parseCSSAngle(this.getStyle().transform)) : index;
        group.resize(x, y, resizer, false);
        this._isDragged = true;
        // (2)
        g_widgets1.updateSidebar(true);
    };

    // (1) set window state to "editing"
    // (2) reset real and virtual styles of the GroupSelection2, do not flush
    // (3) update sidebar with flush
    // (4) if the widget was resized, add this event to history. The mouse can be back at its first position, where the
    //     size can be another one because it follows the grid.
    protected finishResizing() {
        // (1)
        // the display may have started to run while the mouse button was down
        if (rendererWindowState[g_widgets1.getRendererWindowStatus()].includes("resizingWidget")) {
            g_widgets1.setRendererWindowStatus(rendererWindowState.editing);
        }
        // (2)
        g_widgets1.getGroupSelection2().reset(false);
        // (3)
        g_widgets1.updateSidebar(true);
        // (4)
        if (this._isDragged) {
            const history = g_widgets1.getRoot().getDisplayWindowClient().getActionHistory();
            history.registerAction();
        }
    }

    _handleMouseDoubleClickOnResizer = (event: React.MouseEvent<HTMLElement, MouseEvent>) => {
        event.preventDefault();
        this._handleMouseDoubleClick(event);
    }

    // ---------------------- select and deselect ----------------------

    isSelected = (): boolean => {
        return this.getStyle().outlineStyle === "none" ? false : true;
    };

    /**
     * Select this widget without updating sidebar.
     *
     * (1) change style inside widget
     *
     * (2) migrate this widget from g_widgets1._widgets to GroupSelection2._widgets
     *
     * (3) add this widget to forceUpdate list
     *
     * (4) flush widgets, do not touch others
     */
    simpleSelect = (doFlush: boolean) => {
        // (1)
        if (this.isSelected()) {
            return;
        }
        this.getStyle().outlineStyle = "solid";
        // (2)
        const group = g_widgets1.getGroupSelection2();
        group.migrateWidget(this.getWidgetKey());
        // (3)
        g_widgets1.addToForceUpdateWidgets(this.getWidgetKey());
        if (doFlush) {
            // (4)
            g_flushWidgets();
        }
    };

    /**
     * Deselect this widget without updating sidebar.
     *
     * (1) change style inside widget
     *
     * (2) migrate this widget back to g_widgets1._widgets
     *
     * (3) add this widget to forceUpdate list
     *
     * (4) flush widgets, do not touch others
     * @param {boolean} doFlush If flush the widgets
     */
    simpleDeselect = (doFlush: boolean) => {
        // (1)
        if (!this.isSelected()) {
            return;
        }
        this.getStyle().outlineStyle = "none";
        // (2)
        const group = g_widgets1.getGroupSelection2();
        group.migrateWidgetBack(this.getWidgetKey());
        // (3)
        g_widgets1.addToForceUpdateWidgets(this.getWidgetKey());
        if (doFlush) {
            // (4)
            g_flushWidgets();
        }
    };

    /**
     * Select all widgets in the top group that this widget belongs to.
     *
     * Note: Sidebar is not updated.
     *
     * (1) get all widgets inside the top group, each widget must have a group property.
     *
     * (2) select all widgets in this group.
     */
    simpleSelectGroup = (doFlush: boolean) => {
        if (!this.isInGroup()) {
            return;
        }
        // (1)
        const topGroupName = this.getTopGroupName();
        for (let [, widget] of g_widgets1.getWidgets2()) {
            if (widget instanceof BaseWidget && widget.getTopGroupName() === topGroupName) {
                widget.simpleSelect(doFlush);
            }
        }
    };

    /**
     * Deselect all widgets in the top group that this widget belongs to.
     *
     * Note: Sidebar is not updated.
     *
     * (1) get all widgets inside this group, each widget must have a group property.
     *
     * (2) deselect all widgets in this group.
     */
    simpleDeselectGroup = (doFlush: boolean) => {
        if (!this.isInGroup()) {
            return;
        }
        const topGroupName = this.getTopGroupName();
        // (1)
        for (let [, widget] of g_widgets1.getWidgets2()) {
            if (widget instanceof BaseWidget && widget.getTopGroupName() === topGroupName) {
                widget.simpleDeselect(doFlush);
            }
        }
    };

    /**
     * Select the widget when the mouse left button is pressed <br>
     *
     * When we select a widget, depending on how we select it and the widget's status, there may be side effects.<br>
     *
     * e.g. when the mouse is moving and shift key is pressed down, or when the mouse is pressed down and this widget is in a group.
     * Another example is if a widget belongs to a group, and this group belongs to another group, when we select this widget, all
     * widgets in top-most group must be selected as a whole. <br>
     *
     * (i) mouse status: mouse-move, mouse-down, and mouse-double-click <br>
     *
     * (ii) shift key is pressed <br>
     *
     * (iii) this widget is in one or multiple groups
     * @param {boolean} doFlush If the widgets are flushed.
     * @param {boolean} shiftKeyIsDown If the shift key is pressed.
     */
    selectOnMouseDown(doFlush: boolean = true, shiftKeyIsDown: boolean = false) {
        const thisWidgetSelected = this.isSelected();
        if (this.isInGroup()) {
            if (shiftKeyIsDown) {
                if (thisWidgetSelected) {
                    // mouse-down + widget in group + shift key down + widget already selected --> deselect this group without touching others

                    // deselect all widgets in this group, do not touch anybody else
                    this.simpleDeselectGroup(false);
                } else {
                    // mouse-down + widget in group + shift key down + widget not selected --> select this group without touching others

                    // select all widgets in this group, do not touch anybody else
                    this.simpleSelectGroup(false);
                }
            } else {
                if (thisWidgetSelected) {
                    // mouse-down + widget in group + shift key up + widget already selected --> do nothing
                    return;
                } else {
                    // mouse-down + widget in group + shift key up + widget not selected --> select this group only

                    // deselect all widgets
                    g_widgets1.deselectAllWidgets(false);
                    // select all widgets in this group
                    this.simpleSelectGroup(false);
                }
            }
        } else {
            // 2 dimensions, totally 4 cases
            // (1) shift key pressed or not
            // (2) this widget has been selected or not

            if (shiftKeyIsDown) {
                if (thisWidgetSelected) {
                    // the behavior is deferred, depending on the mouse motion afterward:
                    // mouse-down + widget not group + shift key down + widget already selected + mouse moves afterward --> select this widget
                    // mouse-down + widget not group + shift key down + widget already selected + mouse up afterward --> deselect this widget

                    // ready to deselect this widget
                    // it is used in this.moveWithMouse() and this.finishMoving() to decide the behavior
                    this._readyToDeselect = true;
                    return;
                } else {
                    // mouse-down + widget not group + shift key down + widget not selected --> select this widget

                    // select the widget
                    this.simpleSelect(false);
                }
            } else {
                if (thisWidgetSelected) {
                    // mouse-down + widget not group + shift key up + widget already selected --> do nothing
                    return;
                } else {
                    // mouse-down + widget not group + shift key up + widget not selected --> select this widget only

                    // de-select all other widgets, do not flush
                    g_widgets1.deselectAllWidgets(false);
                    // select this widget without updating the sidebar or flush
                    this.simpleSelect(false);
                }
            }
        }

        // update sidebar
        g_widgets1.updateSidebar(doFlush);
        if (doFlush) {
            g_flushWidgets();
        }
    }

    /**
     * Select the widget when the mouse left button double clicks, select and only select this widget.
     *
     * The shift key and the group are ignored.
     */
    selectOnMouseDoubleClick = (doFlush: boolean = true) => {
        // deselect all widget
        g_widgets1.deselectAllWidgets(false);
        // select this widget only
        this.simpleSelect(doFlush);
        // update sidebar
        g_widgets1.updateSidebar(doFlush);

        showPrimaryInfoInput(this);
    };

    // ------------------------ group operations ------------------------

    // group operations are only applied to the highest level group

    addToGroup = (groupName: string) => {
        this.getGroupNames().push(groupName);
    };

    // remove from the top group
    removeFromGroup = (): void => {
        this.getGroupNames().pop();
    };

    isInGroup = (): boolean => {
        return this.getGroupNames().length !== 0;
    };

    // the highest level group it belongs to
    getTopGroupName = (): string | undefined => {
        return this._groupNames[this._groupNames.length - 1];
    };

    getGroupNames = () => {
        return this._groupNames;
    };

    // --------------------- move, resize and hide ---------------------

    /**
     * Move this widget on Canvas. It does not update sidebar. To update sidebar, g_widgets1.updateSidebar()
     * should be invoked.
     *
     * (1) update style
     *
     * (2) add to forceUpdateWidgets
     *
     * (3) flush
     * @param {number} dx Number of pixels in x-direction
     * @param {number} dy Number of pixels in y-directions
     * @param {number} flush If we want to flush the widgets
     */
    move = (dx: number, dy: number, flush: boolean) => {
        // (1)
        if (dx === 0 && dy === 0) {
            return;
        }
        this.getStyle().left = this.getStyle().left + dx;
        this.getStyle().top = this.getStyle().top + dy;
        // (2)
        g_widgets1.addToForceUpdateWidgets(this.getWidgetKey());
        // (3)
        if (flush) {
            g_flushWidgets();
        }
    };

    /**
     * Resize the widget <br>
     *
     * (1) update style <br>
     *
     * (2) add to forceUpdateWidgets <br>
     *
     * (3) flush <br>
     * @param {number} left New left
     * @param {number} top New top
     * @param {number} width New width
     * @param {number} height New height
     * @param {boolean} flush If we want to flush the widgets
     *
     */
    resize = (left: number, top: number, width: number, height: number, flush: boolean) => {
        // (1)
        this.getStyle().left = left;
        this.getStyle().top = top;
        this.getStyle().width = width;
        this.getStyle().height = height;
        // (2)
        g_widgets1.addToForceUpdateWidgets(this.getWidgetKey());
        // (3)
        if (flush) {
            g_flushWidgets();
        }
    };

    hide(flush: boolean) {
        const style = this.getStyle();
        style["display"] = "none";
        g_widgets1.addToForceUpdateWidgets(this.getWidgetKey());
        if (flush === true) {
            g_flushWidgets();
        }
    }

    unhide(flush: boolean) {
        const style = this.getStyle();
        style["display"] = "inline-flex";
        g_widgets1.addToForceUpdateWidgets(this.getWidgetKey());
        if (flush === true) {
            g_flushWidgets();
        }
    }

    isHidden = () => {
        return this.getStyle()["display"] === "none";
    }

    /** The setting or a rule makes this widget invisible while the display runs. */
    isInvisible(): boolean {
        return this.getAllText()["invisibleInOperation"] === true && !g_widgets1.isEditing();
    }

    /** Whether the mouse finds this widget while it is invisible, see isHotSpot() */
    protected reactsWhileInvisible(): boolean {
        return false;
    }

    // -------------------- channel names and macros --------------------

    /**
     * Starting from level-0 channel names, update level-1/3/4 channel names from
     * the up-to-date macros
     * 
     * @param removeDuplicated false for a widget that finds its channels by their position in the list, such
     *                         as XYPlot. The first name of such a list is never a formula, its brackets
     *                         belong to the PV name, for example "wf.VAL[0:99]".
     * @param additionalNames other PVs to monitor in operating mode without changing the saved channel names
     */
    processChannelNames(removeDuplicated: boolean = true, additionalNames: string[] = []) {
        this._formula = undefined;
        this._formulaResult = undefined;
        this._isFormulaWithoutPv = false;
        this._isPartOfArray = false;
        this._hasOwnPv = false;
        this._hasOnlyAdditionalNames = false;
        this._channelNamesLevel1 = [];
        this._channelNamesLevel3 = [];
        this._channelNamesLevel4 = [];
        if (g_widgets1.isEditing()) {
            return;
        }
        const canvas = g_widgets1.getWidget2("Canvas");
        if (!(canvas instanceof Canvas)) {
            const errMsg = "No Canvas widget";
            throw new Error(errMsg);
        }

        const macros = this.getAllMacros();

        // a number in brackets is a constant, there is no PV to connect
        const isPvName = (name: string) => !isNumericText(BaseWidget.expandChannelName(name, macros));

        // ------------ level 1 --------------
        // (1) formula channel name or regular channel name
        let resultLevel1: string[] = [];
        const mainChannelName = this.getChannelNamesLevel0()[0];
        const expandedName = BaseWidget.expandChannelName(mainChannelName ?? "", macros);
        this._isPartOfArray = removeDuplicated && (partOfArrayPattern.test(expandedName) || isPartOfArray(expandedName));
        // obtain regular channel name from formula channel
        if (removeDuplicated
            && mainChannelName !== undefined
            && !this._isPartOfArray
            && mainChannelName.includes("[")
            && mainChannelName.includes("]")
            && !mainChannelName.includes("loc://")
            && !mainChannelName.includes("glb://")
            // ! improve: be able to use local channels
        ) {
            // this is a formula-based PV, like "[val0] + 5", "=[val0] / 2"
            // only the first one is used
            const { pvNames, parts } = parsePvExpression(mainChannelName.replace(/^\s*=/, ""));
            if (parts.length > 0) {
                this._formula = { pvNames: pvNames.map(pvName => BaseWidget.channelNameLevel0to4(pvName, macros)), parts };
            }
            resultLevel1 = pvNames.filter(isPvName);
            this._isFormulaFromPhoebus = macros.isFromPhoebus();
            this._isFormulaWithoutPv = resultLevel1.length === 0;
        } else {
            // regular channel name: epics or local
            resultLevel1 = [...this.getChannelNamesLevel0()];
        }
        this._hasOwnPv = !!resultLevel1[0];
        // (2) rules channel name
        const rules = this.getRules();
        if (rules !== undefined) {
            // the .SEVR channel becomes its original channel name
            resultLevel1 = [...resultLevel1, ...rules.getRawChannelNames().filter(isPvName)];
        }
        // (3) a write target can need a monitor without being the widget's value, and its alarm is not the one of the widget
        this._hasOnlyAdditionalNames = resultLevel1.length === 0;
        resultLevel1.push(...additionalNames);

        this._channelNamesLevel1 = removeDuplicated ? [...new Set(resultLevel1)] : resultLevel1;

        // ------------ level 3 --------------
        for (let channelNameLevel1 of this.getChannelNamesLevel1()) {
            const channelNameLevel3 = BaseWidget.expandChannelName(channelNameLevel1, macros);
            this.getChannelNamesLevel3().push(channelNameLevel3);
        }
        // ------------ level 4 --------------
        for (let channelNameLevel3 of this.getChannelNamesLevel3()) {
            const channelNameLevel4 = stripIaDeclaration(channelNameLevel3);
            this.getChannelNamesLevel4().push(channelNameLevel4);
        }
    }

    static channelNameLevel0to4 = (channelNameLevel0: string, macros?: Macros) => {
        // 0 --> 3
        const channelNameLevel3 = BaseWidget.expandChannelName(channelNameLevel0, macros);
        // 3 --> 4
        return stripIaDeclaration(channelNameLevel3);
    }

    /** Only the main process scopes local channels to a window. */
    static expandChannelName(str: string, macros?: Macros) {
        return macros?.apply(str) ?? str;
    }

    getChannelNames(): string[] {
        if (g_widgets1.getRendererWindowStatus() === rendererWindowState.operating) {
            return this.getChannelNamesLevel4();
        } else {
            return this.getChannelNamesLevel0();
        }
    }

    /**
     * Get all macros that can be used for this widget, sorted by priorities.
     * 
     * There are 3 sources of macros:
     *  - widget's own macros, only a handful of widgets can set these macros:
     *    EmbeddedDisplay, Repeater, PvTable and SeqGraph
     *    If this widget is inside an EmbeddedDisplay or Repeater, its macros can be temporarily modified 
     *    These macros have the highest priority
     *  - externally provided macros when we open the TDL: 
     *    these macros could be provided by user or the ActionButton which opens this TDL
     *  - the macros defined in the TDL file, namely the Canvas macros
     *    they have the lowest priority
     */
    getAllMacros = () => {
        const canvas = g_widgets1.getWidget("Canvas");
        if (!(canvas instanceof Canvas)) {
            return new Macros([]);
        }
        // Higher priority macros appears first. The Canvas knows the order of the other two sources
        const macros = Macros.fromMacros(this.getMacros(), canvas.getAllMacros());
        // the file inside of an EmbeddedDisplay can be of another type than the one of the window
        return this.getEmbeddedDisplayWidgetKey() === "" ? macros : new Macros(macros.getArr(), this.getMacros().isFromPhoebus());
    }

    // ------------------------- first channel -------------------------

    _getChannelSeverity = () => {
        return this._getFirstChannelSeverity();
    }

    _getChannelUnit = () => {
        return this._getFirstChannelUnit();
    }

    _getChannelValue = (raw?: boolean): number | number[] | string | string[] | undefined => {
        return this._getFirstChannelValue(raw);
    }

    _getChannelPrecision = () => {
        return this._getFirstChannelPrecision();
    }

    _getChannelAccessRight = () => {
        return this._getFirstChannelAccessRight();
    }

    /**
     * Get the first channel's value, this channel may be a ca://, pva://, loc://, glb://, or a formula channel
     * 
     * If in editing mode, return the channel name
     * 
     * If the value is undefined, return the channel name with special sign indicating it is not available
     */
    _getFirstChannelValue = (raw: boolean = false): string | number | string[] | number[] | undefined => {
        const channelName = this.getChannelNames()[0];

        if (g_widgets1.isEditing()) {
            return channelName;
        }

        if (this._formula !== undefined) {
            // there is no channel if all its brackets contain numbers
            return this.evaluateFormula(this._formula) ?? textWithoutValue(this._isFormulaWithoutPv ? this.getChannelNamesLevel0()[0] : channelName);
        }

        // without a PV of its own the widget has no value, the first name is one of its rules
        if (channelName === undefined || this.getChannelNamesLevel0()[0] === undefined || this._isFormulaWithoutPv) {
            return undefined;
        }

        return g_widgets1.getChannelsManager().getWidgetValue(channelName, raw) ?? textWithoutValue(channelName);
    };

    /**
     * Whether the PV or the formula of this widget has a value now. The PVs of the rules do not count.
     *
     * @returns false in editing mode
     */
    protected _hasFirstChannelValue = (): boolean => {
        if (g_widgets1.isEditing()) {
            return false;
        }
        if (this._formula !== undefined) {
            return this.evaluateFormula(this._formula) !== undefined;
        }
        return this._hasOwnPv && g_widgets1.getChannelsManager().getWidgetValue(this.getChannelNames()[0], true) !== undefined;
    };

    /** The PVs of the formula, a number in brackets is not a PV. Undefined if this widget has no formula. */
    protected getFormulaPvNames = (): string[] | undefined => {
        return this._formula?.pvNames.filter(pvName => !isNumericText(pvName));
    };

    /**
     * Calculate the formula with the present values of its PVs.
     *
     * @returns undefined if there is no result, for example because a PV is not connected
     */
    private evaluateFormula = (formula: type_pv_expression) => {
        if (g_widgets1.isEditing()) {
            return undefined;
        }
        const channelsManager = g_widgets1.getChannelsManager();
        // the val0.SEVR is a real channel on renderer and main processes
        // but it is interpreted as val0, and the value is the dbrData["severity"]
        const values = formula.pvNames.map((pvName) => isNumericText(pvName) ? pvName : channelsManager.getWidgetValue(pvName, true));
        // a widget asks several times while it is drawn, for its color, its text and its unit
        const last = this._formulaResult;
        if (last !== undefined && values.every((value, index) => !Array.isArray(value) && Object.is(value, last.values[index]))) {
            return last.result;
        }
        const result = this.calculateFormula(formula, values);
        this._formulaResult = { values, result };
        return result;
    };

    /** The result of the formula for other values of its PVs than the present ones, undefined if there is none. */
    protected calculateFormulaWith = (getValue: (pvName: string) => unknown) => {
        const { _formula: formula } = this;
        return formula && this.calculateFormula(formula, formula.pvNames.map(pvName => isNumericText(pvName) ? pvName : getValue(pvName)));
    };

    private calculateFormula = (formula: type_pv_expression, values: unknown[]) => {
        // "max([wf], 7)" is the maximum of all elements here, but not in Phoebus
        if (this._isFormulaFromPhoebus && values.some((value) => Array.isArray(value) && value.length !== 1)) {
            return undefined;
        }
        try {
            const result = evaluatePvExpression(formula.parts, formula.pvNames, (_, index) => values[index]);
            // no widget can use the root of a negative number
            if (isComplexNumber(result)) return result.im === 0 ? result.re : NaN;
            // mathjs is not typed, the widgets can show any result
            return typeof result === "boolean" ? Number(result) : result as number | undefined;
        } catch (e) {
            return undefined;
        }
    };

    // this function is used in monitor widgets: TextUpdate, ProgressBar, Meter, Tank, Thermometer, LED, LEDMultiState, ByteMonitor
    /**
     * Most widgets has only one channel, invoke this function in these widgets' getChannelSeverity() method
     *
     * A formula has the highest severity of all its PVs, as in Phoebus and EDM. NOT_CONNECTED is the highest one: a
     * formula can have a result without one of its PVs, "[a] > 1 and [b] == 1" is false without b, but this must not
     * look like the state of the two PVs.
     */
    _getFirstChannelSeverity = (): ChannelSeverity => {
        const channelName = this.getChannelNames()[0];
        if (channelName === undefined || this._isFormulaWithoutPv || this._hasOnlyAdditionalNames) {
            return ChannelSeverity.NO_ALARM;
        }
        const formulaPvNames = this.getFormulaPvNames() ?? [];
        const pvNames = formulaPvNames.length > 0 ? formulaPvNames : [channelName];
        const channelsManager = g_widgets1.getChannelsManager();
        return Math.max(...pvNames.map(pvName => channelsManager.getWidgetSeverity(pvName)));
    };

    _getFirstChannelUnit = (): string => {
        if (g_widgets1.getRendererWindowStatus() !== rendererWindowState.operating) {
            return "";
        }
        const channelName = this.getChannelNames()[0];
        const unit = channelName === undefined || this._isFormulaWithoutPv ? undefined : g_widgets1.getChannelsManager().getUnit(channelName);
        // the name of the PV, which is shown instead of a missing value, has no unit
        return unit && this._hasFirstChannelValue() ? unit : "";
    };

    /**
     * What the operator may do with the PV of this widget. Without a PV of its own this is nothing, whatever the
     * PVs of the rules allow. The result of a formula can only be read, as in Phoebus and EDM. The same is true for
     * some elements of a waveform, and for a control that is disabled.
     */
    _getFirstChannelAccessRight = (): Channel_ACCESS_RIGHTS => {
        if (g_widgets1.getRendererWindowStatus() !== rendererWindowState.operating) {
            return Channel_ACCESS_RIGHTS.NOT_AVAILABLE;
        }
        if (!this._hasOwnPv) {
            return Channel_ACCESS_RIGHTS.NOT_AVAILABLE;
        }
        const channelName = this.getChannelNames()[0];
        const accessRight = g_widgets1.getChannelsManager().getAccessRight(channelName) ?? Channel_ACCESS_RIGHTS.NOT_AVAILABLE;
        const isReadOnly = this._formula !== undefined || this._isPartOfArray || this.isDisabled();
        return isReadOnly ? Math.min(accessRight, Channel_ACCESS_RIGHTS.READ_ONLY) : accessRight;
    };

    /**
     * Actually the scale, not precision. Undefined if the PV does not tell it.
     */
    _getFirstChannelPrecision = (): number | undefined => {
        if (g_widgets1.getRendererWindowStatus() !== rendererWindowState.operating) {
            return undefined;
        }
        if (this.getChannelNames().length === 0 || this._isFormulaWithoutPv) {
            return undefined;
        }
        const channelName = this.getChannelNames()[0];
        return g_widgets1.getChannelsManager().getPrecision(channelName);
    };

    /**
     * calculate the first PV's limits for display
     * 
     * the widget must have minPvValue, maxPvValue and usePvLimits fields
     * 
     * default return value is [0, 100]
     */
    calcPvLimits = (): [number, number] => {
        const allText = this.getAllText();

        let minPvValue = allText["minPvValue"];
        let maxPvValue = allText["maxPvValue"];
        const usePvLimits = allText["usePvLimits"];

        if (typeof minPvValue !== "number" || typeof maxPvValue !== "number" || typeof usePvLimits !== "boolean") {
            return [0, 100];
        }

        if (usePvLimits && !g_widgets1.isEditing() && !this._isFormulaWithoutPv) {
            const channel = g_widgets1.getChannelsManager().findChannel(this.getChannelNames()[0]);
            const ranges = [[channel?.getLowerDisplayLimit(), channel?.getUpperDisplayLimit()]];
            if (isPhoebusWidget(this)) {
                // the control limits come first in Phoebus
                ranges.unshift([channel?.getLowerCtrlLimit(), channel?.getUpperCtrlLimit()]);
            }
            for (const [low, high] of channel?.isConnected() ? ranges : []) {
                if (low !== undefined && high !== undefined && high > low) {
                    return [low, high];
                }
            }
        }
        return [minPvValue, maxPvValue];
    };

    // ------------------- write to the first channel -------------------

    /**
     * Put the value of the PV that belongs to this widget. Nothing is written if the widget has none, or if it shows
     * the result of a formula.
     *
     * @param calcValue Calculates the value again when it is written. After a confirmation the PV can have another
     *                  value than at the time of the click, this matters if the widget changes only a part of it.
     * @param change What the user is asked to confirm, if this is not a change to the value, for example "set bit 0 of X to 1".
     * @param bitChange The value differs from the present one only in this bit.
     */
    putChannelValue = (
        channelName: string,
        value: string | number | string[] | number[] | undefined,
        calcValue: () => string | number | string[] | number[] | undefined = () => value,
        change?: string,
        bitChange?: type_bitChange,
    ) => {
        if (g_widgets1.isEditing() || value === undefined || typeof channelName !== "string") {
            return;
        }
        if (!this._hasOwnPv || this._formula !== undefined || this._isPartOfArray || this.isDisabled()) {
            return;
        }
        // An input box that was entered while the PV was away keeps this text when the PV comes back. A PV with a text
        // would take it.
        if (value === textWithoutValue(channelName)) {
            return;
        }

        const channels = g_widgets1.getChannelsManager();
        if (!channels.findChannel(channelName)) {
            return;
        }

        const problem = this.findInputProblem(channelName, value);
        if (problem !== undefined) {
            this.showWriteProblem(channelName, problem);
            return;
        }

        const ipcManager = g_widgets1.getRoot().getDisplayWindowClient().getIpcManager();
        const stateName = this.findStateName(channelName, value);
        const shownValue = typeof value === "number" ? stateName ?? value : value;
        const question = `You are about to ${change ?? `change ${channelName} to ${shownValue}`}`;
        confirmAction(ipcManager, this.getAllText(), question, () => {
            if (g_widgets1.getBaseWidget(this.getWidgetKey()) !== this) {
                // for example an Embedded Display shows another file now
                this.showWriteProblem(channelName, "the control is not on the display any more");
                return;
            }
            if (this.isDisabled()) {
                this.showWriteProblem(channelName, "the control is disabled now");
                return;
            }
            try {
                const newValue = calcValue();
                if (newValue === undefined) {
                    return;
                }
                // the server can come back with other states before the user answers
                let newProblem = typeof newValue === "string" ? this.findInputProblem(channelName, newValue) : undefined;
                const newStateName = this.findStateName(channelName, newValue);
                if (newProblem === undefined && newStateName !== stateName && channels.findChannel(channelName)?.isConnected()) {
                    newProblem = `this would now set it to ${newStateName ?? newValue} instead of ${stateName ?? value}`;
                }
                if (newProblem !== undefined) {
                    this.showWriteProblem(channelName, newProblem);
                } else if (typeof newValue === "string" && this.getAllText()["format"] === "string") {
                    void this.putText(channelName, newValue);
                } else {
                    this.putInput(channelName, newValue, { ...this.getInputOptions(), bitChange });
                }
            } catch (e) {
                Log.error(e);
            }
        });
    }

    /** Whether the user can operate this control, taking its settings and rules into account. */
    isDisabled(): boolean {
        return this.getAllText()["disabled"] === true && !g_widgets1.isEditing();
    }

    /** A text for a widget that shows hexadecimal or binary numbers is such a number, too. */
    protected getInputOptions = (): type_inputOptions | undefined => {
        const { format } = this.getAllText();
        return format === "hexadecimal" ? { numberBase: 16 } : format === "binary" ? { numberBase: 2 } : undefined;
    }

    /** Why a value does not fit the PV, so that the user is not asked to confirm it. Undefined if it fits. */
    private findInputProblem = (channelName: string, value: string | number | string[] | number[]): string | undefined => {
        const channels = g_widgets1.getChannelsManager();
        if (typeof value !== "string" || this.getAllText()["format"] !== "string") {
            return channels.findInputProblem(channelName, value, this.getInputOptions());
        }
        // the size of an array of characters is checked by putText(), it may have to be read first
        const channel = channels.findChannel(channelName);
        if (channel && findCharacterArray(channel)) {
            return undefined;
        }
        // another array is shown as one text, too, but it cannot get its elements back from it
        return channels.findArrayProblem(channelName, value) ?? channels.findInputProblem(channelName, value);
    }

    /** The name of the state that a number or a text selects, undefined if the PV has no name for it. */
    private findStateName = (channelName: string, value: string | number | string[] | number[]): string | undefined => {
        const channels = g_widgets1.getChannelsManager();
        const stateNames = channels.getEnumChoices(channelName) ?? [];
        if (stateNames.length === 0 || Array.isArray(value)) {
            return undefined;
        }
        try {
            const index = typeof value === "number" ? value : channels.findChannel(channelName)?.parseInput(value, this.getInputOptions());
            return stateNames[index as number] || undefined;
        } catch {
            return undefined;
        }
    }

    /** Tell the user why nothing was written. */
    showWriteProblem = (channelName: string, problem: string) => {
        this.handleWriteProblem();
        g_widgets1.getRoot().getDisplayWindowClient().getIpcManager().handleDialogShowMessageBox({
            info: {
                messageType: "error",
                humanReadableMessages: [`Failed to change ${channelName}: ${problem}.`],
                rawMessages: [],
            },
        });
    }

    /** Write a value. If it does not fit the PV or does not reach it, the user is told. */
    putInput = (channelName: string, value: string | number | string[] | number[], options?: type_inputOptions) => {
        void this.reportWrite(channelName, g_widgets1.getChannelsManager().write(channelName, value, options));
    }

    /** Tell the user if a write fails. Several writes of a drag or a held arrow can be on their way then, this is one message. */
    protected reportWrite = async (channelName: string, write: Promise<string | undefined>) => {
        const startTime = performance.now();
        const problem = await write;
        // the display can be replaced or edited in the meantime
        if (problem === undefined || g_widgets1.isEditing() || g_widgets1.getBaseWidget(this.getWidgetKey()) !== this) {
            return;
        }
        if (startTime > (this._writeProblemTimes.get(channelName) ?? -1)) {
            this._writeProblemTimes.set(channelName, performance.now());
            this.showWriteProblem(channelName, problem);
        }
    }

    /**
     * The unit that the widget shows behind a text is not a part of the text. It stays behind a number, where the parser
     * checks that it is still the unit of the PV.
     */
    removeShownUnit = (text: string): string => {
        const { showUnit, format } = this.getAllText();
        const isNumber = format !== "string" && typeof [this._getChannelValue()].flat()[0] === "number";
        const unit = showUnit && !isNumber ? this._getChannelUnit() : "";
        return unit !== "" && text.endsWith(` ${unit}`) ? text.slice(0, -unit.length - 1) : text;
    }

    /**
     * Write a text to a PV that shows its value as text. This can be an array of characters. If the text does not
     * fit in there, nothing is written and the user is told.
     */
    putText = (channelName: string, text: string) => {
        return this.reportWrite(channelName, g_widgets1.getChannelsManager().putText(channelName, text));
    }

    // ----------------------- texts and numbers -----------------------

    /**
     * How formatNumber() shows the numbers of this widget: the format, the number of digits and the size of a
     * signed integer.
     */
    private getNumberFormat = (): [string, number | undefined, number | undefined] => {
        const { format, scale } = this.getAllText();
        if (format === "hexadecimal") {
            const channel = g_widgets1.getChannelsManager().findChannel(this.getChannelNames()[0]);
            // TextUpdate uses an explicit Scale for zero padding. A PV's decimal precision is unrelated.
            const digits = this._type === "TextUpdate" && scale > 0 ? scale : undefined;
            return [format, digits, channel && signedIntegerSize(channel)];
        }
        // text["scale"] is ignored if its value < 0. As in Phoebus, a binary number has at least this many digits.
        return [format, scale >= 0 ? scale : this._getChannelPrecision(), undefined];
    }

    /**
     * Parse one scalar value to the desired format
     * 
     * For "number" type scalar data, format it to the desired format, e.g. decimal, exponential ...
     * 
     * For all other type scalar data, simply stringify it
     * 
     * If the value is undefined, return empty
     */
    formatScalarValue = (scalarValue: number | string | boolean | undefined): string => {
        if (typeof scalarValue === "number") {
            return formatNumber(scalarValue, ...this.getNumberFormat());
        }
        return `${scalarValue ?? ""}`;
    }

    formatArrayValue = (arrayValue: number[] | string[] | boolean[]): string => {
        const [format, digits, integerSize] = this.getNumberFormat();
        if (format === "string") {
            // a number array is a character array
            // characters that cannot be displayed are left out, Linux shows rectangles for them
            return typeof arrayValue[0] === "number"
                ? decodeText(arrayValue as number[]).replace(/[\p{Cc}\ufffd]/gu, "")
                : arrayValue.join("");
        }
        const result: string[] = [];
        for (const element of arrayValue) {
            result.push(typeof element === "number" ? formatNumber(element, format, digits, integerSize) : `${element}`);
        }
        return result.join(", ");
    }

    /**
     * Get the formatted channel value (in string format)
     */
    getFormattedChannelValue = (withUnit: boolean = false) => {
        const value = this._getChannelValue();

        let unit = "";
        if (withUnit) {
            const unitRaw = this._getChannelUnit();
            unit = unitRaw === "" ? "" : ` ${unitRaw}`;
        }

        if (Array.isArray(value)) {
            return `${this.formatArrayValue(value)}${unit}`;
        } else {
            return `${this.formatScalarValue(value)}${unit}`;
        }
    }

    /**
     * expand the macros `$(XXX)` in a string
     *
     * if the text starts with `latex://` then, try to parse it as a latex formula
     * and return a <div /> enclosing the latex formula
     */
    expandText = (rawText: string) => {
        let expandedText: string;
        try {
            expandedText = BaseWidget.expandChannelName(rawText, this.getAllMacros());
        } catch (e) {
            Log.error(e);
            return "";
        }
        // latex
        if (`${expandedText}`.startsWith("latex://")) {
            try {
                const htmlContents = lazyKatex().renderToString(expandedText.replace("latex://", ""), {
                    throwOnError: false,
                });
                return <div dangerouslySetInnerHTML={{ __html: htmlContents }}></div>;
            } catch (e) {
                Log.error(e);
                return expandedText;
            }
        } else {
            try {
                // new line feed
                // user types "\n", it is saved as "\\n" in tdl file, in here we convert it back to "\n"
                const textArray = expandedText.replaceAll("\\n", "\n").split("\n");
                if (textArray.length <= 1) {
                    return expandedText;
                } else {
                    return (
                        <>
                            {textArray.map((text: string, index: number) => {
                                return <React.Fragment key={index}>
                                    {index === 0 ? null : <br />}
                                    {text}
                                </React.Fragment>
                            })}
                        </>
                    )
                }
            } catch (e) {
                Log.error(e);
                return ""
            }
        }
    };

    // ----------------- bit/binary and discrete states -----------------

    getItemNames(): string[] {
        return [];
    }

    getItemColors(): string[] {
        return [];
    }

    getItemValues(): (number | string)[] {
        return [];
    }

    /**
     * Find the index that corresponds to the current channel value within a list of item values
     * 
     * The widget must contain a "bit" field
     * 
     * Supports two modes based on the "bit" property:
     * - If bit < 0: compares the entire channel value against the item values list
     * - If bit >= 0: extracts a specific bit from the channel value and compares it
     * 
     * @param itemValues - array of values to search for the channel value
     * @returns the index of the matching value, or undefined if no match is found
     */
    calcItemIndex = (): number | undefined => {
        const itemValues = this.calcItemValues();

        // if bit < 0, use whole number
        // if bit >= 0, use this bit
        const bit = this.getAllText()["bit"];
        if (typeof bit !== "number") {
            return undefined;
        }
        if (isTwoStateWidget(this)) {
            // the state must be the one that a click writes
            return findTwoStateItem(this, findOwnedBit(bit, itemValues), itemValues, this._getChannelValue(true));
        }

        // raw value first, then the value as it is displayed, e.g. the text of an enum PV
        for (const raw of [true, false]) {
            let value: unknown = this._getChannelValue(raw);
            if (bit >= 0) {
                value = typeof value === "number" ? getBit(value, bit) : undefined;
            } else {
                value = calcStateValue(this, value, itemValues);
            }
            // a PV with a text gets the number of an item as text, see findTwoStateItem()
            const isText = raw && typeof value === "string";
            const index = itemValues.findIndex((itemValue) => itemValue === value || (isText && `${itemValue}` === value));
            if (index >= 0) {
                return index;
            }
        }
        return undefined;
    };

    /**
     * provided an array of values
     * 
     * if we use the channel items, try to find the values defined by the PV,
     * otherwise return the provided values
     *
     * Only these values decide which item the PV has and what a click writes. The name of an item is merely its label on
     * the screen, it is never compared with the PV or its states.
     */
    calcItemValues = (): (number | string)[] => {
        const count = this.channelItemCount();
        if (count > 0) return Array.from({ length: count }, (_, i) => i);
        const itemValues = this.getItemValues();
        return g_widgets1.isEditing() ? itemValues : itemValues.map((itemValue) => expandItemValue(this, itemValue));
    };

    private channelItemCount() {
        if (!this.getAllText()["useChannelItems"] || g_widgets1.isEditing()) return 0;
        const count = g_widgets1.getChannelsManager().getNumerOfStringsUsed(this.getChannelNames()[0]) ?? 0;
        // as in Phoebus, the names of three or more states do not tell what on and off mean
        return isPhoebusOnOffWidget(this) && count !== 2 ? 0 : count;
    }

    /**
     * provided an array of strings
     * 
     * if we use the channel item, try to find the strings provided by the PV,
     * otherwise return the provided strings
     */
    calcItemTexts = (): string[] => {
        const count = this.channelItemCount();
        if (!count) return g_widgets1.isEditing() ? this.getItemNames() : this.getItemNames().map((name) => expandCaption(this, name));
        return g_widgets1.getChannelsManager().getEnumChoices(this.getChannelNames()[0])?.slice(0, count) ?? this.getItemNames();
    };

    /**
     * find the color that corresponds to the channel value
     */
    calcItemColor = (): string => {
        const allText = this.getAllText();
        const fallbackColor = allText["fallbackColor"];
        const index = this.calcItemIndex();
        const itemColors = this.getItemColors();
        const ruleColor = this.calcRuleItemColor(index);

        if (ruleColor) {
            return ruleColor;
        }
        if (index !== undefined) {
            const color = itemColors[index];
            if (GlobalMethods.isValidRgbaColor(color)) {
                return color;
            }
        }
        return fallbackColor;
    };

    /**
     * find the text that corresponds to the channel value
     * 
     * the text may be defined by user or from the channel
     */
    calcItemText = (): string => {
        const allText = this.getAllText();
        const fallbackText = allText["fallbackText"];
        const itemTexts = this.calcItemTexts();
        const useChannelItems = allText["useChannelItems"];

        if (g_widgets1.isEditing()) {
            if (useChannelItems) {
                return "";
            } else {
                return itemTexts.join("|");
            }
        }

        const index = this.calcItemIndex();

        if (index !== undefined) {
            // the texts of the PV belong to its whole value, not to one bit of a larger value
            const isPvText = this.channelItemCount() > 0 && this._getChannelValue(true) === index;
            const itemText = (isPvText ? itemTexts : this.getItemNames())[index];
            if (typeof itemText === "string") {
                return isPvText ? itemText : expandCaption(this, itemText);
            }
        }
        return expandCaption(this, fallbackText);
    };

    /**
     * The color that a rule gives to one of the first two items, undefined if there is no such rule
     */
    protected calcRuleItemColor = (itemIndex: number | undefined): string | undefined => {
        const { item0Color, item1Color } = this.getRulesText();
        return itemIndex === 0 ? item0Color : itemIndex === 1 ? item1Color : undefined;
    };

    /**
     * The label that a rule gives to a state of a widget with the two states off and on, undefined if there is no such rule
     */
    protected calcRuleItemText = (itemIndex: number | undefined): string | undefined => {
        const { ruleText, offText, onText } = this.getRulesText();
        const text = (itemIndex === 0 ? offText : itemIndex === 1 ? onText : undefined) ?? ruleText;
        return text === undefined ? undefined : expandCaption(this, text);
    };

    /**
     * The text that the rule "Label" gives to a Check Box or a Slide Button, undefined if there is no such rule
     */
    protected calcRuleLabel = (): string | undefined => {
        const { text } = this.getRulesText();
        return text === undefined ? undefined : expandCaption(this, text);
    };

    // ---------------------------- elements ----------------------------

    // element = <> body (area + resizer) + sidebar </>
    abstract _ElementRaw: () => React.JSX.Element;
    abstract _Element: React.MemoExoticComponent<() => React.JSX.Element>;

    getElement = () => {
        return <this._Element key={this.getWidgetKey()}></this._Element>;
    };

    // resizers are available for all widgets
    // 8 resizers, consumes a lot of resources when rendering
    _ElementResizerRaw = (): React.JSX.Element => {
        const style = this.getStyle();
        // for borderType === "inside", they do not have style["borderWidth"] property
        const angle = GlobalMethods.parseCSSAngle(style["transform"]);
        const styles = calcResizerStyles(style["width"], style["height"], style["borderWidth"] ?? 0, angle);
        return (
            <>
                {resizerNames.map((name) => {
                    return (
                        <div
                            key={name}
                            style={styles[name]}
                            onMouseDown={(event) => this._handleMouseDownOnResizer(event, name)}
                            onDoubleClick={this._handleMouseDoubleClickOnResizer}
                            onContextMenu={(event) => event.preventDefault()}
                        ></div>
                    );
                })}
            </>
        );
    };
    _ElementResizer = React.memo(this._ElementResizerRaw, () => this._useMemoedElement());

    _useMemoedElement(): boolean {
        if (g_widgets1.getForceUpdateWidgets().has(this.getWidgetKey()) === true || this.widgetBeingRendered === true) {
            return false;
        } else {
            return true;
        }
    }

    showResizers = (): boolean => {
        return this.isSelected();
    };

    // --------------------- styles of the elements ---------------------

    /**
     * Update this._allText and this._allStyle based on new rules
     */
    updateAllStyleAndText = () => {
        if (typesWithoutValue.has(this._type)) {
            this._drawnSeverity = this._getChannelSeverity();
        }
        const wasDisabled = this.isDisabled();
        this.setRulesStyle({});
        this.setRulesText({});
        const rulesValues = this.getRules()?.getValues();
        if (rulesValues !== undefined) {
            this.setRulesStyle(rulesValues["style"]);
            this.setRulesText(rulesValues["text"]);
        }
        this.setAllStyle({ ...this.getStyle(), ...this.getRulesStyle() });
        this.setAllText({ ...this.getText(), ...this.getRulesText() });
        if (this.isDisabled() !== wasDisabled) {
            this._updateCursor?.();
        }
    }

    /**
     * Whether the new data of its PVs change what this widget shows.
     *
     * A display can have thousands of shapes, labels and buttons with rules for PVs that change all the time. Most of
     * the time the results of the rules stay the same, then these widgets are not drawn again.
     */
    isChangedByNewData(): boolean {
        if (!typesWithoutValue.has(this._type)) {
            return true;
        }
        const { style, text } = this.getRules()?.getValues() ?? { style: {}, text: {} };
        return this._getChannelSeverity() !== this._drawnSeverity
            || !hasSameFields(style, this.getRulesStyle())
            || !hasSameFields(text, this.getRulesText());
    }

    getElementBodyRawStyle = () => {
        const allStyle = this.getAllStyle();
        const isInvisible = this.isInvisible();
        const result: Record<string, any> = {
            ...allStyle,

            left: allStyle["left"] - allStyle["borderWidth"],
            top: allStyle["top"] - allStyle["borderWidth"],
            // a disabled control is as pale as in Phoebus
            opacity: isInvisible ? 0 : this.isDisabled() ? 0.4 : 1,
            // neither the mouse nor the keyboard finds an invisible widget, what is behind it gets the click
            visibility: isInvisible && !this.reactsWhileInvisible() ? "hidden" : undefined,
            // if it is a readback-type widget, we skip the mouse left-button-down event in operating mode, 
            // the "read" type widget is transparent to any mouse button
            // the right/mid-button-down event is handled for the whole window in DisplayWindowEvent
            pointerEvents: this.getReadWriteType() === "read" && !g_widgets1.isEditing() ? "none" : "auto",
        };
        return result;
    };

    /**
     * The style of a widget that looks like a push button, such as BooleanButton and ActionButton
     */
    get3dButtonStyle = (buttonPressed: boolean, backgroundColor?: string) => {
        return calc3dButtonStyle(this.getAllStyle(), this.getAllText()["appearance"], buttonPressed, backgroundColor);
    }

    _getElementAreaRawOutlineStyle = (
        severity?: ChannelSeverity,
        // Without a PV of its own the widget's first monitor may belong to a rule.
        channelName = this._hasOwnPv ? this.getChannelNames()[0] : undefined,
    ): string => {
        if (g_widgets1.isEditing() || !channelName?.trim()) {
            return AlarmOutlineStyle[ChannelSeverity.NO_ALARM];
        }

        severity ??= this._getChannelSeverity();
        // if this channel is not connected, always show alarm border
        if (severity === ChannelSeverity.NOT_CONNECTED) {
            return AlarmOutlineStyle[ChannelSeverity.NOT_CONNECTED];
        }

        if (this.getAllText().alarmBorder === true) {
            // alarmLevel may not be defined in some widgets
            let alarmLevelStr = this.getText()["alarmLevel"];
            if (alarmLevelStr === undefined) {
                alarmLevelStr = "MINOR";
            }
            const alarmLevel = ChannelSeverity[alarmLevelStr as keyof typeof ChannelSeverity];
            if (severity >= alarmLevel) {
                return AlarmOutlineStyle[severity];
            }
        }
        return AlarmOutlineStyle[ChannelSeverity.NO_ALARM];
    };

    /** The outline of a plot. It shows if one of these channels is not connected, but no alarms. */
    _getDisconnectOutlineStyle(channelNames: string[]): string {
        const channelsManager = g_widgets1.getChannelsManager();
        const isDisconnected = channelNames.some(name => name?.trim()
            && (channelsManager.getWidgetSeverity(name) === ChannelSeverity.NOT_CONNECTED || channelsManager.isWaitingForSample(name)));
        return AlarmOutlineStyle[isDisconnected ? ChannelSeverity.NOT_CONNECTED : ChannelSeverity.NO_ALARM];
    }

    /**
     * Color of one part of the widget, e.g. its text or its dial. It is the alarm color if this part shows alarms
     * and the severity reaches the alarm level of the widget.
     *
     * @param showAlarm if this part shows alarms
     * @param color the color without an alarm
     */
    calcAlarmColor = (showAlarm: boolean | undefined, color: string): string => {
        if (showAlarm === true && !g_widgets1.isEditing()) {
            const severity = this._getChannelSeverity();
            const alarmLevelStr = this.getText()["alarmLevel"];
            const alarmLevel = ChannelSeverity[alarmLevelStr as keyof typeof ChannelSeverity];
            if (severity >= alarmLevel) {
                return AlarmColor[severity];
            }
        }
        return color;
    }

    /**
     * The style without the changes made by rules in editing mode, with these changes in operating mode
     */
    private getShownStyle = () => {
        return g_widgets1.isEditing() ? this.getStyle() : this.getAllStyle();
    }

    private getShownText = () => {
        return g_widgets1.isEditing() ? this.getText() : this.getAllText();
    }

    _getElementAreaRawBackgroundStyle = (): string => {
        return this.calcAlarmColor(this.getAllText().alarmBackground, this.getShownStyle()["backgroundColor"]);
    };

    /** In front of the alarm color the text keeps its own color, in the same one nobody could read it. */
    _getElementAreaRawTextStyle = (): string => {
        const showAlarm = this.getText().alarmText === true && this.getAllText().alarmBackground !== true;
        return this.calcAlarmColor(showAlarm, this.getShownStyle()["color"]);
    }

    _getElementAreaRawShapeStyle = (): string => {
        return this.calcAlarmColor(this.getText().alarmShape, this.getShownText()["lineColor"]);
    }

    _getElementAreaRawFillStyle = (): string => {
        return this.calcAlarmColor(this.getText().alarmFill, this.getShownText()["fillColor"]);
    }

    _getElementAreaRawPointerStyle = (): string => {
        return this.calcAlarmColor(this.getText().alarmPointer, this.getShownText()["pointerColor"]);
    }

    _getElementAreaRawDialStyle = (): string => {
        return this.calcAlarmColor(this.getText().alarmDial, this.getShownText()["dialColor"]);
    }

    _getElementAreaRawContainerStyle = (): string => {
        return this.calcAlarmColor(this.getText().alarmContainer, this.getShownText()["containerColor"]);
    }

    // ---------------------------- sidebar ----------------------------

    abstract createSidebar: () => void;

    /**
     * The sidebar has many controls, so it is created when it is needed for the first time in editing mode.
     */
    getSidebar = (): BaseWidgetSidebar | undefined => {
        if (this._sidebar === undefined && g_widgets1.isEditing()) {
            this.createSidebar();
        }
        return this._sidebar;
    };

    showSidebar = (): boolean => {
        return g_widgets1.isEditing()
            && g_widgets1.getWidgetsSidebar().getSidebarWidgetKey() === this.getWidgetKey()
            && this.getSidebar() !== undefined;
    };

    // defined in sidebar, invoked in main widget (actually somewhere else)
    // use a function call to obtain this._sidebar.updateFromWidget as the useState hook may change in the sidebar
    getUpdateFromWidget = () => {
        return this.getSidebar()?.updateFromWidget;
    };

    // optional hook for widgets that support file selection (e.g. ActionButton, Media, Symbol)
    handleSelectAFile?: (options: Record<string, any>, fileName: string) => void;

    // ---------------------- getters and setters ----------------------

    getType = (): string => {
        return this._type;
    };

    getWidgetKey = (): string => {
        return this._widgetKey;
    };

    getStyle = () => {
        return this._style;
    };

    setStyle = (newStyle: Record<string, any>) => {
        this._style = newStyle;
    };

    getText = () => {
        return this._text;
    };

    setText = (newText: Record<string, any>) => {
        this._text = newText;
    };

    /**
     * Combining original style and the rules style, for read-only purpose. Do not modify it. <br>
     *
     * Rules style, this._rulesStyle, is updated everytime the widget is re-rendered.
     *
     */
    getAllStyle = () => {
        return this._allStyle;
    };

    setAllStyle = (newAllStyle: Record<string, any>) => {
        this._allStyle = newAllStyle;
    }

    /**
     * Combining original text and the rules text, for read-only purpose. Do not modify it. <br>
     *
     * Rules text, this._rulesText, is updated everytime the widget is re-rendered.
     *
     */
    getAllText() {
        return this._allText;
    }

    setAllText = (newAllText: Record<string, any>) => {
        this._allText = newAllText;
    }

    getRulesStyle = () => {
        return this._rulesStyle;
    };

    setRulesStyle = (newStyle: Record<string, any>) => {
        this._rulesStyle = newStyle;
    };

    getRulesText = () => {
        return this._rulesText;
    };

    setRulesText = (newText: Record<string, any>) => {
        this._rulesText = newText;
    };

    getRules = (): BaseWidgetRules | undefined => {
        return this._rules;
    };

    getRulesTdl = (): type_rules_tdl => {
        const rules = this.getRules();
        if (rules !== undefined) {
            return rules.getRulesTdl();
        } else {
            return [];
        }
    };

    getChannelNamesLevel0 = () => {
        return this._channelNamesLevel0;
    }

    setChannelNamesLevel0 = (newNames: string[]) => {
        this._channelNamesLevel0 = newNames;
    }

    getChannelNamesLevel1 = () => {
        return this._channelNamesLevel1;
    }
    getChannelNamesLevel3 = () => {
        return this._channelNamesLevel3;
    }
    getChannelNamesLevel4 = () => {
        return this._channelNamesLevel4;
    }

    /**
     * get widget-specific macros. For now, it is only servicing widgets inside EmbeddedDisplay TDL file
     * 
     * If this widget is not inside any EmbeddedDisplay, then the _macros should be empty
     * 
     * If this widget is inside an EmbeddedDisplay, its _macros contains
     *  - the EmbeddedDisplay widget's item macros
     *  - the Canvas macros defined in the EmbeddedDisplay widget's TDL file
     * 
     * If this widget is an EmbeddedDisplay widget, its _macros is passed 
     * down to all the widgets in its TDL file. This work is done by the "read-embedded-display-tdl"
     * request and the "read-embedded-display-tdl-reply" event.
     */
    getMacros = () => {
        return this._macros;
    }

    setMacros = (newMacros: Macros) => {
        this._macros = newMacros;
    }

    getEmbeddedDisplayWidgetKey = () => {
        return this._embeddedDisplayWidgetKey;
    }

    setEmbeddedDisplayWidgetKey = (newKey: string) => {
        this._embeddedDisplayWidgetKey = newKey;
    }

    getReadWriteType = () => {
        return this._readWriteType;
    };
    setReadWriteType = (newType: "read" | "write") => {
        this._readWriteType = newType;
    };

    getNumSelectedWidgetsOnMouseDown() {
        return this._numSelectedWidgetsOnMouseDown;
    }

    setNumSelectedWidgetsOnMouseDown(numSelectedWidgetsOnMouseDown: number) {
        this._numSelectedWidgetsOnMouseDown = numSelectedWidgetsOnMouseDown;
    }
}
