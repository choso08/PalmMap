# Privacy

PalmMap has **no server, no account, no analytics, no ads and no crash reporting** that leaves
the phone. All of its code is in this repository, so everything below can be checked.

What it stores lives on the phone, in the app's private storage. Android deletes it when the app
is uninstalled, and **Android's cloud backup is turned off** (`allowBackup: false`), so none of it
goes to Google's servers.

## What leaves the phone, and to whom

The app needs public services to draw the map, search and route. Each one sees **your IP
address** and **what that request asks for**, nothing else. No name, e-mail, phone number or
device identifier is sent. Every request carries the same `User-Agent`, which names the app
and not you.

| Service | Run by | What it receives | When |
| --- | --- | --- | --- |
| Map tiles (OpenStreetMap, ÖPNVKarte, Waymarked Trails, OpenFreeMap) | OSM Foundation, memomaps, Waymarked Trails, OpenFreeMap | The map squares on screen, so the area you are looking at | While the map is shown |
| Satellite imagery (EOX, DGT, IGN Spain, IGN France, German state surveys) | EOX; the Portuguese, Spanish and French mapping agencies; the survey offices of Bavaria, Hesse, Rhineland-Palatinate, Saarland and Bremen | The same, for the satellite view (each only for a view over its own area) | Satellite map type only ("High" detail for the orthophotos) |
| Search (Nominatim, Photon as fallback) | OSM Foundation, Komoot | What you type (from 3 letters, after a pause), and the area in view | When you search, or drop a pin (its point) |
| Routes (OSRM, Valhalla) | FOSSGIS e.V. | **Start, stops on the way and destination** | When you ask for a route, and on recalculating |
| Businesses, speed cameras and limits (Overpass) | Volunteers (overpass-api.de, private.coffee) | The area in view, or along the route | Category buttons, a tapped business, cameras/limits on a route, fuel or charging stations along a long drive when planning stops |
| Public transport (Carris Metropolitana, Carris) | The operators | Which stop, line or bus you look at; the live bus list | Transport map and trips |
| Live buses of other operators (Rome, Prague, Helsinki, Kraków, Bucharest…; GTFS-RT) | Each operator, or the open proxy it publishes through (busone.app for several Italian ones) | Nothing but the request: the whole fleet's positions come back, filtered on the phone | Transport map, only over that operator's area, only with its timetable downloaded |
| Weather at the destination (Open-Meteo) | Open-Meteo | The destination rounded to about 1 km, and the hour | A route with route hints on |
| Fuel prices (DGEG) | Direção-Geral de Energia e Geologia | The list of stations (nothing about you), then the id of the station whose card is open | A fuel station's card opened in Portugal, or planning fuel stops on a long drive (then the whole list of prices for the car's fuel) |
| Fuel prices (France, Austria, Slovenia, Croatia) | France's Ministry of the Economy (data.economie.gouv.fr), E-Control (Austria), goriva.si (Slovenia), Croatia's Ministry of Economy (mzoe-gor.hr) | The point of the station whose card is open (France, Austria, Slovenia; Croatia's whole list is downloaded, so nothing about you); for fuel stops on a long drive, points along the route every 15–20 km in Austria and Slovenia (France's and Croatia's whole lists otherwise) | A fuel station's card opened in those countries, or planning fuel stops on a drive through them |
| Services with your own key (Tankerkönig, Open Charge Map, Mapillary, Metro de Lisboa) | Tankerkönig (Germany), Open Charge Map, Mapillary (Meta), Metro de Lisboa | **The key you typed**, which identifies your account to that service only; with it, the point of a fuel or charging station card, the route's line or points for planning stops, the point tapped and the area in view with street view on, or the Metro station whose panel is open (its id; the list of stations and destinations once per session) | Only once a key is there, and only for that service's feature — Mapillary, Open Charge Map and Metro de Lisboa use a key of the app's own when you give none (it identifies PalmMap, not you); the others only after you have entered a key in Settings; when a key is saved, one small request at a fixed public point (Berlin or Lisbon) to check it works. Nothing is asked without a key |
| Photos and street view (Wikimedia, Wikidata, Panoramax) | Wikimedia, Panoramax | The business's photo name, or a point near the place; with street view on, the coverage squares of the area in view and the point tapped; the pictures themselves are fetched by the viewer's web page (an Android WebView), which keeps no cookies or storage | Opening a card, using street view |
| OpenStreetMap notes | OSM Foundation | Your report's text and the place, **anonymously** | Only when you press Send on "Report" |
| Updates, maps and timetables (GitHub) | GitHub | That a copy of PalmMap is checking | At start (at most every 15 min), and downloads you start |

The routing servers are the most sensitive: a route from home shows where home is. There is no
open way to route on the phone itself yet. The servers are run by FOSSGIS, the same ones
openstreetmap.org uses, under their usage policy.

## What stays on the phone

Settings, saved places, Home, Work, labels, recent destinations, favourite stops and lines,
where the car was parked, the trips you started (for the suggestion on opening), the learnt
pace, the downloaded maps and timetables, and the last crash's message.

**Keys for services with an account** (only if you type one in Settings): sealed with the same
Keystore encryption as the learnt places where the phone has it, never in the automatic copy,
and each one sent only to its own service. Clearing the field deletes it. Two ways to take them to another device, both your choice: a QR code / text shown in
Settings (not encrypted: whoever sees it has the keys; as a link to the web version, the keys
are after `#`, which the browser never sends to GitHub), and a switch that puts them, as plain
text, in the automatic copy (off by default).

**Automatic copy** (off until you pick a folder): writes those settings and places, as plain
text, to a file in the folder **you** choose, so they survive uninstalling. If you pick a
cloud-synced folder, that copy goes wherever that folder syncs. What the app learns from your
movements is never in it.

## "Learn from my movements" (off unless you turn it on)

This is the one feature that follows you with the app closed. It is built to keep as little as
possible, and to be useless to anyone but you:

- **Off by default.** It needs Android's "Allow all the time" location, which only you can grant,
  and shows a permanent notification while it runs.
- **It keeps results, never your path**: frequent places (a point, how many visits, which nights
  and working days) and pace numbers. The trip under way is a few numbers until it ends.
- **Encrypted**: sealed with AES-256-GCM using a key that is created inside Android's Keystore and
  can never be read out of it (`VaultModule.kt`). If encryption is not available, nothing is
  stored.
- **Never sent and never copied**: no request carries it, it is not in the automatic copy, and
  cloud backup is off. The one exception is when you tap "Home" or "Work" next to a learnt place:
  that point is sent to Nominatim to get its street name, as when you set Home any other way.
  "Show on the map" only moves the map there: the point is not looked up.
- **Not on screenshots**: while the learnt places are on screen, Android blocks screenshots and
  screen recording, and the recent-apps thumbnail is blank.
- **Forgotten by itself** after 90 days without a visit.
- **Deleted for good** from Settings → Navigation, or when turning the feature off: the data
  is removed and the encryption key destroyed.

## Permissions

Location (while in use; "all the time" only for the feature above), notifications, installing
updates, foreground service (navigation and learning), and starting after a reboot (required by
Android for the navigation service). No contacts, camera, microphone recording, storage or
phone permissions. Voice search uses Android's own speech recogniser, which is Google's app on
most phones.

## Protection in transit and on downloads

- **Encrypted connections only**: plain `http` is refused by the app (Android's cleartext
  traffic is off in the release build).
- **Certificate pinning** for the services that carry your searches, routes and the app's own
  updates (GitHub, Nominatim, Photon, OSRM, Valhalla, Overpass, the OpenStreetMap API): the app
  only accepts their certificates from the authorities listed in `plugins/pins.json`, so a
  certificate from any other authority, or one installed on the phone, is refused. Every build
  first checks those keys against the real servers. The pins expire on 1 January 2028; after
  that an old install falls back to normal certificate checks rather than stopping working.
- **Checked downloads**: country maps, business files and timetables are only used when their
  SHA-256 matches the one published with them, and an update is only handed to Android's
  installer when its SHA-256 matches the one GitHub lists for that Release. Android itself also
  refuses an update signed with another key.
- **Links from the map data are filtered**: a website or phone number from OpenStreetMap only
  opens as `https`/`http` or a plain phone number.
