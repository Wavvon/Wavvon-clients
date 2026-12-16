//! The voice carrier for every identity the SDK cannot carry yet.
//!
//! A plain identity, seated by the hub as itself, talks to a room through
//! `wavvon-sdk`, which owns the signalling, key distribution, sealing, pacing
//! and the data channel. The SDK joins as the identity it was built with: it
//! publishes the DH key under that key's own name (the hub refuses that for an
//! identity seated as its master, which is every entropy-holding one) and
//! refuses a DH key that is not derived from its own seed (a paired device's is
//! the master's canonical scalar, Wavvon-server#604). Until the SDK can sign
//! the record as the seated identity and wrap with a scalar, those rooms run
//! through this module, exactly as before the SDK took over the rest: the shell
//! distributes keys over the hub socket, and `LegacyLink` seals what the audio
//! pipeline produces, opens what the relay delivers, and hands both on.
//!
//! Delete this module, `crypto.rs`, `transport.rs` and
//! `protocol::ReceivedVoicePacket` together with the shell's
//! `voice_keys.rs` once the SDK can carry both.

use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

use tokio::sync::mpsc;
use tokio::sync::RwLock;
use tokio::task::JoinHandle;

use crate::pipeline::{InFrame, OutFrame};
use crate::protocol::ReceivedVoicePacket;
use crate::transport::VoiceTransport;

/// How long the receive task sleeps between polls while waiting for the
/// WebRTC session to come up (set once `voice_joined` delivers the token and
/// the connect task has the hub's answer).
const TRANSPORT_POLL_MS: u64 = 100;

// ---------------------------------------------------------------------------
// Voice-transport v2 key state (docs/docs/voice-transport-v2.md)
// ---------------------------------------------------------------------------

/// One sender-key generation: the 32-byte AES key, its 4-byte nonce salt,
/// and its `key_id` generation counter. `Copy` -- this is small and passed
/// around by value between the WS layer (which owns key distribution) and
/// the link tasks (which only seal/open packets with it).
#[derive(Clone, Copy, Debug)]
pub struct SenderKeyGen {
    pub sender_key: [u8; 32],
    pub nonce_salt: [u8; 4],
    pub key_id: u32,
}

/// Shared voice-key state for a running voice session. Keyed by pubkey (not
/// `sender_id` -- a roster slot is per-join, pubkey is the stable identity
/// the key belongs to); the send task only ever needs `own`, the receive
/// task resolves `sender_id -> pubkey` via the existing roster map before
/// looking a remote key up here.
///
/// Owned behind a single `Arc<RwLock<VoiceKeys>>` shared between the pipeline
/// and the desktop shell's WS/key-distribution code
/// (`apps/desktop/src-tauri/src/voice_keys.rs`), which populates `own` on
/// join/rotate and `remote` on `voice_key_received`.
pub struct VoiceKeys {
    /// My own current sending key. `None` until the WS layer generates one
    /// (voice-transport-v2.md: joiner generates key_id=1 on join).
    pub own: Option<SenderKeyGen>,
    /// My own per-key monotonic packet counter. An atomic so the hot send
    /// path only needs a *read* lock on the outer `RwLock<VoiceKeys>`.
    own_ctr: AtomicU64,
    /// pubkey -> up to 2 known generations (spec: "keep the last 2
    /// generations per sender to ride out rotation races").
    remote: HashMap<String, Vec<SenderKeyGen>>,
    /// Replay guard: `(sender_id, key_id) -> highest ctr seen`.
    watermarks: HashMap<(u16, u32), u64>,
}

impl Default for VoiceKeys {
    fn default() -> Self {
        Self::new()
    }
}

impl VoiceKeys {
    pub fn new() -> Self {
        Self {
            own: None,
            own_ctr: AtomicU64::new(0),
            remote: HashMap::new(),
            watermarks: HashMap::new(),
        }
    }

    /// Sets/rotates our own sending key, resetting the packet counter for
    /// the new generation.
    pub fn set_own(&mut self, gen: SenderKeyGen) {
        self.own = Some(gen);
        self.own_ctr.store(0, Ordering::Relaxed);
    }

    /// Allocates the next packet counter for our own key. Interior
    /// mutability (atomic) so the send task only needs a read lock.
    pub fn next_ctr(&self) -> u64 {
        self.own_ctr.fetch_add(1, Ordering::Relaxed)
    }

