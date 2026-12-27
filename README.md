# CTF Virtual Face Camera

Extension Chrome (Manifest V3) pour les challenges CTF de **liveness detection** basés
navigateur. Elle intercepte `navigator.mediaDevices.getUserMedia()` et renvoie, à la place
de la vraie webcam, un flux vidéo généré depuis un `<canvas>` sur lequel un **visage 3D**
(modèle GLB) est rendu et animé en temps réel : clignement des yeux, ouverture de la bouche,
rotation / inclinaison de la tête — déclenchables à la demande.

> Usage prévu : CTF / tests de sécurité autorisés uniquement.

---

## Comment ça marche

1. `src/hook.js` s'exécute en `world: MAIN` au `document_start` (donc **avant** le JS de la
   page) et remplace `getUserMedia` + `enumerateDevices`. Le flux rendu provient de
   `canvas.captureStream(30)`. Les scripts sont enregistrés **dynamiquement** quand tu
   actives l'extension sur le site (clic sur l'icône → `background.js` les enregistre et
   recharge l'onglet) ; rien ne tourne sur les autres pages.
2. `vendor/three.min.js` + `vendor/GLTFLoader.js` (Three.js r128) rendent le modèle 3D dans
   ce même canvas (`src/renderer.js`).
3. `src/ui.js` injecte un panneau de contrôle flottant (shadow DOM) + raccourcis clavier.
4. `background.js` télécharge les modèles distants (contourne la CSP/CORS de la page) ;
   `src/bridge.js` fait le relais.

Comme le détecteur côté page tourne sur un flux `MediaStream` normal, il voit un « vrai »
visage filmé par une « vraie » caméra. Les libs à landmarks (face-api.js, MediaPipe FaceMesh)
mesurent clignement / ouverture de bouche / orientation à partir des points du visage — donc
il suffit que le modèle 3D bouge de façon cohérente.

---

## Installation

### Option A — ZIP prêt à charger (le plus simple)

1. Récupère `dist/ctf-virtual-face-camera.zip` et **décompresse-le** dans un dossier.
2. `chrome://extensions` (ou Edge : `edge://extensions`, Opera : `opera://extensions`).
3. Active **Mode développeur**.
4. **Charger l'extension non empaquetée** → sélectionne le dossier décompressé (celui qui
   contient `manifest.json`).
5. (Recommandé) **Épingle** l'icône de l'extension dans la barre d'outils.

### Option B — depuis les sources

Même procédure, mais sélectionne directement le dossier du dépôt. Pour (re)générer le ZIP
après une modif : `powershell -ExecutionPolicy Bypass -File .\pack.ps1`.

### Activation (au clic)

L'extension est **désactivée par défaut** (ne tourne sur aucune page). Pour l'activer :

- **Clique sur l'icône** de l'extension → badge **ON**, et l'onglet actif se **recharge** tout
  seul (pour installer le hook `getUserMedia` au `document_start`, avant que la page ne demande
  la caméra).
- **Re-clique** sur l'icône pour tout **désactiver**.

Quand c'est **ON**, l'extension s'injecte sur **toutes les pages et toutes les frames** — y
compris les iframes d'un **autre domaine**. C'est nécessaire : les vérifs de liveness tournent
souvent dans une **iframe de prestataire** (autre origine), et le hook `getUserMedia` doit y
être présent. L'état ne survit pas au redémarrage du navigateur (repart OFF).

Une fois active : le modèle `homme-adulte.glb` est **embarqué et chargé automatiquement**,
l'**auto-pilote** (lecture de l'écran) est **coché par défaut**, et le cadrage V-pos est préréglé.

---

## Utilisation

1. **Charge un modèle** dans le panneau :
   - *fichier* `.glb` local (le plus fiable) — p.ex. le modèle fourni `models/facecap-plain.glb`, ou
   - *URL* d'un `.glb` (bouton **Load** — l'URL est mémorisée et rechargée automatiquement).
2. **Cadre** le visage : curseurs **Zoom** et **V-pos**. Si tu vois l'arrière de la tête,
   clique **Flip 180°**.
3. La ligne de statut indique ce qui a été détecté : `eyes:N mouth:N head:…`.
4. Quand le challenge demande une action, déclenche-la :
   - **Blink (b)** : clignement unique · **Eyes closed** : garde les yeux fermés.
   - **Mouth (m)** / curseur *Mouth* : ouvre la bouche.
   - **◀ Left / Right ▶ / ▲ Up / ▼ Down** + **Center (c)**, ou curseurs Yaw/Pitch/Roll.
   - **auto-blink** et **idle move** gardent le visage « vivant » entre deux actions.

