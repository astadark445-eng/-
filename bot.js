let makeWASocket, useMultiFileAuthState, DisconnectReason, Browsers, downloadMediaMessage, fetchLatestWaWebVersion, jidNormalizedUser;
const fs = require('fs'), pino = require('pino'), sharp = require('sharp');

const CREATOR = 'Mr DarkAstamikaelson FATHER DPK';
const ADMIN = '50943797128';
const sessions = new Map(), pending = new Map();
const box = (title, lines) => `╭━━━〔 *${title}* 〕━━━⬣\n${lines.map(l => '┃ ' + l).join('\n')}\n╰━━━━━━━━━━━━⬣\n> _Powered by ${CREATOR}_`;

async function startSession(number) {
  ({ default: makeWASocket, useMultiFileAuthState, DisconnectReason, Browsers, downloadMediaMessage,
    fetchLatestWaWebVersion, jidNormalizedUser } = await import('baileys'));
  const dir = 'sessions/' + number;
  const { state, saveCreds } = await useMultiFileAuthState(dir);
  const latest = await fetchLatestWaWebVersion({});
  const sock = makeWASocket({ ...(latest.isLatest && { version: latest.version }), auth: state,
    logger: pino({ level: 'silent' }), browser: Browsers.macOS('Chrome') });
  sock.waVersion = latest.isLatest ? latest.version.join('.') : 'library default';
  console.log('[wa]', number.slice(-4), 'version', sock.waVersion);
  sessions.set(number, sock);
  sock.ev.on('creds.update', saveCreds);
  let resolveReady;
  sock.ready = new Promise(r => { resolveReady = r; });
  sock.ev.on('connection.update', ({ connection, lastDisconnect, qr }) => {
    if (qr) resolveReady(true);
    if (sock.dead) return;
    const status = lastDisconnect?.error?.output?.statusCode;
    if (connection) console.log('[wa]', number.slice(-4), connection, status || '', lastDisconnect?.error?.message || '');
    if (connection !== 'close') return;
    sock.dead = true;
    resolveReady(false);
    sessions.delete(number);
    // never linked, or logged out: stop here instead of retrying in a loop
    if (!state.creds.account || status === DisconnectReason.loggedOut)
      fs.rmSync(dir, { recursive: true, force: true });
    else setTimeout(() => startSession(number).catch(console.error), 3000);
  });
  sock.ev.on('messages.upsert', ({ messages, type }) => {
    if (type === 'notify') messages.forEach(m => handle(sock, m).catch(console.error));
  });
  return sock;
}

