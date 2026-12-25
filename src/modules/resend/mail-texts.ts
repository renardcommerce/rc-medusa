// Teksten van de klantmails per taal. Nederlands is de bron.
// Frans met "vous", Duits met "Sie", Engels Brits, dezelfde woorden als de webshop (rc-storefront src/lib/i18n/messages).
export type MailLang = "nl" | "fr" | "en" | "de"

const NBSP = "\u00a0"

const nl = {
  locale: "nl-NL",
  countries: { nl: "Nederland", be: "België" } as Record<string, string>,
  greet: (name?: string | null) => (name ? `Hoi ${name},` : "Hoi,"),
  questions: (email: string) => `Vragen? Beantwoord deze e-mail of mail naar ${email}.`,
  company: (brand: string, legal: string, kvk: string) => `${brand} is de handelsnaam van ${legal} · KvK ${kvk}`,
  orderSubject: (nr: string) => `Bedankt voor je bestelling ${nr}`,
  orderThanks: (brand: string, nr: string) => `Bedankt voor je bestelling bij ${brand}. We hebben je bestelling ${nr} en je betaling ontvangen.`,
  orderPreheader: (nr: string) => `We hebben je bestelling ${nr} ontvangen.`,
  deliveryTime: (t: string) => `De levertijd is ${t}.`,
  willNotify: "Je krijgt een e-mail zodra je pakket onderweg is.",
  subtotal: "Subtotaal",
  discount: "Korting",
  shipping: "Verzending",
  total: "Totaal (incl. btw)",
  vat: "Waarvan btw",
  address: "Verzendadres",
  viewOrder: "Bekijk je bestelling",
  withdrawal: "Je hebt 14 dagen bedenktijd na ontvangst.",
  returnsHow: "Hoe retourneren werkt, lees je op",
  returnsPage: "onze retourpagina",
  returnsSite: "Kijk voor retourneren op onze website.",
  returns: "Retourneren",
  shipmentSubject: (nr: string) => `Je bestelling ${nr} is onderweg`,
  shipmentNews: (nr: string) => `Goed nieuws: je bestelling ${nr} is verzonden.`,
  shipmentPreheader: (nr: string) => `Je bestelling ${nr} is verzonden.`,
  tracking: "Track & trace",
  follow: "Volg je pakket",
  resetSubject: (brand: string) => `Nieuw wachtwoord instellen voor ${brand}`,
  resetAsked: (brand: string) => `Je hebt gevraagd om een nieuw wachtwoord voor je account bij ${brand}.`,
  resetClick: "Klik op de knop om een nieuw wachtwoord in te stellen. De link is beperkt geldig.",
  resetButton: "Nieuw wachtwoord instellen",
  resetVia: "Stel een nieuw wachtwoord in via",
  resetIgnore: "Heb je dit niet aangevraagd? Dan kun je deze e-mail negeren",
  resetSame: "je wachtwoord blijft hetzelfde",
  resetPreheader: "Stel een nieuw wachtwoord in voor je account.",
  colon: ":",
}

export type MailTexts = typeof nl

