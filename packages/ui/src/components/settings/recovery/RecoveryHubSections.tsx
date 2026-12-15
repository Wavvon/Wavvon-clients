import { useEffect, useState } from "react";
import type { RecoveryContactsSectionActions, RecoveryPerson } from "../RecoveryContactsSection";
import { ContactsCard } from "./ContactsCard";
import { LostAccessCard } from "./LostAccessCard";
import { VouchCard } from "./VouchCard";

/** The three cards of Recupero for one hub. */
export function RecoveryHubSections({ hubName, actions }: { hubName: string; actions: RecoveryContactsSectionActions }) {
  const [people, setPeople] = useState<RecoveryPerson[]>([]);

  useEffect(() => {
    let cancelled = false;
    actions.listPeople().then((p) => { if (!cancelled) setPeople(p); }).catch(() => { if (!cancelled) setPeople([]); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <ContactsCard hubName={hubName} actions={actions} people={people} />
      <LostAccessCard actions={actions} people={people} />
      <VouchCard actions={actions} people={people} />
    </>
  );
}
