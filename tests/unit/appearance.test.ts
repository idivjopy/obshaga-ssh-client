import { expect, it } from "vitest";
import { settingsSchema } from "../../src/shared/validation";

const legacy = { theme: "light", fontSize: 14, commandHints: true };

it("keeps the previous theme and supplies the default style", () => {
  expect(settingsSchema.parse(legacy)).toMatchObject({
    theme: "light",
    appearance: "graphite",
  });
});

it.each(["graphite", "midnight", "oled"])(
  "accepts Windows theme mode with the %s style",
  (appearance) => {
    const settings = { ...legacy, theme: "system", appearance };
    expect(settingsSchema.parse(settings)).toEqual(settings);
  },
);
