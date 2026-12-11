const {app, BrowserWindow, protocol, net, session} = require('electron');
const {join} = require('node:path');
const {pathToFileURL} = require('node:url');

const origin = 'genui://canvas';
const assets = new Set(['/index.html', '/style.css', '/app.js', '/live.js', '/multimodal.js', '/connection.js']);
protocol.registerSchemesAsPrivileged([{
  scheme: 'genui',
  privileges: {standard: true, secure: true, supportFetchAPI: true, corsEnabled: true}
}]);

function openCanvas() {
  const window = new BrowserWindow({
    width: 1320,
    height: 920,
    minWidth: 440,
    minHeight: 580,
    title: 'GenUI Canvas',
    webPreferences: {contextIsolation: true, sandbox: true, nodeIntegration: false}
  });
  window.webContents.setWindowOpenHandler(() => ({action: 'deny'}));
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.loadURL(origin + '/index.html');
}

app.whenReady().then(() => {
  protocol.handle('genui', request => {
    const url = new URL(request.url);
    if (url.host !== 'canvas' || !assets.has(url.pathname)) return new Response(null, {status: 404});
    return net.fetch(pathToFileURL(join(__dirname, 'web', url.pathname.slice(1))).href);
  });
  const allowsAudio = (url, permission, mediaTypes) =>
    url && new URL(url).protocol === 'genui:' && new URL(url).host === 'canvas' &&
    permission === 'media' && mediaTypes.length > 0 && mediaTypes.every(type => type === 'audio');
  const defaultSession = session.defaultSession;
  defaultSession.setPermissionCheckHandler((_contents, permission, requestingOrigin, details) =>
    allowsAudio(requestingOrigin, permission, [details.mediaType]));
  defaultSession.setPermissionRequestHandler((contents, permission, callback, details) =>
    callback(Boolean(allowsAudio(details.requestingUrl || contents.getURL(), permission, details.mediaTypes ?? []))));
  openCanvas();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) openCanvas();
  });
});
app.on('window-all-closed', () => app.quit());
