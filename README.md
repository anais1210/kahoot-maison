# Quiz Maison

Un quiz en direct façon Kahoot : l'animateur projette les questions, chacun répond sur son téléphone.
Écrit en TypeScript : React + Vite côté navigateur, Node + WebSocket (`ws`) côté serveur, Redis pour l'état des parties.

## En local

Il faut Node 22.

```bash
npm install
npm run dev
```

Ouvrez l'adresse « Network » affichée (et non `localhost`) pour que le QR code fonctionne
sur les téléphones du même Wi-Fi. Redis est inutile : les parties restent en mémoire.

`npm test` joue une partie complète sur deux serveurs. `npm run typecheck` vérifie les types.
Pour tester avec un vrai Redis :
`TEST_REDIS_URL=redis://localhost:6379 npm test`.

## Créer un quiz

L'éditeur montre la question comme elle s'affichera en jeu. Pour les photos : cliquer, glisser-déposer
ou coller. Plusieurs photos déposées sur une réponse remplissent les suivantes ; « Depuis des photos »
crée une question par photo.

## Importer un quiz

Dans « Mes quiz > Importer », collez du texte : la question, une réponse par ligne, une étoile devant
la bonne, et une ligne vide entre deux questions.

```
Quelle est la capitale de l'Italie ?
Milan
* Rome
Naples

La Terre est plate.
Vrai
* Faux
```

Des cellules de tableur (question, puis réponses dans les colonnes suivantes) et les fichiers
`.json` exportés par le site fonctionnent aussi.

## Déployer sur Vercel

1. Envoyez le projet sur GitHub, puis importez-le sur <https://vercel.com/new>
   (ou lancez `npx vercel` dans ce dossier). Aucun réglage de build n'est à changer.
2. Dans le projet Vercel, onglet **Storage**, créez une base **Redis** ou **Upstash for Redis**
   avec l'offre gratuite et reliez-la au projet, de préférence dans la même région que les fonctions.
3. Vérifiez dans **Settings > Environment Variables** que `REDIS_URL` (ou `KV_URL`) existe.
   Si le nom diffère, ajoutez `REDIS_URL` avec l'adresse `redis://` ou `rediss://` de la base.
4. Redéployez : une variable n'est prise en compte qu'au déploiement suivant.

Les WebSockets demandent Fluid compute, actif par défaut sur les nouveaux projets.

## Comment ça marche

- `api/ws.ts` : fonction Vercel qui reçoit les WebSockets. `npm run dev` lance ce même fichier.
- `server/game.ts` : règles du jeu, scores, et ce que chacun a le droit de voir.
- `server/connection.ts` : connexions et diffusion en direct.
- `server/store.ts` : stockage Redis, ou en mémoire en local.
- `server/images.ts` : photos, gardées à part dans Redis le temps de la partie.
- `shared/text.ts` : lecture des quiz importés en texte.
- `shared/quiz.ts` : validation des quiz, commune au navigateur et au serveur.
- `shared/protocol.ts` : types des messages WebSocket.
- `src/editor/` : l'éditeur de quiz.
- `src/` : l'interface.

Vercel ferme chaque connexion au bout de 5 minutes au plus sur l'offre gratuite, et peut répartir
les joueurs d'une partie sur plusieurs instances. L'état est donc dans Redis, et le navigateur
se reconnecte seul en retrouvant sa place.

## À savoir

- Les quiz et leurs photos sont enregistrés dans le navigateur (IndexedDB) : exportez-les pour les garder ou les partager.
- Les joueurs peuvent jouer avec leur photo. Elle est visible par les participants et effacée après 4 heures.
- Photos du quiz d'exemple : voir [CREDITS.md](CREDITS.md).
- Les photos sont réduites dans le navigateur avant l'envoi, à environ 190 Ko au plus.
- La partie avance grâce à l'écran de l'animateur. S'il se ferme, elle attend son retour (« Mes quiz »).
- Une partie est effacée après 4 heures. 200 joueurs au maximum, limite fixée dans `shared/quiz.ts`.
- Score : de 1000 à 500 points selon la rapidité, plus 100 par bonne réponse d'affilée (500 au plus).
