import { useTranslation } from "react-i18next";
import type { HubTrust } from "../../../utils/hubTrust";
import type { IssuerHub } from "../IssuerHubPicker";
import { BlockedCard, type BlockedRow } from "./BlockedCard";
import { DirectoryCard, type DirectoryActions } from "./DirectoryCard";
import { HubVisibilityCard, type HubVisibilityActions } from "./HubVisibilityCard";
import { TrustedHubsCard } from "./TrustedHubsCard";

interface Props {
  blocks: { rows: BlockedRow[]; notMember?: string | null; error?: string | null; onUnblock: (pubkey: string) => void };
  /** Absent where there is no user directory (the hub build, or no directory address). */
  directory?: { actions: DirectoryActions; homeHub: string | null; disabledReason: string | null };
  hubs: { id: string; name: string }[];
  visibility: HubVisibilityActions;
  trust: { trust: HubTrust; onChange: (trust: HubTrust) => void; lookupHub?: (url: string) => Promise<IssuerHub> };
}

/** U-Privacy: who you blocked, who can find you, and which hubs you trust or distrust. */
export function PrivacyPage({ blocks, directory, hubs, visibility, trust }: Props) {
  const { t } = useTranslation();
  return (
    <section>
      <h1>{t("settings.menu.user.privacy")}</h1>
      <p className="st-lead">{t("settings.privacy.page.lead")}</p>
      <BlockedCard {...blocks} />
      {directory && <DirectoryCard {...directory} />}
      <HubVisibilityCard hubs={hubs} actions={visibility} />
      <TrustedHubsCard {...trust} />
    </section>
  );
}
