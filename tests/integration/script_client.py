"""Exercise the staged Python client without a live socket or third-party modules."""
import json
from pathlib import Path
import runpy
import sys
import unittest
from unittest.mock import Mock, patch


class ScriptClientTest(unittest.TestCase):
    def setUp(self):
        source = Path(__file__).resolve().parents[2] / "dist/mainProcess/mainProcess/WsPvClient.py"
        with patch.dict(sys.modules, websocket=Mock(), rel=Mock()):
            client = runpy.run_path(str(source))["WsPvClient"]
        with patch.object(sys, "argv", ["script.py", "0", "1-7"]):
            self.client = client()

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


if __name__ == "__main__":
    unittest.main()
