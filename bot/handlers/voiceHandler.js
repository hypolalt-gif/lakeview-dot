
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
const {
  joinVoiceChannel,
  createAudioPlayer,
  createAudioResource,
  AudioPlayerStatus,
  VoiceConnectionStatus,
  entersState,
  getVoiceConnection,
  StreamType
} = require('@discordjs/voice');
const googleTTS = require('google-tts-api');
const sodium = require('libsodium-wrappers');
const { apiFor } = require('../apiClient');

const execFileAsync = promisify(execFile);

const guildStates = new Map();
const userCooldowns = new Map();
const MAX_TEXT_LENGTH = Number(process.env.VOICE_MAX_LENGTH || 500);
const COOLDOWN_MS = Number(process.env.VOICE_COOLDOWN_MS || 5000);
const IDLE_DISCONNECT_MS = Number(process.env.VOICE_IDLE_DISCONNECT_MS || 10 * 60 * 1000);

function getGuildState(guildId) {
  if (!guildStates.has(guildId)) {
    guildStates.set(guildId, {
      guildId,
      channelId: null,
      channelName: null,
      status: 'idle',
      current: null,
      queue: [],
      player: null,
      idleTimer: null,
      lastAnnouncement: null,
      failedCount: 0
    });
  }
  return guildStates.get(guildId);
}

async function synthesizeToFile(text, { voiceName = '', speechRate = 0 } = {}) {
  const providerPref = (process.env.TTS_PROVIDER || 'auto').toLowerCase();
  const outFile = path.join(os.tmpdir(), `lkdot-tts-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.wav`);

  // 1. Piper TTS
  if ((providerPref === 'piper' || providerPref === 'auto') && process.env.PIPER_BIN && process.env.PIPER_MODEL) {
    await new Promise((resolve, reject) => {
      const child = execFile(
        process.env.PIPER_BIN,
        ['--model', process.env.PIPER_MODEL, '--output_file', outFile],
        { timeout: 15000 },
        (err) => err ? reject(err) : resolve()
      );
      child.stdin.write(text);
      child.stdin.end();
    });

    if (fs.existsSync(outFile) && fs.statSync(outFile).size > 44) {
      return { filePath: outFile, provider: 'piper' };
    }
  }

  // 2. Windows SAPI
  if ((providerPref === 'sapi' || providerPref === 'auto') && process.platform === 'win32') {
    const rate = Math.max(-5, Math.min(5, Number(speechRate) || 0));
    const safeB64 = Buffer.from(text, 'utf8').toString('base64');
    const safeVoice = String(voiceName || '').replace(/['"`$]/g, '');

    const psScript = [
      'Add-Type -AssemblyName System.Speech;',
      '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer;',
      `$s.Rate = ${rate};`,
      safeVoice ? `try { $s.SelectVoice('${safeVoice}') } catch {};` : '',
      `$s.SetOutputToWaveFile('${outFile.replace(/'/g, "''")}');`,
      `$txt = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${safeB64}'));`,
      '$s.Speak($txt);',
      '$s.Dispose();'
    ].filter(Boolean).join(' ');

    await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], { timeout: 20000 });

    if (fs.existsSync(outFile) && fs.statSync(outFile).size > 44) {
      return { filePath: outFile, provider: 'windows-sapi' };
    }
  }

  // 3. Linux espeak-ng / espeak
  if ((providerPref === 'espeak' || providerPref === 'auto') && process.platform !== 'win32') {
    for (const bin of ['espeak-ng', 'espeak']) {
      try {
        await execFileAsync(bin, ['-w', outFile, text], { timeout: 15000 });

        if (fs.existsSync(outFile) && fs.statSync(outFile).size > 44) {
          return { filePath: outFile, provider: bin };
        }
      } catch {}
    }
  }

  // 4. Google TTS fallback
  if (providerPref === 'google' || process.env.ALLOW_GOOGLE_TTS_FALLBACK === 'true') {
    const audioUrl = googleTTS.getAudioUrl(text.slice(0, 200), {
      lang: 'en',
      slow: false,
      host: 'https://translate.google.com'
    });

    const ffmpegPath = require('ffmpeg-static');
    if (!ffmpegPath) {
      throw new Error('ffmpeg-static binary not available.');
    }

    await execFileAsync(ffmpegPath, [
      '-y',
      '-i', audioUrl,
      '-ar', '48000',
      '-ac', '2',
      '-c:a', 'pcm_s16le',
      outFile
    ], { timeout: 30000 });

    if (fs.existsSync(outFile) && fs.statSync(outFile).size > 44) {
      return { filePath: outFile, provider: 'google-tts' };
    }

    throw new Error('Google TTS audio conversion failed.');
  }

  throw new Error('No local TTS engine succeeded (configure PIPER_BIN/PIPER_MODEL or Windows SAPI / espeak-ng).');
}

