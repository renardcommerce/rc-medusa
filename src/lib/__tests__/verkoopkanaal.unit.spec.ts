import { zonderVerkoopkanaal } from "../verkoopkanaal"

describe("zonderVerkoopkanaal", () => {
  it("geeft alleen gepubliceerde producten zonder kanaal", () => {
    expect(
      zonderVerkoopkanaal([
        { id: "gekoppeld", status: "published", sales_channels: [{ id: "sc_1" }] },
        { id: "leeg", status: "published", sales_channels: [] },
        { id: "onbekend", status: "published" },
        { id: "verwijderd-kanaal", status: "published", sales_channels: [null] },
        { id: "concept", status: "draft", sales_channels: [] },
      ])
    ).toEqual(["leeg", "onbekend", "verwijderd-kanaal"])
  })
})
