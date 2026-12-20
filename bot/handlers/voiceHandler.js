
'use strict';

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

const MAX_TEXT_LENGTH = Math.max(
  50,
  Number(process.env.VOICE_MAX_LENGTH) || 500
);

const COOLDOWN_MS = Math.max(
  0,
  Number(process.env.VOICE_COOLDOWN_MS) || 5000
);

const IDLE_DISCONNECT_MS = Math.max(
  10000,
  Number(process.env.VOICE_IDLE_DISCONNECT_MS) || 10 * 60 * 1000
);

const GOOGLE_TTS_CHUNK_LENGTH = 180;
const GOOGLE_TTS_TIMEOUT_MS = 15000;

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
      failedCount: 0,
      playbackGeneration: 0
    });
  }

  return guildStates.get(guildId);
}

function isValidAudioFile(filePath) {
  try {
    return Boolean(
      filePath &&
      fs.existsSync(filePath) &&
      fs.statSync(filePath).isFile() &&
      fs.statSync(filePath).size > 44
    );
  } catch {
    return false;
  }
}

function removeFile(filePath) {
  if (!filePath) return;

  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch {
    // Temporary-file cleanup must not crash playback.
  }
}

function cleanSpeechText(value) {
  return String(value || '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitTextIntoChunks(text, maxLength = GOOGLE_TTS_CHUNK_LENGTH) {
  const words = cleanSpeechText(text).split(' ').filter(Boolean);
  const chunks = [];
  let current = '';

  for (const word of words) {
    if (word.length > maxLength) {
      if (current) {
        chunks.push(current);
        current = '';
      }

      for (let i = 0; i < word.length; i += maxLength) {
        chunks.push(word.slice(i, i + maxLength));
      }

      continue;
    }

    const candidate = current ? `${current} ${word}` : word;

    if (candidate.length > maxLength) {
      if (current) chunks.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }

  if (current) chunks.push(current);

  return chunks;
}

async function downloadGoogleTTS(text, outputFile) {
  const audioUrl = googleTTS.getAudioUrl(text, {
    lang: 'en',
    slow: false,
    host: 'https://translate.google.com'
  });

  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    GOOGLE_TTS_TIMEOUT_MS
  );

  try {
    const response = await fetch(audioUrl, {
      method: 'GET',
      headers: {
        'User-Agent': 'Mozilla/5.0',
        Accept: 'audio/mpeg,audio/*;q=0.9,*/*;q=0.8'
      },
      signal: controller.signal
    });

    if (!response.ok) {
      throw new Error(
        `Google TTS download failed with HTTP ${response.status}.`
      );
    }

    const contentType = response.headers.get('content-type') || '';

    if (contentType.includes('text/html')) {
      throw new Error('Google TTS returned a webpage instead of audio.');
    }

    const audioBuffer = Buffer.from(await response.arrayBuffer());

    if (audioBuffer.length < 100) {
      throw new Error('Google TTS returned an empty audio response.');
    }

    fs.writeFileSync(outputFile, audioBuffer);
  } catch (error) {
    if (error.name === 'AbortError') {
      throw new Error('Google TTS download timed out.');
    }

    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

async function synthesizeGoogleTTS(text, outputFile) {
  const ffmpegPath = require('ffmpeg-static');

  if (!ffmpegPath) {
    throw new Error('FFmpeg is not available.');
  }

  const chunks = splitTextIntoChunks(text);

  if (!chunks.length) {
    throw new Error('There is no text to synthesize.');
  }

  const workingFiles = [];
  const manifestFile = path.join(
    os.tmpdir(),
    `lkdot-tts-list-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.txt`
  );

  try {
    for (let i = 0; i < chunks.length; i += 1) {
      const inputFile = path.join(
        os.tmpdir(),
        `lkdot-tts-part-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 7)}.mp3`
      );

      workingFiles.push(inputFile);

      await downloadGoogleTTS(chunks[i], inputFile);
    }

    const manifest = workingFiles
      .map(file => `file '${file.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`)
      .join('\n');

    fs.writeFileSync(manifestFile, manifest, 'utf8');

    await execFileAsync(
      ffmpegPath,
      [
        '-hide_banner',
        '-loglevel', 'error',
        '-y',
        '-f', 'concat',
        '-safe', '0',
        '-i', manifestFile,
        '-ar', '48000',
        '-ac', '2',
        '-c:a', 'pcm_s16le',
        outputFile
      ],
      { timeout: 60000, maxBuffer: 1024 * 1024 }
    );

    if (!isValidAudioFile(outputFile)) {
      throw new Error('FFmpeg did not produce a valid WAV audio file.');
    }

    return {
      filePath: outputFile,
      provider: 'google-tts'
    };
  } catch (error) {
    removeFile(outputFile);

    const details = error.stderr
      ? String(error.stderr).trim().slice(-1000)
      : '';

    throw new Error(
      details
        ? `${error.message}: ${details}`
        : error.message
    );
  } finally {
    removeFile(manifestFile);

    for (const file of workingFiles) {
      removeFile(file);
    }
  }
}

async function synthesizeToFile(text, options = {}) {
  const clean = cleanSpeechText(text);

  if (!clean) {
    throw new Error('Speech text cannot be empty.');
  }

  const providerPref = (
    process.env.TTS_PROVIDER || 'auto'
  ).toLowerCase();

  const outFile = path.join(
    os.tmpdir(),
    `lkdot-tts-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.wav`
  );

  const errors = [];

  async function tryProvider(name, callback) {
    try {
      const result = await callback();

      if (isValidAudioFile(result?.filePath)) {
        return result;
      }

      throw new Error(`${name} did not produce a valid audio file.`);
    } catch (error) {
      removeFile(outFile);
      errors.push(`${name}: ${error.message}`);
      return null;
    }
  }

  // 1. Piper TTS
  if (
    (providerPref === 'piper' || providerPref === 'auto') &&
    process.env.PIPER_BIN &&
    process.env.PIPER_MODEL
  ) {
    const result = await tryProvider('Piper', async () => {
      await new Promise((resolve, reject) => {
        const child = execFile(
          process.env.PIPER_BIN,
          [
            '--model',
            process.env.PIPER_MODEL,
            '--output_file',
            outFile
          ],
          { timeout: 20000, maxBuffer: 1024 * 1024 },
          error => error ? reject(error) : resolve()
        );

        child.stdin.on('error', reject);
        child.stdin.end(clean);
      });

      return {
        filePath: outFile,
        provider: 'piper'
      };
    });

    if (result) return result;
  }

  // 2. Windows SAPI
  if (
    (providerPref === 'sapi' || providerPref === 'auto') &&
    process.platform === 'win32'
  ) {
    const result = await tryProvider('Windows SAPI', async () => {
      const rate = Math.max(
        -5,
        Math.min(5, Number(options.speechRate) || 0)
      );

      const safeB64 = Buffer
        .from(clean, 'utf8')
        .toString('base64');

      const safeVoice = String(options.voiceName || '')
        .replace(/['"`$]/g, '');

      const escapedPath = outFile.replace(/'/g, "''");

      const psScript = [
        'Add-Type -AssemblyName System.Speech;',
        '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer;',
        `$s.Rate = ${rate};`,
        safeVoice
          ? `try { $s.SelectVoice('${safeVoice}') } catch {};`
          : '',
        `$s.SetOutputToWaveFile('${escapedPath}');`,
        `$txt = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${safeB64}'));`,
        '$s.Speak($txt);',
        '$s.Dispose();'
      ].filter(Boolean).join(' ');

      await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', psScript],
        { timeout: 30000, maxBuffer: 1024 * 1024 }
      );

      return {
        filePath: outFile,
        provider: 'windows-sapi'
      };
    });

    if (result) return result;
  }

  // 3. Linux espeak-ng / espeak
  if (
    (providerPref === 'espeak' || providerPref === 'auto') &&
    process.platform !== 'win32'
  ) {
    for (const bin of ['espeak-ng', 'espeak']) {
      const result = await tryProvider(bin, async () => {
        await execFileAsync(
          bin,
          ['-w', outFile, clean],
          { timeout: 20000, maxBuffer: 1024 * 1024 }
        );

        return {
          filePath: outFile,
          provider: bin
        };
      });

      if (result) return result;
    }
  }

  // 4. Google TTS fallback
  const googleEnabled =
    providerPref === 'google' ||
    process.env.ALLOW_GOOGLE_TTS_FALLBACK === 'true';

  if (googleEnabled) {
    return synthesizeGoogleTTS(clean, outFile);
  }

  throw new Error(
    errors.length
      ? `No TTS provider succeeded. ${errors.join(' | ')}`
      : 'No TTS provider is configured. Enable Google fallback or configure a local TTS engine.'
  );
}

async function ensureConnection(voiceChannel) {
  if (!voiceChannel?.guild || !voiceChannel.guild.voiceAdapterCreator) {
    throw new Error('Invalid voice channel or guild.');
  }

  await sodium.ready;

  const guildId = voiceChannel.guild.id;
  let connection = getVoiceConnection(guildId);

  if (
    connection &&
    connection.joinConfig.channelId !== voiceChannel.id
  ) {
    connection.destroy();
    connection = null;
  }

  if (!connection) {
    connection = joinVoiceChannel({
      channelId: voiceChannel.id,
      guildId,
      adapterCreator: voiceChannel.guild.voiceAdapterCreator,
      selfDeaf: true,
      selfMute: false
    });

    connection.on(
      VoiceConnectionStatus.Disconnected,
      async () => {
        try {
          await Promise.race([
            entersState(
              connection,
              VoiceConnectionStatus.Signalling,
              5000
            ),
            entersState(
              connection,
              VoiceConnectionStatus.Connecting,
              5000
            )
          ]);
        } catch {
          try {
            connection.destroy();
          } catch {
            // Ignore connection cleanup errors.
          }

          const state = getGuildState(guildId);
          state.status = 'disconnected';
          state.channelId = null;
          state.channelName = null;
        }
      }
    );

    connection.on('error', error => {
      console.error('Voice connection error:', error.message);
    });
  }

  if (connection.state.status !== VoiceConnectionStatus.Ready) {
    await entersState(
      connection,
      VoiceConnectionStatus.Ready,
      20000
    );
  }

  const state = getGuildState(guildId);
  state.channelId = voiceChannel.id;
  state.channelName = voiceChannel.name;

  return connection;
}

function scheduleIdleDisconnect(guildId) {
  const state = getGuildState(guildId);

  if (state.idleTimer) {
    clearTimeout(state.idleTimer);
  }

  state.idleTimer = setTimeout(() => {
    if (
      state.status === 'idle' &&
      state.queue.length === 0 &&
      !state.current
    ) {
      leaveChannel(guildId);
    }
  }, IDLE_DISCONNECT_MS);

  state.idleTimer.unref?.();
}

async function logVoiceToBackend(payload) {
  try {
    await apiFor().post('/api/voice/log', payload);
  } catch (error) {
    console.error('Voice logging failed:', error.message);
  }
}

async function processNextInQueue(guildId, client) {
  const state = getGuildState(guildId);

  if (
    state.status === 'playing' ||
    state.status === 'paused' ||
    state.processing
  ) {
    return;
  }

  if (state.queue.length === 0) {
    state.status = 'idle';
    state.current = null;
    scheduleIdleDisconnect(guildId);
    return;
  }

  const item = state.queue.shift();
  const generation = state.playbackGeneration;

  state.processing = true;
  state.status = 'playing';
  state.current = item;

  if (state.idleTimer) {
    clearTimeout(state.idleTimer);
    state.idleTimer = null;
  }

  let tempFile = null;

  try {
    const guild =
      client?.guilds?.cache?.get(guildId) ||
      await client?.guilds?.fetch(guildId).catch(() => null);

    if (!guild) {
      throw new Error('Discord guild could not be found.');
    }

    const channel =
      item.voiceChannel ||
      guild.channels.cache.get(item.channelId) ||
      await guild.channels.fetch(item.channelId).catch(() => null);

    if (!channel || !channel.isVoiceBased?.()) {
      throw new Error('Target voice channel was not found or is not a voice channel.');
    }

    const connection = await ensureConnection(channel);

    if (generation !== state.playbackGeneration) {
      return;
    }

    const synth = await synthesizeToFile(item.text, {
      voiceName: item.voiceName,
      speechRate: item.speechRate
    });

    tempFile = synth.filePath;

    if (!isValidAudioFile(tempFile)) {
      throw new Error('TTS did not return a valid audio file.');
    }

    if (generation !== state.playbackGeneration) {
      return;
    }

    if (!state.player) {
      state.player = createAudioPlayer();

      state.player.on('error', error => {
        console.error('Audio player error:', error.message);
      });
    }

    const resource = createAudioResource(
      fs.createReadStream(tempFile),
      {
        inputType: StreamType.Arbitrary,
        inlineVolume: true
      }
    );

    if (resource.volume && Number.isFinite(item.volume)) {
      resource.volume.setVolume(
        Math.max(0, Math.min(2, item.volume / 100))
      );
    }

    connection.subscribe(state.player);

    await new Promise((resolve, reject) => {
      let settled = false;

      const cleanup = () => {
        state.player.off(AudioPlayerStatus.Idle, onIdle);
        state.player.off('error', onError);
      };

      const finish = error => {
        if (settled) return;
        settled = true;
        cleanup();

        if (error) reject(error);
        else resolve();
      };

      const onIdle = () => finish();
      const onError = error => finish(error);

      state.player.once(AudioPlayerStatus.Idle, onIdle);
      state.player.once('error', onError);

      try {
        state.player.play(resource);
      } catch (error) {
        finish(error);
      }
    });

    if (generation !== state.playbackGeneration) {
      return;
    }

    state.lastAnnouncement = {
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
  } catch (error) {
    if (generation === state.playbackGeneration) {
      state.failedCount += 1;

      console.error(
        '❌ Voice playback failed:',
        error.message
      );

      await logVoiceToBackend({
        announcementId: item.announcementId || null,
        guildId,
        channelId: item.channelId || null,
        textSpoken: item.text,
        provider: 'unknown',
        priority: item.priority || 'normal',
        requestedBy: item.requestedBy || 'Bot',
        status: 'failed',
        errorMessage: error.message
      });
    }
  } finally {
    removeFile(tempFile);

    if (generation === state.playbackGeneration) {
      state.processing = false;
      state.status = 'idle';
      state.current = null;

      void processNextInQueue(guildId, client);
    } else {
      state.processing = false;
      state.status = 'idle';
      state.current = null;

      void processNextInQueue(guildId, client);
    }
  }
}

async function enqueueSpeech(voiceChannel, text, options = {}) {
  if (!voiceChannel?.guild?.id) {
    throw new Error('A valid Discord voice channel is required.');
  }

  const clean = cleanSpeechText(text);

  if (!clean) {
    throw new Error('Speech text cannot be empty.');
  }

  if (clean.length > MAX_TEXT_LENGTH) {
    throw new Error(
      `Speech text exceeds the ${MAX_TEXT_LENGTH} character limit.`
    );
  }

  if (options.userId) {
    const last = userCooldowns.get(options.userId) || 0;

    if (Date.now() - last < COOLDOWN_MS) {
      throw new Error(
        'Please wait a few seconds before queuing another voice message.'
      );
    }

    userCooldowns.set(options.userId, Date.now());
  }

  const state = getGuildState(voiceChannel.guild.id);

  const item = {
    id: `V-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
    text: clean,
    channelId: voiceChannel.id,
    voiceChannel,
    priority: options.priority || 'normal',
    voiceName: options.voiceName || '',
    speechRate: Number(options.speechRate) || 0,
    volume: Number.isFinite(Number(options.volume))
      ? Number(options.volume)
      : 100,
    requestedBy: options.requestedBy || 'Staff',
    announcementId: options.announcementId || null,
    queuedAt: new Date().toISOString()
  };

  if (item.priority === 'emergency') {
    state.queue.unshift(item);

    if (
      state.status === 'playing' &&
      state.current?.priority !== 'emergency' &&
      state.player
    ) {
      state.playbackGeneration += 1;
      state.player.stop(true);
      state.processing = false;
      state.status = 'idle';
      state.current = null;
    }
  } else if (item.priority === 'high') {
    const index = state.queue.findIndex(
      queued => queued.priority === 'normal'
    );

    if (index === -1) {
      state.queue.push(item);
    } else {
      state.queue.splice(index, 0, item);
    }
  } else {
    state.queue.push(item);
  }

  void processNextInQueue(
    voiceChannel.guild.id,
    voiceChannel.client
  );

  return item;
}

async function speakInChannel(context, text, options = {}) {
  const member = context.member;
  const voiceChannel = member?.voice?.channel;

  if (!voiceChannel) {
    const message = '❌ You need to be in a voice channel!';

    return context.editReply
      ? context.editReply(message)
      : context.reply(message);
  }

  try {
    const item = await enqueueSpeech(voiceChannel, text, {
      ...options,
      userId: context.user?.id || context.author?.id,
      requestedBy:
        context.user?.username ||
        context.author?.username ||
        'Staff'
    });

    const message =
      `🔊 Queued TTS in **${voiceChannel.name}** ` +
      `(ID: \`${item.id}\`, Priority: **${item.priority}**): ` +
      `"${item.text}"`;

    return context.editReply
      ? context.editReply(message)
      : context.reply(message);
  } catch (error) {
    const message = `❌ ${error.message}`;

    return context.editReply
      ? context.editReply(message)
      : context.reply(message);
  }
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
  const state = getGuildState(guildId);

  state.playbackGeneration += 1;
  state.queue = [];
  state.current = null;
  state.status = 'idle';
  state.processing = false;
  state.channelId = null;
  state.channelName = null;

  if (state.idleTimer) {
    clearTimeout(state.idleTimer);
    state.idleTimer = null;
  }

  try {
    state.player?.stop(true);
  } catch {
    // Ignore player cleanup errors.
  }

  const connection = getVoiceConnection(guildId);

  if (connection) {
    connection.destroy();
    return true;
  }

  return false;
}

function pausePlayback(guildId) {
  const state = getGuildState(guildId);

  if (state.player && state.status === 'playing') {
    const paused = state.player.pause();

    if (paused) {
      state.status = 'paused';
      return true;
    }
  }

  return false;
}

function resumePlayback(guildId) {
  const state = getGuildState(guildId);

  if (state.player && state.status === 'paused') {
    const resumed = state.player.unpause();

    if (resumed) {
      state.status = 'playing';
      return true;
    }
  }

  return false;
}

function stopPlayback(guildId, clear = true) {
  const state = getGuildState(guildId);

  state.playbackGeneration += 1;

  if (clear) {
    state.queue = [];
  }

  state.current = null;
  state.status = 'idle';
  state.processing = false;

  if (state.player) {
    state.player.stop(true);
    return true;
  }

  return false;
}

function getVoiceStatus(guildId) {
  const state = getGuildState(guildId);
  const connection = getVoiceConnection(guildId);

  return {
    guildId,
    connected: Boolean(connection),
    channelId: state.channelId,
    channelName: state.channelName,
    status: state.status,
    current: state.current
      ? {
          id: state.current.id,
          text: state.current.text,
          priority: state.current.priority,
          requestedBy: state.current.requestedBy
        }
      : null,
    queueLength: state.queue.length,
    queue: state.queue.map(item => ({
      id: item.id,
      text: item.text,
      priority: item.priority,
      requestedBy: item.requestedBy
    })),
    lastAnnouncement: state.lastAnnouncement,
    failedCount: state.failedCount
  };
}

function getAllVoiceStates() {
  return Array.from(
    guildStates.keys(),
    guildId => getVoiceStatus(guildId)
  );
}

async function processDueVoiceAnnouncements(client) {
  try {
    const response = await apiFor().get('/api/voice/due');
    const due = Array.isArray(response.data)
      ? response.data
      : [];

    for (const announcement of due) {
      if (
        !announcement.guild_id ||
        !announcement.voice_channel_id ||
        !announcement.message
      ) {
        continue;
      }

      const guild =
        client.guilds.cache.get(announcement.guild_id) ||
        await client.guilds.fetch(
          announcement.guild_id
        ).catch(() => null);

      const channel = guild
        ? (
            guild.channels.cache.get(
              announcement.voice_channel_id
            ) ||
            await guild.channels.fetch(
              announcement.voice_channel_id
            ).catch(() => null)
          )
        : null;

      if (!channel || !channel.isVoiceBased?.()) {
        await logVoiceToBackend({
          announcementId: announcement.announcement_id,
          guildId: announcement.guild_id,
          channelId: announcement.voice_channel_id,
          textSpoken: announcement.message || '',
          status: 'failed',
          errorMessage: 'Configured voice channel was not found or is not a voice channel.'
        });

        continue;
      }

      try {
        await enqueueSpeech(channel, announcement.message, {
          priority: announcement.priority || 'normal',
          voiceName: announcement.voice_name || '',
          speechRate: announcement.speech_rate || 0,
          volume: announcement.volume ?? 100,
          requestedBy:
            announcement.created_by ||
            'Scheduled Automation',
          announcementId: announcement.announcement_id
        });
      } catch (error) {
        console.error(
          'Scheduled voice announcement failed:',
          error.message
        );
      }
    }
  } catch (error) {
    console.error(
      'Could not retrieve scheduled voice announcements:',
      error.message
    );
  }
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
