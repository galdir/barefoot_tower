import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const ASSETS_DIR = path.join(DIST_DIR, 'assets');
const PAGES_BASE = '/barefoot_tower/';

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function collectMatches(text, pattern) {
  const results = [];
  let match;
  while ((match = pattern.exec(text)) !== null) {
    results.push(match[1]);
  }
  return results;
}

function readDistIndexHtml() {
  const indexPath = path.join(DIST_DIR, 'index.html');
  assert.ok(existsSync(indexPath), 'dist/index.html deve existir após npm run build');
  return readFileSync(indexPath, 'utf-8');
}

function listDistFiles(extension) {
  return readdirSync(ASSETS_DIR).filter((file) => file.endsWith(extension));
}

function extractHtmlAssetRefs(html) {
  return collectMatches(html, /\b(?:src|href)\s*=\s*["']([^"']+)["']/gi).filter(
    (ref) => !ref.startsWith('data:'),
  );
}

function extractRelativeJsImports(code) {
  return collectMatches(code, /(?:\bfrom\s*|import\s*\(\s*|import\s+)["'](\.[^"']+\.js)["']/g);
}

async function startSubdirServer() {
  const resolvedRoot = path.resolve(DIST_DIR);

  const server = createServer((req, res) => {
    const reqPath = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
    if (!reqPath.startsWith(PAGES_BASE)) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }

    let relative = reqPath.slice(PAGES_BASE.length);
    if (relative === '' || relative.endsWith('/')) {
      relative += 'index.html';
    }

    const filePath = path.resolve(resolvedRoot, relative);
    if (!filePath.startsWith(resolvedRoot) || !existsSync(filePath)) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }

    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': CONTENT_TYPES[ext] ?? 'application/octet-stream' });
    res.end(readFileSync(filePath));
  });

  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  return {
    url: `http://127.0.0.1:${port}${PAGES_BASE}`,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

describe('Distribuição GitHub Pages (dist/)', () => {
  it('usa apenas caminhos relativos compatíveis com subdiretório em dist/index.html', () => {
    const html = readDistIndexHtml();
    const refs = extractHtmlAssetRefs(html);
    assert.ok(refs.length >= 2, 'dist/index.html deve referenciar script e CSS');

    for (const ref of refs) {
      assert.equal(ref.startsWith('/'), false, `Referência não pode ser absoluta na raiz: ${ref}`);
      assert.equal(
        /^https?:\/\//i.test(ref),
        false,
        `Recurso de jogo não deve depender de origem externa: ${ref}`,
      );
      const target = path.resolve(DIST_DIR, ref);
      assert.ok(existsSync(target), `Arquivo referenciado ausente em dist/: ${ref}`);
    }
  });

  it('serve index.html, recursos, CSS e chunks dinâmicos sob /barefoot_tower/ sem 404', async () => {
    const server = await startSubdirServer();
    try {
      const indexRes = await fetch(server.url);
      assert.equal(indexRes.status, 200);
      const html = await indexRes.text();
      assert.match(html, /Barefoot Tower/);
      assert.match(html, /<div id="app"><\/div>/);

      const refs = extractHtmlAssetRefs(html);
      for (const ref of refs) {
        const assetUrl = new URL(ref, server.url).toString();
        assert.ok(assetUrl.startsWith(server.url));
        const res = await fetch(assetUrl);
        assert.equal(res.status, 200, `Falha ao carregar ${assetUrl}`);
        const body = await res.arrayBuffer();
        assert.ok(body.byteLength > 0);
      }

      const assetsBaseUrl = new URL('assets/', server.url).toString();
      const checked = new Set();

      for (const file of listDistFiles('.js')) {
        const code = readFileSync(path.join(ASSETS_DIR, file), 'utf-8');
        for (const relImport of extractRelativeJsImports(code)) {
          const importUrl = new URL(relImport, assetsBaseUrl).toString();
          if (checked.has(importUrl)) continue;
          checked.add(importUrl);
          assert.ok(importUrl.startsWith(server.url));
          const res = await fetch(importUrl);
          assert.equal(res.status, 200, `Falha ao carregar chunk ${importUrl} importado por ${file}`);
        }
      }

      for (const file of listDistFiles('.css')) {
        const css = readFileSync(path.join(ASSETS_DIR, file), 'utf-8');
        for (const rawUrl of collectMatches(css, /url\(\s*["']?([^"')]+)["']?\s*\)/gi)) {
          if (rawUrl.startsWith('data:')) continue;
          const assetUrl = new URL(rawUrl, assetsBaseUrl).toString();
          assert.ok(assetUrl.startsWith(server.url), `CSS aponta fora do subdiretório: ${rawUrl}`);
          const res = await fetch(assetUrl);
          assert.equal(res.status, 200, `Falha ao carregar recurso CSS ${assetUrl}`);
        }
      }
    } finally {
      await server.close();
    }
  });

  it('exclui controles de diagnóstico e não referencia Render ou WebSocket na versão pública', () => {
    const html = readDistIndexHtml();
    assert.doesNotMatch(html, /dev-debug-btn|Alternar FPS|debug-overlay/i);

    const jsFiles = listDistFiles('.js');
    assert.ok(jsFiles.length > 0);

    for (const file of jsFiles) {
      const code = readFileSync(path.join(ASSETS_DIR, file), 'utf-8');
      assert.doesNotMatch(
        code,
        /dev-debug-btn|Alternar FPS e colisões|debug-overlay/i,
        `Controle de diagnóstico encontrado em ${file}`,
      );
      assert.doesNotMatch(
        code,
        /render\.com|WebSocket/i,
        `Dependência de servidor/rede encontrada em ${file}`,
      );
    }

    const appChunk = jsFiles.find((file) => file.startsWith('index-'));
    assert.ok(appChunk, 'Chunk principal index-*.js deve existir');
    const appCode = readFileSync(path.join(ASSETS_DIR, appChunk), 'utf-8');
    assert.doesNotMatch(appCode, /["']Debug["']/);
    assert.doesNotMatch(appCode, /["']F3["']/);
  });
});
