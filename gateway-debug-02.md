Successful search of Power1



 [INFO]:   Creating channel RTBT_Diag:BCM25I:Power1
 [DEBUG]:  --------------- step 1 RTBT_Diag:BCM25I:Power1
 [DEBUG]:  --------------- step 2 RTBT_Diag:BCM25I:Power1

-- Package begins --
2025-05-21T19:21:42.514Z
Sending UDP : { port: 5064, address: '160.91.228.17' }
{
  Command: 'CA_PROTO_VERSION',
  PayloadSize: '0000',
  Priority: '0000',
  Version: '000d',
  Reserved1: '00000000',
  Reserved2: '00000000'
}
-- Package ends --


-- Package begins --
2025-05-21T19:21:42.514Z
Sending UDP : { port: 5064, address: '160.91.228.17' }
{
  Command: 'CA_PROTO_SEARCH',
  PayloadSize: '0018',
  Reply: '0005',
  Version: '000d',
  SearchID: '000001dd'
}
Payload:
525442545f446961673a42434d3235493a506f7765723100
-- Package ends --


-- Package begins --
2025-05-21T19:21:42.514Z
Sending UDP : { port: 5064, address: '10.159.223.255' }
{
  Command: 'CA_PROTO_VERSION',
  PayloadSize: '0000',
  Priority: '0000',
  Version: '000d',
  Reserved1: '00000000',
  Reserved2: '00000000'
}
-- Package ends --


-- Package begins --
2025-05-21T19:21:42.515Z
Sending UDP : { port: 5064, address: '10.159.223.255' }
{
  Command: 'CA_PROTO_SEARCH',
  PayloadSize: '0018',
  Reply: '0005',
  Version: '000d',
  SearchID: '000001dd'
}
Payload:
525442545f446961673a42434d3235493a506f7765723100
-- Package ends --


-- Package begins --
2025-05-21T19:21:42.515Z
Sending UDP : { port: 5064, address: '192.168.204.255' }
{
  Command: 'CA_PROTO_VERSION',
  PayloadSize: '0000',
  Priority: '0000',
  Version: '000d',
  Reserved1: '00000000',
  Reserved2: '00000000'
}
-- Package ends --


-- Package begins --
2025-05-21T19:21:42.515Z
Sending UDP : { port: 5064, address: '192.168.204.255' }
{
  Command: 'CA_PROTO_SEARCH',
  PayloadSize: '0018',
  Reply: '0005',
  Version: '000d',
  SearchID: '000001dd'
}
Payload:
525442545f446961673a42434d3235493a506f7765723100
-- Package ends --


-- Package begins --
2025-05-21T19:21:42.515Z
Sending UDP : { port: 5064, address: '192.168.23.255' }
{
  Command: 'CA_PROTO_VERSION',
  PayloadSize: '0000',
  Priority: '0000',
  Version: '000d',
  Reserved1: '00000000',
  Reserved2: '00000000'
}
-- Package ends --


-- Package begins --
2025-05-21T19:21:42.515Z
Sending UDP : { port: 5064, address: '192.168.23.255' }
{
  Command: 'CA_PROTO_SEARCH',
  PayloadSize: '0018',
  Reply: '0005',
  Version: '000d',
  SearchID: '000001dd'
}
Payload:
525442545f446961673a42434d3235493a506f7765723100
-- Package ends --


-- Package begins --
2025-05-21T19:21:42.515Z
Sending UDP : { port: 5064, address: '169.254.255.255' }
{
  Command: 'CA_PROTO_VERSION',
  PayloadSize: '0000',
  Priority: '0000',
  Version: '000d',
  Reserved1: '00000000',
  Reserved2: '00000000'
}
-- Package ends --


-- Package begins --
2025-05-21T19:21:42.515Z
Sending UDP : { port: 5064, address: '169.254.255.255' }
{
  Command: 'CA_PROTO_SEARCH',
  PayloadSize: '0018',
  Reply: '0005',
  Version: '000d',
  SearchID: '000001dd'
}
Payload:
525442545f446961673a42434d3235493a506f7765723100
-- Package ends --


