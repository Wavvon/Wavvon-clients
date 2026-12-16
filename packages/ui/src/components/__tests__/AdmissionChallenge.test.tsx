// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { AdmissionChallenge } from "../AdmissionChallenge";
import type { ChallengeResult } from "@wavvon/core";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function wrongAnswer(result: ChallengeResult) {
  const host = document.body.appendChild(document.createElement("div"));
  let prompts = 0;
  await act(async () => {
    createRoot(host).render(
      <AdmissionChallenge
        fetchPrompt={async () => { prompts++; return { id: "c1", mode: "puzzle", prompt_svg: null, expires_at: 0 }; }}
        submit={async () => result}
        onPassed={() => {}}
        onCancel={() => {}}
      />,
    );
  });
  const input = document.querySelector<HTMLInputElement>(".challenge-modal input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "x");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => { document.querySelector<HTMLButtonElement>(".challenge-modal .modal-actions button:last-child")!.click(); });
  const message = document.querySelector(".challenge-wrong-msg")?.textContent;
  document.body.innerHTML = "";
  return { message, prompts };
}

it("asks to retry without a count when the hub sends none", async () => {
  const absent = await wrongAnswer({ ok: false });
  expect(absent.message).toBe("challenge.wrong_retry");
  // The desktop shell answers null where the hub leaves the field out.
  const asNull = await wrongAnswer({ ok: false, attempts_remaining: null } as unknown as ChallengeResult);
  expect(asNull).toEqual({ message: "challenge.wrong_retry", prompts: 1 });
});

it("says how many attempts are left when the hub does", async () => {
  expect((await wrongAnswer({ ok: false, attempts_remaining: 2 })).message).toBe("challenge.wrong_remaining");
});
