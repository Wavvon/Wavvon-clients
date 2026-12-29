import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { Channel } from "@wavvon/core";
import { ChannelContextMenu } from "../../channels/ChannelContextMenu";

const noop = () => {};
const menu = (allied?: object) => renderToStaticMarkup(
  <ChannelContextMenu
    menu={{ x: 0, y: 0, channel: { id: "c", name: "raids", is_category: false, channel_type: "text", allied } as unknown as Channel }}
    activeHubId="h" effectiveNotifyMode={() => "all"} onSetNotifyMode={noop} onClose={noop}
    onCopyLink={noop} onEditChannel={noop} onDeleteChannel={noop}
  />,
);

it("offers an ally's channel like any other, but not to edit or delete", () => {
  expect(menu()).not.toContain("disabled");
  const html = menu({ hub_name: "Ally" });
  expect(html).toContain("channel.ctx.copy_link");
  expect(html.match(/disabled/g)).toHaveLength(2);
});
