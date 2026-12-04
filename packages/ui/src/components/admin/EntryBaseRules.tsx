import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ChallengeDifficulty, ChallengeMode } from "../../types";
import { ChallengePreviewModal } from "./ChallengePreviewModal";
import { useDraftSection } from "../settings/SettingsDraft";

export interface EntryBaseRulesActions {
  setLobbySettings: (lobbyEnabled: boolean, welcomeMd?: string) => Promise<void>;
  setChallengeSettings: (mode: ChallengeMode, difficulty: ChallengeDifficulty) => Promise<void>;
  /** Prefills the lobby welcome text. The hub has no GET for lobby-enabled or
   *  challenge mode/difficulty, so those controls push settings without
   *  reflecting the stored ones, on both platforms. */
  getLobbyWelcome?: () => Promise<{ welcome_md: string }>;
}

interface Props {
  actions: EntryBaseRulesActions;
  requireApproval: boolean;
  onRequireApprovalChange: (v: boolean) => void;
  minSecurityLevel: number;
  onMinSecurityLevelChange: (v: number) => void;
}

/** What a newcomer without a trusted certificate goes through: the
 *  proof-of-work floor, the lobby, the anti-spam challenge and approval. Changes wait for the page's Save. */
export function EntryBaseRules({ actions, requireApproval, onRequireApprovalChange, minSecurityLevel, onMinSecurityLevelChange }: Props) {
  const { t } = useTranslation();
  const [lobby, setLobby] = useState(false);
  const [welcomeMd, setWelcomeMd] = useState("");
  const [mode, setMode] = useState<ChallengeMode>("off");
  const [difficulty, setDifficulty] = useState<ChallengeDifficulty>("easy");
  const [previewOpen, setPreviewOpen] = useState(false);
  // The hub has no GET for lobby or challenge, so "saved" starts at the defaults.
  const [saved, setSaved] = useState({ lobby: false, welcomeMd: "", mode: "off" as ChallengeMode, difficulty: "easy" as ChallengeDifficulty });

  useEffect(() => {
    actions.getLobbyWelcome?.().then((w) => {
      setWelcomeMd(w.welcome_md ?? "");
      setSaved((s) => ({ ...s, welcomeMd: w.welcome_md ?? "" }));
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const lobbyChanged = lobby !== saved.lobby || welcomeMd !== saved.welcomeMd;
  const challengeChanged = mode !== saved.mode || difficulty !== saved.difficulty;
  useDraftSection(
    "entry-base-rules",
    lobbyChanged || challengeChanged,
    async () => {
      if (lobbyChanged) await actions.setLobbySettings(lobby, welcomeMd.trim() || undefined);
      if (challengeChanged) await actions.setChallengeSettings(mode, difficulty);
      setSaved({ lobby, welcomeMd, mode, difficulty });
    },
    () => {
      setLobby(saved.lobby);
      setWelcomeMd(saved.welcomeMd);
      setMode(saved.mode);
      setDifficulty(saved.difficulty);
    },
  );

  return (
    <div className="entry-rules">
      <div className="roles-perm-row">
        <span className="roles-perm-text">
          <span>{t("hub.admin.entry.min_level")}</span>
          <span className="muted roles-perm-desc">{t("hub.admin.entry.min_level_hint")}</span>
        </span>
        <input type="number" aria-label={t("hub.admin.entry.min_level")} min={0} max={9999} style={{ width: 90 }} value={minSecurityLevel} onChange={(e) => onMinSecurityLevelChange(Number(e.target.value))} />
      </div>
      <div className="roles-perm-row">
        <span className="roles-perm-text">
          <span>{t("hub.admin.entry.lobby")}</span>
          <span className="muted roles-perm-desc">{t("hub.admin.entry.lobby_desc")}</span>
        </span>
        <input type="checkbox" role="switch" className="roles-switch" aria-label={t("hub.admin.entry.lobby")} checked={lobby} onChange={(e) => setLobby(e.target.checked)} />
      </div>
      <div className="entry-rules-welcome">
        <textarea
          value={welcomeMd}
          onChange={(e) => setWelcomeMd(e.target.value)}
          placeholder={t("hub.admin.onboarding.welcome_placeholder")}
          aria-label={t("hub.admin.onboarding.welcome_placeholder")}
          rows={2}
        />
      </div>
      <div className="roles-perm-row">
        <span className="roles-perm-text">
          <span>{t("hub.admin.entry.challenge")}</span>
          <span className="muted roles-perm-desc">{t("hub.admin.entry.challenge_desc")}</span>
        </span>
        <label className="muted" htmlFor="entry-challenge-mode">{t("hub.admin.onboarding.mode")}</label>
        <select id="entry-challenge-mode" value={mode} onChange={(e) => setMode(e.target.value as ChallengeMode)}>
          <option value="off">{t("hub.admin.onboarding.mode.off")}</option>
          <option value="click">{t("hub.admin.onboarding.mode.click")}</option>
          <option value="puzzle">{t("hub.admin.onboarding.mode.puzzle")}</option>
          <option value="both">{t("hub.admin.onboarding.mode.both")}</option>
        </select>
        <select aria-label={t("hub.admin.onboarding.difficulty")} value={difficulty} onChange={(e) => setDifficulty(e.target.value as ChallengeDifficulty)}>
          <option value="easy">{t("hub.admin.onboarding.difficulty.easy")}</option>
          <option value="medium">{t("hub.admin.onboarding.difficulty.medium")}</option>
        </select>
        <button type="button" className="btn-secondary btn-small" onClick={() => setPreviewOpen(true)}>{t("hub.admin.onboarding.preview")}</button>
      </div>
      <div className="roles-perm-row">
        <span className="roles-perm-text">
          <span>{t("hub.admin.entry.approval")}</span>
          <span className="muted roles-perm-desc">{t("hub.admin.entry.approval_desc")}</span>
        </span>
        <input type="checkbox" role="switch" className="roles-switch" aria-label={t("hub.admin.entry.approval")} checked={requireApproval} onChange={(e) => onRequireApprovalChange(e.target.checked)} />
      </div>
      {previewOpen && <ChallengePreviewModal mode={mode} difficulty={difficulty} onClose={() => setPreviewOpen(false)} />}
    </div>
  );
}
