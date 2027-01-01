// Turndown selects its HTML parser during module initialization, before
// the Obsidian host installs the remaining DOM extensions.
import {DOMParser} from 'linkedom'
self.window={DOMParser}