    /// Records a remote sender's key generation, keeping at most the last 2
    /// per sender.
    pub fn insert_remote(&mut self, pubkey: &str, gen: SenderKeyGen) {
        let gens = self.remote.entry(pubkey.to_string()).or_default();
        gens.retain(|g| g.key_id != gen.key_id);
        gens.push(gen);
        if gens.len() > 2 {
            gens.remove(0);
        }
    }

    /// Looks up a remote sender's key generation by `key_id`. `None` means
    /// "unknown (sender, key_id)" -- the caller drops the packet (spec).
    pub fn find_remote(&self, pubkey: &str, key_id: u32) -> Option<SenderKeyGen> {
        self.remote
            .get(pubkey)?
            .iter()
            .find(|g| g.key_id == key_id)
            .copied()
    }

    /// Replay guard: per-`(sender_id, key_id)` highest-`ctr` watermark.
    /// Returns `true` (and advances the watermark) when `ctr` is newer than
    /// anything seen for this key; `false` for at-or-below (drop).
    ///
    /// A single watermark, not a sliding-window bitmap -- the spec
    /// explicitly accepts this ("small reorder window allowed"); upgrade to
    /// a bitmap if real-network reordering turns out to matter in practice.
    pub fn check_replay(&mut self, sender_id: u16, key_id: u32, ctr: u64) -> bool {
        if self.is_replay(sender_id, key_id, ctr) {
            return false;
        }
        self.mark_seen(sender_id, key_id, ctr);
        true
    }

    /// Whether `ctr` is at or below the watermark, without moving it.
    pub fn is_replay(&self, sender_id: u16, key_id: u32, ctr: u64) -> bool {
        self.watermarks
            .get(&(sender_id, key_id))
            .is_some_and(|&max_seen| ctr <= max_seen)
    }

    /// Moves the watermark to `ctr`. Only for a packet that opened: a forged
    /// one must not be able to lock the real sender out.
    pub fn mark_seen(&mut self, sender_id: u16, key_id: u32, ctr: u64) {
        self.watermarks.insert((sender_id, key_id), ctr);
    }
}

/// The shared handles the shell fills in as the room comes up: the data
/// channel once the hub has answered the offer, and the key state its key
/// distribution maintains.
#[derive(Clone)]
pub struct LegacyHandles {
    pub transport: Arc<RwLock<Option<Arc<VoiceTransport>>>>,
    pub voice_keys: Arc<RwLock<VoiceKeys>>,
}

/// Seals outgoing frames and opens incoming ones around a [`VoiceTransport`].
/// Sealing and sending run on their own task, fed by the audio pipeline.
pub struct LegacyLink {
    handles: LegacyHandles,
    tasks: Vec<JoinHandle<()>>,
}

/// The sealed uplink packet for one encoded frame.
fn seal_frame(gen: &SenderKeyGen, ctr: u64, frame: &OutFrame) -> Vec<u8> {
    crate::crypto::voice_packet_seal(
        &gen.sender_key,
        &gen.nonce_salt,
        gen.key_id,
        ctr,
        frame.ts,
        &frame.opus,
    )
}

/// One relay datagram (routing prefix + sealed packet) to the frame it
/// carries, or `None` when it is to be dropped: too short, a sender with no
/// roster entry yet, a replayed counter, an unknown (sender, key_id), or a
/// packet that does not open.
async fn open_datagram(
    raw: &[u8],
    roster: &RwLock<HashMap<u16, String>>,
    keys: &RwLock<VoiceKeys>,
) -> Option<InFrame> {
    let packet = ReceivedVoicePacket::deserialize(raw).ok()?;
    let (key_id, ctr, _ts) = crate::crypto::peek_header(&packet.sealed)?;
    let from = roster.read().await.get(&packet.sender_id).cloned()?;
    let gen = {
        let keys = keys.read().await;
        if keys.is_replay(packet.sender_id, key_id, ctr) {
            return None;
        }
        keys.find_remote(&from, key_id)?
    };
    match crate::crypto::voice_packet_open(&gen.sender_key, &gen.nonce_salt, &packet.sealed) {
        Ok((_, _, _, opus)) => {
            keys.write().await.mark_seen(packet.sender_id, key_id, ctr);
            Some(InFrame {
                sender_id: packet.sender_id,
                from,
                whisper: packet.is_whisper(),
                ctr,
                opus,
            })
        }
        Err(e) => {
            tracing::warn!(
                sender_id = packet.sender_id,
                error = %e,
                "Voice packet decrypt failed, dropping"
            );
            None
        }
    }
}

