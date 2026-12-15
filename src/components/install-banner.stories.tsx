import preview, { containerDecorator } from "#.storybook/preview";
import { fn } from "storybook/test";
import { InstallBanner } from "~/components/install-banner";

const meta = preview.meta({
  component: InstallBanner,
  decorators: [containerDecorator("max-w-sm")],
  args: {
    name: "Hot Shots",
    onInstall: fn(),
    onDismiss: fn(),
  },
});

/** Chrome, Edge and Android: the browser's own install prompt. */
export const Prompt = meta.story({
  args: {
    offer: "prompt",
  },
});

/** iPhone and iPad: how to add it by hand. */
export const Ios = meta.story({
  args: {
    offer: "ios",
  },
});
