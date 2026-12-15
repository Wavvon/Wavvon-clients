/** Below this an RMS is the room, not a voice: a muted mic, the wrong device, a dead stream. */
export const MIC_TEST_SILENCE_FLOOR = 0.002;

export type MicTestVerdict = "silent" | "below_gate" | "ok";

/**
 * What to tell someone who just tested their microphone. No signal is a device
 * or a permission, a signal under the gate is the sensitivity, and crossing the
 * gate means the problem is elsewhere. `null` where there is no gate to judge by.
 */
export function micTestVerdict(peakRms: number, gate: { enabled: boolean; threshold: number }): MicTestVerdict | null {
  if (!gate.enabled) return null;
  if (peakRms < MIC_TEST_SILENCE_FLOOR) return "silent";
  if (peakRms < gate.threshold) return "below_gate";
  return "ok";
}
