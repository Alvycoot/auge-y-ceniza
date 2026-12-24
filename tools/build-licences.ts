/**
 * Genera los créditos a partir de lo que el juego usa de verdad.
 *
 *   npm run licencias
 *
 * Escribe `public/licencias.txt` (viaja con el juego) y `docs/LICENCIAS.md`.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import civilizaciones from '../src/data/civilizaciones.json' with { type: 'json' }
import creditos from '../src/data/creditos.json' with { type: 'json' }
import juego from '../src/data/juego.json' with { type: 'json' }
import materiales from '../src/data/materiales.json' with { type: 'json' }

const root = new URL('../', import.meta.url)
const read = (path: string) => readFileSync(new URL(path, root), 'utf8').replaceAll('\r\n', '\n')

interface Library {
  name: string
  version: string
  license: string
  /** Dónde está su código: la licencia de bitECS (MPL 2.0) obliga a decirlo. */
  source: string
  text: string
}

/** Todo lo que acaba dentro del juego: dependencias directas y las que arrastran. */
function libraries(): Library[] {
  const lock = JSON.parse(read('package-lock.json')) as { packages: Record<string, { version?: string; dev?: boolean; optional?: boolean; license?: string }> }
  return Object.entries(lock.packages)
    .filter(([path, info]) => path.startsWith('node_modules/') && !info.dev && !info.optional)
    .map(([path, info]) => {
      const file = ['LICENSE', 'LICENSE.md', 'license', 'LICENSE.txt'].map((name) => `${path}/${name}`).find((name) => existsSync(new URL(name, root)))
      if (!file) throw new Error(`No encuentro la licencia de ${path}`)
      const { repository } = JSON.parse(read(`${path}/package.json`)) as { repository?: { url: string } }
      const source = repository?.url.replace(/^git\+/, '').replace(/^git:/, 'https:').replace(/\.git$/, '')
      if (!source) throw new Error(`No encuentro el código de ${path}`)
      return { name: path.slice('node_modules/'.length), version: info.version ?? '', license: info.license ?? '', source, text: read(file).trim() }
    })
}

export function buildLicences(): { txt: string; md: string } {
  const libs = libraries()
  const textures = Object.values(materiales.texturas)
  const fonts = libs.filter((lib) => lib.name.startsWith('@fontsource/'))
  const code = libs.filter((lib) => !lib.name.startsWith('@fontsource/'))
  const rule = '='.repeat(72)

  const txt = [
    `${juego.nombre}: ${juego.edicion}`.toUpperCase(),
    'CRÉDITOS Y LICENCIAS',
    '',
    'MODELOS',
    ...creditos.modelos.map((m) => `- ${m.nombre}, de ${m.autor}. ${m.licencia}. ${m.web}\n  ${m.uso}`),
    '',
    `TEXTURAS (${creditos.texturas.autoría}, ${creditos.texturas.licencia})`,
    creditos.texturas.uso,
    ...textures.map((t) => `- ${t.nombre}, de ${t.autor}. https://polyhaven.com/a/${t.id}`),
    '',
    'CC0 1.0 significa dominio público: https://creativecommons.org/publicdomain/zero/1.0/deed.es',
    '',
    'MÚSICA',
    'Compuesta y tocada por código para este juego, sin grabaciones ni sonidos de nadie.',
    ...Object.values(civilizaciones).map(({ nombre, musica }) => `- ${nombre}: ${musica}`),
    '',
    'SONIDOS',
    'Golpes, avisos, pájaros y viento: fabricados por código para este juego, sin grabaciones de nadie.',
    '',
    'TIPOGRAFÍAS Y PROGRAMAS',
    ...libs.map((lib) => `- ${lib.name} ${lib.version} (${lib.license}). Código: ${lib.source}`),
    '',
    'Sus licencias completas:',
    ...libs.flatMap((lib) => ['', rule, `${lib.name} ${lib.version}`, rule, '', lib.text]),
    '',
  ].join('\n')

  const md = [
    '# Créditos y licencias',
    '',
    'Este archivo se genera solo con `npm run licencias`. El juego publicado incluye además [`licencias.txt`](../public/licencias.txt), con los textos completos.',
    '',
    '## Modelos',
    '',
    '| Paquete | Autoría | Licencia | Para qué se usa |',
    '| --- | --- | --- | --- |',
    ...creditos.modelos.map((m) => `| [${m.nombre}](${m.web}) | ${m.autor} | ${m.licencia} | ${m.uso} |`),
    '',
    'Los robles, palmeras, cactus, minas, ruinas y demás modelos están hechos por código en `src/render/models.ts`. Los cultivos, los andamios y la bandera de reunión, en `src/render/buildings`. Los caballos, la catapulta y el equipo propio de las unidades, en `tools/units`. Todos los edificios de las tres civilizaciones, en `tools/buildings`.',
    '',
    '## Música',
    '',
    'Compuesta y tocada por código en `tools/music`, sin grabaciones ni sonidos de nadie. Es propia de este juego:',
    '',
    ...Object.entries(civilizaciones).map(([civ, { nombre, musica }]) => `- ${nombre}: ${musica} Está en \`musica-${civ}.mp3\`.`),
    '',
    '## Sonidos',
    '',
    'Golpes, avisos, pájaros y viento salen de las recetas de `tools/sounds`, sin grabaciones de nadie. Van todos en `sonidos.mp3`.',
    '',
    '## Texturas',
    '',
    `Proceden de [${creditos.texturas.autoría}](${creditos.texturas.web}), con licencia ${creditos.texturas.licencia}. ${creditos.texturas.uso}`,
    '',
    '| Superficie | Textura | Autoría |',
    '| --- | --- | --- |',
    ...Object.entries(materiales.texturas).map(([layer, t]) => `| ${layer} | [${t.nombre}](https://polyhaven.com/a/${t.id}) | ${t.autor} |`),
    '',
    '## Tipografías',
    '',
    '| Paquete | Versión | Licencia |',
    '| --- | --- | --- |',
    ...fonts.map((lib) => `| [${lib.name}](${lib.source}) | ${lib.version} | ${lib.license} |`),
    '',
    '## Programas que van dentro del juego',
    '',
    '| Paquete | Versión | Licencia |',
    '| --- | --- | --- |',
    ...code.map((lib) => `| [${lib.name}](${lib.source}) | ${lib.version} | ${lib.license} |`),
    '',
  ].join('\n')

  return { txt, md }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { txt, md } = buildLicences()
  writeFileSync(new URL('public/licencias.txt', root), txt)
  writeFileSync(new URL('docs/LICENCIAS.md', root), md)
  console.log('Escritos public/licencias.txt y docs/LICENCIAS.md')
}
