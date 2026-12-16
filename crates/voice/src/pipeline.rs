use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::sync::RwLock as TokioRwLock;

use anyhow::Result;
use ringbuf::traits::{Consumer, Producer, Split};
use ringbuf::HeapRb;
use tokio::sync::mpsc;
use tokio::task::JoinHandle;

use crate::capture::AudioCapture;
use crate::codec::{self, EffectiveVoiceConfig, VoiceDecoder, VoiceEncoder};
use crate::denoise::Denoiser;
use crate::playback::AudioPlayback;
use crate::protocol::RING_BUFFER_SIZE;
use crate::soundboard::ActiveClip;

/// Default threshold for the RMS voice activity detector. Values in [0, 1].
/// 0.02 picks up normal speech at typical mic gain while ignoring fan/room noise.
pub const DEFAULT_VAD_THRESHOLD: f32 = 0.02;

/// How long we must stay below threshold before declaring "stopped speaking".
/// Prevents flickering on consonant gaps.
const VAD_RELEASE_MS: u64 = 250;

/// Audio quality profile selection.
#[derive(Clone, Debug, Default)]
pub enum AudioProfile {
    /// Speech-optimised (Voip application, mono, denoiser on, VAD on).
    #[default]
    Standard,
    /// Full-range audio (Audio application, stereo 128 kbps, denoiser/VAD off).
    Music,
    /// All parameters configurable via the custom_* fields on VoiceSettings.
    Custom,
}

/// Configuration the client can tune in its settings UI.
#[derive(Clone, Debug, Default)]
pub struct VoiceSettings {
    pub input_device: Option<String>,
    pub output_device: Option<String>,
    /// VAD threshold override used in Standard and Custom profiles.
    /// None uses DEFAULT_VAD_THRESHOLD.
    pub vad_threshold: Option<f32>,
    /// Active audio profile.
    pub audio_profile: AudioProfile,
    // Custom profile overrides — only used when audio_profile = Custom.
    pub custom_bitrate: Option<u32>,
    pub custom_app: Option<String>,
    pub custom_noise_suppress: Option<bool>,
    pub custom_vad: Option<bool>,
    pub custom_vad_threshold: Option<f32>,
    pub custom_channels: Option<u16>,
    pub custom_frame_ms: Option<u32>,
    pub custom_complexity: Option<u32>,
    /// Public keys whose audio is dropped on arrival: people the user
    /// blocked. Shared, so the shell can change it mid-call.
    pub silenced: Arc<std::sync::RwLock<HashSet<String>>>,
}

impl VoiceSettings {
    /// Resolve the active profile into a flat `EffectiveVoiceConfig`.
    pub fn effective_config(&self) -> EffectiveVoiceConfig {
        match self.audio_profile {
            AudioProfile::Standard => EffectiveVoiceConfig {
                vad_threshold: self.vad_threshold.unwrap_or(DEFAULT_VAD_THRESHOLD),
                ..EffectiveVoiceConfig::default()
            },
            AudioProfile::Music => EffectiveVoiceConfig {
                opus_app: audiopus::Application::Audio,
                bitrate: Some(128),
                // Mono, like every other profile: `capture.rs` averages the
                // device's channels down to one before anything downstream
                // sees them, and `codec.rs` builds the decoder with
                // `Channels::Mono`. A stereo encoder fed that mono buffer
                // reads it as half as many interleaved pairs, so each channel
                // carried the signal decimated by two with no filter — the far
                // end heard the speaker plus an aliased, pitch-shifted copy.
                // Stereo needs a stereo capture path first.
                channels: audiopus::Channels::Mono,
                frame_duration_ms: 20,
                complexity: 9,
                noise_suppress: false,
                vad_enabled: false,
                vad_threshold: DEFAULT_VAD_THRESHOLD,
            },
            AudioProfile::Custom => EffectiveVoiceConfig {
                opus_app: match self.custom_app.as_deref() {
                    Some("audio") => audiopus::Application::Audio,
                    Some("lowdelay") => audiopus::Application::LowDelay,
                    _ => audiopus::Application::Voip,
                },
                bitrate: self.custom_bitrate,
                // `custom_channels` is deliberately not read — see the music
                // arm above. The setting is gone from the UI.
                channels: audiopus::Channels::Mono,
                frame_duration_ms: self.custom_frame_ms.unwrap_or(20),
                complexity: self.custom_complexity.unwrap_or(5),
                noise_suppress: self.custom_noise_suppress.unwrap_or(true),
                vad_enabled: self.custom_vad.unwrap_or(true),
                vad_threshold: self
                    .custom_vad_threshold
                    .or(self.vad_threshold)
                    .unwrap_or(DEFAULT_VAD_THRESHOLD),
            },
        }
    }
}

