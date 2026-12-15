import { useTranslation } from "react-i18next";
import type { BackgroundMode } from "../../../utils/backgroundProcessor";
import { SettingsCard, SettingsCardRow } from "./SettingsCard";
import { useCameraPreview } from "./useCameraPreview";

interface Props {
  device: string;
  onDevice: (id: string) => void;
  mode: BackgroundMode;
  source: string | null;
  onBackground: (mode: BackgroundMode, source: string | null) => void;
}

const MODES: BackgroundMode[] = ["none", "blur", "image", "video"];
const FILE_ACCEPT = { image: "image/*", video: "video/*" };

function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

/** "Webcam": the camera and its background, with a live swatch of what you picked. */
export function WebcamCard({ device, onDevice, mode, source, onBackground }: Props) {
  const { t } = useTranslation();
  const cam = useCameraPreview(device, mode, source);

  async function pickFile(kind: "image" | "video", file?: File) {
    if (file) onBackground(kind, await readFile(file));
  }

  const note = cam.error
    ?? (cam.previewing && cam.bgActive === false ? t("settings.camera.bg.status_unavailable") : undefined);

  const swatch = (
    <div className="vs-cam-swatch" title={note} data-bg-active={cam.bgActive === null ? undefined : String(cam.bgActive)}>
      <video ref={cam.videoRef} muted playsInline style={{ visibility: cam.previewing ? "visible" : "hidden" }} />
      {cam.needsPermission && (
        <button type="button" className="vs-cam-grant" onClick={() => void cam.grant()} aria-label={t("settings.camera.permission_button")} title={t("settings.camera.permission_button")} />
      )}
    </div>
  );

  return (
    <SettingsCard>
      <SettingsCardRow title={t("settings.camera.device_label")} htmlFor="camera-device">
        <div className="vs-cam-pick">
          {swatch}
          <select id="camera-device" value={device} onChange={(e) => onDevice(e.target.value)}>
            <option value="">{t("settings.camera.system_default")}</option>
            {cam.cameras.map((d, i) => (
              <option key={d.deviceId} value={d.deviceId}>{d.label || t("settings.camera.fallback_name", { num: i + 1 })}</option>
            ))}
          </select>
        </div>
      </SettingsCardRow>
      <SettingsCardRow
        title={t("settings.camera.background_label")}
        description={t("settings.voice.page.background_desc")}
        htmlFor="camera-background"
        below={(mode === "image" || mode === "video") && (
          <input
            type="file"
            className="vs-bg-file"
            accept={FILE_ACCEPT[mode]}
            aria-label={t(mode === "image" ? "settings.camera.bg.image_file_aria" : "settings.camera.bg.video_file_aria")}
            onChange={(e) => void pickFile(mode, e.target.files?.[0])}
          />
        )}
      >
        <select
          id="camera-background"
          value={mode}
          onChange={(e) => {
            const m = e.target.value as BackgroundMode;
            onBackground(m, m === "image" || m === "video" ? source : null);
          }}
        >
          {MODES.map((m) => <option key={m} value={m}>{t(`settings.voice.page.bg.${m}`)}</option>)}
        </select>
      </SettingsCardRow>
    </SettingsCard>
  );
}
