import { describe, expect, it } from "vitest";

import { formatNominatimAddress } from "./addressSearch";

describe("formatNominatimAddress", () => {
  it("joins the street, the house and the town", () => {
    expect(
      formatNominatimAddress({
        display_name:
          "5, улица Ленина, Новороссийск, Краснодарский край, Россия",
        address: {
          road: "улица Ленина",
          house_number: "5",
          city: "Новороссийск",
        },
      }),
    ).toBe("улица Ленина, 5, Новороссийск");
  });

  it("falls back to the first parts of the full name when there is no street", () => {
    expect(
      formatNominatimAddress({
        display_name:
          "Анапа, городской округ Анапа, Краснодарский край, Россия",
        address: { town: "Анапа" },
      }),
    ).toBe("Анапа, городской округ Анапа, Краснодарский край");
  });
});