/// One encoded Opus packet leaving the pipeline, for a carrier to seal and
/// send. `ts` is the 48 kHz sample clock a carrier that stamps its own packets
/// (the SDK does) may ignore.
#[derive(Debug)]
pub struct OutFrame {
    pub opus: Vec<u8>,
    pub ts: u32,
}

/// One opened Opus packet arriving from the relay, for the pipeline to
/// decode and play. The carrier has already checked the sender's key and the
/// replay watermark.
#[derive(Debug)]
pub struct InFrame {
    pub sender_id: u16,
    /// The speaker's public key, as the roster names it.
    pub from: String,
    pub whisper: bool,
    /// The sender's own packet counter.
    pub ctr: u64,
    pub opus: Vec<u8>,
}

/// Inbound voice loss for one sender, folded from the packet counter.
///
/// The counter is the sender's own monotonic sequence and sits in the
/// cleartext header, so gaps are visible without decrypting anything.
/// Out-of-order and replayed packets count as received but never move the
/// high-water mark backwards — reordering is not loss on a datagram path, and
/// treating it as loss is how a healthy call reads as a broken one.
///
/// Mirrors the web client's `connectionStats.ts` deliberately: the same
/// number under the same name on both clients, or the two answer the same
/// question differently.
#[derive(Debug, Clone, Copy)]
pub struct LossTracker {
    highest_ctr: u64,
    first_ctr: u64,
    received: u64,
}

impl LossTracker {
    pub fn first(ctr: u64) -> Self {
        Self {
            highest_ctr: ctr,
            first_ctr: ctr,
            received: 1,
        }
    }

    pub fn track(&mut self, ctr: u64) {
        self.highest_ctr = self.highest_ctr.max(ctr);
        self.first_ctr = self.first_ctr.min(ctr);
        self.received += 1;
    }

    /// Loss as a percentage, or `None` until there is a span to judge.
    ///
    /// Expected comes from the counter span rather than from elapsed time: a
    /// sender who is simply silent sends nothing, and time-based arithmetic
    /// would report that silence as total loss.
    pub fn percent(&self) -> Option<f32> {
        let expected = self.highest_ctr.saturating_sub(self.first_ctr) + 1;
        if expected <= 1 {
            return None;
        }
        let lost = expected.saturating_sub(self.received);
        Some(((lost as f32 / expected as f32) * 1000.0).round() / 10.0)
    }
}

fn resolve_opus_rate(device_rate: u32) -> u32 {
    match device_rate {
        8000 | 12000 | 16000 | 24000 | 48000 => device_rate,
        _ => {
            tracing::warn!("Device rate {device_rate} Hz not supported by Opus, using 48000 Hz");
            48000
        }
    }
}

/// Packet `ts` counts 48 kHz units whatever rate the device captured at
/// (wire spec; the web client reads it that way).
fn packet_ts_step(frame_size: usize, opus_rate: u32) -> u32 {
    (frame_size as u64 * 48_000 / opus_rate as u64) as u32
}

