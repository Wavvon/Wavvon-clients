import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ChallengeDifficulty, ChallengeMode } from "../../types";
import { ChallengePreviewModal } from "./ChallengePreviewModal";
import { useDraftSection } from "../settings/SettingsDraft";
import { Switch } from "../settings/Switch";
import { SettingsListRow } from "../settings/SettingsListRow";

/** Named steps of the proof-of-work level (leading zero bits: each step doubles
 *  the work), worded by the time a new device spends on it, as the join screen does. */
const LEVEL_PRESETS = [
  { level: 0, label: "hub.admin.entry.min_level.none" },
  { level: 10, label: "welcome.pow_low" },
  { level: 15, label: "welcome.pow_medium" },
  { level: 20, label: "welcome.pow_high" },
] as const;

export interface EntryBaseRulesActions {
  setLobbySettings: (lobbyEnabled: boolean, welcomeText: string) => Promise<void>;
  setChallengeSettings: (mode: ChallengeMode, difficulty: ChallengeDifficulty) => Promise<void>;
  getLobbyWelcome?: () => Promise<{ welcome_md: string }>;
  /** On a hub with `settings.readback`: what the lobby switch and the anti-spam
   *  game are really set to. Absent, the controls start at the hub's defaults. */
  getEntrySettings?: () => Promise<{ lobby_enabled?: boolean; challenge_mode?: ChallengeMode; challenge_difficulty?: ChallengeDifficulty }>;
}

interface Props {
  actions: EntryBaseRulesActions;
  hubName: string;
  requireApproval: boolean;
  /** The application before joining is on, which seats every newcomer pending whatever this switch says. */
  approvalByApplication: boolean;
  onRequireApprovalChange: (v: boolean) => void;
  minSecurityLevel: number;
  onMinSecurityLevelChange: (v: number) => void;
}

/** The rows of "Senza certificato": the proof-of-work floor, the anti-spam game,
 *  the waiting room with its text and preview, and approval. Changes wait for the page's Save. */
