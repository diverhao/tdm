import websocket
import rel
import json
import uuid
import os
import sys
import io
import base64


class WsPvClient:

    # seconds
    RECONNECT_DELAY = 5

    def __init__(self):
        try:
            self.port = int(sys.argv[1])
            self.displayWindowId = sys.argv[2]
        except (IndexError, ValueError):
            print("The arguments must be the port of the TDM PV server and the ID of the display window",
                  file=sys.stderr)
            raise
        # TDM, which has started this script
        self.parentPid = os.getppid()
        # messages that wait for the connection
        self.dataTmp = []
        self.dataTmpMax = 10000
        self.getChannels = {}
        self.monitorChannels = {}
        self.connected = False
        self.hasBeenConnected = False
        websocket.enableTrace(False)
        self.ws = self.createWebSocket()

    def createWebSocket(self):
        # the arguments of on_close depend on the version of the library
        return websocket.WebSocketApp(
            "ws://127.0.0.1:" + str(self.port),
            on_message=lambda ws, msg: self.on_message(ws, msg),
            on_error=lambda ws, msg: self.on_error(ws, msg),
            on_close=lambda ws, *args: self.on_close(ws, *args),
            on_open=lambda ws: self.on_open(ws))

    def on_message(self, ws, messageRaw):
        message = json.loads(messageRaw)

        if "command" in message.keys():
            command = message["command"]
            # -------------- GET ------------------
            if command == "GET":
                request = self.takeRequest(message)
                if request is not None and request["callback"] != "":
                    message["channelName"] = self.stripChannelName(message["channelName"])
                    request["callback"](message)
            # -------------- MONITOR ------------------
            elif command == "MONITOR":
                if "dbrDataObj" not in message.keys():
                    self.log("error", "No data from MONITOR")
                    return
                dbrDataObj = message["dbrDataObj"]
                for channelNameRaw in dbrDataObj.keys():
                    channelName = self.stripChannelName(channelNameRaw)
                    if channelName in self.monitorChannels.keys():
                        monitor = self.monitorChannels[channelName]
                        monitor["hasData"] = True
                        callback = monitor["callback"]
                        if callback != "":
                            data = dbrDataObj[channelNameRaw]
                            data["channelName"] = channelName
                            callback(data)

    # The read that this GET message belongs to. It is not waited for any more.
    def takeRequest(self, message):
        channelName = self.stripChannelName(message["channelName"])
        pending = self.getChannels.get(channelName, {})
        request = pending.pop(message.get("id"), None)
        if request is not None and not pending:
            del self.getChannels[channelName]
        return request

    # also called for an error in a callback function of the script, then the connection is still there
    def on_error(self, ws, error):
        self.log("error", str(error))

    # also called when a connection cannot be established
    def on_close(self, ws, close_status_code=None, close_msg=None):
        self.connected = False
        self.log("info", "### closed ###")
        rel.timeout(self.RECONNECT_DELAY, self.reconnect)

    def on_open(self, ws):
        self.connected = True
        self.log("info", "Opened connection")
        pending = self.dataTmp
        self.dataTmp = []
        if self.hasBeenConnected:
            # TDM has forgotten the requests of the previous connection. All of them are in the two dictionaries.
            logs = [data for data in pending if data["command"] == "LOG"]
            gets = [request["data"] for requests in self.getChannels.values() for request in requests.values()]
            monitors = [self.monitorRequest(channelName) for channelName in self.monitorChannels]
            pending = logs + gets + monitors
        self.hasBeenConnected = True
        for data in pending:
            self.sendData(data)

    # A value has the field "incomplete": True if some values before it are missing, because the script, TDM or the
    # network was too slow.
    def monitor(self, channelName, callback=""):
        if channelName in self.monitorChannels.keys():
            self.log("error", "There is already a monitor for " + channelName)
            return
        # register callback function for this channel
        monitor = {"callback": callback, "hasData": False}
        self.monitorChannels[channelName] = monitor

        def handleFirstValue(message):
            # when the monitor was faster, this value is an older one, or there is none
            if callback != "" and not monitor["hasData"]:
                callback(message)

        # get a value and invoke callback first
        self.get(channelName, 1, handleFirstValue)
        self.sendData(self.monitorRequest(channelName))

    def monitorRequest(self, channelName):
        return {
            "channelName": self.parseChannelName(channelName),
            "command": "MONITOR",
            "displayWindowId": self.displayWindowId,
        }

    # type = "fatal" | "error" | "warn" | "info" | "debug" | "trace"
    # args = string
    def log(self, type, args):
        # the first message after the connection is a log message, it tells TDM the display window of this script
        data = {
            "command": "LOG",
            "type": type,
            "args": args,
            "displayWindowId": self.displayWindowId,
        }
        self.sendData(data)

    def get(self, channelName, timeout=1, callback=""):
        id = str(uuid.uuid4())
        if channelName not in self.getChannels.keys():
            self.getChannels[channelName] = {}
        data = {
            "channelName": self.parseChannelName(channelName),
            "command": "GET",
            "displayWindowId": self.displayWindowId,
            "id": id,
            "timeout": timeout,
        }
        self.getChannels[channelName][id] = {"callback": callback, "data": data}
        self.sendData(data)

    def put(self, channelName, value):
        data = {
            "channelName": self.parseChannelName(channelName),
            "command": "PUT",
            "displayWindowId": self.displayWindowId,
            "value": value,
        }
        self.sendData(data)

    def sendData(self, data):
        message = json.dumps(data)
        if self.connected:
            try:
                self.ws.send(message)
                return
            except (websocket.WebSocketException, OSError):
                # on_close is called later
                self.connected = False
        if data["command"] == "PUT" and self.hasBeenConnected:
            # An old value must not overwrite what the operator writes in the meantime.
            self.log("error", "Not connected to TDM, nothing is written to " + data["channelName"])
            return
        # a copy, the script may fill the same list with its next values
        self.dataTmp.append(json.loads(message))
        if len(self.dataTmp) > self.dataTmpMax:
            dropped = self.dataTmp.pop(0)
            if dropped["command"] == "GET":
                # there will be no answer
                self.takeRequest(dropped)

    # Not done by the library: depending on its version, it gives up when the connection is closed properly.
    def reconnect(self):
        if os.getppid() != self.parentPid:
            # TDM has crashed or was killed. In a new TDM the ID of our display window belongs to another display.
            rel.abort()
            return
        self.ws = self.createWebSocket()
        self.ws.run_forever(dispatcher=rel, reconnect=0)

    def run(self):
        self.ws.run_forever(dispatcher=rel, reconnect=0)
        rel.signal(2, rel.abort)  # Keyboard Interrupt
        rel.dispatch()

    def parseChannelName(self, channelName):
        if channelName.startswith("loc://"):
            return channelName + "@window_" + self.displayWindowId
        else:
            return channelName
        
    def stripChannelName(self, channelName):
        if channelName.startswith("loc://"):
            channelNameArray = channelName.split("@")
            return channelNameArray[0]
        else:
            return channelName

    @staticmethod
    def serializePlt(plt):
        # Save the plot to a bytes buffer
        buf = io.BytesIO()
        plt.savefig(buf, format='png')
        buf.seek(0)  # Move to the beginning of the BytesIO buffer
        # Encode the bytes buffer to Base64
        img_base64 = base64.b64encode(buf.getvalue()).decode('utf-8')
        return img_base64

