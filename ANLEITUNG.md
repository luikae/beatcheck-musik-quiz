# BeatCheck – Spotify Musik-Quiz (Einrichtungs-Anleitung)

Diese Anleitung führt dich in **ca. 3 Minuten** durch das kostenlose Veröffentlichen deiner App und das Verbinden mit Spotify (alles **0 €**, ohne Kreditkarte und ohne Programmieren).

---

## Schritt 1: App kostenlos mit HTTPS online stellen (1 Minute)

Spotify verlangt für den Login am Handy eine echte `https://`-Adresse. Am schnellsten und dauerhaft kostenlos geht das über **Netlify Drop** (oder alternativ **GitHub Pages**):

### Variante A: Netlify Drop (am einfachsten, ohne Git)
1. Öffne [https://app.netlify.com/drop](https://app.netlify.com/drop) im Browser (kostenloser Free-Account, keine Kreditkarte nötig).
2. Ziehe den gesamten Ordner `musik-quiz-app` (bzw. entpacke die ZIP-Datei und ziehe den Ordner) einfach auf das Feld.
3. Nach wenigen Sekunden bekommst du deine eigene dauerhafte `https://...netlify.app/`-Adresse!

### Variante B: GitHub Pages (falls du schon GitHub nutzt)
1. Neues Repository erstellen und alle Dateien aus `musik-quiz-app` hochladen.
2. Unter **Settings → Pages** als Quelle `main` / `/ (root)` wählen.
3. Nach 1 Minute ist die App unter `https://<dein-name>.github.io/<repo-name>/` erreichbar.

---

## Schritt 2: Kostenlose Spotify Developer App anlegen (2 Minuten)

*(Voraussetzung: Dein eigener Spotify-Premium-Account.)*

1. Öffne [https://developer.spotify.com/dashboard](https://developer.spotify.com/dashboard) und melde dich mit deinem Spotify-Account an.
2. Klicke auf **Create app**:
   * **App name:** z. B. `BeatCheck Quiz`
   * **App description:** z. B. `Privates Musik-Quiz`
   * **Redirect URI:** Öffne deine App-URL aus Schritt 1, gehe in den Tab **Setup**, klicke bei Punkt 1 auf **Kopieren** und füge genau diese URL hier ein!
   * **APIs used:** Häkchen bei **Web API** setzen.
3. Speichern klicken.
4. Gehe in deiner neuen Spotify-App auf **Settings** und kopiere die **Client ID** *(das Client Secret wird nicht benötigt!)*.

---

## Schritt 3: In der App verbinden & aufs Android-Handy legen

1. Öffne deine App-URL in **Chrome auf deinem Android-Handy**.
2. Tippe oben rechts auf das **⋮ Menü → Zum Startbildschirm hinzufügen → Installieren**.
   * BeatCheck erscheint jetzt mit eigenem Vinyl-Icon wie eine normale Android-App auf deinem Homescreen!
3. Öffne die App → Tab **Setup**:
   * Füge deine kopierte **Client ID** ein.
   * Tippe auf **Mit Spotify verbinden** und bestätige die Berechtigungen.
4. Öffne kurz deine normale **Spotify-App** (auf Handy, PC oder Bluetooth-Box) und tippe in BeatCheck auf **Aktualisieren** bei *Wiedergabegerät*, falls es noch nicht automatisch erkannt wurde.

---

## Tipps für deinen Quiz-Abend

* **Am PC vorbereiten, am Handy spielen:** Du kannst die gleiche URL am Laptop öffnen, im Tab **Vorbereiten** entspannt pro Song die beste Stelle (z. B. Refrain) festlegen, dann unter **Setup → Backup exportieren (.json)** speichern und am Handy über **Importieren (.json)** laden!
* **Eigene Playlists nutzen:** Spotify erlaubt im privaten Development Mode nur Playlists, die dir selbst gehören. Fremde Playlists einfach vorher in Spotify in eine eigene Playlist kopieren.
* **Spoiler-Schutz am Handy:** Wenn andere auf deinen Bildschirm schauen könnten, schalte in den Android-Einstellungen kurz die Sperrbildschirm-Medienbenachrichtigung der Spotify-App stumm.