-- Package begins --
2025-05-21T19:21:42.523Z
Received UDP CA : { address: '160.91.228.17', family: 'IPv4', port: 5064, size: 40 }
{
  Command: 'CA_PROTO_VERSION',
  PayloadSize: '0000',
  Priority: '0001',
  Version: '000d',
  Reserved1: '00000000',
  Reserved2: '00000000'
}
-- Package ends --


-- Package begins --
2025-05-21T19:21:42.523Z
Received UDP CA : { address: '160.91.228.17', family: 'IPv4', port: 5064, size: 40 }
{
  Command: 'CA_PROTO_SEARCH',
  PayloadSize: '0008',
  Reply: '13c8',
  Version: '0000',
  SearchID: '000001dd'
}
Payload:
000d000000000000
-- Package ends --

 [DEBUG]:  --------------- step 3 RTBT_Diag:BCM25I:Power1
 [DEBUG]:  --------------- step 4 RTBT_Diag:BCM25I:Power1
 [DEBUG]:  TCPTransport 160.91.228.17:5064:1 does not exist, creating it for RTBT_Diag:BCM25I:Power1
 [DEBUG]:  --------------- step 5 RTBT_Diag:BCM25I:Power1
 [INFO]:   TCPTransport 160.91.228.17:5064:1 initialization finished
 [DEBUG]:  --------------- step 6 RTBT_Diag:BCM25I:Power1
 [INFO]:   Add channel RTBT_Diag:BCM25I:Power1 to TCPTransport 160.91.228.17:5064:1
 [DEBUG]:  --------------- step 7 RTBT_Diag:BCM25I:Power1

-- Package begins --
2025-05-21T19:21:42.528Z
Sending TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_VERSION',
  PayloadSize: '0000',
  Priority: '0001',
  Version: '000d',
  Reserved1: '00000000',
  Reserved2: '00000000'
}
-- Package ends --


-- Package begins --
2025-05-21T19:21:42.528Z
Sending TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_CLIENT_NAME',
  PayloadSize: '0008',
  Reserved1: '0000',
  Reserved2: '0000',
  Reserved3: '00000000',
  Reserved4: '00000000'
}
Payload:
3168370000000000
-- Package ends --


-- Package begins --
2025-05-21T19:21:42.528Z
Sending TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_HOST_NAME',
  PayloadSize: '0010',
  Reserved1: '0000',
  Reserved2: '0000',
  Reserved3: '00000000',
  Reserved4: '00000000'
}
Payload:
6d616331323636303200000000000000
-- Package ends --

 [DEBUG]:  TCPTransport sent first frew messages to 160.91.228.17:5064
 [DEBUG]:  --------------- step 8 RTBT_Diag:BCM25I:Power1

-- Package begins --
2025-05-21T19:21:42.529Z
Sending TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_CREATE_CHAN',
  PayloadSize: '0018',
  Reserved1: '0000',
  Reserved2: '0000',
  ClientChannelID: '000001dd',
  CAVersion: '0000000d'
}
Payload:
525442545f446961673a42434d3235493a506f7765723100
-- Package ends --


-- Package begins --
2025-05-21T19:21:42.534Z
Received TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_VERSION',
  PayloadSize: '0000',
  Priority: '0000',
  Version: '000d',
  Reserved1: '00000000',
  Reserved2: '00000000'
}
-- Package ends --


-- Package begins --
2025-05-21T19:21:42.539Z
Received TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_ACCESS_RIGHTS',
  PayloadSize: '0000',
  Reserved1: '0000',
  Reserved2: '0000',
  ClientChannelID: '000001dd',
  AccessRight: '00000001'
}
-- Package ends --


