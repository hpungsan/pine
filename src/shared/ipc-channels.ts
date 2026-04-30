export const IPC = {
  // PTY operations
  PTY_CREATE: 'pty:create',
  PTY_WRITE: 'pty:write',
  PTY_RESIZE: 'pty:resize',
  PTY_DESTROY: 'pty:destroy',
  PTY_LIST: 'pty:list',
  PTY_DATA: 'pty:data',
  PTY_EXIT: 'pty:exit',

  // State persistence
  STATE_SAVE: 'state:save',
  STATE_SAVE_SYNC: 'state:save-sync',
  STATE_LOAD: 'state:load',

  // Git
  GIT_IS_REPO: 'git:is-repo',
  GIT_GET_ROOT: 'git:get-root',
  GIT_GET_BRANCH: 'git:get-branch',
  GIT_GET_REMOTE: 'git:get-remote',
  GIT_GET_BRANCHES: 'git:get-branches',
  GIT_BRANCH_EXISTS: 'git:branch-exists',
  GIT_CREATE_WORKTREE: 'git:create-worktree',
  GIT_REMOVE_WORKTREE: 'git:remove-worktree',
  GIT_PRUNE_WORKTREES: 'git:prune-worktrees',
  GIT_GET_MERGED_BRANCHES: 'git:get-merged-branches',
  GIT_DELETE_BRANCH: 'git:delete-branch',
  GIT_CLONE: 'git:clone',

  // GitHub CLI
  GH_AVAILABLE: 'gh:available',
  GH_LIST_REPOS: 'gh:list-repos',

  // Per-project persistence
  PROJECT_SAVE: 'project:save',
  PROJECT_SAVE_SYNC: 'project:save-sync',
  PROJECT_LOAD: 'project:load',
  PROJECT_DELETE: 'project:delete',

  // App operations
  APP_SELECT_DIRECTORY: 'app:select-directory',
  APP_CLAUDE_SESSION_EXISTS: 'app:claude-session-exists',
  APP_LIST_CLAUDE_SESSIONS: 'app:list-claude-sessions',
  APP_PREVIEW_CLAUDE_SESSION: 'app:preview-claude-session',
  APP_DELETE_CLAUDE_SESSION: 'app:delete-claude-session',

  // Menu actions
  MENU_TOGGLE_TERMINAL: 'menu:toggle-terminal',
  MENU_NEW_TERMINAL: 'menu:new-terminal',
  MENU_ZOOM_IN: 'menu:zoom-in',
  MENU_ZOOM_OUT: 'menu:zoom-out',
  MENU_ZOOM_RESET: 'menu:zoom-reset',

  // Agent status
  PINE_ACTIVITY_UPDATE: 'pine:activity-update',
  PINE_AGENT_NOTIFY: 'pine:agent-notify',
  PINE_ENSURE_HOOKS: 'pine:ensure-hooks',
  PINE_CLEAR_ACTIVITY: 'pine:clear-activity',
  PINE_PATH_EXISTS: 'pine:path-exists',

  // Git HEAD watching
  PINE_GIT_HEAD_CHANGED: 'pine:git-head-changed',
  PINE_WATCH_PROJECT: 'pine:watch-project',
} as const
