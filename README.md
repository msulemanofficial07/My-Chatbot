# Personal AI Companion

A private, local-first AI chat website with:

- A responsive chat interface
- OpenAI Responses API integration
- Saved conversations and message history (SQLite)
- Selective long-term memory for non-sensitive background, goals, preferences, and projects
- A password-protected local app session
- Memory review, manual addition, and deletion
- Dark and light appearance

## Important: this is a local personal app

The server binds to `127.0.0.1`, so it is available only from the computer running it. It is not configured for public hosting or multiple users. Do not change the host to `0.0.0.0` or expose the port to the internet. A public deployment needs proper production authentication, a persistent secure session store, HTTPS, hosting secrets, backups, and additional security review.

Your conversations and memories are stored in `data/personal-ai.sqlite` on your computer. **This initial version does not encrypt that database file at rest.** The app password locks the website interface; it does not encrypt the SQLite file against someone who can access your computer or its files. Protect your Windows account and device, and do not use this first version for highly sensitive records. Requests are sent to the OpenAI API to generate replies. The app sets `store: false` on Responses API requests and does not use the ChatGPT website's conversation history. Review OpenAI's API data controls and policies before sharing sensitive information.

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

## 3. Run the website

In the project terminal:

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

## 4. How memory works

- Chat messages and conversation lists are saved locally in SQLite.
- The assistant receives recent messages from the current chat plus saved memories that may be relevant.
- The app selectively asks the model to identify durable, non-sensitive information explicitly stated by you. It skips common sensitive categories and temporary feelings.
- You can inspect, manually add, and delete saved memories through **Personal memory**.
- Automatic extraction is a convenience, not a perfect memory system. Review saved items and remove anything inaccurate or unwanted.

## 5. Back up or reset your data

Stop the server before copying the database. Your chat history and memories are stored in:

```text
data/personal-ai.sqlite
```

Back up this file somewhere private. To reset all chats and memories, stop the server and delete `data/personal-ai.sqlite` (also delete its `-wal` and `-shm` files if present). The app will create a fresh database on the next start.

## 6. Troubleshooting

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
│   └── memory.js
├── .env.example
├── .gitignore
├── package.json
├── README.md
└── server.js
```

## Official references

- OpenAI API quickstart: <https://developers.openai.com/api/docs/quickstart>
- Responses API reference: <https://developers.openai.com/api/reference/resources/responses/methods/create>
- OpenAI API key safety: <https://help.openai.com/en/articles/5112595-best-practices-for-api-key-safety>
- OpenAI API and ChatGPT billing: <https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform>
