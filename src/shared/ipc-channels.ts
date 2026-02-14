export const IPC = {
  // PTY operations
  PTY_CREATE: 'pty:create',
  PTY_WRITE: 'pty:write',
  PTY_RESIZE: 'pty:resize',
  PTY_DESTROY: 'pty:destroy',
  PTY_LIST: 'pty:list',
  PTY_REATTACH: 'pty:reattach',
  PTY_DATA: 'pty:data',
  PTY_EXIT: 'pty:exit',

  // State persistence
  STATE_SAVE: 'state:save',
  STATE_SAVE_SYNC: 'state:save-sync',
  STATE_LOAD: 'state:load',

  // App operations
  APP_SELECT_DIRECTORY: 'app:select-directory',

  // Menu actions
  MENU_TOGGLE_TERMINAL: 'menu:toggle-terminal',
  MENU_NEW_TERMINAL: 'menu:new-terminal',
  MENU_ZOOM_IN: 'menu:zoom-in',
  MENU_ZOOM_OUT: 'menu:zoom-out',
  MENU_ZOOM_RESET: 'menu:zoom-reset',
} as const
