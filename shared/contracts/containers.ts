export interface EnsureContainerRequest {
  userId: string
}

export interface EnsureContainerResponse {
  status: 'ready'
  runtimeUrl: string
  runtimeToken: string
}
