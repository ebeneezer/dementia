// The headless plugin does not instantiate Obsidian's template editor.
// The web host lacks these exports in 3.2.0. Fail closed if a future
// converter ever tries to open an editor or issue a network request.
export * from 'obsidian-importer/web/obsidian/index'
class Unavailable {
  constructor(){throw Error('unsupported')}
}
export {Unavailable as ButtonComponent,Unavailable as MarkdownRenderChild,
  Unavailable as MarkdownRenderer,Unavailable as MarkdownView,
  Unavailable as SettingGroup,Unavailable as WorkspaceLeaf}
export function requestUrl(){throw Error('offline')}