pub struct AudioPipeline {
    _capture: AudioCapture,
    _playback: AudioPlayback,
    tasks: Vec<JoinHandle<()>>,
    /// Receives `true` when voice activity starts, `false` when it ends.
    /// Available on pipelines started with `start_p2p` / `start_loopback_*`.
    pub speaking_rx: Option<mpsc::UnboundedReceiver<bool>>,
    /// Receives the post-denoise RMS level of each captured frame (decimated
    /// to ~20 Hz). Range is roughly 0..0.3 for normal speech.
    pub level_rx: Option<mpsc::UnboundedReceiver<f32>>,
    /// Receives `(sender_id, is_whisper)` events when a sender's whisper state
    /// transitions. `true` = whisper packets started arriving; `false` = stopped.
    /// Available on pipelines started with `start_p2p` / `start_p2p_with_settings`.
    pub whisper_rx: Option<mpsc::UnboundedReceiver<(u16, bool)>>,
    /// When set, the send task drops outbound packets before they hit the
    /// socket. Capture and VAD continue so the user still sees their level.
    pub muted: Arc<AtomicBool>,
    /// When set, the receive task drops decoded frames instead of pushing
    /// them into playback. The carrier keeps delivering -- packets would
    /// otherwise just accumulate in kernel/SCTP buffers either way; doing it
    /// explicitly keeps the rest of the pipeline calm.
    pub deafened: Arc<AtomicBool>,
    /// Per-sender gain map: sender_id → gain multiplier [0.0, 2.0], default 1.0.
    /// Shared with the pipeline's receive task; update to control each speaker's volume.
    pub gain_map: Arc<TokioRwLock<HashMap<u16, f32>>>,
    /// Roster map: sender_id → pubkey. Updated by the Tauri WS handler on voice_roster_update.
    pub roster_map: Arc<TokioRwLock<HashMap<u16, String>>>,
    /// Per-sender inbound loss, folded from the cleartext `ctr` of every
    /// packet that opened and decoded. Read by the shell for the connection
    /// readout; empty until something has actually been heard.
    pub inbound_loss: Arc<TokioRwLock<HashMap<u16, LossTracker>>>,
    /// Where a carrier (the SDK's room, or the paired-device `LegacyLink`)
    /// delivers the packets it opened. The pipeline decodes and plays them.
    pub frames_in: mpsc::UnboundedSender<InFrame>,
    /// The encoded packets to send, for a carrier to take (once) and seal.
    /// This is the only thing between the encoder and the wire, so sealing
    /// and sending run on the carrier's own task, never behind a UI call.
    pub opus_out: Option<mpsc::UnboundedReceiver<OutFrame>>,
    /// Soundboard clip currently being mixed into the outbound stream, if
    /// any (soundboard.md §1). `None` = nothing playing. Set this to `Some`
    /// with samples already resampled to `opus_rate` -- the send task mixes
    /// it in once per captured frame, ahead of Opus encoding, and clears it
    /// back to `None` when the clip drains. Only one clip at a time: a new
    /// clip replaces whatever's still playing rather than queuing.
    pub active_clip: Arc<Mutex<Option<ActiveClip>>>,
    /// The sample rate the send task's frames are captured/encoded at.
    /// Callers must resample a decoded clip (always 48 kHz PCM) to this
    /// rate before storing it in `active_clip`.
    pub opus_rate: u32,
}

impl AudioPipeline {
    pub async fn start_loopback() -> Result<Self> {
        Self::start_loopback_with_settings(VoiceSettings::default()).await
    }

    pub async fn start_loopback_with_settings(settings: VoiceSettings) -> Result<Self> {
        let capture_rb = HeapRb::<f32>::new(RING_BUFFER_SIZE);
        let (capture_prod, mut capture_cons) = capture_rb.split();

        let playback_rb = HeapRb::<f32>::new(RING_BUFFER_SIZE);
        let (mut playback_prod, playback_cons) = playback_rb.split();

        let capture =
            AudioCapture::start_with_device(capture_prod, settings.input_device.as_deref())?;
        let active_clip: Arc<Mutex<Option<ActiveClip>>> = Arc::new(Mutex::new(None));
        let playback = AudioPlayback::start_with_device(
            playback_cons,
            settings.output_device.as_deref(),
            active_clip.clone(),
        )?;

        let cfg = EffectiveVoiceConfig::default();
        let opus_rate = resolve_opus_rate(capture.actual_sample_rate);
        let frame_size = codec::frame_size_for_rate_and_ms(opus_rate, cfg.frame_duration_ms);
        let (level_tx, level_rx) = mpsc::unbounded_channel::<f32>();

        let task = tokio::spawn(async move {
            let mut encoder = match VoiceEncoder::new(opus_rate, &cfg) {
                Ok(e) => e,
                Err(err) => {
                    tracing::error!(error = %err, "Loopback: failed to create encoder, task exiting");
                    return;
                }
            };
            let mut decoder = match VoiceDecoder::new(opus_rate) {
                Ok(d) => d,
                Err(err) => {
                    tracing::error!(error = %err, "Loopback: failed to create decoder, task exiting");
                    return;
                }
            };
            let mut denoiser = Denoiser::new();
            denoiser.bypass = !cfg.noise_suppress;
            let mut read_buf = vec![0.0f32; frame_size];
            let mut interval = tokio::time::interval(Duration::from_millis(10));
            let mut level_tick: u32 = 0;

            loop {
                interval.tick().await;

                let count = capture_cons.pop_slice(&mut read_buf);
                if count == 0 {
                    continue;
                }

                // Denoise → encode → decode → playback
                let denoised = denoiser.process(&read_buf[..count]);

                level_tick = level_tick.wrapping_add(1);
                if level_tick.is_multiple_of(5) {
                    let _ = level_tx.send(rms_of(&denoised));
                }

                let packets = encoder.encode(&denoised);

                for packet in &packets {
                    match decoder.decode(packet) {
                        Ok(samples) => {
                            let _ = playback_prod.push_slice(samples);
                        }
                        Err(e) => {
                            tracing::warn!("Decode error: {e}");
                        }
                    }
                }
            }
        });

        Ok(Self {
            _capture: capture,
            _playback: playback,
            tasks: vec![task],
            speaking_rx: None,
            level_rx: Some(level_rx),
            whisper_rx: None,
            muted: Arc::new(AtomicBool::new(false)),
            deafened: Arc::new(AtomicBool::new(false)),
            gain_map: Arc::new(TokioRwLock::new(HashMap::new())),
            roster_map: Arc::new(TokioRwLock::new(HashMap::new())),
            inbound_loss: Arc::new(TokioRwLock::new(HashMap::new())),
            frames_in: mpsc::unbounded_channel().0,
            opus_out: None,
            active_clip,
            opus_rate,
        })
    }

