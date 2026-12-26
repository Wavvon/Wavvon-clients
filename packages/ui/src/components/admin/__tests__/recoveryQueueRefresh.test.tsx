// @vitest-environment happy-dom
import { beforeAll, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import i18n, { initI18n } from "../../../../../i18n/i18n";
import { RequestsPage } from "../RequestsPage";
import { RECOVERY_QUEUE_CHANGED } from "../../../utils/recoveryQueueChanged";
import type { RecoveryAdminRequest } from "../../../types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(async () => {
  await initI18n("en");
});

describe("the recovery queue", () => {
  it("reloads when a new request is announced while it is open", async () => {
    let calls = 0;
    const recovery = {
      list: async () => {
        calls++;
        return [] as RecoveryAdminRequest[];
      },
      decide: async () => {},
      code: async () => null,
    };
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <RequestsPage pending={[]} onApprove={() => {}} rejectAny={false} names={{ known: new Map() }} recovery={recovery} />
        </I18nextProvider>,
      );
    });
    expect(calls).toBe(1);
    await act(async () => {
      window.dispatchEvent(new CustomEvent(RECOVERY_QUEUE_CHANGED, { detail: "hub" }));
    });
    expect(calls).toBe(2);
    act(() => root.unmount());
    host.remove();
  });
});
