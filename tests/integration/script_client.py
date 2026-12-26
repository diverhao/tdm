"""Exercise the staged Python client without a live socket or third-party modules."""
import json
import os
from pathlib import Path
import runpy
import sys
import unittest
from unittest.mock import Mock, patch


class ConnectionLost(Exception):
    pass


class ScriptClientTest(unittest.TestCase):
    def setUp(self):
        source = Path(__file__).resolve().parents[2] / "dist/mainProcess/mainProcess/WsPvClient.py"
        self.websocket = Mock(WebSocketException=ConnectionLost)
        # each connection is a new object, as in the library
        self.websocket.WebSocketApp.side_effect = lambda url, **callbacks: Mock(url=url, **callbacks)
        self.rel = Mock()
        with patch.dict(sys.modules, websocket=self.websocket, rel=self.rel):
            self.client_class = runpy.run_path(str(source))["WsPvClient"]
        with patch.object(sys, "argv", ["script.py", "0", "1-7"]):
            self.client = self.client_class()

    def sent(self):
        """The messages of the present connection."""
        return [json.loads(call.args[0]) for call in self.client.ws.send.call_args_list]

    def commands(self):
        return [message["command"] for message in self.sent() if message["command"] != "LOG"]

    def reconnect(self):
        delay, connect = self.rel.timeout.call_args.args
        self.assertGreater(delay, 0)
        connect()
        self.client.ws.on_open(self.client.ws)

    def test_concurrent_get_and_monitor(self):
        reads = []
        observed = []
        self.client.monitor("loc://sample", observed.append)
        self.client.get("loc://sample", callback=reads.append)
        initial, monitor, read = self.client.dataTmp
        self.assertEqual(monitor["command"], "MONITOR")
        self.assertEqual(read["channelName"], "loc://sample@window_1-7")

        # The explicit GET can complete before the monitor's initial GET.
        # A duplicate reply must not consume another request's callback.
        for request, value in [(read, 31), (read, 32), (initial, 30)]:
            self.client.on_message(None, json.dumps({**request, "value": value}))
        self.assertEqual(self.client.getChannels, {})
        self.assertEqual([item["value"] for item in reads], [31])
        self.client.on_message(None, json.dumps({
            "command": "MONITOR", "dbrDataObj": {"loc://sample": {"value": 33}},
        }))
        self.assertEqual([item["value"] for item in observed], [30, 33])
        for sample in reads + observed:
            self.assertEqual(sample["channelName"], "loc://sample")

    def test_buffer_is_sent_once(self):
        self.client.monitor("PV")
        self.client.put("SETPOINT", 5)
        self.client.ws.on_open(self.client.ws)
        self.assertEqual(self.commands(), ["GET", "MONITOR", "PUT"])
        self.assertEqual(self.client.dataTmp, [])

    def test_reconnect_does_not_repeat_writes(self):
        first = self.client.ws
        values = []
        self.client.put("SETPOINT", 5)
        self.client.monitor("PV", lambda data: values.append(data["value"]))
        self.client.get("ONCE", callback=lambda data: values.append(data["value"]))
        first.on_open(first)
        get = [message for message in self.sent() if message["command"] == "GET" and message["channelName"] == "PV"][0]
        first.on_message(first, json.dumps({**get, "value": 1}))

        # the arguments of a proper end; another version of the library has none
        first.on_close(first, 1000, "bye")
        self.assertEqual(self.rel.timeout.call_count, 1)
        self.client.put("SETPOINT", 6)
        self.client.monitor("LATER")
        self.reconnect()
        self.assertIsNot(self.client.ws, first)
        requests = sorted((message["command"], message["channelName"]) for message in self.sent() if message["command"] != "LOG")
        self.assertEqual(requests, [("GET", "LATER"), ("GET", "ONCE"), ("MONITOR", "LATER"), ("MONITOR", "PV")])
        self.assertTrue(any("nothing is written to SETPOINT" in message["args"] for message in self.sent() if message["command"] == "LOG"))

        self.client.ws.on_close(self.client.ws)
        self.reconnect()
        self.assertNotIn("PUT", self.commands())
        self.client.put("SETPOINT", 7)
        self.assertEqual(self.sent()[-1]["value"], 7)

    def test_lost_connection_is_noticed_while_sending(self):
        ws = self.client.ws
        ws.on_open(ws)
        ws.send.side_effect = ConnectionLost()
        self.client.put("SETPOINT", 5)
        self.client.log("error", "text")
        ws.on_error(ws, ConnectionLost("lost"))
        ws.on_close(ws, None, None)
        self.reconnect()
        self.assertEqual(self.commands(), [])
        self.assertIn("text", [message["args"] for message in self.sent()])

    def test_script_ends_with_its_tdm(self):
        first = self.client.ws
        first.on_open(first)
        first.on_close(first, None, None)
        with patch.object(os, "getppid", return_value=1):
            self.rel.timeout.call_args.args[1]()
        self.rel.abort.assert_called_once()
        self.assertIs(self.client.ws, first)

    def test_log_and_second_monitor(self):
        ws = self.client.ws
        ws.on_open(ws)
        self.client.log("warn", "text")
        self.assertEqual(self.sent()[-1], {"command": "LOG", "type": "warn", "args": "text", "displayWindowId": "1-7"})
        self.client.monitor("PV")
        self.client.monitor("PV")
        self.assertEqual(self.commands(), ["GET", "MONITOR"])
        self.assertIn("PV", self.sent()[-1]["args"])

    def test_error_in_callback_keeps_the_connection(self):
        ws = self.client.ws
        ws.on_open(ws)
        ws.on_error(ws, KeyError("value"))
        self.client.put("SETPOINT", 5)
        self.assertEqual(self.commands(), ["PUT"])

    def test_wrong_arguments(self):
        for arguments in ([], ["port", "1-7"], ["8527"]):
            with patch.object(sys, "argv", ["script.py", *arguments]), patch.object(sys, "stderr"):
                with self.assertRaises((IndexError, ValueError)):
                    self.client_class()


if __name__ == "__main__":
    unittest.main()
