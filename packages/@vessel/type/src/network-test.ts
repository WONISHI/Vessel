export type NetworkInfo = {
  hostname: string; dns: string[]; interfaces: { name: string; address: string; family: string; netmask: string; cidr: string | null }[]
  publicIP?: string; country?: string; datacenter?: string; protocol?: string; tls?: string; publicError?: string
  publicIPv4?: string; publicIPv6?: string; publicIPv4Error?: string; publicIPv6Error?: string
}
export type NetworkProgress = { id: string; phase: 'latency' | 'download' | 'upload'; bytes: number; mbps?: number }
export type NetworkTestResult = { latencyMs: number | null; jitterMs: number | null; failed: number; samples: number; downloadMbps?: number; uploadMbps?: number; bytes: number; at: string }
export interface NetworkTestAPI {
  networkTest: {
    info(localOnly?: boolean): Promise<NetworkInfo>
    run(id: string, kind: 'latency' | 'speed', target?: string): Promise<NetworkTestResult>
    cancel(id: string): Promise<void>
    onProgress(callback: (value: NetworkProgress) => void): () => void
  }
}
