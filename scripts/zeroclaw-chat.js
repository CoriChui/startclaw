// Usage: node zeroclaw-chat.js "your message here" [port]
const http = require('http');
const crypto = require('crypto');

const message = process.argv[2] || 'Hello';
const port = process.argv[3] || 55070;

const key = crypto.randomBytes(16).toString('base64');
const req = http.request({
  hostname: 'localhost',
  port,
  path: '/ws/chat',
  method: 'GET',
  headers: {
    Upgrade: 'websocket',
    Connection: 'Upgrade',
    'Sec-WebSocket-Key': key,
    'Sec-WebSocket-Version': '13',
  },
});

/** Build a masked WebSocket text frame (handles any payload size). */
function buildFrame(data) {
  const buf = Buffer.from(data);
  const mask = crypto.randomBytes(4);
  let header;

  if (buf.length < 126) {
    header = Buffer.alloc(6);
    header[0] = 0x81;
    header[1] = 0x80 | buf.length;
    mask.copy(header, 2);
  } else if (buf.length < 65536) {
    header = Buffer.alloc(8);
    header[0] = 0x81;
    header[1] = 0x80 | 126;
    header.writeUInt16BE(buf.length, 2);
    mask.copy(header, 4);
  } else {
    header = Buffer.alloc(14);
    header[0] = 0x81;
    header[1] = 0x80 | 127;
    header.writeBigUInt64BE(BigInt(buf.length), 2);
    mask.copy(header, 10);
  }

  const masked = Buffer.alloc(buf.length);
  for (let i = 0; i < buf.length; i++) masked[i] = buf[i] ^ mask[i % 4];
  return Buffer.concat([header, masked]);
}

req.on('upgrade', (_res, socket) => {
  // Send message
  socket.write(buildFrame(JSON.stringify({ type: 'message', content: message })));

  // Accumulate TCP chunks — frames may span multiple data events
  let pending = Buffer.alloc(0);

  socket.on('data', (chunk) => {
    pending = Buffer.concat([pending, chunk]);

    while (pending.length >= 2) {
      const byte2 = pending[1];
      const masked = (byte2 & 0x80) !== 0;
      let payloadLen = byte2 & 0x7f;
      let headerLen = 2;

      if (payloadLen === 126) {
        if (pending.length < 4) return; // wait for more data
        payloadLen = pending.readUInt16BE(2);
        headerLen = 4;
      } else if (payloadLen === 127) {
        if (pending.length < 10) return;
        payloadLen = Number(pending.readBigUInt64BE(2));
        headerLen = 10;
      }

      if (masked) headerLen += 4;
      const totalLen = headerLen + payloadLen;
      if (pending.length < totalLen) return; // incomplete frame, wait

      const payload = pending.slice(headerLen, totalLen).toString();
      pending = pending.slice(totalLen);

      try {
        const msg = JSON.parse(payload);
        if (msg.type === 'chunk') process.stdout.write(msg.content || '');
        if (msg.type === 'tool_call') process.stdout.write(`\n[tool: ${msg.name}] `);
        if (msg.type === 'tool_result') process.stdout.write(' ✓\n');
        if (msg.type === 'done') {
          console.log('\n---DONE---');
          console.log(msg.full_response);
          socket.end();
          process.exit(0);
        }
        if (msg.type === 'error') {
          console.error('ERROR:', msg.content || msg.message);
          socket.end();
          process.exit(1);
        }
      } catch {
        // partial JSON or non-JSON frame
      }
    }
  });

  socket.on('end', () => process.exit(0));
  socket.on('error', () => process.exit(1));
});

req.on('error', (e) => {
  console.error('Connection failed:', e.message);
  process.exit(1);
});
req.end();
setTimeout(() => {
  console.log('\n---TIMEOUT---');
  process.exit(1);
}, 300000);
