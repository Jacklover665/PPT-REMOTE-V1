# PPT Remote — télécommande PowerPoint en Bluetooth

Fonctions : suivant/précédent (boutons ou balayage), diapositive actuelle + suivante, notes du présentateur,
chronomètre, écran noir, démarrer/arrêter le diaporama, écran gardé allumé.

## Sur GitHub
Pousse tout ce dossier sur un dépôt GitHub (branche main). Deux actions se lancent :
- **Build APK** → artefact `ppt-remote-apk` (appli Android)
- **Build PC server (.exe)** → artefact `ppt-remote-server-exe` (serveur Windows, sans installer Python)

## Sur le PC (Windows)
1. PowerPoint de bureau installé (pas la version web), et un Bluetooth sur le PC.
2. Jumeler le PC et le téléphone.
3. Paramètres Bluetooth > Plus d'options Bluetooth > Ports COM > Ajouter > **Entrant**.
4. Ouvrir une présentation, puis lancer `ppt-remote-server.exe`
   (ou, avec Python : `pip install -r pc/requirements.txt` puis `python pc/server.py`).
   Le port est détecté tout seul ; sinon `--port COM5`.

## Sur le téléphone
Installer l'APK, lancer le serveur PC d'abord, ouvrir l'appli, toucher le nom du PC.