    /// Voice-channel mode: capture → denoise → encode → `opus_out`, and
    /// `frames_in` → decode → playback. What carries the packets to and from
    /// the hub is the caller's: take `opus_out` and feed `frames_in`.
    pub async fn start_p2p() -> Result<Self> {
        Self::start_p2p_with_settings(VoiceSettings::default()).await
    }

    pub async fn start_p2p_with_settings(settings: VoiceSettings) -> Result<Self> {
        let capture_rb = HeapRb::<f32>::new(RING_BUFFER_SIZE);
        let (capture_prod, mut capture_cons) = capture_rb.split();

        let playback_rb = HeapRb::<f32>::new(RING_BUFFER_SIZE);
        let (playback_prod, playback_cons) = playback_rb.split();

        let capture =
            AudioCapture::start_with_device(capture_prod, settings.input_device.as_deref())?;
        let active_clip: Arc<Mutex<Option<ActiveClip>>> = Arc::new(Mutex::new(None));
        let playback = AudioPlayback::start_with_device(
            playback_cons,
            settings.output_device.as_deref(),
            active_clip.clone(),
        )?;

        // Resolve the active profile once; all sub-tasks use the same snapshot.
        let cfg = settings.effective_config();

        let (level_tx, level_rx) = mpsc::unbounded_channel::<f32>();

        let opus_rate = resolve_opus_rate(capture.actual_sample_rate);
        let frame_size = codec::frame_size_for_rate_and_ms(opus_rate, cfg.frame_duration_ms);

        let (speaking_tx, speaking_rx) = mpsc::unbounded_channel::<bool>();
        let (whisper_tx, whisper_rx) = mpsc::unbounded_channel::<(u16, bool)>();

        let muted = Arc::new(AtomicBool::new(false));
        let deafened = Arc::new(AtomicBool::new(false));

        let gain_map = Arc::new(TokioRwLock::new(HashMap::<u16, f32>::new()));
        let roster_map = Arc::new(TokioRwLock::new(HashMap::<u16, String>::new()));
        let inbound_loss = Arc::new(TokioRwLock::new(HashMap::<u16, LossTracker>::new()));
        let (frames_in, frames_rx) = mpsc::unbounded_channel::<InFrame>();
        let (out_tx, opus_out) = mpsc::unbounded_channel::<OutFrame>();

        // Send task: capture → denoise → encode → `opus_out`, plus RMS-based VAD + level meter.
        let send_muted = muted.clone();
        let send_active_clip = active_clip.clone();
        let vad_enabled = cfg.vad_enabled;
        let vad_threshold = cfg.vad_threshold;
        let send_task = tokio::spawn(async move {
            let mut encoder = match VoiceEncoder::new(opus_rate, &cfg) {
                Ok(e) => e,
                Err(err) => {
                    tracing::error!(error = %err, "Voice send: failed to create encoder, task exiting");
                    return;
                }
            };
            let mut denoiser = Denoiser::new();
            denoiser.bypass = !cfg.noise_suppress;
            let mut read_buf = vec![0.0f32; frame_size];
            let mut interval = tokio::time::interval(Duration::from_millis(10));
            let mut timestamp: u32 = 0;
            let ts_step = packet_ts_step(frame_size, opus_rate);

            let mut is_speaking = false;
            let mut last_active_at: Option<std::time::Instant> = None;
            let mut level_tick: u32 = 0;

            loop {
                interval.tick().await;

                let count = capture_cons.pop_slice(&mut read_buf);
                if count == 0 {
                    // Still fire a release even without new audio.
                    if is_speaking {
                        if let Some(last) = last_active_at {
                            if last.elapsed() > Duration::from_millis(VAD_RELEASE_MS) {
                                is_speaking = false;
                                let _ = speaking_tx.send(false);
                            }
                        }
                    }
                    continue;
                }

                let mut denoised = denoiser.process(&read_buf[..count]);
                let muted_now = send_muted.load(Ordering::Relaxed);
                let mut clip_playing = false;

                // Mix in a playing soundboard clip *after* denoise (mixing
                // before would feed RNNoise a burst of clean synthetic audio
                // it might mistake for noise and suppress) and *before* Opus
                // encode, so the clip rides the caller's own outgoing
                // stream (soundboard.md §1) rather than only playing back
                // locally.
                {
                    let mut clip_slot = send_active_clip.lock().unwrap();
                    if let Some(clip) = clip_slot.as_mut() {
                        // Mute is about the microphone, not the soundboard:
                        // a clip still goes out, over silence (#487).
                        if muted_now {
                            denoised.fill(0.0);
                        }
                        clip_playing = true;
                        if crate::soundboard::mix_clip_into_frame(&mut denoised, clip) {
                            *clip_slot = None;
                        }
                    }
                }

                // Voice activity detection on post-denoise (+ clip-mixed) samples.
                let rms = rms_of(&denoised);

                // Decimate level emission to ~20 Hz (every 5 ticks of 10 ms).
                level_tick = level_tick.wrapping_add(1);
                if level_tick.is_multiple_of(5) {
                    let _ = level_tx.send(rms);
                }

                // Muted, nothing of you goes out, so you are not speaking:
                // the ring used to light while muted and stay lit after.
                let heard = !muted_now || clip_playing;
                if vad_enabled {
                    if heard && rms > vad_threshold {
                        last_active_at = Some(std::time::Instant::now());
                        if !is_speaking {
                            is_speaking = true;
                            let _ = speaking_tx.send(true);
                        }
                    } else if is_speaking {
                        if let Some(last) = last_active_at {
                            if last.elapsed() > Duration::from_millis(VAD_RELEASE_MS) {
                                is_speaking = false;
                                let _ = speaking_tx.send(false);
                            }
                        }
                    }
                } else {
                    // VAD disabled (e.g. Music profile): always transmit.
                    // Speaking from the first audio until muted.
                    if heard != is_speaking {
                        is_speaking = heard;
                        let _ = speaking_tx.send(heard);
                    }
                }

                let packets = encoder.encode(&denoised);

                // While muted: keep the encoder in sync (so unmuting doesn't
                // pop) but drop the bytes before they leave the pipeline. VAD + level
                // already fired above so the local meter still pulses.
                //
                // Silence is suppressed the same way, which is what "drops
                // silence" in the voice settings has always promised and what
                // nothing here actually did: `vad_enabled` only chose how the
                // speaking indicator behaved, and every frame went out
                // regardless. The clip mix is summed into `denoised` before the
                // VAD above, so a playing soundboard clip holds `is_speaking`
                // and is not gated.
                let suppress = (muted_now && !clip_playing) || (vad_enabled && !is_speaking);

                for opus in packets {
                    if !suppress {
                        let _ = out_tx.send(OutFrame {
                            opus,
                            ts: timestamp,
                        });
                    }
                    timestamp = timestamp.wrapping_add(ts_step);
                }
            }
        });

        let recv_task = spawn_receive(
            frames_rx,
            playback_prod,
            opus_rate,
            ReceiveShared {
                silenced: settings.silenced.clone(),
                inbound_loss: inbound_loss.clone(),
                deafened: deafened.clone(),
                gain_map: gain_map.clone(),
                whisper_tx,
            },
        );

        tracing::info!("Voice pipeline started (waiting for a carrier)");

        Ok(Self {
            _capture: capture,
            _playback: playback,
            tasks: vec![send_task, recv_task],
            speaking_rx: Some(speaking_rx),
            level_rx: Some(level_rx),
            whisper_rx: Some(whisper_rx),
            muted,
            deafened,
            gain_map,
            roster_map,
            inbound_loss,
            frames_in,
            opus_out: Some(opus_out),
            active_clip,
            opus_rate,
        })
    }

