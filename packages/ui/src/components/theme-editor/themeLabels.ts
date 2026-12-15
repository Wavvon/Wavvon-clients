import type { BackgroundFit } from "../../themes/background";
import type { LayoutKey } from "../../themes/layout";
import type { PartId } from "./previewPlaces";

export const ROLE_LABEL: Record<string, string> = {
  "--bg": "themeeditor.roles.bg",
  "--bg-elevated": "themeeditor.roles.bg_elevated",
  "--bg-sunken": "themeeditor.roles.bg_sunken",
  "--surface": "themeeditor.roles.surface",
  "--surface-hover": "themeeditor.roles.surface_hover",
  "--text": "themeeditor.roles.text",
  "--text-muted": "themeeditor.roles.text_muted",
  "--text-faint": "themeeditor.roles.text_faint",
  "--accent": "themeeditor.roles.accent",
  "--accent-hover": "themeeditor.roles.accent_hover",
  "--accent-text": "themeeditor.roles.accent_text",
  "--info": "themeeditor.roles.info",
  "--info-hover": "themeeditor.roles.info_hover",
  "--success": "themeeditor.roles.success",
  "--warning": "themeeditor.roles.warning",
  "--danger": "themeeditor.roles.danger",
  "--danger-hover": "themeeditor.roles.danger_hover",
  "--danger-bg": "themeeditor.roles.danger_bg",
  "--status-online": "themeeditor.roles.status_online",
  "--status-away": "themeeditor.roles.status_away",
  "--status-dnd": "themeeditor.roles.status_dnd",
  "--trusted": "themeeditor.roles.trusted",
  "--distrusted": "themeeditor.roles.distrusted",
  "--border": "themeeditor.roles.border",
  "--ring": "themeeditor.roles.ring",
  "--overlay": "themeeditor.roles.overlay",
};

export const CONTRAST_LABEL: Record<string, string> = {
  text_on_bg: "themeeditor.contrast.text_on_bg",
  text_on_panel: "themeeditor.contrast.text_on_panel",
  text_on_sunken: "themeeditor.contrast.text_on_sunken",
  text_on_hover: "themeeditor.contrast.text_on_hover",
  muted_on_bg: "themeeditor.contrast.muted_on_bg",
  muted_on_panel: "themeeditor.contrast.muted_on_panel",
  button_text: "themeeditor.contrast.button_text",
  mention_on_panel: "themeeditor.contrast.mention_on_panel",
  danger_on_panel: "themeeditor.contrast.danger_on_panel",
};

export const SHADOW_LABEL = {
  none: "themeeditor.shadow.none",
  medium: "themeeditor.shadow.medium",
  strong: "themeeditor.shadow.strong",
} as const;

export const PART_LABEL: Record<PartId, string> = {
  topbar: "themeeditor.part.topbar",
  sidebar: "themeeditor.part.sidebar",
  header: "themeeditor.part.header",
  messages: "themeeditor.part.messages",
  event: "themeeditor.part.event",
  composer: "themeeditor.part.composer",
  members: "themeeditor.part.members",
};

export const CHIP_LABEL = {
  background: "themeeditor.chip.background",
  media: "themeeditor.chip.media",
  layout: "themeeditor.chip.layout",
} as const;

export const MODE_LABEL = { dark: "settings.theme.mode.dark", light: "settings.theme.mode.light" } as const;
export const VARIANT_LABEL = { dark: "themeeditor.new.variant_dark", light: "themeeditor.new.variant_light" } as const;

export const MEDIA_LABEL = { icons: "themeeditor.media.icons", sounds: "themeeditor.media.sounds" } as const;

export const BACKGROUND_LABEL = {
  dim: "themeeditor.background.dim",
  panel_opacity: "themeeditor.background.panel_opacity",
  blur: "themeeditor.background.blur",
} as const;

export const FIT_LABEL: Record<BackgroundFit, string> = {
  cover: "themeeditor.background.fit_cover",
  contain: "themeeditor.background.fit_contain",
  tile: "themeeditor.background.fit_tile",
  center: "themeeditor.background.fit_center",
};

export const LAYOUT_LABEL: Record<LayoutKey, string> = {
  member_list: "themeeditor.layout.member_list",
  channel_list: "themeeditor.layout.channel_list",
  tabs: "themeeditor.layout.tabs",
  density: "themeeditor.layout.density",
  avatar_shape: "themeeditor.layout.avatar_shape",
};

export const LAYOUT_VALUE_LABEL: Record<string, string> = {
  member_list_right: "themeeditor.layout.member_list_right",
  member_list_left: "themeeditor.layout.member_list_left",
  member_list_hidden: "themeeditor.layout.member_list_hidden",
  channel_list_tree: "themeeditor.layout.channel_list_tree",
  channel_list_compact: "themeeditor.layout.channel_list_compact",
  tabs_top: "themeeditor.layout.tabs_top",
  tabs_side: "themeeditor.layout.tabs_side",
  density_cozy: "themeeditor.layout.density_cozy",
  density_compact: "themeeditor.layout.density_compact",
  avatar_shape_square: "themeeditor.layout.avatar_shape_square",
  avatar_shape_circle: "themeeditor.layout.avatar_shape_circle",
};
