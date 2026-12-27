# general python libs
import sys
import os
import numpy as np

# TDM lib
# the path is `TDM package/resources/app.asar.unpacked/dist/mainProcess/mainProcess`
base_path = os.path.dirname(os.path.abspath(__file__))
sys.path.append(os.path.join(base_path, "../../mainProcess/mainProcess"))
import WsPvClient

wsPvClient = WsPvClient.WsPvClient()

# None until the PV has sent its first value
val0_value = None
val1_value = None

def sumAndProd(data):
    global val0_value
    global val1_value
    # PV name
    channelName = data["channelName"]
    # PV value, there is none if the PV could not be read
    value = data.get("value")
    if value is None:
        return
    if (channelName == "loc://localPv9"):
        val0_value = value
    elif (channelName == "tdm:demo:02"):
        val1_value = value
    # wait for the other PV
    if val0_value is None or val1_value is None:
        return
    # assign the sum to a virtual PV `loc://sum`
    wsPvClient.put("loc://sum", val0_value + val1_value)
    # assign the product to a real PV `tdm:demo:07`
    wsPvClient.put("tdm:demo:07", val0_value * val1_value )

# monitor 2 PVs, whenever their values are changed, the function `sumAndProd` is invoked
wsPvClient.monitor("tdm:demo:02", sumAndProd)
wsPvClient.monitor("loc://localPv9", sumAndProd)

# don't forget to run it
wsPvClient.run()
