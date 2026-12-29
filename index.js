const express = require('express');
const fs = require('fs');
const { startSession, sessions } = require('./bot');
const app = express();
app.set('trust proxy', true);
app.use(express.json());
app.get('/', (req, res) => res.sendFile(__dirname + '/index.html'));
app.get('/bot.jpg', (req, res) => res.sendFile(__dirname + '/bot.jpg'));

const last = new Map(); // one code per IP per minute
app.post('/api/pair', async (req, res) => {
  const number = String(req.body.number || '').replace(/\D/g, '');
  if (number.length < 7 || number.length > 15) return res.status(400).json({ error: 'Enter your full number with country code.' });
  if (Date.now() - (last.get(req.ip) || 0) < 60000) return res.status(429).json({ error: 'Wait one minute, then try again.' });
  last.set(req.ip, Date.now());
  try {
    let sock = sessions.get(number);
    if ((sock?.authState.creds.registered || sock?.authState.creds.account)) return res.status(409).json({ error: 'This number is already connected.' });
    if (sock) { sock.dead = true; sock.end(); sessions.delete(number); } // drop the old unfinished attempt
    fs.rmSync('sessions/' + number, { recursive: true, force: true });
    sock = await startSession(number);
    const ready = await Promise.race([sock.ready, new Promise(r => setTimeout(r, 20000, false))]);
    if (!ready) throw new Error('WhatsApp socket not ready');
    console.log('[wa] requesting code, version', sock.waVersion);
    const code = await sock.requestPairingCode(number);
    res.json({ code: code.match(/.{1,4}/g).join('-') });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Could not get a code. Try again in a minute.' });
  }
});

fs.mkdirSync('sessions', { recursive: true });
for (const n of fs.readdirSync('sessions')) startSession(n).catch(console.error);
app.listen(process.env.PORT || 3000, () => console.log('DPK BOT is running'));
