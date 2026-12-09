export interface ModelSpecifications {
  readonly triangleCount?: number
  readonly vertexCount?: number
  readonly textureResolution?: string
  readonly materialCount?: number
  readonly uvMapping?: string
  readonly software?: string
  readonly materialWorkflow?: string
  readonly targetPlatform?: string
}

export interface ModelRotation {
  readonly x: number
  readonly y: number
  readonly z: number
}

export interface ModelConfig {
  rotation?: ModelRotation
  name?: string
  description?: string
  specifications?: ModelSpecifications
}

export interface Project {
  readonly id: string
  readonly title: string
  readonly modelUrl: string
  readonly description?: string
  readonly rotation?: ModelRotation
  readonly specifications?: ModelSpecifications
}