    pub async fn stop(self) {
        for task in self.tasks {
            task.abort();
        }
    }
}

/// What the receive task shares with the shell.
struct ReceiveShared {
    silenced: Arc<std::sync::RwLock<HashSet<String>>>,
    inbound_loss: Arc<TokioRwLock<HashMap<u16, LossTracker>>>,
    deafened: Arc<AtomicBool>,
    gain_map: Arc<TokioRwLock<HashMap<u16, f32>>>,
    whisper_tx: mpsc::UnboundedSender<(u16, bool)>,
}

/// Opened packets from the carrier -> silenced / deafened filter -> per-sender
/// decoder + gain -> playback, and the whisper state transitions. The carrier
/// has already checked the sender's key and the replay watermark
/// (voice-transport-v2.md).
fn spawn_receive<P>(
    mut frames_rx: mpsc::UnboundedReceiver<InFrame>,
    mut playback_prod: P,
    opus_rate: u32,
    shared: ReceiveShared,
) -> JoinHandle<()>
where
    P: Producer<Item = f32> + Send + 'static,
{
    let ReceiveShared {
        silenced: recv_silenced,
        inbound_loss: recv_inbound_loss,
        deafened: recv_deafened,
        gain_map: recv_gain_map,
        whisper_tx,
    } = shared;
    tokio::spawn(async move {
        // Per-sender decoder map: sender_id → VoiceDecoder
        let mut decoders: HashMap<u16, VoiceDecoder> = HashMap::new();
        // Per-sender whisper state: sender_id → currently_whispering
        let mut whisper_state: HashMap<u16, bool> = HashMap::new();

        while let Some(frame) = frames_rx.recv().await {
            // Track whisper state transitions before checking deafened,
            // so indicators update even when deafened.
            let was_whispering = whisper_state
                .get(&frame.sender_id)
                .copied()
                .unwrap_or(false);
            if frame.whisper != was_whispering {
                whisper_state.insert(frame.sender_id, frame.whisper);
                let _ = whisper_tx.send((frame.sender_id, frame.whisper));
            }

            if recv_deafened.load(Ordering::Relaxed) {
                continue;
            }
            if recv_silenced
                .read()
                .map(|s| s.contains(&frame.from))
                .unwrap_or(false)
            {
                continue;
            }

            // Counted here and nowhere earlier: a packet that failed to
            // open is not a packet this sender sent us, and counting it
            // would make a wrong key look like a clean line.
            {
                let mut loss = recv_inbound_loss.write().await;
                loss.entry(frame.sender_id)
                    .and_modify(|t| t.track(frame.ctr))
                    .or_insert_with(|| LossTracker::first(frame.ctr));
            }

            // Get or create a decoder for this sender. If decoder
            // construction fails (e.g. bad opus_rate), skip this packet
            // rather than panicking inside the receive task.
            let decoder = match decoders.entry(frame.sender_id) {
                std::collections::hash_map::Entry::Occupied(e) => e.into_mut(),
                std::collections::hash_map::Entry::Vacant(e) => {
                    match VoiceDecoder::new(opus_rate) {
                        Ok(d) => e.insert(d),
                        Err(err) => {
                            tracing::warn!(
                                sender_id = frame.sender_id,
                                error = %err,
                                "Failed to create decoder for sender, dropping packet"
                            );
                            continue;
                        }
                    }
                }
            };

            match decoder.decode(&frame.opus) {
                Ok(samples) => {
                    // Apply per-sender gain
                    let gain = {
                        let gm = recv_gain_map.read().await;
                        *gm.get(&frame.sender_id).unwrap_or(&1.0f32)
                    };
                    if gain == 0.0 {
                        // Fully muted: skip
                    } else if (gain - 1.0f32).abs() < 0.001 {
                        // Unity gain: push as-is
                        let _ = playback_prod.push_slice(samples);
                    } else {
                        // Apply gain
                        let gained: Vec<f32> = samples
                            .iter()
                            .map(|s| (s * gain).clamp(-1.0, 1.0))
                            .collect();
                        let _ = playback_prod.push_slice(&gained);
                    }
                }
                Err(e) => {
                    tracing::warn!("Decode error from sender {}: {e}", frame.sender_id);
                }
            }
        }
    })
}

