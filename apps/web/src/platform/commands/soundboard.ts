import { hubCall } from "../http";
import { activeHubCapabilities } from "../session";
import { fetchAllPages, pageQuery } from "./paged";
import type { SoundboardClip } from "../../types";

type ClipSettings = { max_clip_secs: number; max_clip_bytes: number };

/** The whole clip library. A hub has no cap on clips, so `/soundboard` pages
 *  (Wavvon-server#448); a hub from before that answers with every clip, at
 *  most 50, which is a short first page and ends the walk. */
export async function listSoundboardClips(): Promise<SoundboardClip[]> {
  return fetchAllPages<SoundboardClip>({
    capabilities: activeHubCapabilities(),
    capability: "list.cursor",
    pageSize: 100,
    maxPages: 100,
    cursorOf: (c) => c.id,
    fetchPage: async (params) =>
      (await hubCall((rest) => rest.GET("/soundboard", { params: { query: pageQuery(params) } }))) as SoundboardClip[],
    label: "listSoundboardClips",
  });
}

export async function uploadSoundboardClip(
  name: string,
  emoji: string | null,
  audio: File | Blob,
): Promise<SoundboardClip> {
  const form = new FormData();
  form.append("name", name);
  if (emoji) form.append("emoji", emoji);
  form.append("audio", audio, audio instanceof File ? audio.name : "clip.ogg");
  return (await hubCall((rest) =>
    rest.POST("/soundboard", { body: form as never, bodySerializer: (b: unknown) => b as BodyInit }),
  )) as SoundboardClip;
}

/** The limits an upload is held to (`soundboard.cliplimit`). */
export async function getSoundboardSettings(): Promise<ClipSettings> {
  return (await hubCall((rest) => rest.GET("/soundboard/settings"))) as ClipSettings;
}

/** Sets the longest clip, 1 to 60 seconds; answers the settings now in force. */
export async function saveSoundboardSettings(maxClipSecs: number): Promise<ClipSettings> {
  return (await hubCall((rest) =>
    rest.PATCH("/soundboard/settings", { body: { max_clip_secs: maxClipSecs } }),
  )) as ClipSettings;
}

/** `content.edit`: a clip's icon; null clears it. */
export async function updateSoundboardClipEmoji(id: string, emoji: string | null): Promise<SoundboardClip> {
  return (await hubCall((rest) =>
    rest.PATCH("/soundboard/{id}", { params: { path: { id } }, body: { emoji } }),
  )) as SoundboardClip;
}

export async function deleteSoundboardClip(id: string): Promise<void> {
  await hubCall((rest) => rest.DELETE("/soundboard/{id}", { params: { path: { id } } }));
}

export async function markSoundboardPlayed(clipId: string, channelId: string): Promise<void> {
  await hubCall((rest) =>
    rest.POST("/soundboard/{id}/played", { params: { path: { id: clipId } }, body: { channel_id: channelId } }),
  );
}

/** A clip's audio bytes. `GET` requires the same Bearer auth as every other
 *  hub route, so it can't be used directly as an `<audio src>`. */
export async function fetchSoundboardAudioBytes(clipId: string): Promise<ArrayBuffer> {
  return (await hubCall((rest) =>
    rest.GET("/soundboard/{id}/audio", { params: { path: { id: clipId } }, parseAs: "arrayBuffer" }),
  )) as unknown as ArrayBuffer;
}
