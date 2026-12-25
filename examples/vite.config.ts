import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

const here = import.meta.dirname

/**
 * Mesure d'audience des démos publiées : la même balise que la vitrine (`site/template.html`),
 * bandeau de consentement compris. Au build seulement : ni le dev local, ni la source des
 * exemples, que des lecteurs recopient, ne doivent alimenter ces statistiques.
 *
 * `hero` en est exclue : la vitrine l'encadre et compte déjà la visite. Une balise de plus
 * y afficherait un second bandeau et doublerait chaque page vue.
 */
const audience: Plugin = {
  name: 'panels-examples-audience',
  apply: 'build',
  transformIndexHtml: (_html, { path }) =>
    path.startsWith('/hero/')
      ? []
      : [
          {
            tag: 'script',
            attrs: {
              defer: true,
              src: 'https://www.pasquelin.com/shared/consent.v1.js',
              'data-ga': 'G-SZ5H3MS3D4',
            },
            injectTo: 'head',
          },
        ],
}

/**
 * Les cinq démos, bâties comme un site multipages.
 *
 * La vitrine n'en fait plus partie : elle est du HTML rendu par `site/build.mjs`, une fois
 * par langue. Ce qui reste ici tourne pour de bon — dont `hero`, le chassis que la vitrine
 * embarque dans son cadre.
 *
 * La sortie va dans `examples/dist`, que `site/build.mjs` recopie sous `_site/examples/`
 * d'après `repo.config.json` : ce fichier n'a donc rien à savoir de l'arborescence publiée.
 */
export default defineConfig(({ command }) => ({
  root: here,
  // GitHub Pages sert un site de projet sous le nom du dépôt, et les démos sous `examples/`.
  // Lu depuis la config plutôt qu'écrit ici, un `pnpm dev` sert toujours depuis la racine.
  base: command === 'build' ? '/panels/examples/' : '/',
  plugins: [react(), audience],
  // La source, pas le build : un exemple est aussi la façon dont la librairie se développe,
  // et un `dist` entre les deux impose un build avant de voir le moindre changement.
  resolve: {
    alias: {
      '@pasquelin/panels/styles.css': resolve(here, '../src/styles/panels.css'),
      '@pasquelin/panels/dockview': resolve(here, '../src/dockview/index.ts'),
      '@pasquelin/panels': resolve(here, '../src/index.ts'),
    },
  },
  build: {
    outDir: resolve(here, 'dist'),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        hero: resolve(here, 'hero/index.html'),
        minimal: resolve(here, 'minimal/index.html'),
        router: resolve(here, 'router/index.html'),
        dockview: resolve(here, 'dockview/index.html'),
        theme: resolve(here, 'theme/index.html'),
      },
    },
  },
  // `site/tokens.css` est importé par `examples/src/demo.css` et vit hors du root de Vite :
  // une seule palette pour la page et pour le chassis qu'elle encadre, plutôt que deux
  // copies à retoucher ensemble.
  server: { port: 5180, fs: { allow: [resolve(here, '..')] } },
}))