-- Package begins --
2025-05-21T19:21:42.539Z
Received TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_CREATE_CHAN',
  PayloadSize: '0000',
  Reserved1: '0006',
  Reserved2: '0001',
  ClientChannelID: '000001dd',
  CAVersion: '00000001'
}
-- Package ends --

 [INFO]:   promie CA_PROTO_VERSION does not exist
 [INFO]:   Channel "RTBT_Diag:BCM25I:Power1" has access right "1"
 [INFO]:   Channel "RTBT_Diag:BCM25I:Power1" has intrinsic DBR type "DBR_DOUBLE"
 [DEBUG]:  Trying to get('RTBT_Diag:BCM25I:Power1') from 160.91.228.17:5064
 [INFO]:   Rejecting promise 656: Reject function does not exist

-- Package begins --
2025-05-21T19:21:42.539Z
Sending TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_READ_NOTIFY',
  PayloadSize: '0000',
  DBRType: '001b',
  ElementNumber: '0001',
  ServerChannelID: '00000001',
  ClientIOID: '00000290'
}
-- Package ends --


-- Package begins --
2025-05-21T19:21:42.545Z
Received TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_READ_NOTIFY',
  PayloadSize: '0048',
  DBRType: '001b',
  ElementNumber: '0001',
  ServerChannelID: '00000001',
  ClientIOID: '00000290'
}
Payload:
00000000000300000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000413b9be2b3800000
-- Package ends --


-- Package begins --
2025-05-21T19:21:42.545Z
Sending TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_CLEAR_CHANNEL',
  Reserved1: '0000',
  Reserved2: '0000',
  Reserved3: '0000',
  ServerChannelID: '00000001',
  ClientChannelID: '000001dd'
}
-- Package ends --

 [INFO]:   Removing channel "RTBT_Diag:BCM25I:Power1" from TCPTransoprt "160.91.228.17:5064:1"
 [DEBUG]:  Channel "RTBT_Diag:BCM25I:Power1" destroyed hardly.
 [INFO]:   Creating channel RTBT_Diag:BCM25I:Power1
 [DEBUG]:  --------------- step 1 RTBT_Diag:BCM25I:Power1
 [DEBUG]:  --------------- step 2 RTBT_Diag:BCM25I:Power1
 [INFO]:   TCP connection closed by server, destroy TCPTransport object for 160.91.228.17:5064:1

-- Package begins --
2025-05-21T19:21:42.620Z
Sending UDP : { port: 5064, address: '160.91.228.17' }
{
  Command: 'CA_PROTO_VERSION',
  PayloadSize: '0000',
  Priority: '0000',
  Version: '000d',
  Reserved1: '00000000',
  Reserved2: '00000000'
}
-- Package ends --


-- Package begins --
2025-05-21T19:21:42.620Z
Sending UDP : { port: 5064, address: '160.91.228.17' }
{
  Command: 'CA_PROTO_SEARCH',
  PayloadSize: '0018',
  Reply: '0005',
  Version: '000d',
  SearchID: '000001de'
}
Payload:
525442545f446961673a42434d3235493a506f7765723100
-- Package ends --


-- Package begins --
2025-05-21T19:21:42.620Z
Sending UDP : { port: 5064, address: '10.159.223.255' }
{
  Command: 'CA_PROTO_VERSION',
  PayloadSize: '0000',
  Priority: '0000',
  Version: '000d',
  Reserved1: '00000000',
  Reserved2: '00000000'
}
-- Package ends --


-- Package begins --
2025-05-21T19:21:42.620Z
Sending UDP : { port: 5064, address: '10.159.223.255' }
{
  Command: 'CA_PROTO_SEARCH',
  PayloadSize: '0018',
  Reply: '0005',
  Version: '000d',
  SearchID: '000001de'
}
Payload:
525442545f446961673a42434d3235493a506f7765723100
-- Package ends --


