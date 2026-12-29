import { useTranslation } from "react-i18next";

export function TypingIndicator({ typers }: { typers: { name: string }[] }) {
  const { t } = useTranslation();
  if (typers.length === 0) return null;
  const [a, b, c] = typers.map((x) => x.name);
  const label =
    typers.length === 1 ? t("typing.one", { a })
    : typers.length === 2 ? t("typing.two", { a, b })
    : typers.length === 3 ? t("typing.three", { a, b, c })
    : t("typing.many");
  return <div className="typing-indicator">{label}</div>;
}