async function ensureConnection(voiceChannel) {
  await sodium.ready;

  let connection = getVoiceConnection(voiceChannel.guild.id);

  if (connection && connection.joinConfig.channelId !== voiceChannel.id) {
    connection.destroy();
    connection = null;
  }

  if (!connection) {
    connection = joinVoiceChannel({
      channelId: voiceChannel.id,
      guildId: voiceChannel.guild.id,
      adapterCreator: voiceChannel.guild.voiceAdapterCreator,
      selfDeaf: true,
      selfMute: false
    });

    connection.on(VoiceConnectionStatus.Disconnected, async () => {
      try {
        await Promise.race([
          entersState(connection, VoiceConnectionStatus.Signalling, 5000),
          entersState(connection, VoiceConnectionStatus.Connecting, 5000)
        ]);
      } catch {
        try { connection.destroy(); } catch {}
        const st = getGuildState(voiceChannel.guild.id);
        st.status = 'disconnected';
        st.channelId = null;
      }
    });
  }

  if (connection.state.status !== VoiceConnectionStatus.Ready) {
    await entersState(connection, VoiceConnectionStatus.Ready, 15000);
  }

  const st = getGuildState(voiceChannel.guild.id);
  st.channelId = voiceChannel.id;
  st.channelName = voiceChannel.name;

  return connection;
}

function scheduleIdleDisconnect(guildId) {
  const st = getGuildState(guildId);
  if (st.idleTimer) clearTimeout(st.idleTimer);

  st.idleTimer = setTimeout(() => {
    if (st.status === 'idle' && st.queue.length === 0) {
      leaveChannel(guildId);
    }
  }, IDLE_DISCONNECT_MS);
}

async function logVoiceToBackend(payload) {
  try {
    await apiFor().post('/api/voice/log', payload);
  } catch {}
}

