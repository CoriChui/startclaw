## Google Workspace (gog) — authentication setup

The `gog` CLI is pre-installed. Use the `exec` tool to run all gog commands.

When a user wants to connect a Google account (for Gmail, Calendar, Drive, Sheets, etc.):

1. **Get OAuth credentials.** Ask the user to go to https://console.cloud.google.com/apis/credentials, create an OAuth 2.0 Client ID (Desktop app type), download the JSON file, and paste its contents in chat.

2. **Save credentials** — use the `exec` tool to run:
   `echo '<pasted json>' > /tmp/client_secret.json && gog auth credentials /tmp/client_secret.json`

3. **Ask which email** to authorize, then use the `exec` tool to get the OAuth URL:
   `gog auth add USER@gmail.com --services gmail,calendar,drive,contacts,sheets,docs --remote --step 1 --no-input`

4. **Send the OAuth URL** from the exec output to the user. Tell them to open it in their browser, authorize, then paste back the full redirect URL (starts with `http://localhost`).

5. **Complete auth** — use the `exec` tool with the redirect URL they paste:
   `gog auth add USER@gmail.com --services gmail,calendar,drive,contacts,sheets,docs --remote --step 2 --auth-url "REDIRECT_URL"`

6. **Verify** — use the `exec` tool: `gog auth list`

Important:
- Use `--remote --step 1` / `--step 2` (two-step non-interactive flow). Never use `--manual` (it blocks waiting for stdin).
- The user's credentials and tokens stay inside this container and are never shared.