-- Package begins --
2025-05-21T19:21:42.620Z
Sending UDP : { port: 5064, address: '192.168.204.255' }
{
  Command: 'CA_PROTO_VERSION',
  PayloadSize: '0000',
  Priority: '0000',
  Version: '000d',
  Reserved1: '00000000',
  Reserved2: '00000000'
}
-- Package ends --


-- Package begins --
2025-05-21T19:21:42.620Z
Sending UDP : { port: 5064, address: '192.168.204.255' }
{
  Command: 'CA_PROTO_SEARCH',
  PayloadSize: '0018',
  Reply: '0005',
  Version: '000d',
  SearchID: '000001de'
}
Payload:
525442545f446961673a42434d3235493a506f7765723100
-- Package ends --


-- Package begins --
2025-05-21T19:21:42.620Z
Sending UDP : { port: 5064, address: '192.168.23.255' }
{
  Command: 'CA_PROTO_VERSION',
  PayloadSize: '0000',
  Priority: '0000',
  Version: '000d',
  Reserved1: '00000000',
  Reserved2: '00000000'
}
-- Package ends --


-- Package begins --
2025-05-21T19:21:42.620Z
Sending UDP : { port: 5064, address: '192.168.23.255' }
{
  Command: 'CA_PROTO_SEARCH',
  PayloadSize: '0018',
  Reply: '0005',
  Version: '000d',
  SearchID: '000001de'
}
Payload:
525442545f446961673a42434d3235493a506f7765723100
-- Package ends --


-- Package begins --
2025-05-21T19:21:42.620Z
Sending UDP : { port: 5064, address: '169.254.255.255' }
{
  Command: 'CA_PROTO_VERSION',
  PayloadSize: '0000',
  Priority: '0000',
  Version: '000d',
  Reserved1: '00000000',
  Reserved2: '00000000'
}
-- Package ends --


-- Package begins --
2025-05-21T19:21:42.620Z
Sending UDP : { port: 5064, address: '169.254.255.255' }
{
  Command: 'CA_PROTO_SEARCH',
  PayloadSize: '0018',
  Reply: '0005',
  Version: '000d',
  SearchID: '000001de'
}
Payload:
525442545f446961673a42434d3235493a506f7765723100
-- Package ends --


-- Package begins --
2025-05-21T19:21:42.627Z
Received UDP CA : { address: '160.91.228.17', family: 'IPv4', port: 5064, size: 40 }
{
  Command: 'CA_PROTO_VERSION',
  PayloadSize: '0000',
  Priority: '0001',
  Version: '000d',
  Reserved1: '00000000',
  Reserved2: '00000000'
}
-- Package ends --


-- Package begins --
2025-05-21T19:21:42.628Z
Received UDP CA : { address: '160.91.228.17', family: 'IPv4', port: 5064, size: 40 }
{
  Command: 'CA_PROTO_SEARCH',
  PayloadSize: '0008',
  Reply: '13c8',
  Version: '0000',
  SearchID: '000001de'
}
Payload:
000d000000000000
-- Package ends --

 [DEBUG]:  --------------- step 3 RTBT_Diag:BCM25I:Power1
 [DEBUG]:  --------------- step 4 RTBT_Diag:BCM25I:Power1
 [DEBUG]:  TCPTransport 160.91.228.17:5064:1 does not exist, creating it for RTBT_Diag:BCM25I:Power1
 [DEBUG]:  --------------- step 5 RTBT_Diag:BCM25I:Power1
 [INFO]:   TCPTransport 160.91.228.17:5064:1 initialization finished
 [DEBUG]:  --------------- step 6 RTBT_Diag:BCM25I:Power1
 [INFO]:   Add channel RTBT_Diag:BCM25I:Power1 to TCPTransport 160.91.228.17:5064:1
 [DEBUG]:  --------------- step 7 RTBT_Diag:BCM25I:Power1

-- Package begins --
2025-05-21T19:21:42.633Z
Sending TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_VERSION',
  PayloadSize: '0000',
  Priority: '0001',
  Version: '000d',
  Reserved1: '00000000',
  Reserved2: '00000000'
}
-- Package ends --