async function processNextInQueue(guildId, client) {
  const st = getGuildState(guildId);

  if (st.status === 'playing' || st.status === 'paused') return;

  if (st.queue.length === 0) {
    st.status = 'idle';
    st.current = null;
    scheduleIdleDisconnect(guildId);
    return;
  }

  const item = st.queue.shift();
  st.status = 'playing';
  st.current = item;

  if (st.idleTimer) clearTimeout(st.idleTimer);

  let tempFile = null;

  try {
    const guild = client?.guilds?.cache?.get(guildId) ||
      await client?.guilds?.fetch(guildId).catch(() => null);

    const channel = item.voiceChannel ||
      (guild ? (guild.channels.cache.get(item.channelId) ||
        await guild.channels.fetch(item.channelId).catch(() => null)) : null);

    if (!channel || !channel.isVoiceBased?.()) {
      throw new Error('Target voice channel not found or not voice-based.');
    }

    const connection = await ensureConnection(channel);
    const synth = await synthesizeToFile(item.text, {
      voiceName: item.voiceName,
      speechRate: item.speechRate
    });

    tempFile = synth.filePath || null;

    const player = st.player || createAudioPlayer();
    st.player = player;

    if (!synth.filePath) {
      throw new Error('TTS did not return an audio file.');
    }

    const resource = createAudioResource(fs.createReadStream(synth.filePath), {
      inputType: StreamType.Arbitrary,
      inlineVolume: true
    });

    if (resource.volume && typeof item.volume === 'number') {
      resource.volume.setVolume(Math.max(0.1, Math.min(2.0, item.volume / 100)));
    }

    connection.subscribe(player);
    player.play(resource);

    await new Promise((resolve, reject) => {
      const onIdle = () => {
        cleanup();
        resolve();
      };

      const onErr = (err) => {
        cleanup();
        reject(err);
      };

      const cleanup = () => {
        player.off(AudioPlayerStatus.Idle, onIdle);
        player.off('error', onErr);
      };

      player.once(AudioPlayerStatus.Idle, onIdle);
      player.once('error', onErr);
    });

    st.lastAnnouncement = {
      text: item.text,
      channelName: channel.name,
      provider: synth.provider,
      spokenAt: new Date().toISOString()
    };

    await logVoiceToBackend({
      announcementId: item.announcementId || null,
      guildId,
      channelId: channel.id,
      channelName: channel.name,
      textSpoken: item.text,
      provider: synth.provider,
      priority: item.priority || 'normal',
      requestedBy: item.requestedBy || 'Bot',
      status: 'completed'
    });
  } catch (err) {
    st.failedCount += 1;
    console.error('❌ Voice playback failed:', err.message);

    await logVoiceToBackend({
      announcementId: item.announcementId || null,
      guildId,
      channelId: item.channelId || null,
      textSpoken: item.text,
      provider: 'local',
      priority: item.priority || 'normal',
      requestedBy: item.requestedBy || 'Bot',
      status: 'failed',
      errorMessage: err.message
    });
  } finally {
    if (tempFile) {
      try { fs.unlinkSync(tempFile); } catch {}
    }

    st.status = 'idle';
    st.current = null;
    processNextInQueue(guildId, client);
  }
}

async function enqueueSpeech(voiceChannel, text, options = {}) {
  const clean = String(text || '').trim();

  if (!clean) throw new Error('Speech text cannot be empty.');
  if (clean.length > MAX_TEXT_LENGTH) {
    throw new Error(`Speech text exceeds ${MAX_TEXT_LENGTH} character limit.`);
  }

  if (options.userId) {
    const last = userCooldowns.get(options.userId) || 0;

    if (Date.now() - last < COOLDOWN_MS) {
      throw new Error('Please wait a few seconds before queuing another voice message.');
    }

    userCooldowns.set(options.userId, Date.now());
  }

  const st = getGuildState(voiceChannel.guild.id);

  const item = {
    id: `V-${Date.now().toString(36).toUpperCase()}`,
    text: clean,
    channelId: voiceChannel.id,
    voiceChannel,
    priority: options.priority || 'normal',
    voiceName: options.voiceName || '',
    speechRate: Number(options.speechRate || 0),
    volume: Number(options.volume || 100),
    requestedBy: options.requestedBy || 'Staff',
    announcementId: options.announcementId || null,
    queuedAt: new Date().toISOString()
  };

  if (item.priority === 'emergency') {
    if (st.status === 'playing' && st.current?.priority !== 'emergency' && st.player) {
      st.queue.unshift(item);
      st.player.stop();
    } else {
      st.queue.unshift(item);
    }
  } else if (item.priority === 'high') {
    const idx = st.queue.findIndex(q => q.priority === 'normal');
    if (idx === -1) st.queue.push(item);
    else st.queue.splice(idx, 0, item);
  } else {
    st.queue.push(item);
  }

  processNextInQueue(voiceChannel.guild.id, voiceChannel.client);
  return item;
}

async function speakInChannel(context, text, options = {}) {
  const member = context.member;
  const voiceChannel = member?.voice?.channel;

  if (!voiceChannel) {
    const msg = '❌ You need to be in a voice channel!';
    return context.editReply ? context.editReply(msg) : context.reply(msg);
  }

  const item = await enqueueSpeech(voiceChannel, text, {
    ...options,
    userId: context.user?.id || context.author?.id,
    requestedBy: context.user?.username || context.author?.username || 'Staff'
  });

  const msg = `🔊 Queued TTS in **${voiceChannel.name}** (ID: \`${item.id}\`, Priority: **${item.priority}**): "${item.text}"`;

  if (context.editReply) return context.editReply(msg);
  return context.reply(msg);
}

