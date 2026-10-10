const esbuild = require('esbuild');
const loader = require('@luckycatfactory/esbuild-graphql-loader').default;

// The yargs library has conflicts with the node version preferred by this project
//const yargs = require('yargs/yargs')
//const { hideBin } = require('yargs/helpers')
//const argv = yargs(hideBin(process.argv)).argv

esbuild
  .build({
    entryPoints: ['server/index.js'],
    platform: 'node',
    bundle: true,
    metafile: true,
    target: 'node22',
    outfile: 'dist/bundle.js',
    external: ['pg-native'],
    plugins: [
      loader({
        filterRegex: /\.(gql|graphql)$/,
      }),
    ],
  })
  .then(result => require('fs').writeFileSync('dist/metafile.json', JSON.stringify(result.metafile, null, 2)))
  .catch((e) => {
    console.error(e.message)
    process.exit(1)
  });
