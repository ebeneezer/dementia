import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tauri from './src-tauri/tauri.conf.json' with { type: 'json' }

// Use Tauri's Android version code as the shared preview build number.
const [major, minor, patch] = tauri.version.split(/[-+]/)[0].split('.').map(Number)
const { android } = tauri.bundle
const buildNumber = 'versionCode' in android ? android.versionCode : major * 1_000_000 + minor * 1_000 + patch

export default defineConfig({
  plugins: [react()],
  define: {
    'import.meta.env.VITE_BUILD_NUMBER': JSON.stringify(String(buildNumber)),
    'import.meta.env.VITE_DESKTOP_READER': JSON.stringify(['macos','windows'].includes(process.env.TAURI_ENV_PLATFORM??'')),
  },
  server: { port: 5173, strictPort: true },
  build: {
    target: 'es2022',
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [{ name: 'editor', test: /node_modules\/(?:@tiptap|prosemirror-)/ }],
        },
      },
    },
  },
})
