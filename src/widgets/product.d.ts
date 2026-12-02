export interface ProductRecord {
  schema: 'ragbaz.product/1'
  id: string
  title: string
  subtitle: string
  description: string
  maturity: string
  license: string
  links: { kind: string; label: string; url: string; platform?: string; sha256?: string }[]
  installation: { text?: string; command?: string }[]
  gettingStarted: { text?: string; command?: string }[]
}
export function productRepositoryId(repository: string): string
export function renderProductCard(record: ProductRecord, options?: { showHashes?: boolean; includeSource?: boolean; openInstallation?: boolean }): string