Raccourcis clavier : `b` clignement · `m` bouche · `←/→` tourner · `↑/↓` hocher · `c` recentrer.

---

## Où trouver un modèle 3D qui bouge

Le visage doit avoir des **morph targets / blendshapes** pour les yeux et la bouche. Noms
reconnus automatiquement (ARKit / Ready Player Me / VRM) :

- yeux : `eyeBlinkLeft`, `eyeBlinkRight`, `eyesClosed`, `blink`, `Fcl_EYE_Close`…
- bouche : `jawOpen`, `mouthOpen`, `viseme_aa`, `Fcl_MTH_A`…
- os de tête : un bone nommé `Head` / `mixamorig:Head` / `J_Bip_C_Head` (sinon, c'est tout
  le modèle qui pivote — la rotation marche quand même).

> ⚠️ **Ready Player Me a fermé le 31 janvier 2026** (racheté par Netflix). On ne peut plus y
> créer/exporter d'avatar ; seuls d'anciens `.glb` RPM déjà téléchargés fonctionnent encore.

> ✅ **Un modèle prêt à l'emploi est déjà fourni : `models/facecap-plain.glb`** — un vrai
> visage d'homme (scan du projet Three.js) avec les 52 blendshapes ARKit. Charge-le via le
> **sélecteur de fichier** du panneau. (Converti depuis le `facecap.glb` officiel : textures
> KTX2 → PNG et géométrie meshopt décompressée, car notre GLTFLoader r128 ne lit pas le KTX2.)

**Sources recommandées en 2026** — l'enjeu est d'avoir *réalisme* **et** *blendshapes* :

| Source | Réaliste | Blendshapes | Format |
|---|---|---|---|
| [Avaturn](https://avaturn.me) | oui | ARKit + visèmes | **GLB direct** (meilleur remplaçant de RPM) |
| [Avatar SDK MetaPerson](https://metaperson.avatarsdk.com) | oui | ARKit | GLB/glTF direct |
| [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox) | moyen | 52 ARKit + 15 visèmes | FBX → convertir en GLB (Blender ou FBX2glTF) |
| [Sketchfab](https://sketchfab.com) | souvent (scans) | **rarement** | GLB |

> ⚠️ **Piège Sketchfab** : les scans de têtes réalistes sont statiques (pas de blendshapes) →
> seule la **rotation de tête** fonctionnera, pas le clignement ni la bouche. Filtre
> « Downloadable » et cherche les modèles taggés *ARKit* / *blendshapes* / *rigged face*.

Autres pistes : avatars **VRM** (VRoid) convertis en GLB (noms `Fcl_EYE_Close` / `Fcl_MTH_A`,
déjà gérés), ou exports MetaHuman. L'essentiel : des blendshapes yeux + bouche.

> Le dépôt [met4citizen/TalkingHead](https://github.com/met4citizen/TalkingHead) (lib Three.js
> d'avatar parlant GLB/ARKit) n'est **pas nécessaire** : cette extension pilote déjà les morphs
> et l'os de tête elle-même. Il te faut seulement un GLB avec blendshapes.

---

## Dépannage

| Problème | Cause / solution |
|---|---|
| La page utilise quand même la vraie caméra | Recharge la page avec l'extension déjà active (le hook doit précéder le JS de la page). |
| Yeux/bouche ne bougent pas (`eyes:0` / `mouth:0`) | Le modèle n'a pas de blendshapes → prends un GLB RPM avec `?morphTargets=ARKit`. |
| Le visage n'est pas détecté du tout | Modèle trop « cartoon ». Utilise un avatar **réaliste**, remplis bien le cadre (Zoom), garde un fond neutre (déjà gris). |
| On voit l'arrière de la tête | Bouton **Flip 180°**. |
| La tête tourne mais tout le corps bouge | Aucun os `Head` trouvé → normal, la rotation globale suffit pour le yaw. |
| Chargement d'URL échoue | Télécharge le `.glb` et passe par le **sélecteur de fichier** (évite CORS/host). |
| Comparer avec/sans spoof | Bouton **Fake cam: ON/OFF** (n'affecte que les nouveaux appels `getUserMedia`). |

---

## Fichiers

```
manifest.json        déclaration MV3 (content scripts MAIN + ISOLATED, background)
background.js        fetch des modèles distants -> base64
src/hook.js          override getUserMedia + canvas + API window.__fakecam
src/renderer.js      scène Three.js, détection morphs/os, animation
src/ui.js            panneau de contrôle + raccourcis
src/bridge.js        relais page <-> background
vendor/three.min.js  Three.js r128
vendor/GLTFLoader.js  loader GLB/glTF r128
```