impl LegacyLink {
    /// Starts the two tasks. `roster` maps a relay `sender_id` to the public
    /// key whose sender key opens its packets.
    pub fn start(
        mut opus_out: mpsc::UnboundedReceiver<OutFrame>,
        frames_in: mpsc::UnboundedSender<InFrame>,
        roster: Arc<RwLock<HashMap<u16, String>>>,
    ) -> Self {
        let handles = LegacyHandles {
            transport: Arc::new(RwLock::new(None)),
            voice_keys: Arc::new(RwLock::new(VoiceKeys::new())),
        };

        let send_transport = handles.transport.clone();
        let send_keys = handles.voice_keys.clone();
        let send = tokio::spawn(async move {
            while let Some(frame) = opus_out.recv().await {
                let (gen, ctr) = {
                    let keys = send_keys.read().await;
                    let Some(gen) = keys.own else {
                        // No sender key yet (still joining): drop.
                        continue;
                    };
                    (gen, keys.next_ctr())
                };
                let sealed = seal_frame(&gen, ctr, &frame);
                // No session yet (still connecting): drop, like a muted frame.
                // Voice is unreliable and unordered by design, so nothing queues.
                let conn = send_transport.read().await.clone();
                if let Some(conn) = conn {
                    if let Err(e) = conn.send_datagram(&sealed) {
                        tracing::warn!("Voice send error: {e}");
                    }
                }
            }
        });

        let recv_transport = handles.transport.clone();
        let recv_keys = handles.voice_keys.clone();
        let recv = tokio::spawn(async move {
            loop {
                let conn = recv_transport.read().await.clone();
                let Some(conn) = conn else {
                    tokio::time::sleep(Duration::from_millis(TRANSPORT_POLL_MS)).await;
                    continue;
                };
                let raw = match conn.recv_datagram().await {
                    Ok(raw) => raw,
                    Err(e) => {
                        tracing::warn!("Voice recv error: {e}");
                        tokio::time::sleep(Duration::from_millis(TRANSPORT_POLL_MS)).await;
                        continue;
                    }
                };
                if let Some(frame) = open_datagram(&raw, &roster, &recv_keys).await {
                    let _ = frames_in.send(frame);
                }
            }
        });

        Self {
            handles,
            tasks: vec![send, recv],
        }
    }

    pub fn handles(&self) -> LegacyHandles {
        self.handles.clone()
    }