const fr: MailTexts = {
  locale: "fr-BE",
  countries: { nl: "Pays-Bas", be: "Belgique" },
  greet: (name) => (name ? `Bonjour ${name},` : "Bonjour,"),
  questions: (email) => `Des questions${NBSP}? Répondez à cet e-mail ou écrivez à ${email}.`,
  company: (brand, legal, kvk) => `${brand} est le nom commercial de ${legal} · KvK (registre du commerce néerlandais) ${kvk}`,
  orderSubject: (nr) => `Merci pour votre commande ${nr}`,
  orderThanks: (brand, nr) => `Merci pour votre commande chez ${brand}. Nous avons bien reçu votre commande ${nr} et votre paiement.`,
  orderPreheader: (nr) => `Nous avons bien reçu votre commande ${nr}.`,
  deliveryTime: (t) => `Le délai de livraison est de ${t}.`,
  willNotify: "Vous recevrez un e-mail dès que votre colis sera en route.",
  subtotal: "Sous-total",
  discount: "Réduction",
  shipping: "Livraison",
  total: "Total (TVA incl.)",
  vat: "Dont TVA",
  address: "Adresse de livraison",
  viewOrder: "Voir votre commande",
  withdrawal: "Vous disposez d'un délai de rétractation de 14 jours après réception.",
  returnsHow: "Pour savoir comment renvoyer un article, consultez",
  returnsPage: "notre page sur les retours",
  returnsSite: "Pour les retours, consultez notre site.",
  returns: "Retours",
  shipmentSubject: (nr) => `Votre commande ${nr} est en route`,
  shipmentNews: (nr) => `Bonne nouvelle${NBSP}: votre commande ${nr} a été expédiée.`,
  shipmentPreheader: (nr) => `Votre commande ${nr} a été expédiée.`,
  tracking: "Numéro de suivi",
  follow: "Suivre votre colis",
  resetSubject: (brand) => `Nouveau mot de passe pour ${brand}`,
  resetAsked: (brand) => `Vous avez demandé un nouveau mot de passe pour votre compte chez ${brand}.`,
  resetClick: "Cliquez sur le bouton pour choisir un nouveau mot de passe. Le lien n'est valable que pour une durée limitée.",
  resetButton: "Choisir un nouveau mot de passe",
  resetVia: "Choisissez un nouveau mot de passe via",
  resetIgnore: `Vous n'avez rien demandé${NBSP}? Vous pouvez ignorer cet e-mail`,
  resetSame: "votre mot de passe ne change pas",
  resetPreheader: "Choisissez un nouveau mot de passe pour votre compte.",
  colon: `${NBSP}:`,
}

const en: MailTexts = {
  locale: "en-GB",
  countries: { nl: "Netherlands", be: "Belgium" },
  greet: (name) => (name ? `Hi ${name},` : "Hi,"),
  questions: (email) => `Any questions? Reply to this email or write to ${email}.`,
  company: (brand, legal, kvk) => `${brand} is the trading name of ${legal} · KvK (Dutch Chamber of Commerce) ${kvk}`,
  orderSubject: (nr) => `Thank you for your order ${nr}`,
  orderThanks: (brand, nr) => `Thank you for your order at ${brand}. We have received your order ${nr} and your payment.`,
  orderPreheader: (nr) => `We have received your order ${nr}.`,
  deliveryTime: (t) => `Delivery takes ${t}.`,
  willNotify: "We'll email you as soon as your parcel is on its way.",
  subtotal: "Subtotal",
  discount: "Discount",
  shipping: "Delivery",
  total: "Total (incl. VAT)",
  vat: "Of which VAT",
  address: "Delivery address",
  viewOrder: "View your order",
  withdrawal: "You have a 14-day cooling-off period after delivery.",
  returnsHow: "To find out how returns work, see",
  returnsPage: "our returns page",
  returnsSite: "For returns, please see our website.",
  returns: "Returns",
  shipmentSubject: (nr) => `Your order ${nr} is on its way`,
  shipmentNews: (nr) => `Good news: your order ${nr} has been shipped.`,
  shipmentPreheader: (nr) => `Your order ${nr} has been shipped.`,
  tracking: "Track & trace",
  follow: "Track your parcel",
  resetSubject: (brand) => `Set a new password for ${brand}`,
  resetAsked: (brand) => `You asked for a new password for your account at ${brand}.`,
  resetClick: "Click the button to set a new password. The link is only valid for a limited time.",
  resetButton: "Set a new password",
  resetVia: "Set a new password at",
  resetIgnore: "Didn't ask for this? You can ignore this email",
  resetSame: "your password will stay the same",
  resetPreheader: "Set a new password for your account.",
  colon: ":",
}

