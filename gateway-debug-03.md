Successful search of val7


```
 [INFO]:   Creating channel val7
 [DEBUG]:  --------------- step 1 val7
 [DEBUG]:  --------------- step 2 val7

-- Package begins --
2025-05-21T19:23:26.710Z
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
2025-05-21T19:23:26.710Z
Sending UDP : { port: 5064, address: '160.91.228.17' }
{
  Command: 'CA_PROTO_SEARCH',
  PayloadSize: '0008',
  Reply: '0005',
  Version: '000d',
  SearchID: '000001df'
}
Payload:
76616c3700000000
-- Package ends --


-- Package begins --
2025-05-21T19:23:26.711Z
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
2025-05-21T19:23:26.711Z
Sending UDP : { port: 5064, address: '10.159.223.255' }
{
  Command: 'CA_PROTO_SEARCH',
  PayloadSize: '0008',
  Reply: '0005',
  Version: '000d',
  SearchID: '000001df'
}
Payload:
76616c3700000000
-- Package ends --


-- Package begins --
2025-05-21T19:23:26.711Z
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
2025-05-21T19:23:26.711Z
Sending UDP : { port: 5064, address: '192.168.204.255' }
{
  Command: 'CA_PROTO_SEARCH',
  PayloadSize: '0008',
  Reply: '0005',
  Version: '000d',
  SearchID: '000001df'
}
Payload:
76616c3700000000
-- Package ends --


-- Package begins --
2025-05-21T19:23:26.711Z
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
2025-05-21T19:23:26.711Z
Sending UDP : { port: 5064, address: '192.168.23.255' }
{
  Command: 'CA_PROTO_SEARCH',
  PayloadSize: '0008',
  Reply: '0005',
  Version: '000d',
  SearchID: '000001df'
}
Payload:
76616c3700000000
-- Package ends --


-- Package begins --
2025-05-21T19:23:26.711Z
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
2025-05-21T19:23:26.711Z
Sending UDP : { port: 5064, address: '169.254.255.255' }
{
  Command: 'CA_PROTO_SEARCH',
  PayloadSize: '0008',
  Reply: '0005',
  Version: '000d',
  SearchID: '000001df'
}
Payload:
76616c3700000000
-- Package ends --


-- Package begins --
2025-05-21T19:23:26.727Z
Received UDP CA : { address: '10.159.198.88', family: 'IPv4', port: 5064, size: 40 }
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
2025-05-21T19:23:26.727Z
Received UDP CA : { address: '10.159.198.88', family: 'IPv4', port: 5064, size: 40 }
{
  Command: 'CA_PROTO_SEARCH',
  PayloadSize: '0008',
  Reply: '13c8',
  Version: '0000',
  SearchID: '000001df'
}
Payload:
000d000000000000
-- Package ends --

 [DEBUG]:  --------------- step 3 val7
 [DEBUG]:  --------------- step 4 val7
 [DEBUG]:  TCPTransport 10.159.198.88:5064:1 does not exist, creating it for val7
 [DEBUG]:  --------------- step 5 val7
 [INFO]:   TCPTransport 10.159.198.88:5064:1 initialization finished
 [DEBUG]:  --------------- step 6 val7
 [INFO]:   Add channel val7 to TCPTransport 10.159.198.88:5064:1
 [DEBUG]:  --------------- step 7 val7

-- Package begins --
2025-05-21T19:23:26.738Z
Sending TCP : { address: '10.159.198.88', port: 5064 }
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
2025-05-21T19:23:26.738Z
Sending TCP : { address: '10.159.198.88', port: 5064 }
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
2025-05-21T19:23:26.738Z
Sending TCP : { address: '10.159.198.88', port: 5064 }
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

 [DEBUG]:  TCPTransport sent first frew messages to 10.159.198.88:5064
 [DEBUG]:  --------------- step 8 val7

-- Package begins --
2025-05-21T19:23:26.739Z
Sending TCP : { address: '10.159.198.88', port: 5064 }
{
  Command: 'CA_PROTO_CREATE_CHAN',
  PayloadSize: '0008',
  Reserved1: '0000',
  Reserved2: '0000',
  ClientChannelID: '000001df',
  CAVersion: '0000000d'
}
Payload:
76616c3700000000
-- Package ends --


-- Package begins --
2025-05-21T19:23:26.739Z
Received TCP : { address: '10.159.198.88', port: 5064 }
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
2025-05-21T19:23:26.739Z
Received TCP : { address: '10.159.198.88', port: 5064 }
{
  Command: 'CA_PROTO_ACCESS_RIGHTS',
  PayloadSize: '0000',
  Reserved1: '0000',
  Reserved2: '0000',
  ClientChannelID: '000001df',
  AccessRight: '00000003'
}
-- Package ends --


-- Package begins --
2025-05-21T19:23:26.739Z
Received TCP : { address: '10.159.198.88', port: 5064 }
{
  Command: 'CA_PROTO_CREATE_CHAN',
  PayloadSize: '0000',
  Reserved1: '0006',
  Reserved2: '0001',
  ClientChannelID: '000001df',
  CAVersion: '00000000'
}
-- Package ends --

 [INFO]:   promie CA_PROTO_VERSION does not exist
 [INFO]:   Channel "val7" has access right "3"
 [INFO]:   Channel "val7" has intrinsic DBR type "DBR_DOUBLE"
 [DEBUG]:  Trying to get('val7') from 10.159.198.88:5064
 [INFO]:   Rejecting promise 658: Reject function does not exist

-- Package begins --
2025-05-21T19:23:26.739Z
Sending TCP : { address: '10.159.198.88', port: 5064 }
{
  Command: 'CA_PROTO_READ_NOTIFY',
  PayloadSize: '0000',
  DBRType: '001b',
  ElementNumber: '0001',
  ServerChannelID: '00000000',
  ClientIOID: '00000292'
}
-- Package ends --

 [INFO]:   Rejecting promise 659: Reject function does not exist
 [DEBUG]:  Creating a monitor for val7 with subscription ID 659

-- Package begins --
2025-05-21T19:23:26.740Z
Sending TCP : { address: '10.159.198.88', port: 5064 }
{
  Command: 'CA_PROTO_EVENT_ADD',
  PayloadSize: '0010',
  DBRType: '0014',
  ElementNumber: '0001',
  ServerID: '00000000',
  ClientSubscriptionID: '00000293'
}
Payload:
00000000000000000000000000050000
-- Package ends --


-- Package begins --
2025-05-21T19:23:26.740Z
Received TCP : { address: '10.159.198.88', port: 5064 }
{
  Command: 'CA_PROTO_READ_NOTIFY',
  PayloadSize: '0048',
  DBRType: '001b',
  ElementNumber: '0001',
  ServerChannelID: '00000001',
  ClientIOID: '00000292'
}
Payload:
00000000000000016b6d000000000000403400000000000040000000000000007ff80000000000007ff80000000000007ff80000000000007ff80000000000004089a80000000000
-- Package ends --

 [INFO]:   promie tca-get-meta does not exist

-- Package begins --
2025-05-21T19:23:26.740Z
Received TCP : { address: '10.159.198.88', port: 5064 }
{
  Command: 'CA_PROTO_EVENT_ADD',
  PayloadSize: '0018',
  DBRType: '0014',
  ElementNumber: '0001',
  ServerID: '00000001',
  ClientSubscriptionID: '00000293'
}
Payload:
00000000428f8aae23a85390000000004089a80000000000
-- Package ends --


-- Package begins --
2025-05-21T19:23:28.602Z
Received TCP : { address: '10.159.198.88', port: 5064 }
{
  Command: 'CA_PROTO_EVENT_ADD',
  PayloadSize: '0018',
  DBRType: '0014',
  ElementNumber: '0001',
  ServerID: '00000001',
  ClientSubscriptionID: '00000293'
}
Payload:
00000000428f8ab023d14fc0000000004089b00000000000
-- Package ends --

 [INFO]:   promie CA_PROTO_EVENT_ADD does not exist
 [DEBUG]:  checking CA repeater true 20

-- Package begins --
2025-05-21T19:23:30.600Z
Received TCP : { address: '10.159.198.88', port: 5064 }
{
  Command: 'CA_PROTO_EVENT_ADD',
  PayloadSize: '0018',
  DBRType: '0014',
  ElementNumber: '0001',
  ServerID: '00000001',
  ClientSubscriptionID: '00000293'
}
Payload:
00000000428f8ab223c7be88000000004089b80000000000
-- Package ends --

 [INFO]:   promie CA_PROTO_EVENT_ADD does not exist

-- Package begins --
2025-05-21T19:23:31.608Z
Received UDP CA : { address: '127.0.0.1', family: 'IPv4', port: 63237, size: 16 }
{
  Command: 'CA_PROTO_RSRV_IS_UP',
  Reserved1: '0000',
  Version: '000d',
  ServerPort: '13c8',
  BeaconID: '00000009',
  Address: '0a9fc658'
}
-- Package ends --


-- Package begins --
2025-05-21T19:23:32.601Z
Received TCP : { address: '10.159.198.88', port: 5064 }
{
  Command: 'CA_PROTO_EVENT_ADD',
  PayloadSize: '0018',
  DBRType: '0014',
  ElementNumber: '0001',
  ServerID: '00000001',
  ClientSubscriptionID: '00000293'
}
Payload:
00000000428f8ab423c87df0000000004089c00000000000
-- Package ends --

 [INFO]:   promie CA_PROTO_EVENT_ADD does not exist

-- Package begins --
2025-05-21T19:23:34.602Z
Received TCP : { address: '10.159.198.88', port: 5064 }
{
  Command: 'CA_PROTO_EVENT_ADD',
  PayloadSize: '0018',
  DBRType: '0014',
  ElementNumber: '0001',
  ServerID: '00000001',
  ClientSubscriptionID: '00000293'
}
Payload:
00000000428f8ab623c91260000000004089c80000000000
-- Package ends --

 [INFO]:   promie CA_PROTO_EVENT_ADD does not exist

-- Package begins --
2025-05-21T19:23:36.601Z
Received TCP : { address: '10.159.198.88', port: 5064 }
{
  Command: 'CA_PROTO_EVENT_ADD',
  PayloadSize: '0018',
  DBRType: '0014',
  ElementNumber: '0001',
  ServerID: '00000001',
  ClientSubscriptionID: '00000293'
}
Payload:
00000000428f8ab823c82fd0000000004089d00000000000
-- Package ends --

 [INFO]:   promie CA_PROTO_EVENT_ADD does not exist

-- Package begins --
2025-05-21T19:23:38.599Z
Received TCP : { address: '10.159.198.88', port: 5064 }
{
  Command: 'CA_PROTO_EVENT_ADD',
  PayloadSize: '0018',
  DBRType: '0014',
  ElementNumber: '0001',
  ServerID: '00000001',
  ClientSubscriptionID: '00000293'
}
Payload:
00000000428f8aba23b88800000000004089d80000000000
-- Package ends --

 [INFO]:   promie CA_PROTO_EVENT_ADD does not exist

-- Package begins --
2025-05-21T19:23:40.603Z
Received TCP : { address: '10.159.198.88', port: 5064 }
{
  Command: 'CA_PROTO_EVENT_ADD',
  PayloadSize: '0018',
  DBRType: '0014',
  ElementNumber: '0001',
  ServerID: '00000001',
  ClientSubscriptionID: '00000293'
}
Payload:
```