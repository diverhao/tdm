from uuid import uuid4

Canvas = """4 0 1
beginScreenProperties
major 4
minor 0
release 1
x 789
y 450
w 2000
h 1300
font "helvetica-medium-r-12.0"
ctlFont "helvetica-medium-r-12.0"
btnFont "helvetica-bold-r-14.0"
fgColor index 112
bgColor index 3
textColor index 112
ctlFgColor1 index 25
ctlFgColor2 index 30
ctlBgColor1 index 6
ctlBgColor2 index 4
topShadowColor index 1
botShadowColor index 111
endScreenProperties

"""

end = ""

oneWidget = """

# (Text Update)
object TextupdateClass
beginObjectProperties
major 10
minor 0
release 0
x $left
y $top
w 78
h 21
controlPv "$channelName"
fgColor index 25
fgAlarm
bgColor index 6
fill
font "helvetica-medium-r-12.0"
endObjectProperties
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