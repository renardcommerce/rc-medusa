import { parseStockCsv } from "../voorraad-efreight"

describe("parseStockCsv", () => {
  it("leest ; en , met kopregel", () => {
    expect(parseStockCsv("sku;aantal\n8720648987786;12\n").rows).toEqual([{ sku: "8720648987786", quantity: 12 }])
    expect(parseStockCsv("8721042980212,0\r\n").rows).toEqual([{ sku: "8721042980212", quantity: 0 }])
  })
  it("meldt ongeldige, negatieve en dubbele regels", () => {
    const { rows, errors } = parseStockCsv("sku;aantal\nA;-1\nB;x\nC;2\nC;3\n")
    expect(rows.map((r) => r.sku)).toEqual(["C", "C"])
    expect(errors).toHaveLength(3)
  })
})
