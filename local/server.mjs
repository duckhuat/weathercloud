// May chu chay thu tren may ca nhan: phuc vu giao dien va API /weather.
// Dung chung logic voi AWS Lambda (src/core.mjs), chi khac noi luu cache.
//   npm start   -> goi Open-Meteo that (can Internet)
//   npm run demo -> dung du lieu mau, chay duoc khi khong co mang
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHandler } from '../src/core.mjs';
import { makeOpenMeteoResponse } from '../fixtures/openmeteo.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 3000;
const USE_FIXTURE = process.argv.includes('--fixture');

const FILES = {
  '/': ['web/index.html', 'text/html; charset=utf-8'],
  '/index.html': ['web/index.html', 'text/html; charset=utf-8'],
  '/app.js': ['web/app.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['web/style.css', 'text/css; charset=utf-8']
};

// Bo nho dem trong RAM (tren AWS thay bang DynamoDB).
const memory = new Map();
const store = {
  async get(key) { return memory.get(key) ?? null; },
  async put(key, payload, expiresAt) { memory.set(key, { payload, expiresAt }); }
};

async function fetchJson(url) {
  if (USE_FIXTURE) {
    const p = new URL(url).searchParams;
    return makeOpenMeteoResponse(
      { lat: Number(p.get('latitude')), lon: Number(p.get('longitude')) });
  }
  const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error('Open-Meteo tra ve ma ' + res.status);
  return res.json();
}

const handler = createHandler({ store, fetchJson });

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  let status = 200;
  try {
    if (url.pathname === '/weather') {
      const result = await handler({
        queryStringParameters: Object.fromEntries(url.searchParams)
      });
      status = result.statusCode;
      res.writeHead(status, result.headers);
      res.end(result.body);
    } else if (url.pathname === '/config.js') {
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' });
      res.end("window.API_URL = '/weather';");
    } else if (FILES[url.pathname]) {
      const [file, type] = FILES[url.pathname];
      res.writeHead(200, { 'Content-Type': type });
      res.end(await readFile(path.join(ROOT, file)));
    } else {
      status = 404;
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Không tìm thấy');
    }
  } catch (e) {
    status = 500;
    console.error(e);
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Lỗi máy chủ');
  }
  console.log(req.method + ' ' + req.url + ' -> ' + status);
});

server.listen(PORT, () => {
  console.log('WeatherCloud VN chạy tại http://localhost:' + PORT
    + (USE_FIXTURE ? '  [chế độ demo: dữ liệu mẫu]' : '  [dữ liệu Open-Meteo]'));
});
