import { act } from "react";
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import i18n from "../../../../../i18n/i18n";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

export function mounter() {
  let host: HTMLElement;
  let root: Root;
  return {
    setup() {
      host = document.body.appendChild(document.createElement("div"));
      root = createRoot(host);
    },
    teardown() {
      act(() => root.unmount());
      host.remove();
    },
    async render(node: ReactNode) {
      await act(async () => { root.render(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>); });
    },
  };
}

export const q = <T extends Element = HTMLElement>(sel: string) => document.body.querySelector<T>(sel);
export const qa = (sel: string) => [...document.body.querySelectorAll<HTMLElement>(sel)];
export const button = (text: string | RegExp) =>
  [...document.body.querySelectorAll("button")].find((b) => (typeof text === "string" ? b.textContent === text : text.test(b.textContent ?? ""))) as HTMLButtonElement;
export const labelled = (label: string) => document.body.querySelector<HTMLElement>(`[aria-label="${label}"]`)!;
export const click = (el: Element | undefined | null) => act(async () => { el!.dispatchEvent(new MouseEvent("click", { bubbles: true })); });

export async function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")!.set!;
  await act(async () => { setter.call(el, value); el.dispatchEvent(new Event("input", { bubbles: true })); });
}

export async function pick(input: HTMLInputElement, file: File) {
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}

export async function choose(select: HTMLSelectElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!;
  await act(async () => { setter.call(select, value); select.dispatchEvent(new Event("change", { bubbles: true })); });
}

export const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });

export async function until(ready: () => unknown) {
  for (let i = 0; i < 200 && !ready(); i++) await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
}