fn rms_of(samples: &[f32]) -> f32 {
    if samples.is_empty() {
        return 0.0;
    }
    let sum_sq: f32 = samples.iter().map(|s| s * s).sum();
    (sum_sq / samples.len() as f32).sqrt()
}

#[cfg(test)]
mod receive_tests {
    use super::*;
    use ringbuf::traits::Consumer;
    use ringbuf::HeapCons;

    /// One 20 ms Opus packet of a steady tone, the way the send task makes them.
    fn tone_packet() -> Vec<u8> {
        let mut encoder = VoiceEncoder::new(48_000, &EffectiveVoiceConfig::default()).unwrap();
        let samples: Vec<f32> = (0..960).map(|i| 0.5 * (i as f32 * 0.1).sin()).collect();
        encoder.encode(&samples).remove(0)
    }

    struct Rig {
        frames_in: mpsc::UnboundedSender<InFrame>,
        playback: HeapCons<f32>,
        shared_silenced: Arc<std::sync::RwLock<HashSet<String>>>,
        deafened: Arc<AtomicBool>,
        gain_map: Arc<TokioRwLock<HashMap<u16, f32>>>,
        inbound_loss: Arc<TokioRwLock<HashMap<u16, LossTracker>>>,
        whisper_rx: mpsc::UnboundedReceiver<(u16, bool)>,
        task: JoinHandle<()>,
    }

