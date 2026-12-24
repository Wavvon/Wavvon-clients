use serde::{Deserialize, Serialize};

// ---------------------------------------------------------------------------
// Hub / session DTOs
// ---------------------------------------------------------------------------

#[derive(Serialize, Deserialize, Clone)]
pub(crate) struct HubInfo {
    pub hub_id: String,
    pub hub_name: String,
    pub hub_url: String,
    pub hub_icon: Option<String>,
    pub is_active: bool,
}

#[derive(Serialize, Deserialize, Clone)]
pub(crate) struct SavedHub {
    pub hub_id: String,
    pub hub_name: String,
    pub hub_url: String,
}

#[derive(Serialize, Deserialize)]
pub(crate) struct InfoResponse {
    pub name: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub icon: Option<String>,
    pub public_key: String,
    #[serde(default)]
    pub farm_url: Option<String>,
    #[serde(default)]
    pub timezone: Option<String>,
    #[serde(default = "default_birthdays_enabled")]
    pub birthdays_enabled: bool,
    #[serde(default)]
    pub invite_only: Option<bool>,
    #[serde(default)]
    pub min_security_level: Option<u32>,
    #[serde(default)]
    pub challenge_mode: Option<String>,
    /// The old key's signed endorsement of the new one, while a key
    /// rotation's transition window is open.
    #[serde(default)]
    pub rotation: Option<HubKeyRotation>,
}

#[derive(Serialize, Deserialize, Clone)]
pub(crate) struct HubKeyRotation {
    pub old_pubkey: String,
    pub new_pubkey: String,
    pub effective_at: i64,
    pub signature: String,
}

pub(crate) fn default_birthdays_enabled() -> bool {
    true
}

#[derive(Serialize, Deserialize, Clone)]
pub(crate) struct HubBranding {
    pub name: String,
    pub description: Option<String>,
    pub icon: Option<String>,
    /// Member-facing (unlike the rest of this admin-overview struct): read by
    /// every joined member for the ambient hub-local clock, not just admins.
    #[serde(default)]
    pub timezone: Option<String>,
}

#[derive(Serialize, Deserialize, Clone)]
pub(crate) struct ConversationInfo {
    pub id: String,
    pub conv_type: String,
    pub members: Vec<String>,
    pub member_names: std::collections::HashMap<String, String>,
    pub created_at: i64,
    pub last_activity_at: Option<i64>,
}

#[derive(Serialize, Deserialize, Clone)]
pub(crate) struct DmMessageInfo {
    pub id: String,
    pub conversation_id: String,
    pub sender: String,
    pub sender_name: Option<String>,
    pub content: String,
    /// For an encrypted message this device could not read: the i18n key
    /// that says why. `content` is empty then.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unreadable: Option<String>,
    pub created_at: i64,
    #[serde(default)]
    pub attachments: Vec<AttachmentInfo>,
    #[serde(default)]
    pub is_encrypted: bool,
    #[serde(default)]
    pub delivery_failed: bool,
    /// A recovery guardian invitation or its answer, when the message carries one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub guardian: Option<wavvon_sdk::GuardianMessage>,
    /// A poll or a vote, when the message carries one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub poll: Option<wavvon_sdk::DmPollMessage>,
    /// An event or an answer to one, when the message carries one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub event: Option<wavvon_sdk::DmEventMessage>,
    /// A sticker with its bytes, when the message carries one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sticker: Option<wavvon_sdk::DmSticker>,
    /// Ids of our messages the sender's device could not open.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub unopened: Vec<String>,
    /// Encrypted for this device, and it could not open it.
    #[serde(default)]
    pub open_failed: bool,
}

#[derive(Serialize, Deserialize, Clone)]
pub(crate) struct AttachmentInfo {
    pub name: String,
    pub mime: String,
    pub data_b64: String,
}

// ---------------------------------------------------------------------------
// Audio device list
// ---------------------------------------------------------------------------

#[derive(Serialize)]
pub(crate) struct AudioDeviceList {
    pub inputs: Vec<String>,
    pub outputs: Vec<String>,
}

// ---------------------------------------------------------------------------
// Voice types
// ---------------------------------------------------------------------------

#[derive(Clone, Debug, serde::Deserialize, serde::Serialize)]
pub(crate) struct AttenuationConfigInfo {
    #[serde(default = "default_attenuation_model")]
    pub model: String,
    #[serde(default = "default_max_radius")]
    pub max_radius: f64,
    #[serde(default = "default_ref_dist")]
    pub ref_dist: f64,
    #[serde(default = "default_rolloff")]
    pub rolloff: f64,
}

pub(crate) fn default_attenuation_model() -> String {
    "linear".to_string()
}
pub(crate) fn default_max_radius() -> f64 {
    200.0
}
pub(crate) fn default_ref_dist() -> f64 {
    20.0
}
pub(crate) fn default_rolloff() -> f64 {
    1.0
}
