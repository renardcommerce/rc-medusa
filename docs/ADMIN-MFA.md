# Admin extra beveiligen: tweestapsverificatie

De admin (`https://api.rcchoice.nl/app`) krijgt een tweede slot: na het wachtwoord vraagt hij een code uit een authenticator-app. Dit zit sinds 2.15 in Medusa zelf, gratis en zonder plugin.

R doet alle stappen met sleutels en codes zelf. Zet de sleutel nooit in de chat, in GitHub of in een screenshot.

## Aanzetten

**Vooraf:** deze versie moet live staan, en er is een verse back-up van de database.

1. **Sleutel maken.** Open PowerShell en plak:

   ```powershell
   $b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b) | Set-Clipboard
   ```

   De sleutel staat nu op het klembord, niet op het scherm. Plak hem eerst in je wachtwoordmanager als "RC Medusa MFA-sleutel".
2. **Sleutel in Coolify.** rc-medusa → **Environment Variables** → **Add**. Naam `AUTH_MFA_ENCRYPTION_KEY`, waarde plakken. Alleen beschikbaar bij **Runtime**, niet bij de build. **Save**.
3. **Redeploy**. Wacht op `Server is ready on port: 9000`.
4. **Koppelen.** Log in op de admin → klik linksonder op je naam → **Profile** → blok over tweestapsverificatie (MFA) → instellen. Scan de QR-code met je authenticator-app en typ de code.
5. **Herstelcodes bewaren.** Je ziet er 10, één keer. Bewaar ze in je wachtwoordmanager, niet alleen op je telefoon. Elke code werkt één keer.
6. **Testen, terwijl dit venster open blijft.** Open een privévenster en log in: wachtwoord, dan de code. Lukt dat niet, zet MFA dan in het eerste venster weer uit.
7. Herhaal stap 4 t/m 6 voor elke andere gebruiker onder **Settings → Users**. MFA geldt per gebruiker; iemand zonder MFA blijft een zwakke plek.

De knoppen kunnen iets anders heten. Klopt een scherm niet: stoppen.

## Goed om te weten

- De sleutel nooit wijzigen of weghalen zolang MFA aan staat. Dan werken de codes uit de app niet meer; herstelcodes wel.
- Uitzetten vraagt een geldige code of een herstelcode.
- Na 5 foute codes gaat de controle 15 minuten dicht.
- Klanten van de shop merken er niets van.

## Telefoon kwijt

1. Log in met wachtwoord en een herstelcode. Zet MFA uit en opnieuw aan met de nieuwe telefoon.
2. Ook geen herstelcodes meer: eerst een back-up, daarna in Coolify → rc-postgres → **Terminal** de factor van die gebruiker uitzetten. Alleen samen met C, na "ja". De versie terugzetten helpt hier niet: MFA staat in de database.

## Terug

Zet eerst MFA uit in het profiel. Daarna kan de variabele weg, met een redeploy.

## Sessie

- Een inlog is maximaal 10 uur geldig, ook als je blijft doorwerken. Voorheen schoof het einde op de server steeds op.
- De cookie is `HttpOnly`, `Secure` en `SameSite=Strict`.
- Een nieuw wachtwoord maakt alle oude sessies ongeldig.

## Plan B: extra wachtwoord in Traefik (niet aangeraden naast MFA)

Dit is een tweede vast wachtwoord vóór de admin. Het is zwakker dan MFA: het kan net zo goed uitlekken en Traefik telt geen foute pogingen. Alleen `/app` afschermen helpt niet, want dat is alleen het scherm; het inloggen zelf gaat via `/auth/user` en de gegevens via `/admin`. **Niet uitgeprobeerd.** Alleen doen als MFA niet lukt.

1. R maakt gebruikersnaam en hash zelf, op de eigen pc: `htpasswd -nB <naam>` (vraagt het wachtwoord, toont het niet).
2. Coolify → rc-medusa → **Container labels**: kopieer alles naar een kladblok. Voeg toe, met `<id>` uit de bestaande regels:

   ```
   traefik.http.middlewares.rc-admin-slot.basicauth.users=<naam:hash>
   traefik.http.middlewares.rc-admin-slot.basicauth.removeheader=true
   traefik.http.routers.rc-admin.entryPoints=https
   traefik.http.routers.rc-admin.rule=Host(`api.rcchoice.nl`) && (PathPrefix(`/app`) || PathPrefix(`/admin`) || PathPrefix(`/auth/user`))
   traefik.http.routers.rc-admin.priority=1000
   traefik.http.routers.rc-admin.middlewares=gzip,rc-medusa-headers,rc-admin-slot
   traefik.http.routers.rc-admin.service=https-0-<id>
   traefik.http.routers.rc-admin.tls=true
   traefik.http.routers.rc-admin.tls.certresolver=letsencrypt
   ```

3. Let op: een `$` in de hash moet `$$` worden als Coolify tekens niet zelf omzet (**Escape special characters**). API-sleutels voor `/admin` werken hiermee niet meer.
4. **Save** → **Redeploy**. Terug: deze regels weghalen, Save, Redeploy.
