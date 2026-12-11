// Dev-only helper for tools/mixamo-convert.html: saves converted .glb files into assets/models/chars.
// Listens on 127.0.0.1 only and accepts only plain file names ending in .glb.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../assets/models/chars');
const PORT = 8767;

http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', 'http://localhost:8766');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.end();
  const name = new URL(req.url, 'http://x').searchParams.get('name') || '';
  if (req.method !== 'POST' || !/^[a-z0-9_-]+\.glb$/.test(name)) { res.statusCode = 400; return res.end('bad request'); }
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const buf = Buffer.concat(chunks);
    fs.writeFileSync(path.join(OUT, name), buf);
    console.log('saved', name, buf.length);
    res.end(String(buf.length));
  });
}).listen(PORT, '127.0.0.1', () => console.log('save server on', PORT));
