const R = 'packages'
const internals = `^${R}/[^/]+/[^/]+/`

module.exports = {
  forbidden: [
    {
      name: 'entrypoint-boundary-from-app', severity: 'error',
      from: { pathNot: `^${R}/` }, to: { path: internals },
    },
    {
      name: 'entrypoint-boundary-across-packages', severity: 'error',
      from: { path: `^${R}/([^/]+)/`, pathNot: `^${R}/[^/]+/tests/` },
      to: { path: internals, pathNot: `^${R}/$1/` },
    },
    {
      name: 'tests-through-entrypoints', severity: 'error',
      from: { path: `^${R}/([^/]+)/tests/` },
      to: { path: internals, pathNot: `^${R}/$1/tests/` },
    },
    {
      name: 'tests-folder-is-private', severity: 'error',
      from: { pathNot: `^(${R}/[^/]+/tests/|tests/)` },
      to: { path: `^(${R}/[^/]+/tests/|tests/)` },
    },
    {
      name: 'no-circular', severity: 'error', from: {}, to: { circular: true },
    },
    {
      name: 'browser-cannot-import-server', severity: 'error',
      from: { path: '^(app/|packages/)', pathNot: '^packages/[^/]+-server/' },
      to: { path: '^(server/|packages/[^/]+-server/)' },
    },
    {
      name: 'browser-cannot-import-node', severity: 'error',
      from: { path: '^(app/|shared/|packages/)', pathNot: '^packages/[^/]+-server/' },
      to: { dependencyTypes: ['core'] },
    },
    {
      name: 'server-cannot-import-browser', severity: 'error',
      from: { path: '^(server/|packages/[^/]+-server/)' },
      to: { path: '^(app/|packages/[^/]+-client/)' },
    },
    {
      name: 'contracts-have-no-runtime-dependencies', severity: 'error',
      from: { path: '^shared/' }, to: { pathNot: '^shared/' },
    },
    {
      name: 'packages-cannot-import-app-entrypoints', severity: 'error',
      from: { path: '^packages/' }, to: { path: '^(app/|server/)' },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    tsConfig: { fileName: '.nuxt/tsconfig.app.json' },
    tsPreCompilationDeps: true,
    enhancedResolveOptions: { extensions: ['.ts', '.tsx', '.js', '.jsx', '.json', '.vue'] },
  },
}
