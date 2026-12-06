# Personal AI Companion

A public, multi-user AI chat app with a responsive interface, private per-account conversations and memories, and OpenAI Responses API integration.

## Important: GitHub Pages is not the chat app

GitHub Pages only hosts static files. The Node server and database must be deployed separately. The Render Blueprint in `render.yaml` creates the HTTPS app and persistent disk. After deployment, share the `onrender.com` app URL—not the `github.io` information page.

## Accounts, privacy, and billing

- Anyone can create an account with a unique username and password. Passwords are stored as scrypt hashes.
- Conversations, memories, and saved API keys are scoped to the signed-in account. Existing pre-multi-user conversations and memories remain unassigned and are not exposed to the first public account.
- Each user must add their own OpenAI API key in Settings. Requests go through this server; keys are encrypted at rest with AES-256-GCM and are never returned to the browser. OpenAI bills the owner of each key. ChatGPT subscriptions do not include API usage.
- The server makes an additional OpenAI request when it selectively extracts a possible long-term memory.
- Chat content is not application-encrypted at rest. The hosting provider and anyone with access to the server or its database can access stored records. Do not use this initial public build for highly sensitive information.
- This initial version has no email verification or password recovery. Users must keep their username and password safe. Users can delete their account and associated chats, memories, and saved key from Settings.
- Registration, login, and chat endpoints have basic rate limits. This is a small, single-instance deployment; do not scale it horizontally or advertise it for high traffic without moving to a database and session/rate-limit services designed for that scale.
- Keep `SESSION_SECRET` and `USER_KEY_ENCRYPTION_SECRET` private. Losing the encryption secret makes all saved user API keys unrecoverable; users would need to enter their keys again.

Review the OpenAI API data controls and policies before using the app. API requests set `store: false` and do not use the ChatGPT website's conversation history.

## Requirements

- Node.js 20.11 or newer
- Each user needs their own OpenAI API key, API access, and available billing/credits for a supported model

## Run locally

1. Copy `.env.example` to `.env`.
2. Set independent random values for `SESSION_SECRET` and `USER_KEY_ENCRYPTION_SECRET`. Generate each with:

   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

3. Install dependencies and start the app:

   ```bash
   npm install
   npm start
   ```

4. Open <http://127.0.0.1:3000>, create an account, then add your OpenAI API key in **Settings**.

On Windows, `run-windows.bat` checks the local environment, starts the server, and opens the app in Chrome. The local server binds only to `127.0.0.1`; it is not reachable from a phone or another computer. Never expose the local development server to the internet.

## Deploy publicly with Render

The `render.yaml` Blueprint configures a paid Node web service and persistent disk. Check Render's current prices before deploying.

1. Push the repository to GitHub.
2. Sign in to Render, choose **New → Blueprint**, and connect this repository.
3. Review the paid service and persistent-disk cost, then confirm deployment. Render generates `SESSION_SECRET` and `USER_KEY_ENCRYPTION_SECRET`.
4. When the deployment is live, open the HTTPS URL Render provides. Create an account and add an OpenAI API key in Settings.
5. Share that HTTPS app URL with users. Each person creates their own account and supplies their own API key.

GitHub Pages cannot host the Node backend. The app URL from Render is the link that works on phones and other devices. Local and hosted databases are separate.

## Data and backups

Local data is stored in `data/personal-ai.sqlite`. Render data is stored on the persistent disk mounted at `/var/data`. Back up the database privately before migrations or resets. Do not commit `.env`, database files, API keys, or encryption secrets.

## Checks

```bash
npm run check
npm test
```

## Official references

- OpenAI API quickstart: <https://developers.openai.com/api/docs/quickstart>
- Responses API reference: <https://developers.openai.com/api/reference/resources/responses/methods/create>
- OpenAI API key safety: <https://help.openai.com/en/articles/5112595-best-practices-for-api-key-safety>
- OpenAI API and ChatGPT billing: <https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform>
