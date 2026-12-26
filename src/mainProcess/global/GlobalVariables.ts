// Global variables in main process

// starting ports of the websocket services
// they are dynamically assigned: if the port is occupied, tdm will find the next available port
// for display window attached script communication with main process
export const websocketPvServerPort = 8527;
// for opening tdl files from command line in attached manner
export const defaultWebsocketOpenerServerPort = 9527;

// http server port for web mode
// this port is static, it can be assigned from user input using --http-server-port, 
// if the port is not available, quit
export const defaultWebServerPort = 3000;

// command line option for web mode: the visitors can run commands and use all files, see webRequests.ts and fileAccess.ts
export const webFullAccessOption = "--web-full-access";
