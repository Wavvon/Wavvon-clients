import { useTranslation } from "react-i18next";
import { useMicTestVerdict } from "../../../hooks/useMicTestVerdict";
import type { MicTestState } from "./voiceSettingsTypes";

interface Props {
  micTest: MicTestState;
  gate: { enabled: boolean; threshold: number };
}

/** Under the microphone row while it is being tested: what to do, what was heard, and the playback warning. */
export function MicTestNote({ micTest, gate }: Props) {
  const { t } = useTranslation();
  const verdict = useMicTestVerdict(micTest.testing, micTest.level, gate);
  if (!micTest.testing) return null;
  const heard =
    verdict === "silent" ? t("settings.voice.mic_test.no_signal")
    : verdict === "below_gate" ? t("settings.voice.mic_test.below_gate")
    : verdict === "ok" ? t("settings.voice.mic_test.above_gate")
    : t("settings.voice.mic_test.speak");
  return (
    <>
      <span className={`vs-row-desc${verdict === "silent" || verdict === "below_gate" ? " vs-row-warn" : ""}`} role="status" data-verdict={verdict ?? "measuring"}>
        {heard}
      </span>
      {micTest.playsBack && <span className="vs-row-desc">{t("settings.voice.mic_test.hint")}</span>}
    </>
  );
}
