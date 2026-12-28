const { contextBridge, ipcRenderer } = require('electron');
const call = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);
const watch = (channel) => listener => {
  const onEvent = (_event, payload) => listener(payload);
  ipcRenderer.on(channel, onEvent);
  return () => ipcRenderer.removeListener(channel, onEvent);
};

contextBridge.exposeInMainWorld('localReader', Object.freeze({
  library: call('library:get'), importTxt: call('library:import'), openBook: call('library:open'),
  removeBook: call('library:remove'), saveSettings: call('library:settings'), openFolder: call('library:folder'),
  onLibraryChanged: watch('library:changed'),
  currentBook: call('reader:get'), page: call('reader:page'), chapters: call('reader:chapters'), saveLine: call('reader:save'),
  showShelf: call('reader:shelf'), hide: call('reader:hide'), idle: call('reader:idle'), expand: call('reader:expand'), menu: call('reader:menu'),
  resize: call('reader:resize'), move: call('reader:move'), dialogVisible: call('reader:dialog'),
  onBook: watch('reader:book'), onSettings: watch('reader:settings'), onKey: watch('reader:key'),
  onCollapse: watch('reader:collapse'), onReveal: watch('reader:reveal'),
}));