-- Package begins --
2025-05-21T19:21:42.633Z
Sending TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_CLIENT_NAME',
  PayloadSize: '0008',
  Reserved1: '0000',
  Reserved2: '0000',
  Reserved3: '00000000',
  Reserved4: '00000000'
}
Payload:
3168370000000000
-- Package ends --


-- Package begins --
2025-05-21T19:21:42.633Z
Sending TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_HOST_NAME',
  PayloadSize: '0010',
  Reserved1: '0000',
  Reserved2: '0000',
  Reserved3: '00000000',
  Reserved4: '00000000'
}
Payload:
6d616331323636303200000000000000
-- Package ends --

 [DEBUG]:  TCPTransport sent first frew messages to 160.91.228.17:5064
 [DEBUG]:  --------------- step 8 RTBT_Diag:BCM25I:Power1

-- Package begins --
2025-05-21T19:21:42.633Z
Sending TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_CREATE_CHAN',
  PayloadSize: '0018',
  Reserved1: '0000',
  Reserved2: '0000',
  ClientChannelID: '000001de',
  CAVersion: '0000000d'
}
Payload:
525442545f446961673a42434d3235493a506f7765723100
-- Package ends --


-- Package begins --
2025-05-21T19:21:42.637Z
Received TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_VERSION',
  PayloadSize: '0000',
  Priority: '0000',
  Version: '000d',
  Reserved1: '00000000',
  Reserved2: '00000000'
}
-- Package ends --


-- Package begins --
2025-05-21T19:21:42.642Z
Received TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_ACCESS_RIGHTS',
  PayloadSize: '0000',
  Reserved1: '0000',
  Reserved2: '0000',
  ClientChannelID: '000001de',
  AccessRight: '00000001'
}
-- Package ends --


-- Package begins --
2025-05-21T19:21:42.642Z
Received TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_CREATE_CHAN',
  PayloadSize: '0000',
  Reserved1: '0006',
  Reserved2: '0001',
  ClientChannelID: '000001de',
  CAVersion: '00000001'
}
-- Package ends --

 [INFO]:   promie CA_PROTO_VERSION does not exist
 [INFO]:   Channel "RTBT_Diag:BCM25I:Power1" has access right "1"
 [INFO]:   Channel "RTBT_Diag:BCM25I:Power1" has intrinsic DBR type "DBR_DOUBLE"
 [INFO]:   Rejecting promise 657: Reject function does not exist
 [DEBUG]:  Creating a monitor for RTBT_Diag:BCM25I:Power1 with subscription ID 657

-- Package begins --
2025-05-21T19:21:42.642Z
Sending TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_EVENT_ADD',
  PayloadSize: '0010',
  DBRType: '0014',
  ElementNumber: '0001',
  ServerID: '00000001',
  ClientSubscriptionID: '00000291'
}
Payload:
00000000000000000000000000050000
-- Package ends --


-- Package begins --
2025-05-21T19:21:42.647Z
Received TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_EVENT_ADD',
  PayloadSize: '0018',
  DBRType: '0014',
  ElementNumber: '0001',
  ServerID: '00000001',
  ClientSubscriptionID: '00000291'
}
Payload:
00000000000000000000000000000000413b9be2b3800000
-- Package ends --


-- Package begins --
2025-05-21T19:21:43.202Z
Received TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_EVENT_ADD',
  PayloadSize: '0018',
  DBRType: '0014',
  ElementNumber: '0001',
  ServerID: '00000001',
  ClientSubscriptionID: '00000291'
}
Payload:
00000000428f8a46359db00b00000000413b9de41c000000
-- Package ends --

 [INFO]:   promie CA_PROTO_EVENT_ADD does not exist

