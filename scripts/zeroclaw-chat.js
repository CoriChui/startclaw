// Usage: node zeroclaw-chat.js "your message here"
const http = require('http');
const crypto = require('crypto');

const message = process.argv[2] || 'Hello';
const port = process.argv[3] || 55070;

// Manual WebSocket handshake using raw HTTP
const key = crypto.randomBytes(16).toString('base64');
const options = {
  hostname: 'localhost',
  port: port,
  path: '/ws/chat',
  method: 'GET',
  headers: {
    'Upgrade': 'websocket',
    'Connection': 'Upgrade',
    'Sec-WebSocket-Key': key,
    'Sec-WebSocket-Version': '13',
  }
};

const req = http.request(options);
req.on('upgrade', (res, socket) => {
  // Send message
  const payload = JSON.stringify({ type: 'message', content: message });
  const buf = Buffer.from(payload);
  const mask = crypto.randomBytes(4);
  const frame = Buffer.alloc(2 + 4 + buf.length);
  frame[0] = 0x81; // text frame, fin
  frame[1] = 0x80 | buf.length; // masked + length
  mask.copy(frame, 2);
  for (let i = 0; i < buf.length; i++) {
    frame[6 + i] = buf[i] ^ mask[i % 4];
  }
  socket.write(frame);

  // Read response
  let fullData = '';
  socket.on('data', (data) => {
    // Simple WebSocket frame parser
    let offset = 0;
    while (offset < data.length) {
      const byte1 = data[offset];
      const byte2 = data[offset + 1];
      const masked = (byte2 & 0x80) !== 0;
      let len = byte2 & 0x7f;
      offset += 2;
      if (len === 126) { len = data.readUInt16BE(offset); offset += 2; }
      else if (len === 127) { len = Number(data.readBigUInt64BE(offset)); offset += 8; }
      if (masked) offset += 4;
      const payload = data.slice(offset, offset + len).toString();
      offset += len;
      try {
        const msg = JSON.parse(payload);
        if (msg.type === 'chunk') process.stdout.write(msg.content || '');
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
      } catch (e) {}
    }
  });

  socket.on('end', () => process.exit(0));
});

req.on('error', (e) => { console.error('Connection failed:', e.message); process.exit(1); });
req.end();
setTimeout(() => { console.log('\n---TIMEOUT---'); process.exit(1); }, 120000);
