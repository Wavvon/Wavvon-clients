import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { errorText } from "../../utils/allianceSend";
import { hubErrorText } from "../../utils/hubErrorText";

export interface ChannelTalkPowerTabActions {
  getTalkPower: (channelId: string) => Promise<number>;
  setTalkPower: (channelId: string, minTalkPower: number) => Promise<void>;
}

interface Props {
  channelId: string;
  actions: ChannelTalkPowerTabActions;
}

export function ChannelTalkPowerTab({ channelId, actions }: Props) {
  const { t } = useTranslation();
  const [talkPower, setTalkPowerState] = useState(0);
  const [talkPowerInput, setTalkPowerInput] = useState("0");
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    actions
      .getTalkPower(channelId)
      .then((tp) => {
        setTalkPowerState(tp);
        setTalkPowerInput(String(tp));
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channelId]);

  async function handleSave() {
    const n = Number(talkPowerInput);
    if (!Number.isFinite(n) || n < 0) return;
    const val = Math.floor(n);
    setError(null);
    try {
      await actions.setTalkPower(channelId, val);
      setTalkPowerState(val);
      setSaved(true);
      setTimeout(() => setSaved(false), 1500);
    } catch (e) {
      setError(errorText(e));
    }
  }

  return (
    <div className="settings-section">
      <label className="settings-label" htmlFor="channel-talk-power">{t("channel.talk_power.label")}</label>
      <p className="muted">
        {t("channel.talk_power.hint")}
      </p>
      <div className="settings-row">
        <input
          id="channel-talk-power"
          type="number"
          min={0}
          value={talkPowerInput}
          onChange={(e) => setTalkPowerInput(e.target.value)}
          style={{ width: "80px" }}
        />
        <button onClick={handleSave}>{saved ? t("channel.talk_power.saved") : t("channel.talk_power.save")}</button>
      </div>
      {error && <p className="error-text" role="alert">{hubErrorText(error)}</p>}
      <p className="muted">Current: {talkPower}</p>
    </div>
  );
}
