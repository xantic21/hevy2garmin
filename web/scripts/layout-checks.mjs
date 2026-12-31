/**
 * Layout rules the text probe does not measure, for a11y-scan.mjs: every column
 * of a table is reachable without sideways scrolling (narrow screens list the
 * rows instead), and a closed selection shows its value in the middle of its box,
 * clear of its arrow.
 */

/** Tables that are wider than the box they scroll in. */
export async function tablesReachable(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll("table")].flatMap((table) => {
      for (let box = table.parentElement; box; box = box.parentElement) {
        if (!/auto|scroll|hidden|clip/.test(getComputedStyle(box).overflowX)) continue;
        const over = table.getBoundingClientRect().width - box.clientWidth;
        const name = box.getAttribute("aria-label") || table.querySelector("th")?.textContent?.trim() || "table";
        return over > 1 ? [`"${name}": ${Math.round(over)} px of the table are only reached by scrolling sideways`] : [];
      }
      return [];
    }),
  );
}

/** Selections whose value may run under their arrow: the room at the end is smaller than the arrow and its distance. */
export async function selectsClear(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll("select")].flatMap((select) => {
      const box = getComputedStyle(select), arrow = getComputedStyle(select, "::picker-icon");
      if (box.appearance !== "base-select" || !select.getClientRects().length) return [];
      const room = parseFloat(box.paddingInlineEnd), needed = parseFloat(arrow.insetInlineEnd) + parseFloat(arrow.width);
      return room >= needed ? [] : [`<select> "${select.selectedOptions[0]?.textContent.trim().slice(0, 40)}": ${Math.round(room)} px for an arrow that takes ${Math.round(needed)} px`];
    }),
  );
}

/**
 * Selections whose value stands off the middle. The value of a base-select sits
 * in the browser's own shadow tree, so the drawn pixels are measured: the space
 * above the highest ink and below the lowest may differ by the room a font
 * keeps for descenders, not more.
 */
export async function selectsCentred(page) {
  const found = [];
  const pixels = await page.context().newPage();
  try {
    for (const select of await page.locator("select:visible").all()) {
      const { base, size, value } = await select.evaluate((el) => ({
        base: getComputedStyle(el).appearance === "base-select",
        size: parseFloat(getComputedStyle(el).fontSize),
        value: el.selectedOptions[0]?.textContent.trim() ?? "",
      }));
      if (!base || !value) continue;
      await select.scrollIntoViewIfNeeded();
      const png = (await select.screenshot({ animations: "disabled" })).toString("base64");
      const gaps = await pixels.evaluate(async ({ data, size }) => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        const pen = canvas.getContext("2d");
        pen.drawImage(image, 0, 0);
        // Inside the border and clear of its round corners, which grow with the text; left of the arrow.
        const left = Math.min(Math.round(1.5 * size), Math.floor(image.width * 0.3));
        const top = Math.ceil((3 * size) / 16);
        const width = Math.floor(image.width * 0.6) - left, height = image.height - 2 * top;
        const dots = pen.getImageData(left, top, width, height).data;
        const at = (x, y) => [0, 1, 2].map((c) => dots[4 * (y * width + x) + c]);
        const back = at(0, 0);
        const inked = [];
        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            if (at(x, y).some((v, c) => Math.abs(v - back[c]) > 60)) {
              inked.push(y);
              break;
            }
          }
        }
        return inked.length ? { above: inked[0] + top, below: image.height - 1 - (inked.at(-1) + top) } : null;
      }, { data: png, size });
      // Descenders reach down, so a centred value may have more room above than below.
      if (gaps && (gaps.below - gaps.above > 0.25 * size || gaps.above - gaps.below > 0.4 * size)) found.push(`<select> "${value.slice(0, 40)}": ${gaps.above} px above the value, ${gaps.below} px below`);
    }
  } finally {
    await pixels.close();
  }
  return found;
}