export function EntryBaseRules({ actions, hubName, requireApproval, approvalByApplication, onRequireApprovalChange, minSecurityLevel, onMinSecurityLevelChange }: Props) {
  const { t } = useTranslation();
  const [lobby, setLobby] = useState(true);
  const [welcome, setWelcome] = useState("");
  const [mode, setMode] = useState<ChallengeMode>("off");
  const [difficulty, setDifficulty] = useState<ChallengeDifficulty>("easy");
  const [previewOpen, setPreviewOpen] = useState(false);
  // The controls wait for the hub's values: an edit made before they land
  // would be overwritten by them (Wavvon-clients#769).
  const [loaded, setLoaded] = useState(false);
  const [saved, setSaved] = useState({ lobby: true, welcome: "", mode: "off" as ChallengeMode, difficulty: "easy" as ChallengeDifficulty });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [w, s] = await Promise.all([
        actions.getLobbyWelcome?.().catch(() => null),
        actions.getEntrySettings?.().catch(() => null),
      ]);
      if (cancelled) return;
      const next = {
        lobby: s?.lobby_enabled ?? true,
        welcome: w?.welcome_md ?? "",
        mode: s?.challenge_mode ?? "off",
        difficulty: s?.challenge_difficulty ?? "easy",
      };
      setSaved(next);
      setLobby(next.lobby);
      setWelcome(next.welcome);
      setMode(next.mode);
      setDifficulty(next.difficulty);
      setLoaded(true);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const lobbyChanged = lobby !== saved.lobby || welcome !== saved.welcome;
  const challengeChanged = mode !== saved.mode || difficulty !== saved.difficulty;
  useDraftSection(
    "entry-base-rules",
    lobbyChanged || challengeChanged,
    async () => {
      if (lobbyChanged) await actions.setLobbySettings(lobby, welcome.trim());
      if (challengeChanged) await actions.setChallengeSettings(mode, difficulty);
      setSaved({ lobby, welcome, mode, difficulty });
    },
    () => {
      setLobby(saved.lobby);
      setWelcome(saved.welcome);
      setMode(saved.mode);
      setDifficulty(saved.difficulty);
    },
  );

  return (
    <>
      <SettingsListRow title={t("hub.admin.entry.min_level")} description={t("hub.admin.join.min_level_hint")}>
        <select aria-label={t("hub.admin.entry.min_level")} value={minSecurityLevel} onChange={(e) => onMinSecurityLevelChange(Number(e.target.value))}>
          {!LEVEL_PRESETS.some((p) => p.level === minSecurityLevel) && (
            <option value={minSecurityLevel}>{t("hub.admin.entry.min_level.custom", { level: minSecurityLevel })}</option>
          )}
          {LEVEL_PRESETS.map((p) => <option key={p.level} value={p.level}>{t(p.label)}</option>)}
        </select>
      </SettingsListRow>
      <SettingsListRow
        className="jn-spam"
        title={t("hub.admin.join.challenge")}
        description={mode === "off"
          ? <>{t("hub.admin.join.challenge_hint")}<br />{t("hub.admin.join.challenge_pick_first")}</>
          : t("hub.admin.join.challenge_hint")}
      >
        <select aria-label={t("hub.admin.onboarding.mode")} value={mode} disabled={!loaded} onChange={(e) => setMode(e.target.value as ChallengeMode)}>
          <option value="off">{t("hub.admin.join.challenge_off")}</option>
          <option value="click">{t("hub.admin.onboarding.mode.click")}</option>
          <option value="puzzle">{t("hub.admin.onboarding.mode.puzzle")}</option>
          <option value="both">{t("hub.admin.onboarding.mode.both")}</option>
        </select>
        <select aria-label={t("hub.admin.onboarding.difficulty")} value={difficulty} disabled={!loaded || mode === "off"} onChange={(e) => setDifficulty(e.target.value as ChallengeDifficulty)}>
          <option value="easy">{t("hub.admin.onboarding.difficulty.easy")}</option>
          <option value="medium">{t("hub.admin.onboarding.difficulty.medium")}</option>
        </select>
        <button type="button" className="btn-secondary btn-small" disabled={!loaded || mode === "off"} onClick={() => setPreviewOpen(true)}>{t("hub.admin.join.try")}</button>
      </SettingsListRow>
      <SettingsListRow title={t("hub.admin.join.lobby")} description={t("hub.admin.join.lobby_hint")}>
        <Switch label={t("hub.admin.join.lobby")} checked={lobby} disabled={!loaded} onChange={setLobby} />
      </SettingsListRow>
      <SettingsListRow
        title={t("hub.admin.join.welcome")}
        description={t("hub.admin.join.welcome_hint")}
        extra={<div className="jn-welcome">
        <textarea
          className="jn-welcome-text"
          value={welcome}
          disabled={!loaded || !lobby}
          onChange={(e) => setWelcome(e.target.value)}
          placeholder={t("hub.admin.join.welcome_placeholder")}
          aria-label={t("hub.admin.join.welcome")}
        />
        <div className="jn-preview">
          <span className="jn-preview-label">{t("hub.admin.join.preview")}</span>
          <div className="jn-preview-box">
            <strong>{t("hub.admin.join.preview_title")}</strong>
            <span className="muted">{t("lobby.welcome", { hub: hubName })}</span>
            {welcome && <pre className="jn-preview-text">{welcome}</pre>}
          </div>
        </div>
      </div>}
      />
      <SettingsListRow title={t("hub.admin.entry.approval")} description={approvalByApplication ? t("hub.admin.join.approval_by_application") : t("hub.admin.join.approval_hint")}>
        <Switch label={t("hub.admin.entry.approval")} checked={requireApproval || approvalByApplication} disabled={approvalByApplication} onChange={onRequireApprovalChange} />
      </SettingsListRow>
      {previewOpen && <ChallengePreviewModal mode={mode} difficulty={difficulty} onClose={() => setPreviewOpen(false)} />}
    </>
  );
}
