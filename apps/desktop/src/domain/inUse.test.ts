import { describe, expect, it } from 'vitest'
import { candidate } from '../test/fixtures'
import { inUseGroups } from './inUse'
import { GIB } from './format'

describe('inUseGroups', () => {
  it('agrupa por programa e ignora outros bloqueios', () => {
    const chrome = { code: 'in_use' as const, value: 'chrome.exe' }
    const groups = inUseGroups([
      candidate('a', 'A', 1, { blocked: chrome }),
      candidate('b', 'A', 2),
      candidate('c', 'A', 0.5, { blocked: { code: 'in_use', value: 'Discord.exe' } }),
      candidate('d', 'A', 3, { blocked: chrome }),
      candidate('e', 'C', 9, { blocked: { code: 'env_var', value: 'CUDA_PATH' } }),
    ])
    expect(groups).toEqual([
      { process: 'chrome.exe', count: 2, bytes: 4 * GIB },
      { process: 'Discord.exe', count: 1, bytes: 0.5 * GIB },
    ])
  })

  it('sem programa aberto, nada a avisar', () => {
    expect(inUseGroups([candidate('a', 'A', 1)])).toEqual([])
  })
})
