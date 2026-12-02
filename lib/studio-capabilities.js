import { readdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const PACKAGES = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const MAX_CAPABILITIES = 32
const MAX_DESCRIPTION = 4000

// A package opts in through STUDIO.md.  The only executable-looking part is a
// JSON declaration inside a `studio` fence; prose is documentation for the
// model, never instructions to the host application.
function declarationFrom(text, packageName) {
  const match = String(text || '').match(/```studio\s*([\s\S]*?)```/i)
  if (!match) return null
  let value
  try { value = JSON.parse(match[1]) } catch { return null }
  if (!value || value.protocol !== 'thinkiac.studio-capability' || value.version !== '1.0') return null
  if (!Array.isArray(value.capabilities)) return null
  const capabilities = value.capabilities.slice(0, MAX_CAPABILITIES).flatMap(item => {
    if (!item || typeof item !== 'object' || typeof item.id !== 'string' || typeof item.kind !== 'string') return []
    return [{
      id: `${packageName}:${item.id.slice(0, 80)}`,
      package: packageName,
      kind: item.kind.slice(0, 80),
      label: String(item.label || item.id).slice(0, 120),
      description: String(item.description || '').slice(0, MAX_DESCRIPTION),
      operations: Array.isArray(item.operations) ? item.operations.filter(value => typeof value === 'string').slice(0, 16) : [],
      schema: item.schema && typeof item.schema === 'object' && !Array.isArray(item.schema) ? item.schema : undefined,
    }]
  })
  return capabilities
}

export async function studioCapabilities() {
  let entries = []
  try { entries = await readdir(PACKAGES, { withFileTypes: true }) } catch { return [] }
  const results = []
  for (const entry of entries.filter(item => item.isDirectory()).slice(0, 200)) {
    try {
      const text = await readFile(join(PACKAGES, entry.name, 'STUDIO.md'), 'utf8')
      results.push(...(declarationFrom(text, entry.name) || []))
    } catch { /* A package without STUDIO.md is simply not a studio provider. */ }
  }
  return results.slice(0, MAX_CAPABILITIES)
}
