import { build } from 'esbuild'
import { mkdir, cp, copyFile } from 'node:fs/promises'
await mkdir('dist', { recursive: true })
await cp('public', 'dist', { recursive: true })
await copyFile(
  'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  'dist/inter.woff2',
)
await build({
  entryPoints: ['src/main.jsx'],
  outdir: 'dist',
  bundle: true,
  external: ['/inter.woff2'],
  minify: true,
  jsx: 'automatic',
  target: 'es2022',
  define: { 'process.env.NODE_ENV': '"production"' },
  logLevel: 'info',
})