    fn rig() -> Rig {
        let (frames_in, frames_rx) = mpsc::unbounded_channel();
        let (prod, playback) = HeapRb::<f32>::new(RING_BUFFER_SIZE).split();
        let (whisper_tx, whisper_rx) = mpsc::unbounded_channel();
        let shared_silenced = Arc::new(std::sync::RwLock::new(HashSet::new()));
        let deafened = Arc::new(AtomicBool::new(false));
        let gain_map = Arc::new(TokioRwLock::new(HashMap::new()));
        let inbound_loss = Arc::new(TokioRwLock::new(HashMap::new()));
        let task = spawn_receive(
            frames_rx,
            prod,
            48_000,
            ReceiveShared {
                silenced: shared_silenced.clone(),
                inbound_loss: inbound_loss.clone(),
                deafened: deafened.clone(),
                gain_map: gain_map.clone(),
                whisper_tx,
            },
        );
        Rig {
            frames_in,
            playback,
            shared_silenced,
            deafened,
            gain_map,
            inbound_loss,
            whisper_rx,
            task,
        }
    }

    fn frame(sender_id: u16, from: &str, ctr: u64, whisper: bool, opus: &[u8]) -> InFrame {
        InFrame {
            sender_id,
            from: from.to_string(),
            whisper,
            ctr,
            opus: opus.to_vec(),
        }
    }

    /// Ends the receive task after it has taken everything sent so far, then
    /// reads what reached playback.
    async fn drained(rig: Rig) -> (Vec<f32>, Rig) {
        let Rig {
            frames_in,
            mut playback,
            shared_silenced,
            deafened,
            gain_map,
            inbound_loss,
            whisper_rx,
            task,
        } = rig;
        drop(frames_in);
        task.await.unwrap();
        let mut out = vec![0.0f32; RING_BUFFER_SIZE];
        let n = playback.pop_slice(&mut out);
        out.truncate(n);
        let (frames_in, frames_rx) = mpsc::unbounded_channel();
        drop(frames_rx);
        let (prod, playback) = HeapRb::<f32>::new(8).split();
        drop(prod);
        let rig = Rig {
            frames_in,
            playback,
            shared_silenced,
            deafened,
            gain_map,
            inbound_loss,
            whisper_rx,
            task: tokio::spawn(async {}),
        };
        (out, rig)
    }

    fn energy(samples: &[f32]) -> f32 {
        samples.iter().map(|s| s * s).sum()
    }

    #[tokio::test]
    async fn an_opened_frame_is_decoded_into_playback() {
        let rig = rig();
        rig.frames_in
            .send(frame(3, "alice", 0, false, &tone_packet()))
            .unwrap();
        let (samples, _) = drained(rig).await;
        assert_eq!(samples.len(), 960);
        assert!(energy(&samples) > 1.0, "the tone is audible");
    }

    #[tokio::test]
    async fn per_sender_gain_scales_what_is_played() {
        let rig = rig();
        rig.gain_map.write().await.insert(1, 1.0);
        rig.gain_map.write().await.insert(2, 0.5);
        rig.gain_map.write().await.insert(4, 0.0);
        let opus = tone_packet();
        rig.frames_in.send(frame(1, "a", 0, false, &opus)).unwrap();
        let (full, rig) = drained(rig).await;
        let rig = rig_with_state(rig);
        rig.frames_in.send(frame(2, "b", 0, false, &opus)).unwrap();
        rig.frames_in.send(frame(4, "c", 0, false, &opus)).unwrap();
        let (half, _) = drained(rig).await;
        // The muted sender (gain 0) adds nothing: only the half-gain one is left.
        assert_eq!(half.len(), 960);
        let ratio = energy(&half) / energy(&full);
        assert!(
            (ratio - 0.25).abs() < 0.01,
            "half the amplitude is a quarter of the energy: {ratio}"
        );
    }

