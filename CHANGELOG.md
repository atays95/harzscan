# Changelog - HarzScan

Alle bemerkenswerten Änderungen an diesem Projekt sind in dieser Datei dokumentiert.

Das Format basiert auf [Keep a Changelog](https://keepachangelog.com/de/1.0.0/) und dieses Projekt folgt [Semantic Versioning](https://semver.org/lang/de/).

---

## [2.3] - 2026-12-03

### ✨ Features
- 🎥 **8K Resolution Support** – Fallback chain: 8K → 4K → beliebig
- 🎯 **Focus-Ring UI** – Visuelles Feedback wie Systemkamera (gelber 76×76px Ring)
- 🔄 **Pinch-Zoom** – Zwei-Finger-Zoom auf Android/Chrome
- 🔍 **Auto-Focus + Macro-Mode** – Verbesserte Fokussierung
- 📱 **Responsive Design** – Zielfeld 76% Breite, 40% Höhe

### 🐛 Bug Fixes
- ✅ **Schwarzbild nach Serie** – Stream-Restart mit 300ms Delay
- ✅ **Track-State Validierung** – Checks vor allen Constraints
- ✅ **Error-Handling** – Robuste Error-Fallbacks
- ✅ **Stream-Management** – Verbesserte Cleanup-Logik

### 🎨 UI/UX
- Fokus-Ring mit `fokusIn` (200ms) + `fokusOut` (600ms) Animationen
- Kompakteres Layout (Nummer + Cloud-Symbol oben)
- Zielfeld zentraler positioniert
- Bessere visuelle Rückmeldung

### 🧪 Testing
- Validiert auf: Chrome, Safari, Firefox, Edge
- Android 8K support verfügbar
- iPhone Fallback getestet
- Alte Geräte (4K): Automatisches Fallback

### 📚 Documentation
- README_v2.3.md
- SCAN_app_v2.3_test_guide.md
- SCAN_app_v2.3_komplett.md
- HANDOVER_CHECKLIST_v2.3.md

---

## [2.1] - 2026-11-17

### ✨ Features
- 📸 Upload-Fix für iPhone
- 🎥 Rückkamera erzwingen
- 🚫 Defekte Fotos blockieren nicht die Queue
- 🏀 Zielfeld als großer Rahmen
- 📱 Responsive UI für Sport-Hallennutzung

### 🐛 Bug Fixes
- iPhone Safari Upload-Problem gelöst
- Fallback für ältere Geräte
- Fehlerbehandlung für fehlerhafte Fotos

---

## [1.0] - 2026-10-01

### ✨ Features
- 🎯 Initiale HarzScan Web-App
- 📸 Foto-Erfassung mit Supabase
- 🏀 Hallennummer eingabe
- 📋 Admin-Panel
- 🌐 GitHub Pages Hosting

---

## Versioning

### Versionsschema: `web-X.Y`

- **X** = Major (Breaking Changes, große Features)
- **Y** = Minor (Features, Bugfixes)

### Release-Prozess

1. **Code-Änderungen** zu `app.js` oder `index.html`
2. **Commit** mit Nachricht: `v2.3: Feature1, Feature2`
3. **Git Push** zu main
4. **GitHub Action** (release.yml) triggert automatisch:
   - 📝 Version aus Commit extrahieren
   - 📋 CHANGELOG.md aktualisieren
   - 🚀 GitHub Release erstellen
   - 🌐 GitHub Pages deployed

5. **~30 Sekunden später**: Live auf https://atays95.github.io/harzscan/

---

## Nächste Features (v2.4+)

- [ ] Brightness/Contrast Sliders
- [ ] Fokus-Modus Toggle (continuous vs. manual)
- [ ] Zoom-Slider für Desktop-Testing
- [ ] QR-Code Scanner für Auto-Hallennummer
- [ ] Dark-Mode Toggle
- [ ] Offline-Kapazität

---

## Support & Feedback

**Team-Testing**: Share QR-code with team

```
https://atays95.github.io/harzscan/
```

**Probleme?**
- 📱 Handy-Modell + Android/iOS Version notieren
- 📸 Screenshot machen
- 💬 Discord/Email mit Details

**GitHub Issues**: https://github.com/atays95/harzscan/issues

---

## Lizenz

Masterthesis Projekt – Universität (siehe LICENSE)

---

**Zuletzt aktualisiert**: 2026-12-03  
**Autor**: Copilot SDK  
**Status**: 🟢 Produktiv
