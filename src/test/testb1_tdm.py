from uuid import uuid4

Canvas = """
    {
    "Canvas": {
        "type": "Canvas",
        "widgetKey": "Canvas",
        "key": "Canvas",
        "style": {
            "position": "fixed",
            "display": "inline-block",
            "left": 0,
            "top": 0,
            "height": 1156,
            "width": 1424,
            "backgroundColor": "rgba(255, 255, 255, 1)",
            "margin": 0,
            "border": 0,
            "padding": 0,
            "overflow": "hidden"
        },
        "macros": [],
        "windowName": "",
        "script": "",
        "xGridSize": 1,
        "yGridSize": 1,
        "gridColor": "rgba(128,128,128,1)",
        "showGrid": true
    },
"""

end = "}"

oneWidget = """

    "TextUpdate_$uuid": {
        "type": "TextUpdate",
        "widgetKey": "TextUpdate_$uuid",
        "key": "TextUpdate_$uuid",
        "style": {
            "position": "absolute",
            "display": "inline-block",
            "left": $left,
            "top": $top,
            "width": 78,
            "height": 21,
            "backgroundColor": "rgba(240, 240, 240, 1)",
            "transform": "rotate(0deg)",
            "borderStyle": "solid",
            "borderWidth": 0,
            "borderColor": "rgba(0, 0, 0, 1)",
            "color": "rgba(0,0,0,1)",
            "fontFamily": "TDM Default",
            "fontSize": 14,
            "fontStyle": "normal",
            "fontWeight": "normal",
            "outlineStyle": "none",
            "outlineWidth": 1,
            "outlineColor": "black"
        },
        "text": {
            "horizontalAlign": "flex-start",
            "verticalAlign": "flex-start",
            "wrapWord": false,
            "showUnit": true,
            "alarmBorder": true,
            "invisibleInOperation": false,
            "format": "default",
            "scale": 0
        },
        "channelNames": [
            "$channelName"
        ],
        "groupNames": [],
        "rules": []
    }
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
        if (columnIndex == maxColumn - 1 and rowIndex == maxRow - 1):
            result = result + generateOneWidget(f"{uuid}", f"{left}", f"{top}", channelName)
        else:
            result = result + generateOneWidget(f"{uuid}", f"{left}", f"{top}", channelName) + ","
        

print(Canvas + result + end)