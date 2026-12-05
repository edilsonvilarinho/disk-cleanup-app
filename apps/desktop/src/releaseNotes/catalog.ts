// Notas de versão empacotadas com a interface (a CSP não libera domínio externo e
// o app funciona offline). Uma entrada por versão publicada, a mais nova primeiro.
// Antes de criar a tag, a versão nova entra aqui (ver docs/release.md).
// Texto sempre {pt, en}: o tipo `TextDto` não aceita idioma faltando.
import type { ReleaseNotes } from '../domain/releaseNotes'
// GIF só da versão mais recente (orçamento no catalog.test.ts). Gravado do modo
// demonstração por `scripts/record-readme-media.mjs` (cenários `rn-*`).

export const RELEASE_NOTES: ReleaseNotes[] = [
  {
    version: '0.1.0-beta.10',
    date: '2026-12-05',
    headline: { pt: 'Tabelas ordenáveis, execução enxuta e uma janela só', en: 'Sortable tables, a leaner execution and a single window' },
    summary: {
      pt: 'Clique no cabeçalho para ordenar, a Execução mostra só o que importa em limpezas grandes, o Histórico tem páginas, o export segue o tema e o app não abre duas vezes.',
      en: 'Click a header to sort, the Execution shows only what matters in big cleanups, the History has pages, exports follow the theme and the app no longer opens twice.',
    },
    items: [
      {
        id: 'b10-sort',
        kind: 'new',
        area: { pt: 'Classificação, Histórico e Varredura', en: 'Classification, History and Survey' },
        title: { pt: 'Ordenar por coluna', en: 'Sort by column' },
        body: {
          pt: 'Clique no cabeçalho (GB, Item, Data, Usado, Modificado…) para ordenar: o primeiro clique traz os maiores ou mais recentes, o segundo inverte e o terceiro volta à ordem original. A seleção não muda.',
          en: 'Click a header (GB, Item, Date, Used, Modified…) to sort: the first click shows the largest or newest, the second reverses and the third goes back to the original order. The selection does not change.',
        },
      },
      {
        id: 'b10-execution',
        kind: 'new',
        area: { pt: 'Execução', en: 'Execution' },
        title: { pt: 'Lista enxuta em limpezas grandes', en: 'A lean list in big cleanups' },
        body: {
          pt: 'Cada tier mostra a contagem por status, o item da vez e só o que pede atenção. Ver todos abre a lista inteira numa caixa com rolagem própria.',
          en: 'Each tier shows the count per status, the current item and only what needs attention. Show all opens the full list in its own scrolling box.',
        },
      },
      {
        id: 'b10-history-pages',
        kind: 'new',
        area: { pt: 'Histórico', en: 'History' },
        title: { pt: 'Varreduras em páginas de 10', en: 'Scans in pages of 10' },
        body: {
          pt: 'A tabela de varreduras mostra 10 por vez, com Anterior e Próxima logo abaixo.',
          en: 'The scan table shows 10 at a time, with Previous and Next right below it.',
        },
        route: 'history',
      },
      {
        id: 'b10-depth',
        kind: 'new',
        area: { pt: 'Varredura', en: 'Survey' },
        title: { pt: 'Profundidade explicada', en: 'Depth explained' },
        body: {
          pt: '1 nível mede as pastas da raiz; 2 níveis mede também as subpastas delas. O disco inteiro é lido nos dois casos; muda só o detalhe.',
          en: '1 level measures the root folders; 2 levels also measures their subfolders. The whole disk is read either way; only the detail changes.',
        },
        route: 'survey',
      },
      {
        id: 'b10-export-theme',
        kind: 'fixed',
        area: { pt: 'Relatório', en: 'Report' },
        title: { pt: 'PDF e PNG seguem o tema', en: 'PDF and PNG follow the theme' },
        body: {
          pt: 'Com o app no tema escuro, o cartão PNG e o PDF saem escuros; no claro, claros.',
          en: 'With the app in the dark theme, the PNG card and the PDF come out dark; in the light theme, light.',
        },
      },
      {
        id: 'b10-single-instance',
        kind: 'fixed',
        area: { pt: 'App', en: 'App' },
        title: { pt: 'Uma janela só', en: 'A single window' },
        body: {
          pt: 'Abrir o Disk Cleanup de novo traz a janela que já está aberta (mesmo escondida na bandeja) em vez de abrir outra.',
          en: 'Opening Disk Cleanup again brings up the window that is already open (even hidden in the tray) instead of opening another one.',
        },
      },
    ],
  },
  {
    version: '0.1.0-beta.9',
    date: '2026-11-28',
    headline: { pt: 'App aberto, Lixeira, simulação e varredura mais completa', en: 'Open apps, Recycle Bin, simulation and a fuller survey' },
    summary: {
      pt: 'Cache de app aberto fica de fora, a Lixeira entra na limpeza e pode desfazer, dá para simular antes de aprovar, e a varredura mostra tipos, busca e outros volumes.',
      en: 'Caches of open apps stay out, the Recycle Bin joins the cleanup and can undo, you can simulate before approving, and the survey shows types, search and other volumes.',
    },
    items: [
      {
        id: 'b9-in-use',
        kind: 'new',
        area: { pt: 'Classificação › Tier A', en: 'Classification › Tier A' },
        title: { pt: 'App aberto fica de fora', en: 'Open apps stay out' },
        body: {
          pt: 'Cache do Chrome, Edge, VS Code, Discord e Steam só entra com o programa fechado. Um aviso diz qual está aberto, com Verificar de novo; se abrir durante a execução, o item é pulado.',
          en: 'Chrome, Edge, VS Code, Discord and Steam caches only come in with the program closed. A notice says which one is open, with Check again; if it opens during the run, the item is skipped.',
        },
      },
      {
        id: 'b9-trash',
        kind: 'new',
        area: { pt: 'Classificação › Tier C', en: 'Classification › Tier C' },
        title: { pt: 'Itens antigos da Lixeira', en: 'Old Recycle Bin items' },
        body: {
          pt: 'O que está na Lixeira há mais de 7, 30 ou 90 dias aparece no tier C, desmarcado e sempre definitivo.',
          en: 'What has been in the Recycle Bin for over 7, 30 or 90 days shows up in tier C, unselected and always permanent.',
        },
      },
      {
        id: 'b9-restore',
        kind: 'new',
        area: { pt: 'Relatório', en: 'Report' },
        title: { pt: 'Desfazer pela Lixeira', en: 'Undo through the Recycle Bin' },
        body: {
          pt: 'O que esta limpeza mandou para a Lixeira pode voltar ao lugar pelo Relatório. Nada é sobrescrito.',
          en: 'What this cleanup sent to the Recycle Bin can go back from the Report. Nothing is overwritten.',
        },
      },
      {
        id: 'b9-simulate',
        kind: 'new',
        area: { pt: 'Plano', en: 'Plan' },
        title: { pt: 'Simular sem apagar', en: 'Simulate without deleting' },
        body: {
          pt: 'Ao lado de Aprovar: roda as mesmas guardas da execução e diz, item a item, o que seria removido, pulado ou recusado.',
          en: 'Next to Approve: runs the same guards as the execution and says, item by item, what would be removed, skipped or refused.',
        },
      },
      {
        id: 'b9-restore-point',
        kind: 'new',
        area: { pt: 'Plano › Proteção', en: 'Plan › Protection' },
        title: { pt: 'Ponto de restauração do Windows', en: 'Windows restore point' },
        body: {
          pt: 'Opcional, antes do primeiro tier, pedindo administrador. Se não for criado, nada executa e você decide.',
          en: 'Optional, before the first tier, asking for administrator. If it is not created, nothing runs and you decide.',
        },
      },
      {
        id: 'b9-survey',
        kind: 'new',
        route: 'survey',
        area: { pt: 'Varredura', en: 'Survey' },
        title: { pt: 'Por tipo, busca e exportar', en: 'By type, search and export' },
        body: {
          pt: 'O mapa ganhou Por tipo e Buscar (nos 1.000 maiores arquivos), e a varredura pode ser exportada em CSV ou JSON.',
          en: 'The map gained By type and Search (over the 1,000 largest files), and the survey can be exported as CSV or JSON.',
        },
      },
      {
        id: 'b9-volumes',
        kind: 'new',
        route: 'survey',
        area: { pt: 'Varredura', en: 'Survey' },
        title: { pt: 'Outros volumes na mesma sessão', en: 'Other volumes in the same session' },
        body: {
          pt: 'Marque outros volumes para varrer em sequência; o do sistema continua sendo o da limpeza.',
          en: 'Pick other volumes to scan in sequence; the system one is still the one cleaned.',
        },
      },
      {
        id: 'b9-space',
        kind: 'new',
        route: 'survey',
        area: { pt: 'Varredura', en: 'Survey' },
        title: { pt: 'Espaço que o app não limpa', en: 'Space the app does not clean' },
        body: {
          pt: 'Hibernação, paginação, discos do WSL e do Docker: quanto ocupam e como reduzir à mão. O app não executa esses ajustes.',
          en: 'Hibernation, page file, WSL and Docker disks: how much they take and how to reduce them by hand. The app does not run these changes.',
        },
      },
      {
        id: 'b9-tidy',
        kind: 'new',
        area: { pt: 'Classificação › Tier D', en: 'Classification › Tier D' },
        title: { pt: 'Pastas vazias e atalhos quebrados', en: 'Empty folders and broken shortcuts' },
        body: {
          pt: 'Sob demanda: pastas vazias paradas na Área de Trabalho e em Downloads, e atalhos cujo destino sumiu. Nada vem marcado.',
          en: 'On demand: idle empty folders on the Desktop and in Downloads, and shortcuts whose target is gone. Nothing comes selected.',
        },
      },
      {
        id: 'b9-presets',
        kind: 'new',
        area: { pt: 'Classificação › Seleção', en: 'Classification › Selection' },
        title: { pt: 'Perfis de seleção', en: 'Selection profiles' },
        body: {
          pt: 'Rápido, Dev, Profundo ou um perfil seu. Só marcam e desmarcam; arquivos seus nunca entram por perfil.',
          en: 'Quick, Dev, Deep or your own profile. They only select and clear; your files never come from a profile.',
        },
      },
      {
        id: 'b9-forecast',
        kind: 'new',
        route: 'history',
        area: { pt: 'Histórico', en: 'History' },
        title: { pt: 'Quando o disco enche', en: 'When the disk fills up' },
        body: {
          pt: 'Com 4 ou mais varreduras em 14 ou mais dias, o Histórico estima em quantos dias o volume enche no ritmo atual.',
          en: 'With 4 or more scans over 14 or more days, History estimates in how many days the volume fills up at the current pace.',
        },
      },
      {
        id: 'b9-backup',
        kind: 'new',
        route: 'settings',
        tab: 'geral',
        area: { pt: 'Configurações › Geral', en: 'Settings › General' },
        title: { pt: 'Backup das configurações', en: 'Settings backup' },
        body: {
          pt: 'Exporte e importe regras, exclusões, projetos e perfis. Importar mostra o que muda e nunca tira uma exclusão.',
          en: 'Export and import rules, exclusions, projects and profiles. Importing shows what changes and never removes an exclusion.',
        },
      },
      {
        id: 'b9-known-restore-point',
        kind: 'known',
        area: { pt: 'Plano › Proteção', en: 'Plan › Protection' },
        title: { pt: 'Ponto de restauração ainda não verificado numa máquina real', en: 'Restore point not verified on a real machine yet' },
        body: {
          pt: 'O pedido de administrador (UAC) e a criação do ponto foram testados só por partes. Se falhar, a execução para e mostra o motivo.',
          en: 'The administrator prompt (UAC) and the point creation were only tested in parts. If it fails, the run stops and shows why.',
        },
      },
      {
        id: 'b9-known-catalogs',
        kind: 'known',
        area: { pt: 'Linux e macOS', en: 'Linux and macOS' },
        title: { pt: 'Caches de navegadores só no Windows', en: 'Browser caches on Windows only' },
        body: {
          pt: 'As regras novas de navegadores e apps foram conferidas numa máquina Windows; Linux e macOS ainda não têm. A Lixeira por idade não existe no macOS.',
          en: 'The new browser and app rules were checked on a Windows machine; Linux and macOS do not have them yet. Recycle Bin by age does not exist on macOS.',
        },
      },
      {
        id: 'b9-known-update',
        kind: 'known',
        area: { pt: 'Atualização automática', en: 'Automatic update' },
        title: { pt: 'Atualização automática não verificada fora do Windows', en: 'Automatic update not verified outside Windows' },
        body: {
          pt: 'AppImage, deb/rpm e macOS ainda não foram testados numa máquina real. Se falhar, baixe o pacote na página da versão no GitHub.',
          en: 'AppImage, deb/rpm and macOS have not been tested on a real machine yet. If it fails, download the package from the release page on GitHub.',
        },
      },
      {
        id: 'b9-known-cli',
        kind: 'known',
        area: { pt: 'Linha de comando', en: 'Command line' },
        title: { pt: 'A CLI ainda não vem nos pacotes', en: 'The CLI is not in the packages yet' },
        body: {
          pt: 'disk-cleanup-cli (survey, classify, execute com aprovação explícita) só compila a partir do código.',
          en: 'disk-cleanup-cli (survey, classify, execute with explicit approval) only builds from source.',
        },
      },
    ],
  },
  {
    version: '0.1.0-beta.8',
    date: '2026-11-27',
    headline: { pt: 'Notas de versão no app', en: 'In-app release notes' },
    summary: {
      pt: 'Depois de atualizar, um aviso discreto mostra o que mudou, com GIF, correções e problemas conhecidos, em português e inglês.',
      en: 'After an update, a discreet notice shows what changed, with GIFs, fixes and known issues, in Portuguese and English.',
    },
    items: [
      {
        id: 'b8-notes',
        kind: 'new',
        area: { pt: 'Barra de status › Novidades', en: 'Status bar › What’s new' },
        title: { pt: 'O que mudou, depois de cada atualização', en: 'What changed, after every update' },
        body: {
          pt: 'Um aviso acima da barra de status abre uma gaveta com novidades, correções (antes e agora) e problemas conhecidos. Aparece uma vez por versão, sem interromper; versões puladas entram juntas.',
          en: 'A notice above the status bar opens a drawer with new features, fixes (before and now) and known issues. It shows once per version, without interrupting; skipped versions come together.',
        },
      },
      {
        id: 'b8-history',
        kind: 'new',
        route: 'settings',
        tab: 'atualizacoes',
        area: { pt: 'Configurações › Atualizações', en: 'Settings › Updates' },
        title: { pt: 'Histórico de versões', en: 'Version history' },
        body: {
          pt: 'As notas de cada versão ficam em Configurações, com a opção de não mostrar o aviso depois de atualizar.',
          en: 'Each version’s notes stay in Settings, with an option to skip the notice after updating.',
        },
      },
      {
        id: 'b8-known-first',
        kind: 'known',
        area: { pt: 'Notas de versão', en: 'Release notes' },
        title: { pt: 'Vindo de uma versão anterior, só aparecem as notas desta', en: 'Coming from an earlier version, only these notes show' },
        body: {
          pt: 'Versões anteriores não registravam a última versão vista. As notas delas estão no histórico de versões, em Configurações.',
          en: 'Earlier versions did not record the last version seen. Their notes are in the version history, in Settings.',
        },
      },
      {
        id: 'b8-known-update',
        kind: 'known',
        area: { pt: 'Atualização automática', en: 'Automatic update' },
        title: { pt: 'Atualização automática não verificada fora do Windows', en: 'Automatic update not verified outside Windows' },
        body: {
          pt: 'AppImage, deb/rpm e macOS ainda não foram testados numa máquina real. Se falhar, baixe o pacote na página da versão no GitHub.',
          en: 'AppImage, deb/rpm and macOS have not been tested on a real machine yet. If it fails, download the package from the release page on GitHub.',
        },
      },
      {
        id: 'b8-known-cli',
        kind: 'known',
        area: { pt: 'Linha de comando', en: 'Command line' },
        title: { pt: 'A CLI ainda não vem nos pacotes', en: 'The CLI is not in the packages yet' },
        body: {
          pt: 'disk-cleanup-cli (survey, classify, execute com aprovação explícita) só compila a partir do código.',
          en: 'disk-cleanup-cli (survey, classify, execute with explicit approval) only builds from source.',
        },
      },
    ],
  },
  {
    version: '0.1.0-beta.7',
    date: '2026-11-27',
    headline: { pt: 'Lixeira, mapa do volume e duplicados', en: 'Recycle Bin, volume map and duplicates' },
    summary: {
      pt: 'Escolha por tier entre remoção definitiva e Lixeira, veja onde o espaço está e encontre cópias confirmadas byte a byte.',
      en: 'Choose per tier between permanent removal and the Recycle Bin, see where the space is and find copies confirmed byte by byte.',
    },
    items: [
      {
        id: 'b7-trash',
        kind: 'new',
        area: { pt: 'Plano › Destino', en: 'Plan › Destination' },
        title: { pt: 'Lixeira como destino, tier a tier', en: 'Recycle Bin as a destination, tier by tier' },
        body: {
          pt: 'Na aprovação, cada tier vai para Definitivo ou Lixeira. O relatório mostra o que está na Lixeira à parte do liberado: só libera ao esvaziar.',
          en: 'At approval, each tier goes to Permanent or Recycle Bin. The report shows what is in the Recycle Bin apart from freed space: it is freed only when emptied.',
        },
      },
      {
        id: 'b7-treemap',
        kind: 'new',
        route: 'survey',
        area: { pt: 'Varredura › Mapa do volume', en: 'Survey › Volume map' },
        title: { pt: 'Mapa do volume', en: 'Volume map' },
        body: {
          pt: 'Depois da varredura, o volume vira um mapa: clique numa pasta para descer um nível.',
          en: 'After the survey, the volume becomes a map: click a folder to drill down one level.',
        },
      },
      {
        id: 'b7-duplicates',
        kind: 'new',
        area: { pt: 'Classificação › Duplicados', en: 'Classification › Duplicates' },
        title: { pt: 'Duplicados, confirmados byte a byte', en: 'Duplicates, confirmed byte by byte' },
        body: {
          pt: 'Sob demanda, no perfil: mesmo tamanho → mesmo trecho → mesmo conteúdo → byte a byte. A cópia mais antiga de cada grupo fica fora do plano.',
          en: 'On demand, in your profile: same size → same sample → same content → byte by byte. The oldest copy in each group stays out of the plan.',
        },
      },
      {
        id: 'b7-projects',
        kind: 'new',
        area: { pt: 'Classificação › Tier C', en: 'Classification › Tier C' },
        title: { pt: 'Artefatos de projeto por idade', en: 'Project artifacts by age' },
        body: {
          pt: 'node_modules, target e afins entram no tier C. Projeto com atividade recente aparece, mas começa desmarcado.',
          en: 'node_modules, target and the like join tier C. Projects with recent activity show up but start unchecked.',
        },
      },
      {
        id: 'b7-large-files',
        kind: 'new',
        area: { pt: 'Classificação › Tier D', en: 'Classification › Tier D' },
        title: { pt: 'Maiores arquivos do perfil', en: 'Largest files in your profile' },
        body: {
          pt: 'Grande e antigo não quer dizer descartável: nada vem marcado e o padrão é a Lixeira.',
          en: 'Large and old does not mean disposable: nothing is checked and the default is the Recycle Bin.',
        },
      },
      {
        id: 'b7-rules',
        kind: 'new',
        route: 'settings',
        tab: 'regras',
        area: { pt: 'Configurações › Regras próprias', en: 'Settings › Own rules' },
        title: { pt: 'Regras próprias e perfis de projeto', en: 'Own rules and project profiles' },
        body: {
          pt: 'Pastas que você sabe que são descartáveis. Passam pelas mesmas exclusões e guardas do catálogo: só ampliam, nunca removem uma proteção.',
          en: 'Folders you know are disposable. They go through the same exclusions and guards as the catalog: they only widen, never remove a protection.',
        },
      },
      {
        id: 'b7-monitor',
        kind: 'new',
        route: 'settings',
        tab: 'monitoramento',
        area: { pt: 'Configurações › Monitoramento', en: 'Settings › Monitoring' },
        title: { pt: 'Bandeja, aviso de pouco espaço e varredura agendada', en: 'Tray, low-space alert and scheduled scan' },
        body: {
          pt: 'Só lê: mede o espaço livre e agenda varreduras. Nenhuma limpeza roda sem a sua aprovação.',
          en: 'Read-only: measures free space and schedules scans. No cleanup runs without your approval.',
        },
      },
      {
        id: 'b7-orphans',
        kind: 'new',
        experimental: true,
        route: 'settings',
        tab: 'regras',
        area: { pt: 'Configurações › Sobras de apps', en: 'Settings › App leftovers' },
        title: { pt: 'Sobras de apps desinstalados', en: 'Leftovers of uninstalled apps' },
        body: {
          pt: 'Só no Windows e desligado por padrão: pasta em AppData sem programa no registro de desinstalação e parada há 90+ dias.',
          en: 'Windows only and off by default: AppData folder with no program in the uninstall registry and idle for 90+ days.',
        },
      },
      {
        id: 'b7-fix-exclusion',
        kind: 'fixed',
        area: { pt: 'Plano e Classificação', en: 'Plan and Classification' },
        title: { pt: 'Alvo que contém uma exclusão agora é recusado', en: 'A target that contains an exclusion is now refused' },
        body: {
          pt: 'Antes só se via alvo dentro de uma exclusão. Nenhuma regra embutida dos três catálogos foi afetada.',
          en: 'Before, only targets inside an exclusion were caught. No built-in rule in the three catalogs is affected.',
        },
        fix: {
          target: 'C:\\Windows',
          detail: 'C:\\Windows\\Installer',
          before: { pt: 'Aceito no plano, embora contenha a exclusão', en: 'Accepted in the plan, although it contains the exclusion' },
          after: { pt: 'Recusado: toca a exclusão', en: 'Refused: touches the exclusion' },
        },
      },
      {
        id: 'b7-fix-guard',
        kind: 'fixed',
        area: { pt: 'Execução › guarda final', en: 'Execution › final guard' },
        title: { pt: 'A guarda final recusa alvo que contém pasta protegida', en: 'The final guard refuses a target that contains a protected folder' },
        body: {
          pt: 'Antes só recusava alvo igual à pasta protegida. Alvo dentro dela (como AppData\\Local\\npm-cache) continua permitido.',
          en: 'Before, it only refused a target equal to the protected folder. Targets inside it (such as AppData\\Local\\npm-cache) are still allowed.',
        },
        fix: {
          target: '%USERPROFILE%\\AppData',
          detail: 'AppData\\Local',
          before: { pt: 'Passava pela guarda antes da remoção', en: 'Passed the guard right before removal' },
          after: { pt: 'Recusado: contém a pasta protegida', en: 'Refused: contains the protected folder' },
        },
      },
      {
        id: 'b7-known-orphans',
        kind: 'known',
        area: { pt: 'Sobras de apps', en: 'App leftovers' },
        title: { pt: 'Sobras têm falsos positivos', en: 'Leftovers have false positives' },
        body: {
          pt: 'Saves de jogos e apps que não se registram podem aparecer. Por isso nada vem marcado e o padrão é a Lixeira.',
          en: 'Game saves and apps that do not register may show up. That is why nothing is checked and the default is the Recycle Bin.',
        },
      },
      {
        id: 'b7-known-update',
        kind: 'known',
        area: { pt: 'Atualização automática', en: 'Automatic update' },
        title: { pt: 'Atualização automática não verificada fora do Windows', en: 'Automatic update not verified outside Windows' },
        body: {
          pt: 'AppImage, deb/rpm e macOS ainda não foram testados numa máquina real. Se falhar, baixe o pacote na página da versão no GitHub.',
          en: 'AppImage, deb/rpm and macOS have not been tested on a real machine yet. If it fails, download the package from the release page on GitHub.',
        },
      },
      {
        id: 'b7-known-cli',
        kind: 'known',
        area: { pt: 'Linha de comando', en: 'Command line' },
        title: { pt: 'A CLI ainda não vem nos pacotes', en: 'The CLI is not in the packages yet' },
        body: {
          pt: 'disk-cleanup-cli (survey, classify, execute com aprovação explícita) só compila a partir do código nesta versão.',
          en: 'disk-cleanup-cli (survey, classify, execute with explicit approval) only builds from source in this version.',
        },
      },
    ],
  },
  {
    version: '0.1.0-beta.6',
    date: '2026-11-26',
    headline: { pt: 'Barra de status e fluxo passo a passo', en: 'Status bar and step-by-step flow' },
    summary: {
      pt: 'Aprovação colada no botão, execução guiada e estado vivo no rodapé.',
      en: 'Approval next to the button, guided execution and live state in the footer.',
    },
    items: [
      {
        id: 'b6-statusbar',
        kind: 'new',
        area: { pt: 'Janela', en: 'Window' },
        title: { pt: 'Barra de status no rodapé', en: 'Status bar in the footer' },
        body: { pt: 'Estado vivo, volume, modo e versão; a barra lateral fica só com seções.', en: 'Live state, volume, mode and version; the sidebar keeps only sections.' },
      },
      {
        id: 'b6-plan',
        kind: 'new',
        area: { pt: 'Plano', en: 'Plan' },
        title: { pt: 'Aprovação colada no botão Aprovar', en: 'Approval right under the Approve button' },
        body: { pt: 'Itens por tier recolhidos e plan.json numa gaveta.', en: 'Items grouped by tier, collapsed, and plan.json in a drawer.' },
      },
      {
        id: 'b6-execute',
        kind: 'new',
        area: { pt: 'Execução', en: 'Execution' },
        title: { pt: 'Execução guiada passo a passo', en: 'Step-by-step guided execution' },
        body: { pt: '“Passo k de n” e linha do tempo por tier.', en: '“Step k of n” and a timeline per tier.' },
      },
      {
        id: 'b6-survey',
        kind: 'new',
        route: 'survey',
        area: { pt: 'Varredura', en: 'Survey' },
        title: { pt: 'Cartão ao vivo da varredura', en: 'Live survey card' },
        body: { pt: 'Contadores, tempo e ritmo; sem percentual inventado.', en: 'Counters, time and rate; no made-up percentage.' },
      },
      {
        id: 'b6-theme',
        kind: 'new',
        route: 'settings',
        tab: 'geral',
        area: { pt: 'Configurações', en: 'Settings' },
        title: { pt: 'Troca de tema em círculo', en: 'Circular theme reveal' },
        body: { pt: 'A troca de tema se revela a partir do clique.', en: 'The theme change reveals itself from the click.' },
      },
    ],
  },
]
