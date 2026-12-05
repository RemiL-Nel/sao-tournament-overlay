# King's Duels — Overlay SAO

Overlay OBS interactif pour tournois 1v1, dans le style des interfaces de Sword Art Online :
tableau des scores épuré, cadre caméra, fenêtres système avec boutons ○ / ✕, menu à icônes rondes,
transitions hexagonales et police **SAO UI**. Tout se pilote en direct depuis un panneau de contrôle.

Créé pour le tournoi **King's Duels**, mais utilisable pour n'importe quel tournoi : nom de l'événement,
joueurs, bracket, textes, réseaux, caméra et sons se changent depuis le panneau, sans toucher au code.

> Projet de fan non officiel. Sword Art Online appartient à Reki Kawahara, A-1 Pictures et Aniplex.
> Les polices *SAO UI TT* et *SAO Welcome TT* sont des créations de fan (darkblackswords), récupérées
> depuis le dépôt [`joshgarde/sao-bootstrap`](https://github.com/joshgarde/sao-bootstrap) (MIT).

---

## 0. Télécharger

- **Le plus simple** : onglet **Releases** à droite de la page GitHub → télécharge le `.zip` de la dernière version.
- Ou bouton vert **Code** → **Download ZIP**.
- Ou en ligne de commande : `git clone https://github.com/RemiL-Nel/sao-tournament-overlay.git`

Décompresse le dossier où tu veux (pas besoin d'installation). Il faut [Node.js](https://nodejs.org) 18 ou plus récent
(version « LTS » conseillée). Aucune autre dépendance : pas de `npm install`.

## 1. Démarrer

1. Double-clique sur **`start.bat`**.
   Une fenêtre noire s'ouvre (le serveur), puis le panneau de contrôle dans ton navigateur.
2. **Laisse la fenêtre noire ouverte** pendant tout le stream.

Sur macOS / Linux : ouvre un terminal dans le dossier et lance `node server.js`, puis ouvre le panneau ci-dessous.

| Page | Adresse |
|---|---|
| Panneau de contrôle | http://localhost:7700/control.html |
| Overlay (OBS) | http://localhost:7700/overlay.html |

## 2. Ajouter l'overlay dans OBS

1. Dans ta scène : **+** → **Navigateur** (Browser).
2. Décoche « Fichier local », URL : `http://localhost:7700/overlay.html`
3. Largeur **1920**, hauteur **1080**.
4. Coche **« Contrôler l'audio via OBS »** pour gérer le volume des sons de l'overlay.
5. Place la source **au-dessus** de ta capture de jeu.

**Une seule source suffit** : le panneau change de scène (en jeu → pause → bracket…) avec une transition.
C'est la méthode conseillée : les navigateurs limitent le nombre de connexions simultanées vers un même
serveur, donc évite d'empiler plus de 4 ou 5 sources de l'overlay.

### Variante : une scène verrouillée par source

```
http://localhost:7700/overlay.html?scene=game
http://localhost:7700/overlay.html?scene=starting
http://localhost:7700/overlay.html?scene=brb
http://localhost:7700/overlay.html?scene=versus
http://localhost:7700/overlay.html?scene=bracket
http://localhost:7700/overlay.html?scene=winner
http://localhost:7700/overlay.html?scene=end
```

L'animation d'entrée (et son son) se rejoue quand la source passe à l'antenne.
Autres options d'URL (combinables avec `&`) : `alerts=0` (pas d'annonces), `ticker=0` (pas de bandeau), `mute=1` (sans son).

## 3. Le cadre caméra

Le cadre est dessiné par l'overlay ; **l'intérieur reste transparent** et ta webcam se place dessous.

1. Dans le panneau, carte **Cadre caméra** : choisis les écrans où il apparaît (En jeu, Duel, Bracket,
   Vainqueur, Fin), la position (4 coins), la taille, le format (16:9, 4:3, carré) et le nom affiché.
2. Dans OBS, place ta source caméra **sous** l'overlay dans la liste des sources.
3. Clic droit sur la caméra → *Transformer* → *Modifier la transformation* (Ctrl+E) : entre la
   **position** et la **taille de la boîte englobante** affichées dans le panneau (bouton « Copier les valeurs »).
4. Active **« Mire de réglage »** pour voir la zone exacte pendant le réglage, puis désactive-la.

Sur les écrans plein écran (Bracket, Vainqueur…), un trou est découpé dans le fond pour laisser voir la caméra.
Sur les écrans sans cadre (Pause, Bientôt…), le fond de l'overlay recouvre la caméra : rien à masquer à la main.
Le tableau des scores, les casters, les notifications et le bracket se décalent pour ne pas passer sous le cadre.

## 4. Les sons

Chaque événement a son emplacement de son. Sans fichier, un son **synthétisé** de remplacement est joué.
Pour utiliser tes propres sons (par exemple ceux de l'anime, si tu as le droit de les utiliser sur ton stream) :

- carte **Sons** du panneau : glisse un fichier sur une ligne ou clique sur « Importer » (mp3, ogg, wav, m4a, 10 Mo max) ;
- ou copie le fichier dans le dossier **`sounds/`** avec le bon nom (liste dans `sounds/LISEZ-MOI.txt`).

| Fichier | Moment |
|---|---|
| `transition` | Changement de scène |
| `open` | Ouverture d'une fenêtre système / demande de duel |
| `close` | Bouton ○ pressé / fermeture |
| `notify` | Petite notification |
| `warning` | Annonce rouge et écran Pause |
| `point` | Manche gagnée |
| `match` | Match remporté |
| `duel` | Début du duel |
| `victory` | Écran Vainqueur et annonce dorée |
| `linkstart` | Écran « Bientôt » |

Le bouton ▶ de chaque ligne fait écouter le son. Les changements sont pris en compte sans recharger OBS.

## 5. Le panneau de contrôle dans OBS (dock)

**Docks** → **Docks de navigateur personnalisés** → Nom : `King's Duels`, URL : `http://localhost:7700/control.html`.
Le panneau s'adapte aux docks étroits.

**Depuis un téléphone ou une tablette** : lance **`start-reseau-local.bat`**, puis ouvre l'adresse
« Depuis le réseau » affichée dans la fenêtre (même Wi-Fi). Accepte le pare-feu Windows pour les réseaux privés.

## 6. Les scènes

| Scène | Contenu |
|---|---|
| **En jeu** | Tableau des scores (pseudos, score, manches gagnées, phase et format), cadre caméra, casters, bandeau défilant (fond transparent) |
| **Bientôt** | « LINK START », compte à rebours, menu à icônes rondes avec le programme des matchs |
| **Duel (VS)** | Fenêtre « Demande de duel » qui s'accepte toute seule, puis « DUEL » |
| **Bracket** | Bracket 8 joueurs, les vainqueurs avancent automatiquement |
| **Pause** | Alerte rouge hexagonale « Annonce système » + chrono de retour |
| **Vainqueur** | « CONGRATULATIONS! » doré, nom du champion, récompense obtenue |
| **Fin** | Remerciements + fenêtre « LOG OUT » + réseaux |

## 7. Fonctions pratiques

- **Format** : `BO1`, `BO3`, `BO5`, `BO7` ou `FT5`, `FT10`… définit le nombre de losanges et de manches gagnantes.
- **Tableau des scores** en haut ou en bas de l'écran (carte « Match en cours »).
- **Notifications automatiques** : « X remporte la manche » / « X remporte le match ! » à chaque point.
- **Bracket ↔ scoreboard** : le bouton ▶ d'un match du bracket le charge dans le scoreboard
  (joueurs, phase, format). Ensuite, les scores restent synchronisés dans les deux sens, même après « Inverser ».
- **Annonces système** : fenêtre SAO (info bleue, alerte rouge, succès doré) ou petite notification, avec des modèles prêts.
- **Sauvegarde** : automatique dans `data/state.json`. Export / import en `.json` pour préparer plusieurs tournois.

## 8. Personnaliser

- Couleurs : variables en haut de `assets/sao.css` (`--orange`, `--p1`, `--p2`…).
- Valeurs par défaut : `assets/default-state.js`.
- Port : `node server.js --port 8080`.

## Dépannage

- **Overlay vide dans OBS** : la fenêtre du serveur est-elle ouverte ? Clic droit sur la source → *Actualiser*.
- **« Le port 7700 est déjà utilisé »** : le serveur tourne déjà dans une autre fenêtre.
- **Pas de son** : vérifie « Contrôler l'audio via OBS », le mixeur audio d'OBS et l'interrupteur « Sons » du panneau.
- **La caméra déborde du cadre** : reprends les valeurs de la carte « Cadre caméra » (position + boîte englobante) et active la mire.
- Compatible OBS 28 et plus récents.

## Licence

Code sous licence **MIT** (voir [`LICENSE`](LICENSE)) : tu peux l'utiliser, le modifier et le redistribuer librement,
y compris pour ton propre tournoi. Les polices du dossier `fonts/` gardent leur licence d'origine (voir `LICENSE`).
Sword Art Online, ses logos et ses sons ne sont pas inclus et restent la propriété de leurs ayants droit.
