import { createContext, useContext } from "react";

/** Why nothing can be changed in the open channel, for every control that
 *  would: they show disabled with it. Undefined when it can. */
export const WritingOff = createContext<string | undefined>(undefined);

/** What a button spreads: its title, or disabled with the reason. */
export function useWritingOff(): (title?: string) => { disabled: boolean; title: string | undefined } {
  const reason = useContext(WritingOff);
  return (title) => ({ disabled: !!reason, title: reason ?? title });
}
