import {
  STAFFELS,
  staffelLabel,
  staffelPromotionInput,
  staffelVoorAantal,
} from "../staffelkorting"

describe("staffelkorting", () => {
  it("is gelijk aan de tabel in de storefront (2/4/8 st = 4/8/12%)", () => {
    expect(STAFFELS.map((s) => [s.min, s.percentage])).toEqual([
      [2, 4],
      [4, 8],
      [8, 12],
    ])
  })

  it("geeft per aantal precies één staffel (of geen)", () => {
    const verwacht: Record<number, string | null> = {
      0: null,
      1: null,
      2: "STAFFEL-2",
      3: "STAFFEL-2",
      4: "STAFFEL-4",
      7: "STAFFEL-4",
      8: "STAFFEL-8",
      100: "STAFFEL-8",
    }
    for (const [aantal, code] of Object.entries(verwacht)) {
      expect(staffelVoorAantal(Number(aantal))?.code ?? null).toBe(code)
    }
  })

  it("bereiken sluiten aan zonder gat of overlap", () => {
    for (let i = 0; i < STAFFELS.length - 1; i++) {
      expect(STAFFELS[i].maxExclusive).toBe(STAFFELS[i + 1].min)
    }
    expect(STAFFELS[STAFFELS.length - 1].maxExclusive).toBeNull()
    for (let q = 1; q <= 50; q++) {
      const matches = STAFFELS.filter(
        (s) => q >= s.min && (s.maxExclusive === null || q < s.maxExclusive)
      )
      expect(matches.length).toBe(q < 2 ? 0 : 1)
    }
  })

  it("maakt een automatische %-promotie per regel met aantal-regels", () => {
    const p = staffelPromotionInput(STAFFELS[1])
    expect(p).toMatchObject({
      code: "STAFFEL-4",
      is_automatic: true,
      status: "active",
      application_method: { type: "percentage", target_type: "items", value: 8, currency_code: "eur" },
      rules: [{ attribute: "currency_code", operator: "eq", values: ["eur"] }],
    })
    expect(p.application_method.target_rules).toEqual([
      { attribute: "items.quantity", operator: "gte", values: ["4"] },
      { attribute: "items.quantity", operator: "lt", values: ["8"] },
    ])
  })

  it("hoogste staffel heeft geen bovengrens", () => {
    const p = staffelPromotionInput(STAFFELS[2])
    expect(p.application_method.target_rules).toEqual([
      { attribute: "items.quantity", operator: "gte", values: ["8"] },
    ])
  })

  it("labels voor de log", () => {
    expect(STAFFELS.map(staffelLabel)).toEqual(["2–3 stuks", "4–7 stuks", "8+ stuks"])
  })
})
