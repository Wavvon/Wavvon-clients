import { Trans, useTranslation } from "react-i18next";
import { disclosureChannels, type MessageDisclosure } from "../utils/messageDisclosure";

const hostTag = { host: <code className="hubcard-disclosure-host" /> };

/** "↗ Messages in #meteo are sent to bot.example", as the hub card shows it. */
export function MessageDisclosureLine({ disclosure }: { disclosure: MessageDisclosure }) {
  const { t, i18n } = useTranslation();
  return (
    <p className="hubcard-disclosure">
      <span className="hubcard-disclosure-arrow" aria-hidden="true">↗ </span>
      <Trans
        i18nKey="hub_card.disclosure.line"
        values={{ channels: disclosureChannels(disclosure, t, i18n.language), host: disclosure.host }}
        components={hostTag}
      />
    </p>
  );
}