async function handle(sock, m) {
  const msg = m.message;
  if (!msg) return;
  const chat = m.key.remoteJid;
  const text = msg.conversation || msg.extendedTextMessage?.text || msg.imageMessage?.caption || '';
  if (!text.startsWith('.')) return;
  const [cmd, ...args] = text.slice(1).trim().split(/\s+/);
  const q = args.join(' ');
  const send = (content) => sock.sendMessage(chat, content, { quoted: m });
  const reply = (title, ...lines) => send({ text: box(title, lines) });

  switch (cmd.toLowerCase()) {
    case 'menu':
      return send({ image: fs.readFileSync(__dirname + '/bot.jpg'), caption: box('DPK BOT', [
        '👑 Creator: ' + CREATOR, '📞 Admin: +' + ADMIN, '',
        '*GENERAL*', '.menu  .ping  .owner  .pair', '',
        '*MEDIA*', '.song <title>', '.image <word>', '.sticker (reply to a photo)', '',
        '*GROUP (admins)*', '.tagall <message>', '.hidetag <message>', '.kick @user', '.promote @user', '.demote @user', '.open  .close  .link', '',
        '*GROUP (creator only)*', '.kickall']) });
    case 'ping': return reply('PING', `⚡ ${Math.max(0, Date.now() - Number(m.messageTimestamp) * 1000)} ms`);
    case 'owner': return reply('OWNER', '👑 ' + CREATOR, '📞 Admin: +' + ADMIN, 'https://wa.me/' + ADMIN);
    case 'pair': return reply('PAIR', 'Get your code here:', process.env.SITE_URL || 'http://localhost:3000');
    case 'song': {
      if (!q) return reply('SONG', 'Use: .song <title>');
      const r = await (await fetch('https://itunes.apple.com/search?media=music&limit=1&term=' + encodeURIComponent(q))).json();
      const s = r.results[0];
      if (!s) return reply('SONG', 'No song found.');
      await reply('SONG', '🎵 ' + s.trackName, '🎤 ' + s.artistName, '🔗 ' + s.trackViewUrl, '_30-second preview below_');
      return send({ audio: { url: s.previewUrl }, mimetype: 'audio/mp4' });
    }
    case 'image': {
      if (!q) return reply('IMAGE', 'Use: .image <word>');
      const r = await (await fetch('https://api.openverse.org/v1/images/?page_size=1&q=' + encodeURIComponent(q))).json();
      const i = r.results?.[0];
      return i ? send({ image: { url: i.url }, caption: box('IMAGE', [q, 'By: ' + (i.creator || 'unknown')]) }) : reply('IMAGE', 'No image found.');
    }
    case 'sticker': {
      const quoted = msg.extendedTextMessage?.contextInfo?.quotedMessage;
      const src = msg.imageMessage ? m : quoted?.imageMessage ? { key: m.key, message: quoted } : null;
      if (!src) return reply('STICKER', 'Send or reply to a photo with .sticker');
      const buf = await downloadMediaMessage(src, 'buffer', {});
      return send({ sticker: await sharp(buf).resize(512, 512, { fit: 'contain', background: '#0000' }).webp().toBuffer() });
    }
  }

  const group = ['tagall', 'hidetag', 'kick', 'kickall', 'promote', 'demote', 'open', 'close', 'link'];
  if (!group.includes(cmd.toLowerCase())) return;
  if (!chat.endsWith('@g.us')) return reply('ERROR', 'This command works in groups only.');
  const meta = await sock.groupMetadata(chat);
  const norm = j => j ? jidNormalizedUser(j) : '';
  const find = ids => meta.participants.find(p => [p.id, p.lid, p.jid, p.phoneNumber].some(x => x && ids.includes(norm(x))));
  const mine = [norm(sock.user.id), norm(sock.user.lid)].filter(Boolean);
  const bot = find(mine);
  const sender = m.key.fromMe ? bot : find([norm(m.key.participant)]);
  if (!sender?.admin) return reply('ERROR', 'Admins only.');
  const all = meta.participants.map(p => p.id);

  if (cmd === 'tagall') return send({ text: box('TAG ALL', ['📢 ' + (q || 'Attention everyone!'), '', ...all.map(j => '➤ @' + j.split('@')[0])]), mentions: all });
  if (cmd === 'hidetag') return send({ text: q || '📢', mentions: all });
  if (!bot?.admin) return reply('ERROR', 'Make the bot an admin first.');

  const ctx = msg.extendedTextMessage?.contextInfo;
  const targets = ctx?.mentionedJid?.length ? ctx.mentionedJid : ctx?.participant ? [ctx.participant] : [];
  const action = { kick: 'remove', promote: 'promote', demote: 'demote' }[cmd];
  if (action) {
    if (!targets.length) return reply('ERROR', 'Tag or reply to a member.');
    await sock.groupParticipantsUpdate(chat, targets, action);
    return reply('DONE', '✅ ' + cmd);
  }
  if (cmd === 'open' || cmd === 'close') {
    await sock.groupSettingUpdate(chat, cmd === 'open' ? 'not_announcement' : 'announcement');
    return reply('DONE', '✅ Group ' + cmd);
  }
  if (cmd === 'link') return reply('LINK', 'https://chat.whatsapp.com/' + await sock.groupInviteCode(chat));
  if (cmd === 'kickall') {
    if (sender.admin !== 'superadmin') return reply('ERROR', 'Only the group creator can use .kickall');
    const key = chat + sender.id;
    if (q !== 'confirm' || Date.now() > (pending.get(key) || 0)) {
      pending.set(key, Date.now() + 30000);
      return reply('WARNING', 'This removes all non-admins.', 'Send *.kickall confirm* within 30 seconds.');
    }
    pending.delete(key);
    const members = meta.participants.filter(p => !p.admin).map(p => p.id);
    if (members.length) await sock.groupParticipantsUpdate(chat, members, 'remove');
    return reply('DONE', `✅ ${members.length} members removed.`);
  }
}
module.exports = { startSession, sessions };
