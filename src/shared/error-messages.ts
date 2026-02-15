/** Map internal git error codes to user-facing messages */
const ERROR_MESSAGES: Record<string, string> = {
  BRANCH_CHECKED_OUT: 'This branch is already checked out in another worktree.',
  BRANCH_ALREADY_EXISTS: 'A branch with this name already exists. Choose a different name or use an existing branch.',
  WORKTREE_PATH_EXISTS: 'A workspace directory already exists at this location. Remove it or choose a different name.',
  WORKTREE_DIRTY: 'This workspace has uncommitted changes.',
}

export function userFacingError(msg: string): string {
  return ERROR_MESSAGES[msg] ?? msg
}
