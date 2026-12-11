# CARVE privacy policy (draft)

Status: draft for owner review before publication. It covers the proposed 1.0
scope only: a free, guest-only game with no accounts, no purchases and no ads.
Replace every `[OWNER: …]` placeholder and have the text reviewed before it is
published at a stable URL for the App Store and Google Play listings. Sources
used for the web analytics sections are listed at the end, so the text can be
rechecked when Vercel changes its products.

---

**Effective date:** [OWNER: date]
**Operator:** [OWNER: legal name or business name], [OWNER: city, province, country]
**Contact:** [OWNER: privacy contact email]

CARVE is a climbing game you can play in a web browser and as an app on iOS and
Android. This policy explains what information CARVE handles and why.

## Short version

- You do not need an account. CARVE does not ask for your name, email or any
  other contact details.
- Your progress, records, settings and the climber name you type stay on your
  device. We do not receive them.
- The website uses Vercel Web Analytics and Speed Insights to count visits and
  measure loading performance. They do not use third-party cookies and are not
  used to identify you.
- There are no ads, no purchases and no selling of personal information.

## Information stored on your device

CARVE saves the following in your browser's local storage (web) or in the app's
private storage (iOS and Android):

- your current climb, so you can resume after closing the game;
- records of finished climbs, including the climber name you typed;
- bounty, unlocked skills and the climber you chose;
- settings such as controls, sound volume, mute and reduced motion;
- on iOS and Android, also the haptics setting and the skill lessons you have
  already seen.

This information is not sent to us. You can remove it by clearing the site data
in your browser, or by deleting the app.

## Website analytics (web only)

The CARVE website at [OWNER: production domain] is hosted on Vercel and uses two
Vercel features:

- **Vercel Web Analytics** counts page views and visitors. According to Vercel,
  it works without third-party cookies, identifies visitors by a hash created
  from the incoming request, and discards that visitor session after 24 hours.
  Each event records the time, page URL and path, referrer, filtered query
  parameters, approximate location (country, region and city), operating system
  and version, browser and version, and device type.
- **Vercel Speed Insights** measures how quickly pages load. According to
  Vercel, it is not tied to any individual visitor or IP address. Each event
  records the page route and URL, network speed category, browser and version,
  device type and operating system, country, the performance measurement, and
  the time it was received.

We use this information only in aggregate, to understand how many people play
and whether the game loads well. Vercel processes it as our service provider;
see Vercel's privacy notice at https://vercel.com/legal/privacy-policy.

## The iOS and Android apps

The apps make no network connections. The Android app does not request internet
access. They contain no analytics, advertising or crash-reporting software, and
they do not read device identifiers.

If you have chosen to share diagnostics with app developers in your device
settings (for example "Share with App Developers" on iOS, or Google Play's
diagnostic sharing on Android), Apple or Google may provide us with crash and
performance reports under their own privacy policies. We add nothing to those
reports, and we use them only to fix problems.

## Hosting logs

Like any website, the servers that deliver CARVE receive technical request data,
such as your IP address and browser type, in order to send you the game. This is
handled by our hosting provider, Vercel, under its own privacy notice.
[OWNER: state how long you keep any logs you can access, or that you do not
access them.]

## Children

CARVE is a general-audience game and does not knowingly collect personal
information from children. [OWNER: confirm the target age rating and audience
for the store listings.]

## Your choices

- Clear your browser's site data, or delete the app, to remove everything CARVE
  stored on your device.
- Browser content blockers and privacy settings can block the website
  analytics scripts without affecting the game.
- For questions or requests about your information, contact
  [OWNER: privacy contact email].

## Changes

If CARVE adds accounts, cloud saves, purchases or ads, this policy will be
updated before those features are released, and the effective date will change.

---

## Sources (recheck before publishing)

- Vercel Web Analytics privacy and compliance:
  https://vercel.com/docs/analytics/privacy-policy (read 2026-12-11, page last
  updated 2026-06-26)
- Vercel Speed Insights privacy and compliance:
  https://vercel.com/docs/speed-insights/privacy-policy (read 2026-12-11, page
  last updated 2026-03-18)
- What the web build loads: `scripts/build.mjs` injects
  `/_vercel/insights/script.js` and `/_vercel/speed-insights/script.js`.

- Native app facts (no network code, no INTERNET permission, no third-party
  SDKs, on-device data list) as confirmed by the carve-mobile release build
  (`scripts/build-release.mjs` there), 2026-12-11.

Not confirmed by those pages: whether Vercel retains raw IP addresses, and
whether either script uses first-party cookies or local storage. Check Vercel's
privacy notice before relying on the wording above.
