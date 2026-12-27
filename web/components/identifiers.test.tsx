import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Identifier } from "@/components/identifiers";

describe("Identifier", () => {
  it("stays whole wherever it fits and keeps the copied value", () => {
    const html = renderToStaticMarkup(<Identifier value="H2G_STRICT_AUTOMATIC" />);
    expect(html).toMatch(/^<code class="inline-block max-w-full">/);
    expect(html.replace(/<[^>]+>/g, "")).toBe("H2G_STRICT_AUTOMATIC");
  });
});