-- Package begins --
2025-05-21T19:21:44.244Z
Received TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_EVENT_ADD',
  PayloadSize: '0018',
  DBRType: '0014',
  ElementNumber: '0001',
  ServerID: '00000001',
  ClientSubscriptionID: '00000291'
}
Payload:
00000000428f8a47359dee8b00000000413b272455800000
-- Package ends --

 [INFO]:   promie CA_PROTO_EVENT_ADD does not exist

-- Package begins --
2025-05-21T19:21:45.274Z
Received TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_EVENT_ADD',
  PayloadSize: '0018',
  DBRType: '0014',
  ElementNumber: '0001',
  ServerID: '00000001',
  ClientSubscriptionID: '00000291'
}
Payload:
00000000428f8a48359e2d0b00000000413b9dad66000000
-- Package ends --

 [INFO]:   promie CA_PROTO_EVENT_ADD does not exist

-- Package begins --
2025-05-21T19:21:45.988Z
Received TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_EVENT_ADD',
  PayloadSize: '0018',
  DBRType: '0014',
  ElementNumber: '0001',
  ServerID: '00000001',
  ClientSubscriptionID: '00000291'
}
Payload:
00000000428f8a49359e6b8b00000000413b9f303bc00000
-- Package ends --

 [INFO]:   promie CA_PROTO_EVENT_ADD does not exist

-- Package begins --
2025-05-21T19:21:47.012Z
Received TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_EVENT_ADD',
  PayloadSize: '0018',
  DBRType: '0014',
  ElementNumber: '0001',
  ServerID: '00000001',
  ClientSubscriptionID: '00000291'
}
Payload:
00000000428f8a4a359eadf300000000413ba0a3a7200000
-- Package ends --

 [INFO]:   promie CA_PROTO_EVENT_ADD does not exist

-- Package begins --
2025-05-21T19:21:48.033Z
Received TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_EVENT_ADD',
  PayloadSize: '0018',
  DBRType: '0014',
  ElementNumber: '0001',
  ServerID: '00000001',
  ClientSubscriptionID: '00000291'
}
Payload:
00000000428f8a4b359eec7300000000413ba1fe61000000
-- Package ends --

 [INFO]:   promie CA_PROTO_EVENT_ADD does not exist
 [DEBUG]:  checking CA repeater true 20

-- Package begins --
2025-05-21T19:21:49.077Z
Received TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_EVENT_ADD',
  PayloadSize: '0018',
  DBRType: '0014',
  ElementNumber: '0001',
  ServerID: '00000001',
  ClientSubscriptionID: '00000291'
}
Payload:
00000000428f8a4c359f2af300000000413ba3b759e00000
-- Package ends --

 [INFO]:   promie CA_PROTO_EVENT_ADD does not exist

-- Package begins --
2025-05-21T19:21:50.100Z
Received TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_EVENT_ADD',
  PayloadSize: '0018',
  DBRType: '0014',
  ElementNumber: '0001',
  ServerID: '00000001',
  ClientSubscriptionID: '00000291'
}
Payload:
00000000428f8a4d359f6d5b00000000413ba37ff5000000
-- Package ends --

 [INFO]:   promie CA_PROTO_EVENT_ADD does not exist

-- Package begins --
2025-05-21T19:21:51.130Z
Received TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_EVENT_ADD',
  PayloadSize: '0018',
  DBRType: '0014',
  ElementNumber: '0001',
  ServerID: '00000001',
  ClientSubscriptionID: '00000291'
}
Payload:
00000000428f8a4e359fabdb00000000413ba27b04000000
-- Package ends --

 [INFO]:   promie CA_PROTO_EVENT_ADD does not exist

-- Package begins --
2025-05-21T19:21:52.155Z
Received TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_EVENT_ADD',
  PayloadSize: '0018',
  DBRType: '0014',
  ElementNumber: '0001',
  ServerID: '00000001',
  ClientSubscriptionID: '00000291'
}
Payload:
00000000428f8a4f359fea5b00000000413ba16c9a000000
-- Package ends --

 [INFO]:   promie CA_PROTO_EVENT_ADD does not exist

