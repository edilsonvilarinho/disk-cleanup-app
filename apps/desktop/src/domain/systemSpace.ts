// Espaço que o app não limpa: o que copiar para reduzir cada item à mão. O app
// nunca executa nada disto; só mostra. Comandos não se traduzem.

import type { SpaceItemDto } from './models'

/** Comando para copiar, quando existe um; \`null\` = ajuste só pelas telas do sistema. */
export function spaceCommand(item: SpaceItemDto): string | null {
  switch (item.kind) {
    case 'hibernation':
      return 'powercfg /h /type reduced'
    case 'wsl_disk':
    case 'docker_disk':
      return ['wsl --shutdown', 'diskpart', `select vdisk file="${item.path}"`, 'attach vdisk readonly', 'compact vdisk', 'detach vdisk', 'exit'].join('\n')
    case 'restore_points':
      return 'vssadmin list shadowstorage'
    default:
      return null
  }
}

/** Total dos itens medidos (os sem tamanho ficam de fora, não viram zero estimado). */
export function spaceTotal(items: readonly SpaceItemDto[]): number {
  return items.reduce((sum, i) => sum + (i.sizeBytes ?? 0), 0)
}
