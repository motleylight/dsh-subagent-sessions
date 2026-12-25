import { build } from 'esbuild'
import { readFile, readdir, writeFile } from 'node:fs/promises'

await build({ entryPoints: ['src/host.js'], platform: 'node', format: 'esm', bundle: true, minify: true, outfile: 'index.js' })
const { metafile } = await build({
  entryPoints: ['src/sidebar.js'], bundle: true, format: 'iife', loader: { '.css': 'text' },
  outfile: 'client.js', charset: 'utf8', minify: true, metafile: true,
})

// Include notices only for third-party modules bundled in the offline client.
const packages = new Set()
for (const path of Object.keys(metafile.inputs)) {
  const match = path.match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//)
  if (match) packages.add(match[1])
}
const notices = []
for (const dir of [...packages].sort()) {
  const { name, version } = JSON.parse(await readFile(dir + '/package.json', 'utf8'))
  const license = (await readdir(dir)).find(name => /^license(\.|$)/i.test(name))
  if (!license) throw new Error('Missing license for ' + name)
  notices.push(name + ' ' + version + '\n' + (await readFile(dir + '/' + license, 'utf8')).trim())
}
await writeFile('LICENSE.markdown.txt', notices.join('\n\n') + '\n')
