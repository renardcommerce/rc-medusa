import { parseDimensionsCsv } from "../afmetingen-import"

describe("parseDimensionsCsv", () => {
  it("leest kolommen in willekeurige volgorde, komma-decimalen, lege cellen", () => {
    const { rows, errors } = parseDimensionsCsv("gewicht_g;sku;lengte_cm;breedte_cm;hoogte_cm\n85,4;8720648987786;20,5;15;\n")
    expect(errors).toEqual([])
    expect(rows).toEqual([{ sku: "8720648987786", weight: 85, length: 20.5, width: 15 }])
  })
  it("weigert ongeldige waarden en dubbele sku", () => {
    const { rows, errors } = parseDimensionsCsv("sku,lengte_cm,gewicht_g\nA,0,10\nB,abc,10\nC,10,10\nC,11,10\n")
    expect(rows.map((r) => r.sku)).toEqual(["C"])
    expect(errors).toHaveLength(3)
  })
  it("vereist sku-kolom en meldt onbekende kolommen", () => {
    expect(parseDimensionsCsv("ean;gewicht_g\n1;2").errors).toEqual(["kolom 'sku' ontbreekt"])
    expect(parseDimensionsCsv("sku;kleur\nA;rood").errors[0]).toMatch(/onbekende kolommen/)
  })
})