const de: MailTexts = {
  locale: "de-DE",
  countries: { nl: "Niederlande", be: "Belgien" },
  // Na de aanhef met komma begint de zin in het Duits met een kleine letter.
  greet: (name) => (name ? `Guten Tag ${name},` : "Guten Tag,"),
  questions: (email) => `Fragen? Antworten Sie auf diese E-Mail oder schreiben Sie an ${email}.`,
  company: (brand, legal, kvk) => `${brand} ist der Handelsname von ${legal} · KvK (niederländisches Handelsregister) ${kvk}`,
  orderSubject: (nr) => `Vielen Dank für Ihre Bestellung ${nr}`,
  orderThanks: (brand, nr) => `vielen Dank für Ihre Bestellung bei ${brand}. Wir haben Ihre Bestellung ${nr} und Ihre Zahlung erhalten.`,
  orderPreheader: (nr) => `Wir haben Ihre Bestellung ${nr} erhalten.`,
  deliveryTime: (t) => `Die Lieferzeit beträgt ${t}.`,
  willNotify: "Sie erhalten eine E-Mail, sobald Ihr Paket unterwegs ist.",
  subtotal: "Zwischensumme",
  discount: "Rabatt",
  shipping: "Versand",
  total: "Gesamt (inkl. MwSt.)",
  vat: "Davon MwSt.",
  address: "Lieferadresse",
  viewOrder: "Bestellung ansehen",
  withdrawal: "Sie haben nach Erhalt 14 Tage Widerrufsfrist.",
  returnsHow: "Wie eine Rücksendung funktioniert, lesen Sie auf",
  returnsPage: "unserer Seite zu Rücksendungen",
  returnsSite: "Informationen zu Rücksendungen finden Sie auf unserer Website.",
  returns: "Rücksendungen",
  shipmentSubject: (nr) => `Ihre Bestellung ${nr} ist unterwegs`,
  shipmentNews: (nr) => `gute Nachrichten: Ihre Bestellung ${nr} wurde versendet.`,
  shipmentPreheader: (nr) => `Ihre Bestellung ${nr} wurde versendet.`,
  tracking: "Sendungsverfolgung",
  follow: "Paket verfolgen",
  resetSubject: (brand) => `Neues Passwort für ${brand} festlegen`,
  resetAsked: (brand) => `Sie haben ein neues Passwort für Ihr Konto bei ${brand} angefordert.`,
  resetClick: "Klicken Sie auf die Schaltfläche, um ein neues Passwort festzulegen. Der Link ist nur begrenzte Zeit gültig.",
  resetButton: "Neues Passwort festlegen",
  resetVia: "Legen Sie ein neues Passwort fest über",
  resetIgnore: "Haben Sie das nicht angefordert? Dann können Sie diese E-Mail ignorieren",
  resetSame: "Ihr Passwort bleibt unverändert",
  resetPreheader: "Legen Sie ein neues Passwort für Ihr Konto fest.",
  colon: ":",
}

const TEXTS: Record<MailLang, MailTexts> = { nl, fr, en, de }

export const mailTexts = (lang: unknown): MailTexts => TEXTS[mailLang(lang)]

/** Alleen talen die we kennen; al het andere is Nederlands. */
export function mailLang(raw: unknown): MailLang {
  return raw === "fr" || raw === "en" || raw === "de" ? raw : "nl"
}

/** "2 tot 4 werkdagen" in de taal van de mail. Onbekende vorm: null, dan vervalt de zin. */
export function deliveryTimeIn(text: string | null | undefined, lang: unknown): string | null {
  const l = mailLang(lang)
  if (!text || l === "nl") return text || null
  const m = /^(\d+) tot (\d+) werkdagen$/.exec(text.trim())
  if (!m) return null
  if (l === "fr") return `${m[1]} à ${m[2]} jours ouvrables`
  return l === "de" ? `${m[1]} bis ${m[2]} Werktage` : `${m[1]} to ${m[2]} working days`
}
