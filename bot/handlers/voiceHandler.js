const { joinVoiceChannel, createAudioPlayer, createAudioResource, AudioPlayerStatus, VoiceConnectionStatus, getVoiceConnection } = require('@discordjs/voice');
const googleTTS = require('google-tts-api');
const sodium = require('libsodium-wrappers');

// Unified function to play audio and STAY in the channel
async function playAudio(voiceChannel, text) {
  try {
    await sodium.ready;
    const audioUrl = googleTTS.getAudioUrl(text, { lang: 'en', slow: false, host: 'https://translate.google.com' });

    let connection = getVoiceConnection(voiceChannel.guild.id);

    // If the bot is in a different channel, destroy the old connection
    if (connection && connection.joinConfig.channelId !== voiceChannel.id) {
      connection.destroy();
      connection = null;
    }

    // If no connection exists, join the channel
    if (!connection) {
      connection = joinVoiceChannel({
        channelId: voiceChannel.id,
        guildId: voiceChannel.guild.id,
        adapterCreator: voiceChannel.guild.voiceAdapterCreator,
        selfDeaf: false,
        selfMute: false,
      });
    }

    const player = createAudioPlayer();
    const resource = createAudioResource(audioUrl);

    // Function to actually play the audio
    const playSound = () => {
      player.play(resource);
      connection.subscribe(player);
    };

    // If already connected, play immediately. If not, wait for Ready.
    if (connection.state.status === VoiceConnectionStatus.Ready) {
      playSound();
    } else {
      connection.once(VoiceConnectionStatus.Ready, playSound);
    }

    player.on('error', error => {
      console.error(`❌ Audio Player Error:`, error.message);
    });

  } catch (error) {
    console.error('❌ Voice handler error:', error);
  }
}

async function speakInChannel(context, text) {
  const member = context.member;
  const voiceChannel = member?.voice?.channel;
  if (!voiceChannel) return context.reply('❌ You need to be in a voice channel!');

  await playAudio(voiceChannel, text);

  if (context.editReply) await context.editReply(`🔊 Speaking in **${voiceChannel.name}**: "${text}"`);
  else await context.reply(`🔊 Speaking in **${voiceChannel.name}**: "${text}"`);
}

async function playWelcome(voiceChannel) {
  const text = "Welcome to the Lakeview Department of Transportation voice channel!";
  await playAudio(voiceChannel, text);
}

function leaveChannel(guildId) {
  const connection = getVoiceConnection(guildId);
  if (connection) {
    connection.destroy();
    return true;
  }
  return false;
}

module.exports = { speakInChannel, playWelcome, leaveChannel };