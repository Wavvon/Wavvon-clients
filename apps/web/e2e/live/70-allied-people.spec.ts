import { test, expect } from "@playwright/test";
import { newMemberPage, uniqueName } from "./helpers/live";
import { expectHears, NO_ALLIANCE, WORLD } from "./helpers/alliance";
import { becomeFriends, entersRoom, playsClip, refusesWhispers, whispers, writesPrivately } from "./helpers/alliedPeople";

// P70 — two people of two allied hubs, with no hub in common, whisper, play
// clips, write privately and become friends as two members of one hub do.

test.skip(!WORLD, NO_ALLIANCE);
test.use({ actionTimeout: 15_000 });

test("people of two allied hubs whisper, play clips, write privately and befriend", async ({ browser }) => {
  test.setTimeout(420_000);
  const w = WORLD!;
  const [adaName, benName] = [uniqueName("Ada"), uniqueName("Ben")];
  const ada = await newMemberPage(browser, adaName, { url: w.host.url, inviteCode: w.host.invite });
  const ben = await newMemberPage(browser, benName, { url: w.home.url, inviteCode: w.home.invite });
  const a = { page: ada.page, name: adaName };
  const b = { page: ben.page, name: benName };
  try {
    await entersRoom(a.page);
    await entersRoom(b.page);
    await whispers(b, a);
    await whispers(a, b);
    await refusesWhispers(b, a);

    // The microphones are silent and gated: what Ada hears is the clip.
    await playsClip(b, a, w.clip);
    await expectHears(a.page);
    await playsClip(a, b, w.clip);
    await expectHears(b.page);

    await writesPrivately(b, a);
    await becomeFriends(b, a);
  } finally {
    await ada.context.close();
    await ben.context.close();
  }
});
