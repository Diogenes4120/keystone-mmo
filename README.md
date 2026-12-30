# Keystone MMO

A persistent strategy game for keystonemmo.com. This repository includes the game client, server, assets, migrations and tests. The production target is Cloudflare Workers with D1. A Node.js 24 server with persistent SQLite storage is also supported. Both use Firebase Authentication.

## Development

Use Node.js 24. Run `npm ci`, `npm run build`, and `npm test` from the repository root. The build generates the map and the authentication bundle. Run `npx wrangler d1 migrations apply DB --local` and `npm run preview` for a clean development realm. Configure a test Firebase project in an ignored `.dev.vars` file for email login.

**The production backup is separate.** Never commit the private directory, user data, credentials or database exports. Restore the founding mayor only into an empty production database using the private backup. Before a restore, put the SQL backup in the ignored private directory and run `node scripts/check-restore.mjs`. The check uses a temporary in-memory database.

## Set up authentication

1. Use your Google account at https://console.firebase.google.com to create a Firebase project. Register a web app and enable Authentication → Sign-in method → Email/Password.
2. In Project settings → General, copy the web app's projectId and apiKey. These are browser configuration values. Keep service account files, passwords and private keys out of the app.
3. Add the game hostname under Authentication → Settings → Authorized domains once assigned. Customize the verification and reset email templates for Keystone.
4. Use the Gmail address reserved for Real Philadelphia to sign up on the new website. Open the verification email, then return to the game and select “I verified my email.” The first verified login claims the original holding. Other accounts start without a city. Do not create another city if your existing one does not appear.

## Deploy to Cloudflare

Use a new database and a unique Worker name in your own Cloudflare account. Run these commands from the repository root.

1. Complete the development checks above. Verify the private backup locally before the first production deployment.
2. Run `npx wrangler login`, then `npx wrangler d1 create keystone-realm --update-config=false`. Copy the returned database ID into the database_id field in wrangler.jsonc in place of the placeholder. Confirm the Worker name is unused on your account.
3. In wrangler.jsonc, add the Firebase web settings as a top-level vars property, as shown below. Keep the other properties.

```json
"vars": {
  "FIREBASE_PROJECT_ID": "your-project-id",
  "FIREBASE_WEB_API_KEY": "your-firebase-web-api-key"
},
```

4. Apply the schema with `npx wrangler d1 migrations apply DB --remote`. Only on the first deployment into an empty database, run `npx wrangler d1 execute DB --remote --file=private/Real-Philadelphia.sql`. Do not import the snapshot twice.
5. Run `npm run deploy` to publish the Worker. Use the displayed workers.dev address for the first checks. Under Workers & Pages → keystone-realm → Settings → Domains & Routes, connect your own domain. Follow the prompts for DNS. Register both hostnames with Firebase if you intend to keep both available.

## Connect GitHub for updates

After the first deployment and database restore, select the Worker in Cloudflare Workers & Pages. Open Settings → Builds and connect the private GitHub repository. Grant the GitHub integration access only to this repository. Use the main branch for production, the project root as the build directory, `npm run build && npm test` as the build command and `npx wrangler deploy` as the deploy command. Use Node.js 24. Keep the Worker name in sync with wrangler.jsonc. Replace the placeholder D1 ID before connecting. Keep nonproduction branches away from the live database.

Check migrations before releasing new code. Use `npx wrangler d1 migrations apply DB --remote` for reviewed production migrations. Never run the initial world import during automated builds. Keep keystonemmo.com attached to the Worker and add that hostname to Firebase.

## Alternative hosting with Node.js or Docker

Set FIREBASE_PROJECT_ID, FIREBASE_WEB_API_KEY, PUBLIC_URL (the full HTTPS origin), DATA_DIR (a writable persistent directory) and optionally PORT (default 3000) on the server. The API checks the browser origin against PUBLIC_URL. Put the server behind an HTTPS gateway. Use one running instance per SQLite file.

Run `npm ci` and `npm run build`. With DATA_DIR set, run `npm run import-world` once to restore the private snapshot, then `npm start`. Changes to the database persist on disk. For a disposable local trial use http://localhost:3000 and a separate data folder.

For Docker, build with `docker build -t keystone .`. Use a persistent volume mounted at /data. For the first start only, mount the private folder read-only at /game/private and run `node scripts/import-world.mjs` with that same volume. Remove the private mount and start the image normally with the settings above. The private folder is excluded from the image.

## Before admitting players

Verify that the founding mayor owns Real Philadelphia, the leaderboard works, and a second account must verify its own email and cannot control your city. Check a password reset and a fresh login. Save a database backup before inviting players. The snapshot is a point-in-time copy. Later changes on the old website do not sync. Choose one live realm and keep the old one private. For future updates deploy only the application and new migrations. Never reimport the initial data.