-- Package begins --
2025-05-21T19:21:53.257Z
Received TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_EVENT_ADD',
  PayloadSize: '0018',
  DBRType: '0014',
  ElementNumber: '0001',
  ServerID: '00000001',
  ClientSubscriptionID: '00000291'
}
Payload:
00000000428f8a5035a02cc300000000413ba08906800000
-- Package ends --

 [INFO]:   promie CA_PROTO_EVENT_ADD does not exist

-- Package begins --
2025-05-21T19:21:54.241Z
Received TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_EVENT_ADD',
  PayloadSize: '0018',
  DBRType: '0014',
  ElementNumber: '0001',
  ServerID: '00000001',
  ClientSubscriptionID: '00000291'
}
Payload:
00000000428f8a5135a06b4300000000413b2b5eeb400000
-- Package ends --

 [INFO]:   promie CA_PROTO_EVENT_ADD does not exist

-- Package begins --
2025-05-21T19:21:55.305Z
Received TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_EVENT_ADD',
  PayloadSize: '0018',
  DBRType: '0014',
  ElementNumber: '0001',
  ServerID: '00000001',
  ClientSubscriptionID: '00000291'
}
Payload:
00000000428f8a5235a0adab00000000413ba13c52c00000
-- Package ends --

 [INFO]:   promie CA_PROTO_EVENT_ADD does not exist

-- Package begins --
2025-05-21T19:21:57.838Z
Received TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_EVENT_ADD',
  PayloadSize: '0018',
  DBRType: '0014',
  ElementNumber: '0001',
  ServerID: '00000001',
  ClientSubscriptionID: '00000291'
}
Payload:
00000000428f8a5335a0ec2b00000000413ba2ab78600000
-- Package ends --

 [INFO]:   promie CA_PROTO_EVENT_ADD does not exist

-- Package begins --
2025-05-21T19:21:57.840Z
Received TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_EVENT_ADD',
  PayloadSize: '0018',
  DBRType: '0014',
  ElementNumber: '0001',
  ServerID: '00000001',
  ClientSubscriptionID: '00000291'
}
Payload:
00000000428f8a5435a12aab00000000413ba1f0b9a00000
-- Package ends --

 [INFO]:   promie CA_PROTO_EVENT_ADD does not exist

-- Package begins --
2025-05-21T19:21:58.069Z
Received TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_EVENT_ADD',
  PayloadSize: '0018',
  DBRType: '0014',
  ElementNumber: '0001',
  ServerID: '00000001',
  ClientSubscriptionID: '00000291'
}
Payload:
00000000428f8a5535a1692b00000000413ba0c6d8e00000
-- Package ends --

 [INFO]:   promie CA_PROTO_EVENT_ADD does not exist

-- Package begins --
2025-05-21T19:21:59.070Z
Received TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_EVENT_ADD',
  PayloadSize: '0018',
  DBRType: '0014',
  ElementNumber: '0001',
  ServerID: '00000001',
  ClientSubscriptionID: '00000291'
}
Payload:
00000000428f8a5635a1ab9300000000413ba0e3f6c00000
-- Package ends --

 [INFO]:   promie CA_PROTO_EVENT_ADD does not exist





-- Package begins --
2025-05-21T19:22:00.111Z
Received TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_EVENT_ADD',
  PayloadSize: '0018',
  DBRType: '0014',
  ElementNumber: '0001',
  ServerID: '00000001',
  ClientSubscriptionID: '00000291'
}
Payload:
00000000428f8a5735a1ea1300000000413b9fd542c00000
-- Package ends --

 [INFO]:   promie CA_PROTO_EVENT_ADD does not exist

-- Package begins --
2025-05-21T19:22:01.142Z
Received TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_EVENT_ADD',
  PayloadSize: '0018',
  DBRType: '0014',
  ElementNumber: '0001',
  ServerID: '00000001',
  ClientSubscriptionID: '00000291'
}
Payload:
00000000428f8a5835a2289300000000413b9f198ca00000
-- Package ends --

 [INFO]:   promie CA_PROTO_EVENT_ADD does not exist

