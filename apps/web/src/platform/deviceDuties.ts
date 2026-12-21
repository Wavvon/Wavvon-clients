import type { Devices, KeyStore } from "@wavvon/sdk";
import { DEFAULT_IDLE_DAYS } from "@wavvon/ui";

// The steps multi-device-dms-plan.md §2 gives to the user's own devices. The
// SDK only reports (it signs, revokes and deletes nothing by itself); the
// client decides and calls it.

const pendingKey = (subkey: string) => `client/idle-pending/${subkey}`;
const revokedKey = (subkey: string) => `client/revoked/${subkey}`;

/** The idle limit chosen in the link dialog, signed once the new device
 *  publishes its record (it has none to sign for before). */
export async function rememberLinkIdleDays(store: KeyStore, subkeyPubkey: string, days: number): Promise<void> {
  await store.set(pendingKey(subkeyPubkey), String(days));
}

/**
 * On the master: signs the idle limit of every linked device that has none
 * (the link dialog's choice, else 90 days), and revokes the subkey of every
 * device its home hubs detached so every other hub refuses it too. Returns the
 * labels of the devices it unlinked, for the notice. A step that fails is
 * tried again on the next run.
 */
export async function runOwnDeviceDuties(devices: Devices, store: KeyStore, identityId: string): Promise<string[]> {
  if (!devices.isMaster) return [];
  const list = await devices.list(identityId, { fresh: true });
  const own = devices.ownCert().subkey_pubkey;
  for (const d of list.devices) {
    if (d.isMaster || d.idlePolicy || d.record.signer_pubkey === own) continue;
    const pending = await store.get(pendingKey(d.record.signer_pubkey));
    const days = pending !== undefined && /^\d+$/.test(pending) ? Number(pending) : DEFAULT_IDLE_DAYS;
    try {
      await devices.setIdleDays(d.record.device_id, days);
      await store.delete?.(pendingKey(d.record.signer_pubkey));
    } catch (e) {
      console.warn("[identity] idle limit not signed yet:", e);
    }
  }
  const unlinked: string[] = [];
  for (const d of list.detached) {
    const subkey = d.record.signer_pubkey;
    if (subkey === own || (await store.get(revokedKey(subkey))) !== undefined) continue;
    try {
      await devices.unlink(subkey);
      await store.set(revokedKey(subkey), "1");
      unlinked.push(d.record.label);
    } catch (e) {
      console.warn("[identity] detached device not unlinked yet:", e);
    }
  }
  return unlinked;
}

/** This device was told it is detached: it gives itself up with its own
 *  signature, which also deletes its DM key. */
export async function retireDetachedSelf(devices: Devices): Promise<void> {
  try {
    await devices.retire();
  } catch (e) {
    console.warn("[identity] could not retire this detached device:", e);
  }
}
