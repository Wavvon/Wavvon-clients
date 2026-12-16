import { describe, expect, it } from "vitest";
import { decryptArchive, decryptBackup, encryptArchive, encryptBackup, BackupError } from "@wavvon/sdk";
import { hexToBytes } from "@wavvon/core";

// Files written by the web client's own backup and archive code before it moved
// onto the SDK (the fixed-input vectors it pinned): they must still open, and
// the SDK must still write them byte for byte.
const SALT = hexToBytes("000102030405060708090a0b0c0d0e0f");
const NONCE = hexToBytes("101112131415161718191a1b");
const PASSPHRASE = "correct horse battery staple";
const KDF_TIMEOUT = 30_000;

const OLD_BACKUP = {
  version: 1,
  kdf: "argon2id",
  kdf_params: { m: 65536, t: 3, p: 1 },
  salt: "AAECAwQFBgcICQoLDA0ODw==",
  nonce: "EBESExQVFhcYGRob",
  ciphertext:
    "Z09hWEMqmbrPQD9lNMlEFy9pan5hNuegXFeJ2AmOE+YR2F/ghRqpwup+yNHFfVh55NxxC3ebPnQ2udg+wbHqgkRmRr6FmmMZgpUCPpSHuiKQrKd5/zyTgWWpW95UD0UnvH1etfgvvKBnKdO/ADl+5gsyBEb8Upi1FTwHnw==",
};
const ACCOUNT = { label: "test-account", secret_key_hex: "a1".repeat(32) };

const ARCHIVE_PLAINTEXT = '{"kind":"full-archive","version":1,"drafts":{"hub/chan":"héllo"}}';
const OLD_ARCHIVE = {
  format: "wavvon-archive",
  version: 1,
  kdf: { alg: "argon2id", m: 65536, t: 3, p: 1, salt: "AAECAwQFBgcICQoLDA0ODw==" },
  cipher: { alg: "aes-256-gcm", nonce: "EBESExQVFhcYGRob" },
  ciphertext: "Z09mUE8r16LXBD5sK5AIBC9ibH1qYOmuCEGeyBKECZtAjAqdiQ2whqQvi9rfblE958JzUnfEfX914HqmzOzkkVgqoN0g34v3b+vz7Z/m70IWjA==",
};

describe("files written before the SDK", () => {
  it("opens a .wavvon-backup", { timeout: KDF_TIMEOUT }, async () => {
    expect(await decryptBackup(JSON.stringify(OLD_BACKUP), PASSPHRASE)).toEqual(ACCOUNT);
  });

  it("writes the same .wavvon-backup for the same inputs", { timeout: KDF_TIMEOUT }, async () => {
    expect(await encryptBackup(ACCOUNT, PASSPHRASE, { salt: SALT, nonce: NONCE })).toEqual(OLD_BACKUP);
  });

  it("reports a wrong passphrase and a foreign file by the same names the screens test for", { timeout: KDF_TIMEOUT }, async () => {
    await expect(decryptBackup(JSON.stringify(OLD_BACKUP), "wrong")).rejects.toThrow("decrypt_failed");
    await expect(decryptBackup('{"format":"wavvon-backup","version":2}', PASSPHRASE)).rejects.toMatchObject({
      message: "unsupported_backup_format",
    });
    await expect(decryptBackup("not json", PASSPHRASE)).rejects.toBeInstanceOf(BackupError);
  });

  it("opens a full archive", { timeout: KDF_TIMEOUT }, async () => {
    expect(await decryptArchive(JSON.stringify(OLD_ARCHIVE, null, 2), PASSPHRASE)).toBe(ARCHIVE_PLAINTEXT);
  });

  it("writes the same full archive for the same inputs", { timeout: KDF_TIMEOUT }, async () => {
    expect(await encryptArchive(ARCHIVE_PLAINTEXT, PASSPHRASE, { salt: SALT, nonce: NONCE })).toEqual(OLD_ARCHIVE);
  });

  it("names a newer archive and a backup passed as an archive", { timeout: KDF_TIMEOUT }, async () => {
    await expect(decryptArchive(JSON.stringify({ ...OLD_ARCHIVE, version: 2 }), PASSPHRASE)).rejects.toThrow("archive_too_new");
    await expect(decryptArchive(JSON.stringify(OLD_BACKUP), PASSPHRASE)).rejects.toThrow("unsupported_archive_format");
  });
});