-- Package begins --
2025-05-21T19:22:02.268Z
Received TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_EVENT_ADD',
  PayloadSize: '0018',
  DBRType: '0014',
  ElementNumber: '0001',
  ServerID: '00000001',
  ClientSubscriptionID: '00000291'
}
Payload:
00000000428f8a5935a26afb00000000413b9e3533600000
-- Package ends --

 [INFO]:   promie CA_PROTO_EVENT_ADD does not exist

-- Package begins --
2025-05-21T19:22:03.200Z
Received TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_EVENT_ADD',
  PayloadSize: '0018',
  DBRType: '0014',
  ElementNumber: '0001',
  ServerID: '00000001',
  ClientSubscriptionID: '00000291'
}
Payload:
00000000428f8a5a35a2a97b00000000413b9e87fd800000
-- Package ends --

 [INFO]:   promie CA_PROTO_EVENT_ADD does not exist

-- Package begins --
2025-05-21T19:22:04.239Z
Received TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_EVENT_ADD',
  PayloadSize: '0018',
  DBRType: '0014',
  ElementNumber: '0001',
  ServerID: '00000001',
  ClientSubscriptionID: '00000291'
}
Payload:
00000000428f8a5b35a2ebe300000000413b27adf1000000
-- Package ends --

 [INFO]:   promie CA_PROTO_EVENT_ADD does not exist

-- Package begins --
2025-05-21T19:22:05.275Z
Received TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_EVENT_ADD',
  PayloadSize: '0018',
  DBRType: '0014',
  ElementNumber: '0001',
  ServerID: '00000001',
  ClientSubscriptionID: '00000291'
}
Payload:
00000000428f8a5c35a32a6300000000413b9dfb57600000
-- Package ends --

 [INFO]:   promie CA_PROTO_EVENT_ADD does not exist

-- Package begins --
2025-05-21T19:22:05.956Z
Received TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_EVENT_ADD',
  PayloadSize: '0018',
  DBRType: '0014',
  ElementNumber: '0001',
  ServerID: '00000001',
  ClientSubscriptionID: '00000291'
}
Payload:
00000000428f8a5d35a368e300000000413b9e82f1e00000
-- Package ends --

 [INFO]:   promie CA_PROTO_EVENT_ADD does not exist

-- Package begins --
2025-05-21T19:22:07.008Z
Received TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_EVENT_ADD',
  PayloadSize: '0018',
  DBRType: '0014',
  ElementNumber: '0001',
  ServerID: '00000001',
  ClientSubscriptionID: '00000291'
}
Payload:
00000000428f8a5e35a3a76300000000413b9f4cc7400000
-- Package ends --

 [INFO]:   promie CA_PROTO_EVENT_ADD does not exist

-- Package begins --
2025-05-21T19:22:08.035Z
Received TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_EVENT_ADD',
  PayloadSize: '0018',
  DBRType: '0014',
  ElementNumber: '0001',
  ServerID: '00000001',
  ClientSubscriptionID: '00000291'
}
Payload:
00000000428f8a5f35a3e9cb00000000413b9d34dc400000
-- Package ends --

 [INFO]:   promie CA_PROTO_EVENT_ADD does not exist
 [DEBUG]:  checking CA repeater true 20

-- Package begins --
2025-05-21T19:22:09.077Z
Received TCP : { address: '160.91.228.17', port: 5064 }
{
  Command: 'CA_PROTO_EVENT_ADD',
  PayloadSize: '0018',
  DBRType: '0014',
  ElementNumber: '0001',
  ServerID: '00000001',
  ClientSubscriptionID: '00000291'
}
Payload:
00000000428f8a6035a4284b00000000413b9e38fd000000
-- Package ends --

 [INFO]:   promie CA_PROTO_EVENT_ADD does not exist