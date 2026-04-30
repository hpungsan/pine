export interface GhRepo {
  name: string
  nameWithOwner: string
  sshUrl: string
  url: string
  description: string | null
  updatedAt: string
  isPrivate: boolean
}
