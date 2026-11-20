from uuid import uuid4

Canvas = """<?xml version="1.0" encoding="UTF-8"?>
<!--Saved on 2025-02-09 14:18:13 by 1h7-->
<display version="2.0.0">
  <name>Display</name>
"""

end = "</display>"

oneWidget = """

  <widget type="textupdate" version="2.0.0">
    <name>Text Update</name>
    <pv_name>$channelName</pv_name>
    <x>$left</x>
    <y>$top</y>
    <width>78</width>
    <height>21</height>
  </widget>
"""

def generateOneWidget(uuid, left, top, channelName):
    return oneWidget.replace("$uuid", uuid).replace("$left", left).replace("$top", top).replace("$channelName", channelName)

result = ""

maxColumn = 25
maxRow = 50

for columnIndex in range(0, maxColumn):
    for rowIndex in range(0, maxRow):
        uuid = uuid4()
        left = columnIndex * 85
        top = rowIndex * 25
        channelNameIndex = rowIndex * maxColumn + columnIndex
        channelName = f"val{channelNameIndex}"
        result = result + generateOneWidget(f"{uuid}", f"{left}", f"{top}", channelName)
        

print(Canvas + result + end)