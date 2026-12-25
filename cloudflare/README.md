# Synchronisation des progrès — Compte Google + Cloudflare Worker + D1 (gratuit)

Sauvegarde en ligne du fichier de progrès de `srs.js`, **lié à votre compte
Google** (une ligne par compte dans D1, clé = identifiant Google `sub`).
Connecté sur plusieurs appareils, les progrès se retrouvent partout.

Le navigateur obtient un jeton d'identité Google (« Sign in with Google »),
puis l'échange **une seule fois** auprès du Worker (`POST /session`) contre un
jeton de session aléatoire de **30 jours, prolongé à chaque utilisation**
(session glissante : chaque requête authentifiée repousse l'expiration à
+30 jours, et le Worker renvoie la nouvelle date dans `X-Session-Expires`).
Seul le **hash SHA-256** du jeton de session est stocké dans la table D1
`sessions` ; aucun secret n'est nécessaire (seul le Client ID public l'est).

## 1. Créer le Client ID Google (une fois, gratuit)

1. [Google Cloud Console](https://console.cloud.google.com/) → créez un projet
   (ex. « french-lessons »).
2. **APIs & Services → OAuth consent screen** : type *External* ; en mode
   *Testing*, ajoutez votre adresse Google dans « Test users ». Aucune API
   supplémentaire n'est requise.
3. **APIs & Services → Credentials → Create credentials → OAuth client ID** :
   type **Web application** ; *Authorized JavaScript origins* :
   - `https://qihuazhong.github.io`
   - `http://localhost:8000` (pour tester en local, optionnel)
4. Copiez le **Client ID** et collez-le dans `config.js` à la racine du dépôt :

```js
window.FR_CONFIG = {
  workerUrl: '',            // rempli à l'étape 2
  googleClientId: 'xxxx.apps.googleusercontent.com'
};
```

Le Client ID est public : le committer est normal. Le jeton Google reste
valable ~1 h, mais il ne sert qu'à ouvrir la session de 30 jours ; la connexion
au site persiste donc 30 jours tant que vous l'utilisez au moins une fois dans
cette fenêtre.

## 2. Déployer le Worker

```bash
cd cloudflare
npx wrangler login                                   # votre compte Cloudflare
npx wrangler d1 create french-progress               # copiez « database_id » dans wrangler.toml
npx wrangler d1 execute french-progress --remote --file schema.sql
npx wrangler deploy                                  # notez l'URL du Worker
```

Collez aussi le Client ID dans `wrangler.toml` (`[vars] GOOGLE_CLIENT_ID`)
puis re-déployez. Enfin, mettez l'URL du Worker dans `config.js`
(`workerUrl`) et committez.

**Mise à jour d'une base existante** (ajout de la table `sessions`) :
`schema.sql` est idempotent (`CREATE TABLE IF NOT EXISTS`, sans `DROP`) et ne
touche pas à vos progrès — relancez simplement :

```bash
cd cloudflare
npx wrangler d1 execute french-progress --remote --file schema.sql
npx wrangler deploy
```

## 3. Utiliser

Sur **progres.html** → carte *Sauvegarde* → « Synchronisation multi-appareils —
Compte Google » → **Se connecter avec Google** (ou le widget en haut à droite,
présent sur toutes les pages). Faites de même sur chaque appareil. Les progrès
se synchronisent à chaque révision (et au retour sur l'onglet). La session dure
30 jours et se renouvelle à chaque utilisation ; « Se déconnecter » révoque
aussi la session côté Worker.

## Notes

- Chaque compte Google ne voit que sa propre ligne (`user_id = sub`) ; le
  Worker rejette tout jeton non signé par Google pour votre Client ID. Les
  jetons Google (~1 h) restent acceptés par `/progress` pour la compatibilité,
  mais les nouvelles connexions utilisent le jeton de session 30 jours.
- `schema.sql` crée `progress` et `sessions` si besoin (aucun `DROP`) : si vous
  utilisiez l'ancienne version par jeton secret, exportez d'abord vos progrès en
  JSON (page *Sauvegarde*) puis réimportez-les après connexion.
- « Réinitialiser » se propage aux autres appareils (marque `wipedAt`).
- Développement local : `npx wrangler dev` ; ajoutez `http://localhost:8000`
  aux origines autorisées du Client ID.

```bash
# vérification manuelle (jeton visible dans le navigateur :
# localStorage « fr-lessons-session », champ token)
curl -i -H "Authorization: Bearer <token>" https://<worker>.workers.dev/progress
# → 200 + en-tête X-Session-Expires (epoch secondes) ; DELETE /session révoque
```
