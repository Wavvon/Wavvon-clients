import { useTranslation } from "react-i18next";
import { useFormerMember } from "../../hooks/useFormerMembers";

export function FormerMemberPill() {
  const { t } = useTranslation();
  return <span className="former-pill">{t("member.former.pill")}</span>;
}

/** For rows that map over many senders and so cannot call the hook inline. */
export function FormerMemberPillFor({ pubkey }: { pubkey: string }) {
  return useFormerMember(pubkey) ? <FormerMemberPill /> : null;
}