    pub fn stop(self) {
        for task in &self.tasks {
            task.abort();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn gen(key_id: u32) -> SenderKeyGen {
        SenderKeyGen {
            sender_key: [7u8; 32],
            nonce_salt: [1, 2, 3, 4],
            key_id,
        }
    }

    /// What the relay delivers: its 3-byte routing prefix, then the sealed packet.
    fn relayed(sender_id: u16, packet_type: u8, sealed: &[u8]) -> Vec<u8> {
        let mut raw = sender_id.to_be_bytes().to_vec();
        raw.push(packet_type);
        raw.extend_from_slice(sealed);
        raw
    }

    async fn listener() -> (RwLock<HashMap<u16, String>>, RwLock<VoiceKeys>) {
        let roster = RwLock::new(HashMap::from([(5u16, "alice".to_string())]));
        let mut keys = VoiceKeys::new();
        keys.insert_remote("alice", gen(9));
        (roster, RwLock::new(keys))
    }

    #[tokio::test]
    async fn a_sealed_frame_opens_to_the_same_bytes() {
        let (roster, keys) = listener().await;
        let frame = OutFrame {
            opus: vec![0xf8, 1, 2, 3],
            ts: 960,
        };
        let sealed = seal_frame(&gen(9), 4, &frame);
        let opened = open_datagram(&relayed(5, 0, &sealed), &roster, &keys)
            .await
            .expect("opens");
        assert_eq!(opened.opus, frame.opus);
        assert_eq!(opened.from, "alice");
        assert_eq!(
            (opened.sender_id, opened.ctr, opened.whisper),
            (5, 4, false)
        );
    }

    #[tokio::test]
    async fn a_whisper_packet_is_marked() {
        let (roster, keys) = listener().await;
        let sealed = seal_frame(
            &gen(9),
            0,
            &OutFrame {
                opus: vec![1],
                ts: 0,
            },
        );
        let opened = open_datagram(&relayed(5, 1, &sealed), &roster, &keys)
            .await
            .expect("opens");
        assert!(opened.whisper);
    }

    #[tokio::test]
    async fn replays_unknown_senders_and_unknown_keys_are_dropped() {
        let (roster, keys) = listener().await;
        let frame = OutFrame {
            opus: vec![1],
            ts: 0,
        };
        let sealed = seal_frame(&gen(9), 2, &frame);
        assert!(open_datagram(&relayed(5, 0, &sealed), &roster, &keys)
            .await
            .is_some());
        // The same counter again.
        assert!(open_datagram(&relayed(5, 0, &sealed), &roster, &keys)
            .await
            .is_none());
        // A sender the roster does not know yet.
        let next = seal_frame(&gen(9), 3, &frame);
        assert!(open_datagram(&relayed(6, 0, &next), &roster, &keys)
            .await
            .is_none());
        // A key generation nobody offered.
        let other = seal_frame(&gen(10), 4, &frame);
        assert!(open_datagram(&relayed(5, 0, &other), &roster, &keys)
            .await
            .is_none());
        // Too short to be a packet at all.
        assert!(open_datagram(&[0, 5], &roster, &keys).await.is_none());
    }

    #[tokio::test]
    async fn a_tampered_packet_does_not_move_the_watermark() {
        let (roster, keys) = listener().await;
        let frame = OutFrame {
            opus: vec![1, 2, 3],
            ts: 0,
        };
        let mut forged = seal_frame(&gen(9), 8, &frame);
        let last = forged.len() - 1;
        forged[last] ^= 0xff;
        assert!(open_datagram(&relayed(5, 0, &forged), &roster, &keys)
            .await
            .is_none());
        // The genuine packet with the same counter still gets through.
        let sealed = seal_frame(&gen(9), 8, &frame);
        assert!(open_datagram(&relayed(5, 0, &sealed), &roster, &keys)
            .await
            .is_some());
    }

    #[test]
    fn replay_guard_accepts_first_packet_at_ctr_zero() {
        let mut keys = VoiceKeys::new();
        assert!(keys.check_replay(1, 99, 0));
    }

    #[test]
    fn replay_guard_accepts_strictly_increasing_ctr() {
        let mut keys = VoiceKeys::new();
        assert!(keys.check_replay(1, 99, 0));
        assert!(keys.check_replay(1, 99, 1));
        assert!(keys.check_replay(1, 99, 5));
    }

    #[test]
    fn replay_guard_rejects_at_or_below_watermark() {
        let mut keys = VoiceKeys::new();
        assert!(keys.check_replay(1, 99, 5));
        assert!(!keys.check_replay(1, 99, 5)); // replay of the same ctr
        assert!(!keys.check_replay(1, 99, 3)); // reorder past the window
    }

    #[test]
    fn replay_guard_watermarks_are_independent_per_sender_and_key_id() {
        let mut keys = VoiceKeys::new();
        assert!(keys.check_replay(1, 99, 5));
        // Different sender_id: independent watermark.
        assert!(keys.check_replay(2, 99, 0));
        // Same sender, rotated key_id: independent watermark (a rotation
        // race must not lock the new generation out).
        assert!(keys.check_replay(1, 100, 0));
    }

    #[test]
    fn remote_keys_keep_only_last_two_generations() {
        let mut keys = VoiceKeys::new();
        let gen = |key_id| SenderKeyGen {
            sender_key: [0u8; 32],
            nonce_salt: [0u8; 4],
            key_id,
        };
        keys.insert_remote("pk1", gen(1));
        keys.insert_remote("pk1", gen(2));
        keys.insert_remote("pk1", gen(3));
        assert!(keys.find_remote("pk1", 1).is_none());
        assert!(keys.find_remote("pk1", 2).is_some());
        assert!(keys.find_remote("pk1", 3).is_some());
    }
}
