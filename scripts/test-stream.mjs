// Test radio stream for the platform smoke tests (no dependencies).
// Plays e2e/fixtures/tone.mp3 in a loop at its own bit rate, with `icy-metaint` and a
// `StreamTitle` that changes every few seconds. Counts the bytes it has sent.
//   node scripts/test-stream.mjs [port] [host]   (defaults 8765, 127.0.0.1)
//   GET /stream   the audio (ICY metadata when the client sends `Icy-MetaData: 1`)
//   GET /status   {"bytes":…,"connections":…,"title":"…"} as JSON
// tone.mp3 is a 4 s, 440 Hz sine tone (mono, 22.05 kHz, 32 kbit/s) generated with
//   ffmpeg -f lavfi -i "sine=frequency=440:duration=4" -ac 1 -ar 22050 -b:a 32k \
//     -map_metadata -1 -id3v2_version 0 -write_xing 0 e2e/fixtures/tone.mp3
// It is synthetic and not subject to any license (CC0).
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

const MP3 = readFileSync(fileURLToPath(new URL('../e2e/fixtures/tone.mp3', import.meta.url)));
const BYTES_PER_SECOND = 4000; // 32 kbit/s
const META_INT = 4000; // one metadata block per second of audio
const TICK_MS = 250;
const BURST = 16000; // sent at once so playback starts quickly
const TITLE_EVERY = 5; // metadata blocks per title

const port = Number(process.argv[2] ?? 8765);
const host = process.argv[3] ?? '127.0.0.1';
let totalBytes = 0;
let connections = 0;
let titleNumber = 1;
const title = () => `Test Title ${titleNumber}`;

/** One ICY metadata block: a length byte (in 16-byte units) and the zero-padded text. */
function metadataBlock(text) {
  const body = Buffer.from(`StreamTitle='${text}';`, 'utf8');
  const units = Math.ceil(body.length / 16);
  const block = Buffer.alloc(1 + units * 16);
  block[0] = units;
  body.copy(block, 1);
  return block;
}

function serveStream(res, wantsMetadata) {
  const headers = { 'Content-Type': 'audio/mpeg', 'icy-name': 'SysRadio test stream' };
  if (wantsMetadata) headers['icy-metaint'] = String(META_INT);
  res.writeHead(200, headers);
  connections++;
  let position = 0; // into the MP3
  let untilMeta = META_INT;
  let blocks = 0;
  let sent = 0;
  const send = (size) => {
    while (size > 0) {
      const take = Math.min(size, wantsMetadata ? untilMeta : size, MP3.length - position);
      const chunk = MP3.subarray(position, position + take);
      res.write(chunk);
      totalBytes += chunk.length;
      sent += chunk.length;
      position = (position + take) % MP3.length;
      size -= take;
      if (wantsMetadata) {
        untilMeta -= take;
        if (untilMeta === 0) {
          untilMeta = META_INT;
          if (++blocks % TITLE_EVERY === 0) titleNumber++;
          const block = metadataBlock(title());
          res.write(block);
          totalBytes += block.length;
        }
      }
    }
  };
  send(BURST);
  const timer = setInterval(() => send((BYTES_PER_SECOND * TICK_MS) / 1000), TICK_MS);
  res.on('close', () => {
    clearInterval(timer);
    connections--;
    console.log(`connection closed after ${sent} audio bytes (total ${totalBytes})`);
  });
}

createServer((req, res) => {
  const path = new URL(req.url ?? '/', 'http://localhost').pathname;
  if (path === '/status') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ bytes: totalBytes, connections, title: title() }));
    return;
  }
  serveStream(res, req.headers['icy-metadata'] === '1');
}).listen(port, host, () => console.log(`test stream on http://${host}:${port}/stream`));
