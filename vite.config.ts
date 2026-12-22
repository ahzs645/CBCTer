import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { cp, mkdir, readdir, rm } from 'node:fs/promises';
import { basename, extname, join, resolve } from 'node:path';
import { defineConfig, loadEnv, type Plugin } from 'vite';

/** Must match SW_VERSION_PLACEHOLDER in src/lib/pwa/swCache.ts. */
const SW_VERSION_PLACEHOLDER = '__CBCTER_SW_VERSION__';

/**
 * Stamps sw.js with a hash of everything else the build emitted (file names
 * carry content hashes) plus the worker's own code. Any change to the app
 * makes sw.js byte-different, so browsers install the new worker, which
 * caches under a new name and deletes the old caches on activate.
 */
function serviceWorkerVersion(): Plugin {
  return {
    name: 'service-worker-version',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const sw = bundle['sw.js'];
      if (!sw || sw.type !== 'chunk') return;
      const hash = createHash('sha256');
      for (const fileName of Object.keys(bundle).sort()) {
        if (fileName === 'sw.js' || fileName === 'asset-manifest.json')
          continue;
        const item = bundle[fileName];
        hash.update(fileName);
        // index.html and other unhashed files change without changing name.
        if (item.type === 'asset' && !/-[\w-]{8,}\.\w+$/.test(fileName))
          hash.update(item.source);
      }
      hash.update(sw.code);
      const version = hash.digest('hex').slice(0, 12);
      if (!sw.code.includes(SW_VERSION_PLACEHOLDER))
        this.error('sw.js lost its version placeholder.');
      sw.code = sw.code.replaceAll(SW_VERSION_PLACEHOLDER, version);
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', 'VITE_');
  const base = env.VITE_BASE_PATH || '/';

  // Cross-origin isolation enables SharedArrayBuffer, which onnxruntime-web
  // needs for multi-threaded wasm. The DentalSegmentator nnU-Net runs on the
  // wasm EP (its 3D ConvTranspose is unsupported by the WebGPU EP), so threads
  // are what make full-volume inference ~1 min instead of several. `credentialless`
  // keeps cross-origin no-cors subresources working. Production hosting must send
  // these same headers for threads to be available.
  const coiHeaders = {
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Embedder-Policy': 'credentialless',
  };

  let outDir = resolve('dist');

  return {
    base,
    server: { headers: coiHeaders },
    preview: { headers: coiHeaders },
    build: {
      copyPublicDir: false,
      manifest: 'asset-manifest.json',
      rollupOptions: {
        input: {
          app: 'index.html',
          'service-worker': 'src/sw.ts',
        },
        output: {
          entryFileNames: (chunkInfo) =>
            chunkInfo.name === 'service-worker'
              ? 'sw.js'
              : 'assets/[name]-[hash].js',
        },
      },
    },
    plugins: [
      react(),
      tailwindcss(),
      serviceWorkerVersion(),
      {
        // Dev only: serve the onnxruntime-web WASM runtime at `${base}ort/`
        // straight from node_modules. In `vite dev` these files can't live in
        // /public — Vite refuses to let ORT dynamically import the .mjs glue
        // from a public path ("should not be imported from source code"). A
        // pre-middleware (registered in the hook body, before Vite's internal
        // handlers) sidesteps that by streaming the raw file. The build path
        // uses public/ort via `npm run stage:ort` instead.
        name: 'serve-ort-wasm-dev',
        apply: 'serve',
        configureServer(server) {
          const ortDir = resolve('node_modules/onnxruntime-web/dist');
          server.middlewares.use((req, res, next) => {
            const match = (req.url ?? '').match(/\/ort\/([^?]+)/);
            if (!match) return next();
            const file = basename(match[1]);
            const filePath = join(ortDir, file);
            if (!existsSync(filePath)) return next();
            res.setHeader(
              'Content-Type',
              extname(file) === '.wasm'
                ? 'application/wasm'
                : 'text/javascript',
            );
            // This pre-middleware bypasses Vite's `server.headers`, so the COI
            // headers must be set here too. The page is cross-origin-isolated, so
            // ORT's threaded pthread module-worker (ort-wasm-simd-threaded.jsep.mjs)
            // is rejected (HTTP 503) unless this worker script also carries COOP+COEP
            // — which silently hangs InferenceSession.create. See yolo-worker-coi-503.
            for (const [key, value] of Object.entries(coiHeaders)) {
              res.setHeader(key, value);
            }
            createReadStream(filePath).on('error', next).pipe(res);
          });
        },
      },
      {
        // Public assets are copied manually so large linked DICOM samples
        // can be excluded from production builds.
        name: 'copy-public-without-linked-dicoms',
        apply: 'build',
        // `--outDir` places the build inside another app (see docs/embedding.md).
        configResolved(config) {
          outDir = resolve(config.build.outDir);
        },
        async closeBundle() {
          const publicDir = resolve('public');

          await mkdir(outDir, { recursive: true });
          for (const entry of await readdir(publicDir)) {
            if (entry === 'sample-dicom') {
              await rm(join(outDir, entry), { force: true, recursive: true });
              continue;
            }

            await cp(join(publicDir, entry), join(outDir, entry), {
              dereference: false,
              force: true,
              recursive: true,
            });
          }
        },
      },
    ],
  };
});
