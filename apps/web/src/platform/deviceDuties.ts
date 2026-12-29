import { HubError, listDeviceRevocations, type Devices, type KeyStore, type WavvonClient } from "@wavvon/sdk";

// The steps multi-device-dms-plan.md §2 gives to the user's own devices. The
// SDK only reports (it signs, revokes and deletes nothing by itself); the
// client decides and calls it.

const pendingKey = (subkey: string) => `client/idle-pending/${subkey}`;
const revokedKey = (subkey: string) => `client/revoked/${subkey}`;
const knownKey = (deviceId: string) => `client/known-device/${deviceId}`;

interface KnownDevice {
  subkey: string;
  label: string;
}

/** The idle limit chosen in the link dialog, signed once the new device
 *  publishes its record (it has none to sign for before). */
export async function rememberLinkIdleDays(store: KeyStore, subkeyPubkey: string, days: number): Promise<void> {
  await store.set(pendingKey(subkeyPubkey), String(days));
}

/**
 * On the master: signs the idle limit the user chose in the link dialog for a
 * device that has none (a device linked elsewhere, with no choice made here,
 * gets nothing: no limit is signed that nobody picked), and revokes the subkey
 * of every device that is gone, so every other hub refuses it too. Gone means
 * detached by its home hubs, or retired: a detached device that was online
 * retires itself at once, often before the master runs, and is then only in
 * the retired list, which carries no key; its subkey comes from this device's
 * own memory of the list. Returns the labels of the devices it unlinked, for
 * the notice. A step that fails is tried again on the next run.
 */
export async function runOwnDeviceDuties(devices: Devices, store: KeyStore, identityId: string, hubUrl: string): Promise<string[]> {
  if (!devices.isMaster) return [];
  const list = await devices.list(identityId, { fresh: true });
  const own = devices.ownCert().subkey_pubkey;
  for (const d of list.devices) {
    if (d.isMaster || d.record.signer_pubkey === own) continue;
    const known: KnownDevice = { subkey: d.record.signer_pubkey, label: d.record.label };
    await store.set(knownKey(d.record.device_id), JSON.stringify(known));
    if (d.idlePolicy) continue;
    const pending = await store.get(pendingKey(d.record.signer_pubkey));
    if (pending === undefined || !/^\d+$/.test(pending)) continue;
    try {
      await devices.setIdleDays(d.record.device_id, Number(pending));
      await store.delete?.(pendingKey(d.record.signer_pubkey));
    } catch (e) {
      console.warn("[identity] idle limit not signed yet:", e);
    }
  }
  const gone: KnownDevice[] = list.detached.map((d) => ({ subkey: d.record.signer_pubkey, label: d.record.label }));
  for (const id of list.retired) {
    const raw = await store.get(knownKey(id));
    if (raw !== undefined) gone.push(JSON.parse(raw) as KnownDevice);
  }
  const candidates: KnownDevice[] = [];
  for (const g of gone) {
    if (g.subkey === own || g.subkey === list.chain.masterSubkey) continue;
    if ((await store.get(revokedKey(g.subkey))) !== undefined) continue;
    if (!candidates.some((c) => c.subkey === g.subkey)) candidates.push(g);
  }
  if (!candidates.length) return [];
  // Unlinked by hand already (or by another run that lost its marker): nothing to sign.
  const revoked = new Set((await listDeviceRevocations(hubUrl, identityId)).map((r) => r.subkey_pubkey));
  const unlinked: string[] = [];
  for (const c of candidates) {
    try {
      if (!revoked.has(c.subkey)) {
        await devices.unlink(c.subkey);
        unlinked.push(c.label);
      }
      await store.set(revokedKey(c.subkey), "1");
    } catch (e) {
      console.warn("[identity] gone device not unlinked yet:", e);
    }
  }
  return unlinked;
}

/**
 * This device was detached (or unlinked) while it was closed: its home hub
 * ended its sessions and refuses it a new one, so no socket will ever
 * announce it. The refusal says so; the device then retires, as it would on
 * the announcement (an unlinked one may be refused that too: its DM key goes
 * with the retirement when the hub takes it). Only for a hub this device had
 * joined before: signing in anywhere else could seat it as a new member.
 * Returns what the notice needs, or null.
 */
export async function retireIfDetachedWhileAway(client: WavvonClient): Promise<{ mustRelink: boolean } | null> {
  try {
    await client.login();
    return null;
  } catch (e) {
    if (!(e instanceof HubError) || e.status !== 401 || !DETACHED_REFUSAL.test(e.body)) return null;
  }
  const devices = client.devices();
  await retireDetachedSelf(devices);
  return { mustRelink: !devices.isMaster };
}

/** The hub's words for a session refused to a detached device, or to one the
 *  master already unlinked (Wavvon-server auth/handlers.rs). */
const DETACHED_REFUSAL = /detached after being unused|key has been revoked/i;

/** This device was told it is detached: it gives itself up with its own
 *  signature, which also deletes its DM key. */
export async function retireDetachedSelf(devices: Devices): Promise<void> {
  try {
    await devices.retire();
  } catch (e) {
    console.warn("[identity] could not retire this detached device:", e);
  }
}