async function joinChannel(voiceChannel) {
  await ensureConnection(voiceChannel);
  return getVoiceStatus(voiceChannel.guild.id);
}

async function playWelcome(voiceChannel) {
  return enqueueSpeech(
    voiceChannel,
    'Welcome to the Lakeview Department of Transportation voice channel!',
    {
      priority: 'normal',
      requestedBy: 'Welcome Automation'
    }
  );
}

function leaveChannel(guildId) {
  const st = getGuildState(guildId);

  st.queue = [];
  st.current = null;
  st.status = 'idle';
  st.channelId = null;
  st.channelName = null;

  if (st.idleTimer) clearTimeout(st.idleTimer);

  try { st.player?.stop(true); } catch {}

  const connection = getVoiceConnection(guildId);

  if (connection) {
    connection.destroy();
    return true;
  }

  return false;
}

function pausePlayback(guildId) {
  const st = getGuildState(guildId);

  if (st.player && st.status === 'playing') {
    st.player.pause();
    st.status = 'paused';
    return true;
  }

  return false;
}

function resumePlayback(guildId) {
  const st = getGuildState(guildId);

  if (st.player && st.status === 'paused') {
    st.player.unpause();
    st.status = 'playing';
    return true;
  }

  return false;
}

function stopPlayback(guildId, clear = true) {
  const st = getGuildState(guildId);

  if (clear) st.queue = [];

  st.current = null;
  st.status = 'idle';

  if (st.player) {
    st.player.stop(true);
    return true;
  }

  return false;
}

function getVoiceStatus(guildId) {
  const st = getGuildState(guildId);
  const conn = getVoiceConnection(guildId);

  return {
    guildId,
    connected: Boolean(conn),
    channelId: st.channelId,
    channelName: st.channelName,
    status: st.status,
    current: st.current ? {
      id: st.current.id,
      text: st.current.text,
      priority: st.current.priority,
      requestedBy: st.current.requestedBy
    } : null,
    queueLength: st.queue.length,
    queue: st.queue.map(q => ({
      id: q.id,
      text: q.text,
      priority: q.priority,
      requestedBy: q.requestedBy
    })),
    lastAnnouncement: st.lastAnnouncement,
    failedCount: st.failedCount
  };
}

function getAllVoiceStates() {
  const res = [];

  for (const gId of guildStates.keys()) {
    res.push(getVoiceStatus(gId));
  }

  return res;
}

async function processDueVoiceAnnouncements(client) {
  try {
    const res = await apiFor().get('/api/voice/due');
    const due = Array.isArray(res.data) ? res.data : [];

    for (const ann of due) {
      if (!ann.guild_id || !ann.voice_channel_id) continue;

      const guild = client.guilds.cache.get(ann.guild_id) ||
        await client.guilds.fetch(ann.guild_id).catch(() => null);

      const channel = guild ?
        (guild.channels.cache.get(ann.voice_channel_id) ||
          await guild.channels.fetch(ann.voice_channel_id).catch(() => null)) : null;

      if (!channel) {
        await logVoiceToBackend({
          announcementId: ann.announcement_id,
          guildId: ann.guild_id,
          channelId: ann.voice_channel_id,
          textSpoken: ann.message,
          status: 'failed',
          errorMessage: 'Configured voice channel not found in guild'
        });

        continue;
      }

      await enqueueSpeech(channel, ann.message, {
        priority: ann.priority || 'normal',
        voiceName: ann.voice_name || '',
        speechRate: ann.speech_rate || 0,
        volume: ann.volume || 100,
        requestedBy: ann.created_by || 'Scheduled Automation',
        announcementId: ann.announcement_id
      });
    }
  } catch {}
}

module.exports = {
  synthesizeToFile,
  enqueueSpeech,
  speakInChannel,
  joinChannel,
  playWelcome,
  leaveChannel,
  pausePlayback,
  resumePlayback,
  stopPlayback,
  getVoiceStatus,
  getAllVoiceStates,
  processDueVoiceAnnouncements
};
