import { describe, expect, it } from 'vitest'
import { spaceCommand, spaceTotal } from './systemSpace'
import type { SpaceItemDto } from './models'

const item = (kind: SpaceItemDto['kind'], sizeBytes: number | null = 1, path = 'C:\\x'): SpaceItemDto => ({ kind, path, sizeBytes })

describe('espaço que o app não limpa', () => {
  it('cada tipo tem o comando para copiar, ou nenhum quando o ajuste é pelas telas do sistema', () => {
    expect(spaceCommand(item('hibernation'))).toBe('powercfg /h /type reduced')
    expect(spaceCommand(item('wsl_disk', 1, 'C:\\wsl\\ext4.vhdx'))).toContain('select vdisk file="C:\\wsl\\ext4.vhdx"')
    expect(spaceCommand(item('docker_disk'))?.split('\n')[0]).toBe('wsl --shutdown')
    expect(spaceCommand(item('restore_points'))).toBe('vssadmin list shadowstorage')
    expect(spaceCommand(item('pagefile'))).toBeNull()
    expect(spaceCommand(item('swapfile'))).toBeNull()
  })

  it('total só soma o que foi medido', () => {
    expect(spaceTotal([item('pagefile', 10), item('restore_points', null), item('docker_disk', 5)])).toBe(15)
  })
})