    /// A fresh receive task over the state of an earlier one.
    fn rig_with_state(old: Rig) -> Rig {
        let fresh = rig();
        *fresh.shared_silenced.write().unwrap() = old.shared_silenced.read().unwrap().clone();
        fresh
            .deafened
            .store(old.deafened.load(Ordering::Relaxed), Ordering::Relaxed);
        let gains = old.gain_map.try_read().unwrap().clone();
        *fresh.gain_map.try_write().unwrap() = gains;
        fresh
    }

    #[tokio::test]
    async fn a_silenced_sender_is_dropped_and_a_deafened_pipeline_plays_nothing() {
        let rig = rig();
        rig.shared_silenced
            .write()
            .unwrap()
            .insert("blocked".into());
        let opus = tone_packet();
        rig.frames_in
            .send(frame(1, "blocked", 0, false, &opus))
            .unwrap();
        let (samples, rig) = drained(rig).await;
        assert!(samples.is_empty());
        assert!(
            rig.inbound_loss.read().await.is_empty(),
            "a dropped frame is not counted"
        );

        let rig = rig_with_state(rig);
        rig.deafened.store(true, Ordering::Relaxed);
        rig.frames_in
            .send(frame(2, "alice", 0, true, &opus))
            .unwrap();
        let (samples, mut rig) = drained(rig).await;
        assert!(samples.is_empty());
        // The whisper indicator still follows the packets while deafened.
        assert_eq!(rig.whisper_rx.try_recv().unwrap(), (2, true));
    }

    #[tokio::test]
    async fn whisper_transitions_are_reported_once_each() {
        let rig = rig();
        let opus = tone_packet();
        for (ctr, whisper) in [(0, false), (1, true), (2, true), (3, false)] {
            rig.frames_in
                .send(frame(5, "alice", ctr, whisper, &opus))
                .unwrap();
        }
        let (_, mut rig) = drained(rig).await;
        assert_eq!(rig.whisper_rx.try_recv().unwrap(), (5, true));
        assert_eq!(rig.whisper_rx.try_recv().unwrap(), (5, false));
        assert!(rig.whisper_rx.try_recv().is_err());
    }

    #[tokio::test]
    async fn loss_is_counted_from_the_counter_of_frames_that_played() {
        let rig = rig();
        let opus = tone_packet();
        for ctr in [0, 1, 3] {
            rig.frames_in
                .send(frame(7, "alice", ctr, false, &opus))
                .unwrap();
        }
        let (_, rig) = drained(rig).await;
        let loss = rig.inbound_loss.read().await;
        assert_eq!(loss[&7].percent(), Some(25.0));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn packet_ts_counts_48khz_units_at_any_opus_rate() {
        for rate in [8000u32, 16000, 24000, 48000] {
            let frame = codec::frame_size_for_rate_and_ms(rate, 20);
            assert_eq!(packet_ts_step(frame, rate), 960, "{rate} Hz");
        }
        assert_eq!(
            packet_ts_step(codec::frame_size_for_rate_and_ms(16000, 60), 16000),
            2880
        );
    }
}

#[cfg(test)]
mod loss_tests {
    use super::LossTracker;

    #[test]
    fn one_packet_is_not_enough_to_judge() {
        assert_eq!(LossTracker::first(0).percent(), None);
    }

    #[test]
    fn a_clean_run_is_zero_and_a_gap_is_counted() {
        let mut t = LossTracker::first(0);
        for ctr in 1..=9 {
            t.track(ctr);
        }
        assert_eq!(t.percent(), Some(0.0));

        // 10 sent, one of them never arrived.
        let mut gappy = LossTracker::first(0);
        for ctr in [1, 2, 3, 4, 6, 7, 8, 9] {
            gappy.track(ctr);
        }
        assert_eq!(gappy.percent(), Some(10.0));
    }

    #[test]
    fn reordering_is_not_loss() {
        // The same ten packets, delivered out of order. A tracker that let the
        // high-water mark move backwards would report loss on a clean line.
        let mut t = LossTracker::first(3);
        for ctr in [1, 0, 2, 5, 4, 9, 6, 8, 7] {
            t.track(ctr);
        }
        assert_eq!(t.percent(), Some(0.0));
    }
}
