# Personal AI Companion

A private AI chat web app that can run locally in Chrome or be deployed as a single-owner app on Render, with:

- A responsive chat interface
- OpenAI Responses API integration
- Saved conversations and message history (SQLite)
- Selective long-term memory for non-sensitive background, goals, preferences, and projects
- A password-protected app session
- Memory review, manual addition, and deletion
- Dark and light appearance

## Privacy and hosting

By default, the server binds to `127.0.0.1` and can only be opened on the computer running it. Production mode is configured for Render with HTTPS cookies, a persistent SQLite session store, and a persistent disk for chat data. Do not expose a local development server to the internet.

This is a **single-owner app**, not a multi-user service. On Render, anyone who knows the app URL can reach the sign-in page; anyone who knows the app password can access all conversations and memories. Use a unique password of at least 16 characters, do not share it, and do not use the app for highly sensitive records. The SQLite file is not encrypted by the app; protect your local computer and back up the file privately. Render states that its persistent disks are encrypted at rest.

The API key is stored in the server's environment, never in browser code. Chat requests are sent to the OpenAI API to generate replies. Requests set `store: false` and do not use the ChatGPT website's conversation history. Review OpenAI's API data controls and policies before sharing sensitive information.

The OpenAI API is billed separately from a ChatGPT subscription. You may need to enable API billing or add API credits in the API Platform before requests work.

## Requirements

- Node.js 20.11 or newer (Node.js LTS is recommended)
- An OpenAI API key from <https://platform.openai.com/api-keys>
- API access and available billing/credits for the model you choose

## 1. Set up the project

1. Extract the ZIP file to a folder on your computer.
2. Open that folder in Visual Studio Code.
3. Open the VS Code terminal: **Terminal → New Terminal**.
4. Install the dependencies:

   ```bash
   npm install
   ```

## 2. Configure your private settings

Create your real environment file by copying `.env.example` to `.env`.

**Windows PowerShell:**

```powershell
Copy-Item .env.example .env
```

Open `.env` and replace these values:

```dotenv
OPENAI_API_KEY=your_real_api_key
OPENAI_MODEL=gpt-6.2-astra
APP_PASSWORD=choose_a_long_private_password
SESSION_SECRET=paste_a_random_secret_here
PORT=3000
```

Generate a random session secret in the terminal:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Copy the generated value into `SESSION_SECRET`.

If `gpt-6.2-astra` is not available to your API project, change `OPENAI_MODEL` to a model that your API project can use. Model availability depends on your API account and project.

**Never share your `.env` file or publish it to GitHub.** The `.gitignore` file excludes it from Git.

## 3. Run locally in Chrome

On Windows, double-click `run-windows.bat`. It installs dependencies if needed and opens the app in Chrome. If it creates or opens `.env`, add your API key, app password, and session secret, save the file, then run `run-windows.bat` again.

Or, from the project folder, start the server:

```bash
npm start
```

Then open this address in your browser:

<http://127.0.0.1:3000>

Sign in using the `APP_PASSWORD` value you set in `.env`.

To stop the server, return to the terminal and press `Ctrl + C`.

For development with automatic server restarts:

```bash
npm run dev
```

Local data is stored in `data/personal-ai.sqlite`. Local app sessions use an in-memory session store and will need a new sign-in after the server restarts.

## 4. Deploy online with Render

The repository includes `render.yaml` for a Render Blueprint deployment. GitHub Pages cannot run the server or database; use Render for the online app URL.

1. Push the project to a GitHub repository.
2. In Render, choose **New → Blueprint** and connect that repository. Render reads `render.yaml` and creates the web service and its persistent disk.
3. Set `OPENAI_API_KEY` and a unique `APP_PASSWORD` of at least 16 characters in Render's environment settings. Render generates `SESSION_SECRET` for you; never copy your local `.env` file to Render or GitHub.
4. Deploy the service and open the HTTPS URL Render gives you. Sign in with the `APP_PASSWORD` you configured.

The Blueprint uses a paid 0.5 CPU / 512 MB web service and a 1 GB persistent disk so chats and sessions survive redeployments. Render may charge for these resources; check current pricing before creating the service. Online conversations are stored on Render's disk, separately from your local database, and are not synced between the two.

To change the online app, push the updated project to GitHub and let Render redeploy it. Keep the Render URL and app password private.

## 5. How memory works

- Chat messages and conversation lists are saved in SQLite on the app's computer or hosting server.
- The assistant receives recent messages from the current chat plus saved memories that may be relevant.
- The app selectively asks the model to identify durable, non-sensitive information explicitly stated by you. It skips common sensitive categories and temporary feelings.
- You can inspect, manually add, and delete saved memories through **Personal memory**.
- Automatic extraction is a convenience, not a perfect memory system. Review saved items and remove anything inaccurate or unwanted.

## 6. Back up or reset local data

Stop the server before copying the database. Your chat history and memories are stored in:

```text
data/personal-ai.sqlite
```

Back up this file somewhere private. To reset all chats and memories, stop the server and delete `data/personal-ai.sqlite` (also delete its `-wal` and `-shm` files if present). The app will create a fresh database on the next start.

For the online app, back up the persistent disk from Render before deleting or replacing the service. Local and online databases are separate.

## 7. Troubleshooting

**The page says the app is not configured**

- Check that `.env` exists in the main project folder (beside `server.js`).
- Check that `APP_PASSWORD` and `SESSION_SECRET` are not empty.
- Restart the server after changing `.env`.

**OpenAI rejects the API key**

- Confirm the key is copied correctly and belongs to the intended API project.
- Do not paste the key into the browser or frontend JavaScript.

**The API returns a billing or rate-limit error**

- Check API billing, available credits, model access, and project usage limits in the OpenAI Platform.
- ChatGPT subscription billing and API Platform billing are separate.

**The selected model is unavailable**

- Change `OPENAI_MODEL` to a model enabled for your API project.
- Restart the server.

**Port 3000 is already in use**

- Change `PORT=3000` to another free port, such as `PORT=3001`, in `.env`.
- Restart and open `http://127.0.0.1:3001`.

Run the focused automated tests with:

```bash
npm test
```

## Project structure

```text
personal-ai-companion/
├── data/
│   └── .gitkeep
├── public/
│   ├── app.js
│   ├── index.html
│   └── styles.css
├── src/
│   ├── ai.js
│   ├── database.js
│   ├── memory.js
│   └── session-store.js
├── test/
│   └── session-store.test.js
├── .env.example
├── .gitignore
├── package.json
├── render.yaml
├── README.md
└── server.js
```

## Official references

- OpenAI API quickstart: <https://developers.openai.com/api/docs/quickstart>
- Responses API reference: <https://developers.openai.com/api/reference/resources/responses/methods/create>
- OpenAI API key safety: <https://help.openai.com/en/articles/5112595-best-practices-for-api-key-safety>
- OpenAI API and ChatGPT billing: <https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform>
