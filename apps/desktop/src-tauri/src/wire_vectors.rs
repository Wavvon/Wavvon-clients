//! Test-only access to `wire-vectors/wire-vectors.json` at the repo root: the
//! server's wire-format vectors, vendored byte-for-byte by
//! `scripts/sync-wire-vectors.mjs`. The conformance tests in `identity.rs`
//! compute every output from these inputs; no expected hex lives in them.
use serde_json::Value;
use std::sync::OnceLock;

/// The whole vector file.
pub fn root() -> &'static Value {
    static DOC: OnceLock<Value> = OnceLock::new();
    DOC.get_or_init(|| {
        let v: Value =
            serde_json::from_str(include_str!("../../../../wire-vectors/wire-vectors.json"))
                .unwrap();
        assert_eq!(v["format"], 1, "unknown wire-vectors.json format");
        v
    })
}
