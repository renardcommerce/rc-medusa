// Welke producten missen een verkoopkanaal? Puur (geen Medusa-imports), zodat het los te testen is.
//
// Achtergrond: Medusa 2.14 slaat het filter op verkoopkanaal over zolang er maar één kanaal is.
// Medusa 2.25 filtert altijd. Een product zonder kanaal is dan niet meer zichtbaar in de shop.

type Product = { id: string; status?: string | null; sales_channels?: ({ id: string } | null)[] | null }

/** Gepubliceerde producten zonder enig kanaal. Producten met een kanaal blijven zoals ze zijn. */
export function zonderVerkoopkanaal(products: Product[]): string[] {
  return products
    .filter((p) => p.status === "published" && !(p.sales_channels ?? []).some((c) => c?.id))
    .map((p) => p.id)
}
