# Calque

**Deux pages web côte à côte, qui défilent ensemble.** Une maquette et son intégration, un site avant et après une refonte, la préprod et la prod.

[English](README.md)

![Calque affiche une maquette et son intégration côte à côte](docs/screenshot.jpg)

## Fonctionnalités

- **Défilement synchronisé** : faites défiler une page, l'autre suit. En pixels, ou en pourcentage quand les pages n'ont pas la même hauteur.
- **Superposition** : l'Écran 1 en transparence sur l'Écran 2, avec l'opacité de votre choix, comme un calque. Les écarts se dédoublent.
- **Tailles d'écran simulées** : 1920, 1440, 1280, 1024, 768 ou 375 px, appliquées aux deux pages, même dans un volet plus étroit.
- **Ouvre ce que vous avez sous la main** : fichiers locaux (chemin, `file://` ou glisser-déposer), `localhost`, certificats auto-signés sur localhost uniquement, sites en ligne.
- **Pages liées** : ouvrez une page dans un écran, l'autre ouvre la page équivalente (`contact.html` dans la maquette, `/contact/` sur le site).
- **Rechargement automatique des fichiers locaux** : modifiez le HTML ou le CSS de la maquette, l'écran se recharge tout seul en gardant sa position.
- **Projets** : enregistrez une paire d'URL sous un nom et passez d'un projet à l'autre en un clic.
- **Navigation comme dans un navigateur** : boutons précédent, suivant et recharger sur chaque écran.
- **Répartition des volets réglable**, rechargement des deux pages d'un coup, mémorisation des dernières URL et réglages.
- **Français et anglais**, selon la langue du système.

![Superposition : le titre de l'intégration est 6 px trop grand](docs/overlay.jpg)

## Télécharger

La dernière version est sur la [page des releases](https://github.com/julien-budin/calque/releases/latest) :

| Système | Fichier |
|---|---|
| macOS 12 ou plus récent (puces Apple et Intel) | `Calque-mac.dmg` |
| Windows 10 et 11 (x64 et ARM) | `Calque-windows-setup.exe` |
| Linux x64 | `Calque-linux-x86_64.AppImage` |
| Linux ARM64 | `Calque-linux-arm64.AppImage` |

Calque est gratuit et n'est pas signé par Apple ni Microsoft : le système demande une confirmation au premier lancement.

- **macOS** : ouvrez l'app une fois, puis Réglages Système › Confidentialité et sécurité › *Ouvrir quand même*. Ou lancez `xattr -dr com.apple.quarantine /Applications/Calque.app`.
- **Windows** : sur l'avertissement SmartScreen, cliquez sur *Informations complémentaires*, puis *Exécuter quand même*.
- **Linux** : `chmod +x Calque-linux-*.AppImage`, puis lancez le fichier. Si rien ne se passe, installez `libfuse2` (`libfuse2t64` sur Ubuntu 24.04).

Les sommes de contrôle sont dans `SHA256SUMS.txt`, sur chaque release.

## Raccourcis

| Action | macOS | Windows / Linux |
|---|---|---|
| Précédent / Suivant (écran actif) | ⌘[ / ⌘] | Alt+← / Alt+→ |
| Recharger les deux pages | ⌘R | Ctrl+R |
| Activer / couper la synchro | ⌘S | Ctrl+S |
| Basculer la superposition | ⌘O | Ctrl+O |
| Outils de développement, Écran 1 / 2 | ⌥⌘1 / ⌥⌘2 | Alt+Ctrl+1 / 2 |

## Compiler depuis le code

Nécessite Node.js 20 ou plus récent.

```bash
git clone https://github.com/julien-budin/calque.git
cd calque
npm install
npm start
```

Packager l'app :

```bash
npm run pack        # .app macOS pour votre machine → dist/
npm run dist        # .dmg macOS universel
npm run dist:win    # installateur Windows (x64 + ARM), compilable depuis un Mac
npm run dist:linux  # AppImage Linux (x64 + ARM64)
npm run release     # tout ce qui précède, rassemblé dans release/ avec les sommes de contrôle
```

Les réglages sont enregistrés dans `settings.json`, dans le dossier de données de l'app (`~/Library/Application Support/Calque` sur macOS).

## Fonctionnement

App Electron en JavaScript simple, sans framework. Chaque page s'affiche dans sa propre `WebContentsView`, isolée. Un petit script de préchargement envoie la position de défilement au processus principal, qui la transmet à l'autre page. Une position reçue de l'autre page n'est jamais renvoyée, ce qui évite les boucles.

## Confidentialité

Calque n'envoie jamais les pages que vous comparez, ni leurs URL, ni leur contenu. Il fait deux petites requêtes à lui, désactivables dans le menu Affichage :

- **Vérification des mises à jour** : au lancement, il demande à GitHub la dernière version, pour afficher discrètement « Version x.y disponible ».
- **Statistiques d'usage anonymes** : trois événements envoyés à [Umami](https://umami.is) (sans cookie ni donnée personnelle) : premier lancement, chaque lancement, et une fois par session quand deux pages sont comparées. Chacun ne contient que le système, le type de processeur, la version de l'app et la langue.

## Licence

[MIT](LICENSE) © Julien Budin
